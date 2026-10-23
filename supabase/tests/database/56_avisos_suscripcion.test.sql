-- Web Push: activar, desactivar y consultar los avisos del dispositivo; destinos aceptados y nombre de pila
-- en el despacho (RF-NOT-01, N-156 a N-159, N-163, N-164).
begin;
create extension if not exists pgtap with schema extensions;
\ir ../ayudantes/autenticacion.psql
select plan(33);

select pg_temp.crear_personal('admin@prueba.local', array['ADMIN']) as admin \gset
select pg_temp.crear_sesion(:'admin') as s_admin \gset
select pg_temp.crear_personal('aux@prueba.local', array['AUXILIAR']) as aux \gset
select pg_temp.crear_sesion(:'aux') as s_aux \gset

create function pg_temp.hoy() returns date language sql security definer set search_path = '' as $$ select app.fecha_escolar(); $$;
create function pg_temp.familia(p_correo text) returns uuid language plpgsql as $$
declare v uuid := pg_temp.crear_usuario(p_correo);
begin
  insert into app.cuenta (id, tipo, nombres, apellidos) values (v, 'FAMILIA', 'Rosa', 'Prueba');
  insert into app.apoderado values (v, 'DNI', '41234567', '987654321', (app.aviso_privacidad_vigente()).version, now());
  return v;
end; $$;
-- Claves con el formato real de un navegador (65 y 16 bytes en base64url).
create function pg_temp.p256dh() returns text language sql as $$ select 'B' || repeat('x', 86); $$;
create function pg_temp.auth() returns text language sql as $$ select repeat('a', 22); $$;
create function pg_temp.fcm(p_n int) returns text language sql as $$ select 'https://fcm.googleapis.com/fcm/send/dispositivo-' || p_n; $$;
create function pg_temp.activar(p_endpoint text, p_op uuid default gen_random_uuid()) returns jsonb language sql as $$
  select api.familia_avisos_activar(p_op, p_endpoint, pg_temp.p256dh(), pg_temp.auth()); $$;
create function pg_temp.sus(p_endpoint text) returns text language sql security definer set search_path = '' as $$
  select coalesce(string_agg(s.estado, ',' order by s.creado_en), '') from app.suscripcion s where s.endpoint = p_endpoint; $$;
create function pg_temp.activas(p uuid) returns int language sql security definer set search_path = '' as $$
  select count(*)::int from app.suscripcion where apoderado_id = p and estado = 'ACTIVA'; $$;

select pg_temp.familia('rosa@familia.pe') as f1 \gset
select pg_temp.crear_sesion(:'f1') as s_f1 \gset
select pg_temp.familia('juan@familia.pe') as f2 \gset
select pg_temp.crear_sesion(:'f2') as s_f2 \gset

-- Privilegios ---------------------------------------------------------------------------------------------
select ok(has_function_privilege('authenticated', 'api.familia_avisos_activar(uuid, text, text, text)', 'EXECUTE')
          and has_function_privilege('authenticated', 'api.familia_avisos_desactivar(uuid, text)', 'EXECUTE')
          and has_function_privilege('authenticated', 'api.familia_avisos_estado(text)', 'EXECUTE'),
  'un usuario con sesión activa, desactiva y consulta');
select ok(not has_function_privilege('anon', 'api.familia_avisos_activar(uuid, text, text, text)', 'EXECUTE')
          and not has_function_privilege('service_role', 'api.familia_avisos_activar(uuid, text, text, text)', 'EXECUTE'),
  'ni anon ni service_role activan avisos (el actor sale del JWT, ADR-04)');
select ok(not has_table_privilege('authenticated', 'app.servicio_push', 'SELECT'), 'la lista de servicios no se expone');

-- Quién activa (N-163) ------------------------------------------------------------------------------------
select pg_temp.actuar_como(:'aux', :'s_aux');
select throws_ok(format($$ select pg_temp.activar(%L) $$, pg_temp.fcm(1)), 'PT403', 'Los avisos son para los apoderados.',
  'el personal sin perfil de apoderado no activa avisos');
