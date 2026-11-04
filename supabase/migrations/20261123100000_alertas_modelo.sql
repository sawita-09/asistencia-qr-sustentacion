-- =============================================================================
-- Alertas tempranas de asistencia: modelo (F14, B1)
-- Requisitos: RF-ALE-01 a 07 · Base Maestra §6.16 y §10 · N-203 a N-208 · ADR-17
-- Qué hace:   crea la configuración de las alertas (fila única con los valores de
--             N-204), la tabla de alertas (una abierta por tipo y estudiante o aula,
--             N-206) y el registro de ejecuciones (N-207); amplía la limpieza del año
--             (N-191) para contar y borrar las alertas del año (N-208).
-- Reversión:  `drop table` de las tres tablas y volver a la versión anterior de
--             app.anio_limpieza_conteos y api.anio_limpiar (migración 20261120100000).
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Configuración (N-204): una sola fila; en F14 solo cambia por migración, salvo
--    el interruptor `activa` (N-207).
-- -----------------------------------------------------------------------------
create table app.alerta_configuracion (
  unico                     boolean primary key default true check (unico),
  activa                    boolean not null default true,
  ventana_reciente          integer not null default 10,
  ventana_reciente_minima   integer not null default 5,
  ventana_base              integer not null default 40,
  minimo_base_propia        integer not null default 20,
  minimo_base_aula_dias     integer not null default 15,
  pseudo_dias               integer not null default 10,
  probabilidad_minima       numeric not null default 0.02,
  umbral_probabilidad       numeric not null default 0.02,
  umbral_probabilidad_alta  numeric not null default 0.002,
  minimo_eventos            integer not null default 3,
  eventos_nivel_alta        integer not null default 5,
  factor_minimo             numeric not null default 2,
  racha_minima              integer not null default 3,
  vigencia_dias             integer not null default 14,
  aula_dia_atipico_pct      numeric not null default 40,
  aula_minimo_estudiantes   integer not null default 5,
  aula_ventana_reciente     integer not null default 5,
  aula_ventana_base         integer not null default 30,
  aula_desviacion_minima    numeric not null default 2,
  aula_z                    numeric not null default 2.5,
  aula_diferencia_puntos    numeric not null default 5,
  ejecuciones_dias          integer not null default 90,
  actualizada_por           uuid,
  actualizada_en            timestamptz not null default clock_timestamp(),
  motivo                    text,
  constraint alerta_configuracion_ventanas_validas check (
    ventana_reciente > 0 and ventana_reciente_minima between 1 and ventana_reciente
    and ventana_base > 0 and minimo_base_propia between 1 and ventana_base
    and minimo_base_aula_dias > 0 and pseudo_dias >= 0 and vigencia_dias > 0),
  constraint alerta_configuracion_umbrales_validos check (
    probabilidad_minima > 0 and probabilidad_minima < 1
    and umbral_probabilidad > 0 and umbral_probabilidad < 1
    and umbral_probabilidad_alta > 0 and umbral_probabilidad_alta <= umbral_probabilidad
    and minimo_eventos > 0 and eventos_nivel_alta >= minimo_eventos and factor_minimo >= 1 and racha_minima > 1),
  constraint alerta_configuracion_aula_valida check (
    aula_dia_atipico_pct > 0 and aula_dia_atipico_pct <= 100 and aula_minimo_estudiantes > 0
    and aula_ventana_reciente > 0 and aula_ventana_base > 0 and aula_desviacion_minima >= 0
    and aula_z > 0 and aula_diferencia_puntos >= 0 and ejecuciones_dias > 0)
);
comment on table app.alerta_configuracion is
  'Parámetros de la detección de patrones de asistencia (Base §6.16, N-204). Fila única.';
alter table app.alerta_configuracion enable row level security;
insert into app.alerta_configuracion default values;

-- -----------------------------------------------------------------------------
-- 2. Ejecuciones (N-207): una fila por cálculo, programado o bajo demanda.
-- -----------------------------------------------------------------------------
create table app.alerta_ejecucion (
  id             uuid primary key default gen_random_uuid(),
  instante       timestamptz not null default clock_timestamp(),
  fecha          date not null,
  origen         text not null,
  actor_id       uuid,
  estado         text not null,
  estudiantes    integer not null default 0,
  aulas          integer not null default 0,
  nuevas         integer not null default 0,
  actualizadas   integer not null default 0,
  caducadas      integer not null default 0,
  duracion_ms    integer,
  error          text,
  constraint alerta_ejecucion_origen_valido check (origen in ('PG_CRON', 'MANUAL')),
  constraint alerta_ejecucion_estado_valido check (estado in ('HECHA', 'OMITIDA', 'FALLO')),
  constraint alerta_ejecucion_error_coherente check ((estado = 'FALLO') = (error is not null))
);
comment on table app.alerta_ejecucion is
  'Registro de cada ejecución de la detección de alertas (Base §6.16, N-207). Se conservan 90 días.';
alter table app.alerta_ejecucion enable row level security;
create index alerta_ejecucion_por_instante on app.alerta_ejecucion (instante desc);

