-- Importación de nóminas (RF-IMP-02, 04, 05, 06 · N-19, N-20; datos ficticios).
begin;
create extension if not exists pgtap with schema extensions;
\ir ../ayudantes/autenticacion.psql
select plan(32);

select pg_temp.crear_personal('admin@prueba.local', array['ADMIN']) as admin \gset
select pg_temp.crear_sesion(:'admin') as s_admin \gset
select pg_temp.crear_personal('aux@prueba.local', array['AUXILIAR']) as aux \gset
select pg_temp.crear_sesion(:'aux') as s_aux \gset
select pg_temp.crear_personal('doc@prueba.local', array['DOCENTE']) as doc \gset
select pg_temp.crear_sesion(:'doc') as s_doc \gset

create function pg_temp.hoy() returns date
language sql security definer set search_path = '' as $$ select app.fecha_escolar(); $$;
create function pg_temp.contar(p_tabla text) returns integer
language plpgsql security definer set search_path = '' as $$
declare n integer;
begin execute format('select count(*) from app.%I', p_tabla) into n; return n; end $$;

select pg_temp.actuar_como(:'admin', :'s_admin');
select extract(year from pg_temp.hoy())::int as y \gset
select api.anio_crear(gen_random_uuid(), :y - 1, make_date(:y - 1, 3, 1), make_date(:y - 1, 12, 20)) ->> 'id' as anio_previo \gset
select api.aula_crear(gen_random_uuid(), :'anio_previo', 4, 'A') ->> 'id' as previo_4a \gset
select api.anio_crear(gen_random_uuid(), :y, make_date(:y, 1, 2), make_date(:y, 12, 30)) ->> 'id' as anio \gset
select api.aula_crear(gen_random_uuid(), :'anio', 5, 'A') ->> 'id' as a5a \gset
select api.aula_crear(gen_random_uuid(), :'anio', 5, 'B') ->> 'id' as a5b \gset

select pg_temp.actuar_como(:'aux', :'s_aux');
-- Ya en otra aula del año, ya en el aula, solo en el año anterior y con otro nombre.
select api.estudiante_registrar(gen_random_uuid(), 'ROJAS', 'Eva', '2011-01-01', 'DNI', '11111111', :'a5b', make_date(:y, 1, 2)) -> 'estudiante' ->> 'codigo' as c_otra \gset
select api.estudiante_registrar(gen_random_uuid(), 'SOTO', 'Ada', '2011-02-02', 'DNI', '22222222', :'a5a', make_date(:y, 1, 2)) -> 'estudiante' ->> 'id' as e_misma \gset
select api.estudiante_registrar(gen_random_uuid(), 'VEGA LUNA', 'Iván', '2011-03-03', 'CODIGO_ESTUDIANTE', '00000000000333', :'previo_4a', make_date(:y - 1, 3, 1)) -> 'estudiante' as r_previo \gset
select (:'r_previo'::jsonb) ->> 'id' as e_previo \gset
select (:'r_previo'::jsonb) ->> 'codigo' as c_previo \gset
select api.estudiante_registrar(gen_random_uuid(), 'PAZ', 'Rosa', '2011-04-04', 'DNI', '44444444', :'previo_4a', make_date(:y - 1, 3, 1)) -> 'estudiante' ->> 'id' as e_otro_nombre \gset

select jsonb_build_object('anio', :y, 'numero_ie', '88021', 'nombre_ie', 'ALFONSO UGARTE', 'codigo_modular', '1002096',
  'nivel', 'SEC', 'modalidad', 'EBR', 'grado', '5', 'seccion', 'A',
  'inicio', make_date(:y, 3, 16), 'fin', make_date(:y, 12, 18)) as enc \gset
select jsonb_build_array(
  jsonb_build_object('orden', 1, 'tipo_documento', 'DNI', 'numero_documento', '01234567', 'apellidos', 'QUISPE ROJAS', 'nombres', 'Ana', 'fecha_nacimiento', '2011-05-01', 'situacion', 'P', 'problemas', '[]'::jsonb),
  jsonb_build_object('orden', 2, 'tipo_documento', 'DNI', 'numero_documento', '11111111', 'apellidos', 'ROJAS', 'nombres', 'Eva', 'fecha_nacimiento', '2011-01-01', 'problemas', '[]'::jsonb),
  jsonb_build_object('orden', 3, 'tipo_documento', 'CODIGO_ESTUDIANTE', 'numero_documento', '00000000000333', 'apellidos', 'VEGA LUNA', 'nombres', 'Ivan', 'fecha_nacimiento', '2011-03-03', 'situacion', 'PG', 'problemas', '[]'::jsonb),
  jsonb_build_object('orden', 4, 'tipo_documento', 'DNI', 'numero_documento', '44444444', 'apellidos', 'PAZ VERA', 'nombres', 'Rosa', 'fecha_nacimiento', '2011-04-04', 'problemas', '[]'::jsonb),
  jsonb_build_object('orden', 5, 'tipo_documento', 'DNI', 'numero_documento', '55555555', 'apellidos', 'SIN COMA Ana', 'nombres', '', 'fecha_nacimiento', '2011-05-05', 'problemas', '["nombre_sin_coma"]'::jsonb),
  jsonb_build_object('orden', 6, 'tipo_documento', 'DNI', 'numero_documento', '1234', 'apellidos', 'CORTO', 'nombres', 'Luis', 'fecha_nacimiento', '2011-06-06', 'problemas', '[]'::jsonb),
  jsonb_build_object('orden', 7, 'tipo_documento', 'DNI', 'numero_documento', '01234567', 'apellidos', 'QUISPE ROJAS', 'nombres', 'Ana', 'fecha_nacimiento', '2011-05-01', 'problemas', '[]'::jsonb),
  jsonb_build_object('orden', 8, 'tipo_documento', 'DNI', 'numero_documento', '22222222', 'apellidos', 'SOTO', 'nombres', 'Ada', 'fecha_nacimiento', '2011-02-02', 'problemas', '[]'::jsonb)
) as filas \gset

