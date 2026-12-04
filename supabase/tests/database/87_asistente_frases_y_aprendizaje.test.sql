-- Asistente: frases filtradas (90 días), corrección del administrador, aprendizaje y
-- recomendadas por perfil (Base §6.17, RF-ASE-13 a 16, N-242, ADR-21).
begin;
create extension if not exists pgtap with schema extensions;
\ir ../ayudantes/autenticacion.psql
select plan(35);

select pg_temp.crear_personal('admin@prueba.local', array['ADMIN']) as admin \gset
select pg_temp.crear_sesion(:'admin') as s_admin \gset
select pg_temp.crear_personal('aux1@prueba.local', array['AUXILIAR']) as aux1 \gset
select pg_temp.crear_sesion(:'aux1') as s_aux1 \gset
select pg_temp.crear_personal('aux2@prueba.local', array['AUXILIAR']) as aux2 \gset
select pg_temp.crear_sesion(:'aux2') as s_aux2 \gset
select pg_temp.crear_personal('tutora@prueba.local', array['DOCENTE']) as tutora \gset
select pg_temp.crear_sesion(:'tutora') as s_tutora \gset
select pg_temp.crear_personal('curso@prueba.local', array['DOCENTE']) as curso \gset
select pg_temp.crear_sesion(:'curso') as s_curso \gset

select extract(year from app.fecha_escolar())::int as y \gset
select pg_temp.actuar_como(:'admin', :'s_admin');
select api.anio_crear(gen_random_uuid(), :y, make_date(:y, 1, 2), make_date(:y, 12, 30)) ->> 'id' as anio \gset
select api.anio_activar(gen_random_uuid(), :'anio');
select api.aula_crear(gen_random_uuid(), :'anio', 5, 'A') ->> 'id' as a5a \gset
select api.asignacion_docente_crear(gen_random_uuid(), :'tutora', :'a5a', 'TUTORIA') is not null as ok1 \gset
select api.asignacion_docente_crear(gen_random_uuid(), :'curso', :'a5a', 'CURSO') is not null as ok2 \gset

-- Permisos -------------------------------------------------------------------------------------------------
select ok(has_function_privilege('service_role', 'api.asistente_ejemplos()', 'EXECUTE')
          and not has_function_privilege('authenticated', 'api.asistente_ejemplos()', 'EXECUTE')
          and not has_function_privilege('anon', 'api.asistente_ejemplos()', 'EXECUTE'),
  'las frases corregidas de todos solo las pide el backend (service_role)');
select ok(not has_function_privilege('anon', 'api.asistente_preguntas(text, boolean, integer)', 'EXECUTE')
          and not has_function_privilege('anon', 'api.asistente_recomendadas(text, integer)', 'EXECUTE'),
  'anon no ejecuta las funciones nuevas');
select ok(not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                       where n.nspname = 'api' and p.proname = 'asistente_registrar' and p.pronargs = 4),
  'la versión sin frase ya no existe (no hay dos asistente_registrar)');

-- Perfil -----------------------------------------------------------------------------------------------------
select pg_temp.actuar_como_postgres();
select is(app.asistente_perfil(:'admin'), 'ADMIN', 'perfil del administrador');
select is(app.asistente_perfil(:'aux1'), 'AUXILIAR', 'perfil del auxiliar');
select is(app.asistente_perfil(:'tutora'), 'TUTOR', 'un docente con tutoría es TUTOR');
select is(app.asistente_perfil(:'curso'), 'DOCENTE', 'un docente sin tutoría es DOCENTE');

-- Registro con frase -----------------------------------------------------------------------------------------
select pg_temp.actuar_como(:'aux1', :'s_aux1');
select api.asistente_registrar('faltas_quienes', '{"cuando": "hoy", "aula": "5A"}', true, 5,
                               'q alumnos faltaron hoy en 5A') as u1 \gset
select api.asistente_registrar('faltas_quienes', '{"cuando": "hoy"}', true, 5, 'quienes faltaron hoy') as u2 \gset
select api.asistente_registrar('estudiante_mes', '{"cuando": "este_mes"}', true, 5,
                               'hubo muchas faltas esta semana?') as u3 \gset
select api.asistente_registrar('faltas_cuantas', '{}', true, 5, 'el dni 70000011 vino?') as u4 \gset
select api.asistente_registrar('faltas_cuantas', '{}', true, 5, E'linea\nnueva') as u5 \gset
select pg_temp.actuar_como(:'aux2', :'s_aux2');
select api.asistente_registrar('faltas_quienes', '{"cuando": "hoy", "aula": "3B"}', true, 5,
                               'quienes faltaron hoy en 3B') as u6 \gset
select pg_temp.actuar_como(:'tutora', :'s_tutora');
select api.asistente_registrar('ranking_faltas', '{"cuando": "este_mes"}', true, 5,
                               'quien falta mas en mi aula') as u7 \gset

select pg_temp.actuar_como_postgres();
select is((select frase from app.asistente_uso where id = :'u1'), 'q alumnos faltaron hoy en 5A',
  'se guarda la frase filtrada');
select is((select perfil from app.asistente_uso where id = :'u1'), 'AUXILIAR', 'y el perfil de quien pregunta');
select is((select perfil from app.asistente_uso where id = :'u7'), 'TUTOR', 'la tutora queda como TUTOR');
select ok((select frase is null from app.asistente_uso where id = :'u4'),
  'con un número de 8 cifras (DNI o teléfono) la pregunta se registra SIN la frase');
select is((select frase from app.asistente_uso where id = :'u5'), 'linea nueva',
  'los saltos de línea se reemplazan por espacios');
