-- Estudiantes: búsqueda y ficha por rol (RF-EST-04, RF-ACC-07, Base §5 y §9.7, E-04).
begin;
create extension if not exists pgtap with schema extensions;
\ir ../ayudantes/autenticacion.psql
select plan(30);

select pg_temp.crear_personal('admin@prueba.local', array['ADMIN']) as admin \gset
select pg_temp.crear_sesion(:'admin') as s_admin \gset
select pg_temp.crear_personal('aux@prueba.local', array['AUXILIAR']) as aux \gset
select pg_temp.crear_sesion(:'aux') as s_aux \gset
select pg_temp.crear_personal('doc@prueba.local', array['DOCENTE']) as doc \gset
select pg_temp.crear_sesion(:'doc') as s_doc \gset
select pg_temp.crear_personal('doc2@prueba.local', array['DOCENTE']) as doc2 \gset
select pg_temp.crear_sesion(:'doc2') as s_doc2 \gset

create function pg_temp.hoy() returns date
language sql security definer set search_path = '' as $$ select app.fecha_escolar(); $$;

select pg_temp.actuar_como(:'admin', :'s_admin');
select extract(year from pg_temp.hoy())::int as y \gset
select api.anio_crear(gen_random_uuid(), :y, make_date(:y, 1, 2), make_date(:y, 12, 30)) ->> 'id' as anio \gset
select api.aula_crear(gen_random_uuid(), :'anio', 1, 'A') ->> 'id' as a1a \gset
select api.aula_crear(gen_random_uuid(), :'anio', 1, 'B') ->> 'id' as a1b \gset
select api.asignacion_docente_crear(gen_random_uuid(), :'doc', :'a1a', 'CURSO') ->> 'id' as _x \gset

select pg_temp.actuar_como(:'aux', :'s_aux');
select make_date(:y, 1, 2) as inicio \gset
select api.estudiante_registrar(gen_random_uuid(), 'Quispe Rojas', 'Ana', '2012-05-01', 'DNI', '01234567', :'a1a', :'inicio')
  -> 'estudiante' ->> 'id' as e1 \gset
select api.estudiante_registrar(gen_random_uuid(), 'Quispe Rojas', 'Ana', '2013-02-11', 'DNI', '07654321', :'a1a', :'inicio')
  -> 'estudiante' ->> 'id' as e2 \gset
select api.estudiante_registrar(gen_random_uuid(), 'Peña', 'Óscar', '2012-03-03', 'CE', 'AB123456', :'a1a', :'inicio')
  -> 'estudiante' ->> 'id' as e3 \gset
select api.estudiante_registrar(gen_random_uuid(), 'Alva', 'Bruno', '2012-04-04', 'DNI', '11112222', :'a1b', :'inicio')
  -> 'estudiante' as r4 \gset
select (:'r4'::jsonb) ->> 'id' as e4 \gset
select (:'r4'::jsonb) ->> 'codigo' as c4 \gset
-- Incorporado en el futuro: hoy todavía no tiene aula.
select api.estudiante_registrar(gen_random_uuid(), 'Zapata', 'Carla', '2012-06-06', 'DNI', '33334444', :'a1b', make_date(:y, 12, 30))
  -> 'estudiante' ->> 'id' as e5 \gset

-- Administrador y auxiliar ---------------------------------------------------------------------------
select api.estudiantes_buscar() as todos \gset
select is(((:'todos'::jsonb) ->> 'total')::int, 5, 'el conteo es el total real, no el de la página');
select is(jsonb_path_query_array((:'todos'::jsonb) -> 'filas', '$[*].apellidos'),
  '["Alva", "Peña", "Quispe Rojas", "Quispe Rojas", "Zapata"]'::jsonb, 'orden alfabético por apellidos y nombres');
select is((select count(distinct f ->> 'codigo')::int from jsonb_array_elements((:'todos'::jsonb) -> 'filas') f
            where f ->> 'apellidos' = 'Quispe Rojas'), 2, 'los homónimos salen como dos personas con distinto ID');
select ok((:'todos'::jsonb) -> 'filas' -> 0 ? 'documento' and (:'todos'::jsonb) -> 'filas' -> 0 ? 'fecha_nacimiento',
  'el auxiliar ve documento y fecha de nacimiento');
select is((:'todos'::jsonb) -> 'filas' -> 4 -> 'aula', 'null'::jsonb, 'quien se incorpora en el futuro hoy no tiene aula');
select is(api.estudiantes_buscar(p_buscar => 'zapata', p_fecha => make_date(:y, 12, 30)) -> 'filas' -> 0 -> 'aula' ->> 'nombre',
  '1.º B', 'consultando esa fecha aparece su aula');
