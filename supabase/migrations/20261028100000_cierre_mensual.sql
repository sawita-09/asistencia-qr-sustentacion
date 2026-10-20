-- =============================================================================
-- Cierre mensual versionado, reapertura, mes cerrado y avisos internos
-- Requisitos: RF-MES-01 a RF-MES-05, RF-JUS-03, RF-COR-03, RF-ASI-15,
--             invariantes 10 y 11 · Base Maestra §6.9, §7.8, §10 · N-14, N-29,
--             N-30 · escenarios E-18, E-22
-- Qué hace:
--   - app.matriz_mensual(aula, mes): la matriz del mes (una fila por
--     estudiante en orden alfabético y una celda por día con su símbolo
--     . F T J U P o vacío, y los sombreados: día no académico, sin
--     matrícula, trasladado, retirado, fallecido). Una sola fuente para la
--     vista previa, la instantánea del cierre y el reporte preliminar.
--   - app.cierre_mensual (+ filas): instantánea versionada por aula y mes con
--     nombres, documento y orden tal como se mostraron. Una versión VIGENTE
--     como máximo; reabrir la marca SUSTITUIDA (nunca se borra) y el próximo
--     cierre crea otra.
--   - Cerrar (ADMIN y AUXILIAR) exige que el mes haya terminado, todos sus
--     días de clases cerrados y ninguna clasificación pendiente; las salidas
--     sin registrar son observaciones. Reabrir: solo ADMIN, con motivo.
--   - Mes cerrado (RF-MES-03): app.periodo_abierto_o_error lo rechaza (y con
--     ello justificaciones, correcciones, contingencia y cierres diarios);
--     triggers impiden cambiar calendario, horario de excepción y
--     asignaciones que afecten fechas de un mes cerrado. Excepción: una salida
--     manual con motivo (no altera el reporte).
--   - app.aviso_interno: al cerrar se avisa a los administradores activos,
--     sin duplicados (RF-MES-05). api.meses_pendientes_cierre informa los
--     meses terminados sin cerrar.
-- Reversión:  no aplica (estructura nueva; las funciones se reemplazan con la
--             misma firma).
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Estructura
-- -----------------------------------------------------------------------------
create table app.cierre_mensual (
  id                 uuid primary key default gen_random_uuid(),
  aula_id            uuid not null references app.aula (id) on delete restrict,
  mes                date not null,
  version            integer not null,
  estado             text not null default 'VIGENTE',
  dias               jsonb not null,
  resumen            jsonb not null,
  cerrado_por        uuid not null,
  cerrado_en         timestamptz not null default clock_timestamp(),
  sustituido_por     uuid,
  sustituido_en      timestamptz,
  motivo_reapertura  text,
  constraint cierre_mensual_mes_valido check (mes = date_trunc('month', mes)::date),
  constraint cierre_mensual_estado_valido check (estado in ('VIGENTE', 'SUSTITUIDA')),
  constraint cierre_mensual_reapertura_coherente check (
    (estado = 'VIGENTE' and sustituido_en is null and motivo_reapertura is null)
    or (estado = 'SUSTITUIDA' and sustituido_en is not null and motivo_reapertura is not null)),
  constraint cierre_mensual_version_unica unique (aula_id, mes, version)
);
comment on table app.cierre_mensual is
  'Cierre mensual por aula (Base §7.8): instantánea versionada; una VIGENTE como máximo; reabrir la sustituye.';
alter table app.cierre_mensual enable row level security;
create unique index cierre_mensual_vigente_unico on app.cierre_mensual (aula_id, mes) where estado = 'VIGENTE';

create table app.cierre_mensual_fila (
  cierre_id      uuid not null references app.cierre_mensual (id) on delete restrict,
  orden          integer not null,
  estudiante_id  uuid not null references app.estudiante (id) on delete restrict,
  codigo         text not null,
  apellidos      text not null,
  nombres        text not null,
  documento      jsonb,
  celdas         jsonb not null,
  primary key (cierre_id, orden)
);
comment on table app.cierre_mensual_fila is
  'Fila de la instantánea: nombres, documento y orden tal como se mostraron (RF-MES-02, N-14).';
alter table app.cierre_mensual_fila enable row level security;

create table app.aviso_interno (
  id              uuid primary key default gen_random_uuid(),
  destinatario_id uuid not null,
  tipo            text not null,
  titulo          text not null,
  referencia      jsonb not null default '{}'::jsonb,
  clave           text not null,
  creado_en       timestamptz not null default clock_timestamp(),
  leido_en        timestamptz,
  constraint aviso_interno_sin_duplicados unique (destinatario_id, clave)
);
comment on table app.aviso_interno is 'Bandeja de avisos dentro de la aplicación (RF-MES-05). Sin duplicados por clave.';
alter table app.aviso_interno enable row level security;
create index aviso_interno_destinatario_idx on app.aviso_interno (destinatario_id, creado_en desc);

