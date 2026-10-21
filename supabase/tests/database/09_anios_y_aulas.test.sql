-- Años escolares, grados y aulas (RF-ORG-01, RF-ORG-02, Base §7.9).
begin;
create extension if not exists pgtap with schema extensions;
\ir ../ayudantes/autenticacion.psql
select plan(30);

select pg_temp.crear_personal('admin@prueba.local', array['ADMIN']) as admin \gset
select pg_temp.crear_sesion(:'admin') as s_admin \gset
select pg_temp.crear_personal('aux@prueba.local', array['AUXILIAR']) as aux \gset
select pg_temp.crear_sesion(:'aux') as s_aux \gset

select is((select count(*)::int from app.grado), 5, 'el catálogo tiene los grados 1 a 5');

-- Crear años -----------------------------------------------------------------------------------
select pg_temp.actuar_como(:'aux', :'s_aux');
select throws_ok(
  $$ select api.anio_crear(gen_random_uuid(), 2026, '2026-03-16', '2026-12-18') $$,
  'PT403', 'No tienes permiso para realizar esta operación.', 'un auxiliar no crea años');
select pg_temp.actuar_como(:'admin', :'s_admin');
select throws_ok(
  $$ select api.anio_crear(gen_random_uuid(), 2026, '2026-12-18', '2026-03-16') $$,
  'PT422', 'La fecha de inicio debe ser anterior a la de fin.', 'inicio posterior al fin se rechaza');
select throws_ok(
  $$ select api.anio_crear(gen_random_uuid(), 2026, '2026-03-16', '2027-01-10') $$,
  'PT422', 'El inicio y el fin deben pertenecer al año indicado.', 'las fechas deben ser del año');
select api.anio_crear('aaaaaaaa-0000-0000-0000-000000000026', 2026, '2026-03-16', '2026-09-30') as a2026 \gset
select is((:'a2026'::jsonb) ->> 'estado', 'PREPARACION', 'un año nuevo nace en PREPARACION');
select is(
  api.anio_crear('aaaaaaaa-0000-0000-0000-000000000026', 2026, '2026-03-16', '2026-09-30'),
  :'a2026'::jsonb, 'el reintento devuelve el mismo año');
select throws_ok(
  $$ select api.anio_crear(gen_random_uuid(), 2026, '2026-03-01', '2026-12-01') $$,
  'PT409', 'Ese año escolar ya está registrado.', 'no se repite el año');
select api.anio_crear(gen_random_uuid(), 2027, '2027-03-15', '2027-12-17') as a2027 \gset
select api.anio_crear(gen_random_uuid(), 2025, '2025-03-10', '2025-12-19') as a2025 \gset
select is(jsonb_array_length(api.anios_listar()), 3, 'el listado devuelve los años');
select (:'a2026'::jsonb) ->> 'id' as id2026 \gset
select (:'a2027'::jsonb) ->> 'id' as id2027 \gset
select (:'a2025'::jsonb) ->> 'id' as id2025 \gset

-- Activar (§7.9). El año 2026 de esta prueba termina el 30-09-2026: ya pasó, así que activar
-- el siguiente es válido en cualquier fecha (N-34; la regla con fechas de hoy está en la prueba 33).
select is(api.anio_activar(gen_random_uuid(), :'id2026') ->> 'estado', 'ACTIVO', 'se activa el año en preparación');
select is(api.anio_activar(gen_random_uuid(), :'id2026') ->> 'estado', 'ACTIVO', 'activar un año ya activo no falla');
select throws_ok(
  format($$ select api.anio_activar(gen_random_uuid(), %L) $$, :'id2025'),
  'PT409', 'No se puede activar un año anterior al que está activo.', 'no se activa un año anterior al activo');
select is(api.anio_activar(gen_random_uuid(), :'id2027') ->> 'estado', 'ACTIVO', 'se activa el año siguiente');
select pg_temp.actuar_como_postgres();
select is((select estado from app.anio_escolar where id = :'id2026'), 'EN_CIERRE',
  'al activar el siguiente, el activo anterior pasa a EN_CIERRE');
select is((select count(*)::int from app.anio_escolar where estado = 'ACTIVO'), 1, 'solo hay un año ACTIVO');
select is(
  (select array_agg(accion order by accion) from app.auditoria where entidad = 'anio_escolar' and accion in ('anio.activar', 'anio.en_cierre') and entidad_id in (:'id2026', :'id2027')),
  array['anio.activar', 'anio.activar', 'anio.en_cierre'],
  'las activaciones y el paso a EN_CIERRE quedan auditados');
