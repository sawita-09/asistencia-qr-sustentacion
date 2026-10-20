-- Institución y tiempo escolar (Base Maestra §7.1).
begin;
create extension if not exists pgtap with schema extensions;
\ir ../ayudantes/autenticacion.psql
select plan(13);

select is((select count(*)::int from app.institucion), 1, 'existe exactamente una fila institucional');
select throws_ok(
  $$ insert into app.institucion (id, numero_ie, nombre_ie, codigo_modular, dre_codigo, dre_nombre,
       ugel_codigo, ugel_nombre, gestion, nivel, turno, departamento, provincia, distrito)
     values (false, 'x', 'x', 'x', 'x', 'x', 'x', 'x', 'x', 'x', 'x', 'x', 'x', 'x') $$,
  '23514',
  null,
  'no se puede crear una segunda fila institucional'
);
select throws_ok(
  $$ update app.institucion set zona_horaria = 'Zona/Inexistente' $$,
  'PT422',
  'La zona horaria indicada no existe.',
  'una zona horaria inexistente se rechaza'
);
select is(app.zona_horaria(), 'America/Lima', 'la zona horaria oficial es America/Lima');

-- Lima es UTC-5 todo el año: la fecha escolar cambia a las 05:00 UTC.
select is(app.fecha_escolar('2026-10-20 04:59:59+00'), date '2026-10-19',
  '23:59:59 en Lima todavía es el día anterior');
select is(app.fecha_escolar('2026-10-20 05:00:00+00'), date '2026-10-20',
  '00:00 en Lima ya es el día nuevo');
select is(app.hora_escolar('2026-10-20 12:15:00+00'), time '07:15:00',
  '12:15 UTC son las 07:15 en Lima');

-- RPC expuesta: solo authenticated.
select ok(has_function_privilege('authenticated', 'api.reloj_escolar()', 'EXECUTE'),
  'authenticated puede consultar el reloj escolar');
select ok(not has_function_privilege('anon', 'api.reloj_escolar()', 'EXECUTE'),
  'anon no puede consultar el reloj escolar');
-- Como toda RPC del personal, exige sesión vigente y cuenta activa (hallazgo H08).
select throws_ok($$ select * from api.reloj_escolar() $$, 'PT401',
  'La sesión no es válida. Inicia sesión nuevamente.',
  'sin sesión no se consulta el reloj escolar');
select pg_temp.crear_personal('aux@prueba.local', array['AUXILIAR']) as aux \gset
select pg_temp.crear_sesion(:'aux') as s_aux \gset
select pg_temp.actuar_como(:'aux', :'s_aux');
select is((select zona_horaria from api.reloj_escolar()), 'America/Lima',
  'el reloj escolar informa la zona oficial al personal con sesión');
select pg_temp.actuar_como_postgres();
select ok(
  (select ultima_actividad_humana = iniciada_en
     from app.sesion_actividad where session_id = :'s_aux'),
  'consultar el reloj no cuenta como actividad humana');
update app.cuenta set estado = 'INACTIVA' where id = :'aux';
select pg_temp.actuar_como(:'aux', :'s_aux');
select throws_ok($$ select * from api.reloj_escolar() $$, 'PT403',
  'Tu cuenta está desactivada. Comunícate con el administrador.',
  'una cuenta desactivada tampoco consulta el reloj');
select pg_temp.actuar_como_postgres();

select * from finish();
rollback;
