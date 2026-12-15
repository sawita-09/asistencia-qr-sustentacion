-- =============================================================================
-- Alertas y riesgo: racha que sigue creciendo, aula vigente y bandeja sin revisadas viejas
-- Requisitos: RF-ALE (alertas, Base §6.16, N-203 a N-208), RF-PRE (riesgo, N-239 a N-241)
-- Qué corrige (revisión del código del 12-12-2026, hallazgos 42 y 45; decisiones de la responsable):
--   42. Una racha de faltas revisada callaba la alerta mientras la racha siguiera (mismo periodo).
--       Ahora, si la racha crece por encima de la que se revisó, la alerta se abre de nuevo con la
--       racha nueva (3 revisada → al día siguiente 4 abierta → 5…). Cuando el estudiante asiste,
--       la racha termina y no vuelve a avisar hasta una racha nueva. Una racha DESCARTADA sigue
--       callando toda la racha (la persona dijo que no era un problema). Las demás alertas no cambian.
--   45. Quién ve la alerta o el riesgo de un estudiante que cambió de aula. Antes decidía el aula
--       guardada, que solo cambiaba al recalcular (las revisadas quedaban con el aula vieja para
--       siempre). Ahora decide el aula en la que estaba el estudiante:
--         · alerta ABIERTA: el aula vigente hoy (se sigue actualizando: pasa al aula nueva);
--         · alerta cerrada (revisada, descartada o caducada): el aula del día en que se cerró, el
--           último día en que estuvo vigente. Así la tutora anterior conserva las que se cerraron
--           antes del cambio y la nueva ve las que siguieron abiertas desde el cambio. Se usa el
--           cierre y no `hasta` para que una alerta que la tutora nueva ya veía abierta no se le
--           vaya a la anterior en cuanto alguien la marca revisada.
--         · riesgo: el aula vigente hoy.
--       Si en esa fecha no tiene asignación (retirado, o un año que ya terminó), se usa la guardada,
--       que el cálculo mantiene con el aula vigente mientras la alerta está abierta. Las alertas del aula
--       (sin estudiante) no cambian. El administrador y el auxiliar siguen viendo todo.
--   45b. La bandeja oculta las alertas REVISADAS o DESCARTADAS hace más de 30 días (no se borran):
--       siguen en «Ver todas sus alertas» de la ficha (bandeja filtrada por estudiante) y en la
--       auditoría. Las abiertas y las caducadas no se ocultan.
-- Reversión: volver a crear las funciones con su versión anterior (20261208100000 y 20261209100000).
-- Mismas firmas: se reafirman los privilegios al final.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Aula de un estudiante en una fecha del año (null si no tenía asignación ese día).
-- -----------------------------------------------------------------------------
create function app.aula_estudiante_en(p_estudiante_id uuid, p_anio_id uuid, p_fecha date)
returns uuid
language sql
stable
set search_path = ''
as $$
  select s.aula_id from app.asignacion_estudiante s
   where s.estudiante_id = p_estudiante_id and s.anio_id = p_anio_id and s.vigencia @> p_fecha
   order by lower(s.vigencia) desc
   limit 1;
$$;
comment on function app.aula_estudiante_en(uuid, uuid, date) is
  'Aula de la asignación del estudiante vigente en la fecha, dentro del año; null si no tenía.';

-- Aula que decide quién ve la alerta (hallazgo 45): la de hoy si está abierta, la del día en que se
-- cerró si está cerrada; la guardada si no hay asignación en esa fecha o es una alerta del aula.
create function app.alerta_aula_vista(p_alerta app.alerta_asistencia)
returns uuid
language sql
stable
set search_path = ''
as $$
  select case when p_alerta.estudiante_id is null then p_alerta.aula_id
    else coalesce(
      app.aula_estudiante_en(p_alerta.estudiante_id, p_alerta.anio_id,
                             case when p_alerta.estado = 'ABIERTA' or p_alerta.cerrada_en is null then app.fecha_escolar()
                                  else app.fecha_escolar(p_alerta.cerrada_en) end),
      p_alerta.aula_id) end;
$$;
comment on function app.alerta_aula_vista(app.alerta_asistencia) is
  'Aula de la alerta para mostrarla y decidir qué tutor la ve: la de hoy si está abierta, la del día de su cierre si no.';

