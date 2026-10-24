-- Ficha del personal y varias aulas por asignación docente (F13b; N-175, N-177, RF-ACC-03).
begin;
create extension if not exists pgtap with schema extensions;
\ir ../ayudantes/autenticacion.psql
select plan(30);

select pg_temp.crear_personal('admin@prueba.local', array['ADMIN']) as admin \gset
select pg_temp.crear_sesion(:'admin') as s_admin \gset
select pg_temp.crear_personal('aux@prueba.local', array['AUXILIAR']) as aux \gset
select pg_temp.crear_sesion(:'aux') as s_aux \gset
select pg_temp.crear_personal('aux2@prueba.local', array['AUXILIAR']) as aux2 \gset
select pg_temp.crear_personal('doc@prueba.local', array['DOCENTE']) as doc \gset
select pg_temp.crear_sesion(:'doc') as s_doc \gset
select pg_temp.crear_personal('doc2@prueba.local', array['DOCENTE']) as doc2 \gset

create function pg_temp.hoy() returns date language sql security definer set search_path = '' as $$ select app.fecha_escolar(); $$;
create function pg_temp.asignaciones(p_cuenta uuid, p_aula uuid) returns int language sql security definer set search_path = '' as $$
  select count(*)::int from app.asignacion_docente where cuenta_id = p_cuenta and (p_aula is null or aula_id = p_aula); $$;

select pg_temp.actuar_como(:'admin', :'s_admin');
select extract(year from pg_temp.hoy())::int as y \gset
select api.anio_crear(gen_random_uuid(), :y, make_date(:y, 1, 2), make_date(:y, 12, 30)) ->> 'id' as anio \gset
select api.anio_crear(gen_random_uuid(), :y + 1, make_date(:y + 1, 3, 1), make_date(:y + 1, 12, 20)) ->> 'id' as anio2 \gset
select api.aula_crear(gen_random_uuid(), :'anio', 1, 'A') ->> 'id' as a1a \gset
select api.aula_crear(gen_random_uuid(), :'anio', 1, 'B') ->> 'id' as a1b \gset
select api.aula_crear(gen_random_uuid(), :'anio', 2, 'A') ->> 'id' as a2a \gset
select api.aula_crear(gen_random_uuid(), :'anio', 2, 'B') ->> 'id' as a2b \gset
select api.aula_crear(gen_random_uuid(), :'anio', 2, 'C') ->> 'id' as a2c \gset
select api.aula_crear(gen_random_uuid(), :'anio2', 1, 'A') ->> 'id' as otro_anio \gset
select api.aula_cambiar_estado(gen_random_uuid(), :'a2c', 'INHABILITADA', 'Prueba') is not null;

-- Privilegios ------------------------------------------------------------------------------------------------
select ok(has_function_privilege('authenticated', 'api.personal_obtener(uuid)', 'EXECUTE')
          and not has_function_privilege('anon', 'api.personal_obtener(uuid)', 'EXECUTE')
          and has_function_privilege('authenticated', 'api.asignaciones_docentes_crear(uuid, uuid, uuid[], text, date, date)', 'EXECUTE')
          and not has_function_privilege('anon', 'api.asignaciones_docentes_crear(uuid, uuid, uuid[], text, date, date)', 'EXECUTE'),
  'solo authenticated ejecuta la ficha y la asignación de varias aulas');

-- Ficha del personal (N-175) ---------------------------------------------------------------------------------
select is(api.personal_obtener(:'doc') ->> 'id', :'doc', 'el administrador abre la ficha de cualquier persona');
select ok(api.personal_obtener(:'doc') ?& array['nombres', 'apellidos', 'correo', 'roles', 'estado', 'ultimo_ingreso', 'ultima_actividad'],
  'la ficha trae datos, roles, estado, último ingreso y última actividad');
select throws_ok(format($$ select api.personal_obtener(%L) $$, gen_random_uuid()), 'PT404', null, 'una cuenta que no existe');
select pg_temp.actuar_como(:'aux', :'s_aux');
select is(api.personal_obtener(:'aux') ->> 'id', :'aux', 'el auxiliar abre su propia ficha');
select throws_ok(format($$ select api.personal_obtener(%L) $$, :'admin'), 'PT403', 'Solo puedes ver tu propia ficha.',
  'pero no la de otra persona');
select pg_temp.actuar_como(:'doc', :'s_doc');
select throws_ok(format($$ select api.personal_obtener(%L) $$, :'doc'), 'PT403', null, 'el docente no tiene ficha');

-- El auxiliar corrige sus propios nombres, con motivo -----------------------------------------------------
select pg_temp.actuar_como(:'aux', :'s_aux');
select is(api.personal_actualizar_datos(gen_random_uuid(), :'aux', 'Luis', 'Benites Soto', 'Mi apellido estaba incompleto') ->> 'apellidos',
  'Benites Soto', 'el auxiliar corrige sus propios nombres');
select pg_temp.actuar_como_postgres();
select is((select motivo from app.auditoria where accion = 'personal.actualizar_datos' and actor_id = :'aux' and entidad_id = :'aux'),
  'Mi apellido estaba incompleto', 'queda en la auditoría con su motivo (invariante 10)');
select pg_temp.actuar_como(:'aux', :'s_aux');
select throws_ok(format($$ select api.personal_actualizar_datos(gen_random_uuid(), %L, 'Otro', 'Nombre', 'Prueba') $$, :'aux2'),
  'PT403', 'Solo puedes corregir tus propios nombres.', 'pero no los de otra persona');
select throws_ok(format($$ select api.personal_actualizar_datos(gen_random_uuid(), %L, 'Luis', 'Benites', '') $$, :'aux'),
  'PT422', null, 'sin motivo no se corrige');
