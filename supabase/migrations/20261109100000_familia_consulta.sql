-- =============================================================================
-- Familia (E3, F11c): consulta del apoderado y sesión de las familias
-- Requisitos: RF-APO-05, invariante 9 · Base Maestra §5, N-133 a N-144 · ADR-14
-- Qué hace:
--   - app.dia_familia(estudiante, fecha): lo que ve una familia de un día
--     (N-133 a N-137): clasificación vigente, hora de ingreso y de salida,
--     movimientos con tipo y hora, y si una justificación cubre la falta o la
--     tardanza. Nunca quién registró, motivos, autorizaciones ni documentos.
--   - api.familia_estudiantes: hijos con vínculo aprobado, su aula y el estado
--     de hoy (N-141, N-142).
--   - api.familia_mes(estudiante, mes) y api.familia_dia(estudiante, fecha):
--     solo del año escolar actual (N-138), con el resumen del mes y el
--     porcentaje del año calculados como las estadísticas (N-140).
--   - Cada consulta comprueba el vínculo APROBADO en ese momento: uno revocado
--     o ajeno responde «no existe» (invariante 9).
--   - Sesión (N-143, revisa N-116): 7 días sin actividad para las cuentas solo
--     de familia; el personal mantiene una hora.
-- Reversión:  funciones nuevas; exigir_sesion, resumen_cuenta y
--             sesion_registrar_actividad conservan su firma (volver a
--             20261019201901 y 20261107100100 con otra migración).
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Sesión según el tipo de cuenta (N-143)
-- -----------------------------------------------------------------------------
create function app.inactividad_maxima(p_cuenta_id uuid)
returns interval
language sql
stable
set search_path = ''
as $$
  select case when exists (select 1 from app.cuenta c where c.id = p_cuenta_id and c.tipo = 'FAMILIA')
              then interval '7 days' else interval '1 hour' end;
$$;
comment on function app.inactividad_maxima(uuid) is
  'N-143: 7 días sin actividad para una cuenta solo de familia; una hora para el personal (aunque sea apoderado).';

create or replace function app.exigir_sesion(p_registrar_actividad boolean default false)
returns app.sesion_actividad
language plpgsql
set search_path = ''
as $$
declare
  v_usuario uuid := auth.uid();
  v_sesion_id uuid;
  v_sesion app.sesion_actividad;
begin
  begin
    v_sesion_id := (auth.jwt() ->> 'session_id')::uuid;
  exception when invalid_text_representation then
    v_sesion_id := null;
  end;

  if v_usuario is null or v_sesion_id is null then
    perform app.lanzar('sesion_invalida', 'La sesión no es válida. Inicia sesión nuevamente.', 401);
  end if;

  -- Cerrar sesión en Auth elimina la fila de auth.sessions: el acceso se corta ya.
  if not exists (select 1 from auth.sessions where id = v_sesion_id and user_id = v_usuario) then
    perform app.lanzar('sesion_cerrada', 'La sesión se cerró. Inicia sesión nuevamente.', 401);
  end if;

  select * into v_sesion from app.sesion_actividad where session_id = v_sesion_id for update;

  if not found then
    -- Primer uso de la sesión: requiere una cuenta existente (la FK lo exige).
    perform app.cuenta_actual();
    insert into app.sesion_actividad (session_id, cuenta_id)
    values (v_sesion_id, v_usuario)
    returning * into v_sesion;
    return v_sesion;
  end if;

  if v_sesion.cuenta_id <> v_usuario then
    perform app.lanzar('sesion_invalida', 'La sesión no es válida. Inicia sesión nuevamente.', 401);
  end if;
  if v_sesion.cerrada_en is not null then
    perform app.lanzar('sesion_cerrada', 'La sesión se cerró. Inicia sesión nuevamente.', 401);
  end if;
  if now() - v_sesion.ultima_actividad_humana > app.inactividad_maxima(v_usuario) then
    perform app.lanzar(
      'sesion_inactiva',
      'La sesión venció por inactividad. Inicia sesión nuevamente.',
      401
    );
  end if;

  if p_registrar_actividad then
    update app.sesion_actividad
       set ultima_actividad_humana = now()
     where session_id = v_sesion_id
    returning * into v_sesion;
  end if;

  return v_sesion;
