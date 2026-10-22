-- =============================================================================
-- Permanencias autorizadas (E2, F10c): modelo
-- Requisitos: RF-SAL-06 · Base Maestra §10, N-62, N-64, N-67, N-68 · ADR-06
-- Qué hace:
--   - app.autorizacion_movimiento admite el tipo PERMANENCIA: varios días
--     [fecha, hasta] (máximo 31, N-62) con una hora límite, el responsable de la
--     actividad en texto (obligatorio) y una cuenta opcional (N-68), y su
--     anulación con motivo (N-67). El motivo es la actividad.
--   - app.autorizacion_movimiento_estudiante permite quitar a un estudiante con
--     motivo, sin borrar nada (N-67).
--   - app.permanencia_vigente(estudiante, fecha): la permanencia que lo cubre
--     ese día (no anulada y sin quitarlo). Si hay varias, la de hora límite
--     más tardía.
--   - app.resumen_autorizacion: el resumen de una autorización con sus
--     estudiantes, para las consultas.
-- Reversión:  no aplica (columnas nuevas, nulas para las autorizaciones de F10b).
-- =============================================================================

alter table app.autorizacion_movimiento
  add column hasta                  date,
  add column hora_limite            time,
  add column responsable            text,
  add column responsable_cuenta_id  uuid references app.cuenta (id) on delete restrict,
  add column anulada_en             timestamptz,
  add column anulada_por            uuid,
  add column motivo_anulacion       text,
  drop constraint autorizacion_tipo_valido,
  add constraint autorizacion_tipo_valido check (tipo in (
    'SALIDA_ANTICIPADA', 'SALIDA_TEMPORAL', 'CONVERSION_DEFINITIVA', 'REINGRESO', 'PERMANENCIA')),
  add constraint autorizacion_permanencia_coherente check (
    (tipo = 'PERMANENCIA' and hasta is not null and hora_limite is not null and responsable is not null)
    or (tipo <> 'PERMANENCIA' and hasta is null and hora_limite is null and responsable is null
        and responsable_cuenta_id is null)),
  add constraint autorizacion_permanencia_rango check (hasta is null or (hasta >= fecha and hasta - fecha <= 30)),
  add constraint autorizacion_responsable_valido check (
    responsable is null or (char_length(responsable) between 3 and 150 and responsable !~ '[[:cntrl:]]')),
  add constraint autorizacion_anulacion_coherente check (
    (anulada_en is null and anulada_por is null and motivo_anulacion is null)
    or (anulada_en is not null and motivo_anulacion is not null and tipo = 'PERMANENCIA'));
comment on column app.autorizacion_movimiento.fecha is
  'Día del movimiento; en una PERMANENCIA, el primer día de su vigencia [fecha, hasta].';
create index autorizacion_permanencia_idx on app.autorizacion_movimiento (fecha, hasta)
  where tipo = 'PERMANENCIA' and anulada_en is null;

alter table app.autorizacion_movimiento_estudiante
  add column quitado_en      timestamptz,
  add column quitado_por     uuid,
  add column motivo_quitado  text,
  add constraint autorizacion_estudiante_quitado_coherente check (
    (quitado_en is null and quitado_por is null and motivo_quitado is null)
    or (quitado_en is not null and motivo_quitado is not null));

-- -----------------------------------------------------------------------------
-- Permanencia vigente de un estudiante en una fecha
-- -----------------------------------------------------------------------------
create function app.permanencia_vigente(p_estudiante_id uuid, p_fecha date)
returns app.autorizacion_movimiento
language sql
stable
set search_path = ''
as $$
  select m.* from app.autorizacion_movimiento m
    join app.autorizacion_movimiento_estudiante x on x.autorizacion_id = m.id
   where x.estudiante_id = p_estudiante_id and x.quitado_en is null
     and m.tipo = 'PERMANENCIA' and m.anulada_en is null
     and p_fecha between m.fecha and m.hasta
   order by m.hora_limite desc, m.registrada_en desc
   limit 1;
$$;
comment on function app.permanencia_vigente(uuid, date) is
  'Permanencia autorizada (RF-SAL-06) que cubre al estudiante ese día, o una fila nula.';

-- -----------------------------------------------------------------------------
-- Resumen de una autorización con sus estudiantes
-- -----------------------------------------------------------------------------
create function app.resumen_autorizacion(p_id uuid)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object(
    'id', m.id, 'tipo', m.tipo, 'desde', m.fecha, 'hasta', coalesce(m.hasta, m.fecha),
    'hora_limite', m.hora_limite, 'hora_prevista_retorno', m.hora_prevista_retorno,
    'motivo', m.motivo, 'autoriza', m.autoriza,
    'responsable', m.responsable,
    'responsable_cuenta', case when m.responsable_cuenta_id is not null then jsonb_build_object(
      'id', m.responsable_cuenta_id, 'nombre', app.nombre_cuenta(m.responsable_cuenta_id)) end,
    'registrada_en', m.registrada_en, 'registrada_por', app.nombre_cuenta(m.registrada_por),
    'anulada_en', m.anulada_en, 'motivo_anulacion', m.motivo_anulacion,
    'estudiantes', coalesce((
      select jsonb_agg(jsonb_build_object(
               'estudiante_id', e.id, 'codigo', e.codigo, 'apellidos', e.apellidos, 'nombres', e.nombres,
               'quitado_en', x.quitado_en, 'motivo_quitado', x.motivo_quitado)
             order by e.apellidos, e.nombres, e.id)
        from app.autorizacion_movimiento_estudiante x join app.estudiante e on e.id = x.estudiante_id
       where x.autorizacion_id = m.id), '[]'::jsonb))
  from app.autorizacion_movimiento m where m.id = p_id;
$$;

revoke all on function app.permanencia_vigente(uuid, date) from public, anon, authenticated, service_role;
revoke all on function app.resumen_autorizacion(uuid) from public, anon, authenticated, service_role;
