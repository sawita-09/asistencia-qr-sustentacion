-- =============================================================================
-- Límite de intentos fallidos de las familias con peticiones simultáneas
-- Requisitos: RF-APO-01, RF-APO-02 · Base Maestra N-112 · revisión del 12-12-2026 (hallazgo 10)
-- Qué hace:   api.familia_registro_reservar (límite de 5 fallidos en 24 horas por huella de
--             conexión) y api.familia_solicitar_vinculo (el mismo límite por cuenta) contaban
--             los fallidos sin bloquear nada: varias peticiones simultáneas leían el mismo
--             conteo (p. ej. 4) y todas seguían, así que el tope se superaba. Ahora cada una
--             toma un candado de transacción (pg_advisory_xact_lock) por la huella o por la
--             cuenta ANTES de contar: se atienden de una en una y la sexta recibe LIMITADO.
--             Misma firma, mismo resultado; solo cambia el orden en que se atienden.
--             Orden de candados del registro: operación → conexión → correo (ninguna otra
--             función toma el de la conexión, así que no hay riesgo de bloqueo cruzado).
-- Reversión:  recrear las funciones desde 20261112100200 (registro) y 20261107100100 (vínculo).
-- =============================================================================

-- 1. Registro público (versión vigente: 20261112100200).
create or replace function api.familia_registro_reservar(
  p_operation_id uuid, p_huella_conexion text,
  p_correo text, p_nombres text, p_apellidos text,
  p_tipo_documento text, p_numero_documento text, p_telefono text, p_privacidad_version text,
  p_estudiante text, p_fecha_nacimiento date, p_grado smallint, p_seccion text,
  p_parentesco text, p_parentesco_otro text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_huella_conexion text;
  v_huella_correo text;
  v_correo text;
  v_datos jsonb;
  v_huella text;
  v_reserva app.registro_familia;
  v_usuario_existente uuid;
  v_reemplazar uuid;
  v_id record;
  v_usuario uuid;
begin
  perform app.iniciar_proceso_sistema('api:registro_familia');
  if p_operation_id is null then
    perform app.lanzar('operacion_sin_identificador', 'La operación no tiene identificador.', 422);
  end if;
  v_huella_conexion := app.exigir_huella(p_huella_conexion);
  v_correo := app.normalizar_correo(p_correo);
  v_huella_correo := app.huella_contenido(to_jsonb(v_correo));
  v_datos := jsonb_build_object('correo', v_correo, 'nombres', app.normalizar_nombre(p_nombres),
               'apellidos', app.normalizar_nombre(p_apellidos))
          || app.datos_apoderado(p_tipo_documento, p_numero_documento, p_telefono, p_privacidad_version)
          || app.datos_parentesco(p_parentesco, p_parentesco_otro)
          || jsonb_build_object('estudiante', pg_catalog.btrim(coalesce(p_estudiante, '')),
               'fecha_nacimiento', p_fecha_nacimiento, 'grado', p_grado, 'seccion', p_seccion);
  v_huella := app.huella_contenido(v_datos);

  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('registro_familia:' || p_operation_id::text, 0));
  select * into v_reserva from app.registro_familia where operation_id = p_operation_id for update;
  if found then
    if v_reserva.huella <> v_huella then
      perform app.lanzar('operacion_en_conflicto', 'El identificador de la operación ya se usó con otros datos.', 409);
    end if;
    if v_reserva.estado = 'CONFIRMADA' then
      return jsonb_build_object('estado', 'CONFIRMADA');
    end if;
    v_usuario := coalesce(v_reserva.usuario_id, app.conciliar_usuario_familia(v_correo, v_reserva.creada_en));
    if v_usuario is not null and v_reserva.usuario_id is null then
      update app.registro_familia set usuario_id = v_usuario, actualizada_en = clock_timestamp()
       where operation_id = p_operation_id;
    end if;
    return jsonb_build_object('estado', 'RESERVADA', 'correo', v_correo, 'usuario_id', v_usuario,
      'reemplazar_usuario_id', null);
  end if;

  -- Límite por conexión (N-112): 5 fallidos en 24 horas. El candado por la huella serializa
  -- las peticiones simultáneas de la misma conexión: sin él, varias leían el mismo conteo
  -- antes de que las demás guardaran su intento y superaban el tope (hallazgo 10).
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('registro_familia_conexion:' || v_huella_conexion, 0));
  if app.fallidos_recientes(v_huella_conexion) >= 5 then
    insert into app.registro_intento (huella_conexion, huella_correo, resultado) values (v_huella_conexion, v_huella_correo, 'LIMITADO');
    return jsonb_build_object('estado', 'LIMITADO');
  end if;

  -- Correo existente (N-107, N-108). Serializa los registros del mismo correo.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('registro_familia_correo:' || v_correo, 0));
  select u.id into v_usuario_existente from auth.users u where pg_catalog.lower(u.email) = v_correo;
  if v_usuario_existente is not null then
    if exists (select 1 from app.cuenta c where c.id = v_usuario_existente and c.tipo = 'PERSONAL') then
      -- N-169: cuenta como intento fallido, para que no se pueda consultar sin tope.
      insert into app.registro_intento (huella_conexion, huella_correo, resultado) values (v_huella_conexion, v_huella_correo, 'FALLIDO');
      return jsonb_build_object('estado', 'CORREO_PERSONAL');
    elsif app.familia_sin_confirmar(v_usuario_existente) then
      v_reemplazar := v_usuario_existente;
    else
      insert into app.registro_intento (huella_conexion, huella_correo, resultado) values (v_huella_conexion, v_huella_correo, 'FALLIDO');
      return jsonb_build_object('estado', 'CORREO_EN_USO');
    end if;
  end if;

  -- Límite por correo (N-112): 3 registros en 24 horas.
  if app.registros_recientes(v_huella_correo) >= 3 then
    insert into app.registro_intento (huella_conexion, huella_correo, resultado) values (v_huella_conexion, v_huella_correo, 'LIMITADO');
    return jsonb_build_object('estado', 'LIMITADO');
  end if;

  -- Primer hijo (N-99, N-100): sin coincidencia no se crea nada.
  select * into v_id from app.identificar_estudiante(p_estudiante, p_fecha_nacimiento, p_grado, p_seccion, app.fecha_escolar());
  if v_id.estudiante_id is null then
    insert into app.registro_intento (huella_conexion, huella_correo, resultado) values (v_huella_conexion, v_huella_correo, 'FALLIDO');
    return jsonb_build_object('estado', 'NO_VERIFICADO');
  end if;

  if v_reemplazar is not null then
    perform app.borrar_familia_sin_confirmar(v_reemplazar);
  end if;
  insert into app.registro_familia (operation_id, correo, huella, datos)
  values (p_operation_id, v_correo, v_huella, v_datos || jsonb_build_object(
    'estudiante_id', v_id.estudiante_id, 'aula_id', v_id.aula_id, 'identificado_con', v_id.identificado_con));
  insert into app.registro_intento (huella_conexion, huella_correo, resultado) values (v_huella_conexion, v_huella_correo, 'RESERVADO');
  return jsonb_build_object('estado', 'RESERVADA', 'correo', v_correo, 'usuario_id', null,
    'reemplazar_usuario_id', v_reemplazar);
