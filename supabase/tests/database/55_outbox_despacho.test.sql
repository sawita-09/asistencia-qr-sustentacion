-- Outbox: contrato de despacho (reclamar y registrar), elegibilidad al reclamar, reintentos y limpieza
-- (RF-NOT-02, §9.6, N-08, N-149, N-151, N-152, N-155).
begin;
create extension if not exists pgtap with schema extensions;
\ir ../ayudantes/autenticacion.psql
select plan(40);

select pg_temp.crear_personal('admin@prueba.local', array['ADMIN']) as admin \gset
select pg_temp.crear_sesion(:'admin') as s_admin \gset
select pg_temp.crear_personal('aux@prueba.local', array['AUXILIAR']) as aux \gset
select pg_temp.crear_sesion(:'aux') as s_aux \gset

create function pg_temp.hoy() returns date language sql security definer set search_path = '' as $$ select app.fecha_escolar(); $$;
create function pg_temp.familia(p_correo text, p_estudiante uuid) returns uuid language plpgsql as $$
declare v uuid := pg_temp.crear_usuario(p_correo); v_personal uuid;
begin
  insert into app.cuenta (id, tipo, nombres, apellidos) values (v, 'FAMILIA', 'Rosa', 'Prueba');
  insert into app.apoderado values (v, 'DNI', '41234567', '987654321', (app.aviso_privacidad_vigente()).version, now());
  select id into v_personal from app.cuenta where tipo = 'PERSONAL' limit 1;
  insert into app.vinculo_apoderado (apoderado_id, estudiante_id, parentesco, identificado_con, grado, seccion, aula_id,
                                     estado, aprobado_por, aprobado_en, verificacion, resuelto_por, resuelto_en)
  values (v, p_estudiante, 'MADRE', 'DNI', 1, 'A', (select id from app.aula limit 1), 'APROBADO',
          v_personal, now(), 'PRESENCIAL', v_personal, now());
  insert into app.suscripcion (apoderado_id, destino) values (v, jsonb_build_object('endpoint', 'https://fcm.googleapis.com/fcm/send/' || v));
  return v;
end; $$;
-- Un aviso de clasificación del estudiante (la generación se prueba en 54).
create function pg_temp.aviso(p uuid) returns uuid language sql as $$
  select app.outbox_encolar(p, app.fecha_escolar(), 'CLASIFICACION', false, null, '{"clasificacion": "FALTA"}', null); $$;
create function pg_temp.reclamar(p_limite int default 50) returns jsonb language plpgsql as $$
declare r jsonb;
begin
  execute 'set local role service_role';
  r := api.outbox_reclamar(p_limite);
  execute 'reset role';
  return r;
end; $$;
create function pg_temp.registrar(p_entrega uuid, p_intento int, p_resultado text, p_error text default null) returns jsonb language plpgsql as $$
declare r jsonb;
begin
  execute 'set local role service_role';
  r := api.entrega_registrar(p_entrega, p_intento, p_resultado, p_error);
  execute 'reset role';
  return r;
end; $$;
create function pg_temp.entrega(p_outbox uuid, p_n int default 1) returns app.entrega language sql as $$
  select * from app.entrega where outbox_id = p_outbox order by id offset p_n - 1 limit 1; $$;
-- Adelanta el reloj de una entrega: ya está disponible y su reclamo venció.
create function pg_temp.adelantar(p_entrega uuid) returns void language sql as $$
  update app.entrega set disponible_desde = clock_timestamp() - interval '1 second',
         reclamada_hasta = case when estado = 'RECLAMADA' then clock_timestamp() - interval '1 second' end
   where id = p_entrega; $$;

