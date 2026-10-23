-- =============================================================================
-- Incidencias docentes (E2, F10e): comandos
-- Requisitos: RF-INC-01 a RF-INC-05 · Base Maestra §5, §6.12, N-84 a N-96
--             · ADR-03, ADR-04
-- Qué hace:
--   - api.incidencia_crear (docente con asignación): una sola aula (N-84), de hoy
--     a 7 días atrás y nunca en el futuro (N-85), curso y observación (N-86),
--     destinatarios elegidos o «todos los auxiliares» fijados al crear (N-87).
--     Avisa de un posible duplicado sin impedirlo (RF-INC-04, N-92).
--   - api.incidencia_editar y api.incidencia_cancelar (el autor, en pendiente) y
--     api.incidencia_anadir_nota (el autor, en atención) (RF-INC-03, N-90, N-91).
--   - api.incidencia_asumir (auxiliar destinatario, en pendiente; gana el
--     primero, N-88), api.incidencia_reasignar (administrador o responsable,
--     con motivo, N-89) y api.incidencia_resolver (solo el responsable actual,
--     con resultado; Q50, N-90).
--   Cada comando deja su evento en el historial y su auditoría. En un año
--   cerrado no se admiten cambios (N-94); el mes cerrado no bloquea. Nada de
--   esto toca la asistencia (RF-INC-05).
-- Reversión:  funciones nuevas (borrarlas con otra migración).
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Textos del caso (N-86): sin espacios sobrantes, sin caracteres de control
-- salvo el salto de línea en los textos largos.
-- -----------------------------------------------------------------------------
create function app.texto_incidencia(p_texto text, p_maximo integer, p_codigo text, p_mensaje text)
returns text
language plpgsql
set search_path = ''
as $$
declare
  v text := pg_catalog.btrim(pg_catalog.replace(coalesce(p_texto, ''), E'\r\n', E'\n'), E' \t\n');
  v_minimo integer := case when p_maximo <= 80 then 2 else 3 end;
begin
  if pg_catalog.char_length(v) < v_minimo or pg_catalog.char_length(v) > p_maximo
     or (p_maximo <= 80 and v ~ '[[:cntrl:]]') or v ~ '[\x01-\x09\x0b-\x1f\x7f]' then
    perform app.lanzar(p_codigo, p_mensaje, 422);
  end if;
  return v;
end;
$$;

-- -----------------------------------------------------------------------------
-- Representación de una incidencia (nunca el documento del estudiante, §5)
-- -----------------------------------------------------------------------------
create function app.resumen_incidencia(p_id uuid)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object(
    'id', i.id,
    'aula', jsonb_build_object('id', x.id, 'nombre', app.nombre_aula(x.grado, x.seccion)),
    'autor', jsonb_build_object('id', i.autor_id, 'nombre', app.nombre_cuenta(i.autor_id)),
    'curso', i.curso, 'fecha', i.fecha, 'hora', to_char(i.hora, 'HH24:MI'), 'observacion', i.observacion,
    'para_todos', i.para_todos, 'estado', i.estado,
    'responsable', case when i.responsable_id is not null then
      jsonb_build_object('id', i.responsable_id, 'nombre', app.nombre_cuenta(i.responsable_id)) end,
    'resultado', i.resultado, 'resuelta_en', i.resuelta_en,
    'motivo_cancelacion', i.motivo_cancelacion, 'cancelada_en', i.cancelada_en,
    'creada_en', i.creada_en, 'actualizada_en', i.actualizada_en,
    'estudiantes', coalesce((
      select jsonb_agg(jsonb_build_object('estudiante_id', e.id, 'codigo', e.codigo,
                                          'apellidos', e.apellidos, 'nombres', e.nombres)
             order by e.apellidos, e.nombres, e.id)
        from app.incidencia_estudiante s join app.estudiante e on e.id = s.estudiante_id
       where s.incidencia_id = i.id), '[]'::jsonb),
    'destinatarios', coalesce((
      select jsonb_agg(jsonb_build_object('id', d.cuenta_id, 'nombre', app.nombre_cuenta(d.cuenta_id),
                                          'por_reasignacion', d.por_reasignacion)
             order by app.nombre_cuenta(d.cuenta_id), d.cuenta_id)
        from app.incidencia_destinatario d where d.incidencia_id = i.id), '[]'::jsonb))
  from app.incidencia i join app.aula x on x.id = i.aula_id
 where i.id = p_id;
