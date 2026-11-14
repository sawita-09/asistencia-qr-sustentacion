-- Ver por aula qué estudiantes tienen apoderado vinculado (N-218): conteo por fila, filtro y
-- resumen en la lista de Estudiantes, con el ámbito de las solicitudes (N-210): administrador y
-- auxiliar, todos; la tutora, su aula de tutoría; el docente de curso, nada.
begin;
create extension if not exists pgtap with schema extensions;
\ir ../ayudantes/autenticacion.psql
select plan(30);

select pg_temp.crear_personal('admin@prueba.local', array['ADMIN']) as admin \gset
select pg_temp.crear_sesion(:'admin') as s_admin \gset
select pg_temp.crear_personal('aux@prueba.local', array['AUXILIAR']) as aux \gset
select pg_temp.crear_sesion(:'aux') as s_aux \gset
select pg_temp.crear_personal('tutora@prueba.local', array['DOCENTE']) as tutora \gset
select pg_temp.crear_sesion(:'tutora') as s_tutora \gset
select pg_temp.crear_personal('curso@prueba.local', array['DOCENTE']) as curso \gset
select pg_temp.crear_sesion(:'curso') as s_curso \gset

create function pg_temp.hoy() returns date language sql security definer set search_path = '' as $$ select app.fecha_escolar(); $$;
select pg_temp.actuar_como(:'admin', :'s_admin');
select extract(year from pg_temp.hoy())::int as y \gset
select api.anio_crear(gen_random_uuid(), :y, make_date(:y, 1, 2), make_date(:y, 12, 30)) as anio_json \gset
select (:'anio_json'::jsonb) ->> 'id' as anio \gset
select ((:'anio_json'::jsonb) ->> 'inicio')::date as inicio \gset
select api.anio_activar(gen_random_uuid(), :'anio') is not null;
select api.aula_crear(gen_random_uuid(), :'anio', 1, 'A') ->> 'id' as a1a \gset
select api.aula_crear(gen_random_uuid(), :'anio', 2, 'B') ->> 'id' as a2b \gset
-- La tutora de 1.º A también dicta un curso en 2.º B; el otro docente solo dicta curso en 1.º A.
select api.asignacion_docente_crear(gen_random_uuid(), :'tutora', :'a1a', 'TUTORIA') is not null;
select api.asignacion_docente_crear(gen_random_uuid(), :'tutora', :'a2b', 'CURSO') is not null;
select api.asignacion_docente_crear(gen_random_uuid(), :'curso', :'a1a', 'CURSO') is not null;
select pg_temp.actuar_como(:'aux', :'s_aux');
select api.estudiante_registrar(gen_random_uuid(), 'Alva', 'Ana', '2012-05-01', 'DNI', '70200001', :'a1a', :'inicio') -> 'estudiante' ->> 'id' as e1 \gset
select api.estudiante_registrar(gen_random_uuid(), 'Bravo', 'Luis', '2012-06-01', 'DNI', '70200002', :'a1a', :'inicio') -> 'estudiante' ->> 'id' as e2 \gset
select api.estudiante_registrar(gen_random_uuid(), 'Cano', 'Eva', '2012-07-01', 'DNI', '70200003', :'a1a', :'inicio') -> 'estudiante' ->> 'id' as e3 \gset
select api.estudiante_registrar(gen_random_uuid(), 'Díaz', 'Raúl', '2012-08-01', 'DNI', '70200004', :'a1a', :'inicio') -> 'estudiante' ->> 'id' as e4 \gset
select api.estudiante_registrar(gen_random_uuid(), 'Egas', 'Sol', '2011-08-01', 'DNI', '70200005', :'a2b', :'inicio') -> 'estudiante' ->> 'id' as e5 \gset
select pg_temp.actuar_como_postgres();

create function pg_temp.familia(p_correo text) returns uuid language plpgsql as $$
declare v uuid := pg_temp.crear_usuario(p_correo);
begin
  insert into app.cuenta (id, tipo, nombres, apellidos) values (v, 'FAMILIA', 'Rosa', 'Prueba');
  insert into app.apoderado values (v, 'DNI', '41234567', '987654321', (app.aviso_privacidad_vigente()).version, now());
  return v;