end;
$$;

create or replace function app.resumen_cuenta(p_cuenta app.cuenta, p_sesion app.sesion_actividad)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object(
    'id', p_cuenta.id,
    'tipo', p_cuenta.tipo,
    'nombres', p_cuenta.nombres,
    'apellidos', p_cuenta.apellidos,
    'correo', (select u.email from auth.users u where u.id = p_cuenta.id),
    'roles', to_jsonb(app.roles_vigentes(p_cuenta.id)),
    'apoderado', app.es_apoderado(p_cuenta.id),
    'sesion_vence_en', p_sesion.ultima_actividad_humana + app.inactividad_maxima(p_cuenta.id)
  );
$$;

create or replace function api.sesion_registrar_actividad()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_cuenta app.cuenta;
  v_sesion app.sesion_actividad;
begin
  v_cuenta := app.exigir_cuenta(false);
  v_sesion := app.exigir_sesion(true);
  return jsonb_build_object('sesion_vence_en', v_sesion.ultima_actividad_humana + app.inactividad_maxima(v_cuenta.id));
end;
$$;

-- -----------------------------------------------------------------------------
-- Año que consulta la familia (N-138): el año escolar no cerrado que contiene
-- hoy; si no hay (vacaciones), el último no cerrado que ya empezó.
-- -----------------------------------------------------------------------------
create function app.anio_consulta_familia()
returns app.anio_escolar
language sql
stable
set search_path = ''
as $$
  select * from app.anio_escolar a
   where a.estado <> 'CERRADO' and a.inicio <= app.fecha_escolar()
   order by (app.fecha_escolar() between a.inicio and a.fin) desc, a.inicio desc
   limit 1;
$$;

-- El vínculo se comprueba en cada consulta: revocado o ajeno, «no existe» (invariante 9).
create function app.estudiante_de_familia_o_error(p_cuenta_id uuid, p_estudiante_id uuid)
returns app.estudiante
language plpgsql
set search_path = ''
as $$
declare
  v app.estudiante;
begin
  select e.* into v from app.estudiante e
   where e.id = p_estudiante_id
     and exists (select 1 from app.vinculo_apoderado w
                  where w.apoderado_id = p_cuenta_id and w.estudiante_id = e.id and w.estado = 'APROBADO');
  if not found then
    perform app.lanzar('estudiante_no_encontrado', 'El estudiante no existe.', 404);
  end if;
  return v;
end;
$$;

-- -----------------------------------------------------------------------------
-- Un día visto por la familia (N-133 a N-137, N-144)
-- estado: PUNTUAL | TARDANZA | FALTA | JUSTIFICADA | TARDANZA_JUSTIFICADA |
--         ASISTIO (ingreso sin clasificar) | SIN_REGISTRO | SIN_CLASES |
--         SIN_AULA | FUTURO
-- -----------------------------------------------------------------------------
create function app.dia_familia(p_estudiante_id uuid, p_fecha date)
returns jsonb
language plpgsql
stable
set search_path = ''
as $$
declare
  v_hoy date := app.fecha_escolar();
  v_asig app.asignacion_estudiante;
  v_lectivo boolean;
  v_estado app.estado_diario;
  v_cerrado boolean;
  v_alcance text;
  v_ingreso time;
  v_salida time;
  v_movimientos jsonb;
  v_codigo text;
