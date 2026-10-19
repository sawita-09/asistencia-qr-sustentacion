-- Administración del personal (RF-ACC-01, RF-ACC-02, invariante 13).
-- La concurrencia del último administrador (E-02) se prueba aparte en
-- supabase/tests/concurrencia/ultimo_administrador.sh.
begin;
create extension if not exists pgtap with schema extensions;
\ir ../ayudantes/autenticacion.psql
select plan(34);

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

-- Validar invitación ------------------------------------------------------------------
select pg_temp.actuar_como(:'aux', :'s_aux');
select throws_ok(
  $$ select api.personal_validar_invitacion('nuevo@prueba.local', 'Ana', 'Ruiz', array['DOCENTE']) $$,
  'PT403', 'No tienes permiso para realizar esta operación.',
  'un auxiliar no puede invitar personal'
);
select pg_temp.actuar_como(:'admin', :'s_admin');
select is(
  api.personal_validar_invitacion('  Nuevo@Prueba.LOCAL ', 'Ana', 'Ruiz', array['DOCENTE']) ->> 'correo',
  'nuevo@prueba.local',
  'el correo se normaliza a minúsculas y sin espacios'
);
select throws_ok(
  $$ select api.personal_validar_invitacion('no-es-correo', 'Ana', 'Ruiz', array['DOCENTE']) $$,
  'PT422', 'El correo electrónico no es válido.', 'se rechaza un correo inválido');
select throws_ok(
  $$ select api.personal_validar_invitacion('a@b.pe', 'Ana', 'Ruiz', array[]::text[]) $$,
  'PT422', 'Asigna al menos un rol.', 'se exige al menos un rol');
select throws_ok(
  $$ select api.personal_validar_invitacion('a@b.pe', 'Ana', 'Ruiz', array['APODERADO']) $$,
  'PT422', 'Los roles válidos son ADMIN, AUXILIAR y DOCENTE.', 'se rechaza un rol inexistente');
select throws_ok(
  $$ select api.personal_validar_invitacion('a@b.pe', '   ', 'Ruiz', array['DOCENTE']) $$,
  'PT422', 'Los nombres y apellidos son obligatorios (máximo 100 caracteres).', 'se exigen nombres');
select throws_ok(
  $$ select api.personal_validar_invitacion('AUX@prueba.local', 'Ana', 'Ruiz', array['DOCENTE']) $$,
  'PT409', 'Ya existe una cuenta con ese correo.', 'no se invita un correo ya registrado');

-- Registrar al invitado -------------------------------------------------------------------
select pg_temp.actuar_como_postgres();
select pg_temp.crear_usuario('docente@prueba.local') as doc \gset
select pg_temp.actuar_como(:'admin', :'s_admin');
select api.personal_registrar('bbbbbbbb-0000-0000-0000-000000000001', :'doc',
  '  Juan   Carlos ', 'Pérez', array['docente', 'AUXILIAR', 'DOCENTE']) as registro \gset
select is((:'registro'::jsonb) ->> 'nombres', 'Juan Carlos', 'los nombres se normalizan');
select is((:'registro'::jsonb) -> 'roles', '["AUXILIAR", "DOCENTE"]'::jsonb, 'los roles se normalizan sin duplicados');
select is((:'registro'::jsonb) ->> 'estado', 'ACTIVA', 'la cuenta nace activa');
select is(
  api.personal_registrar('bbbbbbbb-0000-0000-0000-000000000001', :'doc',
    '  Juan   Carlos ', 'Pérez', array['docente', 'AUXILIAR', 'DOCENTE']),
  :'registro'::jsonb,
  'el reintento con la misma operación devuelve el mismo resultado'
);
select throws_ok(
  format($$ select api.personal_registrar(gen_random_uuid(), %L, 'Juan', 'Pérez', array['DOCENTE']) $$, :'doc'),
  'PT409', 'Ese usuario ya tiene una cuenta.', 'no se registra dos veces la misma persona');
select throws_ok(
  $$ select api.personal_registrar(gen_random_uuid(), gen_random_uuid(), 'X', 'Y', array['DOCENTE']) $$,
  'PT404', 'No existe el usuario invitado.', 'no se registra un usuario inexistente');

-- Listado ----------------------------------------------------------------------------------------
select is((api.personal_listar() ->> 'total')::int, 3, 'el listado cuenta todo el personal');
select is((api.personal_listar('juan') ->> 'total')::int, 1, 'la búsqueda filtra por nombre');
select is((api.personal_listar('PRUEBA.LOCAL') ->> 'total')::int, 3, 'la búsqueda filtra por correo sin distinguir mayúsculas');
select is((api.personal_listar('%') ->> 'total')::int, 0, 'los comodines se buscan como texto');
select is(jsonb_array_length(api.personal_listar(null, null, 2, 0) -> 'filas'), 2, 'el listado respeta el límite');
select is((api.personal_listar(null, null, 1000, 0) ->> 'limite')::int, 100, 'el límite máximo es 100');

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

-- Datos ---------------------------------------------------------------------------------------------------
select pg_temp.actuar_como(:'admin', :'s_admin');
select is(
  api.personal_actualizar_datos(gen_random_uuid(), :'doc', 'Juan Carlos', 'Pérez Díaz') ->> 'apellidos',
  'Pérez Díaz',
  'el administrador corrige apellidos'
);
select pg_temp.actuar_como_postgres();
select is(
  (select count(*)::int from app.auditoria where accion = 'personal.actualizar_datos'),
  1,
  'la corrección queda auditada'
);
select pg_temp.actuar_como(:'admin', :'s_admin');
select api.personal_actualizar_datos(gen_random_uuid(), :'doc', 'Juan Carlos', 'Pérez Díaz');
select pg_temp.actuar_como_postgres();
select is(
  (select count(*)::int from app.auditoria where accion = 'personal.actualizar_datos'),
  1,
  'guardar sin cambios no genera auditoría'
);

select * from finish();
rollback;
