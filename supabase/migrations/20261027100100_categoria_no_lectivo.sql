-- =============================================================================
-- Categoría de los días no lectivos (feriado, vacaciones, sin clases)
-- Requisitos: RF-ORG-03 · Base Maestra §7.2 · N-28
-- Qué hace:   el día NO_LECTIVO puede llevar una categoría opcional (FERIADO,
--             VACACIONES o SIN_CLASES) para que el calendario se vea por
--             colores (pedido de la usuaria). No cambia ninguna regla: los tres
--             son igual de no lectivos. La función de creación recibe
--             p_categoria al final (cambia la firma: se elimina la anterior).
-- Reversión:  la columna es opcional; volver a la versión de 20261026100300.
-- =============================================================================

alter table app.calendario_excepcion
  add column categoria text,
  add constraint calendario_excepcion_categoria_valida check (
    categoria is null or (tipo = 'NO_LECTIVO' and categoria in ('FERIADO', 'VACACIONES', 'SIN_CLASES')));

create or replace function app.resumen_calendario_excepcion(p_id uuid)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object(
    'id', e.id,
    'anio_id', e.anio_id,
    'fecha', e.fecha,
    'alcance', e.alcance,
    'grado', e.grado,
    'aula_id', e.aula_id,
    'aula', case when e.aula_id is null then null else app.nombre_aula(x.grado, x.seccion) end,
    'tipo', e.tipo,
    'categoria', e.categoria,
    'hora_interrupcion', e.hora_interrupcion,
    'motivo', e.motivo,
    'creada_en', e.creada_en
  )
  from app.calendario_excepcion e
  left join app.aula x on x.id = e.aula_id
  where e.id = p_id;
$$;

drop function api.calendario_excepcion_crear(uuid, uuid, date, text, integer, uuid, text, time, text);

create function api.calendario_excepcion_crear(
  p_operation_id uuid,
  p_anio_id uuid,
  p_fecha date,
  p_alcance text,
  p_grado integer,
  p_aula_id uuid,
  p_tipo text,
  p_hora_interrupcion time,
  p_motivo text,
  p_categoria text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor app.cuenta;
  v_anio app.anio_escolar;
  v_aula app.aula;
  v_motivo text;
  v_contenido jsonb;
  v_previo jsonb;
  v_id uuid;
  v_resultado jsonb;
begin
  v_actor := app.exigir_personal(array['ADMIN', 'AUXILIAR'], true);
  v_motivo := app.exigir_motivo(p_motivo);
  if p_fecha is null then
    perform app.lanzar('fecha_requerida', 'Indica la fecha.', 422);
  end if;
  if p_alcance is null or p_alcance not in ('INSTITUCION', 'GRADO', 'AULA') then
    perform app.lanzar('alcance_invalido', 'El alcance debe ser INSTITUCION, GRADO o AULA.', 422);
  end if;
  if p_tipo is null or p_tipo not in ('NO_LECTIVO', 'JORNADA_ESPECIAL', 'INTERRUPCION') then
    perform app.lanzar('tipo_invalido', 'El tipo debe ser NO_LECTIVO, JORNADA_ESPECIAL o INTERRUPCION.', 422);
  end if;
  if (p_tipo = 'INTERRUPCION') <> (p_hora_interrupcion is not null) then
    perform app.lanzar('hora_interrupcion_invalida', 'La interrupción lleva hora; los demás tipos, no.', 422);
  end if;
  if p_alcance = 'GRADO' and (p_grado is null or not exists (select 1 from app.grado where numero = p_grado)) then
    perform app.lanzar('grado_invalido', 'El grado debe estar entre 1 y 5.', 422);
  end if;
  if p_categoria is not null and (p_tipo <> 'NO_LECTIVO' or p_categoria not in ('FERIADO', 'VACACIONES', 'SIN_CLASES')) then
    perform app.lanzar('categoria_invalida',
      'La categoría (FERIADO, VACACIONES o SIN_CLASES) solo se indica en un día no lectivo.', 422);
  end if;
  if p_alcance = 'AULA' and p_aula_id is null then
    perform app.lanzar('aula_requerida', 'Indica el aula.', 422);
  end if;

  v_contenido := jsonb_build_object('anio_id', p_anio_id, 'fecha', p_fecha, 'alcance', p_alcance,
    'grado', case when p_alcance = 'GRADO' then p_grado end,
    'aula_id', case when p_alcance = 'AULA' then p_aula_id end,
    'tipo', p_tipo, 'hora_interrupcion', p_hora_interrupcion, 'motivo', v_motivo, 'categoria', p_categoria);
  v_previo := app.idempotencia_iniciar(p_operation_id, 'calendario.excepcion_crear', v_contenido);
  if v_previo is not null then
    return v_previo;
  end if;

  v_anio := app.anio_o_error(p_anio_id);
  perform app.exigir_anio_modificable(v_anio);
  if p_fecha < v_anio.inicio or p_fecha > v_anio.fin then
    perform app.lanzar('fecha_fuera_del_anio', 'La fecha debe estar dentro del año escolar.', 422);
  end if;
  if p_alcance = 'AULA' then
    v_aula := app.aula_o_error(p_aula_id);
    if v_aula.anio_id <> p_anio_id then
      perform app.lanzar('aula_de_otro_anio', 'El aula no pertenece a ese año escolar.', 422);
    end if;
  end if;
  if exists (select 1 from app.calendario_excepcion
              where fecha = p_fecha and alcance = p_alcance
                and coalesce(grado, 0) = coalesce(case when p_alcance = 'GRADO' then p_grado end, 0)
                and coalesce(aula_id, '00000000-0000-0000-0000-000000000000'::uuid)
                    = coalesce(case when p_alcance = 'AULA' then p_aula_id end, '00000000-0000-0000-0000-000000000000'::uuid)) then
    perform app.lanzar('excepcion_duplicada',
      'Ya existe una regla con el mismo alcance para esa fecha. Elimínala antes de crear otra.', 409);
  end if;

  insert into app.calendario_excepcion (anio_id, fecha, alcance, grado, aula_id, tipo, hora_interrupcion, motivo, creada_por, categoria)
  values (p_anio_id, p_fecha, p_alcance,
          case when p_alcance = 'GRADO' then p_grado end,
          case when p_alcance = 'AULA' then p_aula_id end,
          p_tipo, p_hora_interrupcion, v_motivo, v_actor.id, p_categoria)
  returning id into v_id;

  v_resultado := app.resumen_calendario_excepcion(v_id);
  perform app.auditar('calendario.excepcion_crear', 'calendario_excepcion', v_id::text, null, v_resultado, v_motivo);
  -- §7.2: sobre fechas con registros, caso en revisión; nada se recalcula en silencio.
  v_resultado := v_resultado || jsonb_build_object('caso_revision_id', app.revisar_cambio_calendario(v_resultado, 'CREAR'));
  perform app.idempotencia_registrar(p_operation_id, 'calendario.excepcion_crear', v_contenido, v_resultado);
  return v_resultado;
end;
$$;

revoke all on function api.calendario_excepcion_crear(uuid, uuid, date, text, integer, uuid, text, time, text, text) from public, anon, authenticated, service_role;
grant execute on function api.calendario_excepcion_crear(uuid, uuid, date, text, integer, uuid, text, time, text, text) to authenticated;
