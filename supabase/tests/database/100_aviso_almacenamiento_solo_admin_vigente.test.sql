-- El aviso del 70 % del límite (N-192) solo llega a cuentas del personal ACTIVAS con el rol ADMIN
-- vigente: no a quien se le quitó el rol (hallazgo menor de la revisión del 12-12-2026).
-- Migración 20261219100000. Datos ficticios.
begin;
create extension if not exists pgtap with schema extensions;
\ir ../ayudantes/autenticacion.psql
select plan(7);

select pg_temp.crear_personal('admin.vigente@prueba.local', array['ADMIN']) as vigente \gset
select pg_temp.crear_personal('ex.admin@prueba.local', array['ADMIN', 'AUXILIAR']) as ex_admin \gset
select pg_temp.crear_personal('readmitida@prueba.local', array['ADMIN']) as readmitida \gset
select pg_temp.crear_personal('admin.inactiva@prueba.local', array['ADMIN']) as inactiva \gset
select pg_temp.crear_personal('aux@prueba.local', array['AUXILIAR']) as aux \gset

-- Al ex administrador se le quitó el rol (sigue siendo auxiliar); a la readmitida se le quitó y se le
-- volvió a dar (dos filas ADMIN, una vigente); la inactiva conserva el rol con la cuenta desactivada.
update app.cuenta_rol set revocado_en = now() - interval '1 day', revocado_por = :'vigente'
 where cuenta_id in (:'ex_admin', :'readmitida') and rol = 'ADMIN';
insert into app.cuenta_rol (cuenta_id, rol, otorgado_por) values (:'readmitida', 'ADMIN', :'vigente');
update app.cuenta set estado = 'INACTIVA' where id = :'inactiva';
update app.almacenamiento_estado set encima = false;

create function pg_temp.avisos(p_cuenta uuid) returns int language sql as $$
  select count(*)::int from app.aviso_interno where tipo = 'ALMACENAMIENTO' and destinatario_id = p_cuenta; $$;

select is(app.avisar_almacenamiento(1) ->> 'avisados', '2', 'al superar el 70 % se avisa solo a los dos administradores vigentes');
select is(pg_temp.avisos(:'vigente'), 1, 'le llega al administrador vigente');
select is(pg_temp.avisos(:'ex_admin'), 0, 'no le llega a quien ya no es administrador');
select is(pg_temp.avisos(:'readmitida'), 1, 'a quien se le volvió a dar el rol le llega una sola vez');
select is(pg_temp.avisos(:'inactiva'), 0, 'ni a una cuenta inactiva');
select is(pg_temp.avisos(:'aux'), 0, 'ni al auxiliar');

-- Permisos: sigue siendo interna (la ejecuta pg_cron como postgres).
select ok(not has_function_privilege('authenticated', 'app.avisar_almacenamiento(bigint)', 'EXECUTE')
          and not has_function_privilege('service_role', 'app.avisar_almacenamiento(bigint)', 'EXECUTE')
          and not has_function_privilege('anon', 'app.avisar_almacenamiento(bigint)', 'EXECUTE'),
  'nadie fuera de postgres la ejecuta');

select * from finish();
rollback;
