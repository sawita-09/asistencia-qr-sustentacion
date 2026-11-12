-- Solicitudes de apoderados antes del primer día (N-215): con la nómina cargada para un año que
-- todavía no empieza, el apoderado ya puede solicitar el vínculo (el aula es la próxima del
-- estudiante) y lo resuelven el auxiliar o la tutora que tendrá el aula el primer día. Un tutor que
-- empieza después del primer día todavía no tiene bandeja.
begin;
create extension if not exists pgtap with schema extensions;
\ir ../ayudantes/autenticacion.psql
select plan(24);

select pg_temp.crear_personal('admin@prueba.local', array['ADMIN']) as admin \gset
select pg_temp.crear_sesion(:'admin') as s_admin \gset
select pg_temp.crear_personal('aux@prueba.local', array['AUXILIAR']) as aux \gset
select pg_temp.crear_sesion(:'aux') as s_aux \gset
select pg_temp.crear_personal('tutora@prueba.local', array['DOCENTE']) as tutora \gset
select pg_temp.crear_sesion(:'tutora') as s_tutora \gset
select pg_temp.crear_personal('tutorb@prueba.local', array['DOCENTE']) as tutorb \gset
select pg_temp.crear_personal('despues@prueba.local', array['DOCENTE']) as despues \gset
select pg_temp.crear_sesion(:'despues') as s_despues \gset
select pg_temp.crear_personal('curso@prueba.local', array['DOCENTE']) as curso \gset
select pg_temp.crear_sesion(:'curso') as s_curso \gset

create function pg_temp.hoy() returns date language sql security definer set search_path = '' as $$ select app.fecha_escolar(); $$;

-- Un año que empieza mañana (o el 1 de enero, si hoy es 30 o 31 de diciembre).
select pg_temp.actuar_como(:'admin', :'s_admin');
select extract(year from pg_temp.hoy() + 2)::int as y \gset
select greatest(pg_temp.hoy() + 1, make_date(:y, 1, 1)) as inicio \gset
select api.anio_crear(gen_random_uuid(), :y, :'inicio', make_date(:y, 12, 31)) ->> 'id' as anio \gset
select api.anio_activar(gen_random_uuid(), :'anio');
select api.aula_crear(gen_random_uuid(), :'anio', 5, 'A') ->> 'id' as a5a \gset
select api.aula_crear(gen_random_uuid(), :'anio', 5, 'B') ->> 'id' as a5b \gset
select api.aula_crear(gen_random_uuid(), :'anio', 5, 'C') ->> 'id' as a5c \gset
select api.asignacion_docente_crear(gen_random_uuid(), :'tutora', :'a5a', 'TUTORIA');
select api.asignacion_docente_crear(gen_random_uuid(), :'tutorb', :'a5b', 'TUTORIA');
select api.asignacion_docente_crear(gen_random_uuid(), :'curso', :'a5a', 'CURSO');
-- Tutor que recibe el aula un día después del primer día, y estudiante que se incorpora ese día.
select api.asignacion_docente_crear(gen_random_uuid(), :'despues', :'a5c', 'TUTORIA', :'inicio'::date + 1);
select pg_temp.actuar_como(:'aux', :'s_aux');
select api.estudiante_registrar(gen_random_uuid(), 'Quispe', 'Ana', '2010-05-01', 'DNI', '70300001', :'a5a', :'inicio') -> 'estudiante' ->> 'id' as e1 \gset
select api.estudiante_registrar(gen_random_uuid(), 'Rojas', 'Luis', '2010-06-01', 'DNI', '70300002', :'a5b', :'inicio') -> 'estudiante' ->> 'id' as e2 \gset
select api.estudiante_registrar(gen_random_uuid(), 'Salas', 'Eva', '2010-07-01', 'DNI', '70300003', :'a5c', :'inicio'::date + 1) -> 'estudiante' ->> 'id' as e3 \gset
select pg_temp.actuar_como_postgres();

create function pg_temp.familia(p_correo text) returns uuid language plpgsql as $$
declare v uuid := pg_temp.crear_usuario(p_correo);
begin
  insert into app.cuenta (id, tipo, nombres, apellidos) values (v, 'FAMILIA', 'Rosa', 'Prueba');
  insert into app.apoderado values (v, 'DNI', '41234567', '987654321', (app.aviso_privacidad_vigente()).version, now());
  return v;
end; $$;
select pg_temp.familia('rosa@familia.pe') as f1 \gset
select pg_temp.crear_sesion(:'f1') as s_f1 \gset
select pg_temp.familia('juan@familia.pe') as f2 \gset
select pg_temp.crear_sesion(:'f2') as s_f2 \gset
select pg_temp.familia('eva@familia.pe') as f3 \gset
select pg_temp.crear_sesion(:'f3') as s_f3 \gset

-- El apoderado solicita antes del primer día --------------------------------------------------------------------
select pg_temp.actuar_como(:'f1', :'s_f1');
select is(api.familia_solicitar_vinculo(gen_random_uuid(), '70300001', '2010-05-01', 5::smallint, 'B', 'MADRE') ->> 'estado',
  'NO_VERIFICADO', 'con otra sección no se verifica');
