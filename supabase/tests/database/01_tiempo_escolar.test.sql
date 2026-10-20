-- Institución y tiempo escolar (Base Maestra §7.1).
begin;
create extension if not exists pgtap with schema extensions;
select plan(10);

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
select is((select zona_horaria from api.reloj_escolar()), 'America/Lima',
  'el reloj escolar informa la zona oficial');

select * from finish();
rollback;