-- -----------------------------------------------------------------------------
-- Mes cerrado y periodo abierto (invariante 11)
-- -----------------------------------------------------------------------------
create function app.mes_cerrado(p_aula_id uuid, p_fecha date)
returns boolean
language sql
stable
set search_path = ''
as $$
  select exists (select 1 from app.cierre_mensual c
                  where c.aula_id = p_aula_id and c.mes = date_trunc('month', p_fecha)::date
                    and c.estado = 'VIGENTE');
$$;

create function app.anio_abierto_o_error(p_aula_id uuid, p_fecha date)
returns void
language plpgsql
set search_path = ''
as $$
begin
  if exists (select 1 from app.aula x join app.anio_escolar a on a.id = x.anio_id
              where x.id = p_aula_id and a.estado = 'CERRADO' and p_fecha between a.inicio and a.fin) then
    perform app.lanzar('periodo_cerrado', 'El periodo de esa fecha está cerrado: no admite cambios.', 409);
  end if;
end;
$$;

-- F8 la creó con «año no cerrado»; F9 añade el cierre mensual del aula.
create or replace function app.periodo_abierto_o_error(p_aula_id uuid, p_fecha date)
returns void
language plpgsql
set search_path = ''
as $$
begin
  perform app.anio_abierto_o_error(p_aula_id, p_fecha);
  if app.mes_cerrado(p_aula_id, p_fecha) then
    perform app.lanzar('periodo_cerrado',
      'El mes de esa fecha ya está cerrado para el aula: un administrador debe reabrirlo para cambiarlo.', 409);
  end if;
end;
$$;

-- Calendario y excepciones de horario: rechazo si alguna aula del alcance tiene el mes cerrado.
create function app.tg_excepcion_en_mes_abierto()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_fila record := case when tg_op = 'DELETE' then old else new end;
  v_aulas integer;
begin
  select count(*) into v_aulas
    from app.aula x
   where x.anio_id = v_fila.anio_id
     and app.alcance_abarca_aula(v_fila.alcance, v_fila.grado, v_fila.aula_id, x.id)
     and app.mes_cerrado(x.id, v_fila.fecha);
  if v_aulas > 0 then
    perform app.lanzar('periodo_cerrado',
      'El mes de esa fecha ya está cerrado para ' || v_aulas || ' aula(s): un administrador debe reabrirlo para cambiar el calendario.', 409);
  end if;
  return v_fila;
end;
$$;

create trigger calendario_excepcion_mes_abierto
  before insert or delete on app.calendario_excepcion
  for each row execute function app.tg_excepcion_en_mes_abierto();
create trigger horario_excepcion_mes_abierto
  before insert or delete on app.horario_excepcion
  for each row execute function app.tg_excepcion_en_mes_abierto();

-- ¿Alguno de los días cambiados cae en un mes cerrado del aula?
create function app.dias_en_mes_cerrado(p_aula_id uuid, p_dias datemultirange)
returns boolean
language sql
stable
set search_path = ''
as $$
  select exists (select 1 from app.cierre_mensual c
                  where c.aula_id = p_aula_id and c.estado = 'VIGENTE'
                    and p_dias && daterange(c.mes, (c.mes + interval '1 month')::date));
$$;

-- Asignaciones: rechazo si el cambio afecta días de un mes cerrado (E-18).
create function app.tg_asignacion_en_mes_abierto()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_afecta boolean := false;
begin
  if tg_op = 'INSERT' then
    v_afecta := app.dias_en_mes_cerrado(new.aula_id, datemultirange(new.vigencia));
  elsif tg_op = 'DELETE' then
    v_afecta := app.dias_en_mes_cerrado(old.aula_id, datemultirange(old.vigencia));
  elsif new.aula_id = old.aula_id then
    v_afecta := app.dias_en_mes_cerrado(new.aula_id,
      (datemultirange(old.vigencia) - datemultirange(new.vigencia))
      + (datemultirange(new.vigencia) - datemultirange(old.vigencia)));
  else
    v_afecta := app.dias_en_mes_cerrado(old.aula_id, datemultirange(old.vigencia))
             or app.dias_en_mes_cerrado(new.aula_id, datemultirange(new.vigencia));
  end if;
  if v_afecta then
    perform app.lanzar('periodo_cerrado',
      'Ese cambio afecta días de un mes ya cerrado del aula: un administrador debe reabrirlo primero.', 409);
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end;
$$;

create trigger asignacion_estudiante_mes_abierto
  before insert or update or delete on app.asignacion_estudiante
  for each row execute function app.tg_asignacion_en_mes_abierto();

