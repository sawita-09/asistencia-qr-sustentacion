-- =============================================================================
-- Cambio de aula solo dentro del mismo grado (N-232)
-- Requisitos: Base Maestra §6.3 (RF-EST-06, RF-EST-07) · N-232
-- Qué hace:   - api.estudiante_cambiar_aula rechaza un aula de otro grado
--               (grado_distinto, 422): durante el año un estudiante solo cambia de
--               sección (de 5.º A a 5.º B), nunca de grado.
--             - Gana p_correccion_grado (por defecto false): el administrador puede
--               corregir un grado registrado por error, con motivo; se audita como
--               estudiante.corregir_grado. Otro rol recibe 403; marcarlo con un aula
--               del mismo grado da 422 (correccion_grado_innecesaria).
--             La firma anterior de cinco parámetros sigue funcionando (mismo grado).
--             Las asignaciones ya hechas no cambian.
-- Reversión:  `drop function api.estudiante_cambiar_aula(uuid, uuid, uuid, date, text,
--             boolean)` y volver a crearla como en 20261021100100, con sus permisos.
-- =============================================================================
drop function api.estudiante_cambiar_aula(uuid, uuid, uuid, date, text);

create function api.estudiante_cambiar_aula(
  p_operation_id uuid,
  p_estudiante_id uuid,
  p_aula_id uuid,
  p_fecha_efectiva date,
  p_motivo text,
  p_correccion_grado boolean default false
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
  v_actual app.asignacion_estudiante;
  v_aula app.aula;
  v_antes jsonb;
  v_nueva uuid;
  v_caso uuid;
  v_advertencias jsonb := '[]'::jsonb;
  v_resultado jsonb;
  v_cuenta app.cuenta;
  v_grado_actual smallint;
  v_correccion boolean := coalesce(p_correccion_grado, false);
begin
  v_cuenta := app.exigir_personal(array['ADMIN', 'AUXILIAR'], true);
  v_motivo := app.exigir_motivo(p_motivo);
  if p_aula_id is null then
    perform app.lanzar('aula_requerida', 'Indica el aula.', 422);
  end if;
  if p_fecha_efectiva is null then
    perform app.lanzar('fecha_efectiva_requerida', 'Indica la fecha efectiva.', 422);
  end if;
  v_contenido := jsonb_build_object('estudiante_id', p_estudiante_id, 'aula_id', p_aula_id,
                                    'fecha_efectiva', p_fecha_efectiva, 'motivo', v_motivo,
                                    'correccion_grado', v_correccion);
  v_previo := app.idempotencia_iniciar(p_operation_id, 'estudiante.cambiar_aula', v_contenido);
  if v_previo is not null then
    return v_previo;
  end if;

  perform app.estudiante_o_error(p_estudiante_id);
  select * into v_actual from app.asignacion_estudiante
   where estudiante_id = p_estudiante_id and vigencia @> p_fecha_efectiva
     for update;
  if not found then
    perform app.lanzar('sin_aula_en_fecha',
      'El estudiante no tiene aula asignada en esa fecha. Para asignarle una, usa «Incorporar».', 409);
  end if;
  if v_actual.aula_id = p_aula_id then
    perform app.lanzar('misma_aula', 'El estudiante ya está en esa aula en esa fecha.', 422);
  end if;
  if lower(v_actual.vigencia) = p_fecha_efectiva then
    perform app.lanzar('cambio_mismo_dia',
      'El estudiante empieza en su aula actual ese mismo día y no puede tener dos aulas el mismo día. Elige una fecha posterior.', 409);
  end if;

  v_aula := app.aula_o_error(p_aula_id);
  if v_aula.anio_id <> v_actual.anio_id then
    perform app.lanzar('aula_de_otro_anio', 'El aula nueva debe ser del mismo año escolar.', 422);
  end if;
  -- N-232: durante el año solo se cambia de sección dentro del mismo grado. Un grado
  -- registrado por error lo corrige el administrador, marcándolo y con motivo.
  select grado into v_grado_actual from app.aula where id = v_actual.aula_id;
  if v_correccion then
    if not ('ADMIN' = any(app.roles_vigentes(v_cuenta.id))) then
      perform app.lanzar('correccion_grado_solo_admin',
        'Solo el administrador puede corregir el grado de un estudiante.', 403);
    end if;
    if v_aula.grado = v_grado_actual then
      perform app.lanzar('correccion_grado_innecesaria',
        'La nueva aula es del mismo grado: es un cambio de sección, no una corrección de grado.', 422);
    end if;
  elsif v_aula.grado <> v_grado_actual then
    perform app.lanzar('grado_distinto',
      'Durante el año solo se cambia de sección dentro del mismo grado. Si el grado se registró por error, el administrador puede corregirlo.', 422);
  end if;
  perform app.anio_para_asignar(v_aula, p_fecha_efectiva);

  v_antes := app.resumen_asignacion_estudiante(v_actual.id);
  -- Aula anterior hasta D-1; la nueva, desde D hasta donde llegaba la anterior
  -- (si la anterior ya tenía un término programado, lo hereda).
  update app.asignacion_estudiante
     set vigencia = daterange(lower(vigencia), p_fecha_efectiva, '[)'),
         causa_termino = 'CAMBIO_AULA', motivo_termino = v_motivo,
         terminada_por = (select actor_id from app.actor_actual()), terminada_en = now()
   where id = v_actual.id;
  v_nueva := app.insertar_asignacion(p_estudiante_id, v_aula, p_fecha_efectiva, upper(v_actual.vigencia),
                                     'CAMBIO_AULA', v_actual.id, v_actual.causa_termino, v_actual.motivo_termino);
  v_caso := app.revisar_incorporacion(v_nueva);
  if v_caso is not null then
    v_advertencias := v_advertencias || jsonb_build_object('codigo', 'caso_revision', 'caso_id', v_caso,
      'mensaje', 'La fecha efectiva es anterior a hoy y el aula ya tiene registros en ese periodo: se abrió un caso en revisión.');
  end if;

  v_resultado := jsonb_build_object('estudiante', app.detalle_estudiante(p_estudiante_id),
                                    'advertencias', v_advertencias);
  perform app.auditar(case when v_correccion then 'estudiante.corregir_grado' else 'estudiante.cambiar_aula' end,
    'estudiante', p_estudiante_id::text, v_antes,
    jsonb_build_object('anterior', app.resumen_asignacion_estudiante(v_actual.id),
                       'nueva', app.resumen_asignacion_estudiante(v_nueva)), v_motivo);
  perform app.idempotencia_registrar(p_operation_id, 'estudiante.cambiar_aula', v_contenido, v_resultado);
  return v_resultado;
end;
$$;

comment on function api.estudiante_cambiar_aula(uuid, uuid, uuid, date, text, boolean) is
  'Cambio de sección desde una fecha (RF-EST-06). Solo dentro del mismo grado; el administrador corrige un grado registrado por error con p_correccion_grado (N-232).';

revoke all on function api.estudiante_cambiar_aula(uuid, uuid, uuid, date, text, boolean) from public, anon, authenticated, service_role;
grant execute on function api.estudiante_cambiar_aula(uuid, uuid, uuid, date, text, boolean) to authenticated;
