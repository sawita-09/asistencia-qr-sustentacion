-- Conservación configurable de los años cerrados (RF-DAT-01, §11.4, N-224): la institución
-- elige cuántos años cerrados conserva en línea (0, 1 o 2) antes de poder limpiar un año.
begin;
create extension if not exists pgtap with schema extensions;
\ir ../ayudantes/autenticacion.psql
select plan(21);

select pg_temp.crear_personal('admin@prueba.local', array['ADMIN']) as admin \gset
select pg_temp.crear_sesion(:'admin') as s_admin \gset
select pg_temp.crear_personal('aux@prueba.local', array['AUXILIAR']) as aux \gset
select pg_temp.crear_sesion(:'aux') as s_aux \gset

create function pg_temp.n(p_sql text) returns int language plpgsql security definer set search_path = '' as $$
declare r int; begin execute p_sql into r; return r; end; $$;
create function pg_temp.politica() returns int language sql security definer set search_path = '' as $$
  select anios_cerrados_conservados::int from app.institucion; $$;

-- Tres años cerrados seguidos: 2090 (con dos posteriores), 2091 (con uno) y 2092 (con ninguno).
insert into app.anio_escolar (id, anio, inicio, fin, estado) values
  ('eeeeeeee-0000-0000-0000-000000000090', 2090, '2090-03-01', '2090-12-15', 'CERRADO'),
  ('eeeeeeee-0000-0000-0000-000000000091', 2091, '2091-03-01', '2091-12-15', 'CERRADO'),
  ('eeeeeeee-0000-0000-0000-000000000092', 2092, '2092-03-01', '2092-12-15', 'CERRADO');

select is(pg_temp.politica(), 2, 'el valor inicial conserva dos años cerrados: nada cambia hasta que se decida');
select throws_ok($$ update app.institucion set anios_cerrados_conservados = 3 $$, '23514', null, 'la tabla no admite más de dos');
select ok(not has_function_privilege('anon', 'api.conservacion_establecer(integer, text)', 'execute'), 'anon no puede cambiar la política');
select ok(not has_function_privilege('authenticated', 'app.anio_limpieza_elegibilidad(app.anio_escolar)', 'execute'), 'la elegibilidad no se expone');

-- Permisos y validaciones.
select pg_temp.actuar_como(:'aux', :'s_aux');
select throws_ok($$ select api.conservacion_establecer(1, 'Decisión de la Dirección') $$, 'PT403', null, 'el auxiliar no cambia la política');
select pg_temp.actuar_como(:'admin', :'s_admin');
select throws_ok($$ select api.conservacion_establecer(1, '') $$, 'PT422', null, 'el cambio exige motivo');
select throws_ok($$ select api.conservacion_establecer(3, 'Decisión de la Dirección') $$, 'PT422', null, 'no se aceptan más de dos años');
select throws_ok($$ select api.conservacion_establecer(-1, 'Decisión de la Dirección') $$, 'PT422', null, 'no se aceptan valores negativos');
select throws_ok($$ select api.conservacion_establecer(null, 'Decisión de la Dirección') $$, 'PT422', null, 'no se acepta un valor vacío');

-- Con dos años: solo 2090 es elegible.
select is(api.anio_limpieza_vista_previa('eeeeeeee-0000-0000-0000-000000000090') ->> 'elegible', 'true', 'con dos: el año con dos cerrados posteriores es elegible');
select is(api.anio_limpieza_vista_previa('eeeeeeee-0000-0000-0000-000000000091') ->> 'motivo_no_elegible', 'conservacion', 'con dos: el año con un cerrado posterior se conserva');

-- Con un año: 2091 pasa a ser elegible y 2092 no.
select is((api.conservacion_establecer(1, 'Decisión de la Dirección') ->> 'anios_cerrados_conservados')::int, 1, 'el administrador fija un año');
select is(api.anio_limpieza_vista_previa('eeeeeeee-0000-0000-0000-000000000091') ->> 'elegible', 'true', 'con uno: el año con un cerrado posterior es elegible');
select is(api.anio_limpieza_vista_previa('eeeeeeee-0000-0000-0000-000000000092') ->> 'requeridos', '1', 'la vista previa informa la política vigente');
select throws_ok($$ select api.anio_limpiar(gen_random_uuid(), 'eeeeeeee-0000-0000-0000-000000000092', gen_random_uuid(), 'Motivo válido') $$,
  'PT409', 'Este año todavía no se puede limpiar: la política de conservación de la institución pide más años cerrados después de él.',
  'con uno: el último año cerrado no se limpia, y el mensaje ya no habla de dos años');

-- Con cero: el último año cerrado es elegible (igual hace falta la exportación archivada).
select api.conservacion_establecer(0, 'Solo el año en curso');
select is(api.anio_limpieza_vista_previa('eeeeeeee-0000-0000-0000-000000000092') ->> 'elegible', 'true', 'con cero: un año es elegible apenas se cierra');
select throws_ok($$ select api.anio_limpiar(gen_random_uuid(), 'eeeeeeee-0000-0000-0000-000000000092', gen_random_uuid(), 'Motivo válido') $$,
  'PT409', 'Antes de limpiar hay que exportar el año y archivar la exportación.', 'con cero: la limpieza sigue exigiendo la exportación');

-- Auditoría: un registro por cambio real, con antes, después y motivo; repetir no audita.
select is(pg_temp.n($$ select count(*) from app.auditoria where accion = 'institucion.conservacion' $$), 2, 'cada cambio queda auditado');
select api.conservacion_establecer(0, 'Repetido');
select is(pg_temp.n($$ select count(*) from app.auditoria where accion = 'institucion.conservacion' $$), 2, 'repetir el mismo valor no deja auditoría');
select is(pg_temp.n($$ select count(*) from app.auditoria where accion = 'institucion.conservacion'
  and antes ->> 'anios_cerrados_conservados' = '1' and despues ->> 'anios_cerrados_conservados' = '0' and motivo = 'Solo el año en curso' $$), 1,
  'la auditoría guarda el valor anterior, el nuevo y el motivo');
select is(pg_temp.politica(), 0, 'la política queda guardada');

select * from finish();
rollback;