select throws_ok($$ insert into app.asistente_uso (cuenta_id, intencion, entendida, tiempo_ms, frase)
                    select id, 'saludo', true, 1, 'mi celular 987654321' from app.cuenta limit 1 $$,
  '23514', null, 'la tabla misma rechaza una frase con 8 cifras seguidas');

-- 90 días: la frase se olvida, la fila queda ----------------------------------------------------------------
update app.asistente_uso set creado_en = clock_timestamp() - interval '91 days' where id = :'u2';
select pg_temp.actuar_como(:'aux1', :'s_aux1');
select api.asistente_registrar('saludo', '{}', true, 1, 'hola') is not null as _x \gset
select pg_temp.actuar_como_postgres();
select ok((select frase is null and intencion = 'faltas_quienes' from app.asistente_uso where id = :'u2'),
  'a los 90 días la frase se borra y la fila queda para las cuentas');

-- Apartado del administrador ---------------------------------------------------------------------------------
select pg_temp.actuar_como(:'aux1', :'s_aux1');
select throws_ok($$ select api.asistente_preguntas() $$, 'PT403', null, 'el auxiliar no ve las preguntas de otros');
select throws_ok(format('select api.asistente_corregir(%L, %L)', :'u3', 'faltas_cuantas'), 'PT403', null,
  'el auxiliar no corrige');
select throws_ok($$ select api.asistente_entrenamiento() $$, 'PT403', null, 'el auxiliar no descarga las frases');

select pg_temp.actuar_como_postgres();
select apellidos || ', ' || nombres as nombre_tutora from app.cuenta where id = :'tutora' \gset
select pg_temp.actuar_como(:'admin', :'s_admin');
select api.asistente_preguntas() as lista \gset
select is((:'lista'::jsonb -> 'preguntas' -> 0 ->> 'frase'), 'hola',
  'el administrador ve la frase, de la más reciente a la más vieja');
select ok((:'lista'::jsonb -> 'preguntas') @> jsonb_build_array(jsonb_build_object(
             'id', :'u7', 'perfil', 'TUTOR', 'persona', :'nombre_tutora')),
  'con el nombre y el perfil de quien preguntó');
select is((api.asistente_preguntas('TUTOR') -> 'preguntas' -> 0 ->> 'id'), :'u7', 'se filtra por perfil');
select throws_ok($$ select api.asistente_preguntas('DIRECTOR') $$, 'PT422', null, 'perfil desconocido');

-- Corrección y aprendizaje -----------------------------------------------------------------------------------
select is(api.asistente_corregir(:'u3', 'faltas_cuantas') ->> 'intencion_correcta', 'faltas_cuantas',
  'el administrador marca la intención correcta');
select pg_temp.actuar_como_postgres();
select ok((select revisado_por = :'admin' and revisado_en is not null from app.asistente_uso where id = :'u3'),
  'queda quién y cuándo la revisó');
select is((select count(*) from app.auditoria where accion = 'asistente.corregir' and entidad_id = :'u3')::int, 1,
  'la corrección queda en la auditoría');
select ok(not exists (select 1 from app.auditoria where accion = 'asistente.corregir'
                         and (antes::text like '%hubo muchas%' or despues::text like '%hubo muchas%')),
  'la auditoría no copia la frase');
select pg_temp.actuar_como(:'admin', :'s_admin');
select throws_ok(format('select api.asistente_corregir(%L, %L)', :'u2', 'faltas_cuantas'), 'PT409', null,
  'una pregunta sin frase no se corrige: no enseñaría nada');
select throws_ok(format('select api.asistente_corregir(%L, %L)', :'u3', 'Faltas; drop'), 'PT422', null,
  'intención con formato inválido');
select throws_ok(format('select api.asistente_corregir(%L, %L)', gen_random_uuid(), 'saludo'), 'PT404', null,
  'pregunta inexistente');
select is(api.asistente_entrenamiento(),
  jsonb_build_array(jsonb_build_object('frase', 'hubo muchas faltas esta semana?', 'intencion', 'faltas_cuantas')),
  'la descarga trae solo las frases corregidas, con su intención correcta');
select pg_temp.actuar_como_postgres();
select is(api.asistente_ejemplos(), app.asistente_frases_corregidas(),
  'el backend recibe las mismas frases corregidas');

-- Recomendadas por perfil ------------------------------------------------------------------------------------
select pg_temp.actuar_como(:'aux1', :'s_aux1');
select api.asistente_recomendadas() as rec \gset
select is(:'rec'::jsonb ->> 'perfil', 'AUXILIAR', 'cada uno recibe las de su perfil');
select is(:'rec'::jsonb -> 'preguntas' -> 0,
  jsonb_build_object('intencion', 'faltas_quienes', 'parametros', '{"cuando": "hoy"}'::jsonb, 'veces', 2, 'personas', 2),
  'la más común del perfil va primero, sin aula (vale para todos los auxiliares)');
select ok(not (:'rec'::jsonb -> 'preguntas') @> '[{"intencion": "estudiante_mes"}]'::jsonb,
  'una pregunta corregida (mal entendida) no se recomienda');
select is(api.asistente_recomendadas('TUTOR') ->> 'perfil', 'AUXILIAR',
  'un auxiliar no puede pedir las de otro perfil');
select pg_temp.actuar_como(:'admin', :'s_admin');
select is(api.asistente_recomendadas('TUTOR') -> 'preguntas' -> 0 ->> 'intencion', 'ranking_faltas',
  'el administrador ve las de cualquier perfil');

select * from finish();
rollback;
