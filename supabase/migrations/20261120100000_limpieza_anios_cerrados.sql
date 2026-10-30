-- =============================================================================
-- Limpieza autorizada de años cerrados y aviso del límite de almacenamiento
-- Requisitos: RF-DAT-01, RF-ANO-01 · Base Maestra §7.9, §11.4, N-09, N-191, N-192
-- Qué hace:
--   · Tablas `exportacion_anio` (huella de cada exportación verificada) y
--     `resumen_anio_aula_mes` (conteos agregados que sobreviven a la limpieza);
--     columnas de limpieza en `anio_escolar` (sin estado nuevo).
--   · `api.anio_limpieza_vista_previa`: elegibilidad (N-09) y conteos.
--   · `api.exportacion_anio_registrar`: registra la huella del ZIP que generó la API.
--   · `api.anio_limpiar`: guarda el resumen, seudonimiza las instantáneas, borra los
--     registros operativos del año, marca el año; idempotente y con la fila del año
--     bloqueada. `api.anio_reabrir` rechaza un año limpiado.
--   · `app.tamano_base`, `app.avisar_almacenamiento` (pg_cron diario) y
--     `api.almacenamiento`: aviso interno a los administradores al superar el 70 %.
-- Reversión:  cron.unschedule('asistencia-qr-almacenamiento'); recrear api.anio_reabrir
--             de 20261028100100 y app.resumen_anio de 20261020100000; eliminar las
--             funciones, las columnas y las tablas nuevas.
--             Los datos borrados por una limpieza no se recuperan: para eso está la
--             exportación verificada y archivada fuera del sistema.
-- =============================================================================

-- 1. Estructura ---------------------------------------------------------------
create table app.exportacion_anio (
  id           uuid primary key default gen_random_uuid(),
  anio_id      uuid not null references app.anio_escolar (id) on delete restrict,
  huella       text not null,
  bytes        bigint not null,
  archivos     jsonb not null default '[]'::jsonb,
  generada_por uuid not null,
  generada_en  timestamptz not null default clock_timestamp(),
  constraint exportacion_anio_huella_valida check (huella ~ '^[0-9a-f]{64}$'),
  constraint exportacion_anio_bytes_validos check (bytes >= 0),
  constraint exportacion_anio_archivos_validos check (jsonb_typeof(archivos) = 'array')
);
comment on table app.exportacion_anio is
  'Exportaciones verificadas de un año cerrado: huella SHA-256 del ZIP con los reportes definitivos (N-191). El archivo no se guarda.';
alter table app.exportacion_anio enable row level security;
create index exportacion_anio_por_anio on app.exportacion_anio (anio_id, generada_en desc);

create table app.resumen_anio_aula_mes (
  anio_id                 uuid not null references app.anio_escolar (id) on delete restrict,
  aula_id                 uuid not null references app.aula (id) on delete restrict,
  grado                   smallint not null,
  seccion                 text not null,
  mes                     date not null,
  estudiantes             integer not null,
  puntuales               integer not null,
  tardanzas               integer not null,
  tardanzas_justificadas  integer not null,
  faltas                  integer not null,
  justificadas            integer not null,
  pendientes              integer not null,
  generado_en             timestamptz not null default clock_timestamp(),
  primary key (aula_id, mes)
);
comment on table app.resumen_anio_aula_mes is
  'Conteos agregados por aula y mes guardados antes de limpiar el año (§11.4: los agregados pueden conservarse).';
alter table app.resumen_anio_aula_mes enable row level security;

alter table app.anio_escolar
  add column limpiado_en    timestamptz,
  add column limpiado_por   uuid,
  add column exportacion_id uuid references app.exportacion_anio (id) on delete restrict,
  add constraint anio_escolar_limpieza_coherente check (
    (limpiado_en is null and limpiado_por is null and exportacion_id is null)
    or (limpiado_en is not null and limpiado_por is not null and exportacion_id is not null));
comment on column app.anio_escolar.limpiado_en is 'Cuándo se limpió el año (N-191). No es un estado: el año sigue CERRADO y no se reabre.';

create table app.almacenamiento_estado (
  unico          boolean primary key default true check (unico),
  encima         boolean not null default false,
  porcentaje     numeric,
  actualizado_en timestamptz not null default clock_timestamp()
);
comment on table app.almacenamiento_estado is 'Si el último aviso del 70 % sigue vigente (N-192): se avisa una vez por cruce.';
alter table app.almacenamiento_estado enable row level security;
insert into app.almacenamiento_estado default values;

