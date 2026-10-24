-- Administración del personal (RF-ACC-01, RF-ACC-02, invariante 13).
-- La invitación se prueba en 08_invitaciones_durables; la concurrencia del
-- último administrador (E-02), en supabase/tests/concurrencia/ultimo_administrador.sh.
begin;
create extension if not exists pgtap with schema extensions;
\ir ../ayudantes/autenticacion.psql
select plan(26);

-- Instalación: primer administrador -----------------------------------------------
select pg_temp.crear_usuario('Directora@Prueba.local') as admin \gset
select is(
  (app.crear_primer_administrador(:'admin', ' María ', 'Gómez') ->> 'roles')::jsonb,
  '["ADMIN"]'::jsonb,
  'se crea el primer administrador'
);
select results_eq(
  $$ select tipo_actor, actor_sistema from app.auditoria where accion = 'personal.primer_administrador' $$,
  $$ values ('SISTEMA'::text, 'instalacion:primer_administrador'::text) $$,
  'la instalación queda auditada como proceso del sistema'
);
select set_config('app.proceso_sistema', '', true);
select throws_ok(
  format($$ select app.crear_primer_administrador(%L, 'Otro', 'Admin') $$, :'admin'),
  'PT409', 'Ya existe un administrador: usa la administración del personal.',
  'no se puede usar la instalación si ya existe un administrador'
);

select pg_temp.crear_sesion(:'admin') as s_admin \gset
select pg_temp.crear_personal('aux@prueba.local', array['AUXILIAR']) as aux \gset
select pg_temp.crear_sesion(:'aux') as s_aux \gset
select pg_temp.crear_personal('docente@prueba.local', array['AUXILIAR', 'DOCENTE']) as doc \gset

-- Listado ----------------------------------------------------------------------------------------
select pg_temp.actuar_como(:'aux', :'s_aux');
select throws_ok($$ select api.personal_listar() $$, 'PT403',
  'No tienes permiso para realizar esta operación.', 'un auxiliar no lista el personal');
select pg_temp.actuar_como(:'admin', :'s_admin');
select is((api.personal_listar() ->> 'total')::int, 3, 'el listado cuenta todo el personal');
select is((api.personal_listar('docente') ->> 'total')::int, 1, 'la búsqueda filtra por correo');
select is((api.personal_listar('PRUEBA.LOCAL') ->> 'total')::int, 3, 'la búsqueda no distingue mayúsculas');
select is((api.personal_listar('%') ->> 'total')::int, 0, 'los comodines se buscan como texto');
select is(jsonb_array_length(api.personal_listar(null, null, null, 2, 0) -> 'filas'), 2, 'el listado respeta el límite');
select is((api.personal_listar(null, null, null, 1000, 0) ->> 'limite')::int, 100, 'el límite máximo es 100');

-- Cambio de estado -----------------------------------------------------------------------------
select throws_ok(
  format($$ select api.personal_cambiar_estado(gen_random_uuid(), %L, 'INACTIVA', '') $$, :'aux'),
  'PT422', 'Indica el motivo del cambio (entre 3 y 500 caracteres).', 'desactivar exige motivo');
select throws_ok(
  format($$ select api.personal_cambiar_estado(gen_random_uuid(), %L, 'INACTIVA', 'prueba') $$, :'admin'),
  'PT403', 'No puedes desactivar tu propia cuenta.', 'un administrador no se desactiva a sí mismo');
select is(
  api.personal_cambiar_estado(gen_random_uuid(), :'aux', 'INACTIVA', 'Dejó la institución') ->> 'estado',
  'INACTIVA',
  'el administrador desactiva otra cuenta'
);
select pg_temp.actuar_como(:'aux', :'s_aux');
select throws_ok($$ select api.mi_cuenta() $$, 'PT403',
  'Tu cuenta está desactivada. Comunícate con el administrador.',
  'la cuenta desactivada pierde el acceso en su siguiente solicitud');
