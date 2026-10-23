-- =============================================================================
-- Familia (E3, F11a): registro del apoderado, solicitud de vínculo y sesión
-- Requisitos: RF-APO-01, RF-APO-02, RF-APO-04 · Base Maestra §6.13, §11.5,
--             N-98 a N-117 · ADR-04, ADR-07, ADR-14
-- Qué hace:
--   - app.identificar_estudiante: N-99. Un solo campo (documento vigente de
--     cualquier tipo o ID del carnet) más fecha de nacimiento, grado y sección,
--     contra una asignación vigente en un año no cerrado. Devuelve una fila o
--     ninguna; nunca dice qué dato falló.
--   - Registro público en dos pasos, como la invitación del personal, que la
--     API llama con su clave secreta (service_role) y nunca el navegador:
--       1. api.familia_registro_reservar: límites (N-112), correo existente
--          (N-107, N-108), identificación del primer hijo (N-100) y reserva
--          durable. Devuelve un ESTADO en vez de lanzar un error cuando los datos
--          no coinciden o se superó el límite, para que el intento quede
--          registrado (un error desharía la transacción).
--       2. (API) Auth crea el usuario y envía el enlace de activación (N-105).
--       3. api.familia_registro_confirmar: cuenta FAMILIA, perfil de apoderado
--          y la solicitud PENDIENTE del primer hijo, en una transacción.
--   - api.familia_solicitar_vinculo: desde la sesión, agregar un estudiante
--     (N-102) o, para el personal que es apoderado, crear su perfil la primera
--     vez (N-117). Mismos datos y límites.
--   - api.familia_resumen: datos del apoderado y sus solicitudes; el nombre del
--     estudiante solo aparece con el vínculo aprobado (N-114).
--   - api.familia_aviso_privacidad: texto vigente del aviso (N-115).
--   - Sesión: api.sesion_iniciar, api.sesion_registrar_actividad y api.mi_cuenta
--     aceptan cuentas de familia (misma regla de inactividad, N-116) e informan
--     si la cuenta es apoderado. Las RPC del personal siguen exigiendo
--     app.exigir_personal, que rechaza a las cuentas de familia.
-- Reversión:  funciones nuevas; las tres RPC de sesión conservan su firma
--             (volver a 20261019201901 con otra migración).
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Identificación del estudiante (N-99)
-- -----------------------------------------------------------------------------
create function app.identificar_estudiante(
  p_identificador text, p_fecha_nacimiento date, p_grado smallint, p_seccion text, p_fecha date
)
returns table (estudiante_id uuid, aula_id uuid, identificado_con text)
language plpgsql
stable
set search_path = ''
as $$
declare
  v text := pg_catalog.upper(pg_catalog.regexp_replace(coalesce(p_identificador, ''), '[[:space:].-]', '', 'g'));
  v_numero bigint;
begin
  if v = '' or p_fecha_nacimiento is null or p_grado is null or coalesce(p_seccion, '') = '' then
    return;
  end if;
  -- ID del carnet: «EST000123», «EST-000123» o hasta 7 dígitos («123», «000123»).
  if v ~ '^EST[0-9]{1,10}$' then
    v_numero := pg_catalog.substr(v, 4)::bigint;
  elsif v ~ '^[0-9]{1,7}$' then
    v_numero := v::bigint;
  end if;

  return query
    with candidatos as (
      select e.id, 'ID_ESTUDIANTE'::text as via from app.estudiante e where v_numero is not null and e.numero = v_numero
      union all
      select d.estudiante_id, d.tipo from app.documento_estudiante d where d.estado = 'VIGENTE' and d.numero = v
    )
    select distinct c.id, s.aula_id, c.via
      from candidatos c
      join app.estudiante e on e.id = c.id and e.fecha_nacimiento = p_fecha_nacimiento
      join app.asignacion_estudiante s on s.estudiante_id = e.id and s.vigencia @> p_fecha
      join app.aula x on x.id = s.aula_id and x.estado = 'ACTIVA'
                     and x.grado = p_grado and x.seccion = pg_catalog.upper(pg_catalog.btrim(p_seccion))
      join app.anio_escolar a on a.id = x.anio_id and a.estado <> 'CERRADO'
     limit 1;