-- 2. Funciones internas ----------------------------------------------------------
-- El resumen del año (lista de años, activar, cerrar, reabrir…) incluye la limpieza: así la
-- pantalla de años sabe qué año ya se limpió. Misma firma que 20261020100000.
create or replace function app.resumen_anio(p_anio_id uuid)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object(
    'id', a.id,
    'anio', a.anio,
    'inicio', a.inicio,
    'fin', a.fin,
    'estado', a.estado,
    'aulas', (select count(*) from app.aula x where x.anio_id = a.id and x.estado = 'ACTIVA'),
    'creado_en', a.creado_en,
    'limpiado_en', a.limpiado_en,
    'limpiado_por', a.limpiado_por,
    'exportacion_id', a.exportacion_id)
    from app.anio_escolar a where a.id = p_anio_id;
$$;

-- Elegibilidad según N-09: CERRADO, no limpiado y con dos años cerrados posteriores.
create function app.anio_limpieza_elegibilidad(p_anio app.anio_escolar)
returns jsonb
language sql
stable
set search_path = ''
as $$
  with posteriores as (
    select count(*)::int as n from app.anio_escolar x
     where x.anio > p_anio.anio and x.estado in ('CERRADO', 'REABIERTO'))
  select jsonb_build_object(
    'cerrados_posteriores', p.n,
    'requeridos', 2,
    'elegible', p_anio.estado = 'CERRADO' and p_anio.limpiado_en is null and p.n >= 2,
    'motivo_no_elegible',
      case
        when p_anio.limpiado_en is not null then 'ya_limpiado'
        when p_anio.estado <> 'CERRADO' then 'no_cerrado'
        when p.n < 2 then 'conservacion'
      end)
    from posteriores p;
$$;

-- Conteos de lo que la limpieza borra, seudonimiza y conserva.
create function app.anio_limpieza_conteos(p_anio app.anio_escolar)
returns jsonb
language sql
stable
set search_path = ''
as $$
  with aulas as (select id from app.aula where anio_id = p_anio.id)
  select jsonb_build_object(
    'por_borrar', jsonb_build_object(
      'hechos', (select count(*) from app.hecho_asistencia where aula_id in (select id from aulas)),
      'estados', (select count(*) from app.estado_diario where aula_id in (select id from aulas)),
      'cierres_diarios', (select count(*) from app.cierre_diario where aula_id in (select id from aulas)),
      'regularizaciones', (select count(*) from app.regularizacion where fecha between p_anio.inicio and p_anio.fin),
      'justificaciones', (select count(distinct j.id) from app.justificacion j
                           where not exists (select 1 from app.justificacion_fecha f
                                              where f.justificacion_id = j.id and f.fecha not between p_anio.inicio and p_anio.fin)
                             and exists (select 1 from app.justificacion_fecha f where f.justificacion_id = j.id)),
      'suspensiones', (select count(*) from app.suspension where desde >= p_anio.inicio and hasta <= p_anio.fin),
      'movimientos', (select count(*) from app.autorizacion_movimiento where fecha between p_anio.inicio and p_anio.fin),
      'incidencias', (select count(*) from app.incidencia where aula_id in (select id from aulas)),
      'casos', (select count(*) from app.caso_revision
                 where aula_id in (select id from aulas) or (aula_id is null and desde between p_anio.inicio and p_anio.fin)),
      'lotes', (select count(*) from app.lote_importacion where anio_id = p_anio.id),
      'avisos', (select count(*) from app.outbox where fecha between p_anio.inicio and p_anio.fin)),
    'por_seudonimizar', (select count(*) from app.cierre_mensual_fila f
                          join app.cierre_mensual c on c.id = f.cierre_id
                         where c.aula_id in (select id from aulas)),
    'se_conservan', jsonb_build_object(
      'estudiantes', (select count(distinct estudiante_id) from app.asignacion_estudiante where anio_id = p_anio.id),
      'cierres_mensuales', (select count(*) from app.cierre_mensual where aula_id in (select id from aulas)),
      'aulas', (select count(*) from aulas)));
$$;

create function app.exportaciones_del_anio(p_anio_id uuid)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', e.id, 'huella', e.huella, 'bytes', e.bytes, 'archivos', jsonb_array_length(e.archivos),
           'generada_por', e.generada_por, 'generada_en', e.generada_en) order by e.generada_en desc), '[]'::jsonb)
    from app.exportacion_anio e where e.anio_id = p_anio_id;
$$;