begin
  v_asig := app.asignacion_en_fecha(p_estudiante_id, p_fecha);
  if v_asig.id is null then
    return jsonb_build_object('fecha', p_fecha, 'estado', 'SIN_AULA');
  end if;
  if p_fecha > v_hoy then
    return jsonb_build_object('fecha', p_fecha, 'estado', 'FUTURO');
  end if;
  select d.lectivo into v_lectivo from app.dia_escolar(v_asig.aula_id, p_fecha) d;
  if not coalesce(v_lectivo, false) then
    return jsonb_build_object('fecha', p_fecha, 'estado', 'SIN_CLASES');
  end if;

  select * into v_estado from app.estado_diario where estudiante_id = p_estudiante_id and fecha = p_fecha;
  v_cerrado := exists (select 1 from app.cierre_diario c
                        where c.aula_id = v_asig.aula_id and c.fecha = p_fecha and c.deshecho_en is null);
  if v_estado.justificacion_id is not null then
    select j.alcance into v_alcance from app.justificacion j where j.id = v_estado.justificacion_id;
  end if;

  select h.hora_observada into v_ingreso from app.hecho_asistencia h
   where h.estudiante_id = p_estudiante_id and h.fecha = p_fecha and h.anulado_en is null
     and h.tipo in ('INGRESO', 'PRESENCIA_CONFIRMADA')
   limit 1;
  select h.hora_observada into v_salida from app.hecho_asistencia h
   where h.estudiante_id = p_estudiante_id and h.fecha = p_fecha and h.anulado_en is null
     and h.tipo in ('SALIDA_REGULAR', 'SALIDA_MANUAL', 'SALIDA_ANTICIPADA', 'SALIDA_AUTOMATICA', 'CONFIRMACION_SALIDA')
   order by h.hora_observada desc nulls last, h.registrada_en desc
   limit 1;
  -- N-133: tipo y hora; nada de quién, motivo ni autorización.
  select coalesce(jsonb_agg(jsonb_build_object('tipo', h.tipo, 'hora', to_char(h.hora_observada, 'HH24:MI'))
                            order by h.hora_observada nulls last, h.registrada_en), '[]'::jsonb)
    into v_movimientos
    from app.hecho_asistencia h
   where h.estudiante_id = p_estudiante_id and h.fecha = p_fecha and h.anulado_en is null
     and h.tipo in ('SALIDA_ANTICIPADA', 'SALIDA_TEMPORAL', 'RETORNO', 'REINGRESO', 'SALIDA_AUTOMATICA');

  v_codigo := case
    when v_estado.estudiante_id is null then 'SIN_REGISTRO'
    when v_estado.clasificacion_final = 'PENDIENTE' then 'ASISTIO'
    else v_estado.clasificacion_final end;

  return jsonb_build_object(
    'fecha', p_fecha,
    'estado', v_codigo,
    -- N-136: hoy, sin cierre, todavía puede llegar.
    'cierre_pendiente', v_codigo = 'SIN_REGISTRO' and not v_cerrado,
    'hora_ingreso', to_char(v_ingreso, 'HH24:MI'),
    'hora_salida', to_char(v_salida, 'HH24:MI'),
    'justificacion', v_alcance,
    'movimientos', v_movimientos);
end;
$$;

-- Conteo del año escolar (N-140): la misma fórmula que las estadísticas (RF-REP-06).
create function app.conteo_familia(p_estudiante_id uuid, p_desde date, p_hasta date)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select app.conteo_asistencia(
    count(*) filter (where e.clasificacion_final = 'PUNTUAL'),
    count(*) filter (where e.clasificacion_final = 'TARDANZA'),
    count(*) filter (where e.clasificacion_final = 'TARDANZA_JUSTIFICADA'),
    count(*) filter (where e.clasificacion_final = 'FALTA'),
    count(*) filter (where e.clasificacion_final = 'JUSTIFICADA'),
    count(*) filter (where e.clasificacion_final = 'PENDIENTE'))
  from app.estado_diario e
  where e.estudiante_id = p_estudiante_id and e.fecha between p_desde and p_hasta;
$$;

-- -----------------------------------------------------------------------------
-- Hijos con vínculo aprobado (N-141, N-142)
-- -----------------------------------------------------------------------------
create function api.familia_estudiantes()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor app.cuenta;
  v_hoy date := app.fecha_escolar();
begin
  v_actor := app.exigir_cuenta(false);
  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'id', e.id, 'codigo', e.codigo, 'apellidos', e.apellidos, 'nombres', e.nombres,
             'parentesco', w.parentesco, 'parentesco_otro', w.parentesco_otro,
             'aula', (select app.nombre_aula(x.grado, x.seccion) from app.aula_vigente_estudiante(e.id) x
                       where x.id is not null),
             'hoy', app.dia_familia(e.id, v_hoy))
           order by e.apellidos, e.nombres, e.id)
      from app.vinculo_apoderado w join app.estudiante e on e.id = w.estudiante_id
     where w.apoderado_id = v_actor.id and w.estado = 'APROBADO'), '[]'::jsonb);
