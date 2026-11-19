-- Sesiones y autorización (RF-ACC-05, RF-ACC-07, RNF-03; escenarios E-01 y E-03).
begin;
create extension if not exists pgtap with schema extensions;
\ir ../ayudantes/autenticacion.psql
select plan(18);

select pg_temp.crear_personal('admin@prueba.local', array['ADMIN']) as admin \gset
select pg_temp.crear_sesion(:'admin') as s_admin \gset
select pg_temp.crear_personal('aux@prueba.local', array['AUXILIAR']) as aux \gset
select pg_temp.crear_sesion(:'aux') as s_aux \gset

-- Inicio de sesión ---------------------------------------------------------------
select pg_temp.actuar_como(:'admin', :'s_admin');
select is(
  (api.sesion_iniciar() ->> 'roles')::jsonb,
  '["ADMIN"]'::jsonb,
  'iniciar sesión devuelve los roles vigentes'
);
select is((api.mi_cuenta() ->> 'correo'), 'admin@prueba.local', 'mi_cuenta devuelve el correo de Auth');
select pg_temp.actuar_como_postgres();
select is(
  (select count(*)::int from app.auditoria where accion = 'sesion.inicio' and actor_id = :'admin'),
  1,
  'el inicio de sesión queda auditado'
);

-- Autorización por rol (función interna: se simula el JWT sin cambiar de rol) -------
select pg_temp.simular_jwt(:'aux', :'s_aux');
select lives_ok($$ select app.exigir_personal(null, false) $$, 'cualquier personal pasa sin restricción de rol');
select lives_ok($$ select app.exigir_personal(array['ADMIN', 'AUXILIAR']) $$,
  'el auxiliar pasa si su rol está admitido');
select throws_ok($$ select app.exigir_personal(array['ADMIN']) $$, 'PT403',
  'No tienes permiso para realizar esta operación.',
  'el auxiliar no pasa donde solo se admite ADMIN');
select pg_temp.actuar_como_postgres();

-- Inactividad de ocho horas (E-03, N-227) ------------------------------------------------
update app.sesion_actividad set ultima_actividad_humana = now() - interval '7 hours 59 minutes'
 where session_id = :'s_aux';
select pg_temp.actuar_como(:'aux', :'s_aux');
select lives_ok($$ select api.mi_cuenta() $$, 'a las 7 h 59 min sin actividad la sesión sigue vigente (una hora ya no la vence)');
select pg_temp.actuar_como_postgres();
select ok(
  (select ultima_actividad_humana < now() - interval '7 hours 58 minutes'
     from app.sesion_actividad where session_id = :'s_aux'),
  'una consulta (mi_cuenta) no renueva la actividad humana'
);

update app.sesion_actividad set ultima_actividad_humana = now() - interval '8 hours 1 minute'
 where session_id = :'s_aux';
select pg_temp.actuar_como(:'aux', :'s_aux');
select throws_ok($$ select api.mi_cuenta() $$, 'PT401',
  'La sesión venció por inactividad. Inicia sesión nuevamente.',
  'tras más de ocho horas sin actividad humana el servidor rechaza');
select throws_ok($$ select api.sesion_registrar_actividad() $$, 'PT401', null,
  'una sesión vencida no se puede revivir registrando actividad');
select pg_temp.actuar_como_postgres();

update app.sesion_actividad set ultima_actividad_humana = now() - interval '30 minutes'
 where session_id = :'s_aux';
select pg_temp.actuar_como(:'aux', :'s_aux');
select lives_ok($$ select api.sesion_registrar_actividad() $$, 'la actividad humana renueva el plazo');
select pg_temp.actuar_como_postgres();
select ok(
  (select ultima_actividad_humana = now() from app.sesion_actividad where session_id = :'s_aux'),
  'la actividad humana actualiza la marca de tiempo'
);

-- Desactivación con sesión abierta (E-01) ------------------------------------------
update app.cuenta set estado = 'INACTIVA' where id = :'aux';
select pg_temp.actuar_como(:'aux', :'s_aux');
select throws_ok($$ select api.mi_cuenta() $$, 'PT403',
  'Tu cuenta está desactivada. Comunícate con el administrador.',
  'una cuenta desactivada pierde el acceso en la siguiente solicitud');
select pg_temp.actuar_como_postgres();
update app.cuenta set estado = 'ACTIVA' where id = :'aux';

-- Cierre de sesión -------------------------------------------------------------------
select pg_temp.actuar_como(:'admin', :'s_admin');
select lives_ok($$ select api.sesion_cerrar() $$, 'se puede cerrar la sesión');
select throws_ok($$ select api.mi_cuenta() $$, 'PT401',
  'La sesión se cerró. Inicia sesión nuevamente.',
  'una sesión cerrada ya no da acceso');
select pg_temp.actuar_como_postgres();

-- Sesión eliminada en Auth (signOut) con token aún válido.
select pg_temp.crear_sesion(:'admin') as s_admin2 \gset
select pg_temp.actuar_como(:'admin', :'s_admin2');
select lives_ok($$ select api.sesion_iniciar() $$, 'una sesión nueva funciona');
select pg_temp.actuar_como_postgres();
delete from auth.sessions where id = :'s_admin2';
select pg_temp.actuar_como(:'admin', :'s_admin2');
select throws_ok($$ select api.mi_cuenta() $$, 'PT401',
  'La sesión se cerró. Inicia sesión nuevamente.',
  'si Auth elimina la sesión, el acceso se corta aunque el token no haya expirado');
select pg_temp.actuar_como_postgres();

-- Un token sin session_id se rechaza.
select set_config('request.jwt.claims', json_build_object('sub', :'admin', 'role', 'authenticated')::text, true);
select throws_ok($$ select app.exigir_sesion() $$, 'PT401',
  'La sesión no es válida. Inicia sesión nuevamente.',
  'un token sin session_id no es una sesión válida');

select * from finish();
rollback;
