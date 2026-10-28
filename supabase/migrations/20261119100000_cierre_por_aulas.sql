-- =============================================================================
-- Cierre del día con una lista de aulas
-- Requisitos: RF-ASI-08, RF-ASI-09 · Base Maestra §5, N-185 · revisión de la
--             usuaria U16 (F13e-2)
-- Qué hace:
--   - app.cerrar_aulas(actor, fecha, aulas, instante): la regla del cierre
--     manual en un solo lugar: por cada aula, bloqueo por aula y fecha,
--     evaluación (lista, ya cerrada, no lectivo, antes de hora…), cierre con
--     F para quien no ingresó, auditoría. Cada aula por separado: una que no
--     se pueda cerrar no impide las demás.
--   - api.cierre_diario_ejecutar (por alcance) conserva su firma y su
--     respuesta y pasa a usar app.cerrar_aulas.
--   - api.cierre_diario_ejecutar_aulas(p_operation_id, p_fecha, p_aula_ids):
--     las aulas marcadas con casillas (hasta 60, repetidas una vez). Un aula
--     que no existe se rechaza antes de cerrar ninguna. Misma respuesta por
--     aula que la vista previa. ADMIN y AUXILIAR.
--   La vista previa de toda la secundaria ya informa cada aula: no hace falta
--   otra.
-- Reversión:  recrear api.cierre_diario_ejecutar de 20261026100000 y eliminar
--             las funciones nuevas (no toca datos).
-- =============================================================================

create function app.cerrar_aulas(p_actor_id uuid, p_fecha date, p_aulas uuid[], p_ahora timestamptz)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_aula_id uuid;
  v_eval jsonb;
  v_cierre_id uuid;
  v_est record;
  v_faltas integer;
  v_presentes integer;
  v_resultados jsonb := '[]'::jsonb;
begin
  foreach v_aula_id in array p_aulas loop
    -- Serializa el cierre del aula frente a otro cierre simultáneo.
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('cierre|' || v_aula_id::text || '|' || p_fecha::text, 7));
    v_eval := app.evaluar_cierre_aula(v_aula_id, p_fecha, p_ahora);
    if v_eval ->> 'estado' <> 'LISTA' then
      v_resultados := v_resultados || v_eval;
      continue;
    end if;
    perform app.periodo_abierto_o_error(v_aula_id, p_fecha);

    insert into app.cierre_diario (aula_id, fecha, modalidad, responsable_id, hora_efectiva)
    values (v_aula_id, p_fecha, 'MANUAL', p_actor_id, p_ahora)
    returning id into v_cierre_id;

    -- El cierre inserta F solo donde no hay estado; un ingreso simultáneo gana
    -- porque el recálculo bloquea por estudiante y fecha (E-13).
    v_faltas := 0; v_presentes := 0;
    for v_est in select s.estudiante_id from app.asignacion_estudiante s
                  where s.aula_id = v_aula_id and s.vigencia @> p_fecha loop
      if (app.recalcular_estado_diario(v_est.estudiante_id, p_fecha)).resultado_base = 'FALTA' then
        v_faltas := v_faltas + 1;
      else
        v_presentes := v_presentes + 1;
      end if;
    end loop;
    update app.cierre_diario set faltas = v_faltas, presentes = v_presentes where id = v_cierre_id;
    perform app.auditar('cierre_diario.ejecutar', 'cierre_diario', v_cierre_id::text, null,
      jsonb_build_object('aula_id', v_aula_id, 'fecha', p_fecha, 'faltas', v_faltas, 'presentes', v_presentes));
    v_resultados := v_resultados || (app.evaluar_cierre_aula(v_aula_id, p_fecha, p_ahora) || jsonb_build_object('estado', 'CERRADA'));
  end loop;
  return v_resultados;
end;
$$;