select pg_temp.actuar_como(:'admin', :'s_admin');
select extract(year from pg_temp.hoy())::int as y \gset
select api.anio_crear(gen_random_uuid(), :y, make_date(:y, 1, 2), make_date(:y, 12, 30)) as anio_json \gset
select (:'anio_json'::jsonb) ->> 'id' as anio \gset
select ((:'anio_json'::jsonb) ->> 'inicio')::date as inicio \gset
select api.anio_activar(gen_random_uuid(), :'anio');
select api.aula_crear(gen_random_uuid(), :'anio', 1, 'A') ->> 'id' as a1a \gset
select pg_temp.actuar_como(:'aux', :'s_aux');
select api.estudiante_registrar(gen_random_uuid(), 'Quispe', 'Ana', '2012-05-01', 'DNI', '70000001', :'a1a', :'inicio') -> 'estudiante' ->> 'id' as e1 \gset
select api.estudiante_registrar(gen_random_uuid(), 'Rojas', 'Luis', '2012-06-01', 'DNI', '70000002', :'a1a', :'inicio') -> 'estudiante' ->> 'id' as e2 \gset
select pg_temp.actuar_como_postgres();
select pg_temp.familia('rosa@familia.pe', :'e1') as f1 \gset
select pg_temp.familia('juan@familia.pe', :'e1') as f2 \gset
select pg_temp.familia('luz@familia.pe', :'e2') as f3 \gset

-- Privilegios (N-155) -----------------------------------------------------------------------------------
select ok(has_function_privilege('service_role', 'api.outbox_reclamar(integer)', 'EXECUTE')
          and has_function_privilege('service_role', 'api.entrega_registrar(uuid, integer, text, text)', 'EXECUTE'),
  'service_role (la Edge Function) reclama y registra');
select ok(not has_function_privilege('authenticated', 'api.outbox_reclamar(integer)', 'EXECUTE')
          and not has_function_privilege('anon', 'api.outbox_reclamar(integer)', 'EXECUTE')
          and not has_function_privilege('authenticated', 'api.entrega_registrar(uuid, integer, text, text)', 'EXECUTE'),
  'ni un usuario con sesión ni anon pueden despachar');
select ok(not has_function_privilege('service_role', 'app.limpiar_avisos(timestamptz)', 'EXECUTE'), 'la limpieza es solo de pg_cron');
select throws_ok($$ select pg_temp.reclamar(0) $$, 'PT422', null, 'el límite va de 1 a 100');
select throws_ok($$ select pg_temp.reclamar(101) $$, 'PT422', null, 'tampoco más de 100');

-- Reclamar ----------------------------------------------------------------------------------------------
select pg_temp.aviso(:'e1') as ob1 \gset
select pg_temp.reclamar() as r1 \gset
select is(jsonb_array_length((:'r1'::jsonb) -> 'entregas'), 2, 'se reclaman las dos entregas del aviso (una por familia)');
select is((select count(*)::int from app.entrega where outbox_id = :'ob1' and estado = 'RECLAMADA' and intentos = 1
             and reclamada_hasta between clock_timestamp() + interval '119 seconds' and clock_timestamp() + interval '2 minutes'),
  2, 'quedan reclamadas por 2 minutos, primer intento (N-151)');
select is((:'r1'::jsonb) -> 'entregas' -> 0 -> 'aviso' -> 'datos', '{"clasificacion": "FALTA"}'::jsonb, 'el despachador recibe los códigos del aviso');
select ok((:'r1'::jsonb) -> 'entregas' -> 0 -> 'destino' ? 'endpoint' and (:'r1'::jsonb) -> 'entregas' -> 0 ->> 'canal' = 'WEB_PUSH'
          and ((:'r1'::jsonb) -> 'entregas' -> 0 ->> 'intento')::int = 1, 'y el canal, el destino y el número de intento');
select is(substring((:'r1'::jsonb)::text from '\m(Quispe|Rosa)\M|41234567|987654321'), null,
  'sin apellidos, nombres del apoderado, documentos ni celulares (N-153; el nombre de pila va desde F11e, N-156)');
select is(jsonb_array_length(pg_temp.reclamar() -> 'entregas'), 0, 'una entrega reclamada no se vuelve a reclamar dentro del plazo');

-- Un aviso que ya se intentó enviar no se reemplaza (N-147).
select is((app.outbox_reemplazar(:'e1', pg_temp.hoy())).reemplazados, 0, 'un aviso reclamado ya no se reemplaza');

