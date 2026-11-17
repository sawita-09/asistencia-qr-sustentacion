-- La campana marca los avisos como leídos al abrirla: varios de una vez (N-222, RF-MES-05).
begin;
create extension if not exists pgtap with schema extensions;
\ir ../ayudantes/autenticacion.psql
select plan(17);

select pg_temp.crear_personal('admin@prueba.local', array['ADMIN']) as admin \gset
select pg_temp.crear_sesion(:'admin') as s_admin \gset
select pg_temp.crear_personal('aux@prueba.local', array['AUXILIAR']) as aux \gset
select pg_temp.crear_sesion(:'aux') as s_aux \gset
select pg_temp.crear_personal('doc@prueba.local', array['DOCENTE']) as doc \gset
select pg_temp.crear_sesion(:'doc') as s_doc \gset
select pg_temp.crear_usuario('rosa@familia.pe') as fam \gset
select pg_temp.crear_sesion(:'fam') as s_fam \gset
insert into app.cuenta (id, tipo, nombres, apellidos) values (:'fam', 'FAMILIA', 'Rosa', 'Prueba');

create function pg_temp.aviso(p_destinatario uuid, p_clave text, p_hace interval default '0') returns uuid
language sql as $$
  insert into app.aviso_interno (destinatario_id, tipo, titulo, referencia, clave, creado_en)
  values (p_destinatario, 'PRUEBA', 'Aviso ' || p_clave, '{}'::jsonb, p_clave, now() - p_hace)
  returning id; $$;
create function pg_temp.leido_en(p uuid) returns timestamptz language sql security definer set search_path = '' as $$
  select leido_en from app.aviso_interno where id = p; $$;

select pg_temp.aviso(:'admin', 'a1', '3 hours') as a1 \gset
select pg_temp.aviso(:'admin', 'a2', '2 hours') as a2 \gset
select pg_temp.aviso(:'admin', 'a3', '1 hour') as a3 \gset
select pg_temp.aviso(:'aux', 'x1') as x1 \gset
select pg_temp.aviso(:'doc', 'd1') as d1 \gset

-- Un aviso ya leído conserva su fecha de lectura -----------------------------------------------------------------------
select pg_temp.actuar_como(:'admin', :'s_admin');
select is((api.avisos_listar() ->> 'no_leidos')::int, 3, 'el administrador parte con tres avisos sin leer');
select is((api.aviso_marcar_leido(:'a1') ->> 'no_leidos')::int, 2, 'marca uno por uno, como antes');
select pg_temp.leido_en(:'a1') as cuando_a1 \gset

-- Varios de una vez: solo los propios y solo los que estaban sin leer --------------------------------------------------
select api.avisos_marcar_leidos(array[:'a1', :'a2', :'x1', gen_random_uuid()]::uuid[]) as r1 \gset
select is((:'r1'::jsonb ->> 'marcados')::int, 1, 'marca el suyo que seguía sin leer; ignora el ya leído, el ajeno y el inexistente');
select is((:'r1'::jsonb ->> 'no_leidos')::int, 1, 'y devuelve cuántos le quedan');
select is(pg_temp.leido_en(:'a1')::text, :'cuando_a1', 'el que ya estaba leído conserva su fecha');
select isnt(pg_temp.leido_en(:'a2'), null, 'el indicado queda leído');
select is(pg_temp.leido_en(:'a3'), null, 'el que no se indicó sigue sin leer');
select is(pg_temp.leido_en(:'x1'), null, 'el aviso de otra cuenta no se toca');
select is((api.avisos_marcar_leidos(array[:'a2']::uuid[]) ->> 'marcados')::int, 0, 'repetir no marca nada');
select is((api.avisos_marcar_leidos(array[]::uuid[]) ->> 'no_leidos')::int, 1, 'una lista vacía no marca nada');
select is((api.avisos_marcar_leidos(array[:'a3']::uuid[]) ->> 'no_leidos')::int, 0, 'con el último, el contador llega a cero');

-- Entradas no válidas ---------------------------------------------------------------------------------------------------
select throws_ok($$ select api.avisos_marcar_leidos(null) $$, 'PT422', 'Indica hasta 100 avisos.', 'rechaza una lista nula');
select throws_ok($$ select api.avisos_marcar_leidos(array(select gen_random_uuid() from generate_series(1, 101))) $$,
  'PT422', 'Indica hasta 100 avisos.', 'rechaza más de cien');

-- Quién puede -------------------------------------------------------------------------------------------------------------
select pg_temp.actuar_como(:'doc', :'s_doc');
select is((api.avisos_marcar_leidos(array[:'d1', :'x1']::uuid[]) ->> 'marcados')::int, 1, 'cualquier personal marca los suyos');
select pg_temp.actuar_como(:'aux', :'s_aux');
select is((api.avisos_listar() ->> 'no_leidos')::int, 1, 'el auxiliar conserva el suyo sin leer');
select pg_temp.actuar_como(:'fam', :'s_fam');
select throws_ok(format($$ select api.avisos_marcar_leidos(array[%L]::uuid[]) $$, :'x1'), 'PT403', null,
  'una cuenta de familia no puede');
select pg_temp.actuar_como_postgres();
select ok(not has_function_privilege('anon', 'api.avisos_marcar_leidos(uuid[])', 'execute'), 'sin sesión no se puede ejecutar');

select * from finish();
rollback;