select pg_temp.actuar_como_postgres();
select is(
  (select motivo from app.auditoria where accion = 'personal.cambiar_estado' and entidad_id = :'aux'),
  'Dejó la institución',
  'la desactivación queda auditada con su motivo'
);

-- Roles ----------------------------------------------------------------------------------------------
select pg_temp.actuar_como(:'admin', :'s_admin');
select throws_ok(
  format($$ select api.personal_actualizar_roles(gen_random_uuid(), %L, array['AUXILIAR'], 'prueba') $$, :'admin'),
  'PT403', 'No puedes quitarte el rol de administrador.', 'un administrador no se quita su propio rol');
select throws_ok(
  format($$ select api.personal_actualizar_roles(gen_random_uuid(), %L, array['ADMIN', 'AUXILIAR'], 'prueba') $$, :'admin'),
  'PT403', 'No puedes asignarte roles nuevos. Debe hacerlo otra persona administradora.',
  'un administrador no se añade roles a sí mismo (RF-ACC-02)');
select pg_temp.actuar_como_postgres();
insert into app.cuenta_rol (cuenta_id, rol) values (:'admin', 'DOCENTE');
select pg_temp.actuar_como(:'admin', :'s_admin');
select is(
  api.personal_actualizar_roles(gen_random_uuid(), :'admin', array['ADMIN'], 'Ya no dicta clases') -> 'roles',
  '["ADMIN"]'::jsonb,
  'un administrador sí puede quitarse un rol distinto de ADMIN'
);
select is(
  api.personal_actualizar_roles(gen_random_uuid(), :'doc', array['ADMIN', 'DOCENTE'], 'Nueva subdirectora') -> 'roles',
  '["ADMIN", "DOCENTE"]'::jsonb,
  'el administrador cambia los roles de otra cuenta'
);
select pg_temp.actuar_como_postgres();
select is(
  (select count(*)::int from app.cuenta_rol where cuenta_id = :'doc' and rol = 'AUXILIAR' and revocado_en is not null),
  1,
  'el rol retirado queda en el historial como revocado'
);

-- Regla del último administrador (la función que usan las RPC) --------------------------
update app.cuenta set estado = 'INACTIVA' where id in (:'admin', :'doc');
select throws_ok($$ select app.exigir_administrador_restante() $$, 'PT409',
  'Debe quedar al menos un administrador activo.',
  'se detecta cuando no queda ningún administrador activo');
update app.cuenta set estado = 'ACTIVA' where id in (:'admin', :'doc');

-- Datos (con motivo, invariante 10) -----------------------------------------------------------------
select pg_temp.actuar_como(:'admin', :'s_admin');
select throws_ok(
  format($$ select api.personal_actualizar_datos(gen_random_uuid(), %L, 'Juan Carlos', 'Pérez Díaz', '') $$, :'doc'),
  'PT422', 'Indica el motivo del cambio (entre 3 y 500 caracteres).', 'corregir datos exige motivo');
select is(
  api.personal_actualizar_datos(gen_random_uuid(), :'doc', 'Juan Carlos', 'Pérez Díaz', 'Error de tipeo en el DNI del contrato') ->> 'apellidos',
  'Pérez Díaz',
  'el administrador corrige apellidos'
);
select pg_temp.actuar_como_postgres();
select is(
  (select motivo from app.auditoria where accion = 'personal.actualizar_datos' and entidad_id = :'doc'),
  'Error de tipeo en el DNI del contrato',
  'la corrección queda auditada con su motivo'
);
select pg_temp.actuar_como(:'admin', :'s_admin');
select api.personal_actualizar_datos(gen_random_uuid(), :'doc', 'Juan Carlos', 'Pérez Díaz', 'Sin cambios');
select pg_temp.actuar_como_postgres();
select is(
  (select count(*)::int from app.auditoria where accion = 'personal.actualizar_datos' and entidad_id = :'doc'),
  1,
  'guardar sin cambios no genera auditoría'
);
select hasnt_function('api', 'personal_actualizar_datos', array['uuid', 'uuid', 'text', 'text'],
  'la versión sin motivo ya no existe');

select * from finish();
rollback;