-- -----------------------------------------------------------------------------
-- Matriz del mes (una sola fuente: vista previa, instantánea y preliminar)
-- -----------------------------------------------------------------------------
create function app.simbolo_clasificacion(p_clasificacion text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case p_clasificacion
    when 'PUNTUAL' then '.' when 'TARDANZA' then 'T' when 'FALTA' then 'F'
    when 'JUSTIFICADA' then 'J' when 'TARDANZA_JUSTIFICADA' then 'U' when 'PENDIENTE' then 'P'
    else '' end;
$$;

-- Sombreado de una fila fuera de su asignación (N-30: el cambio de sección es «trasladado»).
create function app.sombra_por_causa(p_causa text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case p_causa
    when 'CAMBIO_AULA' then 'TRASLADADO' when 'TRASLADO_OTRA_IE' then 'TRASLADADO'
    when 'RETIRO' then 'RETIRADO' when 'FALLECIMIENTO' then 'FALLECIDO'
    else 'SIN_MATRICULA' end;
$$;

create function app.matriz_mensual(p_aula_id uuid, p_mes date)
returns jsonb
language sql
stable
set search_path = ''
as $$
  with mes as (
    select date_trunc('month', p_mes)::date as inicio,
           (date_trunc('month', p_mes) + interval '1 month - 1 day')::date as fin
  ),
  dias as (
    select d::date as fecha, extract(day from d)::int as dia,
           (array['L', 'M', 'X', 'J', 'V', 'S', 'D'])[extract(isodow from d)::int] as inicial,
           (select lectivo from app.dia_escolar(p_aula_id, d::date)) as lectivo
      from mes, generate_series(mes.inicio, mes.fin, interval '1 day') d
  ),
  estudiantes as (
    select e.id, e.codigo, e.apellidos, e.nombres, e.numero,
           row_number() over (order by app.texto_busqueda(e.apellidos), app.texto_busqueda(e.nombres), e.numero) as orden
      from app.estudiante e, mes
     where exists (select 1 from app.asignacion_estudiante s
                    where s.estudiante_id = e.id and s.aula_id = p_aula_id
                      and s.vigencia && daterange(mes.inicio, mes.fin + 1))
  ),
  celdas as (
    select es.id as estudiante_id, d.dia,
           case
             when not d.lectivo then jsonb_build_object('s', '', 'z', 'NO_ACADEMICO')
             when a.id is null then jsonb_build_object('s', '', 'z',
               coalesce((select app.sombra_por_causa(t.causa_termino) from app.asignacion_estudiante t
                          where t.estudiante_id = es.id and t.aula_id = p_aula_id and upper(t.vigencia) <= d.fecha
                          order by upper(t.vigencia) desc limit 1), 'SIN_MATRICULA'))
             else jsonb_build_object('s', app.simbolo_clasificacion(ed.clasificacion_final), 'z', null)
           end as celda
      from estudiantes es
      cross join dias d
      left join app.asignacion_estudiante a
        on a.estudiante_id = es.id and a.aula_id = p_aula_id and a.vigencia @> d.fecha
      left join app.estado_diario ed
        on ed.estudiante_id = es.id and ed.fecha = d.fecha and ed.aula_id = p_aula_id
  )
  select jsonb_build_object(
    'aula_id', p_aula_id,
    'mes', (select inicio from mes),
    'dias', (select jsonb_agg(jsonb_build_object('dia', dia, 'fecha', fecha, 'inicial', inicial, 'lectivo', lectivo)
                              order by dia) from dias),
    'filas', coalesce((select jsonb_agg(jsonb_build_object(
                 'orden', es.orden, 'estudiante_id', es.id, 'codigo', es.codigo,
                 'apellidos', es.apellidos, 'nombres', es.nombres,
                 'documento', app.documento_principal(es.id),
                 'celdas', (select jsonb_agg(c.celda order by c.dia) from celdas c where c.estudiante_id = es.id))
               order by es.orden) from estudiantes es), '[]'::jsonb));
$$;

-- -----------------------------------------------------------------------------
-- Evaluación para el cierre (misma consulta para la vista previa y el cierre)
-- -----------------------------------------------------------------------------
create function app.evaluar_cierre_mensual(p_aula_id uuid, p_mes date)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_inicio date := date_trunc('month', p_mes)::date;
  v_fin date := (date_trunc('month', p_mes) + interval '1 month - 1 day')::date;
  v_cierre app.cierre_mensual;
  v_sin_cerrar jsonb;
  v_pendientes integer;
  v_salidas integer;
  v_estado text;
begin
  select * into v_cierre from app.cierre_mensual where aula_id = p_aula_id and mes = v_inicio and estado = 'VIGENTE';
  -- Días de clases con estudiantes asignados y sin cierre diario vigente.
  select coalesce(jsonb_agg(d.fecha order by d.fecha), '[]'::jsonb) into v_sin_cerrar
    from (select g::date as fecha from generate_series(v_inicio, v_fin, interval '1 day') g) d
   where (select lectivo from app.dia_escolar(p_aula_id, d.fecha))
     and exists (select 1 from app.asignacion_estudiante s where s.aula_id = p_aula_id and s.vigencia @> d.fecha)
     and not exists (select 1 from app.cierre_diario c where c.aula_id = p_aula_id and c.fecha = d.fecha
                        and c.deshecho_en is null);
  select count(*) into v_pendientes from app.estado_diario e
   where e.aula_id = p_aula_id and e.fecha between v_inicio and v_fin and e.clasificacion_final = 'PENDIENTE';
  select count(*) into v_salidas from app.hecho_asistencia h
   where h.aula_id = p_aula_id and h.fecha between v_inicio and v_fin
     and h.tipo in ('INGRESO', 'PRESENCIA_CONFIRMADA') and h.anulado_en is null
     and not exists (select 1 from app.hecho_asistencia s
                      where s.estudiante_id = h.estudiante_id and s.fecha = h.fecha and s.anulado_en is null
                        and s.tipo in ('SALIDA_REGULAR', 'SALIDA_MANUAL'));

  v_estado := case
    when v_cierre.id is not null then 'YA_CERRADO'
    when v_fin >= app.fecha_escolar() then 'MES_EN_CURSO'
    when exists (select 1 from app.aula x join app.anio_escolar a on a.id = x.anio_id
                  where x.id = p_aula_id and a.estado = 'CERRADO') then 'ANIO_CERRADO'
    when jsonb_array_length(v_sin_cerrar) > 0 then 'DIAS_SIN_CERRAR'
    when v_pendientes > 0 then 'PENDIENTES'
    else 'LISTO' end;

  return jsonb_build_object(
    'aula_id', p_aula_id,
    'aula', (select app.nombre_aula(grado, seccion) from app.aula where id = p_aula_id),
    'mes', v_inicio,
    'estado', v_estado,
    'dias_sin_cerrar', v_sin_cerrar,
    'pendientes', v_pendientes,
    'salidas_sin_registrar', v_salidas,
    'estudiantes', (select count(distinct s.estudiante_id) from app.asignacion_estudiante s
                     where s.aula_id = p_aula_id and s.vigencia && daterange(v_inicio, v_fin + 1)),
    'cierre', case when v_cierre.id is null then null else jsonb_build_object(
      'id', v_cierre.id, 'version', v_cierre.version, 'cerrado_en', v_cierre.cerrado_en,
      'cerrado_por', app.nombre_cuenta(v_cierre.cerrado_por)) end,
    'version_anterior', (select max(version) from app.cierre_mensual where aula_id = p_aula_id and mes = v_inicio));
end;
$$;

-- Aulas del año cuyo rango abarca el mes, dentro del alcance.
create function app.aulas_del_mes(p_alcance text, p_aula_id uuid, p_grado integer, p_mes date)
returns setof app.aula
language sql
stable
set search_path = ''
as $$
  select x.* from app.aula x
  join app.anio_escolar a on a.id = x.anio_id
  where daterange(a.inicio, a.fin + 1) && daterange(date_trunc('month', p_mes)::date,
                                                    (date_trunc('month', p_mes) + interval '1 month')::date)
    and (p_alcance = 'SECUNDARIA'
         or (p_alcance = 'GRADO' and x.grado = p_grado)
         or (p_alcance = 'AULA' and x.id = p_aula_id))
  order by x.grado, x.seccion;
$$;

create function app.validar_alcance_mensual(p_alcance text, p_aula_id uuid, p_grado integer, p_mes date)
returns void
language plpgsql
set search_path = ''
as $$
begin
  if p_alcance is null or p_alcance not in ('AULA', 'GRADO', 'SECUNDARIA') then
    perform app.lanzar('alcance_invalido', 'El alcance debe ser AULA, GRADO o SECUNDARIA.', 422);
  end if;
  if p_alcance = 'AULA' then
    perform app.aula_o_error(p_aula_id);
  end if;
  if p_alcance = 'GRADO' and (p_grado is null or not exists (select 1 from app.grado where numero = p_grado)) then
    perform app.lanzar('grado_invalido', 'El grado debe estar entre 1 y 5.', 422);
  end if;
  if p_mes is null then
    perform app.lanzar('mes_requerido', 'Indica el mes.', 422);
  end if;
end;
$$;

-- -----------------------------------------------------------------------------
-- RPC
-- -----------------------------------------------------------------------------
create function api.cierre_mensual_vista_previa(p_mes date, p_alcance text, p_aula_id uuid default null, p_grado integer default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform app.exigir_personal(array['ADMIN', 'AUXILIAR'], false);
  perform app.validar_alcance_mensual(p_alcance, p_aula_id, p_grado, p_mes);
  return jsonb_build_object(
    'mes', date_trunc('month', p_mes)::date,
    'alcance', p_alcance,
    'aulas', coalesce((select jsonb_agg(app.evaluar_cierre_mensual(x.id, p_mes))
                         from app.aulas_del_mes(p_alcance, p_aula_id, p_grado, p_mes) x), '[]'::jsonb));
end;
$$;

-- RF-MES-01/02/05: cierra cada aula LISTA (resultado individual), con su instantánea y aviso.
create function api.cierre_mensual_ejecutar(
  p_operation_id uuid,
  p_mes date,
  p_alcance text,
  p_aula_id uuid default null,
  p_grado integer default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor app.cuenta;
  v_mes date := date_trunc('month', p_mes)::date;
  v_contenido jsonb;
  v_previo jsonb;
  v_aula app.aula;
  v_eval jsonb;
  v_matriz jsonb;
  v_cierre_id uuid;
  v_version integer;
  v_resultados jsonb := '[]'::jsonb;
begin
  v_actor := app.exigir_personal(array['ADMIN', 'AUXILIAR'], true);
  perform app.validar_alcance_mensual(p_alcance, p_aula_id, p_grado, p_mes);
  v_contenido := jsonb_build_object('mes', v_mes, 'alcance', p_alcance, 'aula_id', p_aula_id, 'grado', p_grado);
  v_previo := app.idempotencia_iniciar(p_operation_id, 'cierre_mensual.ejecutar', v_contenido);
  if v_previo is not null then
    return v_previo;
  end if;

  for v_aula in select * from app.aulas_del_mes(p_alcance, p_aula_id, p_grado, v_mes) loop
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('cierre_mensual|' || v_aula.id::text || '|' || v_mes::text, 7));
    v_eval := app.evaluar_cierre_mensual(v_aula.id, v_mes);
    if v_eval ->> 'estado' <> 'LISTO' then
      v_resultados := v_resultados || v_eval;
      continue;
    end if;

    v_matriz := app.matriz_mensual(v_aula.id, v_mes);
    v_version := coalesce((select max(version) from app.cierre_mensual where aula_id = v_aula.id and mes = v_mes), 0) + 1;
    insert into app.cierre_mensual (aula_id, mes, version, dias, resumen, cerrado_por)
    values (v_aula.id, v_mes, v_version, v_matriz -> 'dias',
            jsonb_build_object('estudiantes', jsonb_array_length(v_matriz -> 'filas'),
                               'salidas_sin_registrar', v_eval -> 'salidas_sin_registrar',
                               'horarios', (select coalesce(jsonb_agg(distinct e.horario_version_id), '[]'::jsonb)
                                              from app.estado_diario e
                                             where e.aula_id = v_aula.id and e.horario_version_id is not null
                                               and e.fecha between v_mes and (v_mes + interval '1 month - 1 day')::date),
                               'calendario', (select coalesce(jsonb_agg(c.id), '[]'::jsonb) from app.calendario_excepcion c
                                               where c.fecha between v_mes and (v_mes + interval '1 month - 1 day')::date
                                                 and app.alcance_abarca_aula(c.alcance, c.grado, c.aula_id, v_aula.id))),
            v_actor.id)
    returning id into v_cierre_id;
    insert into app.cierre_mensual_fila (cierre_id, orden, estudiante_id, codigo, apellidos, nombres, documento, celdas)
    select v_cierre_id, (f ->> 'orden')::int, (f ->> 'estudiante_id')::uuid, f ->> 'codigo', f ->> 'apellidos',
           f ->> 'nombres', f -> 'documento', f -> 'celdas'
      from jsonb_array_elements(v_matriz -> 'filas') f;

    perform app.auditar('cierre_mensual.ejecutar', 'cierre_mensual', v_cierre_id::text, null,
      jsonb_build_object('aula_id', v_aula.id, 'mes', v_mes, 'version', v_version,
                         'estudiantes', jsonb_array_length(v_matriz -> 'filas')));
    -- RF-MES-05: aviso a cada administrador activo, una sola vez por cierre.
    insert into app.aviso_interno (destinatario_id, tipo, titulo, referencia, clave)
    select c.id, 'CIERRE_MENSUAL',
           'Se cerró ' || app.nombre_aula(v_aula.grado, v_aula.seccion) || ' · '
             || pg_catalog.to_char(v_mes, 'MM/YYYY') || ' (versión ' || v_version || ')',
           jsonb_build_object('cierre_id', v_cierre_id, 'aula_id', v_aula.id, 'mes', v_mes, 'version', v_version),
           'cierre_mensual|' || v_cierre_id::text
      from app.cuenta c
     where c.tipo = 'PERSONAL' and c.estado = 'ACTIVA' and 'ADMIN' = any (app.roles_vigentes(c.id))
    on conflict (destinatario_id, clave) do nothing;

    v_resultados := v_resultados || (app.evaluar_cierre_mensual(v_aula.id, v_mes) || jsonb_build_object('estado', 'CERRADO'));
  end loop;

  v_previo := jsonb_build_object('mes', v_mes, 'alcance', p_alcance, 'aulas', v_resultados);
  perform app.idempotencia_registrar(p_operation_id, 'cierre_mensual.ejecutar', v_contenido, v_previo);
  return v_previo;
end;
$$;

-- RF-MES-04: reapertura excepcional (solo ADMIN, con motivo); la versión queda SUSTITUIDA.
create function api.cierre_mensual_reabrir(p_operation_id uuid, p_aula_id uuid, p_mes date, p_motivo text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor app.cuenta;
  v_motivo text;
  v_mes date := date_trunc('month', p_mes)::date;
  v_cierre app.cierre_mensual;
  v_contenido jsonb;
  v_previo jsonb;
  v_resultado jsonb;
begin
  v_actor := app.exigir_personal(array['ADMIN'], true);
  v_motivo := app.exigir_motivo(p_motivo);
  if p_mes is null then
    perform app.lanzar('mes_requerido', 'Indica el mes.', 422);
  end if;
  v_contenido := jsonb_build_object('aula_id', p_aula_id, 'mes', v_mes, 'motivo', v_motivo);
  v_previo := app.idempotencia_iniciar(p_operation_id, 'cierre_mensual.reabrir', v_contenido);
  if v_previo is not null then
    return v_previo;
  end if;
  perform app.aula_o_error(p_aula_id);
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('cierre_mensual|' || p_aula_id::text || '|' || v_mes::text, 7));
  select * into v_cierre from app.cierre_mensual where aula_id = p_aula_id and mes = v_mes and estado = 'VIGENTE' for update;
  if not found then
    perform app.lanzar('mes_no_cerrado', 'Ese mes no está cerrado para el aula.', 409);
  end if;
  perform app.anio_abierto_o_error(p_aula_id, v_mes);

  update app.cierre_mensual
     set estado = 'SUSTITUIDA', sustituido_por = v_actor.id, sustituido_en = clock_timestamp(), motivo_reapertura = v_motivo
   where id = v_cierre.id;
  perform app.auditar('cierre_mensual.reabrir', 'cierre_mensual', v_cierre.id::text,
    jsonb_build_object('version', v_cierre.version, 'estado', 'VIGENTE'),
    jsonb_build_object('version', v_cierre.version, 'estado', 'SUSTITUIDA'), v_motivo);
  v_resultado := app.evaluar_cierre_mensual(p_aula_id, v_mes);
  perform app.idempotencia_registrar(p_operation_id, 'cierre_mensual.reabrir', v_contenido, v_resultado);
  return v_resultado;
end;
$$;

-- Historial de cierres de un aula o de un mes (versiones vigentes y sustituidas).
create function api.cierres_mensuales_listar(p_anio_id uuid, p_mes date default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform app.exigir_personal(array['ADMIN', 'AUXILIAR'], false);
  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'id', c.id, 'aula_id', c.aula_id, 'aula', app.nombre_aula(x.grado, x.seccion), 'mes', c.mes,
             'version', c.version, 'estado', c.estado,
             'cerrado_en', c.cerrado_en, 'cerrado_por', app.nombre_cuenta(c.cerrado_por),
             'sustituido_en', c.sustituido_en, 'sustituido_por', app.nombre_cuenta(c.sustituido_por),
             'motivo_reapertura', c.motivo_reapertura, 'resumen', c.resumen)
           order by c.mes desc, x.grado, x.seccion, c.version desc)
      from app.cierre_mensual c join app.aula x on x.id = c.aula_id
     where x.anio_id = p_anio_id and (p_mes is null or c.mes = date_trunc('month', p_mes)::date)), '[]'::jsonb);
