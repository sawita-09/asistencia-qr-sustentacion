-- El docente antes del primer día (N-216): con la nómina cargada para un año que todavía no
-- empieza, el docente ya ve a los estudiantes de las aulas que tendrá el primer día (sin datos
-- sensibles) y la tutora gestiona los carnets de su aula. Quien recibe un aula después del primer
-- día todavía no ve nada; el administrador y el auxiliar no cambian.
begin;
create extension if not exists pgtap with schema extensions;
\ir ../ayudantes/autenticacion.psql
select plan(23);

select pg_temp.crear_personal('admin@prueba.local', array['ADMIN']) as admin \gset
select pg_temp.crear_sesion(:'admin') as s_admin \gset
select pg_temp.crear_personal('aux@prueba.local', array['AUXILIAR']) as aux \gset
select pg_temp.crear_sesion(:'aux') as s_aux \gset
select pg_temp.crear_personal('tutora@prueba.local', array['DOCENTE']) as tutora \gset
select pg_temp.crear_sesion(:'tutora') as s_tutora \gset
select pg_temp.crear_personal('despues@prueba.local', array['DOCENTE']) as despues \gset
select pg_temp.crear_sesion(:'despues') as s_despues \gset
select pg_temp.crear_personal('curso@prueba.local', array['DOCENTE']) as curso \gset
select pg_temp.crear_sesion(:'curso') as s_curso \gset

create function pg_temp.hoy() returns date language sql security definer set search_path = '' as $$ select app.fecha_escolar(); $$;
create function pg_temp.h(p text) returns text
language sql as $$ select encode(sha256(convert_to(p, 'UTF8')), 'hex'); $$;
create function pg_temp.emitir(p_estudiante uuid, p_token text) returns jsonb language sql as $$
  select api.credenciales_emitir(gen_random_uuid(),
    jsonb_build_array(jsonb_build_object('estudiante_id', p_estudiante, 'token_hash', pg_temp.h(p_token))),
    false, null, repeat('0', 64)); $$;

-- Un año que empieza mañana (o el 1 de enero, si hoy es 30 o 31 de diciembre).
select pg_temp.actuar_como(:'admin', :'s_admin');
select extract(year from pg_temp.hoy() + 2)::int as y \gset
select greatest(pg_temp.hoy() + 1, make_date(:y, 1, 1)) as inicio \gset
select api.anio_crear(gen_random_uuid(), :y, :'inicio', make_date(:y, 12, 31)) ->> 'id' as anio \gset
select api.anio_activar(gen_random_uuid(), :'anio');
select api.aula_crear(gen_random_uuid(), :'anio', 5, 'A') ->> 'id' as a5a \gset
select api.aula_crear(gen_random_uuid(), :'anio', 5, 'B') ->> 'id' as a5b \gset
select api.aula_crear(gen_random_uuid(), :'anio', 5, 'C') ->> 'id' as a5c \gset
select api.asignacion_docente_crear(gen_random_uuid(), :'tutora', :'a5a', 'TUTORIA');
select api.asignacion_docente_crear(gen_random_uuid(), :'curso', :'a5a', 'CURSO');
-- Tutor que recibe el aula un día después del primer día.
select api.asignacion_docente_crear(gen_random_uuid(), :'despues', :'a5c', 'TUTORIA', :'inicio'::date + 1);
select pg_temp.actuar_como(:'aux', :'s_aux');
select api.estudiante_registrar(gen_random_uuid(), 'Quispe', 'Ana', '2010-05-01', 'DNI', '70400001', :'a5a', :'inicio') -> 'estudiante' ->> 'id' as e1 \gset
select api.estudiante_registrar(gen_random_uuid(), 'Rojas', 'Luis', '2010-06-01', 'DNI', '70400002', :'a5b', :'inicio') -> 'estudiante' ->> 'id' as e2 \gset
select api.estudiante_registrar(gen_random_uuid(), 'Salas', 'Eva', '2010-07-01', 'DNI', '70400003', :'a5c', :'inicio') -> 'estudiante' ->> 'id' as e3 \gset