$$;

-- -----------------------------------------------------------------------------
-- Auxiliares activos (N-87, N-89)
-- -----------------------------------------------------------------------------
create function app.auxiliares_activos()
returns setof uuid
language sql
stable
set search_path = ''
as $$
  select c.id from app.cuenta c
   where c.tipo = 'PERSONAL' and c.estado = 'ACTIVA' and 'AUXILIAR' = any (app.roles_vigentes(c.id));
$$;

-- Destinatarios finales: todos los auxiliares activos o los elegidos (cada uno
-- debe serlo). El autor nunca se recibe a sí mismo.
create function app.destinatarios_incidencia(p_actor_id uuid, p_para_todos boolean, p_destinatarios uuid[])
returns uuid[]
language plpgsql
set search_path = ''
as $$
declare
  v uuid[];
begin
  if coalesce(p_para_todos, false) then
    select array_agg(a order by a) into v from app.auxiliares_activos() a where a <> p_actor_id;
    if v is null then
      perform app.lanzar('sin_auxiliares', 'No hay auxiliares activos que puedan recibir la incidencia.', 409);
    end if;
    return v;
  end if;
  select array_agg(distinct d order by d) into v from unnest(p_destinatarios) d where d is not null;
  if v is null then
    perform app.lanzar('destinatarios_requeridos', 'Elige al menos un auxiliar o «todos los auxiliares».', 422);
  end if;
  if p_actor_id = any (v) or exists (select 1 from unnest(v) d where d not in (select app.auxiliares_activos())) then
    perform app.lanzar('destinatario_invalido', 'Los destinatarios deben ser auxiliares activos.', 422);
  end if;
  return v;
end;
$$;

-- -----------------------------------------------------------------------------
-- Validación del caso (N-84, N-85): aula del docente en esa fecha, fecha de hoy
-- a 7 días atrás y no futura, año no cerrado, estudiantes de esa aula.
-- -----------------------------------------------------------------------------
create function app.validar_caso_incidencia(
  p_actor_id uuid, p_aula_id uuid, p_fecha date, p_hora time, p_estudiantes uuid[]
)
returns uuid[]
language plpgsql
set search_path = ''
as $$
declare
  v_ahora timestamptz := clock_timestamp();
  v_hoy date := app.fecha_escolar(v_ahora);
  v_estudiantes uuid[];
begin
  if p_aula_id is null then
    perform app.lanzar('aula_requerida', 'Elige el aula.', 422);
  end if;
  if p_fecha is null or p_hora is null then
    perform app.lanzar('momento_requerido', 'Indica la fecha y la hora de la situación.', 422);
  end if;
  if p_fecha > v_hoy or (p_fecha = v_hoy and p_hora > app.hora_escolar(v_ahora)) then
    perform app.lanzar('situacion_futura', 'La fecha y la hora de la situación no pueden ser futuras.', 422);
  end if;
  if p_fecha < v_hoy - 7 then
    perform app.lanzar('situacion_antigua', 'Solo se reportan situaciones de los últimos 7 días.', 422);
  end if;
  if not exists (select 1 from app.aulas_asignadas(p_actor_id, p_fecha) a where a = p_aula_id) then
    perform app.lanzar('aula_no_asignada', 'No tenías asignada esa aula en la fecha de la situación.', 403);
  end if;
  perform app.anio_abierto_o_error(p_aula_id, p_fecha);

  select array_agg(distinct e order by e) into v_estudiantes from unnest(p_estudiantes) e where e is not null;
  if v_estudiantes is null then
    perform app.lanzar('estudiantes_requeridos', 'Elige al menos un estudiante.', 422);
  end if;
  if cardinality(v_estudiantes) > 60 then
    perform app.lanzar('demasiados_estudiantes', 'Una incidencia admite hasta 60 estudiantes.', 422);
  end if;
  if exists (select 1 from unnest(v_estudiantes) e
              where (app.asignacion_en_fecha(e, p_fecha)).aula_id is distinct from p_aula_id) then
    perform app.lanzar('estudiante_fuera_del_aula', 'Algún estudiante no pertenecía a esa aula en esa fecha.', 422);
  end if;
  return v_estudiantes;