end;
$$;

-- RF-MES-05: meses ya terminados con aulas (con estudiantes) sin cierre vigente.
create function api.meses_pendientes_cierre()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_hoy date := app.fecha_escolar();
begin
  perform app.exigir_personal(array['ADMIN', 'AUXILIAR'], false);
  return coalesce((
    select jsonb_agg(jsonb_build_object('mes', t.mes, 'aulas', t.aulas) order by t.mes)
      from (select m.mes, jsonb_agg(app.nombre_aula(x.grado, x.seccion) order by x.grado, x.seccion) as aulas
              from app.anio_escolar a
              join app.aula x on x.anio_id = a.id
              cross join lateral (select g::date as mes from generate_series(date_trunc('month', a.inicio), date_trunc('month', a.fin),
                                                                            interval '1 month') g) m
             where a.estado in ('ACTIVO', 'EN_CIERRE', 'REABIERTO')
               and (m.mes + interval '1 month - 1 day')::date < v_hoy
               and exists (select 1 from app.asignacion_estudiante s where s.aula_id = x.id
                              and s.vigencia && daterange(m.mes, (m.mes + interval '1 month')::date))
               and not app.mes_cerrado(x.id, m.mes)
             group by m.mes) t), '[]'::jsonb);
end;
$$;

-- Bandeja de avisos internos de la cuenta actual.
create function api.avisos_listar(p_solo_no_leidos boolean default false)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor app.cuenta;
begin
  v_actor := app.exigir_personal(null, false);
  return jsonb_build_object(
    'no_leidos', (select count(*) from app.aviso_interno where destinatario_id = v_actor.id and leido_en is null),
    'avisos', coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'tipo', a.tipo, 'titulo', a.titulo,
                                                            'referencia', a.referencia, 'creado_en', a.creado_en,
                                                            'leido_en', a.leido_en) order by a.creado_en desc)
                          from (select * from app.aviso_interno
                                 where destinatario_id = v_actor.id and (not p_solo_no_leidos or leido_en is null)
                                 order by creado_en desc limit 50) a), '[]'::jsonb));
