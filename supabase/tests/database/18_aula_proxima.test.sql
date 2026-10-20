-- Aula próxima: un estudiante con fecha efectiva futura no aparece «sin aula» (RF-EST-04, RF-EST-06).
begin;
create extension if not exists pgtap with schema extensions;
\ir ../ayudantes/autenticacion.psql
select plan(6);

select pg_temp.crear_personal('aux@prueba.local', array['AUXILIAR', 'ADMIN']) as aux \gset
select pg_temp.crear_sesion(:'aux') as s_aux \gset
create function pg_temp.hoy() returns date
language sql security definer set search_path = '' as $$ select app.fecha_escolar(); $$;

select pg_temp.actuar_como(:'aux', :'s_aux');
select extract(year from pg_temp.hoy())::int as y \gset
select api.anio_crear(gen_random_uuid(), :y, make_date(:y, 1, 2), make_date(:y, 12, 30)) ->> 'id' as anio \gset
select api.aula_crear(gen_random_uuid(), :'anio', 5, 'C') ->> 'id' as a5c \gset
select api.aula_crear(gen_random_uuid(), :'anio', 5, 'A') ->> 'id' as a5a \gset
-- Uno empieza mañana (como la importación observada en la nube); otro ya está y además cambia más adelante.
select api.estudiante_registrar(gen_random_uuid(), 'MAÑANA', 'Ana', '2011-01-01', 'DNI', '12121212', :'a5c', pg_temp.hoy() + 1)
  -> 'estudiante' ->> 'id' as futuro \gset
select api.estudiante_registrar(gen_random_uuid(), 'HOY', 'Luis', '2011-01-01', 'DNI', '34343434', :'a5a', make_date(:y, 1, 2))
  -> 'estudiante' ->> 'id' as presente \gset
select api.estudiante_cambiar_aula(gen_random_uuid(), :'presente', :'a5c', pg_temp.hoy() + 1, 'Reubicación') -> 'estudiante' ->> 'id' as _x \gset

select api.estudiante_obtener(:'futuro') as ficha \gset
select is((:'ficha'::jsonb) -> 'aula', 'null'::jsonb, 'hoy todavía no tiene aula vigente');
select is((:'ficha'::jsonb) -> 'proxima_aula' ->> 'nombre', '5.º C', 'pero muestra su próxima aula');
select is((:'ficha'::jsonb) -> 'proxima_aula' ->> 'desde', (pg_temp.hoy() + 1)::text, '…y desde cuándo');
select is(api.estudiante_obtener(:'presente') -> 'proxima_aula', 'null'::jsonb,
  'con aula vigente no se anuncia la siguiente (el historial está en la ficha)');
select is(((api.estudiantes_buscar(p_aula_id => :'a5c')) ->> 'total')::int, 2,
  'el filtro por aula incluye a quienes empiezan después');
select is(((api.estudiantes_buscar(p_aula_id => :'a5a')) ->> 'total')::int, 1,
  'y a quien sigue vigente en su aula actual');

select * from finish();
rollback;
