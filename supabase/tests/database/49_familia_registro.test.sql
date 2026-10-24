-- Familia: registro público, solicitud desde la sesión, límites y sesión de familia (N-98 a N-117, ADR-14).
begin;
create extension if not exists pgtap with schema extensions;
\ir ../ayudantes/autenticacion.psql
select plan(42);

select pg_temp.crear_personal('admin@prueba.local', array['ADMIN']) as admin \gset
select pg_temp.crear_sesion(:'admin') as s_admin \gset
select pg_temp.crear_personal('aux@prueba.local', array['AUXILIAR']) as aux \gset
select pg_temp.crear_sesion(:'aux') as s_aux \gset

create function pg_temp.hoy() returns date language sql security definer set search_path = '' as $$ select app.fecha_escolar(); $$;

select pg_temp.actuar_como(:'admin', :'s_admin');
select extract(year from pg_temp.hoy())::int as y \gset
select api.anio_crear(gen_random_uuid(), :y, make_date(:y, 1, 2), make_date(:y, 12, 30)) as anio_json \gset
select (:'anio_json'::jsonb) ->> 'id' as anio \gset
select ((:'anio_json'::jsonb) ->> 'inicio')::date as inicio \gset
select api.anio_activar(gen_random_uuid(), :'anio');
select api.aula_crear(gen_random_uuid(), :'anio', 1, 'A') ->> 'id' as a1a \gset
select api.aula_crear(gen_random_uuid(), :'anio', 1, 'B') ->> 'id' as a1b \gset
select pg_temp.actuar_como(:'aux', :'s_aux');
select api.estudiante_registrar(gen_random_uuid(), 'Quispe', 'Ana', '2012-05-01', 'DNI', '70000001', :'a1a', :'inicio') -> 'estudiante' ->> 'id' as e1 \gset
select api.estudiante_registrar(gen_random_uuid(), 'Smith', 'John', '2011-03-15', 'CE', '001234567', :'a1a', :'inicio') -> 'estudiante' ->> 'id' as e2 \gset
select api.estudiante_registrar(gen_random_uuid(), 'Rojas', 'Luis', '2012-08-20', 'CODIGO_ESTUDIANTE', '12345678901234', :'a1b', :'inicio') -> 'estudiante' ->> 'id' as e3 \gset
select pg_temp.actuar_como_postgres();
select codigo as e1_codigo from app.estudiante where id = :'e1' \gset
select (app.aviso_privacidad_vigente()).version as aviso \gset

-- La API llama al registro como service_role (su clave secreta).
create function pg_temp.huella(p text) returns text language sql as $$ select encode(sha256(convert_to(p, 'UTF8')), 'hex'); $$;
create function pg_temp.reservar(p_op uuid, p_conexion text, p_correo text, p_estudiante text, p_nacimiento date,
                                 p_grado int, p_seccion text, p_aviso text default null) returns jsonb language plpgsql as $$
declare
  v jsonb;
  v_aviso text := coalesce(p_aviso, (select version from app.aviso_privacidad order by publicado_en desc limit 1));
begin
  execute 'set local role service_role';
  v := api.familia_registro_reservar(p_op, pg_temp.huella(p_conexion), p_correo, 'Rosa', 'Quispe Mamani', 'DNI', '41234567',
         '987 654 321', v_aviso,
         p_estudiante, p_nacimiento, p_grado::smallint, p_seccion, 'MADRE');
  execute 'reset role';
  return v;
end; $$;
create function pg_temp.confirmar(p_op uuid, p_usuario uuid) returns jsonb language plpgsql as $$
declare v jsonb;
begin
  execute 'set local role service_role';
  v := api.familia_registro_confirmar(p_op, p_usuario);
  execute 'reset role';
  return v;
end; $$;
-- Usuario invitado por Auth y aún sin confirmar (como lo deja /auth/v1/invite).
create function pg_temp.invitado(p_correo text) returns uuid language plpgsql as $$
declare v uuid := pg_temp.crear_usuario(p_correo);
begin
  update auth.users set email_confirmed_at = null, invited_at = now() where id = v;
  return v;
end; $$;

