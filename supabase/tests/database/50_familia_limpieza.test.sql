-- Familia: limpieza de cuentas sin uso (N-103) y de datos temporales del registro.
begin;
create extension if not exists pgtap with schema extensions;
\ir ../ayudantes/autenticacion.psql
select plan(14);

select pg_temp.crear_personal('admin@prueba.local', array['ADMIN']) as admin \gset
select pg_temp.crear_personal('aux@prueba.local', array['AUXILIAR']) as aux \gset

create function pg_temp.hoy() returns date language sql security definer set search_path = '' as $$ select app.fecha_escolar(); $$;
select extract(year from pg_temp.hoy())::int as y \gset
insert into app.anio_escolar (anio, inicio, fin, estado) values (:y, make_date(:y, 1, 1), make_date(:y, 12, 31), 'ACTIVO') returning id as anio \gset
insert into app.aula (anio_id, grado, seccion) values (:'anio', 1, 'A') returning id as aula \gset
insert into app.estudiante (apellidos, nombres, fecha_nacimiento) values ('Quispe', 'Ana', '2012-05-01') returning id as e1 \gset
select (app.aviso_privacidad_vigente()).version as aviso \gset

-- Familia con perfil y, opcionalmente, un vínculo en cierto estado; creada hace p_dias días.
create function pg_temp.familia(p_correo text, p_dias int, p_confirmada boolean, p_vinculo text default null) returns uuid language plpgsql as $$
declare v uuid := pg_temp.crear_usuario(p_correo);
begin
  update auth.users set created_at = now() - make_interval(days => p_dias),
         email_confirmed_at = case when p_confirmada then now() end, invited_at = now() - make_interval(days => p_dias)
   where id = v;
  insert into app.cuenta (id, tipo, nombres, apellidos, creada_en) values (v, 'FAMILIA', 'Fam', 'Prueba', now() - make_interval(days => p_dias));
  insert into app.apoderado values (v, 'DNI', '41234567', '987654321', (app.aviso_privacidad_vigente()).version, now());
  if p_vinculo is not null then
    insert into app.vinculo_apoderado (apoderado_id, estudiante_id, parentesco, identificado_con, grado, seccion, aula_id,
                                       estado, resuelto_por, resuelto_en, motivo, aprobado_por, aprobado_en, verificacion)
    select v, e.id, 'MADRE', 'DNI', 1, 'A', x.id, p_vinculo,
           case when p_vinculo <> 'PENDIENTE' then (select id from app.cuenta where tipo = 'PERSONAL' limit 1) end,
           case when p_vinculo <> 'PENDIENTE' then now() - make_interval(days => p_dias) end,
           case when p_vinculo in ('RECHAZADO', 'REVOCADO') then 'No corresponde' end,
           case when p_vinculo in ('APROBADO', 'REVOCADO') then (select id from app.cuenta where tipo = 'PERSONAL' limit 1) end,
           case when p_vinculo in ('APROBADO', 'REVOCADO') then now() - make_interval(days => p_dias) end,
           case when p_vinculo in ('APROBADO', 'REVOCADO') then 'PRESENCIAL' end
      from app.estudiante e, app.aula x limit 1;
  end if;
  return v;
end; $$;

select pg_temp.familia('sinconfirmar.vieja@familia.pe', 3, false, 'PENDIENTE') as f1 \gset
select pg_temp.familia('sinconfirmar.nueva@familia.pe', 1, false, 'PENDIENTE') as f2 \gset
select pg_temp.familia('rechazada.vieja@familia.pe', 40, true, 'RECHAZADO') as f3 \gset
select pg_temp.familia('rechazada.nueva@familia.pe', 40, true) as f4 \gset
update app.cuenta set creada_en = now() - interval '5 days' where id = :'f4';
select pg_temp.familia('pendiente.vieja@familia.pe', 40, true, 'PENDIENTE') as f5 \gset
select pg_temp.familia('aprobada.vieja@familia.pe', 40, true, 'APROBADO') as f6 \gset
-- El personal que es apoderado y no tiene vínculos nunca se borra.
insert into app.apoderado values (:'aux', 'DNI', '41112222', '912345678', :'aviso', now() - interval '60 days');
update app.cuenta set creada_en = now() - interval '60 days' where id = :'aux';
-- Usuario de Auth invitado por un registro que nunca creó la cuenta.
select pg_temp.crear_usuario('huerfano@familia.pe') as h1 \gset
update auth.users set created_at = now() - interval '3 days', email_confirmed_at = null, invited_at = now() - interval '3 days' where id = :'h1';
insert into app.registro_familia (operation_id, correo, huella, datos, creada_en)
values (gen_random_uuid(), 'huerfano@familia.pe', repeat('a', 64), '{"numero_documento": "41234567"}', now() - interval '3 days'),
       (gen_random_uuid(), 'reciente@familia.pe', repeat('b', 64), '{}', now() - interval '1 hour');
insert into app.registro_intento (huella_conexion, resultado, creado_en)
values (repeat('c', 64), 'FALLIDO', now() - interval '31 days'), (repeat('d', 64), 'FALLIDO', now() - interval '1 day');

select app.limpiar_familias() as r \gset
select is((:'r'::jsonb) ->> 'sin_confirmar', '1', 'una cuenta sin confirmar en 48 horas se borra');
select ok(not exists (select 1 from auth.users where id = :'f1') and not exists (select 1 from app.cuenta where id = :'f1'),
  '…con su usuario de Auth y su cuenta');
select ok(exists (select 1 from app.cuenta where id = :'f2'), 'una cuenta sin confirmar de un día se conserva');
select ok(not exists (select 1 from app.cuenta where id = :'f3'), 'una cuenta con su vínculo rechazado hace 30 días se borra');
select ok(exists (select 1 from app.cuenta where id = :'f4'), 'una cuenta sin vínculos de solo 5 días se conserva');
select ok(exists (select 1 from app.cuenta where id = :'f5'), 'una solicitud pendiente, aunque sea antigua, conserva la cuenta');
select ok(exists (select 1 from app.cuenta where id = :'f6'), 'un vínculo aprobado conserva la cuenta');
select ok(exists (select 1 from app.apoderado where cuenta_id = :'aux'), 'el personal que es apoderado nunca se borra');
select ok(not exists (select 1 from auth.users where id = :'h1'), 'el usuario de Auth huérfano de un registro se borra');
select is((select array_agg(correo) from app.registro_familia), array['reciente@familia.pe'],
  'los registros durables de más de 48 horas se vacían (contienen datos del formulario)');
select is((select count(*)::int from app.registro_intento), 1, 'los intentos de más de 30 días se borran');
select ok(not exists (select 1 from app.auditoria where accion = 'familia.borrar' and (coalesce(antes, '{}') || coalesce(despues, '{}'))::text ~ '41234567'),
  'la auditoría del borrado no guarda datos personales');
select is((app.limpiar_familias() ->> 'sin_vinculo'), '0', 'volver a ejecutarla no borra nada más');
select is((select schedule from cron.job where jobname = 'asistencia-qr-limpieza-familias'), '0 8 * * *',
  'pg_cron la ejecuta cada día a las 03:00 de Lima');

select * from finish();
rollback;
