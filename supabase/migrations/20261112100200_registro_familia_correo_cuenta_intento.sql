-- =============================================================================
-- Registro público de familias: los correos existentes cuentan como intento
-- Requisitos: RF-APO-01 · Base Maestra §11.5, N-101, N-108, N-112, N-169 ·
--             hallazgo R3 de la revisión integral
-- Qué hace:   en api.familia_registro_reservar (misma firma), las respuestas
--             «correo del personal» y «correo en uso» (N-108) quedan como intento
--             FALLIDO de la conexión. Así cuentan para el límite de 5 en 24 horas
--             (N-112) y, superado el tope, la respuesta es «límite alcanzado» antes
--             de revelar si el correo existe. Los textos de N-108 no cambian.
-- Reversión:  volver a crear la función desde 20261107100100.
-- =============================================================================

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

  -- Límite por conexión (N-112): 5 fallidos en 24 horas.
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