select pg_temp.actuar_como_postgres();
insert into app.apoderado values (:'aux', 'DNI', '41112222', '912345678', (app.aviso_privacidad_vigente()).version, now());
select pg_temp.actuar_como(:'aux', :'s_aux');
select is(pg_temp.activar(pg_temp.fcm(90)) ->> 'activa', 'true', 'el personal que es apoderado sí (ADR-14), aunque no tenga vínculos');

-- Destinos aceptados (N-157) ------------------------------------------------------------------------------
select pg_temp.actuar_como(:'f1', :'s_f1');
select throws_ok($$ select pg_temp.activar('https://atacante.example/push/1') $$, 'PT422', null,
  'un destino que no es un servicio de avisos se rechaza');
select throws_ok($$ select pg_temp.activar('http://fcm.googleapis.com/fcm/send/1') $$, 'PT422', null, 'sin https se rechaza');
select throws_ok($$ select pg_temp.activar('https://fcm.googleapis.com.atacante.example/x') $$, 'PT422', null,
  'un host que solo empieza como el servicio se rechaza');
select throws_ok(format($$ select api.familia_avisos_activar(gen_random_uuid(), %L, 'corta', %L) $$, pg_temp.fcm(1), pg_temp.auth()),
  'PT422', null, 'una clave del navegador con formato inválido se rechaza');
select pg_temp.actuar_como_postgres();
select ok(app.destino_push_valido('https://web.push.apple.com/QGxyz')
          and app.destino_push_valido('https://updates.push.services.mozilla.com/wpush/v2/abc')
          and app.destino_push_valido('https://wns2-bl2p.notify.windows.com/w/?token=abc'),
  'se aceptan Apple, Mozilla y Windows, incluidos sus subdominios');
select pg_temp.actuar_como(:'f1', :'s_f1');

-- Activar ------------------------------------------------------------------------------------------------
select pg_temp.activar(pg_temp.fcm(1), 'cccccccc-0000-0000-0000-000000000001') as r1 \gset
select is((:'r1'::jsonb) - 'suscripcion_id', '{"activa": true, "dispositivos": 1}'::jsonb, 'el celular queda suscrito');
select is(pg_temp.activar(pg_temp.fcm(1), 'cccccccc-0000-0000-0000-000000000001'), :'r1'::jsonb,
  'el reintento con la misma clave devuelve lo mismo');
select is(api.familia_avisos_activar(gen_random_uuid(), pg_temp.fcm(1), 'B' || repeat('y', 86), repeat('b', 22)) ->> 'suscripcion_id',
  (:'r1'::jsonb) ->> 'suscripcion_id', 'activar otra vez el mismo celular no duplica');
select pg_temp.actuar_como_postgres();
select is(pg_temp.sus(pg_temp.fcm(1)), 'ACTIVA', 'una sola suscripción para ese celular');
select is((select destino ->> 'auth' from app.suscripcion where endpoint = pg_temp.fcm(1)), repeat('b', 22),
  'si el navegador renovó sus claves, se guardan las nuevas');
select is((select count(*)::int from app.auditoria where accion = 'familia.avisos_activar' and actor_id = :'f1'), 1,
  'la activación se audita una vez (N-164)');
select is((select count(*)::int from app.auditoria where accion like 'familia.avisos%'
             and coalesce(antes::text, '') || coalesce(despues::text, '') ~ '(fcm|googleapis|xxxx|aaaa)'), 0,
  'la auditoría no guarda el destino ni las claves');

-- Consultar ----------------------------------------------------------------------------------------------
select pg_temp.actuar_como(:'f1', :'s_f1');
select is(api.familia_avisos_estado(pg_temp.fcm(1)), '{"activa": true, "dispositivos": 1}'::jsonb, 'este celular recibe avisos');
select is(api.familia_avisos_estado(pg_temp.fcm(2)), '{"activa": false, "dispositivos": 1}'::jsonb,
  'otro celular no, pero se informa cuántos tiene activos');

-- Tope de 5 (N-158) ----------------------------------------------------------------------------------------
select pg_temp.activar(pg_temp.fcm(n)) from generate_series(2, 5) n;
select is(pg_temp.activar(pg_temp.fcm(6)) ->> 'dispositivos', '5', 'con el sexto celular siguen siendo 5');
select pg_temp.actuar_como_postgres();
select is(pg_temp.sus(pg_temp.fcm(1)), 'BAJA', 'se da de baja el más antiguo');
select is((select count(*)::int from app.auditoria where accion = 'familia.avisos_baja' and despues ->> 'motivo' = 'LIMITE_DISPOSITIVOS'), 1,
  'y se audita el motivo');

