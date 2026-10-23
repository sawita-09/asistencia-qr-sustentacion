-- Outbox de avisos: modelo, coherencia de estados, deduplicación y privilegios (RF-NOT-02, N-145 a N-155).
begin;
create extension if not exists pgtap with schema extensions;
\ir ../ayudantes/autenticacion.psql
select plan(24);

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

select pg_temp.crear_usuario('familia@prueba.local') as fam \gset
insert into app.cuenta (id, tipo, nombres, apellidos) values (:'fam', 'FAMILIA', 'Rosa', 'Quispe');
insert into app.apoderado values (:'fam', 'DNI', '41234567', '987654321', (app.aviso_privacidad_vigente()).version, now());

-- Estructura y privilegios ---------------------------------------------------------------------------------
select has_table('app', 'suscripcion', 'existe la suscripción (N-150)');
select has_table('app', 'outbox', 'existe el outbox');
select has_table('app', 'entrega', 'existe la entrega');
select ok((select bool_and(c.relrowsecurity) from pg_class c
            where c.oid in ('app.suscripcion'::regclass, 'app.outbox'::regclass, 'app.entrega'::regclass)),
  'las tres tablas tienen RLS');
select ok(not has_table_privilege('service_role', 'app.outbox', 'SELECT')
          and not has_table_privilege('authenticated', 'app.entrega', 'SELECT')
          and not has_table_privilege('service_role', 'app.suscripcion', 'SELECT'),
  'nadie lee las tablas directamente (solo por RPC)');

-- Suscripción ------------------------------------------------------------------------------------------------
select throws_ok(format($$ insert into app.suscripcion (apoderado_id, canal, destino) values (%L, 'SMS', '{}') $$, :'fam'),
  '23514', null, 'hoy el único canal es WEB_PUSH (ADR-10)');
select throws_ok(format($$ insert into app.suscripcion (apoderado_id, destino) values (%L, '"texto"') $$, :'fam'),
  '23514', null, 'el destino es un objeto');
select throws_ok(format($$ insert into app.suscripcion (apoderado_id, destino) values (%L, '{}') $$, :'aux'),
  '23503', null, 'solo un apoderado tiene suscripciones');
insert into app.suscripcion (apoderado_id, destino) values (:'fam', '{"endpoint": "https://push.prueba/1"}')
returning id as sus \gset
select is((select estado from app.suscripcion where id = :'sus'), 'ACTIVA', 'la suscripción nace activa');

-- Outbox -----------------------------------------------------------------------------------------------------
select throws_ok(format($$ insert into app.outbox (estudiante_id, fecha, tipo) values (%L, current_date, 'INCIDENCIA') $$, :'e1'),
  '23514', null, 'las incidencias no son un tipo de aviso (RF-NOT-03)');
select throws_ok(format($$ insert into app.outbox (estudiante_id, fecha, tipo) values (%L, current_date, 'INGRESO') $$, :'e1'),
  '23514', null, 'un aviso de hecho exige el hecho');
select throws_ok(format($$ insert into app.outbox (estudiante_id, fecha, tipo, datos) values (%L, current_date, 'CLASIFICACION', '[]') $$, :'e1'),
  '23514', null, 'los datos son un objeto');
select throws_ok(format($$ insert into app.outbox (estudiante_id, fecha, tipo, estado) values (%L, current_date, 'CLASIFICACION', 'REEMPLAZADO') $$, :'e1'),
  '23514', null, 'un aviso cerrado tiene su instante de cierre');
insert into app.outbox (estudiante_id, fecha, tipo, datos, clave)
values (:'e1', current_date, 'CLASIFICACION', '{"clasificacion": "FALTA"}', 'PRUEBA:1')
returning id as ob \gset
select ok((select vence_en - creado_en between interval '12 hours' and interval '12 hours 1 second' from app.outbox where id = :'ob'),
  'el aviso vence a las 12 horas (N-151)');
select throws_ok(format($$ insert into app.outbox (estudiante_id, fecha, tipo, clave) values (%L, current_date, 'CLASIFICACION', 'PRUEBA:1') $$, :'e1'),
  '23505', null, 'la clave deduplica los avisos');

-- Entrega ----------------------------------------------------------------------------------------------------
insert into app.entrega (outbox_id, suscripcion_id) values (:'ob', :'sus') returning id as en \gset
select is((select estado || '/' || intentos from app.entrega where id = :'en'), 'PENDIENTE/0', 'la entrega nace pendiente');
select throws_ok(format($$ insert into app.entrega (outbox_id, suscripcion_id) values (%L, %L) $$, :'ob', :'sus'),
  '23505', null, 'una sola entrega por aviso y suscripción (deduplicación)');
select throws_ok(format($$ update app.entrega set estado = 'RECLAMADA' where id = %L $$, :'en'),
  '23514', null, 'una entrega reclamada tiene plazo de reclamo');
select throws_ok(format($$ update app.entrega set estado = 'ENVIADA' where id = %L $$, :'en'),
  '23514', null, 'una entrega enviada tiene su instante de envío');
select throws_ok(format($$ update app.entrega set intentos = 6 where id = %L $$, :'en'),
  '23514', null, 'como máximo 5 intentos (N-151)');
select throws_ok(format($$ update app.entrega set ultimo_error = 'Endpoint https://push.prueba/1 rechazó' where id = %L $$, :'en'),
  '23514', null, 'el error se guarda como código corto, nunca el texto del servicio');
select lives_ok(format($$ update app.entrega set estado = 'ENVIADA', enviada_en = now(), intentos = 1 where id = %L $$, :'en'),
  'una entrega enviada válida');

-- Los avisos son derivados: borrar la cuenta de familia borra sus suscripciones y entregas.
select app.iniciar_proceso_sistema('pg_cron:limpieza_familias');
select lives_ok(format($$ select app.borrar_cuenta_familia(%L, 'Prueba') $$, :'fam'),
  'borrar la cuenta de familia no se bloquea por sus suscripciones');
select is((select count(*)::int from app.entrega where id = :'en'), 0, 'sus entregas se borran con la suscripción');

select * from finish();
rollback;
