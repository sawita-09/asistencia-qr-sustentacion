-- =============================================================================
-- Calendario: varios días sin clases de una vez
-- Requisitos: RF-CAL (excepciones por fecha) · Base Maestra N-212 · pedido de la
--             usuaria del 11-11-2026 («una semana no habrá clases»)
-- Qué hace:
--   - api.calendario_excepcion_crear_rango: registra el mismo día no lectivo
--     (feriado, vacaciones o sin clases) en cada día de lunes a viernes entre
--     «desde» y «hasta» (hasta 31 días seguidos), con el mismo alcance y motivo.
--     Cada día pasa por api.calendario_excepcion_crear: mismas validaciones,
--     una auditoría y, si ya tenía registros, un caso en revisión por día (§7.2).
--   - Todo o nada: si un día falla (por ejemplo, ya tiene una regla con el mismo
--     alcance), no se guarda ninguno. Las fechas en conflicto se nombran antes
--     de empezar para que el mensaje sea claro.
--   - Idempotente con p_operation_id; la clave de cada día se deriva de ella.
-- Reversión:  drop function api.calendario_excepcion_crear_rango (no toca datos).
-- =============================================================================

create function api.calendario_excepcion_crear_rango(
  p_operation_id uuid,
  p_anio_id uuid,
  p_desde date,
  p_hasta date,
  p_alcance text,
  p_grado integer,
  p_aula_id uuid,
  p_categoria text,
  p_motivo text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_motivo text;
  v_contenido jsonb;
  v_previo jsonb;
  v_grado integer := case when p_alcance = 'GRADO' then p_grado end;
  v_aula uuid := case when p_alcance = 'AULA' then p_aula_id end;
  v_choques text;
  v_fecha date;
  v_dia jsonb;
  v_creadas jsonb := '[]'::jsonb;
  v_resultado jsonb;
begin
  perform app.exigir_personal(array['ADMIN', 'AUXILIAR'], true);
  v_motivo := app.exigir_motivo(p_motivo);
  if p_desde is null or p_hasta is null then
    perform app.lanzar('fecha_requerida', 'Indica las fechas «Desde» y «Hasta».', 422);
  end if;
  if p_hasta < p_desde then
    perform app.lanzar('rango_invalido', 'La fecha «Hasta» no puede ser anterior a «Desde».', 422);
  end if;
  if p_hasta - p_desde > 30 then
    perform app.lanzar('rango_demasiado_largo', 'Se pueden marcar hasta 31 días seguidos de una vez.', 422);
  end if;
  if not exists (select 1 from pg_catalog.generate_series(p_desde, p_hasta, interval '1 day') d
                  where extract(isodow from d) < 6) then
    perform app.lanzar('rango_sin_dias_habiles', 'Entre esas fechas no hay ningún día de lunes a viernes.', 422);
  end if;

  v_contenido := jsonb_build_object('anio_id', p_anio_id, 'desde', p_desde, 'hasta', p_hasta, 'alcance', p_alcance,
    'grado', v_grado, 'aula_id', v_aula, 'categoria', p_categoria, 'motivo', v_motivo);
  v_previo := app.idempotencia_iniciar(p_operation_id, 'calendario.excepcion_crear_rango', v_contenido);
  if v_previo is not null then
    return v_previo;
  end if;

  select string_agg(pg_catalog.to_char(e.fecha, 'DD/MM'), ', ' order by e.fecha) into v_choques
    from app.calendario_excepcion e
   where e.fecha between p_desde and p_hasta
     and extract(isodow from e.fecha) < 6
     and e.alcance = p_alcance
     and coalesce(e.grado, 0) = coalesce(v_grado, 0)
     and coalesce(e.aula_id, '00000000-0000-0000-0000-000000000000'::uuid)
         = coalesce(v_aula, '00000000-0000-0000-0000-000000000000'::uuid);
  if v_choques is not null then
    perform app.lanzar('excepcion_duplicada',
      'Ya hay una regla con el mismo alcance el ' || v_choques
        || '. Elimínala o cambia las fechas: no se guardó ningún día.', 409);
  end if;

  for v_fecha in select d::date from pg_catalog.generate_series(p_desde, p_hasta, interval '1 day') d loop
    continue when extract(isodow from v_fecha) > 5;
    v_dia := api.calendario_excepcion_crear(
      pg_catalog.md5(p_operation_id::text || v_fecha::text)::uuid, p_anio_id, v_fecha, p_alcance,
      p_grado, p_aula_id, 'NO_LECTIVO', null, v_motivo, p_categoria);
    v_creadas := v_creadas || jsonb_build_array(v_dia);
  end loop;

  v_resultado := jsonb_build_object(
    'excepciones', v_creadas,
    'dias', jsonb_array_length(v_creadas),
    'casos_revision', (select count(*) from jsonb_array_elements(v_creadas) x
                        where x ->> 'caso_revision_id' is not null));
  perform app.idempotencia_registrar(p_operation_id, 'calendario.excepcion_crear_rango', v_contenido, v_resultado);
  return v_resultado;
end;
$$;

-- -----------------------------------------------------------------------------
-- Privilegios
-- -----------------------------------------------------------------------------
revoke all on function api.calendario_excepcion_crear_rango(uuid, uuid, date, date, text, integer, uuid, text, text)
  from public, anon, authenticated, service_role;
grant execute on function api.calendario_excepcion_crear_rango(uuid, uuid, date, date, text, integer, uuid, text, text)
  to authenticated;
