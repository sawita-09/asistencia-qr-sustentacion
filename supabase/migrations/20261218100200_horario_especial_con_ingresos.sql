-- =============================================================================
-- Horario especial creado cuando ya hay ingresos: caso en «Registros por revisar»
-- Requisitos: RF-ORG (excepciones de horario) · Base §7.2 (nada se recalcula en silencio),
--             RF-REV-01 · revisión del código del 11/12-12-2026, hallazgo 36
-- Qué corrige:
--   api.horario_excepcion_crear guardaba un horario especial para una fecha en la que ya había
--   ingresos sin decir nada: la puntualidad de esos ingresos se calculó con el horario anterior
--   y nadie se enteraba. Decisión de la responsable: NO reclasificar (como el calendario, §7.2)
--   y abrir un caso CAMBIO_HORARIO con la lista de afectados para que se revise a mano.
--   - Afectados: estudiantes con ingreso (INGRESO o PRESENCIA_CONFIRMADA, no anulado) ese día
--     en un aula cuyo horario pasa a ser el nuevo (app.horario_efectivo después de insertar: un
--     horario de aula manda sobre uno de grado o de institución, que entonces no la afecta).
--   - El caso guarda el horario, las aulas y, por estudiante, su aula, la hora de llegada y la
--     clasificación con que quedó. Un aula sola queda también en caso_revision.aula_id.
--   - La respuesta incluye caso_revision_id (null si no había ingresos), como el calendario.
--   - Se agrega CAMBIO_HORARIO a los tipos de caso admitidos.
-- Misma firma: se conservan los privilegios; se reafirman al final por la regla del proyecto.
-- Reversión: reaplicar api.horario_excepcion_crear de 20261020100200, eliminar
--            app.revisar_cambio_horario y volver al check anterior (sin casos CAMBIO_HORARIO).
-- =============================================================================

alter table app.caso_revision drop constraint caso_revision_tipo_valido;
alter table app.caso_revision add constraint caso_revision_tipo_valido check (tipo in (
  'INCORPORACION_RETROACTIVA', 'SUSPENSION_RETROACTIVA', 'CAMBIO_CALENDARIO',
  'SALIDA_AUTOMATICA_INCIERTA', 'CONFLICTO_CIERRE', 'CAMBIO_HORARIO'));

-- Caso por un horario especial creado sobre una fecha con ingresos, o NULL.
create function app.revisar_cambio_horario(p_excepcion jsonb)
returns uuid
language plpgsql
set search_path = ''
as $$
declare
  v_id uuid := (p_excepcion ->> 'id')::uuid;
  v_fecha date := (p_excepcion ->> 'fecha')::date;
  v_aulas jsonb;
  v_estudiantes jsonb;
  v_caso uuid;
begin
  with aulas as (
    select x.id, x.grado, x.seccion
      from app.aula x
     where x.anio_id = (p_excepcion ->> 'anio_id')::uuid
       and (select h.excepcion_id from app.horario_efectivo(x.id, v_fecha) h) = v_id
  ),
  afectados as (
    select a.id as aula_id, a.grado, a.seccion, e.id, e.codigo, e.apellidos, e.nombres,
           h.hora_observada, d.clasificacion_final
      from aulas a
      join app.hecho_asistencia h on h.aula_id = a.id and h.fecha = v_fecha
                                 and h.tipo in ('INGRESO', 'PRESENCIA_CONFIRMADA') and h.anulado_en is null
      join app.estudiante e on e.id = h.estudiante_id
      left join app.estado_diario d on d.estudiante_id = e.id and d.fecha = v_fecha
  )
  select (select jsonb_agg(jsonb_build_object('aula_id', t.aula_id, 'aula', app.nombre_aula(t.grado, t.seccion),
                                              'ingresos', t.n) order by t.grado, t.seccion)
            from (select aula_id, grado, seccion, count(*) as n from afectados group by aula_id, grado, seccion) t),
         jsonb_agg(jsonb_build_object('estudiante_id', f.id, 'codigo', f.codigo, 'apellidos', f.apellidos,
                                      'nombres', f.nombres, 'aula', app.nombre_aula(f.grado, f.seccion),
                                      'hora', f.hora_observada, 'clasificacion', f.clasificacion_final)
                   order by f.grado, f.seccion, f.apellidos, f.nombres)
    into v_aulas, v_estudiantes
    from afectados f;
  if v_estudiantes is null then
    return null;
  end if;

  insert into app.caso_revision (tipo, aula_id, desde, hasta, referencias, creado_por)
  values ('CAMBIO_HORARIO',
          case when jsonb_array_length(v_aulas) = 1 then (v_aulas -> 0 ->> 'aula_id')::uuid end,
          v_fecha, v_fecha,
          jsonb_build_object('accion', 'CREAR', 'horario', p_excepcion, 'aulas', v_aulas,
                             'estudiantes', v_estudiantes),
          (select actor_id from app.actor_actual()))
  returning id into v_caso;
  perform app.auditar('caso_revision.abrir', 'caso_revision', v_caso::text, null,
    jsonb_build_object('tipo', 'CAMBIO_HORARIO', 'fecha', v_fecha, 'aulas', v_aulas,
                       'estudiantes', jsonb_array_length(v_estudiantes)));
  return v_caso;