select pg_temp.actuar_como(:'doc', :'s_doc');
select throws_ok(format($$ select api.personal_actualizar_datos(gen_random_uuid(), %L, 'Doc', 'Ente', 'Prueba') $$, :'doc'),
  'PT403', null, 'el docente no corrige ni sus propios nombres');

-- Varias aulas: todas o ninguna (N-177) -----------------------------------------------------------------------
select pg_temp.actuar_como(:'admin', :'s_admin');
select api.asignaciones_docentes_crear('dddddddd-0000-0000-0000-000000000601', :'doc',
  array[:'a2a', :'a1b', :'a1a']::uuid[], 'CURSO', null, null) as varias \gset
select is(jsonb_array_length((:'varias'::jsonb) -> 'asignaciones'), 3, 'crea una asignación por aula elegida');
select is((select string_agg(a -> 'aula' ->> 'nombre', ', ') from jsonb_array_elements((:'varias'::jsonb) -> 'asignaciones') a),
  '1.º A, 1.º B, 2.º A', 'ordenadas por grado y sección');
select ok((select bool_and((a ->> 'tipo') = 'CURSO' and (a ->> 'inicio')::date = make_date(:y, 1, 2) and (a ->> 'fin')::date = make_date(:y, 12, 30))
             from jsonb_array_elements((:'varias'::jsonb) -> 'asignaciones') a),
  'todas con el mismo tipo y, sin fechas, todo el año');
select pg_temp.actuar_como_postgres();
select is((select count(*)::int from app.auditoria where accion = 'asignacion_docente.crear'
            and entidad_id in (select id::text from app.asignacion_docente where cuenta_id = :'doc')), 3,
  'un registro de auditoría por aula');
select pg_temp.actuar_como(:'admin', :'s_admin');
select is(api.asignaciones_docentes_crear('dddddddd-0000-0000-0000-000000000601', :'doc',
  array[:'a2a', :'a1b', :'a1a']::uuid[], 'CURSO', null, null), :'varias'::jsonb, 'el reintento devuelve lo mismo');
select is(pg_temp.asignaciones(:'doc', null), 3, 'y no duplica');
select is(jsonb_array_length(api.asignaciones_docentes_crear(gen_random_uuid(), :'doc2', array[:'a1a', :'a1a']::uuid[], 'TUTORIA', null, null)
            -> 'asignaciones'), 1, 'un aula repetida en la lista cuenta una vez');

select throws_ok(format($$ select api.asignaciones_docentes_crear(gen_random_uuid(), %L, array[%L, %L, %L]::uuid[], 'CURSO', null, null) $$,
                        :'doc', :'a2b', :'a1b', :'a1a'),
  'PT409', 'No se guardó nada: el docente ya tiene esa asignación en 1.º A y 1.º B durante esas fechas.',
  'si alguna aula choca, el mensaje nombra todas las que chocan');
select is(pg_temp.asignaciones(:'doc', :'a2b'), 0, 'y no se guarda ninguna (tampoco la que no chocaba)');
select throws_ok(format($$ select api.asignaciones_docentes_crear(gen_random_uuid(), %L, array[%L, %L]::uuid[], 'TUTORIA', null, null) $$,
                        :'doc', :'a2b', :'a2c'),
  'PT409', 'No se guardó nada: está inhabilitada 2.º C.', 'un aula inhabilitada también impide guardar');
select is(pg_temp.asignaciones(:'doc', :'a2b'), 0, 'tampoco en ese caso se guarda la otra');
select lives_ok(format($$ select api.asignaciones_docentes_crear(gen_random_uuid(), %L, array[%L]::uuid[], 'TUTORIA', null, null) $$, :'doc', :'a2b'),
  'otra asignación válida sí se guarda');

select throws_ok(format($$ select api.asignaciones_docentes_crear(gen_random_uuid(), %L, array[%L, %L]::uuid[], 'CURSO', null, null) $$,
                        :'doc2', :'a2b', :'otro_anio'),
  'PT422', 'Las aulas elegidas deben ser del mismo año escolar.', 'todas las aulas del mismo año');
select throws_ok(format($$ select api.asignaciones_docentes_crear(gen_random_uuid(), %L, '{}'::uuid[], 'CURSO', null, null) $$, :'doc2'),
  'PT422', 'Indica el docente y al menos un aula.', 'al menos un aula');
select throws_ok(format($$ select api.asignaciones_docentes_crear(gen_random_uuid(), %L,
                          array(select gen_random_uuid() from generate_series(1, 41)), 'CURSO', null, null) $$, :'doc2'),
  'PT422', 'Elige como máximo 40 aulas a la vez.', 'con un límite');
select throws_ok(format($$ select api.asignaciones_docentes_crear(gen_random_uuid(), %L, array[%L]::uuid[], 'CURSO', null, null) $$,
                        :'doc2', gen_random_uuid()), 'PT404', null, 'un aula que no existe');
select throws_ok(format($$ select api.asignaciones_docentes_crear(gen_random_uuid(), %L, array[%L]::uuid[], 'CURSO', null, null) $$,
                        :'aux', :'a2b'), 'PT422', 'La cuenta no tiene el rol de docente.', 'solo a cuentas con rol de docente');
select pg_temp.actuar_como(:'aux', :'s_aux');
select throws_ok(format($$ select api.asignaciones_docentes_crear(gen_random_uuid(), %L, array[%L]::uuid[], 'CURSO', null, null) $$,
                        :'doc2', :'a2b'), 'PT403', null, 'solo el administrador asigna');

select * from finish();
rollback;
