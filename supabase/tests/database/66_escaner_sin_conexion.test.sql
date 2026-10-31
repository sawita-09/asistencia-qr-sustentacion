-- Escáner sin conexión: lecturas de la cola con la hora del dispositivo (RF-OFF-01, N-196, ADR-15).
-- El horario se arma alrededor de la hora actual de Lima (H): apertura H-10, entrada H-7,
-- límite del QR y salida regular H-4. Sin la cola, un ingreso enviado ahora (H) queda fuera de
-- ventana; con la hora del dispositivo se clasifica cuando se leyó. Requiere H ≥ 00:12 en Lima.
begin;
create extension if not exists pgtap with schema extensions;
\ir ../ayudantes/autenticacion.psql
select plan(31);

select pg_temp.crear_personal('admin@prueba.local', array['ADMIN']) as admin \gset
select pg_temp.crear_sesion(:'admin') as s_admin \gset
select pg_temp.crear_personal('aux@prueba.local', array['AUXILIAR']) as aux \gset
select pg_temp.crear_sesion(:'aux') as s_aux \gset

create function pg_temp.h(p text) returns text language sql as $$ select encode(sha256(convert_to(p, 'UTF8')), 'hex'); $$;
create function pg_temp.registrar(p_apellido text, p_dni text, p_aula uuid, p_inicio date) returns uuid language sql as $$
  select (api.estudiante_registrar(gen_random_uuid(), p_apellido, 'Prueba', '2012-05-01', 'DNI', p_dni, p_aula, p_inicio)
          -> 'estudiante' ->> 'id')::uuid; $$;
-- Lectura de la cola: misma firma de la API con la hora del dispositivo `p_min` minutos antes de ahora.
create function pg_temp.ingreso(p_token text, p_min int) returns jsonb language sql as $$
  select api.asistencia_ingreso_qr(gen_random_uuid(), p_token, clock_timestamp() - make_interval(mins => p_min)); $$;
create function pg_temp.hecho(p uuid) returns app.hecho_asistencia language sql security definer set search_path = '' as $$
  select * from app.hecho_asistencia where id = p; $$;

select clock_timestamp() as ahora \gset
select app.hora_escolar(:'ahora'::timestamptz) as hh \gset
select app.fecha_escolar(:'ahora'::timestamptz) as hoy \gset
select pg_temp.actuar_como(:'admin', :'s_admin');
select extract(year from :'hoy'::date)::int as y \gset
select api.anio_crear(gen_random_uuid(), :y, make_date(:y, 1, 2), make_date(:y, 12, 30)) ->> 'id' as anio \gset
select api.anio_activar(gen_random_uuid(), :'anio');
select api.aula_crear(gen_random_uuid(), :'anio', 1, 'A') ->> 'id' as a1a \gset
select pg_temp.actuar_como_postgres();
insert into app.horario_version (apertura, entrada, tolerancia_minutos, limite_qr, salida_regular, fin_salida, motivo, vigente_desde)
values ((:'hh'::time - interval '10 min')::time, (:'hh'::time - interval '7 min')::time, 0,
        (:'hh'::time - interval '4 min')::time, (:'hh'::time - interval '4 min')::time,
        case when :'hh'::time > time '23:29' then time '23:59' else (:'hh'::time + interval '30 min')::time end,
        'Prueba sin conexión', :'ahora'::timestamptz - interval '1 day');
insert into app.calendario_excepcion (anio_id, fecha, alcance, tipo, motivo)
values (:'anio', :'hoy', 'INSTITUCION', 'JORNADA_ESPECIAL', 'Prueba sin conexión');

select pg_temp.actuar_como(:'aux', :'s_aux');
select pg_temp.registrar('Aguilar', '74000001', :'a1a', make_date(:y, 1, 2)) as e1 \gset
select pg_temp.registrar('Benites', '74000002', :'a1a', make_date(:y, 1, 2)) as e2 \gset
select pg_temp.registrar('Cruz', '74000003', :'a1a', make_date(:y, 1, 2)) as e3 \gset
select pg_temp.registrar('Díaz', '74000004', :'a1a', make_date(:y, 1, 2)) as e4 \gset
select pg_temp.registrar('Espinoza', '74000005', :'a1a', make_date(:y, 1, 2)) as e5 \gset
select api.credenciales_emitir(gen_random_uuid(), jsonb_build_array(
  jsonb_build_object('estudiante_id', :'e1', 'token_hash', pg_temp.h('TOKENOFFE1QQQQQQQQQQQQQQQ')),
  jsonb_build_object('estudiante_id', :'e2', 'token_hash', pg_temp.h('TOKENOFFE2QQQQQQQQQQQQQQQ')),
  jsonb_build_object('estudiante_id', :'e3', 'token_hash', pg_temp.h('TOKENOFFE3QQQQQQQQQQQQQQQ')),
  jsonb_build_object('estudiante_id', :'e4', 'token_hash', pg_temp.h('TOKENOFFE4QQQQQQQQQQQQQQQ')),
  jsonb_build_object('estudiante_id', :'e5', 'token_hash', pg_temp.h('TOKENOFFE5QQQQQQQQQQQQQQQ'))), false, null, repeat('0', 64));