-- 3. RPC ----------------------------------------------------------------------------
create function api.anio_limpieza_vista_previa(p_anio_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_anio app.anio_escolar;
begin
  perform app.exigir_personal(array['ADMIN'], false);
  v_anio := app.anio_o_error(p_anio_id);
  return jsonb_build_object('anio', app.resumen_anio(p_anio_id))
      || app.anio_limpieza_elegibilidad(v_anio)
      || app.anio_limpieza_conteos(v_anio)
      || jsonb_build_object('exportaciones', app.exportaciones_del_anio(p_anio_id));
end;
$$;

create function api.exportacion_anio_registrar(
  p_operation_id uuid, p_anio_id uuid, p_huella text, p_bytes bigint, p_archivos jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor app.cuenta;
  v_anio app.anio_escolar;
  v_contenido jsonb;
  v_previo jsonb;
  v_id uuid;
  v_resultado jsonb;
begin
  v_actor := app.exigir_personal(array['ADMIN'], true);
  if p_huella !~ '^[0-9a-f]{64}$' then
    perform app.lanzar('huella_invalida', 'La huella de la exportación debe ser SHA-256 en hexadecimal.', 422);
  end if;
  if p_bytes is null or p_bytes < 0 or p_archivos is null or jsonb_typeof(p_archivos) <> 'array' then
    perform app.lanzar('exportacion_invalida', 'La exportación no tiene un tamaño o una lista de archivos válidos.', 422);
  end if;
  v_contenido := jsonb_build_object('anio_id', p_anio_id, 'huella', p_huella, 'bytes', p_bytes, 'archivos', p_archivos);
  v_previo := app.idempotencia_iniciar(p_operation_id, 'anio.exportar', v_contenido);
  if v_previo is not null then
    return v_previo;
  end if;
  v_anio := app.anio_o_error(p_anio_id);
  if v_anio.estado <> 'CERRADO' then
    perform app.lanzar('anio_no_cerrado', 'Solo se exporta un año cerrado.', 409);
  end if;
  insert into app.exportacion_anio (anio_id, huella, bytes, archivos, generada_por)
  values (p_anio_id, p_huella, p_bytes, p_archivos, v_actor.id)
  returning id into v_id;
  select jsonb_build_object('id', e.id, 'anio_id', e.anio_id, 'huella', e.huella, 'bytes', e.bytes,
                            'archivos', jsonb_array_length(e.archivos), 'generada_en', e.generada_en)
    into v_resultado from app.exportacion_anio e where e.id = v_id;
  perform app.auditar('anio.exportar', 'anio_escolar', p_anio_id::text, null, v_resultado, null);
  perform app.idempotencia_registrar(p_operation_id, 'anio.exportar', v_contenido, v_resultado);
  return v_resultado;
end;
$$;

create function api.anio_limpiar(p_operation_id uuid, p_anio_id uuid, p_exportacion_id uuid, p_motivo text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor app.cuenta;
  v_motivo text;
  v_anio app.anio_escolar;
  v_exportacion app.exportacion_anio;
  v_elegibilidad jsonb;
  v_contenido jsonb;
  v_previo jsonb;
  v_cerrado_en timestamptz;
  v_aulas uuid[];
  v_justificaciones uuid[];
  v_borrado jsonb := '{}'::jsonb;
  v_n integer;
  v_resumen integer;
  v_seudonimizadas integer;
  v_resultado jsonb;
begin
  v_actor := app.exigir_personal(array['ADMIN'], true);
  v_motivo := app.exigir_motivo(p_motivo);
  v_contenido := jsonb_build_object('anio_id', p_anio_id, 'exportacion_id', p_exportacion_id, 'motivo', v_motivo);
  v_previo := app.idempotencia_iniciar(p_operation_id, 'anio.limpiar', v_contenido);
  if v_previo is not null then
    return v_previo;
  end if;

  -- Primero se bloquea la fila del año y después se revisa (lección de F13a).
  perform 1 from app.anio_escolar where id = p_anio_id for update;
  v_anio := app.anio_o_error(p_anio_id);
  v_elegibilidad := app.anio_limpieza_elegibilidad(v_anio);
  if v_anio.limpiado_en is not null then
    perform app.lanzar('anio_ya_limpiado', 'Este año ya fue limpiado.', 409);
  end if;
  if v_anio.estado <> 'CERRADO' then
    perform app.lanzar('anio_no_cerrado', 'Solo se limpia un año cerrado.', 409);
  end if;
  if not (v_elegibilidad ->> 'elegible')::boolean then
    perform app.lanzar('anio_en_conservacion',
      'Este año todavía no se puede limpiar: se conservan en línea el año actual y los dos últimos cerrados.', 409);
  end if;

  -- Exportación verificada: del mismo año y posterior a su último cierre.
  select * into v_exportacion from app.exportacion_anio where id = p_exportacion_id;
  if v_exportacion.id is null then
    perform app.lanzar('exportacion_requerida', 'Antes de limpiar hay que exportar el año y archivar la exportación.', 409);
  end if;
  if v_exportacion.anio_id <> p_anio_id then
    perform app.lanzar('exportacion_de_otro_anio', 'La exportación indicada no corresponde a este año.', 409);
  end if;
  select max(ocurrido_en) into v_cerrado_en from app.auditoria
   where accion = 'anio.cerrar' and entidad = 'anio_escolar' and entidad_id = p_anio_id::text;
  if v_cerrado_en is not null and v_exportacion.generada_en < v_cerrado_en then
    perform app.lanzar('exportacion_anterior_al_cierre', 'La exportación es anterior al último cierre del año: vuelve a exportar.', 409);
  end if;

  select coalesce(array_agg(id), '{}') into v_aulas from app.aula where anio_id = p_anio_id;

  -- a) Resumen agregado por aula y mes, antes de borrar.
  insert into app.resumen_anio_aula_mes
    (anio_id, aula_id, grado, seccion, mes, estudiantes, puntuales, tardanzas, tardanzas_justificadas, faltas, justificadas, pendientes)
  select p_anio_id, e.aula_id, a.grado, a.seccion, date_trunc('month', e.fecha)::date,
         count(distinct e.estudiante_id),
         count(*) filter (where e.clasificacion_final = 'PUNTUAL'),
         count(*) filter (where e.clasificacion_final = 'TARDANZA'),
         count(*) filter (where e.clasificacion_final = 'TARDANZA_JUSTIFICADA'),
         count(*) filter (where e.clasificacion_final = 'FALTA'),
         count(*) filter (where e.clasificacion_final = 'JUSTIFICADA'),
         count(*) filter (where e.clasificacion_final = 'PENDIENTE')
    from app.estado_diario e join app.aula a on a.id = e.aula_id
   where e.aula_id = any (v_aulas)
   group by e.aula_id, a.grado, a.seccion, date_trunc('month', e.fecha)
  on conflict (aula_id, mes) do nothing;
  get diagnostics v_resumen = row_count;

  -- b) Seudonimizar las instantáneas: quedan el UUID, el orden y las celdas.
  update app.cierre_mensual_fila f set apellidos = '', nombres = '', documento = null
    from app.cierre_mensual c
   where c.id = f.cierre_id and c.aula_id = any (v_aulas)
     and (f.apellidos <> '' or f.nombres <> '' or f.documento is not null);
  get diagnostics v_seudonimizadas = row_count;

  -- c) Borrar los registros operativos del año, respetando las referencias.
  delete from app.entrega where outbox_id in (select id from app.outbox where fecha between v_anio.inicio and v_anio.fin);
  delete from app.outbox where fecha between v_anio.inicio and v_anio.fin;
  get diagnostics v_n = row_count; v_borrado := v_borrado || jsonb_build_object('avisos', v_n);

  delete from app.incidencia_evento where incidencia_id in (select id from app.incidencia where aula_id = any (v_aulas));
  delete from app.incidencia_destinatario where incidencia_id in (select id from app.incidencia where aula_id = any (v_aulas));
  delete from app.incidencia_estudiante where incidencia_id in (select id from app.incidencia where aula_id = any (v_aulas));
  delete from app.incidencia where aula_id = any (v_aulas);
  get diagnostics v_n = row_count; v_borrado := v_borrado || jsonb_build_object('incidencias', v_n);

  delete from app.caso_revision
   where aula_id = any (v_aulas) or (aula_id is null and desde between v_anio.inicio and v_anio.fin);
  get diagnostics v_n = row_count; v_borrado := v_borrado || jsonb_build_object('casos', v_n);

  delete from app.autorizacion_movimiento_estudiante
   where autorizacion_id in (select id from app.autorizacion_movimiento where fecha between v_anio.inicio and v_anio.fin);
  delete from app.autorizacion_movimiento where fecha between v_anio.inicio and v_anio.fin;
  get diagnostics v_n = row_count; v_borrado := v_borrado || jsonb_build_object('movimientos', v_n);

  delete from app.tarea_ejecucion where aula_id = any (v_aulas);

  delete from app.suspension_excepcion
   where suspension_id in (select id from app.suspension where desde >= v_anio.inicio and hasta <= v_anio.fin);
  delete from app.suspension where desde >= v_anio.inicio and hasta <= v_anio.fin;
  get diagnostics v_n = row_count; v_borrado := v_borrado || jsonb_build_object('suspensiones', v_n);

  delete from app.regularizacion where fecha between v_anio.inicio and v_anio.fin;
  get diagnostics v_n = row_count; v_borrado := v_borrado || jsonb_build_object('regularizaciones', v_n);

  delete from app.estado_diario_historial where fecha between v_anio.inicio and v_anio.fin;
  delete from app.estado_diario where aula_id = any (v_aulas);
  get diagnostics v_n = row_count; v_borrado := v_borrado || jsonb_build_object('estados', v_n);

  -- Justificaciones: se borran las fechas del año y después las justificaciones que se
  -- quedaron sin fechas (las que también cubrían otro año se conservan).
  with borradas as (
    delete from app.justificacion_fecha where fecha between v_anio.inicio and v_anio.fin
    returning justificacion_id)
  select coalesce(array_agg(distinct justificacion_id), '{}') into v_justificaciones from borradas;
  delete from app.justificacion j
   where j.id = any (v_justificaciones)
     and not exists (select 1 from app.justificacion_fecha f where f.justificacion_id = j.id)
     and not exists (select 1 from app.regularizacion r where r.justificacion_id = j.id);
  get diagnostics v_n = row_count; v_borrado := v_borrado || jsonb_build_object('justificaciones', v_n);

  delete from app.hecho_asistencia where aula_id = any (v_aulas);
  get diagnostics v_n = row_count; v_borrado := v_borrado || jsonb_build_object('hechos', v_n);

  delete from app.cierre_diario where aula_id = any (v_aulas);
  get diagnostics v_n = row_count; v_borrado := v_borrado || jsonb_build_object('cierres_diarios', v_n);

  delete from app.asignacion_anulada where anio_id = p_anio_id;
  delete from app.compensacion_lote where lote_id in (select id from app.lote_importacion where anio_id = p_anio_id);
  delete from app.lote_fila where lote_id in (select id from app.lote_importacion where anio_id = p_anio_id);
  delete from app.lote_importacion where anio_id = p_anio_id;
  get diagnostics v_n = row_count; v_borrado := v_borrado || jsonb_build_object('lotes', v_n);

  -- d) Marcar el año.
  update app.anio_escolar
     set limpiado_en = clock_timestamp(), limpiado_por = v_actor.id, exportacion_id = p_exportacion_id
   where id = p_anio_id;

  v_resultado := jsonb_build_object(
    'anio', app.resumen_anio(p_anio_id),
    'borrado', v_borrado,
    'seudonimizadas', v_seudonimizadas,
    'resumen_filas', v_resumen,
    'exportacion_id', p_exportacion_id);
  perform app.auditar('anio.limpiar', 'anio_escolar', p_anio_id::text,
    jsonb_build_object('estado', v_anio.estado, 'limpiado_en', null), v_resultado, v_motivo);
  perform app.idempotencia_registrar(p_operation_id, 'anio.limpiar', v_contenido, v_resultado);
  return v_resultado;