-- Registrar el resultado ----------------------------------------------------------------------------------
select (pg_temp.entrega(:'ob1', 1)).id as en1 \gset
select (pg_temp.entrega(:'ob1', 2)).id as en2 \gset
select throws_ok(format($$ select pg_temp.registrar(%L, 2, 'ENVIADA') $$, :'en1'), 'PT409', null,
  'el número de intento debe coincidir con el reclamo');
select is(pg_temp.registrar(:'en1', 1, 'ENVIADA') ->> 'estado', 'ENVIADA', 'la entrega queda enviada');
select ok((pg_temp.entrega(:'ob1', 1)).enviada_en is not null and (pg_temp.entrega(:'ob1', 1)).reclamada_hasta is null,
  'con su instante de envío y sin reclamo');
select throws_ok(format($$ select pg_temp.registrar(%L, 1, 'ENVIADA') $$, :'en1'), 'PT409', null,
  'un resultado no se registra dos veces (deduplicación)');
select throws_ok(format($$ select pg_temp.registrar(%L, 1, 'LEIDA') $$, :'en2'), 'PT422', null,
  'no existe «leída»: enviado no significa leído (RF-NOT-02)');
select throws_ok(format($$ select pg_temp.registrar(%L, 1, 'ERROR_TEMPORAL', 'HTTP 500 en https://push') $$, :'en2'), 'PT422', null,
  'el error es un código corto, nunca el texto del servicio');
select throws_ok($$ select pg_temp.registrar(gen_random_uuid(), 1, 'ENVIADA') $$, 'PT404', null, 'una entrega inexistente se informa');

-- Reintentos: esperas de 1, 2, 4 y 8 minutos; el quinto fallo es definitivo (N-151).
select pg_temp.registrar(:'en2', 1, 'ERROR_TEMPORAL', 'http_503');
select ok((select estado = 'REINTENTO' and ultimo_error = 'http_503'
                  and disponible_desde between clock_timestamp() + interval '59 seconds' and clock_timestamp() + interval '1 minute'
             from app.entrega where id = :'en2'), 'el primer error temporal espera 1 minuto');
select is(jsonb_array_length(pg_temp.reclamar() -> 'entregas'), 0, 'durante la espera no se reclama');
create function pg_temp.fallar(p_entrega uuid) returns interval language plpgsql as $$
declare v_intento int;
begin
  perform pg_temp.adelantar(p_entrega);
  v_intento := ((pg_temp.reclamar() -> 'entregas' -> 0) ->> 'intento')::int;
  perform pg_temp.registrar(p_entrega, v_intento, 'ERROR_TEMPORAL');
  return (select date_trunc('minute', disponible_desde - clock_timestamp() + interval '1 second') from app.entrega where id = p_entrega);
end; $$;
select is(array[pg_temp.fallar(:'en2'), pg_temp.fallar(:'en2'), pg_temp.fallar(:'en2')],
  array[interval '2 minutes', interval '4 minutes', interval '8 minutes'], 'luego espera 2, 4 y 8 minutos');
select pg_temp.fallar(:'en2');
select is((select estado || '/' || intentos || '/' || ultimo_error from app.entrega where id = :'en2'), 'FALLIDA/5/error_temporal',
  'el quinto intento fallido es definitivo');
select pg_temp.adelantar(:'en2');
select is(jsonb_array_length(pg_temp.reclamar() -> 'entregas'), 0, 'una entrega fallida no se reclama más');

-- Reclamo vencido: se vuelve a reclamar (al menos una vez) ------------------------------------------------
select pg_temp.aviso(:'e2') as ob3 \gset
select (pg_temp.entrega(:'ob3')).id as en3 \gset
select pg_temp.reclamar();
select pg_temp.adelantar(:'en3');
select is(((pg_temp.reclamar() -> 'entregas' -> 0) ->> 'intento')::int, 2, 'un reclamo vencido sin resultado se vuelve a reclamar');
select throws_ok(format($$ select pg_temp.registrar(%L, 1, 'ENVIADA') $$, :'en3'), 'PT409', null,
  'el despachador atrasado no pisa el reclamo nuevo');