-- Acceso a las funciones del registro ---------------------------------------------------------------------
select pg_temp.actuar_como(:'aux', :'s_aux');
select throws_ok($$ select api.familia_registro_reservar(gen_random_uuid(), repeat('a', 64), 'x@x.pe', 'A', 'B', 'DNI', '41234567',
                    '987654321', 'v', '70000001', '2012-05-01', 1::smallint, 'A', 'MADRE') $$,
  '42501', null, 'una sesión del navegador no puede llamar al registro público');
select pg_temp.actuar_como_postgres();

-- Identificación del primer hijo (N-99, N-100) -------------------------------------------------------------
select is(pg_temp.reservar(gen_random_uuid(), 'ip-1', 'rosa@familia.pe', '70000001', '2012-05-02', 1, 'A') ->> 'estado', 'NO_VERIFICADO',
  'otra fecha de nacimiento no coincide');
select is(pg_temp.reservar(gen_random_uuid(), 'ip-1', 'rosa@familia.pe', '70000001', '2012-05-01', 1, 'B') ->> 'estado', 'NO_VERIFICADO',
  'otra sección no coincide');
select is(pg_temp.reservar(gen_random_uuid(), 'ip-1', 'rosa@familia.pe', '99999999', '2012-05-01', 1, 'A') ->> 'estado', 'NO_VERIFICADO',
  'un DNI inexistente responde igual (no revela si el estudiante existe)');
select is((select count(*)::int from app.registro_intento where huella_conexion = pg_temp.huella('ip-1') and resultado = 'FALLIDO'), 3,
  'los intentos fallidos quedan registrados aunque el registro no avance');
select is((select count(*)::int from app.registro_familia), 0, 'sin coincidencia no se reserva nada (N-100)');
select is((select count(*)::int from auth.users where email = 'rosa@familia.pe'), 0, '…ni se crea el usuario');

select gen_random_uuid() as op1 \gset
select pg_temp.reservar(:'op1', 'ip-2', 'Rosa@Familia.pe', ' ' || replace(:'e1_codigo', 'EST-', 'est '), '2012-05-01', 1, 'a') as r1 \gset
select is((:'r1'::jsonb) ->> 'estado', 'RESERVADA', 'el ID del carnet, la fecha, el grado y la sección coinciden');
select is((:'r1'::jsonb) ->> 'correo', 'rosa@familia.pe', 'el correo se normaliza');
select is((select datos ->> 'identificado_con' from app.registro_familia where operation_id = :'op1'), 'ID_ESTUDIANTE',
  'se guarda cómo se identificó al estudiante');
select is(pg_temp.reservar(gen_random_uuid(), 'ip-2', 'john@familia.pe', '001234567', '2011-03-15', 1, 'A') ->> 'estado', 'RESERVADA',
  'un estudiante extranjero se identifica con su carné de extranjería');
select is(pg_temp.reservar(gen_random_uuid(), 'ip-2', 'luis@familia.pe', '1234 5678 9012 34', '2012-08-20', 1, 'B') ->> 'estado', 'RESERVADA',
  '…y otro con su código de estudiante');
select throws_ok(format($$ select pg_temp.reservar(gen_random_uuid(), 'ip-2', 'otra@familia.pe', '70000001', '2012-05-01', 1, 'A', 'version-vieja') $$),
  'PT422', null, 'hay que aceptar el aviso de privacidad vigente (N-115)');

-- Idempotencia del paso 1 -----------------------------------------------------------------------------------
select is(pg_temp.reservar(:'op1', 'ip-2', 'Rosa@Familia.pe', ' ' || replace(:'e1_codigo', 'EST-', 'est '), '2012-05-01', 1, 'a') ->> 'estado', 'RESERVADA',
  'un reintento con los mismos datos devuelve la reserva');
select throws_ok(format($$ select pg_temp.reservar(%L, 'ip-2', 'rosa@familia.pe', '70000001', '2012-05-01', 1, 'A') $$, :'op1'),
  'PT409', null, 'la misma operación con otros datos responde 409');

-- Paso 3: confirmar ---------------------------------------------------------------------------------------------
select pg_temp.invitado('intruso@familia.pe') as intruso \gset
select throws_ok(format($$ select pg_temp.confirmar(%L, %L) $$, :'op1', :'intruso'), 'PT409', null,
  'no se confirma con un usuario de otro correo');