end; $$;
create function pg_temp.vinculo(p_apoderado uuid, p_estudiante uuid, p_estado text) returns uuid language plpgsql as $$
declare v uuid;
begin
  insert into app.vinculo_apoderado (apoderado_id, estudiante_id, parentesco, identificado_con, grado, seccion, aula_id)
  select p_apoderado, p_estudiante, 'MADRE', 'DNI', x.grado, x.seccion, x.id
    from app.asignacion_estudiante s join app.aula x on x.id = s.aula_id
   where s.estudiante_id = p_estudiante limit 1
  returning id into v;
  if p_estado <> 'PENDIENTE' then
    update app.vinculo_apoderado
       set estado = p_estado, resuelto_en = now(), motivo = case when p_estado = 'APROBADO' then null else 'Prueba' end,
           resuelto_por = (select id from app.cuenta where tipo = 'PERSONAL' order by creada_en limit 1),
           -- Un vínculo revocado fue aprobado antes.
           aprobado_por = case when p_estado in ('APROBADO', 'REVOCADO') then (select id from app.cuenta where tipo = 'PERSONAL' order by creada_en limit 1) end,
           aprobado_en = case when p_estado in ('APROBADO', 'REVOCADO') then now() end,
           verificacion = case when p_estado in ('APROBADO', 'REVOCADO') then 'PRESENCIAL' end
     where id = v;
  end if;
  return v;
end; $$;

select pg_temp.familia('f1@familia.pe') as f1 \gset
select pg_temp.familia('f2@familia.pe') as f2 \gset
select pg_temp.familia('f3@familia.pe') as f3 \gset
-- 1.º A: Alva, un apoderado aprobado · Bravo, una solicitud pendiente · Cano, nada (solo una
-- rechazada y una revocada, que no cuentan) · Díaz, uno aprobado y otra pendiente. 2.º B: Egas, uno aprobado.
select pg_temp.vinculo(:'f1', :'e1', 'APROBADO') is not null;
select pg_temp.vinculo(:'f1', :'e2', 'PENDIENTE') is not null;
select pg_temp.vinculo(:'f1', :'e3', 'RECHAZADO') is not null;
select pg_temp.vinculo(:'f2', :'e3', 'REVOCADO') is not null;
select pg_temp.vinculo(:'f2', :'e4', 'APROBADO') is not null;
select pg_temp.vinculo(:'f3', :'e4', 'PENDIENTE') is not null;
select pg_temp.vinculo(:'f3', :'e5', 'APROBADO') is not null;

create function pg_temp.fila(p_respuesta jsonb, p_estudiante uuid) returns jsonb language sql as $$
  select f from jsonb_array_elements(p_respuesta -> 'filas') f where f ->> 'id' = p_estudiante::text; $$;
create function pg_temp.apellidos(p_respuesta jsonb) returns text language sql as $$
  select string_agg(f ->> 'apellidos', ',' order by f ->> 'apellidos') from jsonb_array_elements(p_respuesta -> 'filas') f; $$;

-- Administrador: conteo por fila -------------------------------------------------------------------------------------------
select pg_temp.actuar_como(:'admin', :'s_admin');
select api.estudiantes_buscar(null, :'a1a') as r \gset
select is(pg_temp.fila(:'r', :'e1') -> 'apoderados', '{"aprobados": 1, "pendientes": 0}'::jsonb, 'con un apoderado aprobado');
select is(pg_temp.fila(:'r', :'e2') -> 'apoderados', '{"aprobados": 0, "pendientes": 1}'::jsonb, 'solo con una solicitud pendiente');
select is(pg_temp.fila(:'r', :'e3') -> 'apoderados', '{"aprobados": 0, "pendientes": 0}'::jsonb,
  'las solicitudes rechazadas y los vínculos revocados no cuentan');
select is(pg_temp.fila(:'r', :'e4') -> 'apoderados', '{"aprobados": 1, "pendientes": 1}'::jsonb, 'aprobado y pendiente a la vez');
select is(:'r'::jsonb -> 'resumen_apoderados', '{"con": 2, "sin": 2, "pendientes": 2}'::jsonb,
  'con un aula elegida llega el resumen: con, sin y con solicitud pendiente');
select is((:'r'::jsonb ->> 'total')::int, 4, 'sin filtro de apoderado la lista no cambia');
select is(pg_temp.fila(:'r', :'e1') ->> 'codigo' is not null, true, 'la fila conserva los datos de siempre');

-- Filtro ---------------------------------------------------------------------------------------------------------------
select is(pg_temp.apellidos(api.estudiantes_buscar(null, :'a1a', null, null, 50, 0, null, 'CON')), 'Alva,Díaz', 'CON: al menos uno aprobado');
select is(pg_temp.apellidos(api.estudiantes_buscar(null, :'a1a', null, null, 50, 0, null, 'SIN')), 'Bravo,Cano',
  'SIN: ninguno aprobado, tenga o no una solicitud pendiente');