select api.familia_solicitar_vinculo(gen_random_uuid(), '70300001', '2010-05-01', 5::smallint, 'A', 'MADRE') as r1 \gset
select is(:'r1'::jsonb ->> 'estado', 'SOLICITADA', 'el apoderado solicita aunque el estudiante empiece mañana');
select :'r1'::jsonb ->> 'solicitud_id' as v1 \gset
select pg_temp.actuar_como(:'f2', :'s_f2');
select api.familia_solicitar_vinculo(gen_random_uuid(), '70300002', '2010-06-01', 5::smallint, 'B', 'PADRE') ->> 'solicitud_id' as v2 \gset
select pg_temp.actuar_como(:'f3', :'s_f3');
select api.familia_solicitar_vinculo(gen_random_uuid(), '70300003', '2010-07-01', 5::smallint, 'C', 'MADRE') as r3 \gset
select is(:'r3'::jsonb ->> 'estado', 'SOLICITADA', 'también la del estudiante que se incorpora después del primer día');
select :'r3'::jsonb ->> 'solicitud_id' as v3 \gset
select pg_temp.actuar_como_postgres();
select is((select aula_id from app.vinculo_apoderado where id = :'v1'), :'a5a'::uuid, 'la solicitud guarda el aula próxima');

-- Aviso de solicitud nueva ----------------------------------------------------------------------------------------
select is((select count(*)::int from app.aviso_interno where destinatario_id = :'tutora' and referencia ->> 'vinculo_id' = :'v1'), 1,
  'la tutora del primer día recibe el aviso');
select is((select count(*)::int from app.aviso_interno where destinatario_id = :'tutora' and referencia ->> 'vinculo_id' = :'v2'), 0,
  'y no el de otra aula');
select is((select count(*)::int from app.aviso_interno where destinatario_id = :'aux' and referencia ->> 'vinculo_id' = :'v2'), 1,
  'el auxiliar los recibe todos');
select is((select count(*)::int from app.aviso_interno where destinatario_id = :'despues' and referencia ->> 'vinculo_id' = :'v3'), 0,
  'el tutor que empieza después del primer día todavía no lo recibe');

-- La tutora del primer día ya tiene su bandeja ---------------------------------------------------------------------
select pg_temp.actuar_como(:'tutora', :'s_tutora');
select api.mis_asignaciones_docentes() -> 0 as mia \gset
select is((:'mia'::jsonb ->> 'vigente')::boolean, false, 'su tutoría todavía no está vigente');
select is((:'mia'::jsonb ->> 'vigente_al_empezar')::boolean, true, 'pero rige el primer día');
select is((api.vinculos_contador() ->> 'pendientes')::int, 1, 'su contador cuenta la solicitud de su aula');
select is(jsonb_array_length(api.vinculos_listar() -> 'filas'), 1, 'y su bandeja la muestra');
select api.vinculo_detalle(:'v1') as d1 \gset
select is((:'d1'::jsonb -> 'acciones' ->> 'aprobar')::boolean, true, 'se le ofrece aprobar');
select ok((:'d1'::jsonb -> 'estudiante_detalle' ->> 'aula_actual') is not null, 'con el aula del estudiante');
select throws_ok(format($$ select api.vinculo_detalle(%L) $$, :'v2'), 'PT404', 'La solicitud no existe.',
  'una solicitud de otra aula no existe para ella');
select is(api.vinculo_aprobar(gen_random_uuid(), :'v1', 'PRESENCIAL') ->> 'estado', 'APROBADO', 'y aprueba antes del primer día');

-- El apoderado ya ve a su hijo --------------------------------------------------------------------------------------
select pg_temp.actuar_como(:'f1', :'s_f1');
select api.familia_estudiantes() -> 0 as hijo \gset
select ok((:'hijo'::jsonb ->> 'aula') is not null, 'el apoderado ve a su hijo con el aula que tendrá');
select is(:'hijo'::jsonb -> 'hoy' ->> 'estado', 'SIN_AULA', 'y hoy todavía sin asistencia');

-- Quien no es tutor el primer día no tiene bandeja --------------------------------------------------------------------
select pg_temp.actuar_como(:'despues', :'s_despues');
select is((api.mis_asignaciones_docentes() -> 0 ->> 'vigente_al_empezar')::boolean, false,
  'la tutoría que empieza después del primer día no rige todavía');
select is((api.vinculos_contador() ->> 'pendientes')::int, 0, 'ese tutor tiene contador cero');
select throws_ok($$ select api.vinculos_listar() $$, 'PT403', null, 'y no tiene bandeja');
select pg_temp.actuar_como(:'curso', :'s_curso');
select throws_ok($$ select api.vinculos_listar() $$, 'PT403', null, 'tampoco el docente que solo dicta un curso');

-- El auxiliar resuelve todas ---------------------------------------------------------------------------------------
select pg_temp.actuar_como(:'aux', :'s_aux');
select is((api.vinculos_contador() ->> 'pendientes')::int, 2, 'el auxiliar cuenta las pendientes de todas las aulas');
select is(api.vinculo_aprobar(gen_random_uuid(), :'v3', 'LLAMADA') ->> 'estado', 'APROBADO',
  'y aprueba la del estudiante que todavía no se incorpora');

select * from finish();
rollback;