select is(
  (api.estudiantes_buscar(p_limite => 2, p_desplazamiento => 0) -> 'filas') ||
  (api.estudiantes_buscar(p_limite => 2, p_desplazamiento => 2) -> 'filas') ||
  (api.estudiantes_buscar(p_limite => 2, p_desplazamiento => 4) -> 'filas'),
  (:'todos'::jsonb) -> 'filas', 'las páginas recorren todo sin repetir ni saltar (orden estable)');
select is(((api.estudiantes_buscar(p_limite => 2, p_desplazamiento => 2)) ->> 'total')::int, 5, 'cada página informa el total');
select is((api.estudiantes_buscar(p_limite => 1000)) ->> 'limite', '100', 'el tamaño de página tiene un máximo');
select is((api.estudiantes_buscar('pena oscar') -> 'filas' -> 0 ->> 'id'), :'e3', 'busca sin tildes ni mayúsculas');
select is(((api.estudiantes_buscar('quispe ana')) ->> 'total')::int, 2, 'todas las palabras deben coincidir');
select is((api.estudiantes_buscar('07654321') -> 'filas' -> 0 ->> 'id'), :'e2', 'busca por documento (auxiliar)');
select is((api.estudiantes_buscar('ab1234') -> 'filas' -> 0 ->> 'id'), :'e3', 'busca por CE');
select is((api.estudiantes_buscar(:'c4') -> 'filas' -> 0 ->> 'id'), :'e4', 'busca por ID de estudiante');
select is(((api.estudiantes_buscar(p_aula_id => :'a1a')) ->> 'total')::int, 3, 'filtra por aula en la fecha');
select is(((api.estudiantes_buscar('%')) ->> 'total')::int, 0, 'los comodines se tratan como texto');
select is(jsonb_array_length(api.estudiante_obtener(:'e1') -> 'documentos'), 1, 'la ficha incluye los documentos');
select is(jsonb_array_length(api.estudiante_obtener(:'e1') -> 'asignaciones'), 1, 'la ficha incluye las asignaciones');
select throws_ok($$ select api.estudiante_obtener(gen_random_uuid()) $$, 'PT404', 'No existe ese estudiante.',
  'un estudiante inexistente responde 404');

-- Docente (E-04) -----------------------------------------------------------------------------------
select pg_temp.actuar_como(:'doc', :'s_doc');
select api.estudiantes_buscar() as del_docente \gset
select is(((:'del_docente'::jsonb) ->> 'total')::int, 3, 'el docente ve solo a los estudiantes de sus aulas');
select ok(not ((:'del_docente'::jsonb) -> 'filas' -> 0 ? 'documento')
          and not ((:'del_docente'::jsonb) -> 'filas' -> 0 ? 'fecha_nacimiento'),
  'el docente no recibe documento ni fecha de nacimiento');
select is(((api.estudiantes_buscar('01234567')) ->> 'total')::int, 0, 'el docente no puede buscar por documento');
select is(((api.estudiantes_buscar(p_aula_id => :'a1b')) ->> 'total')::int, 0, 'pedir otra aula no le muestra nada');
select is((api.estudiantes_buscar(p_fecha => make_date(:y, 12, 30))) ->> 'fecha', pg_temp.hoy()::text,
  'el docente solo consulta el día de hoy');
select throws_ok(format($$ select api.estudiante_obtener(%L) $$, :'e4'), 'PT404', 'No existe ese estudiante.',
  'un estudiante de otra aula responde como si no existiera');
select ok(not (api.estudiante_obtener(:'e1') ? 'fecha_nacimiento') and api.estudiante_obtener(:'e1') ->> 'codigo' is not null,
  'la ficha del docente tiene nombre e ID, sin datos sensibles');
select throws_ok($$ select api.causas_termino_listar() $$, 'PT403', 'No tienes permiso para realizar esta operación.',
  'el docente no ve el catálogo de términos');
select pg_temp.actuar_como(:'doc2', :'s_doc2');
select is(((api.estudiantes_buscar()) ->> 'total')::int, 0, 'un docente sin asignaciones no ve estudiantes');

-- Privilegios ---------------------------------------------------------------------------------------
select pg_temp.actuar_como_postgres();
select ok(not has_function_privilege('anon', 'api.estudiantes_buscar(text, uuid, uuid, date, integer, integer, integer, text)', 'EXECUTE'),
  'anon no busca estudiantes');
select ok(not has_table_privilege('authenticated', 'app.estudiante', 'SELECT'),
  'authenticated no lee la tabla de estudiantes directamente');

select * from finish();
rollback;