select pg_temp.invitado('rosa@familia.pe') as rosa \gset
select is(pg_temp.confirmar(:'op1', :'rosa') ->> 'estado', 'CONFIRMADA', 'se crea la cuenta');
select is(pg_temp.confirmar(:'op1', :'rosa') ->> 'estado', 'CONFIRMADA', 'confirmar dos veces no duplica nada');
select is((select tipo from app.cuenta where id = :'rosa'), 'FAMILIA', 'la cuenta es de familia');
select is((select telefono || '/' || numero_documento from app.apoderado where cuenta_id = :'rosa'), '987654321/41234567',
  'el perfil guarda el celular y el documento normalizados');
select is((select estado || '/' || parentesco from app.vinculo_apoderado where apoderado_id = :'rosa'), 'PENDIENTE/MADRE',
  'la solicitud del primer hijo queda pendiente');
select ok((select not (despues::text ~ '41234567|987654321') from app.auditoria where accion = 'familia.registrar'),
  'la auditoría no copia el documento ni el celular');

-- Correo ya registrado (N-107, N-108) ---------------------------------------------------------------------------
select is(pg_temp.reservar(gen_random_uuid(), 'ip-3', 'aux@prueba.local', '70000001', '2012-05-01', 1, 'A') ->> 'estado', 'CORREO_PERSONAL',
  'el correo de alguien del personal: debe agregar a su hijo desde su sesión (N-117)');
select r ->> 'estado' as rr, r ->> 'reemplazar_usuario_id' as reemplazar
  from pg_temp.reservar(gen_random_uuid(), 'ip-3', 'rosa@familia.pe', '70000001', '2012-05-01', 1, 'A') r \gset
select is(:'rr'::text, 'RESERVADA', 'una cuenta de familia que nunca confirmó se puede volver a registrar…');
select is(:'reemplazar'::text, :'rosa'::text, '…indicando qué usuario de Auth reemplazar');
select ok(not exists (select 1 from app.cuenta where id = :'rosa'), '…y sus datos anteriores se borran');
update auth.users set email_confirmed_at = now() where email = 'john@familia.pe';
select pg_temp.invitado('ana@familia.pe') as ana \gset
update auth.users set email_confirmed_at = now() where id = :'ana';
insert into app.cuenta (id, tipo, nombres, apellidos) values (:'ana', 'FAMILIA', 'Ana', 'Ríos');
select is(pg_temp.reservar(gen_random_uuid(), 'ip-3', 'ana@familia.pe', '70000001', '2012-05-01', 1, 'A') ->> 'estado', 'CORREO_EN_USO',
  'una cuenta de familia confirmada no se reemplaza');

-- Límites (N-112) ----------------------------------------------------------------------------------------------
select pg_temp.reservar(gen_random_uuid(), 'ip-4', 'prueba' || n || '@familia.pe', '70000001', '2000-01-01', 1, 'A') from generate_series(1, 5) n;
select is(pg_temp.reservar(gen_random_uuid(), 'ip-4', 'bien@familia.pe', '70000001', '2012-05-01', 1, 'A') ->> 'estado', 'LIMITADO',
  'tras 5 fallidos en 24 horas la conexión queda limitada, aunque los datos sean correctos');
select pg_temp.reservar(gen_random_uuid(), 'ip-5' || n, 'repetido@familia.pe', '70000001', '2012-05-01', 1, 'A') from generate_series(1, 3) n;
select is(pg_temp.reservar(gen_random_uuid(), 'ip-6', 'repetido@familia.pe', '70000001', '2012-05-01', 1, 'A') ->> 'estado', 'LIMITADO',
  'un mismo correo se reserva como máximo 3 veces en 24 horas');
-- Los correos existentes también cuentan (N-169, hallazgo R3): sin tope se podría averiguar qué correos son del
-- personal o de familias ya registradas.
select pg_temp.reservar(gen_random_uuid(), 'ip-8', 'aux@prueba.local', '70000001', '2012-05-01', 1, 'A') from generate_series(1, 5);
select is((select count(*)::int from app.registro_intento where huella_conexion = pg_temp.huella('ip-8') and resultado = 'FALLIDO'), 5,
  'cada respuesta «correo del personal» cuenta como intento fallido');