end;
$$;

-- Posible duplicado (RF-INC-04, N-92): estudiantes con otro caso abierto de
-- cualquier docente en la misma aula y fecha. No revela el caso ajeno.
create function app.advertencias_incidencia(p_aula_id uuid, p_fecha date, p_estudiantes uuid[], p_excluir uuid)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
           'codigo', 'posible_duplicado', 'estudiante_id', e.id, 'estudiante_codigo', e.codigo,
           'mensaje', 'Ya hay un caso abierto de ' || e.apellidos || ', ' || e.nombres || ' en esta fecha.')
           order by e.apellidos, e.nombres, e.id), '[]'::jsonb)
    from app.estudiante e
   where e.id = any (p_estudiantes)
     and exists (select 1 from app.incidencia i join app.incidencia_estudiante s on s.incidencia_id = i.id
                  where s.estudiante_id = e.id and i.aula_id = p_aula_id and i.fecha = p_fecha
                    and i.estado in ('PENDIENTE', 'EN_ATENCION')
                    and i.id is distinct from p_excluir);
$$;

-- Bloquea la incidencia y comprueba que la cuenta la ve (si no, no existe para ella).
create function app.incidencia_o_error(p_id uuid, p_actor_id uuid)
returns app.incidencia
language plpgsql
set search_path = ''
as $$
declare
  v app.incidencia;
begin
  select * into v from app.incidencia where id = p_id for update;
  if not found or not app.incidencia_visible(p_actor_id, p_id) then
    perform app.lanzar('incidencia_no_encontrada', 'La incidencia no existe.', 404);
  end if;
  perform app.anio_abierto_o_error(v.aula_id, v.fecha);
  return v;
end;
$$;

create function app.exigir_estado_incidencia(p_incidencia app.incidencia, p_estados text[])
returns void
language plpgsql
set search_path = ''
as $$
begin
  if p_incidencia.estado = any (p_estados) then
    return;
  end if;
  case p_incidencia.estado
    when 'RESUELTA' then perform app.lanzar('incidencia_cerrada', 'La incidencia ya está resuelta: no admite cambios.', 409);
    when 'CANCELADA' then perform app.lanzar('incidencia_cerrada', 'La incidencia está cancelada: no admite cambios.', 409);
    when 'EN_ATENCION' then perform app.lanzar('incidencia_en_atencion', 'La incidencia ya está en atención.', 409);
    else perform app.lanzar('incidencia_pendiente', 'La incidencia todavía no fue asumida.', 409);
  end case;
end;
$$;

create function app.registrar_destinatarios(p_incidencia_id uuid, p_destinatarios uuid[])
returns void
language sql
set search_path = ''
as $$
  insert into app.incidencia_destinatario (incidencia_id, cuenta_id)
  select p_incidencia_id, unnest(p_destinatarios);
$$;

