-- Personal: cancelar y reenviar invitaciones, y lista por rol (F13a; N-171, N-172, N-174).
begin;
create extension if not exists pgtap with schema extensions;
\ir ../ayudantes/autenticacion.psql
select plan(23);

select pg_temp.crear_personal('admin@prueba.local', array['ADMIN']) as admin \gset
select pg_temp.crear_sesion(:'admin') as s_admin \gset
select pg_temp.crear_personal('aux@prueba.local', array['AUXILIAR']) as aux \gset
select pg_temp.crear_sesion(:'aux') as s_aux \gset
select pg_temp.crear_personal('mixta@prueba.local', array['AUXILIAR', 'DOCENTE']) as mixta \gset

create function pg_temp.hoy() returns date language sql security definer set search_path = '' as $$ select app.fecha_escolar(); $$;
-- Una persona invitada que todavía no activó su cuenta (correo sin confirmar).
create function pg_temp.pendiente(p_correo text, p_rol text) returns uuid language plpgsql as $$
declare v uuid := pg_temp.crear_personal(p_correo, array[p_rol]);
begin
  update auth.users set email_confirmed_at = null, last_sign_in_at = null where id = v;
  return v;
end; $$;
create function pg_temp.existe(p uuid) returns text language sql security definer set search_path = '' as $$
  select (select count(*) from app.cuenta where id = p) || '/' || (select count(*) from auth.users where id = p)
         || '/' || (select count(*) from app.cuenta_rol where cuenta_id = p)
         || '/' || (select count(*) from app.asignacion_docente where cuenta_id = p); $$;

select pg_temp.pendiente('docente.mal@prueba.local', 'DOCENTE') as pend \gset
select pg_temp.pendiente('otro.pendiente@prueba.local', 'AUXILIAR') as pend2 \gset

-- El docente pendiente ya tenía un aula asignada.
select pg_temp.actuar_como(:'admin', :'s_admin');
select extract(year from pg_temp.hoy())::int as y \gset
select api.anio_crear(gen_random_uuid(), :y, make_date(:y, 1, 2), make_date(:y, 12, 30)) ->> 'id' as anio \gset
select api.anio_activar(gen_random_uuid(), :'anio');
select api.aula_crear(gen_random_uuid(), :'anio', 1, 'A') ->> 'id' as a1a \gset
select api.asignacion_docente_crear(gen_random_uuid(), :'pend', :'a1a', 'CURSO', null, null);
select pg_temp.actuar_como_postgres();

-- Privilegios ---------------------------------------------------------------------------------------------
select ok(has_function_privilege('authenticated', 'api.personal_invitacion_cancelar(uuid, uuid, text)', 'EXECUTE')
          and has_function_privilege('authenticated', 'api.personal_invitacion_reenviar(uuid, uuid)', 'EXECUTE')
          and not has_function_privilege('anon', 'api.personal_invitacion_cancelar(uuid, uuid, text)', 'EXECUTE'),
  'cancelar y reenviar se piden con sesión (la regla de administrador la aplica la RPC)');
select hasnt_function('api', 'personal_listar', array['text', 'text', 'integer', 'integer'],
  'la firma anterior de personal_listar ya no existe');

-- Cancelar (N-171) ----------------------------------------------------------------------------------------
select pg_temp.actuar_como(:'aux', :'s_aux');
select throws_ok(format($$ select api.personal_invitacion_cancelar(gen_random_uuid(), %L, 'Correo equivocado') $$, :'pend'),
  'PT403', null, 'solo el administrador cancela invitaciones');
select pg_temp.actuar_como(:'admin', :'s_admin');
select throws_ok(format($$ select api.personal_invitacion_cancelar(gen_random_uuid(), %L, '') $$, :'pend'),
  'PT422', null, 'cancelar exige motivo');
select throws_ok(format($$ select api.personal_invitacion_cancelar(gen_random_uuid(), %L, 'Prueba') $$, :'aux'),
  'PT409', 'La persona ya activó su cuenta: desactívala en lugar de cancelar la invitación.',
  'una cuenta ya activada no se cancela (se desactiva)');
select is(pg_temp.existe(:'pend'), '1/1/1/1', 'preparación: cuenta, usuario, rol y asignación docente');
select api.personal_invitacion_cancelar('dddddddd-0000-0000-0000-000000000001', :'pend', 'Correo mal escrito') as can \gset
select is((:'can'::jsonb) ->> 'estado', 'CANCELADA', 'la invitación pendiente se cancela');
select pg_temp.actuar_como_postgres();
select is(pg_temp.existe(:'pend'), '0/0/0/0',
  'se borran la cuenta, su usuario de inicio de sesión, sus roles y sus asignaciones docentes');
