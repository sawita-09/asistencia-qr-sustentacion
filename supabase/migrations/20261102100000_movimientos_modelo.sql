-- =============================================================================
-- Movimientos (E2, F10b): autorizaciones y permanencia
-- Requisitos: RF-SAL-01 a RF-SAL-05, invariantes 4, 5, 10 · Base Maestra §4,
--             §7.10, §10, N-47 a N-58 · ADR-06
-- Qué hace:
--   - app.autorizacion_movimiento (+ sus estudiantes): motivo y persona que
--     autoriza (texto libre) de una salida anticipada, temporal (con hora
--     prevista de retorno), conversión en definitiva o reingreso. La tabla de
--     estudiantes permite autorizaciones grupales (permanencias, F10c).
--   - app.hecho_asistencia gana autorizacion_id y minutos_retraso (N-52), con
--     reglas de coherencia por tipo y un disparador que valida el hecho
--     relacionado (mismo estudiante y fecha; un retorno se liga a su salida
--     temporal; un reingreso, a una salida definitiva).
--   - app.ultimo_hecho / app.permanencia: el estado de §7.10 se CALCULA a partir
--     del último hecho vigente del día (orden de registro); no se guarda. Los
--     movimientos nunca tocan el estado diario (ADR-06).
--   - app.resumen_hecho agrega los datos del movimiento (claves nuevas).
-- Reversión:  no aplica (estructura nueva; columnas nulas en los hechos
--             existentes; app.resumen_hecho conserva su firma).
-- =============================================================================

create table app.autorizacion_movimiento (
  id                     uuid primary key default gen_random_uuid(),
  tipo                   text not null,
  fecha                  date not null,
  motivo                 text not null,
  autoriza               text not null,
  hora_prevista_retorno  time,
  registrada_por         uuid not null,
  registrada_en          timestamptz not null default clock_timestamp(),
  constraint autorizacion_tipo_valido check (tipo in (
    'SALIDA_ANTICIPADA', 'SALIDA_TEMPORAL', 'CONVERSION_DEFINITIVA', 'REINGRESO')),
  constraint autorizacion_hora_prevista_coherente check (
    (tipo = 'SALIDA_TEMPORAL') = (hora_prevista_retorno is not null)),
  constraint autorizacion_autoriza_valido check (char_length(autoriza) between 3 and 150)
);
comment on table app.autorizacion_movimiento is
  'Autorización de un movimiento (Base §10, RF-SAL-01): motivo y persona que autoriza en texto libre (N-48).';
alter table app.autorizacion_movimiento enable row level security;

create table app.autorizacion_movimiento_estudiante (
  autorizacion_id  uuid not null references app.autorizacion_movimiento (id) on delete restrict,
  estudiante_id    uuid not null references app.estudiante (id) on delete restrict,
  primary key (autorizacion_id, estudiante_id)
);
comment on table app.autorizacion_movimiento_estudiante is
  'Estudiantes que abarca una autorización (una sola en F10b; varias en las permanencias grupales de F10c).';
alter table app.autorizacion_movimiento_estudiante enable row level security;
create index autorizacion_estudiante_idx on app.autorizacion_movimiento_estudiante (estudiante_id);

alter table app.hecho_asistencia
  add column autorizacion_id  uuid references app.autorizacion_movimiento (id) on delete restrict,
  add column minutos_retraso  integer,
  add constraint hecho_autorizacion_requerida check (
    tipo not in ('SALIDA_ANTICIPADA', 'SALIDA_TEMPORAL', 'REINGRESO') or autorizacion_id is not null),
  add constraint hecho_retorno_coherente check (
    (tipo <> 'RETORNO' or relacionado_id is not null)
    and (minutos_retraso is null or (tipo = 'RETORNO' and minutos_retraso >= 0)));
create index hecho_relacionado_idx on app.hecho_asistencia (relacionado_id) where relacionado_id is not null;