end;
$$;
comment on function app.identificar_estudiante(text, date, smallint, text, date) is
  'N-99: estudiante que coincide en documento o ID, fecha de nacimiento, grado y sección, con '
  'asignación vigente en p_fecha. Ninguna fila si algo no coincide (sin decir qué).';

-- -----------------------------------------------------------------------------
-- Datos del apoderado y del vínculo (N-109 a N-111)
-- -----------------------------------------------------------------------------
create function app.aviso_privacidad_vigente()
returns app.aviso_privacidad
language sql
stable
set search_path = ''
as $$
  select * from app.aviso_privacidad order by publicado_en desc, version desc limit 1;
$$;

create function app.normalizar_telefono(p_telefono text)
returns text
language plpgsql
set search_path = ''
as $$
declare
  v text := pg_catalog.regexp_replace(coalesce(p_telefono, ''), '[^0-9]', '', 'g');
begin
  if pg_catalog.char_length(v) = 11 and pg_catalog.left(v, 2) = '51' then
    v := pg_catalog.substr(v, 3);
  end if;
  if v !~ '^9[0-9]{8}$' then
    perform app.lanzar('telefono_invalido', 'El celular debe tener 9 dígitos y empezar con 9.', 422);
  end if;
  return v;
end;
$$;

-- Perfil de apoderado normalizado: {tipo_documento, numero_documento, telefono, privacidad_version}.
create function app.datos_apoderado(p_tipo_documento text, p_numero_documento text, p_telefono text, p_privacidad_version text)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_numero text := pg_catalog.upper(pg_catalog.regexp_replace(coalesce(p_numero_documento, ''), '\s', '', 'g'));
begin
  if p_tipo_documento is null or p_tipo_documento not in ('DNI', 'CE') then
    perform app.lanzar('tipo_documento_invalido', 'Tu documento debe ser DNI o carné de extranjería.', 422);
  end if;
  if (p_tipo_documento = 'DNI' and v_numero !~ '^[0-9]{8}$')
     or (p_tipo_documento = 'CE' and v_numero !~ '^[0-9A-Z]{9,12}$') then
    perform app.lanzar('documento_invalido', case p_tipo_documento
      when 'DNI' then 'Tu DNI debe tener 8 dígitos.' else 'Tu carné de extranjería debe tener de 9 a 12 letras o dígitos.' end, 422);
  end if;
  if p_privacidad_version is distinct from (app.aviso_privacidad_vigente()).version then
    perform app.lanzar('privacidad_requerida', 'Debes aceptar el aviso de privacidad vigente.', 422);
  end if;
  return jsonb_build_object('tipo_documento', p_tipo_documento, 'numero_documento', v_numero,
    'telefono', app.normalizar_telefono(p_telefono), 'privacidad_version', p_privacidad_version);
end;
$$;

create function app.datos_parentesco(p_parentesco text, p_parentesco_otro text)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_otro text := nullif(pg_catalog.btrim(coalesce(p_parentesco_otro, '')), '');
begin
  if p_parentesco is null or p_parentesco not in ('MADRE', 'PADRE', 'TUTOR_LEGAL', 'ABUELO', 'TIO', 'HERMANO_MAYOR', 'OTRO') then
    perform app.lanzar('parentesco_invalido', 'Elige el parentesco con el estudiante.', 422);
  end if;
  if p_parentesco = 'OTRO' and (v_otro is null or pg_catalog.char_length(v_otro) not between 3 and 60 or v_otro ~ '[[:cntrl:]]') then
    perform app.lanzar('parentesco_invalido', 'Indica el parentesco (entre 3 y 60 caracteres).', 422);
  end if;
  return jsonb_build_object('parentesco', p_parentesco,
    'parentesco_otro', case when p_parentesco = 'OTRO' then v_otro end);
end;
$$;

-- -----------------------------------------------------------------------------
-- Límites (N-112). Las huellas llegan calculadas por la API (sha256 con sal).
-- -----------------------------------------------------------------------------
create function app.fallidos_recientes(p_huella_conexion text)
returns integer
language sql
stable
set search_path = ''
as $$
  select count(*)::integer from app.registro_intento
   where huella_conexion = p_huella_conexion and resultado = 'FALLIDO'
     and creado_en > clock_timestamp() - interval '24 hours';