-- Aula del riesgo: la vigente hoy; si no tiene, la del cálculo.
create function app.prediccion_aula_vista(p_estudiante_id uuid, p_anio_id uuid, p_aula_id uuid)
returns uuid
language sql
stable
set search_path = ''
as $$
  select coalesce(app.aula_estudiante_en(p_estudiante_id, p_anio_id, app.fecha_escolar()), p_aula_id);
$$;
comment on function app.prediccion_aula_vista(uuid, uuid, uuid) is
  'Aula del riesgo de un estudiante: la vigente hoy o, si no tiene, la guardada en el cálculo.';

-- -----------------------------------------------------------------------------
-- 2. Racha que sigue creciendo (hallazgo 42). Copia de 20261208100000 con el cambio en el silencio.
-- -----------------------------------------------------------------------------
create or replace function app.alerta_registrar(
  p_ejecucion_id uuid, p_instante timestamptz, p_tipo text, p_anio_id uuid, p_aula_id uuid, p_estudiante_id uuid,
  p_nivel text, p_desde date, p_hasta date, p_cifras jsonb, p_explicacion text
)
returns text
language plpgsql
set search_path = ''
as $$
declare
  v_abierta app.alerta_asistencia;
begin
  select * into v_abierta from app.alerta_asistencia a
   where a.tipo = p_tipo and a.estado = 'ABIERTA'
     and ((p_estudiante_id is not null and a.estudiante_id = p_estudiante_id)
          or (p_estudiante_id is null and a.estudiante_id is null and a.aula_id = p_aula_id))
   for update;
  if found then
    update app.alerta_asistencia
       set anio_id = p_anio_id, aula_id = p_aula_id, nivel = p_nivel, desde = p_desde, hasta = p_hasta,
           cifras = p_cifras, explicacion = p_explicacion, actualizada_en = p_instante,
           actualizaciones = actualizaciones + 1, ejecucion_id = p_ejecucion_id
     where id = v_abierta.id;
    return 'ACTUALIZADA';
  end if;
  -- Silencio: una revisada o descartada cuyo periodo se superpone con el nuevo. Para los
  -- patrones (F18, N-238) el periodo abarca toda la ventana, así que el silencio dura un plazo
  -- fijo desde el cierre: pasado, el patrón vuelve a abrirse si se mantiene.
  if p_tipo in ('DIA_FALTAS', 'DIA_TARDANZAS', 'FALTAN_JUNTOS') then
    if exists (select 1 from app.alerta_asistencia a, app.alerta_configuracion c
                where a.tipo = p_tipo and a.estado in ('REVISADA', 'DESCARTADA') and a.estudiante_id = p_estudiante_id
                  and a.cerrada_en >= p_instante - make_interval(days => c.patron_silencio_dias)) then
      return 'SILENCIO';
    end if;
  elsif p_tipo = 'RACHA_FALTAS' then
    -- Racha (hallazgo 42): la misma racha (periodo superpuesto) calla si se descartó; si se revisó,
    -- solo mientras no crezca: con más días seguidos que la revisada se vuelve a abrir.
    if exists (select 1 from app.alerta_asistencia a
                where a.tipo = 'RACHA_FALTAS' and a.estudiante_id = p_estudiante_id and a.hasta >= p_desde
                  and (a.estado = 'DESCARTADA'
                       or (a.estado = 'REVISADA'
                           and coalesce((a.cifras ->> 'racha')::int, 2147483647)
                               >= coalesce((p_cifras ->> 'racha')::int, 0)))) then
      return 'SILENCIO';
    end if;
  elsif exists (select 1 from app.alerta_asistencia a
              where a.tipo = p_tipo and a.estado in ('REVISADA', 'DESCARTADA') and a.hasta >= p_desde
                and ((p_estudiante_id is not null and a.estudiante_id = p_estudiante_id)
                     or (p_estudiante_id is null and a.estudiante_id is null and a.aula_id = p_aula_id))) then
    return 'SILENCIO';
  end if;
  insert into app.alerta_asistencia (tipo, anio_id, aula_id, estudiante_id, estado, nivel, desde, hasta, cifras, explicacion,
                                     detectada_en, actualizada_en, ejecucion_id)
  values (p_tipo, p_anio_id, p_aula_id, p_estudiante_id, 'ABIERTA', p_nivel, p_desde, p_hasta, p_cifras, p_explicacion,
          p_instante, p_instante, p_ejecucion_id);
  return 'NUEVA';
