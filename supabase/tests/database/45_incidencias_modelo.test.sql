-- Incidencias docentes: modelo, coherencia de estados, historial y visibilidad (RF-INC-01 a 05, N-84 a N-96).
begin;
create extension if not exists pgtap with schema extensions;
\ir ../ayudantes/autenticacion.psql
select plan(24);

select pg_temp.crear_personal('admin@prueba.local', array['ADMIN']) as admin \gset
select pg_temp.crear_sesion(:'admin') as s_admin \gset
select pg_temp.crear_personal('aux@prueba.local', array['AUXILIAR']) as aux \gset
select pg_temp.crear_personal('aux2@prueba.local', array['AUXILIAR']) as aux2 \gset
select pg_temp.crear_personal('doc@prueba.local', array['DOCENTE']) as doc \gset
select pg_temp.crear_personal('doc2@prueba.local', array['DOCENTE']) as doc2 \gset

create function pg_temp.hoy() returns date language sql security definer set search_path = '' as $$ select app.fecha_escolar(); $$;

select pg_temp.actuar_como(:'admin', :'s_admin');
select extract(year from pg_temp.hoy())::int as y \gset
select api.anio_crear(gen_random_uuid(), :y, make_date(:y, 1, 2), make_date(:y, 12, 30)) as anio_json \gset
select (:'anio_json'::jsonb) ->> 'id' as anio \gset
select ((:'anio_json'::jsonb) ->> 'inicio')::date as inicio \gset
select api.anio_activar(gen_random_uuid(), :'anio');
select api.aula_crear(gen_random_uuid(), :'anio', 1, 'A') ->> 'id' as a1a \gset
select pg_temp.actuar_como_postgres();

-- Estructura y privilegios ----------------------------------------------------------------------------------
select has_table('app', 'incidencia', 'existe la incidencia');
select has_table('app', 'incidencia_estudiante', 'existen sus estudiantes');
select has_table('app', 'incidencia_destinatario', 'existen sus destinatarios');
select has_table('app', 'incidencia_evento', 'existe su historial');
select ok(not has_table_privilege('authenticated', 'app.incidencia', 'SELECT'), 'authenticated no lee la tabla directamente');
select ok(not has_function_privilege('authenticated', 'app.incidencia_visible(uuid, uuid)', 'EXECUTE'), 'la visibilidad es interna');

create function pg_temp.incidencia(p_autor uuid) returns uuid language plpgsql as $$
declare v uuid;
begin
  insert into app.incidencia (aula_id, autor_id, curso, fecha, hora, observacion)
  values ((select id from app.aula limit 1), p_autor, 'Matemática', app.fecha_escolar(), '09:15', 'Se retiró del aula sin permiso')
  returning id into v;
  return v;
end; $$;

-- Datos del caso (N-86) ---------------------------------------------------------------------------------------
select throws_ok($$ insert into app.incidencia (aula_id, autor_id, curso, fecha, hora, observacion)
                    values ((select id from app.aula limit 1), (select id from app.cuenta limit 1), repeat('x', 81), current_date, '09:00', 'Observación') $$,
  '23514', null, 'el curso tiene como máximo 80 caracteres');
select throws_ok($$ insert into app.incidencia (aula_id, autor_id, curso, fecha, hora, observacion)
                    values ((select id from app.aula limit 1), (select id from app.cuenta limit 1), 'Arte', current_date, '09:00', repeat('x', 1001)) $$,
  '23514', null, 'la observación tiene como máximo 1000 caracteres');
select throws_ok($$ insert into app.incidencia (aula_id, autor_id, curso, fecha, hora, observacion)
                    values ((select id from app.aula limit 1), (select id from app.cuenta limit 1), 'Arte', current_date, '09:00', ' ab ') $$,
  '23514', null, 'la observación llega sin espacios sobrantes');
select lives_ok($$ insert into app.incidencia (aula_id, autor_id, curso, fecha, hora, observacion)
                   values ((select id from app.aula limit 1), (select id from app.cuenta limit 1), 'Arte', current_date, '09:00',
                           'Primera línea' || chr(10) || 'segunda línea') $$,
  'la observación admite saltos de línea');

-- Coherencia de estados (RF-INC-02, N-90) -----------------------------------------------------------------------
select pg_temp.incidencia(:'doc') as i1 \gset
select is((select estado from app.incidencia where id = :'i1'), 'PENDIENTE', 'nace pendiente');
select throws_ok(format($$ update app.incidencia set estado = 'EN_ATENCION' where id = %L $$, :'i1'),
  '23514', null, 'en atención exige un responsable');
select lives_ok(format($$ update app.incidencia set estado = 'EN_ATENCION', responsable_id = %L where id = %L $$, :'aux', :'i1'),
  'en atención con responsable');
select throws_ok(format($$ update app.incidencia set estado = 'RESUELTA' where id = %L $$, :'i1'),
  '23514', null, 'resolver exige el resultado');
select lives_ok(format($$ update app.incidencia set estado = 'RESUELTA', resultado = 'Se habló con el estudiante', resuelta_en = now() where id = %L $$, :'i1'),
  'resuelta con resultado');
select pg_temp.incidencia(:'doc') as i2 \gset
select throws_ok(format($$ update app.incidencia set estado = 'CANCELADA', cancelada_en = now() where id = %L $$, :'i2'),
  '23514', null, 'cancelar exige el motivo');
select throws_ok(format($$ update app.incidencia set estado = 'CANCELADA', motivo_cancelacion = 'Me equivoqué de aula', cancelada_en = now(),
                                                    responsable_id = %L where id = %L $$, :'aux', :'i2'),
  '23514', null, 'una cancelada no tiene responsable');

-- Historial: solo inserciones ------------------------------------------------------------------------------------
insert into app.incidencia_evento (incidencia_id, tipo, actor_id) values (:'i1', 'CREADA', :'doc');
select throws_ok(format($$ update app.incidencia_evento set tipo = 'NOTA' where incidencia_id = %L $$, :'i1'),
  'PT403', null, 'el historial no se modifica');
select throws_ok(format($$ delete from app.incidencia_evento where incidencia_id = %L $$, :'i1'),
  'PT403', null, 'el historial no se borra');
select throws_ok($$ insert into app.incidencia_evento (incidencia_id, tipo, actor_id)
                    values ((select id from app.incidencia limit 1), 'LEIDA', gen_random_uuid()) $$,
  '23514', null, 'leer no es un evento (RF-INC-02)');

-- Visibilidad (matriz §5) ---------------------------------------------------------------------------------------
insert into app.incidencia_destinatario (incidencia_id, cuenta_id) values (:'i2', :'aux');
select ok(app.incidencia_visible(:'doc', :'i2'), 'el autor ve su caso');
select ok(not app.incidencia_visible(:'doc2', :'i2'), 'otro docente no lo ve');
select ok(app.incidencia_visible(:'aux', :'i2') and not app.incidencia_visible(:'aux2', :'i2'),
  'el auxiliar ve solo los casos que recibe');
select ok(app.incidencia_visible(:'admin', :'i2'), 'el administrador ve todos');

select * from finish();
rollback;