select is(pg_temp.reservar(gen_random_uuid(), 'ip-8', 'ana@familia.pe', '70000001', '2012-05-01', 1, 'A') ->> 'estado', 'LIMITADO',
  'tras 5, la conexión queda limitada y ya no revela si el correo existe');

-- Sesión de familia (N-116, ADR-14) ------------------------------------------------------------------------------
select gen_random_uuid() as op2 \gset
select pg_temp.reservar(:'op2', 'ip-7', 'carla@familia.pe', '70000001', '2012-05-01', 1, 'A');
select pg_temp.invitado('carla@familia.pe') as carla \gset
select pg_temp.confirmar(:'op2', :'carla');
update auth.users set email_confirmed_at = now() where id = :'carla';
select pg_temp.crear_sesion(:'carla') as s_carla \gset
select pg_temp.actuar_como(:'carla', :'s_carla');
select is((select x ->> 'tipo' || '/' || (x ->> 'apoderado') || '/' || (x -> 'roles')::text from api.sesion_iniciar() x),
  'FAMILIA/true/[]', 'la familia inicia sesión: sin roles de personal y como apoderado');
select throws_ok($$ select api.incidencias_listar() $$, 'PT403', null, 'una cuenta de familia no usa las RPC del personal');
select is((select s -> 'estudiante' from jsonb_array_elements(api.familia_resumen() -> 'solicitudes') s), 'null'::jsonb,
  'mientras está pendiente no ve el nombre del estudiante (N-114)');
select pg_temp.actuar_como_postgres();
update app.vinculo_apoderado set estado = 'APROBADO', resuelto_por = :'admin', resuelto_en = now(),
       aprobado_por = :'admin', aprobado_en = now(), verificacion = 'PRESENCIAL' where apoderado_id = :'carla';
select pg_temp.actuar_como(:'carla', :'s_carla');
select is((select s -> 'estudiante' ->> 'apellidos' from jsonb_array_elements(api.familia_resumen() -> 'solicitudes') s), 'Quispe',
  'con el vínculo aprobado ve a su hijo');

-- Agregar otro hijo desde la sesión (N-102) -------------------------------------------------------------------
select is(api.familia_solicitar_vinculo(gen_random_uuid(), '70000001', '2012-05-01', 1::smallint, 'A', 'MADRE') ->> 'estado', 'YA_SOLICITADO',
  'no se repite la solicitud de un hijo ya vinculado');
select is(api.familia_solicitar_vinculo(gen_random_uuid(), '001234567', '2011-03-15', 1::smallint, 'A', 'OTRO', 'Madrina') ->> 'estado', 'SOLICITADA',
  'agrega a otro estudiante, con su propio parentesco');
select pg_temp.actuar_como_postgres();

-- El personal que es apoderado (N-117) ---------------------------------------------------------------------------
select pg_temp.actuar_como(:'aux', :'s_aux');
select throws_ok($$ select api.familia_solicitar_vinculo(gen_random_uuid(), '70000001', '2012-05-01', 1::smallint, 'A', 'PADRE') $$,
  'PT422', null, 'la primera vez debe completar sus datos de apoderado');
select is(api.familia_solicitar_vinculo(gen_random_uuid(), '70000001', '2012-05-01', 1::smallint, 'A', 'PADRE',
            null, 'DNI', '41112222', '912345678', :'aviso') ->> 'estado', 'SOLICITADA',
  'con sus datos, el auxiliar solicita el vínculo con su hijo desde su sesión');
select is((select x ->> 'apoderado' || '/' || (x -> 'roles')::text from api.mi_cuenta() x), 'true/["AUXILIAR"]',
  'sigue siendo auxiliar y ahora también apoderado');
select is((select count(*)::int from generate_series(1, 5) n
            where api.familia_solicitar_vinculo(gen_random_uuid(), '70000001', ('1999-01-0' || n)::date, 1::smallint, 'A', 'PADRE') ->> 'estado' = 'NO_VERIFICADO'), 5,
  'cinco intentos fallidos desde la sesión…');
select is(api.familia_solicitar_vinculo(gen_random_uuid(), '12345678901234', '2012-08-20', 1::smallint, 'B', 'PADRE') ->> 'estado', 'LIMITADO',
  '…limitan a la cuenta por 24 horas');
select pg_temp.actuar_como_postgres();

select * from finish();
rollback;
