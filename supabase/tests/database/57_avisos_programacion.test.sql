-- Web Push: programación del despacho con pg_cron, pg_net y Vault (N-08, N-160).
begin;
create extension if not exists pgtap with schema extensions;
select plan(11);

-- Un aviso con una entrega pendiente (sin pasar por las RPC: aquí solo importa la tarea).
create function pg_temp.instante(p_hora time) returns timestamptz language sql as $$
  select app.instante_escolar(app.fecha_escolar(), p_hora); $$;
create function pg_temp.pendiente() returns void language plpgsql as $$
declare v_cuenta uuid := gen_random_uuid(); v_est uuid; v_ob uuid; v_sus uuid;
begin
  insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at,
                          raw_app_meta_data, raw_user_meta_data)
  values (v_cuenta, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'prog@prueba.local', '',
          now(), now(), now(), '{}', '{}');
  insert into app.cuenta (id, tipo, nombres, apellidos) values (v_cuenta, 'FAMILIA', 'Rosa', 'Prueba');
  insert into app.apoderado values (v_cuenta, 'DNI', '41234567', '987654321', (app.aviso_privacidad_vigente()).version, now());
  insert into app.suscripcion (apoderado_id, destino) values (v_cuenta, '{"endpoint": "https://fcm.googleapis.com/fcm/send/x"}')
  returning id into v_sus;
  insert into app.estudiante (apellidos, nombres, fecha_nacimiento) values ('Prueba', 'Ana', '2012-05-01') returning id into v_est;
  insert into app.outbox (estudiante_id, fecha, tipo) values (v_est, app.fecha_escolar(), 'CLASIFICACION') returning id into v_ob;
  insert into app.entrega (outbox_id, suscripcion_id, disponible_desde) values (v_ob, v_sus, app.instante_escolar(app.fecha_escolar(), '00:00'));
end; $$;
create function pg_temp.cola() returns int language sql as $$
  select count(*)::int from net.http_request_queue where url = 'https://proyecto.supabase.co/functions/v1/despacho-avisos'; $$;

select is((select schedule from cron.job where jobname = 'asistencia-qr-despacho-avisos'), '* * * * *',
  'pg_cron revisa cada minuto');
select is((select command from cron.job where jobname = 'asistencia-qr-despacho-avisos'), 'select app.despacho_avisos_cron()',
  'y llama a la tarea de despacho');
select ok(not has_function_privilege('service_role', 'app.despacho_avisos_cron(timestamptz)', 'EXECUTE')
          and not has_function_privilege('authenticated', 'app.despacho_avisos_cron(timestamptz)', 'EXECUTE'),
  'nadie más que pg_cron la ejecuta');

select is(app.despacho_avisos_cron(pg_temp.instante('10:00')), 'sin_pendientes', 'sin entregas pendientes no se llama a la función');
select pg_temp.pendiente();
select is(app.despacho_avisos_cron(pg_temp.instante('10:00')), 'sin_configurar', 'sin la dirección y el token en Vault no hace nada');

select vault.create_secret('https://proyecto.supabase.co/functions/v1/despacho-avisos', 'despacho_avisos_url');
select is(app.despacho_avisos_cron(pg_temp.instante('10:00')), 'sin_configurar', 'con la dirección pero sin el token tampoco');
select vault.create_secret('token-de-prueba', 'despacho_avisos_token');
select is(array[app.despacho_avisos_cron(pg_temp.instante('05:59')), app.despacho_avisos_cron(pg_temp.instante('20:00'))],
  array['fuera_de_horario', 'fuera_de_horario'], 'antes de las 06:00 y desde las 20:00 no se envía (N-160)');
select is(pg_temp.cola(), 0, 'fuera de horario no se encola ninguna llamada');
select is(app.despacho_avisos_cron(pg_temp.instante('06:00')), 'invocada', 'a las 06:00 ya despacha');
select is(pg_temp.cola(), 1, 'la llamada queda en la cola de pg_net (asíncrona)');
select is((select headers ->> 'Authorization' from net.http_request_queue
            where url = 'https://proyecto.supabase.co/functions/v1/despacho-avisos'), 'Bearer token-de-prueba',
  'con el token compartido de Vault');

select * from finish();
rollback;