end;
$$;

-- -----------------------------------------------------------------------------
-- 3. Quién ve (hallazgo 45): el aula de app.alerta_aula_vista en vez de la guardada.
-- -----------------------------------------------------------------------------
create or replace function app.alerta_visible(p_alerta app.alerta_asistencia, p_todo boolean, p_cerrados boolean, p_tutorias uuid[])
returns boolean
language sql
stable
set search_path = ''
as $$
  select (p_todo or app.alerta_aula_vista(p_alerta) = any (coalesce(p_tutorias, '{}')))
     and (p_todo or p_alerta.tipo <> 'FALTAN_JUNTOS')
     and (p_cerrados or exists (select 1 from app.anio_escolar y where y.id = p_alerta.anio_id and y.estado <> 'CERRADO'));
$$;

-- -----------------------------------------------------------------------------
-- 4. Resumen: muestra el aula de app.alerta_aula_vista (la misma que decide quién la ve).
-- -----------------------------------------------------------------------------
create or replace function app.resumen_alerta(p_id uuid, p_detalle boolean)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object(
    'id', a.id, 'tipo', a.tipo, 'estado', a.estado, 'nivel', a.nivel,
    'desde', a.desde, 'hasta', a.hasta, 'explicacion', a.explicacion,
    'detectada_en', a.detectada_en, 'actualizada_en', a.actualizada_en, 'actualizaciones', a.actualizaciones,
    'cerrada_en', a.cerrada_en, 'cerrada_por', app.nombre_cuenta(a.cerrada_por),
    'nota', a.nota, 'motivo', a.motivo, 'motivo_caducidad', a.motivo_caducidad,
    'estudiante', case when e.id is null then null else jsonb_build_object(
      'id', e.id, 'codigo', e.codigo, 'apellidos', e.apellidos, 'nombres', e.nombres) end,
    'aula', jsonb_build_object('id', x.id, 'nombre', app.nombre_aula(x.grado, x.seccion)),
    'anio', jsonb_build_object('id', y.id, 'anio', y.anio, 'estado', y.estado),
    'cifras', case when p_detalle then a.cifras end,
    -- F18 (N-235): en el detalle de «faltan juntos», quiénes son los compañeros (solo lo ven el
    -- administrador y el auxiliar). Se leen al consultar: las cifras guardadas no llevan nombres.
    'companeros', case when p_detalle and a.tipo = 'FALTAN_JUNTOS' then (
      select coalesce(jsonb_agg(jsonb_build_object('id', o.id, 'codigo', o.codigo, 'apellidos', o.apellidos,
                                                   'nombres', o.nombres, 'juntos', (c ->> 'juntos')::int)
                                order by (c ->> 'juntos')::int desc, o.apellidos), '[]'::jsonb)
        from jsonb_array_elements(a.cifras -> 'companeros') c
        join app.estudiante o on o.id = (c ->> 'estudiante_id')::uuid) end)
  from app.alerta_asistencia a
  join app.aula x on x.id = app.alerta_aula_vista(a)
  join app.anio_escolar y on y.id = a.anio_id
  left join app.estudiante e on e.id = a.estudiante_id
  where a.id = p_id;
$$;