create or replace function api.cierre_diario_ejecutar(
  p_operation_id uuid,
  p_alcance text,
  p_fecha date,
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
  v_ahora timestamptz := clock_timestamp();
  v_contenido jsonb;
  v_previo jsonb;
  v_aulas uuid[];
begin
  v_actor := app.exigir_personal(array['ADMIN', 'AUXILIAR'], true);
  perform app.validar_alcance_cierre(p_alcance, p_aula_id, p_grado, p_fecha, v_ahora);
  v_contenido := jsonb_build_object('alcance', p_alcance, 'fecha', p_fecha, 'aula_id', p_aula_id, 'grado', p_grado);
  v_previo := app.idempotencia_iniciar(p_operation_id, 'cierre_diario.ejecutar', v_contenido);
  if v_previo is not null then
    return v_previo;
  end if;
  if p_alcance = 'AULA' then
    perform app.aula_o_error(p_aula_id);
  end if;
  v_aulas := array(select x.id from app.aulas_del_alcance(p_alcance, p_aula_id, p_grado, p_fecha) x);
  v_previo := jsonb_build_object('fecha', p_fecha, 'alcance', p_alcance,
                                 'aulas', app.cerrar_aulas(v_actor.id, p_fecha, v_aulas, v_ahora));
  perform app.idempotencia_registrar(p_operation_id, 'cierre_diario.ejecutar', v_contenido, v_previo);
  return v_previo;
end;
$$;

create function api.cierre_diario_ejecutar_aulas(p_operation_id uuid, p_fecha date, p_aula_ids uuid[])
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor app.cuenta;
  v_ahora timestamptz := clock_timestamp();
  v_aulas uuid[];
  v_aula_id uuid;
  v_contenido jsonb;
  v_previo jsonb;
begin
  v_actor := app.exigir_personal(array['ADMIN', 'AUXILIAR'], true);
  v_aulas := array(select distinct a from unnest(p_aula_ids) a where a is not null order by a);
  if cardinality(v_aulas) = 0 then
    perform app.lanzar('aulas_requeridas', 'Elige al menos un aula.', 422);
  end if;
  if cardinality(v_aulas) > 60 then
    perform app.lanzar('demasiadas_aulas', 'Elige como máximo 60 aulas a la vez.', 422);
  end if;
  if p_fecha is null then
    perform app.lanzar('fecha_requerida', 'Indica la fecha.', 422);
  end if;
  if p_fecha > app.fecha_escolar(v_ahora) then
    perform app.lanzar('fecha_futura', 'No se cierran días futuros.', 422);
  end if;
  -- Todas deben existir antes de cerrar ninguna (lo demás se informa por aula).
  foreach v_aula_id in array v_aulas loop
    perform app.aula_o_error(v_aula_id);
  end loop;

  v_contenido := jsonb_build_object('fecha', p_fecha, 'aula_ids', to_jsonb(v_aulas));
  v_previo := app.idempotencia_iniciar(p_operation_id, 'cierre_diario.ejecutar_aulas', v_contenido);
  if v_previo is not null then
    return v_previo;
  end if;
  -- En el orden de las aulas (grado y sección), como la vista previa.
  v_aulas := array(select x.id from app.aula x where x.id = any (v_aulas) order by x.grado, x.seccion);
  v_previo := jsonb_build_object('fecha', p_fecha, 'aulas', app.cerrar_aulas(v_actor.id, p_fecha, v_aulas, v_ahora));
  perform app.idempotencia_registrar(p_operation_id, 'cierre_diario.ejecutar_aulas', v_contenido, v_previo);
  return v_previo;
end;
$$;

-- -----------------------------------------------------------------------------
-- Privilegios (create or replace conserva los de la RPC por alcance)
-- -----------------------------------------------------------------------------
revoke all on function app.cerrar_aulas(uuid, date, uuid[], timestamptz) from public, anon, authenticated, service_role;
revoke all on function api.cierre_diario_ejecutar_aulas(uuid, date, uuid[]) from public, anon, authenticated, service_role;
grant execute on function api.cierre_diario_ejecutar_aulas(uuid, date, uuid[]) to authenticated;