$$;

create function app.registros_recientes(p_huella_correo text)
returns integer
language sql
stable
set search_path = ''
as $$
  select count(*)::integer from app.registro_intento
   where huella_correo = p_huella_correo and resultado = 'RESERVADO'
     and creado_en > clock_timestamp() - interval '24 hours';
$$;

create function app.exigir_huella(p_huella text)
returns text
language plpgsql
set search_path = ''
as $$
begin
  if p_huella is null or p_huella !~ '^[0-9a-f]{64}$' then
    perform app.lanzar('huella_invalida', 'La solicitud no es válida.', 422);
  end if;
  return p_huella;
end;
$$;

-- Usuario de Auth creado por un intento anterior de este registro cuya respuesta se
-- perdió: mismo correo, invitado, sin cuenta y posterior a la reserva.
create function app.conciliar_usuario_familia(p_correo text, p_desde timestamptz)
returns uuid
language sql
stable
set search_path = ''
as $$
  select u.id from auth.users u
   where pg_catalog.lower(u.email) = p_correo and u.invited_at is not null
     and not exists (select 1 from app.cuenta c where c.id = u.id)
     and u.created_at >= p_desde - interval '1 minute'
   order by u.created_at desc
   limit 1;
$$;

-- Cuenta de familia que nunca confirmó su correo (N-107): se puede reemplazar.
create function app.familia_sin_confirmar(p_usuario_id uuid)
returns boolean
language sql
stable
set search_path = ''
as $$
  select exists (
    select 1 from auth.users u join app.cuenta c on c.id = u.id
     where u.id = p_usuario_id and c.tipo = 'FAMILIA'
       and u.email_confirmed_at is null and u.last_sign_in_at is null);
$$;

-- Borra los datos de la aplicación de una cuenta de familia sin confirmar. El
-- usuario de Auth lo borra quien llama (la API o la limpieza, N-103).
create function app.borrar_familia_sin_confirmar(p_usuario_id uuid)
returns void
language plpgsql
set search_path = ''
as $$
begin
  if not app.familia_sin_confirmar(p_usuario_id) then
    perform app.lanzar('cuenta_no_reemplazable', 'Esa cuenta no se puede reemplazar.', 409);
  end if;
  perform app.auditar('familia.reemplazar_sin_confirmar', 'cuenta', p_usuario_id::text);
  delete from app.vinculo_apoderado where apoderado_id = p_usuario_id;
  delete from app.apoderado where cuenta_id = p_usuario_id;
  delete from app.sesion_actividad where cuenta_id = p_usuario_id;
  delete from app.cuenta where id = p_usuario_id;
end;
$$;