-- Encabezado y permisos (RF-IMP-02) --------------------------------------------------------------
select throws_ok(format($$ select api.importacion_previsualizar(%L, %L, %L) $$, :'a5b', :'enc', :'filas'),
  'PT422', 'La nómina no corresponde al aula elegida: no coincide el grado y la sección (la nómina es de 5.º A y elegiste 5.º B).',
  'la nómina de 5.º A no se importa en 5.º B');
select throws_ok(format($$ select api.importacion_previsualizar(%L, %L, %L) $$, :'a5a', (:'enc'::jsonb || '{"codigo_modular": "9999999"}'), :'filas'),
  'PT422', 'La nómina no corresponde al aula elegida: no coincide la institución (número o código modular).',
  'la nómina de otra institución se rechaza');
select throws_ok(format($$ select api.importacion_previsualizar(%L, %L, %L) $$, :'a5a', (:'enc'::jsonb || jsonb_build_object('anio', :y - 1)), :'filas'),
  'PT422', null, 'la nómina de otro año se rechaza');
select throws_ok(format($$ select api.importacion_previsualizar(%L, %L, %L) $$, :'a5a', (:'enc'::jsonb || '{"nivel": "PRI"}'), :'filas'),
  'PT422', 'La nómina no corresponde al aula elegida: no coincide el nivel (debe ser secundaria).', 'solo nóminas de secundaria');
select pg_temp.actuar_como(:'doc', :'s_doc');
select throws_ok(format($$ select api.importacion_previsualizar(%L, %L, %L) $$, :'a5a', :'enc', :'filas'),
  'PT403', 'No tienes permiso para realizar esta operación.', 'un docente no importa nóminas');

-- Vista previa (RF-IMP-04, RF-IMP-06) ---------------------------------------------------------------
select pg_temp.actuar_como(:'aux', :'s_aux');
select pg_temp.contar('estudiante') as antes \gset
select api.importacion_previsualizar(:'a5a', :'enc', :'filas') as vista \gset
create temp table vista as
  select (f ->> 'orden')::int as orden, f ->> 'clasificacion' as clasificacion, f ->> 'accion' as accion, f ->> 'motivo' as motivo,
         f -> 'estudiante' ->> 'codigo' as codigo
    from jsonb_array_elements((:'vista'::jsonb) -> 'filas') f;
select is((select clasificacion || '/' || accion from vista where orden = 1), 'VALIDA/REGISTRAR', 'documento nuevo: se registra');
select is((select clasificacion || '/' || motivo from vista where orden = 2), 'EN_CONFLICTO/en_otra_aula', 'en otra aula del mismo año: conflicto (el traslado se hace aparte)');
select is((select clasificacion || '/' || accion || '/' || codigo from vista where orden = 3), 'VALIDA/INCORPORAR/' || :'c_previo',
  'estudiante del año anterior: se incorpora con su mismo ID (sin tildes no es otro nombre)');
select is((select clasificacion || '/' || motivo from vista where orden = 4), 'EN_CONFLICTO/documento_con_otros_datos',
  'mismo documento con otro nombre: conflicto, no se une (N-20)');
select is((select clasificacion || '/' || motivo from vista where orden = 5), 'RECHAZADA/lectura_incompleta', 'fila mal leída: rechazada');
select is((select clasificacion || '/' || motivo from vista where orden = 6), 'RECHAZADA/datos_invalidos', 'DNI inválido: rechazada');
select is((select clasificacion || '/' || motivo from vista where orden = 7), 'RECHAZADA/repetida_en_la_nomina', 'documento repetido dentro de la nómina');
select is((select clasificacion || '/' || motivo from vista where orden = 8), 'DUPLICADA/ya_en_el_aula', 'ya está en el aula: duplicada');
select is((:'vista'::jsonb) ->> 'fecha_propuesta', make_date(:y, 3, 16)::text, 'se propone el inicio del periodo lectivo de la nómina');
select is((:'vista'::jsonb) -> 'conteos', '{"VALIDA": 2, "EN_CONFLICTO": 2, "RECHAZADA": 3, "DUPLICADA": 1}'::jsonb, 'conteos por clasificación');
select is(pg_temp.contar('estudiante'), :'antes'::int, 'la vista previa no escribe nada');