-- Equipo compartido ---------------------------------------------------------------------------------------
select pg_temp.actuar_como(:'f2', :'s_f2');
select is(pg_temp.activar(pg_temp.fcm(2)) ->> 'dispositivos', '1', 'otro apoderado activa en un celular ya suscrito');
select pg_temp.actuar_como_postgres();
select is(pg_temp.sus(pg_temp.fcm(2)), 'BAJA,ACTIVA', 'el celular pasa al nuevo apoderado: la suscripción anterior se da de baja');
select is(pg_temp.activas(:'f1'), 4, 'al primero le quedan 4');

-- Desactivar (N-159) --------------------------------------------------------------------------------------
select pg_temp.actuar_como(:'f1', :'s_f1');
select is(api.familia_avisos_desactivar(gen_random_uuid(), pg_temp.fcm(3)), '{"activa": false, "dispositivos": 3}'::jsonb,
  'desactivar da de baja este celular');
select is(api.familia_avisos_desactivar(gen_random_uuid(), pg_temp.fcm(3)) ->> 'activa', 'false',
  'desactivar un celular sin avisos no es error (cerrar sesión)');
select is(api.familia_avisos_desactivar(gen_random_uuid(), pg_temp.fcm(2)) ->> 'dispositivos', '3',
  'no se puede desactivar el celular de otro apoderado');
select pg_temp.actuar_como_postgres();
select is(pg_temp.sus(pg_temp.fcm(2)), 'BAJA,ACTIVA', 'la suscripción del otro apoderado sigue activa');

-- Despacho: nombre de pila y destino aceptado (N-156, N-157) -------------------------------------------------
select pg_temp.actuar_como(:'admin', :'s_admin');
select extract(year from pg_temp.hoy())::int as y \gset
select api.anio_crear(gen_random_uuid(), :y, make_date(:y, 1, 2), make_date(:y, 12, 30)) ->> 'id' as anio \gset
select api.anio_activar(gen_random_uuid(), :'anio');
select api.aula_crear(gen_random_uuid(), :'anio', 1, 'A') ->> 'id' as a1a \gset
select pg_temp.actuar_como(:'aux', :'s_aux');
select api.estudiante_registrar(gen_random_uuid(), 'Quispe Rojas', 'Ana María', '2012-05-01', 'DNI', '70000001', :'a1a',
  make_date(:y, 1, 2)) -> 'estudiante' ->> 'id' as e1 \gset
select pg_temp.actuar_como_postgres();
insert into app.vinculo_apoderado (apoderado_id, estudiante_id, parentesco, identificado_con, grado, seccion, aula_id,
                                   estado, aprobado_por, aprobado_en, verificacion, resuelto_por, resuelto_en)
values (:'f1', :'e1', 'MADRE', 'DNI', 1, 'A', :'a1a', 'APROBADO', :'admin', now(), 'PRESENCIAL', :'admin', now());
-- Un destino viejo, guardado antes de la lista de servicios: el despacho lo descarta.
insert into app.suscripcion (apoderado_id, destino) values (:'f1', '{"endpoint": "https://atacante.example/1"}');
select app.outbox_encolar(:'e1', pg_temp.hoy(), 'CLASIFICACION', false, null, '{"clasificacion": "FALTA"}', null) as ob \gset
set local role service_role;
select api.outbox_reclamar() as r \gset
reset role;
select is((:'r'::jsonb) -> 'entregas' -> 0 -> 'aviso' ->> 'nombre', 'Ana', 'el despachador recibe solo el nombre de pila (N-156)');
select is(substring(:'r' from '(Quispe|Rojas|María)'), null, 'ni apellidos ni el segundo nombre');
select is(jsonb_array_length(:'r'::jsonb -> 'entregas'), 3, 'se reclaman las 3 suscripciones activas con destino aceptado');
select is((select e.estado from app.entrega e join app.suscripcion s on s.id = e.suscripcion_id
            where s.endpoint = 'https://atacante.example/1'), 'DESCARTADA', 'un destino no aceptado se descarta al reclamar (N-157)');

select * from finish();
rollback;
