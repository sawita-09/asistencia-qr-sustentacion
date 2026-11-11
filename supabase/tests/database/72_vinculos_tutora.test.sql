-- La tutora resuelve los vínculos de apoderados de su aula de tutoría (N-210, matriz §5).
-- Ve, aprueba, rechaza y revoca solo las solicitudes de estudiantes de su aula; las de otra
-- aula no existen para ella; un docente sin tutoría no tiene bandeja; recibe el aviso de una
-- solicitud nueva de su aula; nadie resuelve su propia solicitud (N-118). El auxiliar no pierde nada.
begin;
create extension if not exists pgtap with schema extensions;
\ir ../ayudantes/autenticacion.psql
select plan(22);

select pg_temp.crear_personal('admin@prueba.local', array['ADMIN']) as admin \gset
select pg_temp.crear_sesion(:'admin') as s_admin \gset
select pg_temp.crear_personal('aux@prueba.local', array['AUXILIAR']) as aux \gset
select pg_temp.crear_sesion(:'aux') as s_aux \gset
select pg_temp.crear_personal('tutora@prueba.local', array['DOCENTE']) as tutora \gset
select pg_temp.crear_sesion(:'tutora') as s_tutora \gset
select pg_temp.crear_personal('tutorb@prueba.local', array['DOCENTE']) as tutorb \gset
select pg_temp.crear_sesion(:'tutorb') as s_tutorb \gset
select pg_temp.crear_personal('curso@prueba.local', array['DOCENTE']) as curso \gset
select pg_temp.crear_sesion(:'curso') as s_curso \gset

create function pg_temp.hoy() returns date language sql security definer set search_path = '' as $$ select app.fecha_escolar(); $$;
select pg_temp.actuar_como(:'admin', :'s_admin');
select extract(year from pg_temp.hoy())::int as y \gset
select api.anio_crear(gen_random_uuid(), :y, make_date(:y, 1, 2), make_date(:y, 12, 30)) as anio_json \gset
select (:'anio_json'::jsonb) ->> 'id' as anio \gset
select ((:'anio_json'::jsonb) ->> 'inicio')::date as inicio \gset
select api.anio_activar(gen_random_uuid(), :'anio');
select api.aula_crear(gen_random_uuid(), :'anio', 1, 'A') ->> 'id' as a1a \gset
select api.aula_crear(gen_random_uuid(), :'anio', 1, 'B') ->> 'id' as a1b \gset
select api.asignacion_docente_crear(gen_random_uuid(), :'tutora', :'a1a', 'TUTORIA');
select api.asignacion_docente_crear(gen_random_uuid(), :'tutorb', :'a1b', 'TUTORIA');
select api.asignacion_docente_crear(gen_random_uuid(), :'curso', :'a1a', 'CURSO');
select pg_temp.actuar_como(:'aux', :'s_aux');
select api.estudiante_registrar(gen_random_uuid(), 'Quispe', 'Ana', '2012-05-01', 'DNI', '70100001', :'a1a', :'inicio') -> 'estudiante' ->> 'id' as e1 \gset
select api.estudiante_registrar(gen_random_uuid(), 'Rojas', 'Luis', '2012-06-01', 'DNI', '70100002', :'a1b', :'inicio') -> 'estudiante' ->> 'id' as e2 \gset
select api.estudiante_registrar(gen_random_uuid(), 'Salas', 'Eva', '2012-07-01', 'DNI', '70100003', :'a1a', :'inicio') -> 'estudiante' ->> 'id' as e3 \gset
select pg_temp.actuar_como_postgres();

create function pg_temp.familia(p_correo text) returns uuid language plpgsql as $$
declare v uuid := pg_temp.crear_usuario(p_correo);
begin
  insert into app.cuenta (id, tipo, nombres, apellidos) values (v, 'FAMILIA', 'Rosa', 'Prueba');
  insert into app.apoderado values (v, 'DNI', '41234567', '987654321', (app.aviso_privacidad_vigente()).version, now());
  return v;
end; $$;
create function pg_temp.solicitud(p_apoderado uuid, p_estudiante uuid) returns uuid language sql as $$
  insert into app.vinculo_apoderado (apoderado_id, estudiante_id, parentesco, identificado_con, grado, seccion, aula_id, solicitado_en)
  select p_apoderado, p_estudiante, 'MADRE', 'DNI', x.grado, x.seccion, x.id, now()
    from app.asignacion_estudiante s join app.aula x on x.id = s.aula_id
   where s.estudiante_id = p_estudiante limit 1
  returning id; $$;

select pg_temp.familia('rosa@familia.pe') as f1 \gset
select pg_temp.familia('juan@familia.pe') as f2 \gset
select pg_temp.familia('eva@familia.pe') as f3 \gset
-- La tutora también es madre de Eva, de su propia aula (N-118).
insert into app.apoderado values (:'tutora', 'DNI', '41112222', '912345678', (app.aviso_privacidad_vigente()).version, now());
select pg_temp.solicitud(:'f1', :'e1') as v1 \gset
select pg_temp.solicitud(:'f2', :'e2') as v2 \gset
select pg_temp.solicitud(:'f3', :'e3') as v3 \gset
select pg_temp.solicitud(:'tutora', :'e3') as v4 \gset

