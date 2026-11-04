-- Ingreso manual dentro del horario del día (N-202, W1, precisa RF-ASI-04).
-- Los horarios se arman alrededor de la hora actual de Lima (H): el general ya terminó (fin de
-- la salida H-1); 1.º B tiene una excepción que sigue abierta; 2.º A, una que aún no empieza
-- (apertura H+2). Requiere 00:04 ≤ H ≤ 23:54 en Lima.
begin;
create extension if not exists pgtap with schema extensions;
\ir ../ayudantes/autenticacion.psql
select plan(17);

select pg_temp.crear_personal('admin@prueba.local', array['ADMIN']) as admin \gset
select pg_temp.crear_sesion(:'admin') as s_admin \gset
select pg_temp.crear_personal('aux@prueba.local', array['AUXILIAR']) as aux \gset
select pg_temp.crear_sesion(:'aux') as s_aux \gset

create function pg_temp.registrar(p_apellido text, p_dni text, p_aula uuid, p_inicio date) returns uuid language sql as $$
  select (api.estudiante_registrar(gen_random_uuid(), p_apellido, 'Prueba', '2012-05-01', 'DNI', p_dni, p_aula, p_inicio)
          -> 'estudiante' ->> 'id')::uuid; $$;
create function pg_temp.manual(p_estudiante uuid, p_fecha date) returns jsonb language sql as $$
  select api.asistencia_ingreso_manual(gen_random_uuid(), p_estudiante, p_fecha, 'PUNTUAL'); $$;
create function pg_temp.hecho(p uuid) returns app.hecho_asistencia language sql security definer set search_path = '' as $$
  select * from app.hecho_asistencia where id = p; $$;
create function pg_temp.hm(p_base text, p_minutos int) returns time language sql as $$
  select (p_base::time + make_interval(mins => p_minutos))::time; $$;

select clock_timestamp() as ahora \gset
select app.hora_escolar(:'ahora'::timestamptz) as hh \gset
select app.fecha_escolar(:'ahora'::timestamptz) as hoy \gset
select pg_temp.actuar_como(:'admin', :'s_admin');
select extract(year from :'hoy'::date)::int as y \gset
select api.anio_crear(gen_random_uuid(), :y, make_date(:y, 1, 1), make_date(:y, 12, 31)) ->> 'id' as anio \gset
select api.anio_activar(gen_random_uuid(), :'anio');
select api.aula_crear(gen_random_uuid(), :'anio', 1, 'A') ->> 'id' as a1a \gset
select api.aula_crear(gen_random_uuid(), :'anio', 1, 'B') ->> 'id' as a1b \gset
select api.aula_crear(gen_random_uuid(), :'anio', 2, 'A') ->> 'id' as a2a \gset
select pg_temp.actuar_como_postgres();
-- General: la franja de hoy ya terminó.
insert into app.horario_version (apertura, entrada, tolerancia_minutos, limite_qr, salida_regular, fin_salida, motivo, vigente_desde)
values (pg_temp.hm(:'hh', -4), pg_temp.hm(:'hh', -4), 0, pg_temp.hm(:'hh', -3), pg_temp.hm(:'hh', -2), pg_temp.hm(:'hh', -1),
        'Prueba: el día ya terminó', :'ahora'::timestamptz - interval '2 days');
-- 1.º B: su horario de hoy sigue abierto. 2.º A: el de hoy aún no empieza.
insert into app.horario_excepcion (anio_id, fecha, alcance, aula_id, apertura, entrada, tolerancia_minutos, limite_qr,
  salida_regular, fin_salida, motivo)
values
  (:'anio', :'hoy', 'AULA', :'a1b', pg_temp.hm(:'hh', -4), pg_temp.hm(:'hh', -4), 0, pg_temp.hm(:'hh', -3), pg_temp.hm(:'hh', -2),
   case when :'hh'::time > time '23:29' then time '23:59' else pg_temp.hm(:'hh', 30) end, 'Prueba: hoy sigue abierto'),
  (:'anio', :'hoy', 'AULA', :'a2a', pg_temp.hm(:'hh', 2), pg_temp.hm(:'hh', 2), 0, pg_temp.hm(:'hh', 3), pg_temp.hm(:'hh', 4),
   pg_temp.hm(:'hh', 5), 'Prueba: hoy aún no empieza');
insert into app.calendario_excepcion (anio_id, fecha, alcance, tipo, motivo)
values (:'anio', :'hoy', 'INSTITUCION', 'JORNADA_ESPECIAL', 'Prueba'),
       (:'anio', :'hoy'::date - 1, 'INSTITUCION', 'JORNADA_ESPECIAL', 'Prueba');

select pg_temp.actuar_como(:'aux', :'s_aux');
select pg_temp.registrar('Aguilar', '75000001', :'a1a', make_date(:y, 1, 1)) as e1 \gset
select pg_temp.registrar('Benites', '75000002', :'a1a', make_date(:y, 1, 1)) as e2 \gset
select pg_temp.registrar('Cruz', '75000003', :'a1b', make_date(:y, 1, 1)) as e3 \gset
select pg_temp.registrar('Díaz', '75000004', :'a2a', make_date(:y, 1, 1)) as e4 \gset
select pg_temp.registrar('Espinoza', '75000005', :'a1a', make_date(:y, 1, 1)) as e5 \gset

-- Fuera de la franja de hoy se rechaza, con la franja del aula en el mensaje ----------------------
select throws_ok(format($$ select pg_temp.manual(%L, null) $$, :'e1'), 'PT409', null,
  'después del fin de la salida, el ingreso manual de hoy se rechaza');