-- Firma: parámetro nuevo al final, con valor por defecto ---------------------------------------
select has_function('api', 'asistencia_ingreso_qr', array['uuid', 'text', 'timestamp with time zone'], 'el ingreso QR acepta la hora del dispositivo');
select hasnt_function('api', 'asistencia_ingreso_qr', array['uuid', 'text'], 'la firma anterior ya no existe');
select has_function('api', 'asistencia_salida_qr', array['uuid', 'text', 'timestamp with time zone'], 'la salida QR acepta la hora del dispositivo');
select hasnt_function('api', 'asistencia_salida_qr', array['uuid', 'text'], 'la firma anterior de la salida ya no existe');

-- Sin la cola, una lectura enviada ahora ya está fuera de ventana ----------------------------------
select throws_ok($$ select api.asistencia_ingreso_qr(gen_random_uuid(), 'TOKENOFFE1QQQQQQQQQQQQQQQ') $$, 'PT409', null,
  'sin la hora del dispositivo, la lectura tardía queda fuera de ventana');

-- Con la hora del dispositivo se clasifica cuando se leyó ---------------------------------------
select pg_temp.ingreso('TOKENOFFE1QQQQQQQQQQQQQQQ', 8) as r1 \gset
select is((:'r1'::jsonb) ->> 'resultado', 'CONFIRMADO', 'la lectura de la cola se confirma');
select is((:'r1'::jsonb) -> 'hecho' ->> 'clasificacion', 'PUNTUAL', 'leída antes de la entrada: puntual');
select is((:'r1'::jsonb) -> 'hecho' ->> 'diferido', 'true', 'el hecho queda marcado como diferido');
select isnt((:'r1'::jsonb) -> 'hecho' ->> 'hora_dispositivo', null, 'se guarda la hora del dispositivo');
select is(((:'r1'::jsonb) -> 'hecho' ->> 'hora_observada')::time(0),
  (((:'r1'::jsonb) -> 'hecho' ->> 'hora_dispositivo')::timestamptz at time zone 'America/Lima')::time(0),
  'la hora observada es la del dispositivo en Lima');
select cmp_ok(((:'r1'::jsonb) -> 'hecho' ->> 'registrada_en')::timestamptz, '>', ((:'r1'::jsonb) -> 'hecho' ->> 'hora_dispositivo')::timestamptz,
  'la hora de registro sigue siendo la del servidor');
select is((pg_temp.ingreso('TOKENOFFE2QQQQQQQQQQQQQQQ', 5)) -> 'hecho' ->> 'clasificacion', 'TARDANZA',
  'leída después de la entrada y antes del límite: tardanza');

-- Hora no creíble: futura, de otro día o antes de la apertura -------------------------------------
select throws_ok($$ select pg_temp.ingreso('TOKENOFFE3QQQQQQQQQQQQQQQ', -5) $$, 'PT422',
  'La hora del equipo no es creíble para esta lectura (otro día, en el futuro o antes de la apertura). Regístrala en Registro manual.',
  'una hora más de 2 minutos en el futuro se rechaza');
select throws_ok($$ select pg_temp.ingreso('TOKENOFFE4QQQQQQQQQQQQQQQ', 24 * 60) $$, 'PT422', null, 'una hora de otro día se rechaza');
select throws_ok($$ select pg_temp.ingreso('TOKENOFFE4QQQQQQQQQQQQQQQ', 12) $$, 'PT422', null, 'una hora antes de la apertura se rechaza');

-- El servidor sigue decidiendo duplicados y suspensiones --------------------------------------------
select is((pg_temp.ingreso('TOKENOFFE1QQQQQQQQQQQQQQQ', 6)) ->> 'resultado', 'DUPLICADO', 'una lectura repetida desde la cola es duplicado');
select api.suspension_registrar(gen_random_uuid(), :'e5', :'hoy', :'hoy', 'Acta 9', 'Prueba sin conexión');
select is((pg_temp.ingreso('TOKENOFFE5QQQQQQQQQQQQQQQ', 8)) ->> 'resultado', 'RECHAZADO', 'la suspensión rige aunque venga de la cola');

