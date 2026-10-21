-- Invitaciones durables (RF-ACC-04, ADR-07, Base §9.5 y §11.2; hallazgos H01 y H02).
-- Escenarios E-11 (reintento tras timeout) y E-12 (misma clave, otro contenido)
-- aplicados a la invitación.
begin;
create extension if not exists pgtap with schema extensions;
\ir ../ayudantes/autenticacion.psql
select plan(25);

select pg_temp.crear_personal('admin@prueba.local', array['ADMIN']) as admin \gset
select pg_temp.crear_sesion(:'admin') as s_admin \gset
select pg_temp.crear_personal('otra.admin@prueba.local', array['ADMIN']) as otra \gset
select pg_temp.crear_sesion(:'otra') as s_otra \gset
select pg_temp.crear_personal('aux@prueba.local', array['AUXILIAR']) as aux \gset
select pg_temp.crear_sesion(:'aux') as s_aux \gset

-- Las funciones antiguas sin estado durable ya no existen ------------------------------
select hasnt_function('api', 'personal_validar_invitacion', 'la validación sin estado ya no existe');
select hasnt_function('api', 'personal_registrar', array['uuid', 'uuid', 'text', 'text', 'text[]'],
  'el registro que recibía los datos del reintento ya no existe');

-- Reservar -----------------------------------------------------------------------------------------
select pg_temp.actuar_como(:'aux', :'s_aux');
select throws_ok(
  $$ select api.personal_invitacion_reservar('dddddddd-0000-0000-0000-000000000001', 'nueva@prueba.local', 'Ana', 'Ruiz', array['DOCENTE']) $$,
  'PT403', 'No tienes permiso para realizar esta operación.', 'un auxiliar no invita personal');

select pg_temp.actuar_como(:'admin', :'s_admin');
select throws_ok(
  $$ select api.personal_invitacion_reservar('dddddddd-0000-0000-0000-000000000001', 'no-es-correo', 'Ana', 'Ruiz', array['DOCENTE']) $$,
  'PT422', 'El correo electrónico no es válido.', 'se rechaza un correo inválido');
select throws_ok(
  $$ select api.personal_invitacion_reservar('dddddddd-0000-0000-0000-000000000001', 'AUX@prueba.local', 'Ana', 'Ruiz', array['DOCENTE']) $$,
  'PT409', 'Ya existe una cuenta con ese correo.', 'no se reserva un correo ya registrado');

select api.personal_invitacion_reservar('dddddddd-0000-0000-0000-000000000001',
  '  Nueva@Prueba.LOCAL ', ' Ana  María ', 'Ruiz', array['docente']) as reserva \gset
select is(:'reserva'::jsonb, '{"estado": "RESERVADA", "correo": "nueva@prueba.local", "usuario_id": null}'::jsonb,
  'la reserva normaliza el correo y todavía no tiene usuario');
select pg_temp.actuar_como_postgres();
select results_eq(
  $$ select nombres, roles, estado from app.invitacion_personal where operation_id = 'dddddddd-0000-0000-0000-000000000001' $$,
  $$ values ('Ana María'::text, array['DOCENTE']::text[], 'RESERVADA'::text) $$,
  'la reserva guarda los datos normalizados');

-- Reintentos de la reserva (E-11, E-12) --------------------------------------------------------
select pg_temp.actuar_como(:'admin', :'s_admin');
select is(
  api.personal_invitacion_reservar('dddddddd-0000-0000-0000-000000000001', 'nueva@prueba.local', 'Ana María', 'Ruiz', array['DOCENTE']),
  :'reserva'::jsonb,
  'repetir la reserva con el mismo contenido responde igual y no falla');
select throws_ok(
  $$ select api.personal_invitacion_reservar('dddddddd-0000-0000-0000-000000000001', 'otra@prueba.local', 'Ana María', 'Ruiz', array['DOCENTE']) $$,
  'PT409', 'El identificador de la operación ya se usó con otros datos.',
  'la misma clave con otro correo se rechaza');
select throws_ok(
  $$ select api.personal_invitacion_reservar('dddddddd-0000-0000-0000-000000000001', 'nueva@prueba.local', 'Ana María', 'Ruiz', array['ADMIN']) $$,
  'PT409', 'El identificador de la operación ya se usó con otros datos.',
  'la misma clave con otros roles se rechaza');
select pg_temp.actuar_como(:'otra', :'s_otra');
select throws_ok(
  $$ select api.personal_invitacion_reservar('dddddddd-0000-0000-0000-000000000001', 'nueva@prueba.local', 'Ana María', 'Ruiz', array['DOCENTE']) $$,
  'PT409', 'El identificador de la operación ya se usó con otros datos.',
  'otro administrador no puede reutilizar la clave');

-- Registrar: controles sobre el usuario de Auth --------------------------------------------
select throws_ok(
  format($$ select api.personal_registrar('dddddddd-0000-0000-0000-000000000001', %L) $$, :'aux'),
  'PT404', 'No existe una invitación reservada para esta operación.',
  'otro administrador no registra una invitación ajena');
