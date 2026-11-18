-- Familia: modelo, coherencia de vínculos, perfil de apoderado y privilegios (§6.13, N-97 a N-118, ADR-14).
begin;
create extension if not exists pgtap with schema extensions;
\ir ../ayudantes/autenticacion.psql
select plan(22);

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
select pg_temp.actuar_como(:'aux', :'s_aux');
select api.estudiante_registrar(gen_random_uuid(), 'Quispe', 'Ana', '2012-05-01', 'DNI', '70000001', :'a1a', :'inicio') -> 'estudiante' ->> 'id' as e1 \gset
select pg_temp.actuar_como_postgres();

-- Una cuenta solo de familia (sin roles de personal).
select pg_temp.crear_usuario('familia@prueba.local') as fam \gset
insert into app.cuenta (id, tipo, nombres, apellidos) values (:'fam', 'FAMILIA', 'Rosa', 'Quispe');

-- Estructura y privilegios ---------------------------------------------------------------------------------
select has_table('app', 'apoderado', 'existe el perfil de apoderado');
select has_table('app', 'vinculo_apoderado', 'existen los vínculos');
select has_table('app', 'registro_familia', 'existe el registro durable');
select has_table('app', 'registro_intento', 'existen los intentos');
select ok(not has_table_privilege('service_role', 'app.apoderado', 'SELECT'), 'ni service_role lee el perfil directamente');
select is((select count(*)::int from app.aviso_privacidad where not borrador), 1, 'hay una sola versión aprobada del aviso de privacidad: las anteriores fueron borradores (N-115)');

-- Perfil de apoderado (N-109, N-110) ------------------------------------------------------------------------
select throws_ok(format($$ insert into app.apoderado values (%L, 'DNI', '1234567', '987654321', '2026-10-22-borrador', now()) $$, :'fam'),
  '23514', null, 'el DNI tiene 8 dígitos');
select throws_ok(format($$ insert into app.apoderado values (%L, 'DNI', '12345678', '887654321', '2026-10-22-borrador', now()) $$, :'fam'),
  '23514', null, 'el celular empieza con 9 y tiene 9 dígitos');
select throws_ok(format($$ insert into app.apoderado values (%L, 'PASAPORTE', 'AB123456', '987654321', '2026-10-22-borrador', now()) $$, :'fam'),
  '23514', null, 'el apoderado se identifica con DNI o CE');
select throws_ok(format($$ insert into app.apoderado values (%L, 'DNI', '12345678', '987654321', '1999-01-01', now()) $$, :'fam'),
  '23503', null, 'la versión del aviso aceptada debe existir');
select lives_ok(format($$ insert into app.apoderado values (%L, 'DNI', '12345678', '987654321', '2026-10-22-borrador', now()) $$, :'fam'),
  'perfil válido de una cuenta de familia');
select lives_ok(format($$ insert into app.apoderado values (%L, 'CE', '001234567', '912345678', '2026-10-22-borrador', now()) $$, :'aux'),
  'una cuenta del personal también puede ser apoderado (ADR-14)');
select ok(app.es_apoderado(:'aux') and app.es_apoderado(:'fam') and not app.es_apoderado(:'admin'),
  'el rol APODERADO es tener el perfil');
select is(app.roles_vigentes(:'aux'), array['AUXILIAR'], 'los roles de personal no cambian');

-- Vínculos (RF-APO-02 a 04, N-111, N-118) -------------------------------------------------------------------
create function pg_temp.vinculo(p_apoderado uuid, p_parentesco text, p_otro text default null) returns uuid language plpgsql as $$
declare v uuid;
begin
  insert into app.vinculo_apoderado (apoderado_id, estudiante_id, parentesco, parentesco_otro, identificado_con, grado, seccion, aula_id)
  values (p_apoderado, (select id from app.estudiante limit 1), p_parentesco, p_otro, 'DNI', 1, 'A', (select id from app.aula limit 1))
  returning id into v;
  return v;
end; $$;
select throws_ok(format($$ select pg_temp.vinculo(%L, 'VECINO') $$, :'fam'), '23514', null, 'el parentesco es de la lista');
select throws_ok(format($$ select pg_temp.vinculo(%L, 'OTRO') $$, :'fam'), '23514', null, '«Otro» exige el texto');
select pg_temp.vinculo(:'fam', 'MADRE') as v1 \gset
select is((select estado from app.vinculo_apoderado where id = :'v1'), 'PENDIENTE', 'la solicitud nace pendiente');
select throws_ok(format($$ select pg_temp.vinculo(%L, 'MADRE') $$, :'fam'), '23505', null,
  'un solo vínculo abierto por apoderado y estudiante');
select throws_ok(format($$ update app.vinculo_apoderado set estado = 'RECHAZADO', resuelto_en = now(), resuelto_por = %L where id = %L $$, :'aux', :'v1'),
  '23514', null, 'rechazar exige motivo');
select pg_temp.vinculo(:'aux', 'PADRE') as v2 \gset
select throws_ok(format($$ update app.vinculo_apoderado set estado = 'APROBADO', resuelto_en = now(), resuelto_por = %L,
                                      aprobado_por = %L, aprobado_en = now(), verificacion = 'PRESENCIAL' where id = %L $$, :'aux', :'aux', :'v2'),
  '23514', null, 'nadie aprueba su propia solicitud (N-118)');
select lives_ok(format($$ update app.vinculo_apoderado set estado = 'APROBADO', resuelto_en = now(), resuelto_por = %L,
                                      aprobado_por = %L, aprobado_en = now(), verificacion = 'PRESENCIAL' where id = %L $$, :'admin', :'admin', :'v2'),
  'otra persona sí la aprueba');

-- Intentos: solo huellas -----------------------------------------------------------------------------------
select throws_ok($$ insert into app.registro_intento (huella_conexion, resultado) values ('190.12.34.56', 'FALLIDO') $$,
  '23514', null, 'la conexión se guarda solo como huella, nunca la IP en claro (N-112)');

select * from finish();
rollback;