-- Aviso de solicitud nueva (N-181 + N-210) ------------------------------------------------------------------
select is((select count(*)::int from app.aviso_interno where destinatario_id = :'tutora' and referencia ->> 'vinculo_id' = :'v1'), 1,
  'la tutora recibe el aviso de una solicitud de su aula');
select is((select count(*)::int from app.aviso_interno where destinatario_id = :'tutora' and referencia ->> 'vinculo_id' = :'v2'), 0,
  'y no el de otra aula');
select is((select count(*)::int from app.aviso_interno where destinatario_id = :'curso' and referencia ->> 'vinculo_id' = :'v1'), 0,
  'el docente que solo dicta un curso en el aula no lo recibe');
select is((select count(*)::int from app.aviso_interno where destinatario_id = :'aux' and referencia ->> 'vinculo_id' = :'v2'), 1,
  'el auxiliar sigue recibiéndolos todos');

-- Bandeja y contador de la tutora ------------------------------------------------------------------------------
select pg_temp.actuar_como(:'tutora', :'s_tutora');
select is((api.vinculos_contador() ->> 'pendientes')::int, 3, 'su contador cuenta solo las pendientes de su aula');
select api.vinculos_listar() as lista \gset
select is((select count(*)::int from jsonb_array_elements((:'lista'::jsonb) -> 'filas') f where f ->> 'id' = :'v2'), 0,
  'la bandeja no muestra solicitudes de otra aula');
select is(((:'lista'::jsonb) -> 'conteos' ->> 'pendientes')::int, 3, 'y los conteos son de su aula');
select throws_ok(format($$ select api.vinculo_detalle(%L) $$, :'v2'), 'PT404', 'La solicitud no existe.',
  'una solicitud de otra aula no existe para ella');
select is((api.vinculo_detalle(:'v1') -> 'acciones' ->> 'aprobar')::boolean, true, 'en su aula se le ofrece aprobar');

-- Aprobar, rechazar y revocar en su aula; nada fuera ------------------------------------------------------------
select is(api.vinculo_aprobar(gen_random_uuid(), :'v1', 'LLAMADA') ->> 'estado', 'APROBADO', 'la tutora aprueba en su aula');
select pg_temp.actuar_como_postgres();
select is((select aprobado_por from app.vinculo_apoderado where id = :'v1'), :'tutora'::uuid, 'queda como quien aprobó');
select pg_temp.actuar_como(:'tutora', :'s_tutora');
select throws_ok(format($$ select api.vinculo_aprobar(gen_random_uuid(), %L, 'LLAMADA') $$, :'v2'), 'PT404', 'La solicitud no existe.',
  'no aprueba una de otra aula');
select throws_ok(format($$ select api.vinculo_rechazar(gen_random_uuid(), %L, 'No corresponde') $$, :'v2'), 'PT404', 'La solicitud no existe.',
  'ni la rechaza');
select is(api.vinculo_rechazar(gen_random_uuid(), :'v3', 'No es la madre') ->> 'estado', 'RECHAZADO', 'rechaza en su aula');
select is(api.vinculo_revocar(gen_random_uuid(), :'v1', 'Cambio de apoderado') ->> 'estado', 'REVOCADO', 'y revoca en su aula');
select throws_ok(format($$ select api.vinculo_aprobar(gen_random_uuid(), %L, 'PRESENCIAL') $$, :'v4'), 'PT403', null,
  'no aprueba su propia solicitud (N-118)');

-- Apoderados en la ficha ----------------------------------------------------------------------------------------
select is(jsonb_array_length(api.estudiante_apoderados(:'e3')), 1, 've los apoderados de un estudiante de su aula');
select throws_ok(format($$ select api.estudiante_apoderados(%L) $$, :'e2'), 'PT403', null,
  'no los de otra aula');

-- Docente sin tutoría y el auxiliar -------------------------------------------------------------------------------
select pg_temp.actuar_como(:'curso', :'s_curso');
select is((api.vinculos_contador() ->> 'pendientes')::int, 0, 'un docente sin tutoría tiene contador cero');
select throws_ok($$ select api.vinculos_listar() $$, 'PT403', null, 'y no tiene bandeja');
select pg_temp.actuar_como(:'aux', :'s_aux');
select is((api.vinculos_contador() ->> 'pendientes')::int, 2, 'el auxiliar cuenta las pendientes de todas las aulas');
select is(api.vinculo_aprobar(gen_random_uuid(), :'v2', 'PRESENCIAL') ->> 'estado', 'APROBADO', 'y aprueba en cualquier aula');

select * from finish();
rollback;