select pg_temp.actuar_como(:'admin', :'s_admin');
select throws_ok(
  $$ select api.personal_registrar('dddddddd-0000-0000-0000-000000000009', gen_random_uuid()) $$,
  'PT404', 'No existe una invitación reservada para esta operación.',
  'no se registra sin reserva previa');
select throws_ok(
  $$ select api.personal_registrar('dddddddd-0000-0000-0000-000000000001', gen_random_uuid()) $$,
  'PT404', 'No existe el usuario invitado.', 'no se registra un usuario inexistente en Auth');
select throws_ok(
  format($$ select api.personal_registrar('dddddddd-0000-0000-0000-000000000001', %L) $$, :'aux'),
  'PT409', 'El usuario invitado no corresponde al correo de la invitación.',
  'no se registra un usuario de Auth con otro correo');

-- Conciliación: Auth creó al usuario pero la respuesta se perdió -----------------------------
select pg_temp.actuar_como_postgres();
-- Un usuario con ese correo anterior a la reserva nunca se adopta (no es nuestro).
select pg_temp.crear_usuario('nueva@prueba.local') as anterior \gset
update auth.users set invited_at = now(), created_at = now() - interval '1 day' where id = :'anterior';
select pg_temp.actuar_como(:'admin', :'s_admin');
select throws_ok(
  $$ select api.personal_invitacion_reservar('dddddddd-0000-0000-0000-000000000001', 'nueva@prueba.local', 'Ana María', 'Ruiz', array['DOCENTE']) $$,
  'PT409', 'Ya existe una cuenta con ese correo.',
  'un usuario de Auth anterior a la reserva no se adopta');
select pg_temp.actuar_como_postgres();
delete from auth.users where id = :'anterior';

-- El invitado por Auth después de la reserva sí se concilia.
select pg_temp.crear_usuario('nueva@prueba.local') as invitada \gset
update auth.users set invited_at = now() where id = :'invitada';
select pg_temp.actuar_como(:'admin', :'s_admin');
select is(
  api.personal_invitacion_reservar('dddddddd-0000-0000-0000-000000000001', 'nueva@prueba.local', 'Ana María', 'Ruiz', array['DOCENTE']) ->> 'usuario_id',
  :'invitada',
  'al reintentar, la reserva devuelve el usuario que Auth ya creó');

-- Registrar --------------------------------------------------------------------------------------------
select throws_ok(
  $$ select api.personal_registrar('dddddddd-0000-0000-0000-000000000001', gen_random_uuid()) $$,
  'PT409', 'La invitación ya está asociada a otro usuario.',
  'la invitación conciliada no acepta otro usuario');
select api.personal_registrar('dddddddd-0000-0000-0000-000000000001', :'invitada') as registro \gset
select is(
  (:'registro'::jsonb) - 'creada_en' - 'ultimo_ingreso',
  jsonb_build_object('id', :'invitada', 'nombres', 'Ana María', 'apellidos', 'Ruiz',
    'correo', 'nueva@prueba.local', 'roles', '["DOCENTE"]'::jsonb, 'estado', 'ACTIVA',
    'activacion_pendiente', false),
  'la cuenta se crea con los datos guardados en la reserva');
select is(
  api.personal_registrar('dddddddd-0000-0000-0000-000000000001', :'invitada'),
  :'registro'::jsonb,
  'repetir el registro devuelve el mismo resultado');
select is(
  api.personal_invitacion_reservar('dddddddd-0000-0000-0000-000000000001', 'nueva@prueba.local', 'Ana María', 'Ruiz', array['DOCENTE']),
  jsonb_build_object('estado', 'CONFIRMADA', 'personal', :'registro'::jsonb),
  'reservar de nuevo una invitación confirmada devuelve su resultado (reintento tras timeout)');
select throws_ok(
  $$ select api.personal_invitacion_reservar('dddddddd-0000-0000-0000-000000000001', 'nueva@prueba.local', 'Otra', 'Ruiz', array['DOCENTE']) $$,
  'PT409', 'El identificador de la operación ya se usó con otros datos.',
  'tras confirmar, la misma clave con otros nombres también se rechaza');
select pg_temp.actuar_como_postgres();
select results_eq(
  $$ select estado, usuario_id from app.invitacion_personal where operation_id = 'dddddddd-0000-0000-0000-000000000001' $$,
  format($$ values ('CONFIRMADA'::text, %L::uuid) $$, :'invitada'),
  'la invitación queda confirmada con su usuario');
select is(
  (select count(*)::int from app.auditoria where accion = 'personal.registrar' and entidad_id = :'invitada'),
  1,
  'el registro queda auditado una sola vez');
select ok(not has_table_privilege('authenticated', 'app.invitacion_personal', 'SELECT'),
  'authenticated no lee las invitaciones directamente');

select * from finish();
rollback;