end;
$$;

create function api.aviso_marcar_leido(p_aviso_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor app.cuenta;
begin
  v_actor := app.exigir_personal(null, true);
  update app.aviso_interno set leido_en = coalesce(leido_en, clock_timestamp())
   where id = p_aviso_id and destinatario_id = v_actor.id;
  if not found then
    perform app.lanzar('aviso_no_encontrado', 'El aviso no existe.', 404);
  end if;
  return jsonb_build_object('no_leidos',
    (select count(*) from app.aviso_interno where destinatario_id = v_actor.id and leido_en is null));
end;
$$;

-- -----------------------------------------------------------------------------
-- Salida en mes cerrado (RF-MES-03): única excepción, con motivo
-- -----------------------------------------------------------------------------
create or replace function app.registrar_salida(
  p_operation_id uuid,
  p_actor app.cuenta,
  p_estudiante_id uuid,
  p_fecha date,
  p_origen text,
  p_credencial_id uuid,
  p_hora time,
  p_motivo text,
  p_comando text,
  p_contenido jsonb
)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_ahora timestamptz := clock_timestamp();
  v_asig app.asignacion_estudiante;
  v_h app.horario_aplicado;
  v_ingreso app.hecho_asistencia;
  v_salida app.hecho_asistencia;
  v_tipo text;
  v_habilitacion uuid;
  v_mes_cerrado boolean := false;
  v_motivo text;
  v_hecho_id uuid;
  v_resultado jsonb;
begin
  perform app.bloquear_estudiante_fecha(p_estudiante_id, p_fecha);
  v_asig := app.asignacion_lectiva_o_error(p_estudiante_id, p_fecha);
  perform app.exigir_no_bloqueado(v_asig.aula_id, 'SALIDA', p_origen, v_ahora);
  if p_origen = 'MANUAL' then
    -- RF-MES-03: en un mes cerrado solo se admite la salida (no altera el
    -- ingreso, la clasificación ni el reporte), y con motivo.
    v_mes_cerrado := app.mes_cerrado(v_asig.aula_id, p_fecha);
    if v_mes_cerrado then
      perform app.anio_abierto_o_error(v_asig.aula_id, p_fecha);
    else
      perform app.periodo_abierto_o_error(v_asig.aula_id, p_fecha);
    end if;
  end if;
  v_h := app.horario_o_error(v_asig.aula_id, p_fecha, v_ahora);
  select * into v_salida from app.hecho_asistencia
   where estudiante_id = p_estudiante_id and fecha = p_fecha and tipo in ('SALIDA_REGULAR', 'SALIDA_MANUAL')
     and anulado_en is null;
  if found then
    if p_origen = 'QR' then
      v_resultado := app.resultado_asistencia('DUPLICADO', p_estudiante_id, v_salida.id, p_fecha);
      perform app.idempotencia_registrar(p_operation_id, p_comando, p_contenido, v_resultado);
      return v_resultado;
    end if;
    perform app.lanzar('salida_ya_registrada', 'El estudiante ya tiene una salida registrada ese día.', 409);
  end if;
  v_ingreso := app.ingreso_vigente(p_estudiante_id, p_fecha);
  if v_ingreso.id is null and not app.presencia_regularizada(p_estudiante_id, p_fecha) then
    perform app.lanzar('sin_ingreso', 'El estudiante no tiene ingreso registrado ese día: no se puede registrar su salida.', 409);
  end if;

  -- Una habilitación vigente amplía la ventana de salida de hoy (RF-ORG-07).
  if p_fecha = app.fecha_escolar(v_ahora)
     and not (p_hora is not null and p_hora >= v_h.salida_regular and p_hora < v_h.fin_salida) then
    v_habilitacion := app.habilitacion_vigente(v_asig.aula_id, 'SALIDA', p_origen, v_ahora);
  end if;
  if (p_hora is not null and p_hora >= v_h.salida_regular and p_hora < v_h.fin_salida)
     or v_habilitacion is not null then
    v_tipo := 'SALIDA_REGULAR';
    v_motivo := nullif(pg_catalog.btrim(coalesce(p_motivo, '')), '');
  else
    if p_origen = 'QR' then
      if p_hora < v_h.salida_regular then
        perform app.lanzar('antes_de_salida',
          'Todavía no es hora de salida (' || to_char(v_h.salida_regular, 'HH24:MI')
          || '). Una salida anticipada se registra de forma manual con motivo.', 409);
      end if;
      perform app.lanzar('despues_de_salida',
        'La ventana de salida terminó a las ' || to_char(v_h.fin_salida, 'HH24:MI')
        || '. Regístrala de forma manual con motivo.', 409);
    end if;
    v_tipo := 'SALIDA_MANUAL';
    v_motivo := app.exigir_motivo(p_motivo);
  end if;
  if v_mes_cerrado then
    v_motivo := app.exigir_motivo(p_motivo);
  end if;

  insert into app.hecho_asistencia (estudiante_id, fecha, tipo, origen, hora_observada, motivo, actor_id, operation_id,
    credencial_id, asignacion_id, aula_id, horario_version_id, horario_excepcion_id, relacionado_id, habilitacion_id)
  values (p_estudiante_id, p_fecha, v_tipo, p_origen, p_hora, v_motivo, p_actor.id, p_operation_id,
    p_credencial_id, v_asig.id, v_asig.aula_id,
    v_h.version_id, v_h.excepcion_id, v_ingreso.id, v_habilitacion)
  returning id into v_hecho_id;

  perform app.auditar('asistencia.salida', 'hecho_asistencia', v_hecho_id::text, null, app.resumen_hecho(v_hecho_id), v_motivo);
  v_resultado := app.resultado_asistencia('CONFIRMADO', p_estudiante_id, v_hecho_id, p_fecha);
  perform app.idempotencia_registrar(p_operation_id, p_comando, p_contenido, v_resultado);
  return v_resultado;
end;
$$;

-- -----------------------------------------------------------------------------
-- Privilegios
-- -----------------------------------------------------------------------------
revoke all on table app.cierre_mensual, app.cierre_mensual_fila, app.aviso_interno
  from public, anon, authenticated, service_role;
revoke all on function app.mes_cerrado(uuid, date) from public, anon, authenticated, service_role;
revoke all on function app.anio_abierto_o_error(uuid, date) from public, anon, authenticated, service_role;
revoke all on function app.tg_excepcion_en_mes_abierto() from public, anon, authenticated, service_role;
revoke all on function app.dias_en_mes_cerrado(uuid, datemultirange) from public, anon, authenticated, service_role;
revoke all on function app.tg_asignacion_en_mes_abierto() from public, anon, authenticated, service_role;
revoke all on function app.simbolo_clasificacion(text) from public, anon, authenticated, service_role;
revoke all on function app.sombra_por_causa(text) from public, anon, authenticated, service_role;
revoke all on function app.matriz_mensual(uuid, date) from public, anon, authenticated, service_role;
revoke all on function app.evaluar_cierre_mensual(uuid, date) from public, anon, authenticated, service_role;
revoke all on function app.aulas_del_mes(text, uuid, integer, date) from public, anon, authenticated, service_role;
revoke all on function app.validar_alcance_mensual(text, uuid, integer, date) from public, anon, authenticated, service_role;
revoke all on function api.cierre_mensual_vista_previa(date, text, uuid, integer) from public, anon, authenticated, service_role;
revoke all on function api.cierre_mensual_ejecutar(uuid, date, text, uuid, integer) from public, anon, authenticated, service_role;
revoke all on function api.cierre_mensual_reabrir(uuid, uuid, date, text) from public, anon, authenticated, service_role;
revoke all on function api.cierres_mensuales_listar(uuid, date) from public, anon, authenticated, service_role;
revoke all on function api.meses_pendientes_cierre() from public, anon, authenticated, service_role;
revoke all on function api.avisos_listar(boolean) from public, anon, authenticated, service_role;
revoke all on function api.aviso_marcar_leido(uuid) from public, anon, authenticated, service_role;
grant execute on function api.cierre_mensual_vista_previa(date, text, uuid, integer) to authenticated;
grant execute on function api.cierre_mensual_ejecutar(uuid, date, text, uuid, integer) to authenticated;
grant execute on function api.cierre_mensual_reabrir(uuid, uuid, date, text) to authenticated;
grant execute on function api.cierres_mensuales_listar(uuid, date) to authenticated;
grant execute on function api.meses_pendientes_cierre() to authenticated;
grant execute on function api.avisos_listar(boolean) to authenticated;
grant execute on function api.aviso_marcar_leido(uuid) to authenticated;
