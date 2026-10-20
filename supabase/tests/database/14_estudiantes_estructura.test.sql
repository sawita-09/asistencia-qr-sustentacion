-- Estudiantes, documentos y asignaciones: estructura y núcleo
-- (RF-EST-01, 03, 06, 07, 08 · invariantes 1 y 2 · E-05, E-06 · N-16, N-17, N-18).
begin;
create extension if not exists pgtap with schema extensions;
\ir ../ayudantes/autenticacion.psql
select plan(37);

select pg_temp.crear_personal('admin@prueba.local', array['ADMIN']) as admin \gset
select pg_temp.crear_sesion(:'admin') as s_admin \gset

create function pg_temp.hoy() returns date
language sql security definer set search_path = '' as $$ select app.fecha_escolar(); $$;

select pg_temp.actuar_como(:'admin', :'s_admin');
select api.anio_crear(gen_random_uuid(), extract(year from pg_temp.hoy())::int,
  make_date(extract(year from pg_temp.hoy())::int, 1, 2),
  make_date(extract(year from pg_temp.hoy())::int, 12, 30)) as anio_json \gset
select (:'anio_json'::jsonb) ->> 'id' as anio \gset
select ((:'anio_json'::jsonb) ->> 'inicio')::date as inicio \gset
select ((:'anio_json'::jsonb) ->> 'fin')::date as fin \gset
select api.aula_crear(gen_random_uuid(), :'anio', 1, 'A') ->> 'id' as a1a \gset
select api.aula_crear(gen_random_uuid(), :'anio', 1, 'B') ->> 'id' as a1b \gset
select pg_temp.actuar_como_postgres();

-- Estructura ---------------------------------------------------------------------------------------
select has_table('app', 'estudiante', 'existe app.estudiante');
select has_table('app', 'documento_estudiante', 'existe app.documento_estudiante');
select has_table('app', 'asignacion_estudiante', 'existe app.asignacion_estudiante');
select has_table('app', 'caso_revision', 'existe app.caso_revision');
select set_eq($$ select codigo from app.causa_termino $$,
  array['CAMBIO_AULA', 'TRASLADO_OTRA_IE', 'RETIRO', 'FALLECIMIENTO', 'FIN_DE_AÑO'],
  'catálogo de causas de término de RF-EST-07');
select is((select solo_admin from app.causa_termino where codigo = 'FALLECIMIENTO'), true,
  'FALLECIMIENTO es solo del administrador');

-- Identidad (RF-EST-01, N-01) --------------------------------------------------------------------
insert into app.estudiante (apellidos, nombres, fecha_nacimiento) values ('QUISPE ROJAS', 'Ana', '2012-05-01')
  returning id as e1, numero as n1, codigo as c1 \gset
insert into app.estudiante (apellidos, nombres, fecha_nacimiento) values ('QUISPE ROJAS', 'Ana', '2013-02-11')
  returning id as e2, numero as n2, codigo as c2 \gset
select matches(:'c1'::text, '^EST-[0-9]{6}$', 'el ID visible tiene el formato EST-000001');
select is(:'c1'::text, 'EST-' || lpad(:'n1', 6, '0'), 'el ID visible sale del número de la secuencia');
select cmp_ok(:'n2'::bigint, '>', :'n1'::bigint, 'cada estudiante recibe el siguiente número');
select throws_ok(format($$ update app.estudiante set numero = numero + 100 where id = %L $$, :'e1'),
  'La identidad del estudiante (UUID e ID visible) no se modifica.', 'el número visible no se cambia');
-- Un número consumido no se reutiliza aunque se borre la fila (la aplicación no borra estudiantes).
delete from app.estudiante where id = :'e2';
insert into app.estudiante (apellidos, nombres, fecha_nacimiento) values ('LOPEZ', 'Luis', '2012-01-01')
  returning id as e3, numero as n3 \gset
select cmp_ok(:'n3'::bigint, '>', :'n2'::bigint, 'un número ya usado nunca se reutiliza');
select is((select count(*)::int from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname in ('app', 'api') and p.proname ~ '(fusionar|unir)'), 0,
  'no existe ninguna función para fusionar estudiantes (RF-EST-05)');