-- -----------------------------------------------------------------------------
-- 5. Bandeja: filtro de aula con el aula vista (45) y sin las revisadas o descartadas hace más
--    de 30 días, salvo cuando se piden las de un estudiante (la ficha) (45b).
-- -----------------------------------------------------------------------------
create or replace function api.alertas_listar(
  p_estado text default 'ABIERTA',
  p_tipo text default null,
  p_nivel text default null,
  p_aula_id uuid default null,
  p_estudiante_id uuid default null,
  p_limite integer default 50,
  p_desplazamiento integer default 0
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor app.cuenta;
  v_ambito record;
  v_limite integer := least(greatest(coalesce(p_limite, 50), 1), 100);
  v_desplazamiento integer := greatest(coalesce(p_desplazamiento, 0), 0);
begin
  v_actor := app.exigir_personal(array['ADMIN', 'AUXILIAR', 'DOCENTE'], false);
  v_ambito := app.alerta_ambito(v_actor);
  if p_estado is not null and p_estado not in ('ABIERTA', 'REVISADA', 'DESCARTADA', 'CADUCADA') then
    perform app.lanzar('estado_invalido', 'El estado debe ser ABIERTA, REVISADA, DESCARTADA o CADUCADA.', 422);
  end if;
  if p_tipo is not null and p_tipo not in ('FALTAS', 'TARDANZAS', 'RACHA_FALTAS', 'AULA_FALTAS',
                                            'DIA_FALTAS', 'DIA_TARDANZAS', 'FALTAN_JUNTOS') then
    perform app.lanzar('tipo_invalido', 'El tipo de alerta no existe.', 422);
  end if;
  if p_nivel is not null and p_nivel not in ('ALTA', 'MEDIA') then
    perform app.lanzar('nivel_invalido', 'El nivel debe ser ALTA o MEDIA.', 422);
  end if;
  return (
    with visibles as (
      select a.*, app.alerta_aula_vista(a) as aula_vista
        from app.alerta_asistencia a
       where app.alerta_visible(a, v_ambito.todo, v_ambito.cerrados, v_ambito.tutorias)
    ),
    filtradas as (
      select v.*
        from visibles v
       where (p_estado is null or v.estado = p_estado)
         and (p_tipo is null or v.tipo = p_tipo)
         and (p_nivel is null or v.nivel = p_nivel)
         and (p_aula_id is null or v.aula_vista = p_aula_id)
         and (p_estudiante_id is null or v.estudiante_id = p_estudiante_id)
         -- 45b: las revisadas o descartadas hace más de 30 días salen de la bandeja (no se borran).
         and (p_estudiante_id is not null or v.estado not in ('REVISADA', 'DESCARTADA')
              or v.cerrada_en >= now() - interval '30 days')
    )
    select jsonb_build_object(
      'total', (select count(*) from filtradas),
      'abiertas', (select count(*) from visibles where estado = 'ABIERTA'),
      'limite', v_limite,
      'desplazamiento', v_desplazamiento,
      'filas', coalesce((
        select jsonb_agg(app.resumen_alerta(t.id, false) order by t.orden)
          from (select f.id, row_number() over (
                         order by case when f.estado = 'ABIERTA' then 0 else 1 end,
                                  case when f.nivel = 'ALTA' then 0 else 1 end,
                                  coalesce(f.cerrada_en, f.actualizada_en) desc, f.id) as orden
                  from filtradas f
                 order by orden
                 limit v_limite offset v_desplazamiento) t), '[]'::jsonb)));
end;
$$;

-- -----------------------------------------------------------------------------
-- 6. Riesgo (hallazgo 45): lo ve la tutora del aula vigente; el resumen muestra esa aula.
-- -----------------------------------------------------------------------------
create or replace function app.resumen_prediccion(p_estudiante_id uuid)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object(
    'estudiante', jsonb_build_object('id', e.id, 'codigo', e.codigo, 'apellidos', e.apellidos, 'nombres', e.nombres),
    'aula', jsonb_build_object('id', x.id, 'nombre', app.nombre_aula(x.grado, x.seccion)),
    'probabilidad', p.probabilidad, 'nivel', p.nivel, 'fecha', p.fecha, 'dias', p.dias,
    'factores', p.factores, 'caracteristicas', p.caracteristicas, 'calculada_en', p.calculada_en)
  from app.prediccion_estudiante p
  join app.estudiante e on e.id = p.estudiante_id
  join app.aula x on x.id = app.prediccion_aula_vista(p.estudiante_id, p.anio_id, p.aula_id)
  where p.estudiante_id = p_estudiante_id;
$$;

create or replace function api.riesgo_listar(p_incluir_bajo boolean default false, p_aula_id uuid default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor app.cuenta;
  v_ambito record;
begin
  v_actor := app.exigir_personal(array['ADMIN', 'AUXILIAR', 'DOCENTE'], false);
  v_ambito := app.alerta_ambito(v_actor);
  return (
    with vistas as (
      select p.*, app.prediccion_aula_vista(p.estudiante_id, p.anio_id, p.aula_id) as aula_vista
        from app.prediccion_estudiante p
        join app.anio_escolar y on y.id = p.anio_id
       where y.estado = 'ACTIVO'
    ),
    visibles as (
      select v.*
        from vistas v
       where (v_ambito.todo or v.aula_vista = any (coalesce(v_ambito.tutorias, '{}')))
         and (p_aula_id is null or v.aula_vista = p_aula_id)
    ),
    filtradas as (
      select v.* from visibles v where coalesce(p_incluir_bajo, false) or v.nivel in ('ALTO', 'MEDIO')
    )
    select jsonb_build_object(
      'activa', (select c.prediccion_activa from app.alerta_configuracion c),
      'modelo', (select app.resumen_prediccion_modelo(m.id) from app.prediccion_modelo m where m.activo),
      'calculada_en', (select max(v.calculada_en) from visibles v),
      'evaluados', (select count(*) from visibles),
      'altos', (select count(*) from visibles v where v.nivel = 'ALTO'),
      'medios', (select count(*) from visibles v where v.nivel = 'MEDIO'),
      'total', (select count(*) from filtradas),
      'filas', coalesce((
        select jsonb_agg(app.resumen_prediccion(f.estudiante_id) order by f.probabilidad desc, f.estudiante_id)
          from (select * from filtradas order by probabilidad desc limit 500) f), '[]'::jsonb)));
end;
$$;

create or replace function api.riesgo_estudiante(p_estudiante_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor app.cuenta;
  v_ambito record;
  v_aula uuid;
begin
  v_actor := app.exigir_personal(array['ADMIN', 'AUXILIAR', 'DOCENTE'], false);
  v_ambito := app.alerta_ambito(v_actor);
  if not exists (select 1 from app.estudiante e where e.id = p_estudiante_id) then
    perform app.lanzar('estudiante_no_encontrado', 'El estudiante no existe.', 404);
  end if;
  if not v_ambito.todo then
    -- Hallazgo 45: decide el aula vigente; la del cálculo solo si hoy no tiene asignación.
    select app.prediccion_aula_vista(p.estudiante_id, p.anio_id, p.aula_id) into v_aula
      from app.prediccion_estudiante p where p.estudiante_id = p_estudiante_id;
    if v_aula is null then
      v_aula := (app.aula_vigente_estudiante(p_estudiante_id)).id;
    end if;
    if v_aula is null or not (v_aula = any (coalesce(v_ambito.tutorias, '{}'))) then
      perform app.lanzar('estudiante_no_encontrado', 'El estudiante no existe.', 404);
    end if;
  end if;
  return jsonb_build_object(
    'activa', (select c.prediccion_activa from app.alerta_configuracion c),
    'modelo', (select app.resumen_prediccion_modelo(m.id) from app.prediccion_modelo m where m.activo),
    'prediccion', app.resumen_prediccion(p_estudiante_id));
end;
$$;

-- -----------------------------------------------------------------------------
-- 7. Privilegios.
-- -----------------------------------------------------------------------------
revoke all on function app.aula_estudiante_en(uuid, uuid, date) from public, anon, authenticated, service_role;
revoke all on function app.alerta_aula_vista(app.alerta_asistencia) from public, anon, authenticated, service_role;
revoke all on function app.prediccion_aula_vista(uuid, uuid, uuid) from public, anon, authenticated, service_role;
revoke all on function app.alerta_registrar(uuid, timestamptz, text, uuid, uuid, uuid, text, date, date, jsonb, text)
  from public, anon, authenticated, service_role;
revoke all on function app.alerta_visible(app.alerta_asistencia, boolean, boolean, uuid[]) from public, anon, authenticated, service_role;
revoke all on function app.resumen_alerta(uuid, boolean) from public, anon, authenticated, service_role;
revoke all on function api.alertas_listar(text, text, text, uuid, uuid, integer, integer) from public, anon, authenticated, service_role;
revoke all on function app.resumen_prediccion(uuid) from public, anon, authenticated, service_role;
revoke all on function api.riesgo_listar(boolean, uuid) from public, anon, authenticated, service_role;
revoke all on function api.riesgo_estudiante(uuid) from public, anon, authenticated, service_role;
grant execute on function api.alertas_listar(text, text, text, uuid, uuid, integer, integer) to authenticated;
grant execute on function api.riesgo_listar(boolean, uuid) to authenticated;
grant execute on function api.riesgo_estudiante(uuid) to authenticated;