-- La tutora ve a los estudiantes que tendrá el primer día ----------------------------------------------------------
select pg_temp.actuar_como(:'tutora', :'s_tutora');
select api.estudiantes_buscar() as l1 \gset
select is((:'l1'::jsonb ->> 'total')::int, 1, 'la tutora ve a la estudiante de su aula antes del primer día');
select is(:'l1'::jsonb -> 'filas' -> 0 ->> 'id', :'e1', 'es la de su aula');
select is(:'l1'::jsonb -> 'filas' -> 0 -> 'aula', 'null'::jsonb, 'que hoy todavía no tiene aula vigente');
select is((:'l1'::jsonb -> 'filas' -> 0 -> 'proxima_aula' ->> 'desde')::date, :'inicio'::date, 'con el aula y la fecha en que empieza');
select ok(not (:'l1'::jsonb -> 'filas' -> 0) ? 'fecha_nacimiento', 'sin datos sensibles');
select is(api.estudiante_obtener(:'e1') ->> 'id', :'e1', 'abre su ficha');
select throws_ok(format($$ select api.estudiante_obtener(%L) $$, :'e2'), 'PT404', 'No existe ese estudiante.',
  'un estudiante de otra aula no existe para ella');
select is((api.estudiantes_buscar(p_aula_id => :'a5b') ->> 'total')::int, 0, 'ni filtrando por otra aula');

-- Y gestiona los carnets de su aula -----------------------------------------------------------------------------------
select is(jsonb_array_length(api.credenciales_listar(:'a5a') -> 'filas'), 1, 'la tutora lista los carnets de su aula');
select is(jsonb_array_length(pg_temp.emitir(:'e1', 'T1') -> 'emitidas'), 1, 'y emite el carnet antes del primer día');
select is(jsonb_array_length(api.credencial_historial(:'e1')), 1, 've el historial del carnet');
select throws_ok(format($$ select pg_temp.emitir(%L, 'T2') $$, :'e2'), 'PT403',
  'Solo puedes gestionar los carnets de tus aulas de tutoría.', 'no emite el de otra aula');
select throws_ok(format($$ select api.credenciales_listar(%L) $$, :'a5b'), 'PT403', null, 'ni lista otra aula');
select pg_temp.actuar_como_postgres();
select is((select l.aula_id from app.lote_credencial l join app.credencial c on c.lote_id = l.id where c.estudiante_id = :'e1'),
  :'a5a'::uuid, 'el lote guarda el aula próxima');

-- El docente de curso ve a los estudiantes, pero no gestiona carnets ---------------------------------------------------
select pg_temp.actuar_como(:'curso', :'s_curso');
select is((api.estudiantes_buscar() ->> 'total')::int, 1, 'el docente de curso también ve a los del aula que tendrá');
select throws_ok(format($$ select api.credenciales_listar(%L) $$, :'a5a'), 'PT403', null, 'pero los carnets son de la tutoría');

-- Quien recibe el aula después del primer día todavía no ve nada ---------------------------------------------------------
select pg_temp.actuar_como(:'despues', :'s_despues');
select is((api.estudiantes_buscar() ->> 'total')::int, 0, 'el tutor que empieza después del primer día no ve estudiantes');
select throws_ok(format($$ select api.estudiante_obtener(%L) $$, :'e3'), 'PT404', 'No existe ese estudiante.', 'ni abre la ficha');
select throws_ok(format($$ select api.credenciales_listar(%L) $$, :'a5c'), 'PT403', null, 'ni gestiona carnets');

-- El administrador y el auxiliar, como siempre ------------------------------------------------------------------------------
select pg_temp.actuar_como(:'aux', :'s_aux');
select is((api.estudiantes_buscar() ->> 'total')::int, 3, 'el auxiliar ve a todos');
select ok((api.estudiantes_buscar() -> 'filas' -> 0) ? 'fecha_nacimiento', 'con sus datos');
select is(jsonb_array_length(pg_temp.emitir(:'e3', 'T3') -> 'emitidas'), 1, 'y emite en cualquier aula');
select is((api.estudiante_obtener(:'e2') ->> 'id'), :'e2', 'y abre cualquier ficha');

select * from finish();
rollback;