-- Documentos (RF-EST-03, E-06, N-17, N-18) -----------------------------------------------------------
select is(app.normalizar_documento('DNI', ' 0123 4567 '), '01234567', 'el DNI conserva el cero inicial y quita espacios');
select is(app.normalizar_documento('CE', 'ab12345'), 'AB12345', 'CE en mayúsculas');
select throws_ok($$ select app.normalizar_documento('DNI', '1234567') $$, 'PT422', 'El DNI debe tener 8 dígitos.',
  'un DNI de 7 dígitos se rechaza');
select throws_ok($$ select app.normalizar_documento('CODIGO_ESTUDIANTE', '1234567890123A') $$, 'PT422',
  'El código de estudiante debe tener 14 dígitos.', 'el código de estudiante son 14 dígitos');
select throws_ok($$ select app.normalizar_documento('PASAPORTE', 'AB12') $$, 'PT422',
  'El CE o pasaporte debe tener de 6 a 12 letras o dígitos.', 'pasaporte de 6 a 12 caracteres');
select throws_ok($$ select app.normalizar_documento('LIBRETA', '12345678') $$, 'PT422',
  'El tipo de documento debe ser DNI, CODIGO_ESTUDIANTE, CE o PASAPORTE.', 'tipo fuera del catálogo');

insert into app.documento_estudiante (estudiante_id, tipo, numero) values (:'e1', 'CODIGO_ESTUDIANTE', '00000000000123');
insert into app.documento_estudiante (estudiante_id, tipo, numero) values (:'e1', 'DNI', '01234567') returning id as d1 \gset
select is(app.documento_principal(:'e1') ->> 'numero', '01234567', 'con código y DNI vigentes, el principal es el DNI (N-18)');
select is((select numero from app.documento_estudiante where id = :'d1'), '01234567', 'el número se guarda como texto con su cero inicial (E-06)');
select throws_ok(format($$ insert into app.documento_estudiante (estudiante_id, tipo, numero) values (%L, 'DNI', '01234567') $$, :'e3'),
  '23505', null, 'el mismo DNI vigente en otro estudiante se rechaza (E-06)');
select throws_ok(format($$ insert into app.documento_estudiante (estudiante_id, tipo, numero) values (%L, 'DNI', '76543210') $$, :'e1'),
  '23505', null, 'un solo documento vigente por tipo y estudiante');
select throws_ok(format($$ select app.exigir_documento_libre('DNI', '01234567', %L) $$, :'e3'),
  'PT409', format('Ese documento ya pertenece al estudiante %s. Revisa si es la misma persona: el sistema no une registros.', :'c1'),
  'el rechazo indica a quién pertenece, sin unir registros');
update app.documento_estudiante set estado = 'ANULADO', anulado_en = now(), motivo_anulacion = 'Digitado mal'
 where id = :'d1';
select lives_ok(format($$ insert into app.documento_estudiante (estudiante_id, tipo, numero) values (%L, 'DNI', '01234567') $$, :'e3'),
  'un número anulado por error queda en el historial y se libera');

-- Asignaciones (RF-EST-06, invariante 2, E-05) -----------------------------------------------------
insert into app.asignacion_estudiante (estudiante_id, aula_id, anio_id, vigencia, origen)
values (:'e1', :'a1a', :'anio', daterange(:'inicio', (:'inicio'::date + 40), '[)'), 'REGISTRO') returning id as as1 \gset
select throws_ok(format($$ insert into app.asignacion_estudiante (estudiante_id, aula_id, anio_id, vigencia, origen)
  values (%L, %L, %L, daterange(%L, %L, '[)'), 'CAMBIO_AULA') $$, :'e1', :'a1b', :'anio', (:'inicio'::date + 39), (:'inicio'::date + 60)),
  '23P01', null, 'dos asignaciones superpuestas se rechazan aunque sea un solo día (E-05)');
select lives_ok(format($$ insert into app.asignacion_estudiante (estudiante_id, aula_id, anio_id, vigencia, origen)
  values (%L, %L, %L, daterange(%L, %L, '[)'), 'CAMBIO_AULA') $$, :'e1', :'a1b', :'anio', (:'inicio'::date + 40), (:'fin'::date + 1)),
  'la nueva aula desde D y la anterior hasta D-1 no se superponen (E-05)');