select is((select motivo from app.auditoria where accion = 'personal.cancelar_invitacion' and entidad_id = :'pend'),
  'Correo mal escrito', 'la cancelación queda en la auditoría con su motivo');
select pg_temp.actuar_como(:'admin', :'s_admin');
select is(api.personal_invitacion_cancelar('dddddddd-0000-0000-0000-000000000001', :'pend', 'Correo mal escrito'), :'can'::jsonb,
  'el reintento con la misma clave devuelve el mismo resultado');
select throws_ok($$ select api.personal_invitacion_cancelar(gen_random_uuid(), gen_random_uuid(), 'Prueba') $$,
  'PT404', null, 'una cuenta inexistente se informa');
select is(api.personal_invitacion_reservar(gen_random_uuid(), 'docente.mal@prueba.local', 'Ana', 'Ruiz', array['DOCENTE']) ->> 'estado',
  'RESERVADA', 'después de cancelar, el mismo correo se puede volver a invitar');

-- Reenviar (N-172) ----------------------------------------------------------------------------------------
select pg_temp.actuar_como(:'aux', :'s_aux');
select throws_ok(format($$ select api.personal_invitacion_reenviar(gen_random_uuid(), %L) $$, :'pend2'),
  'PT403', null, 'solo el administrador reenvía invitaciones');
select pg_temp.actuar_como(:'admin', :'s_admin');
select api.personal_invitacion_reenviar('dddddddd-0000-0000-0000-000000000002', :'pend2') as reenv \gset
select is((:'reenv'::jsonb) ->> 'correo', 'otro.pendiente@prueba.local', 'el reenvío devuelve el correo para que la API lo envíe');
select is(api.personal_invitacion_reenviar('dddddddd-0000-0000-0000-000000000002', :'pend2'), :'reenv'::jsonb,
  'el reintento con la misma clave no cuenta como otro reenvío');
select throws_ok(format($$ select api.personal_invitacion_reenviar(gen_random_uuid(), %L) $$, :'pend2'),
  'PT409', 'La invitación se reenvió hace menos de un minuto. Espera un momento.',
  'otro reenvío dentro del minuto se rechaza');
select pg_temp.actuar_como_postgres();
-- La auditoría no admite cambios; solo dentro de esta transacción de prueba se simula que pasó el minuto.
alter table app.auditoria disable trigger auditoria_sin_update_delete;
update app.auditoria set ocurrido_en = ocurrido_en - interval '2 minutes'
 where accion = 'personal.reenviar_invitacion' and entidad_id = :'pend2';
alter table app.auditoria enable trigger auditoria_sin_update_delete;
select pg_temp.actuar_como(:'admin', :'s_admin');
select lives_ok(format($$ select api.personal_invitacion_reenviar(gen_random_uuid(), %L) $$, :'pend2'),
  'pasado el minuto se puede reenviar otra vez');
select throws_ok(format($$ select api.personal_invitacion_reenviar(gen_random_uuid(), %L) $$, :'aux'),
  'PT409', null, 'a una cuenta ya activada no se le reenvía la invitación');
select pg_temp.actuar_como_postgres();
select is((select count(*)::int from app.auditoria where accion = 'personal.reenviar_invitacion' and entidad_id = :'pend2'), 2,
  'cada reenvío queda en la auditoría');

-- Lista por rol (N-174) -----------------------------------------------------------------------------------
select pg_temp.actuar_como(:'admin', :'s_admin');
select api.personal_listar(null, null, 'DOCENTE', 50, 0) as docentes \gset
select is((select array_agg(f ->> 'correo' order by f ->> 'correo') from jsonb_array_elements((:'docentes'::jsonb) -> 'filas') f),
  array['mixta@prueba.local'], 'el filtro Docentes muestra solo a quienes tienen ese rol (el cancelado ya no está)');
select ok((select bool_or(f ->> 'correo' = 'mixta@prueba.local') from jsonb_array_elements(
             api.personal_listar(null, null, 'AUXILIAR', 50, 0) -> 'filas') f),
  'una persona con dos roles aparece en ambos filtros');
select is((api.personal_listar(null, null, null, 50, 0) -> 'por_rol'),
  '{"ADMIN": 1, "DOCENTE": 1, "AUXILIAR": 3}'::jsonb, 'la lista informa cuántas personas hay por rol');
select throws_ok($$ select api.personal_listar(null, null, 'DIRECTOR', 50, 0) $$, 'PT422', null, 'un rol desconocido se rechaza');
select pg_temp.actuar_como_postgres();

select * from finish();
rollback;