-- Confirmación: todo o nada (RF-IMP-05) ----------------------------------------------------------
select throws_ok(format($$ select api.importacion_confirmar(gen_random_uuid(), %L, %L, %L, '{"total": 8}', %L, '[{"orden": 1, "fecha_efectiva": "%s-03-16"}, {"orden": 2, "fecha_efectiva": "%s-03-16"}]') $$,
    :'a5a', repeat('a', 64), :'enc', :'filas', :y, :y),
  'PT409', null, 'si una fila elegida no es válida, se rechaza toda la importación');
select is(pg_temp.contar('estudiante'), :'antes'::int, '…y no se aplica ninguna fila');
select throws_ok(format($$ select api.importacion_confirmar(gen_random_uuid(), %L, %L, %L, '{}', %L, '[]') $$, :'a5a', repeat('a', 64), :'enc', :'filas'),
  'PT422', 'Elige al menos una fila válida para importar.', 'hay que elegir filas');
select throws_ok(format($$ select api.importacion_confirmar(gen_random_uuid(), %L, %L, %L, '{}', %L, '[{"orden": 1, "fecha_efectiva": "%s-01-01"}]') $$,
    :'a5a', repeat('a', 64), :'enc', :'filas', :y + 1),
  'PT409', null, 'una fecha efectiva fuera del año se revalida y se rechaza');
select throws_ok(format($$ select api.importacion_confirmar(gen_random_uuid(), %L, %L, %L, '{}', %L, '[{"orden": 99, "fecha_efectiva": "%s-03-16"}]') $$,
    :'a5a', repeat('a', 64), :'enc', :'filas', :y),
  'PT422', 'Una fila elegida no está en la nómina.', 'solo se eligen filas de la nómina');

select format('[{"orden": 1, "fecha_efectiva": "%s-03-16"}, {"orden": 3, "fecha_efectiva": "%s-04-01"}]', :y, :y) as sel \gset
select api.importacion_confirmar('aaaaaaaa-0000-0000-0000-00000000f501', :'a5a', repeat('b', 64), :'enc',
  '{"total": 8, "hombres": 3, "mujeres": 5, "repetidas": 1}', :'filas', :'sel') as conf \gset
select is((:'conf'::jsonb) -> 'resumen' ->> 'registradas', '1', 'una fila registrada');
select is((:'conf'::jsonb) -> 'resumen' ->> 'incorporadas', '1', 'una fila incorporada');
select is((:'conf'::jsonb) -> 'resumen' ->> 'omitidas', '6', 'las demás quedan omitidas');
select is(pg_temp.contar('estudiante'), :'antes'::int + 1, 'se crea una sola identidad nueva');
select is(
  api.importacion_confirmar('aaaaaaaa-0000-0000-0000-00000000f501', :'a5a', repeat('b', 64), :'enc',
    '{"total": 8, "hombres": 3, "mujeres": 5, "repetidas": 1}', :'filas', :'sel'),
  :'conf'::jsonb, 'reintentar con la misma clave devuelve el mismo resultado sin duplicar');
select is(pg_temp.contar('estudiante'), :'antes'::int + 1, '…y sigue habiendo una sola identidad nueva');
select throws_ok(format($$ select api.importacion_confirmar(%L, %L, %L, %L, '{}', %L, %L) $$,
    'aaaaaaaa-0000-0000-0000-00000000f501', :'a5a', repeat('c', 64), :'enc', :'filas', :'sel'),
  'PT409', null, 'la misma clave con otro archivo es un conflicto');

select pg_temp.actuar_como_postgres();
select is((select origen || ' ' || lower(vigencia) from app.asignacion_estudiante where estudiante_id = :'e_previo' and anio_id = :'anio'),
  'IMPORTACION ' || make_date(:y, 4, 1), 'la incorporación usa la fecha efectiva elegida por fila y origen IMPORTACION');
select is((select count(*)::int from app.lote_fila), 8, 'el lote guarda el resultado de todas las filas');
select is((select count(*)::int from information_schema.columns where table_schema = 'app' and table_name = 'lote_fila'
            and column_name in ('apellidos', 'nombres', 'numero_documento', 'fecha_nacimiento')), 0,
  'el resultado por fila no copia datos personales');
select is((select despues -> 'resumen' ->> 'registradas' from app.auditoria where accion = 'importacion.confirmar'), '1',
  'la importación queda auditada con su resumen');

select * from finish();
rollback;