update app.entrega set intentos = 5 where id = :'en3';
select pg_temp.adelantar(:'en3');
select pg_temp.reclamar();
select is((select estado || '/' || ultimo_error from app.entrega where id = :'en3'), 'FALLIDA/reclamo_vencido',
  'tras el quinto reclamo vencido la entrega falla');

-- Elegibilidad al reclamar (§9.6, N-149) ------------------------------------------------------------------
select pg_temp.aviso(:'e1') as ob4 \gset
update app.vinculo_apoderado set estado = 'REVOCADO', motivo = 'Prueba', resuelto_en = now()
 where apoderado_id = :'f1' and estudiante_id = :'e1';
select is(jsonb_array_length(pg_temp.reclamar() -> 'entregas'), 1, 'con el vínculo revocado no se entrega');
select is((select string_agg(e.estado, ',' order by e.estado) from app.entrega e where e.outbox_id = :'ob4'), 'DESCARTADA,RECLAMADA',
  'su entrega se descarta y la otra familia sí recibe');
select pg_temp.aviso(:'e2') as ob5 \gset
update app.suscripcion set estado = 'BAJA' where apoderado_id = :'f3';
select pg_temp.reclamar();
select is((pg_temp.entrega(:'ob5')).estado, 'DESCARTADA', 'una suscripción dada de baja no recibe');
update app.suscripcion set estado = 'ACTIVA' where apoderado_id = :'f3';
select pg_temp.aviso(:'e2') as ob6 \gset
update app.cuenta set estado = 'INACTIVA' where id = :'f3';
select pg_temp.reclamar();
select is((pg_temp.entrega(:'ob6')).estado, 'DESCARTADA', 'una cuenta inactiva no recibe');
update app.cuenta set estado = 'ACTIVA' where id = :'f3';
select pg_temp.aviso(:'e2') as ob7 \gset
update app.outbox set creado_en = creado_en - interval '13 hours', vence_en = vence_en - interval '13 hours' where id = :'ob7';
select pg_temp.reclamar();
select is((pg_temp.entrega(:'ob7')).estado, 'VENCIDA', 'un aviso de más de 12 horas ya no se envía (N-151)');
select pg_temp.aviso(:'e2') as ob8 \gset
select app.outbox_reemplazar(:'e2', pg_temp.hoy());
select is((select string_agg(estado, ',') from app.outbox where id = :'ob8'), 'REEMPLAZADO', 'un aviso no reclamado se reemplaza');
select is(jsonb_array_length(pg_temp.reclamar() -> 'entregas'), 0, 'y su entrega ya no se reclama');

-- Suscripción rechazada por el servicio --------------------------------------------------------------------
select pg_temp.aviso(:'e2') as ob9 \gset
select pg_temp.aviso(:'e2') as ob10 \gset
select (pg_temp.reclamar(1) -> 'entregas' -> 0) as r9 \gset
select is(pg_temp.registrar(((:'r9'::jsonb) ->> 'entrega_id')::uuid, 1, 'SUSCRIPCION_CADUCADA', 'http_410') ->> 'estado', 'FALLIDA',
  'el servicio rechazó el destino: la entrega falla');
select is((select estado from app.suscripcion where apoderado_id = :'f3'), 'CADUCADA', 'la suscripción queda caducada');
select is((select count(*)::int from app.entrega e join app.suscripcion s on s.id = e.suscripcion_id
            where s.apoderado_id = :'f3' and e.estado in ('PENDIENTE', 'REINTENTO')), 0,
  'y sus otras entregas pendientes se descartan');

-- Limpieza diaria (N-152) -----------------------------------------------------------------------------------
select pg_temp.aviso(:'e1') as ob11 \gset
update app.outbox set creado_en = creado_en - interval '31 days', vence_en = vence_en - interval '31 days' where id = :'ob11';
select app.limpiar_avisos() as lim \gset
select is((select count(*)::int from app.outbox where id = :'ob11'), 0, 'los avisos de más de 30 días se borran');
select is((select count(*)::int from app.outbox where id = :'ob1'), 1, 'los recientes se conservan');
select is((select jobname from cron.job where command = 'select app.limpiar_avisos()'), 'asistencia-qr-limpieza-avisos',
  'pg_cron la ejecuta cada día');

select * from finish();
rollback;