-- El reintento con la misma clave devuelve lo mismo (la hora no define la operación) ---------------
select api.asistencia_ingreso_qr('aaaaaaaa-0ff0-0000-0000-000000000004', 'TOKENOFFE4QQQQQQQQQQQQQQQ', :'ahora'::timestamptz - interval '8 min') as r4 \gset
select is(api.asistencia_ingreso_qr('aaaaaaaa-0ff0-0000-0000-000000000004', 'TOKENOFFE4QQQQQQQQQQQQQQQ', :'ahora'::timestamptz - interval '5 min'),
  :'r4'::jsonb, 'el reintento con otra hora devuelve el mismo resultado sin duplicar');
select is(api.asistencia_ingreso_qr('aaaaaaaa-0ff0-0000-0000-000000000004', 'TOKENOFFE4QQQQQQQQQQQQQQQ'),
  :'r4'::jsonb, 'y también sin hora (un primer intento en línea que no tuvo respuesta)');

-- Salida por QR desde la cola ------------------------------------------------------------------------
select api.asistencia_salida_qr(gen_random_uuid(), 'TOKENOFFE1QQQQQQQQQQQQQQQ', clock_timestamp() - interval '3 min') as s1 \gset
select is((:'s1'::jsonb) -> 'hecho' ->> 'tipo', 'SALIDA_REGULAR', 'la salida leída en la ventana es regular');
select is((:'s1'::jsonb) -> 'hecho' ->> 'diferido', 'true', 'y queda marcada como diferida');
select throws_ok($$ select api.asistencia_salida_qr(gen_random_uuid(), 'TOKENOFFE2QQQQQQQQQQQQQQQ', clock_timestamp() - interval '6 min') $$,
  'PT409', null, 'una salida leída antes de la salida regular se rechaza');
select throws_ok($$ select api.asistencia_salida_qr(gen_random_uuid(), 'TOKENOFFE2QQQQQQQQQQQQQQQ', clock_timestamp() - interval '1 day') $$,
  'PT422', null, 'una salida con hora de otro día se rechaza');
select is((api.asistencia_salida_qr(gen_random_uuid(), 'TOKENOFFE2QQQQQQQQQQQQQQQ')) -> 'hecho' ->> 'diferido', 'false',
  'una salida en línea no es diferida');

-- Lo que ven la relación diaria, el día del estudiante y la auditoría -------------------------------
select is((select count(*)::int from jsonb_path_query(api.relacion_diaria(:'hoy', :'a1a', null), '$.** ? (@.diferido == true)')), 4,
  'la relación diaria marca los tres ingresos y la salida diferidos');
select is((select count(*)::int from jsonb_array_elements(api.asistencia_dia_estudiante(:'e1', :'hoy') -> 'hechos') x where (x ->> 'diferido')::boolean), 2,
  'el día del estudiante muestra el ingreso y la salida diferidos');
select pg_temp.actuar_como_postgres();
select is((select count(*)::int from app.auditoria where accion = 'asistencia.ingreso' and (despues ->> 'diferido')::boolean), 3,
  'la auditoría guarda los ingresos diferidos con su hora del dispositivo');
select is((select count(*)::int from app.hecho_asistencia where diferido and origen <> 'QR'), 0, 'solo las lecturas QR pueden ser diferidas');
select throws_ok(format($$ insert into app.hecho_asistencia (estudiante_id, fecha, tipo, origen, hora_observada, clasificacion, actor_id,
    operation_id, asignacion_id, aula_id, diferido)
  select estudiante_id, fecha, 'PRESENCIA_CONFIRMADA', 'MANUAL', null, null, actor_id, gen_random_uuid(), asignacion_id, aula_id, true
    from app.hecho_asistencia where estudiante_id = %L limit 1 $$, :'e1'),
  '23514', null, 'un hecho diferido exige la hora del dispositivo y origen QR');
-- Un adelanto de hasta 2 minutos se tolera, pero nunca se registra una hora posterior a la del servidor.
select is(app.momento_lectura(:'ahora'::timestamptz + interval '1 min', :'ahora'::timestamptz), :'ahora'::timestamptz,
  'un minuto de adelanto se tolera y se usa la hora del servidor');
select is(app.momento_lectura(null, :'ahora'::timestamptz), :'ahora'::timestamptz, 'sin hora del dispositivo rige la del servidor');

select * from finish();
rollback;