select throws_like(format($$ select pg_temp.manual(%L, null) $$, :'e1'),
  '%entre las ' || to_char(pg_temp.hm(:'hh', -4), 'HH24:MI') || ' y las ' || to_char(pg_temp.hm(:'hh', -1), 'HH24:MI') || '%',
  'el mensaje dice la franja de hoy');
select throws_like(format($$ select pg_temp.manual(%L, %L) $$, :'e1', :'hoy'), '%entre las%',
  'también si se indica la fecha de hoy');
select throws_like(format($$ select pg_temp.manual(%L, null) $$, :'e4'), '%entre las%',
  'antes de la apertura de su aula también se rechaza');
select throws_like(format($$ select pg_temp.manual(%L, null) $$, :'e4'),
  '%entre las ' || to_char(pg_temp.hm(:'hh', 2), 'HH24:MI') || '%', 'con la franja de la excepción de su aula');

-- Dentro de la franja de su aula se acepta ---------------------------------------------------------
select pg_temp.manual(:'e3', null) as r3 \gset
select is((:'r3'::jsonb) ->> 'resultado', 'CONFIRMADO', 'en el horario de su aula el ingreso manual se acepta');
select is((pg_temp.hecho(((:'r3'::jsonb) -> 'hecho' ->> 'id')::uuid)).habilitacion_id, null,
  'sin habilitación, el hecho no guarda ninguna');

-- Días anteriores: contingencia a cualquier hora (RF-ASI-15) ---------------------------------------
select is((pg_temp.manual(:'e2', :'hoy'::date - 1)) ->> 'resultado', 'CONFIRMADO',
  'el ingreso de ayer se carga aunque hoy la franja ya terminó');

-- Una habilitación de ingreso con medio manual amplía la franja (RF-ORG-07) ------------------------
select pg_temp.actuar_como(:'admin', :'s_admin');
select (api.habilitacion_crear(gen_random_uuid(), 'INGRESO', 'QR', 'AULA', null, :'a1a', null,
  clock_timestamp() + interval '1 hour', 'Prueba: solo QR') ->> 'id') as h_qr \gset
select (api.habilitacion_crear(gen_random_uuid(), 'SALIDA', 'MANUAL', 'AULA', null, :'a2a', null,
  clock_timestamp() + interval '1 hour', 'Prueba: solo salida') ->> 'id') as h_salida \gset
select pg_temp.actuar_como(:'aux', :'s_aux');
select throws_like(format($$ select pg_temp.manual(%L, null) $$, :'e1'), '%entre las%',
  'una habilitación solo por QR no amplía el ingreso manual');
select throws_like(format($$ select pg_temp.manual(%L, null) $$, :'e4'), '%entre las%',
  'una habilitación de salida tampoco amplía el ingreso');
select pg_temp.actuar_como(:'admin', :'s_admin');
select (api.habilitacion_crear(gen_random_uuid(), 'INGRESO', 'MANUAL', 'AULA', null, :'a1a', null,
  clock_timestamp() + interval '1 hour', 'Prueba: actuación de la tarde') ->> 'id') as h1 \gset
select pg_temp.actuar_como(:'aux', :'s_aux');
select pg_temp.manual(:'e1', null) as r1 \gset
select is((:'r1'::jsonb) ->> 'resultado', 'CONFIRMADO', 'con una habilitación de ingreso manual se acepta');
select is((pg_temp.hecho(((:'r1'::jsonb) -> 'hecho' ->> 'id')::uuid)).habilitacion_id::text, :'h1',
  'el hecho guarda la habilitación aplicada');
select throws_like(format($$ select pg_temp.manual(%L, null) $$, :'e4'), '%entre las%',
  'la habilitación de 1.º A no abre 2.º A');

select pg_temp.actuar_como(:'admin', :'s_admin');
select (api.habilitacion_crear(gen_random_uuid(), 'INGRESO', 'AMBOS', 'GRADO', 2, null, null,
  clock_timestamp() + interval '1 hour', 'Prueba: QR y manual') ->> 'id') as h2 \gset
select pg_temp.actuar_como(:'aux', :'s_aux');
select is((pg_temp.manual(:'e4', null)) ->> 'resultado', 'CONFIRMADO', 'una habilitación «QR y manual» del grado también vale');

-- El bloqueo sigue prevaleciendo sobre la habilitación ------------------------------------------
select pg_temp.actuar_como(:'admin', :'s_admin');
select api.bloqueo_crear(gen_random_uuid(), 'INGRESO', 'MANUAL', 'AULA', null, :'a1a', null, null, 'Prueba: bloqueo');
select pg_temp.actuar_como(:'aux', :'s_aux');
select throws_ok(format($$ select pg_temp.manual(%L, null) $$, :'e5'), 'PT409',
  'Operación bloqueada por la administración: Prueba: bloqueo', 'con un bloqueo, la habilitación no basta');

-- La salida manual no cambia (N-202): después del fin de la salida se acepta con motivo -------------
select is((api.asistencia_salida_manual(gen_random_uuid(), :'e1', null, null, 'Se quedó en el taller')) -> 'hecho' ->> 'tipo',
  'SALIDA_MANUAL', 'la salida manual después del fin de la salida se sigue aceptando');

-- Nada de lo rechazado quedó registrado ------------------------------------------------------------
select pg_temp.actuar_como_postgres();
select is((select count(*)::int from app.hecho_asistencia where tipo = 'INGRESO' and fecha = :'hoy'::date), 3,
  'solo quedan los tres ingresos de hoy aceptados');

select * from finish();
rollback;