end;
$$;

-- -----------------------------------------------------------------------------
-- Un mes del año actual (N-138 a N-140)
-- -----------------------------------------------------------------------------
create function api.familia_mes(p_estudiante_id uuid, p_mes date default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor app.cuenta;
  v_estudiante app.estudiante;
  v_anio app.anio_escolar;
  v_mes date := date_trunc('month', coalesce(p_mes, app.fecha_escolar()))::date;
  v_inicio date;
  v_fin date;
begin
  v_actor := app.exigir_cuenta(false);
  v_estudiante := app.estudiante_de_familia_o_error(v_actor.id, p_estudiante_id);
  v_anio := app.anio_consulta_familia();
  if v_anio.id is null or v_mes > v_anio.fin or (v_mes + interval '1 month - 1 day')::date < v_anio.inicio then
    perform app.lanzar('fuera_del_anio', 'Solo se consulta el año escolar actual.', 422);
  end if;
  v_inicio := greatest(v_mes, v_anio.inicio);
  v_fin := least((v_mes + interval '1 month - 1 day')::date, v_anio.fin);

  return jsonb_build_object(
    'estudiante', jsonb_build_object('id', v_estudiante.id, 'codigo', v_estudiante.codigo,
                                     'apellidos', v_estudiante.apellidos, 'nombres', v_estudiante.nombres),
    'aula', (select app.nombre_aula(x.grado, x.seccion) from app.aula_vigente_estudiante(v_estudiante.id) x
              where x.id is not null),
    'anio', jsonb_build_object('anio', v_anio.anio, 'inicio', v_anio.inicio, 'fin', v_anio.fin),
    'mes', v_mes,
    'dias', (select jsonb_agg(app.dia_familia(v_estudiante.id, d::date) order by d)
               from generate_series(v_inicio, v_fin, interval '1 day') d),
    'resumen_mes', app.conteo_familia(v_estudiante.id, v_inicio, v_fin),
    'resumen_anio', app.conteo_familia(v_estudiante.id, v_anio.inicio, least(v_anio.fin, app.fecha_escolar())));
end;
$$;

create function api.familia_dia(p_estudiante_id uuid, p_fecha date)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor app.cuenta;
  v_anio app.anio_escolar;
begin
  v_actor := app.exigir_cuenta(false);
  perform app.estudiante_de_familia_o_error(v_actor.id, p_estudiante_id);
  v_anio := app.anio_consulta_familia();
  if p_fecha is null or v_anio.id is null or p_fecha not between v_anio.inicio and v_anio.fin then
    perform app.lanzar('fuera_del_anio', 'Solo se consulta el año escolar actual.', 422);
  end if;
  return app.dia_familia(p_estudiante_id, p_fecha);
end;
$$;

-- -----------------------------------------------------------------------------
-- Privilegios
-- -----------------------------------------------------------------------------
revoke all on function app.inactividad_maxima(uuid) from public, anon, authenticated, service_role;
revoke all on function app.anio_consulta_familia() from public, anon, authenticated, service_role;
revoke all on function app.estudiante_de_familia_o_error(uuid, uuid) from public, anon, authenticated, service_role;
revoke all on function app.dia_familia(uuid, date) from public, anon, authenticated, service_role;
revoke all on function app.conteo_familia(uuid, date, date) from public, anon, authenticated, service_role;
revoke all on function api.familia_estudiantes() from public, anon, authenticated, service_role;
revoke all on function api.familia_mes(uuid, date) from public, anon, authenticated, service_role;
revoke all on function api.familia_dia(uuid, date) from public, anon, authenticated, service_role;

grant execute on function api.familia_estudiantes() to authenticated;
grant execute on function api.familia_mes(uuid, date) to authenticated;
grant execute on function api.familia_dia(uuid, date) to authenticated;