-- -----------------------------------------------------------------------------
-- Paso 1 del registro público (solo la API, con su clave secreta)
-- Estados: RESERVADA {correo, usuario_id, reemplazar_usuario_id}, CONFIRMADA,
-- NO_VERIFICADO, LIMITADO, CORREO_EN_USO, CORREO_PERSONAL.
-- -----------------------------------------------------------------------------
create function api.familia_registro_reservar(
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
      return jsonb_build_object('estado', 'CORREO_PERSONAL');
    elsif app.familia_sin_confirmar(v_usuario_existente) then
      v_reemplazar := v_usuario_existente;
    else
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

-- -----------------------------------------------------------------------------
-- Paso 3 del registro público: cuenta, perfil y solicitud del primer hijo
-- -----------------------------------------------------------------------------
create function api.familia_registro_confirmar(p_operation_id uuid, p_usuario_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_reserva app.registro_familia;
  v_d jsonb;
  v_vinculo uuid;
begin
  perform app.iniciar_proceso_sistema('api:registro_familia');
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('registro_familia:' || p_operation_id::text, 0));
  select * into v_reserva from app.registro_familia where operation_id = p_operation_id for update;
  if not found then
    perform app.lanzar('registro_no_encontrado', 'El registro no existe.', 404);
  end if;
  if v_reserva.estado = 'CONFIRMADA' then
    return jsonb_build_object('estado', 'CONFIRMADA');
  end if;
  if p_usuario_id is null or not exists (
       select 1 from auth.users u where u.id = p_usuario_id and pg_catalog.lower(u.email) = v_reserva.correo)
     or exists (select 1 from app.cuenta c where c.id = p_usuario_id) then
    perform app.lanzar('usuario_no_corresponde', 'El usuario no corresponde a este registro.', 409);
  end if;

  v_d := v_reserva.datos;
  insert into app.cuenta (id, tipo, nombres, apellidos)
  values (p_usuario_id, 'FAMILIA', v_d ->> 'nombres', v_d ->> 'apellidos');
  insert into app.apoderado (cuenta_id, tipo_documento, numero_documento, telefono, privacidad_version, privacidad_aceptada_en)
  values (p_usuario_id, v_d ->> 'tipo_documento', v_d ->> 'numero_documento', v_d ->> 'telefono',
          v_d ->> 'privacidad_version', v_reserva.creada_en);
  insert into app.vinculo_apoderado (apoderado_id, estudiante_id, parentesco, parentesco_otro, identificado_con, grado, seccion, aula_id)
  select p_usuario_id, (v_d ->> 'estudiante_id')::uuid, v_d ->> 'parentesco', v_d ->> 'parentesco_otro',
         v_d ->> 'identificado_con', x.grado, x.seccion, x.id
    from app.aula x where x.id = (v_d ->> 'aula_id')::uuid
  returning id into v_vinculo;
  update app.registro_familia set estado = 'CONFIRMADA', usuario_id = p_usuario_id, actualizada_en = clock_timestamp()
   where operation_id = p_operation_id;
  -- La auditoría no guarda los datos personales: solo qué se creó.
  perform app.auditar('familia.registrar', 'cuenta', p_usuario_id::text, null,
    jsonb_build_object('vinculo_id', v_vinculo, 'privacidad_version', v_d ->> 'privacidad_version'));
  return jsonb_build_object('estado', 'CONFIRMADA');
end;
$$;

-- -----------------------------------------------------------------------------
-- Sesión de cualquier cuenta (personal o familia, N-116)
-- -----------------------------------------------------------------------------
create function app.exigir_cuenta(p_registrar_actividad boolean default false)
returns app.cuenta
language plpgsql
set search_path = ''
as $$
begin
  perform app.exigir_sesion(p_registrar_actividad);
  return app.cuenta_actual();
end;
$$;
comment on function app.exigir_cuenta(boolean) is
  'Sesión vigente y cuenta activa de cualquier tipo. Las RPC del personal usan app.exigir_personal.';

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
    'sesion_vence_en', p_sesion.ultima_actividad_humana + app.inactividad_maxima()
  );
$$;

create or replace function api.sesion_iniciar()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_sesion app.sesion_actividad;
  v_cuenta app.cuenta;
begin
  v_cuenta := app.exigir_cuenta(true);
  v_sesion := app.exigir_sesion(false);
  perform app.auditar('sesion.inicio', 'sesion', v_sesion.session_id::text);
  return app.resumen_cuenta(v_cuenta, v_sesion);
end;
$$;

create or replace function api.sesion_registrar_actividad()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_sesion app.sesion_actividad;
begin
  perform app.exigir_cuenta(false);
  v_sesion := app.exigir_sesion(true);
  return jsonb_build_object('sesion_vence_en', v_sesion.ultima_actividad_humana + app.inactividad_maxima());
end;
$$;

create or replace function api.mi_cuenta()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_cuenta app.cuenta;
begin
  v_cuenta := app.exigir_cuenta(false);
  return app.resumen_cuenta(v_cuenta, app.exigir_sesion(false));
end;
$$;