end;
$$;


-- 2. Agregar un estudiante desde la sesión (versión vigente: 20261107100100).
create or replace function api.familia_solicitar_vinculo(
  p_operation_id uuid,
  p_estudiante text, p_fecha_nacimiento date, p_grado smallint, p_seccion text,
  p_parentesco text, p_parentesco_otro text default null,
  p_tipo_documento text default null, p_numero_documento text default null,
  p_telefono text default null, p_privacidad_version text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor app.cuenta;
  v_perfil jsonb;
  v_parentesco jsonb;
  v_contenido jsonb;
  v_previo jsonb;
  v_huella text;
  v_id record;
  v_vinculo uuid;
  v_resultado jsonb;
begin
  v_actor := app.exigir_cuenta(true);
  if not app.es_apoderado(v_actor.id) then
    v_perfil := app.datos_apoderado(p_tipo_documento, p_numero_documento, p_telefono, p_privacidad_version);
  end if;
  v_parentesco := app.datos_parentesco(p_parentesco, p_parentesco_otro);
  v_contenido := jsonb_build_object('estudiante', pg_catalog.btrim(coalesce(p_estudiante, '')),
    'fecha_nacimiento', p_fecha_nacimiento, 'grado', p_grado, 'seccion', p_seccion, 'perfil', v_perfil) || v_parentesco;
  v_previo := app.idempotencia_iniciar(p_operation_id, 'familia.solicitar_vinculo', v_contenido);
  if v_previo is not null then
    return v_previo;
  end if;

  -- Los límites de la sesión se cuentan por cuenta (N-112).
  v_huella := app.huella_contenido(to_jsonb('cuenta:' || v_actor.id::text));
  -- Candado por la cuenta antes de contar: las solicitudes simultáneas de la misma cuenta se
  -- atienden de una en una y cada una ve los intentos fallidos de las anteriores (hallazgo 10).
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('familia_vinculo_cuenta:' || v_actor.id::text, 0));
  if app.fallidos_recientes(v_huella) >= 5 then
    insert into app.registro_intento (huella_conexion, resultado) values (v_huella, 'LIMITADO');
    v_resultado := jsonb_build_object('estado', 'LIMITADO');
  else
    select * into v_id from app.identificar_estudiante(p_estudiante, p_fecha_nacimiento, p_grado, p_seccion, app.fecha_escolar());
    if v_id.estudiante_id is null then
      insert into app.registro_intento (huella_conexion, resultado) values (v_huella, 'FALLIDO');
      v_resultado := jsonb_build_object('estado', 'NO_VERIFICADO');
    elsif exists (select 1 from app.vinculo_apoderado w
                   where w.apoderado_id = v_actor.id and w.estudiante_id = v_id.estudiante_id
                     and w.estado in ('PENDIENTE', 'APROBADO')) then
      v_resultado := jsonb_build_object('estado', 'YA_SOLICITADO');
    else
      if v_perfil is not null then
        insert into app.apoderado (cuenta_id, tipo_documento, numero_documento, telefono, privacidad_version, privacidad_aceptada_en)
        values (v_actor.id, v_perfil ->> 'tipo_documento', v_perfil ->> 'numero_documento', v_perfil ->> 'telefono',
                v_perfil ->> 'privacidad_version', clock_timestamp());
      end if;
      insert into app.vinculo_apoderado (apoderado_id, estudiante_id, parentesco, parentesco_otro, identificado_con, grado, seccion, aula_id)
      select v_actor.id, v_id.estudiante_id, v_parentesco ->> 'parentesco', v_parentesco ->> 'parentesco_otro',
             v_id.identificado_con, x.grado, x.seccion, x.id
        from app.aula x where x.id = v_id.aula_id
      returning id into v_vinculo;
      perform app.auditar('familia.solicitar_vinculo', 'vinculo_apoderado', v_vinculo::text, null,
        jsonb_build_object('perfil_creado', v_perfil is not null));
      v_resultado := jsonb_build_object('estado', 'SOLICITADA', 'solicitud_id', v_vinculo);
    end if;
  end if;
  perform app.idempotencia_registrar(p_operation_id, 'familia.solicitar_vinculo', v_contenido, v_resultado);
  return v_resultado;
end;
$$;


-- 3. Privilegios (los mismos que en 20261107100100).
revoke all on function api.familia_registro_reservar(uuid, text, text, text, text, text, text, text, text, text, date, smallint, text, text, text)
  from public, anon, authenticated, service_role;
revoke all on function api.familia_solicitar_vinculo(uuid, text, date, smallint, text, text, text, text, text, text, text)
  from public, anon, authenticated, service_role;
grant execute on function api.familia_registro_reservar(uuid, text, text, text, text, text, text, text, text, text, date, smallint, text, text, text)
  to service_role;
grant execute on function api.familia_solicitar_vinculo(uuid, text, date, smallint, text, text, text, text, text, text, text) to authenticated;