select throws_ok(
  $$ update app.anio_escolar set estado = 'ACTIVO' where estado = 'EN_CIERRE' $$,
  '23505', null, 'el índice único impide dos años activos aunque se evite la RPC');
select pg_temp.actuar_como(:'admin', :'s_admin');
select throws_ok(
  format($$ select api.anio_activar(gen_random_uuid(), %L) $$, :'id2026'),
  'PT409', 'Solo se puede activar un año en preparación.', 'un año EN_CIERRE no se reactiva');

-- Corregir fechas ------------------------------------------------------------------------------
select throws_ok(
  format($$ select api.anio_actualizar_fechas(gen_random_uuid(), %L, '2027-03-01', '2027-12-17', '') $$, :'id2027'),
  'PT422', 'Indica el motivo del cambio (entre 3 y 500 caracteres).', 'corregir fechas exige motivo');
select is(
  api.anio_actualizar_fechas(gen_random_uuid(), :'id2027', '2027-03-01', '2027-12-17', 'Resolución de la UGEL') ->> 'inicio',
  '2027-03-01', 'el administrador corrige las fechas');

-- Aulas ----------------------------------------------------------------------------------------
select pg_temp.actuar_como(:'aux', :'s_aux');
select throws_ok(
  format($$ select api.aula_crear(gen_random_uuid(), %L, 1, 'A') $$, :'id2027'),
  'PT403', 'No tienes permiso para realizar esta operación.', 'un auxiliar no crea aulas');
select pg_temp.actuar_como(:'admin', :'s_admin');
select throws_ok(
  format($$ select api.aula_crear(gen_random_uuid(), %L, 6, 'A') $$, :'id2027'),
  'PT422', 'El grado debe estar entre 1 y 5.', 'el grado debe existir');
select throws_ok(
  format($$ select api.aula_crear(gen_random_uuid(), %L, 1, 'a-') $$, :'id2027'),
  'PT422', 'La sección debe tener de 1 a 3 letras o dígitos (por ejemplo, A).', 'la sección se valida');
select api.aula_crear('aaaaaaaa-0000-0000-0000-000000000101', :'id2027', 1, ' a ') as aula1a \gset
select is((:'aula1a'::jsonb) - 'id' - 'creada_en' - 'anio_id',
  jsonb_build_object('anio', 2027, 'grado', 1, 'grado_nombre', 'PRIMERO', 'seccion', 'A', 'nombre', '1.º A', 'estado', 'ACTIVA'),
  'el aula se crea con la sección normalizada y su nombre visible');
select throws_ok(
  format($$ select api.aula_crear(gen_random_uuid(), %L, 1, 'A') $$, :'id2027'),
  'PT409', 'Ya existe esa aula en el año escolar.', 'no se repite un aula');
select api.aula_crear(gen_random_uuid(), :'id2027', 1, 'B');
select is(jsonb_array_length(api.aulas_listar(:'id2027')), 2, 'el listado devuelve las aulas del año');
select is((api.anios_listar() -> 0 ->> 'aulas')::int, 2, 'el año informa cuántas aulas activas tiene');
select (:'aula1a'::jsonb) ->> 'id' as aula1a_id \gset
select throws_ok(
  format($$ select api.aula_cambiar_estado(gen_random_uuid(), %L, 'INHABILITADA', '') $$, :'aula1a_id'),
  'PT422', 'Indica el motivo del cambio (entre 3 y 500 caracteres).', 'inhabilitar exige motivo');
select is(
  api.aula_cambiar_estado(gen_random_uuid(), :'aula1a_id', 'INHABILITADA', 'Se fusionó con 1.º B') ->> 'estado',
  'INHABILITADA', 'el administrador inhabilita un aula');
select pg_temp.actuar_como_postgres();
select is(
  (select motivo from app.auditoria where accion = 'aula.cambiar_estado' and entidad_id = :'aula1a_id'),
  'Se fusionó con 1.º B', 'la inhabilitación queda auditada con motivo');
update app.anio_escolar set estado = 'CERRADO' where id = :'id2025';
select pg_temp.actuar_como(:'admin', :'s_admin');
select throws_ok(
  format($$ select api.aula_crear(gen_random_uuid(), %L, 1, 'A') $$, :'id2025'),
  'PT409', 'El año escolar está cerrado y no admite cambios.', 'un año cerrado no admite aulas nuevas');

select * from finish();
rollback;