select is((app.asignacion_en_fecha(:'e1', (:'inicio'::date + 39))).aula_id::text, :'a1a', 'el día D-1 corresponde al aula anterior');
select is((app.asignacion_en_fecha(:'e1', (:'inicio'::date + 40))).aula_id::text, :'a1b', 'el día D corresponde al aula nueva');
select throws_ok(format($$ insert into app.asignacion_estudiante (estudiante_id, aula_id, anio_id, vigencia, origen)
  values (%L, %L, %L, daterange(%L, %L, '[)'), 'REGISTRO') $$, :'e3', :'a1a', :'anio', (:'inicio'::date - 1), (:'inicio'::date + 5)),
  'PT422', 'Las fechas de la asignación deben estar dentro del año escolar.', 'la asignación no empieza antes del año');
select throws_ok(format($$ insert into app.asignacion_estudiante (estudiante_id, aula_id, anio_id, vigencia, origen)
  values (%L, %L, %L, daterange(%L, %L, '[)'), 'REGISTRO') $$, :'e3', :'a1a', gen_random_uuid(), :'inicio', (:'inicio'::date + 5)),
  '23503', null, 'el año de la asignación es el del aula (clave foránea compuesta)');

-- Inhabilitar un aula con estudiantes (RF-ORG-02) ------------------------------------------------
select pg_temp.actuar_como(:'admin', :'s_admin');
select throws_ok(format($$ select api.aula_cambiar_estado(gen_random_uuid(), %L, 'INHABILITADA', 'Prueba') $$, :'a1b'),
  'PT409', 'El aula tiene estudiantes asignados vigentes o futuros. Cámbialos de aula o termina sus asignaciones antes de inhabilitarla.',
  'no se inhabilita un aula con estudiantes vigentes o futuros');

-- Corregir las fechas del año mueve las asignaciones abiertas ---------------------------------------
select lives_ok(format($$ select api.anio_actualizar_fechas(gen_random_uuid(), %L, %L, %L, 'Ajuste de prueba') $$,
  :'anio', :'inicio', (:'fin'::date - 5)), 'el año se acorta si nada queda fuera');
select pg_temp.actuar_como_postgres();
select is((select upper(vigencia) from app.asignacion_estudiante where estudiante_id = :'e1' and aula_id = :'a1b'),
  (:'fin'::date - 4), 'la asignación abierta termina con el nuevo fin del año');
select pg_temp.actuar_como(:'admin', :'s_admin');
select throws_ok(format($$ select api.anio_actualizar_fechas(gen_random_uuid(), %L, %L, %L, 'Ajuste de prueba') $$,
  :'anio', (:'inicio'::date + 1), (:'fin'::date - 5)),
  'PT409', 'Hay asignaciones de estudiantes o docentes que quedarían fuera de las nuevas fechas. Corrígelas antes.',
  'no se mueve el inicio del año por delante de una asignación');
select pg_temp.actuar_como_postgres();

-- Caso en revisión por incorporación retroactiva (RF-EST-08, N-16) ----------------------------------
select is(app.revisar_incorporacion(:'as1'), null,
  'sin registros ni cierres en el aula, una incorporación retroactiva no abre un caso');
-- Simula F7: el aula ya tiene registros en el periodo.
create or replace function app.aula_tiene_registros_entre(p_aula_id uuid, p_desde date, p_hasta date)
returns boolean language sql stable set search_path = '' as $$ select p_aula_id is not null and p_desde <= p_hasta $$;
select pg_temp.simular_jwt(:'admin', :'s_admin');
select isnt(app.revisar_incorporacion(:'as1'), null, 'con registros en el periodo, abre un caso en revisión');
select is((select tipo || ' ' || desde || ' ' || hasta from app.caso_revision where estudiante_id = :'e1'),
  'INCORPORACION_RETROACTIVA ' || :'inicio' || ' ' || (:'inicio'::date + 39),
  'el caso cubre desde la fecha efectiva hasta el último día de esa asignación antes de hoy');

select * from finish();
rollback;
