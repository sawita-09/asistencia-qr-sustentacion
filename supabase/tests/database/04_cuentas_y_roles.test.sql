-- Cuentas y roles (RF-ACC-01, RF-ACC-02, ADR-12).
begin;
create extension if not exists pgtap with schema extensions;
\ir ../ayudantes/autenticacion.psql
select plan(11);

select has_table('app', 'cuenta', 'existe app.cuenta');
select has_table('app', 'cuenta_rol', 'existe app.cuenta_rol');

-- Roles vigentes y unicidad.
select pg_temp.crear_personal('aux@prueba.local', array['AUXILIAR', 'DOCENTE']) as aux \gset
select is(app.roles_vigentes(:'aux'), array['AUXILIAR', 'DOCENTE'], 'roles vigentes ordenados');
select throws_ok(
  format($$ insert into app.cuenta_rol (cuenta_id, rol) values (%L, 'AUXILIAR') $$, :'aux'),
  '23505', null,
  'un rol vigente no se repite en la misma cuenta'
);
update app.cuenta_rol set revocado_en = now() where cuenta_id = :'aux' and rol = 'DOCENTE';
select is(app.roles_vigentes(:'aux'), array['AUXILIAR'], 'un rol revocado deja de estar vigente');
select lives_ok(
  format($$ insert into app.cuenta_rol (cuenta_id, rol) values (%L, 'DOCENTE') $$, :'aux'),
  'un rol revocado puede volver a otorgarse (queda historial)'
);
select throws_ok(
  format($$ insert into app.cuenta_rol (cuenta_id, rol) values (%L, 'APODERADO') $$, :'aux'),
  '23514', null,
  'solo existen los roles ADMIN, AUXILIAR y DOCENTE'
);

-- Las cuentas de familia no tienen roles de personal.
select pg_temp.crear_usuario('familia@prueba.local') as fam \gset
insert into app.cuenta (id, tipo, nombres, apellidos) values (:'fam', 'FAMILIA', 'Ana', 'Pérez');
select throws_ok(
  format($$ insert into app.cuenta_rol (cuenta_id, rol) values (%L, 'ADMIN') $$, :'fam'),
  'PT422', 'Solo las cuentas de personal pueden tener roles.',
  'una cuenta de familia no recibe roles de personal'
);

-- Cuenta del usuario actual.
select pg_temp.crear_usuario('sin.cuenta@prueba.local') as sin_cuenta \gset
select set_config('request.jwt.claims', json_build_object('sub', :'sin_cuenta')::text, true);
select throws_ok('select app.cuenta_actual()', 'PT403',
  'Tu usuario no tiene una cuenta habilitada en el sistema.',
  'un usuario de Auth sin cuenta no puede operar');

select set_config('request.jwt.claims', json_build_object('sub', :'aux')::text, true);
update app.cuenta set estado = 'INACTIVA' where id = :'aux';
select throws_ok('select app.cuenta_actual()', 'PT403',
  'Tu cuenta está desactivada. Comunícate con el administrador.',
  'una cuenta inactiva no puede operar');

select throws_ok(
  format($$ delete from auth.users where id = %L $$, :'aux'),
  '23503', null,
  'no se puede borrar el usuario de Auth de una cuenta (se desactiva)'
);

select * from finish();
rollback;