-- -----------------------------------------------------------------------------
-- Crear (RF-INC-01)
-- -----------------------------------------------------------------------------
create function api.incidencia_crear(
  p_operation_id uuid, p_aula_id uuid, p_estudiantes uuid[], p_curso text, p_fecha date, p_hora time,
  p_observacion text, p_para_todos boolean, p_destinatarios uuid[] default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor app.cuenta;
  v_curso text;
  v_observacion text;
  v_estudiantes uuid[];
  v_destinatarios uuid[];
  v_contenido jsonb;
  v_previo jsonb;
  v_id uuid;
  v_incidencia jsonb;
  v_resultado jsonb;
begin
  v_actor := app.exigir_personal(array['DOCENTE'], true);
  v_curso := app.texto_incidencia(p_curso, 80, 'curso_requerido', 'Indica el curso (entre 2 y 80 caracteres).');
  v_observacion := app.texto_incidencia(p_observacion, 1000, 'observacion_requerida',
    'Describe la situación (entre 3 y 1000 caracteres).');
  v_contenido := jsonb_build_object('aula_id', p_aula_id, 'estudiantes', to_jsonb(p_estudiantes), 'curso', v_curso,
    'fecha', p_fecha, 'hora', p_hora, 'observacion', v_observacion, 'para_todos', coalesce(p_para_todos, false),
    'destinatarios', to_jsonb(p_destinatarios));
  v_previo := app.idempotencia_iniciar(p_operation_id, 'incidencia.crear', v_contenido);
  if v_previo is not null then
    return v_previo;
  end if;

  v_estudiantes := app.validar_caso_incidencia(v_actor.id, p_aula_id, p_fecha, p_hora, p_estudiantes);
  v_destinatarios := app.destinatarios_incidencia(v_actor.id, p_para_todos, p_destinatarios);

  insert into app.incidencia (aula_id, autor_id, curso, fecha, hora, observacion, para_todos)
  values (p_aula_id, v_actor.id, v_curso, p_fecha, p_hora, v_observacion, coalesce(p_para_todos, false))
  returning id into v_id;
  insert into app.incidencia_estudiante (incidencia_id, estudiante_id) select v_id, unnest(v_estudiantes);
  perform app.registrar_destinatarios(v_id, v_destinatarios);

  v_incidencia := app.resumen_incidencia(v_id);
  insert into app.incidencia_evento (incidencia_id, tipo, actor_id) values (v_id, 'CREADA', v_actor.id);
  perform app.auditar('incidencia.crear', 'incidencia', v_id::text, null, v_incidencia);
  v_resultado := jsonb_build_object('incidencia', v_incidencia,
    'advertencias', app.advertencias_incidencia(p_aula_id, p_fecha, v_estudiantes, v_id));
  perform app.idempotencia_registrar(p_operation_id, 'incidencia.crear', v_contenido, v_resultado);
  return v_resultado;
end;
$$;

-- -----------------------------------------------------------------------------
-- Editar (el autor, en pendiente; nunca el aula) (RF-INC-03, N-91)
-- -----------------------------------------------------------------------------
create function api.incidencia_editar(
  p_operation_id uuid, p_incidencia_id uuid, p_estudiantes uuid[], p_curso text, p_fecha date, p_hora time,
  p_observacion text, p_para_todos boolean, p_destinatarios uuid[] default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor app.cuenta;
  v_inc app.incidencia;
  v_curso text;
  v_observacion text;
  v_estudiantes uuid[];
  v_destinatarios uuid[];
  v_contenido jsonb;
  v_previo jsonb;
  v_antes jsonb;
  v_incidencia jsonb;
  v_resultado jsonb;
begin
  v_actor := app.exigir_personal(array['DOCENTE'], true);
  v_curso := app.texto_incidencia(p_curso, 80, 'curso_requerido', 'Indica el curso (entre 2 y 80 caracteres).');
  v_observacion := app.texto_incidencia(p_observacion, 1000, 'observacion_requerida',
    'Describe la situación (entre 3 y 1000 caracteres).');
  v_contenido := jsonb_build_object('incidencia_id', p_incidencia_id, 'estudiantes', to_jsonb(p_estudiantes),
    'curso', v_curso, 'fecha', p_fecha, 'hora', p_hora, 'observacion', v_observacion,
    'para_todos', coalesce(p_para_todos, false), 'destinatarios', to_jsonb(p_destinatarios));
  v_previo := app.idempotencia_iniciar(p_operation_id, 'incidencia.editar', v_contenido);
  if v_previo is not null then
    return v_previo;
  end if;

  v_inc := app.incidencia_o_error(p_incidencia_id, v_actor.id);
  if v_inc.autor_id <> v_actor.id then
    perform app.lanzar('permiso_denegado', 'Solo quien reportó la incidencia puede editarla.', 403);
  end if;
  perform app.exigir_estado_incidencia(v_inc, array['PENDIENTE']);
  v_estudiantes := app.validar_caso_incidencia(v_actor.id, v_inc.aula_id, p_fecha, p_hora, p_estudiantes);
  v_destinatarios := app.destinatarios_incidencia(v_actor.id, p_para_todos, p_destinatarios);

  v_antes := app.resumen_incidencia(p_incidencia_id);
  update app.incidencia
     set curso = v_curso, fecha = p_fecha, hora = p_hora, observacion = v_observacion,
         para_todos = coalesce(p_para_todos, false), actualizada_en = clock_timestamp()
   where id = p_incidencia_id;
  delete from app.incidencia_estudiante where incidencia_id = p_incidencia_id;
  insert into app.incidencia_estudiante (incidencia_id, estudiante_id) select p_incidencia_id, unnest(v_estudiantes);
  delete from app.incidencia_destinatario where incidencia_id = p_incidencia_id;
  perform app.registrar_destinatarios(p_incidencia_id, v_destinatarios);

  v_incidencia := app.resumen_incidencia(p_incidencia_id);
  insert into app.incidencia_evento (incidencia_id, tipo, actor_id, datos)
  values (p_incidencia_id, 'EDITADA', v_actor.id, jsonb_build_object(
    'antes', v_antes - array['estado', 'responsable', 'actualizada_en', 'creada_en'],
    'despues', v_incidencia - array['estado', 'responsable', 'actualizada_en', 'creada_en']));
  perform app.auditar('incidencia.editar', 'incidencia', p_incidencia_id::text, v_antes, v_incidencia);
  v_resultado := jsonb_build_object('incidencia', v_incidencia,
    'advertencias', app.advertencias_incidencia(v_inc.aula_id, p_fecha, v_estudiantes, p_incidencia_id));
  perform app.idempotencia_registrar(p_operation_id, 'incidencia.editar', v_contenido, v_resultado);
  return v_resultado;
end;
$$;

-- -----------------------------------------------------------------------------
-- Añadir información (el autor, en atención) (RF-INC-03, N-91)
-- -----------------------------------------------------------------------------
create function api.incidencia_anadir_nota(p_operation_id uuid, p_incidencia_id uuid, p_texto text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor app.cuenta;
  v_inc app.incidencia;
  v_texto text;
  v_contenido jsonb;
  v_previo jsonb;
  v_resultado jsonb;
begin
  v_actor := app.exigir_personal(array['DOCENTE'], true);
  v_texto := app.texto_incidencia(p_texto, 1000, 'nota_requerida', 'Escribe la información (entre 3 y 1000 caracteres).');
  v_contenido := jsonb_build_object('incidencia_id', p_incidencia_id, 'texto', v_texto);
  v_previo := app.idempotencia_iniciar(p_operation_id, 'incidencia.anadir_nota', v_contenido);
  if v_previo is not null then
    return v_previo;
  end if;

  v_inc := app.incidencia_o_error(p_incidencia_id, v_actor.id);
  if v_inc.autor_id <> v_actor.id then
    perform app.lanzar('permiso_denegado', 'Solo quien reportó la incidencia puede añadir información.', 403);
  end if;
  perform app.exigir_estado_incidencia(v_inc, array['EN_ATENCION']);

  insert into app.incidencia_evento (incidencia_id, tipo, actor_id, texto) values (p_incidencia_id, 'NOTA', v_actor.id, v_texto);
  update app.incidencia set actualizada_en = clock_timestamp() where id = p_incidencia_id;
  v_resultado := app.resumen_incidencia(p_incidencia_id);
  perform app.auditar('incidencia.anadir_nota', 'incidencia', p_incidencia_id::text, null, jsonb_build_object('nota', v_texto));
  perform app.idempotencia_registrar(p_operation_id, 'incidencia.anadir_nota', v_contenido, v_resultado);
  return v_resultado;
end;
$$;

-- -----------------------------------------------------------------------------
-- Cancelar (el autor, en pendiente, con motivo) (RF-INC-03, N-90)
-- -----------------------------------------------------------------------------
create function api.incidencia_cancelar(p_operation_id uuid, p_incidencia_id uuid, p_motivo text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor app.cuenta;
  v_inc app.incidencia;
  v_motivo text;
  v_contenido jsonb;
  v_previo jsonb;
  v_antes jsonb;
  v_resultado jsonb;
begin
  v_actor := app.exigir_personal(array['DOCENTE'], true);
  v_motivo := app.exigir_motivo(p_motivo);
  v_contenido := jsonb_build_object('incidencia_id', p_incidencia_id, 'motivo', v_motivo);
  v_previo := app.idempotencia_iniciar(p_operation_id, 'incidencia.cancelar', v_contenido);
  if v_previo is not null then
    return v_previo;
  end if;

  v_inc := app.incidencia_o_error(p_incidencia_id, v_actor.id);
  if v_inc.autor_id <> v_actor.id then
    perform app.lanzar('permiso_denegado', 'Solo quien reportó la incidencia puede cancelarla.', 403);
  end if;
  perform app.exigir_estado_incidencia(v_inc, array['PENDIENTE']);

  v_antes := app.resumen_incidencia(p_incidencia_id);
  update app.incidencia
     set estado = 'CANCELADA', motivo_cancelacion = v_motivo, cancelada_en = clock_timestamp(),
         actualizada_en = clock_timestamp()
   where id = p_incidencia_id;
  insert into app.incidencia_evento (incidencia_id, tipo, actor_id, texto) values (p_incidencia_id, 'CANCELADA', v_actor.id, v_motivo);
  v_resultado := app.resumen_incidencia(p_incidencia_id);
  perform app.auditar('incidencia.cancelar', 'incidencia', p_incidencia_id::text, v_antes, v_resultado, v_motivo);
  perform app.idempotencia_registrar(p_operation_id, 'incidencia.cancelar', v_contenido, v_resultado);
  return v_resultado;
end;
$$;

-- -----------------------------------------------------------------------------
-- Asumir (auxiliar destinatario, en pendiente; gana el primero) (RF-INC-02, N-88)
-- -----------------------------------------------------------------------------
create function api.incidencia_asumir(p_operation_id uuid, p_incidencia_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor app.cuenta;
  v_inc app.incidencia;
  v_contenido jsonb;
  v_previo jsonb;
  v_antes jsonb;
  v_resultado jsonb;
begin
  v_actor := app.exigir_personal(array['AUXILIAR'], true);
  v_contenido := jsonb_build_object('incidencia_id', p_incidencia_id);
  v_previo := app.idempotencia_iniciar(p_operation_id, 'incidencia.asumir', v_contenido);
  if v_previo is not null then
    return v_previo;
  end if;

  v_inc := app.incidencia_o_error(p_incidencia_id, v_actor.id);
  if not exists (select 1 from app.incidencia_destinatario d
                  where d.incidencia_id = p_incidencia_id and d.cuenta_id = v_actor.id) then
    perform app.lanzar('permiso_denegado', 'Solo un destinatario puede asumir la incidencia.', 403);
  end if;
  if v_inc.estado = 'EN_ATENCION' then
    perform app.lanzar('incidencia_ya_asumida',
      'La incidencia ya fue asumida por ' || app.nombre_cuenta(v_inc.responsable_id) || '.', 409);
  end if;
  perform app.exigir_estado_incidencia(v_inc, array['PENDIENTE']);

  v_antes := app.resumen_incidencia(p_incidencia_id);
  update app.incidencia
     set estado = 'EN_ATENCION', responsable_id = v_actor.id, actualizada_en = clock_timestamp()
   where id = p_incidencia_id;
  insert into app.incidencia_evento (incidencia_id, tipo, actor_id) values (p_incidencia_id, 'ASUMIDA', v_actor.id);
  v_resultado := app.resumen_incidencia(p_incidencia_id);
  perform app.auditar('incidencia.asumir', 'incidencia', p_incidencia_id::text, v_antes, v_resultado);
  perform app.idempotencia_registrar(p_operation_id, 'incidencia.asumir', v_contenido, v_resultado);
  return v_resultado;
end;
$$;

-- -----------------------------------------------------------------------------
-- Reasignar (administrador, o el responsable en atención; con motivo) (N-89)
-- -----------------------------------------------------------------------------
create function api.incidencia_reasignar(p_operation_id uuid, p_incidencia_id uuid, p_cuenta_id uuid, p_motivo text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor app.cuenta;
  v_inc app.incidencia;
  v_es_admin boolean;
  v_motivo text;
  v_contenido jsonb;
  v_previo jsonb;
  v_antes jsonb;
  v_resultado jsonb;
begin
  v_actor := app.exigir_personal(array['ADMIN', 'AUXILIAR'], true);
  v_motivo := app.exigir_motivo(p_motivo);
  v_contenido := jsonb_build_object('incidencia_id', p_incidencia_id, 'cuenta_id', p_cuenta_id, 'motivo', v_motivo);
  v_previo := app.idempotencia_iniciar(p_operation_id, 'incidencia.reasignar', v_contenido);
  if v_previo is not null then
    return v_previo;
  end if;

  v_inc := app.incidencia_o_error(p_incidencia_id, v_actor.id);
  v_es_admin := 'ADMIN' = any (app.roles_vigentes(v_actor.id));
  if v_es_admin then
    perform app.exigir_estado_incidencia(v_inc, array['PENDIENTE', 'EN_ATENCION']);
  else
    perform app.exigir_estado_incidencia(v_inc, array['EN_ATENCION']);
    if v_inc.responsable_id <> v_actor.id then
      perform app.lanzar('permiso_denegado', 'Solo el responsable actual o un administrador pueden reasignarla.', 403);
    end if;
  end if;
  if p_cuenta_id is null or p_cuenta_id not in (select app.auxiliares_activos()) or p_cuenta_id = v_inc.autor_id then
    perform app.lanzar('destinatario_invalido', 'Elige un auxiliar activo.', 422);
  end if;
  if p_cuenta_id is not distinct from v_inc.responsable_id then
    perform app.lanzar('mismo_responsable', 'Ese auxiliar ya es el responsable.', 422);
  end if;

  v_antes := app.resumen_incidencia(p_incidencia_id);
  insert into app.incidencia_destinatario (incidencia_id, cuenta_id, por_reasignacion)
  values (p_incidencia_id, p_cuenta_id, true)
  on conflict (incidencia_id, cuenta_id) do nothing;
  update app.incidencia
     set estado = 'EN_ATENCION', responsable_id = p_cuenta_id, actualizada_en = clock_timestamp()
   where id = p_incidencia_id;
  insert into app.incidencia_evento (incidencia_id, tipo, actor_id, texto, datos)
  values (p_incidencia_id, 'REASIGNADA', v_actor.id, v_motivo, jsonb_build_object(
    'de', case when v_inc.responsable_id is not null then
            jsonb_build_object('id', v_inc.responsable_id, 'nombre', app.nombre_cuenta(v_inc.responsable_id)) end,
    'a', jsonb_build_object('id', p_cuenta_id, 'nombre', app.nombre_cuenta(p_cuenta_id))));
  v_resultado := app.resumen_incidencia(p_incidencia_id);
  perform app.auditar('incidencia.reasignar', 'incidencia', p_incidencia_id::text, v_antes, v_resultado, v_motivo);
  perform app.idempotencia_registrar(p_operation_id, 'incidencia.reasignar', v_contenido, v_resultado);
  return v_resultado;
end;
$$;

-- -----------------------------------------------------------------------------
-- Resolver (solo el responsable actual, con resultado) (RF-INC-02, Q50, N-90)
-- -----------------------------------------------------------------------------
create function api.incidencia_resolver(p_operation_id uuid, p_incidencia_id uuid, p_resultado text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor app.cuenta;
  v_inc app.incidencia;
  v_texto text;
  v_contenido jsonb;
  v_previo jsonb;
  v_antes jsonb;
  v_resultado jsonb;
begin
  v_actor := app.exigir_personal(array['AUXILIAR'], true);
  v_texto := app.texto_incidencia(p_resultado, 1000, 'resultado_requerido',
    'Indica el resultado de la atención (entre 3 y 1000 caracteres).');
  v_contenido := jsonb_build_object('incidencia_id', p_incidencia_id, 'resultado', v_texto);
  v_previo := app.idempotencia_iniciar(p_operation_id, 'incidencia.resolver', v_contenido);
  if v_previo is not null then
    return v_previo;
  end if;

  v_inc := app.incidencia_o_error(p_incidencia_id, v_actor.id);
  perform app.exigir_estado_incidencia(v_inc, array['EN_ATENCION']);
  if v_inc.responsable_id <> v_actor.id then
    perform app.lanzar('permiso_denegado', 'Solo el responsable actual puede resolver la incidencia.', 403);
  end if;

  v_antes := app.resumen_incidencia(p_incidencia_id);
  update app.incidencia
     set estado = 'RESUELTA', resultado = v_texto, resuelta_en = clock_timestamp(), actualizada_en = clock_timestamp()
   where id = p_incidencia_id;
  insert into app.incidencia_evento (incidencia_id, tipo, actor_id, texto) values (p_incidencia_id, 'RESUELTA', v_actor.id, v_texto);
  v_resultado := app.resumen_incidencia(p_incidencia_id);
  perform app.auditar('incidencia.resolver', 'incidencia', p_incidencia_id::text, v_antes, v_resultado);
  perform app.idempotencia_registrar(p_operation_id, 'incidencia.resolver', v_contenido, v_resultado);
  return v_resultado;
end;
$$;

-- -----------------------------------------------------------------------------
-- Privilegios
-- -----------------------------------------------------------------------------
revoke all on function app.texto_incidencia(text, integer, text, text) from public, anon, authenticated, service_role;
revoke all on function app.resumen_incidencia(uuid) from public, anon, authenticated, service_role;
revoke all on function app.auxiliares_activos() from public, anon, authenticated, service_role;
revoke all on function app.destinatarios_incidencia(uuid, boolean, uuid[]) from public, anon, authenticated, service_role;
revoke all on function app.validar_caso_incidencia(uuid, uuid, date, time, uuid[]) from public, anon, authenticated, service_role;
revoke all on function app.advertencias_incidencia(uuid, date, uuid[], uuid) from public, anon, authenticated, service_role;
revoke all on function app.incidencia_o_error(uuid, uuid) from public, anon, authenticated, service_role;
revoke all on function app.exigir_estado_incidencia(app.incidencia, text[]) from public, anon, authenticated, service_role;
revoke all on function app.registrar_destinatarios(uuid, uuid[]) from public, anon, authenticated, service_role;
revoke all on function api.incidencia_crear(uuid, uuid, uuid[], text, date, time, text, boolean, uuid[]) from public, anon, authenticated, service_role;
revoke all on function api.incidencia_editar(uuid, uuid, uuid[], text, date, time, text, boolean, uuid[]) from public, anon, authenticated, service_role;
revoke all on function api.incidencia_anadir_nota(uuid, uuid, text) from public, anon, authenticated, service_role;
revoke all on function api.incidencia_cancelar(uuid, uuid, text) from public, anon, authenticated, service_role;
revoke all on function api.incidencia_asumir(uuid, uuid) from public, anon, authenticated, service_role;
revoke all on function api.incidencia_reasignar(uuid, uuid, uuid, text) from public, anon, authenticated, service_role;
revoke all on function api.incidencia_resolver(uuid, uuid, text) from public, anon, authenticated, service_role;

grant execute on function api.incidencia_crear(uuid, uuid, uuid[], text, date, time, text, boolean, uuid[]) to authenticated;
grant execute on function api.incidencia_editar(uuid, uuid, uuid[], text, date, time, text, boolean, uuid[]) to authenticated;
grant execute on function api.incidencia_anadir_nota(uuid, uuid, text) to authenticated;
grant execute on function api.incidencia_cancelar(uuid, uuid, text) to authenticated;
grant execute on function api.incidencia_asumir(uuid, uuid) to authenticated;
grant execute on function api.incidencia_reasignar(uuid, uuid, uuid, text) to authenticated;
grant execute on function api.incidencia_resolver(uuid, uuid, text) to authenticated;