select is(pg_temp.apellidos(api.estudiantes_buscar(null, :'a1a', null, null, 50, 0, null, 'PENDIENTE')), 'Bravo,Díaz',
  'PENDIENTE: al menos una solicitud por resolver');
select api.estudiantes_buscar(null, :'a1a', null, null, 1, 0, null, 'SIN') as r_sin \gset
select is((:'r_sin'::jsonb ->> 'total')::int, 2, 'el total y la paginación siguen al filtro');
select is(:'r_sin'::jsonb -> 'resumen_apoderados', '{"con": 2, "sin": 2, "pendientes": 2}'::jsonb,
  'el resumen describe el aula, no lo que deja el filtro');
select is(api.estudiantes_buscar('alva', :'a1a') -> 'resumen_apoderados', '{"con": 1, "sin": 0, "pendientes": 0}'::jsonb,
  'y sigue a la búsqueda por nombre');
select is(api.estudiantes_buscar() -> 'resumen_apoderados', 'null'::jsonb, 'sin aula elegida no hay resumen');
select is(pg_temp.apellidos(api.estudiantes_buscar(null, null, null, null, 50, 0, null, 'CON')), 'Alva,Díaz,Egas',
  'sin aula, el filtro recorre todas');
select throws_ok($$ select api.estudiantes_buscar(null, null, null, null, 50, 0, null, 'OTRO') $$, 'PT422',
  'El filtro de apoderado no es válido.', 'rechaza un filtro desconocido');

-- Auxiliar: lo mismo que el administrador ----------------------------------------------------------------------------------
select pg_temp.actuar_como(:'aux', :'s_aux');
select is(api.estudiantes_buscar(null, :'a2b') -> 'resumen_apoderados', '{"con": 1, "sin": 0, "pendientes": 0}'::jsonb,
  'el auxiliar lo ve en cualquier aula');

-- Tutora de 1.º A (y docente de curso en 2.º B): solo su aula de tutoría -------------------------------------------------
select pg_temp.actuar_como(:'tutora', :'s_tutora');
select api.estudiantes_buscar(null, :'a1a') as rt \gset
select is(pg_temp.fila(:'rt', :'e4') -> 'apoderados', '{"aprobados": 1, "pendientes": 1}'::jsonb, 'la tutora lo ve en su aula');
select is(:'rt'::jsonb -> 'resumen_apoderados', '{"con": 2, "sin": 2, "pendientes": 2}'::jsonb, 'con el resumen de su aula');
select api.estudiantes_buscar(null, :'a2b') as rt2 \gset
select is((:'rt2'::jsonb ->> 'total')::int, 1, 'sigue viendo a sus estudiantes del aula donde dicta curso');
select is(pg_temp.fila(:'rt2', :'e5') -> 'apoderados', 'null'::jsonb, 'pero ahí no ve los apoderados');
select is(:'rt2'::jsonb -> 'resumen_apoderados', 'null'::jsonb, 'ni el resumen');
select is(pg_temp.apellidos(api.estudiantes_buscar(null, null, null, null, 50, 0, null, 'CON')), 'Alva,Díaz',
  'y el filtro solo deja pasar a los de su aula de tutoría');
select is((api.estudiantes_buscar(null, :'a2b', null, null, 50, 0, null, 'CON') ->> 'total')::int, 0,
  'el filtro no revela si un estudiante de otra aula tiene apoderado');

-- Docente de curso: no ve nada de esto ----------------------------------------------------------------------------------------
select pg_temp.actuar_como(:'curso', :'s_curso');
select api.estudiantes_buscar(null, :'a1a') as rc \gset
select is((:'rc'::jsonb ->> 'total')::int, 4, 'el docente de curso sigue viendo a sus estudiantes');
select is(pg_temp.fila(:'rc', :'e1') -> 'apoderados', 'null'::jsonb, 'sin el conteo de apoderados');
select is(:'rc'::jsonb -> 'resumen_apoderados', 'null'::jsonb, 'sin el resumen');
select throws_ok(format($$ select api.estudiantes_buscar(null, %L, null, null, 50, 0, null, 'SIN') $$, :'a1a'), 'PT403',
  'Solo el administrador, el auxiliar y la tutora o el tutor del aula ven los apoderados.', 'y no puede usar el filtro');

-- Privilegios -------------------------------------------------------------------------------------------------------------
select pg_temp.actuar_como_postgres();
select ok(not has_function_privilege('anon', 'api.estudiantes_buscar(text, uuid, uuid, date, integer, integer, integer, text)', 'execute'),
  'sin sesión no se puede ejecutar');
select is((select count(*)::int from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'api' and p.proname = 'estudiantes_buscar'), 1, 'queda una sola versión de la función');

select * from finish();
rollback;