-- -----------------------------------------------------------------------------
-- Agregar un estudiante desde la sesión (N-102, N-117)
-- Estados: SOLICITADA {solicitud}, NO_VERIFICADO, LIMITADO, YA_SOLICITADO.
-- El perfil (p_tipo_documento…) solo se pide la primera vez, a quien aún no es apoderado.
-- -----------------------------------------------------------------------------
create function api.familia_solicitar_vinculo(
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

-- -----------------------------------------------------------------------------
-- Resumen del apoderado (N-114) y aviso de privacidad (N-115)
-- -----------------------------------------------------------------------------
create function api.familia_resumen()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor app.cuenta;
begin
  v_actor := app.exigir_cuenta(false);
  return jsonb_build_object(
    'apoderado', (select jsonb_build_object('tipo_documento', a.tipo_documento, 'numero_documento', a.numero_documento,
                    'telefono', a.telefono, 'privacidad_version', a.privacidad_version)
                    from app.apoderado a where a.cuenta_id = v_actor.id),
    'solicitudes', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', w.id, 'grado', w.grado, 'seccion', w.seccion, 'parentesco', w.parentesco,
               'parentesco_otro', w.parentesco_otro, 'estado', w.estado,
               'solicitado_en', w.solicitado_en, 'resuelto_en', w.resuelto_en,
               'motivo', case when w.estado in ('RECHAZADO', 'REVOCADO') then w.motivo end,
               -- N-114: el nombre del estudiante solo con el vínculo aprobado.
               'estudiante', case when w.estado = 'APROBADO' then jsonb_build_object(
                 'id', e.id, 'codigo', e.codigo, 'apellidos', e.apellidos, 'nombres', e.nombres) end)
             order by w.solicitado_en desc)
        from app.vinculo_apoderado w join app.estudiante e on e.id = w.estudiante_id
       where w.apoderado_id = v_actor.id), '[]'::jsonb));
end;
$$;

create function api.familia_aviso_privacidad()
returns jsonb
language sql
security definer
stable
set search_path = ''
as $$
  select jsonb_build_object('version', a.version, 'texto', a.texto, 'borrador', a.borrador)
    from app.aviso_privacidad a
   order by a.publicado_en desc, a.version desc
   limit 1;
$$;

-- -----------------------------------------------------------------------------
-- Privilegios. El registro público solo lo ejecuta la API con su clave secreta.
-- -----------------------------------------------------------------------------
revoke all on function app.identificar_estudiante(text, date, smallint, text, date) from public, anon, authenticated, service_role;
revoke all on function app.aviso_privacidad_vigente() from public, anon, authenticated, service_role;
revoke all on function app.normalizar_telefono(text) from public, anon, authenticated, service_role;
revoke all on function app.datos_apoderado(text, text, text, text) from public, anon, authenticated, service_role;
revoke all on function app.datos_parentesco(text, text) from public, anon, authenticated, service_role;
revoke all on function app.fallidos_recientes(text) from public, anon, authenticated, service_role;
revoke all on function app.registros_recientes(text) from public, anon, authenticated, service_role;
revoke all on function app.exigir_huella(text) from public, anon, authenticated, service_role;
revoke all on function app.conciliar_usuario_familia(text, timestamptz) from public, anon, authenticated, service_role;
revoke all on function app.familia_sin_confirmar(uuid) from public, anon, authenticated, service_role;
revoke all on function app.borrar_familia_sin_confirmar(uuid) from public, anon, authenticated, service_role;
revoke all on function app.exigir_cuenta(boolean) from public, anon, authenticated, service_role;
revoke all on function api.familia_registro_reservar(uuid, text, text, text, text, text, text, text, text, text, date, smallint, text, text, text)
  from public, anon, authenticated, service_role;
revoke all on function api.familia_registro_confirmar(uuid, uuid) from public, anon, authenticated, service_role;
revoke all on function api.familia_solicitar_vinculo(uuid, text, date, smallint, text, text, text, text, text, text, text)
  from public, anon, authenticated, service_role;
revoke all on function api.familia_resumen() from public, anon, authenticated, service_role;
revoke all on function api.familia_aviso_privacidad() from public, anon, authenticated, service_role;

-- La API usa su clave secreta (service_role) solo para el registro público y el aviso.
-- Necesita usar el esquema api; las demás funciones de api le siguen negando EXECUTE
-- (cada migración las revoca a service_role y 00_seguridad_base lo vigila).
grant usage on schema api to service_role;

grant execute on function api.familia_registro_reservar(uuid, text, text, text, text, text, text, text, text, text, date, smallint, text, text, text)
  to service_role;
grant execute on function api.familia_registro_confirmar(uuid, uuid) to service_role;
grant execute on function api.familia_aviso_privacidad() to service_role, authenticated;
grant execute on function api.familia_solicitar_vinculo(uuid, text, date, smallint, text, text, text, text, text, text, text) to authenticated;
grant execute on function api.familia_resumen() to authenticated;