-- -----------------------------------------------------------------------------
-- 3. Alertas (N-203, N-205, N-206).
-- -----------------------------------------------------------------------------
create table app.alerta_asistencia (
  id                uuid primary key default gen_random_uuid(),
  tipo              text not null,
  anio_id           uuid not null references app.anio_escolar (id) on delete restrict,
  aula_id           uuid not null references app.aula (id) on delete restrict,
  estudiante_id     uuid references app.estudiante (id) on delete restrict,
  estado            text not null default 'ABIERTA',
  nivel             text not null,
  desde             date not null,
  hasta             date not null,
  cifras            jsonb not null default '{}'::jsonb,
  explicacion       text not null,
  detectada_en      timestamptz not null default clock_timestamp(),
  actualizada_en    timestamptz not null default clock_timestamp(),
  actualizaciones   integer not null default 0,
  ejecucion_id      uuid references app.alerta_ejecucion (id) on delete set null,
  cerrada_en        timestamptz,
  cerrada_por       uuid,
  nota              text,
  motivo            text,
  motivo_caducidad  text,
  constraint alerta_tipo_valido check (tipo in ('FALTAS', 'TARDANZAS', 'RACHA_FALTAS', 'AULA_FALTAS')),
  constraint alerta_estado_valido check (estado in ('ABIERTA', 'REVISADA', 'DESCARTADA', 'CADUCADA')),
  constraint alerta_nivel_valido check (nivel in ('ALTA', 'MEDIA')),
  constraint alerta_sujeto_coherente check ((tipo = 'AULA_FALTAS') = (estudiante_id is null)),
  constraint alerta_periodo_valido check (desde <= hasta),
  constraint alerta_nota_valida check (nota is null or char_length(nota) <= 500),
  constraint alerta_caducidad_valida check (motivo_caducidad is null or motivo_caducidad in
    ('YA_NO_SE_CUMPLE', 'SIN_ASIGNACION', 'AULA_INHABILITADA', 'ANIO_NO_ACTIVO')),
  constraint alerta_cierre_coherente check (
    (estado = 'ABIERTA' and cerrada_en is null and cerrada_por is null and nota is null and motivo is null and motivo_caducidad is null)
    or (estado = 'REVISADA' and cerrada_en is not null and cerrada_por is not null and motivo is null and motivo_caducidad is null)
    or (estado = 'DESCARTADA' and cerrada_en is not null and cerrada_por is not null and motivo is not null and nota is null and motivo_caducidad is null)
    or (estado = 'CADUCADA' and cerrada_en is not null and cerrada_por is null and motivo_caducidad is not null and nota is null and motivo is null))
);
comment on table app.alerta_asistencia is
  'Alertas tempranas de patrones de asistencia (Base §6.16). Una abierta por tipo y estudiante o aula (N-206).';
alter table app.alerta_asistencia enable row level security;
create unique index alerta_abierta_por_estudiante on app.alerta_asistencia (tipo, estudiante_id)
  where estado = 'ABIERTA' and estudiante_id is not null;
create unique index alerta_abierta_por_aula on app.alerta_asistencia (tipo, aula_id)
  where estado = 'ABIERTA' and estudiante_id is null;
create index alerta_por_estado on app.alerta_asistencia (estado, nivel, actualizada_en desc);
create index alerta_por_estudiante on app.alerta_asistencia (estudiante_id, detectada_en desc);
create index alerta_por_aula on app.alerta_asistencia (aula_id, detectada_en desc);
create index alerta_por_anio on app.alerta_asistencia (anio_id);

-- -----------------------------------------------------------------------------
-- 4. Limpieza del año (N-208 precisa N-191): se cuentan y se borran las alertas.
--    Misma firma y cuerpo que 20261120100000, más las alertas.
-- -----------------------------------------------------------------------------
create or replace function app.anio_limpieza_conteos(p_anio app.anio_escolar)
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
      'avisos', (select count(*) from app.outbox where fecha between p_anio.inicio and p_anio.fin),
      'alertas', (select count(*) from app.alerta_asistencia where anio_id = p_anio.id)),
    'por_seudonimizar', (select count(*) from app.cierre_mensual_fila f
                          join app.cierre_mensual c on c.id = f.cierre_id
                         where c.aula_id in (select id from aulas)),
    'se_conservan', jsonb_build_object(
      'estudiantes', (select count(distinct estudiante_id) from app.asignacion_estudiante where anio_id = p_anio.id),
      'cierres_mensuales', (select count(*) from app.cierre_mensual where aula_id in (select id from aulas)),
      'aulas', (select count(*) from aulas)));
$$;

create or replace function api.anio_limpiar(p_operation_id uuid, p_anio_id uuid, p_exportacion_id uuid, p_motivo text)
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

  -- Alertas de asistencia del año (N-208).
  delete from app.alerta_asistencia where anio_id = p_anio_id;
  get diagnostics v_n = row_count; v_borrado := v_borrado || jsonb_build_object('alertas', v_n);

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

-- -----------------------------------------------------------------------------
-- 5. Privilegios: nada para los roles de la aplicación sobre las tablas; las
--    funciones reemplazadas conservan los suyos y se reafirman.
-- -----------------------------------------------------------------------------
revoke all on table app.alerta_configuracion from public, anon, authenticated, service_role;
revoke all on table app.alerta_asistencia from public, anon, authenticated, service_role;
revoke all on table app.alerta_ejecucion from public, anon, authenticated, service_role;
revoke all on function app.anio_limpieza_conteos(app.anio_escolar) from public, anon, authenticated, service_role;
revoke all on function api.anio_limpiar(uuid, uuid, uuid, text) from public, anon, authenticated, service_role;
grant execute on function api.anio_limpiar(uuid, uuid, uuid, text) to authenticated;