end;
$$;
comment on function app.revisar_cambio_horario(jsonb) is
  'Hallazgo 36: caso CAMBIO_HORARIO con los ingresos ya registrados que el horario especial no reclasifica.';

create or replace function api.horario_excepcion_crear(
  p_operation_id uuid,
  p_anio_id uuid,
  p_fecha date,
  p_alcance text,
  p_grado integer,
  p_aula_id uuid,
  p_apertura time,
  p_entrada time,
  p_tolerancia_minutos integer,
  p_limite_qr time,
  p_salida_regular time,
  p_fin_salida time,
  p_motivo text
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
  if p_alcance = 'GRADO' and (p_grado is null or not exists (select 1 from app.grado where numero = p_grado)) then
    perform app.lanzar('grado_invalido', 'El grado debe estar entre 1 y 5.', 422);
  end if;
  if p_alcance = 'AULA' and p_aula_id is null then
    perform app.lanzar('aula_requerida', 'Indica el aula.', 422);
  end if;
  perform app.validar_horario(p_apertura, p_entrada, p_tolerancia_minutos, p_limite_qr, p_salida_regular, p_fin_salida);

  v_contenido := jsonb_build_object('anio_id', p_anio_id, 'fecha', p_fecha, 'alcance', p_alcance,
    'grado', case when p_alcance = 'GRADO' then p_grado end,
    'aula_id', case when p_alcance = 'AULA' then p_aula_id end,
    'apertura', p_apertura, 'entrada', p_entrada, 'tolerancia_minutos', p_tolerancia_minutos,
    'limite_qr', p_limite_qr, 'salida_regular', p_salida_regular, 'fin_salida', p_fin_salida,
    'motivo', v_motivo);
  v_previo := app.idempotencia_iniciar(p_operation_id, 'horario.excepcion_crear', v_contenido);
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
  if exists (select 1 from app.horario_excepcion
              where fecha = p_fecha and alcance = p_alcance
                and coalesce(grado, 0) = coalesce(case when p_alcance = 'GRADO' then p_grado end, 0)
                and coalesce(aula_id, '00000000-0000-0000-0000-000000000000'::uuid)
                    = coalesce(case when p_alcance = 'AULA' then p_aula_id end, '00000000-0000-0000-0000-000000000000'::uuid)) then
    perform app.lanzar('excepcion_duplicada',
      'Ya existe un horario con el mismo alcance para esa fecha. Elimínalo antes de crear otro.', 409);
  end if;

  insert into app.horario_excepcion (anio_id, fecha, alcance, grado, aula_id, apertura, entrada,
    tolerancia_minutos, limite_qr, salida_regular, fin_salida, motivo, creada_por)
  values (p_anio_id, p_fecha, p_alcance,
          case when p_alcance = 'GRADO' then p_grado end,
          case when p_alcance = 'AULA' then p_aula_id end,
          p_apertura, p_entrada, p_tolerancia_minutos, p_limite_qr, p_salida_regular, p_fin_salida,
          v_motivo, v_actor.id)
  returning id into v_id;

  v_resultado := app.resumen_horario_excepcion(v_id);
  perform app.auditar('horario.excepcion_crear', 'horario_excepcion', v_id::text, null, v_resultado, v_motivo);
  -- Hallazgo 36: si ese día ya hay ingresos en las aulas que pasan a usar este horario, no se
  -- reclasifica nada; se abre un caso con la lista para que alguien lo revise.
  v_resultado := v_resultado || jsonb_build_object('caso_revision_id', app.revisar_cambio_horario(v_resultado));
  perform app.idempotencia_registrar(p_operation_id, 'horario.excepcion_crear', v_contenido, v_resultado);
  return v_resultado;
end;
$$;


revoke all on function app.revisar_cambio_horario(jsonb) from public, anon, authenticated, service_role;
revoke all on function api.horario_excepcion_crear(uuid, uuid, date, text, integer, uuid, time, time, integer, time, time, time, text)
  from public, anon, authenticated, service_role;
grant execute on function api.horario_excepcion_crear(uuid, uuid, date, text, integer, uuid, time, time, integer, time, time, time, text)
  to authenticated;