-- -----------------------------------------------------------------------------
-- Coherencia del hecho relacionado (defensa además de las RPC)
-- -----------------------------------------------------------------------------
create function app.tg_hecho_relacion_coherente()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_rel app.hecho_asistencia;
begin
  if new.relacionado_id is null then
    return new;
  end if;
  select * into v_rel from app.hecho_asistencia where id = new.relacionado_id;
  if v_rel.id is null or v_rel.estudiante_id <> new.estudiante_id or v_rel.fecha <> new.fecha then
    raise exception 'El hecho relacionado debe ser del mismo estudiante y fecha.' using errcode = '23514';
  end if;
  if not (case new.tipo
            when 'RETORNO' then v_rel.tipo = 'SALIDA_TEMPORAL'
            when 'REINGRESO' then v_rel.tipo in ('SALIDA_REGULAR', 'SALIDA_MANUAL', 'SALIDA_ANTICIPADA', 'CONFIRMACION_SALIDA')
            -- Una anticipada se liga al ingreso o a la salida que convierte (RF-SAL-04, N-50).
            when 'SALIDA_ANTICIPADA' then v_rel.tipo in ('INGRESO', 'PRESENCIA_CONFIRMADA', 'SALIDA_TEMPORAL', 'SALIDA_MANUAL')
            when 'CONFIRMACION_SALIDA' then v_rel.tipo = 'SALIDA_AUTOMATICA'
            else v_rel.tipo in ('INGRESO', 'PRESENCIA_CONFIRMADA')
          end) then
    raise exception 'Un % no puede ligarse a un %.', new.tipo, v_rel.tipo using errcode = '23514';
  end if;
  return new;
end;
$$;

create trigger hecho_relacion_coherente
  before insert on app.hecho_asistencia
  for each row execute function app.tg_hecho_relacion_coherente();

-- -----------------------------------------------------------------------------
-- Permanencia (§7.10): se deriva del último hecho vigente del día
-- -----------------------------------------------------------------------------
-- La máquina de estados es lineal (cada comando exige el estado anterior y solo
-- se anula el último movimiento, N-57): basta el último hecho registrado.
create function app.ultimo_hecho(p_estudiante_id uuid, p_fecha date)
returns app.hecho_asistencia
language sql
stable
set search_path = ''
as $$
  select * from app.hecho_asistencia
   where estudiante_id = p_estudiante_id and fecha = p_fecha and anulado_en is null
   order by registrada_en desc, id desc
   limit 1;
$$;

create function app.permanencia(p_estudiante_id uuid, p_fecha date)
returns text
language sql
stable
set search_path = ''
as $$
  select case
    when h.id is null then
      -- Una presencia regularizada (sin hecho) también cuenta como «dentro».
      case when app.presencia_regularizada(p_estudiante_id, p_fecha) then 'DENTRO' else 'SIN_INGRESO' end
    when h.tipo in ('INGRESO', 'PRESENCIA_CONFIRMADA', 'RETORNO', 'REINGRESO') then 'DENTRO'
    when h.tipo = 'SALIDA_TEMPORAL' then 'FUERA_TEMPORAL'
    when h.tipo = 'SALIDA_AUTOMATICA' then 'SALIDA_AUTOMATICA_NO_CONFIRMADA'
    else 'SALIDA_DEFINITIVA'
  end
  from app.ultimo_hecho(p_estudiante_id, p_fecha) h;
$$;
comment on function app.permanencia(uuid, date) is
  'Estado de permanencia de §7.10. «Dentro» = ingreso sin salida registrada, no la ubicación física.';

-- -----------------------------------------------------------------------------
-- Resumen del hecho: agrega los datos del movimiento
-- -----------------------------------------------------------------------------
create or replace function app.resumen_hecho(p_id uuid)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object(
    'id', h.id, 'tipo', h.tipo, 'origen', h.origen, 'fecha', h.fecha,
    'hora_observada', h.hora_observada, 'registrada_en', h.registrada_en,
    'clasificacion', h.clasificacion, 'motivo_codigo', h.motivo_codigo, 'nota', h.nota, 'motivo', h.motivo,
    'aula_id', h.aula_id, 'aula', app.nombre_aula(x.grado, x.seccion),
    'relacionado_id', h.relacionado_id, 'minutos_retraso', h.minutos_retraso,
    'autorizacion', (select jsonb_build_object('id', m.id, 'tipo', m.tipo, 'motivo', m.motivo, 'autoriza', m.autoriza,
                                               'hora_prevista_retorno', m.hora_prevista_retorno)
                       from app.autorizacion_movimiento m where m.id = h.autorizacion_id))
  from app.hecho_asistencia h join app.aula x on x.id = h.aula_id where h.id = p_id;
$$;

-- -----------------------------------------------------------------------------
-- Privilegios: todo interno
-- -----------------------------------------------------------------------------
revoke all on table app.autorizacion_movimiento, app.autorizacion_movimiento_estudiante
  from public, anon, authenticated, service_role;
revoke all on function app.tg_hecho_relacion_coherente() from public, anon, authenticated, service_role;
revoke all on function app.ultimo_hecho(uuid, date) from public, anon, authenticated, service_role;
revoke all on function app.permanencia(uuid, date) from public, anon, authenticated, service_role;
revoke all on function app.resumen_hecho(uuid) from public, anon, authenticated, service_role;