end;
$$;

-- Un año limpiado no se reabre (misma firma que 20261028100100).
create or replace function api.anio_reabrir(p_operation_id uuid, p_anio_id uuid, p_motivo text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_motivo text;
  v_anio app.anio_escolar;
  v_contenido jsonb;
  v_previo jsonb;
  v_antes jsonb;
  v_resultado jsonb;
begin
  perform app.exigir_personal(array['ADMIN'], true);
  v_motivo := app.exigir_motivo(p_motivo);
  v_contenido := jsonb_build_object('anio_id', p_anio_id, 'motivo', v_motivo);
  v_previo := app.idempotencia_iniciar(p_operation_id, 'anio.reabrir', v_contenido);
  if v_previo is not null then
    return v_previo;
  end if;
  perform 1 from app.anio_escolar order by anio for update;
  v_anio := app.anio_o_error(p_anio_id);
  if v_anio.limpiado_en is not null then
    perform app.lanzar('anio_limpiado', 'Un año limpiado no se puede reabrir.', 409);
  end if;
  if v_anio.estado <> 'CERRADO' then
    perform app.lanzar('anio_no_cerrado', 'Solo se reabre un año cerrado.', 409);
  end if;
  v_antes := app.resumen_anio(p_anio_id);
  update app.anio_escolar set estado = 'REABIERTO' where id = p_anio_id;
  v_resultado := app.resumen_anio(p_anio_id);
  perform app.auditar('anio.reabrir', 'anio_escolar', p_anio_id::text, v_antes, v_resultado, v_motivo);
  perform app.idempotencia_registrar(p_operation_id, 'anio.reabrir', v_contenido, v_resultado);
  return v_resultado;
end;
$$;

-- 4. Almacenamiento (N-192) ------------------------------------------------------------
create function app.tamano_base(p_limite_bytes bigint default 524288000)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object(
    'bytes', pg_database_size(current_database()),
    'limite_bytes', p_limite_bytes,
    'porcentaje', round(pg_database_size(current_database())::numeric * 100 / greatest(p_limite_bytes, 1), 1));
$$;

-- Tarea diaria: un aviso por cruce del 70 %, sin repetir mientras siga encima.
create function app.avisar_almacenamiento(p_limite_bytes bigint default 524288000)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_medida jsonb;
  v_porcentaje numeric;
  v_estado app.almacenamiento_estado;
  v_avisados integer := 0;
begin
  perform app.iniciar_proceso_sistema('pg_cron:almacenamiento');
  v_medida := app.tamano_base(p_limite_bytes);
  v_porcentaje := (v_medida ->> 'porcentaje')::numeric;
  select * into v_estado from app.almacenamiento_estado for update;
  if v_porcentaje >= 70 and not v_estado.encima then
    insert into app.aviso_interno (destinatario_id, tipo, titulo, referencia, clave)
    select c.id, 'ALMACENAMIENTO',
           'La base de datos usa el ' || v_porcentaje || ' % del límite del plan: planifica la exportación y limpieza de años cerrados',
           v_medida, 'almacenamiento|' || to_char(clock_timestamp(), 'YYYY-MM-DD HH24:MI:SS.US')
      from app.cuenta c
     where c.tipo = 'PERSONAL' and c.estado = 'ACTIVA'
       and exists (select 1 from app.cuenta_rol r where r.cuenta_id = c.id and r.rol = 'ADMIN');
    get diagnostics v_avisados = row_count;
  end if;
  update app.almacenamiento_estado
     set encima = v_porcentaje >= 70, porcentaje = v_porcentaje, actualizado_en = clock_timestamp();
  return v_medida || jsonb_build_object('encima', v_porcentaje >= 70, 'avisados', v_avisados);
end;
$$;

create function api.almacenamiento()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform app.exigir_personal(array['ADMIN'], false);
  return app.tamano_base() || jsonb_build_object(
    'umbral_porcentaje', 70,
    'encima', (select encima from app.almacenamiento_estado),
    'medido_en', (select actualizado_en from app.almacenamiento_estado));
end;
$$;

select cron.schedule('asistencia-qr-almacenamiento', '45 8 * * *', 'select app.avisar_almacenamiento()');

-- 5. Privilegios -------------------------------------------------------------------------
revoke all on table app.exportacion_anio, app.resumen_anio_aula_mes, app.almacenamiento_estado
  from public, anon, authenticated, service_role;
revoke all on function app.anio_limpieza_elegibilidad(app.anio_escolar) from public, anon, authenticated, service_role;
revoke all on function app.anio_limpieza_conteos(app.anio_escolar) from public, anon, authenticated, service_role;
revoke all on function app.exportaciones_del_anio(uuid) from public, anon, authenticated, service_role;
revoke all on function app.tamano_base(bigint) from public, anon, authenticated, service_role;
revoke all on function app.avisar_almacenamiento(bigint) from public, anon, authenticated, service_role;
revoke all on function api.anio_limpieza_vista_previa(uuid) from public, anon, authenticated, service_role;
revoke all on function api.exportacion_anio_registrar(uuid, uuid, text, bigint, jsonb) from public, anon, authenticated, service_role;
revoke all on function api.anio_limpiar(uuid, uuid, uuid, text) from public, anon, authenticated, service_role;
revoke all on function api.almacenamiento() from public, anon, authenticated, service_role;
grant execute on function api.anio_limpieza_vista_previa(uuid) to authenticated;
grant execute on function api.exportacion_anio_registrar(uuid, uuid, text, bigint, jsonb) to authenticated;
grant execute on function api.anio_limpiar(uuid, uuid, uuid, text) to authenticated;
grant execute on function api.almacenamiento() to authenticated;
