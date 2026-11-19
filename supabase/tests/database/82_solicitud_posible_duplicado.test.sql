-- Marca de «posible duplicado» en las solicitudes de apoderados (N-220): otra cuenta con el
-- mismo documento tiene otra solicitud pendiente o aprobada del mismo estudiante. Solo la ve
-- el personal que revisa, en la bandeja y en el detalle.
begin;
create extension if not exists pgtap with schema extensions;
\ir ../ayudantes/autenticacion.psql
select plan(16);

select pg_temp.crear_personal('admin@prueba.local', array['ADMIN']) as admin \gset
select pg_temp.crear_sesion(:'admin') as s_admin \gset
select pg_temp.crear_personal('aux@prueba.local', array['AUXILIAR']) as aux \gset
select pg_temp.crear_sesion(:'aux') as s_aux \gset

create function pg_temp.hoy() returns date language sql security definer set search_path = '' as $$ select app.fecha_escolar(); $$;
select pg_temp.actuar_como(:'admin', :'s_admin');
select extract(year from pg_temp.hoy())::int as y \gset
select api.anio_crear(gen_random_uuid(), :y, make_date(:y, 1, 2), make_date(:y, 12, 30)) as anio_json \gset
select (:'anio_json'::jsonb) ->> 'id' as anio \gset
select ((:'anio_json'::jsonb) ->> 'inicio')::date as inicio \gset
select api.anio_activar(gen_random_uuid(), :'anio');
select api.aula_crear(gen_random_uuid(), :'anio', 1, 'A') ->> 'id' as a1a \gset
select pg_temp.actuar_como(:'aux', :'s_aux');
select api.estudiante_registrar(gen_random_uuid(), 'Quispe', 'Ana', '2012-05-01', 'DNI', '70100001', :'a1a', :'inicio') -> 'estudiante' ->> 'id' as e1 \gset
select api.estudiante_registrar(gen_random_uuid(), 'Rojas', 'Luis', '2012-06-01', 'DNI', '70100002', :'a1a', :'inicio') -> 'estudiante' ->> 'id' as e2 \gset
select pg_temp.actuar_como_postgres();

create function pg_temp.familia(p_correo text, p_tipo text, p_documento text) returns uuid language plpgsql as $$
declare v uuid := pg_temp.crear_usuario(p_correo);
begin
  insert into app.cuenta (id, tipo, nombres, apellidos) values (v, 'FAMILIA', 'Rosa', 'Prueba');
  insert into app.apoderado values (v, p_tipo, p_documento, '987654321', (app.aviso_privacidad_vigente()).version, now());
  return v;
end; $$;
create function pg_temp.solicitud(p_apoderado uuid, p_estudiante uuid, p_cuando timestamptz) returns uuid language sql as $$
  insert into app.vinculo_apoderado (apoderado_id, estudiante_id, parentesco, identificado_con, grado, seccion, aula_id, solicitado_en)
  select p_apoderado, p_estudiante, 'MADRE', 'DNI', x.grado, x.seccion, x.id, p_cuando
    from app.asignacion_estudiante s join app.aula x on x.id = s.aula_id
   where s.estudiante_id = p_estudiante limit 1
  returning id; $$;
create function pg_temp.marcada(p_id uuid) returns boolean language sql as $$
  select (f ->> 'posible_duplicado')::boolean
    from jsonb_array_elements(api.vinculos_listar('PENDIENTE') -> 'filas') f where f ->> 'id' = p_id::text; $$;

-- La misma madre con dos correos (mismo documento) pide al mismo estudiante; otra madre, con
-- otro documento, también; y la primera cuenta pide además a otro estudiante.
select pg_temp.familia('madre1@familia.pe', 'DNI', '41000001') as m1 \gset
select pg_temp.familia('madre2@familia.pe', 'DNI', '41000001') as m2 \gset
select pg_temp.familia('otra@familia.pe', 'DNI', '41000009') as otra \gset
select pg_temp.familia('extranjera@familia.pe', 'CE', '410000010') as ce \gset
select pg_temp.solicitud(:'m1', :'e1', now() - interval '2 days') as v1 \gset
select pg_temp.solicitud(:'m2', :'e1', now() - interval '1 day') as v2 \gset
select pg_temp.solicitud(:'otra', :'e1', now()) as v_otra \gset
select pg_temp.solicitud(:'m1', :'e2', now()) as v_e2 \gset
select pg_temp.solicitud(:'ce', :'e1', now()) as v_ce \gset

select ok(not has_function_privilege('authenticated', 'app.vinculo_posible_duplicado(uuid)', 'execute'), 'la función interna no se expone');

select pg_temp.actuar_como(:'aux', :'s_aux');
select is(api.vinculo_detalle(:'v2') -> 'posible_duplicado' ->> 'id', :'v1', 'el detalle de la segunda solicitud enlaza la primera');
select is(api.vinculo_detalle(:'v1') -> 'posible_duplicado' ->> 'id', :'v2', 'y el de la primera, la segunda');
select is(api.vinculo_detalle(:'v2') -> 'posible_duplicado' ->> 'estado', 'PENDIENTE', 'con su estado');
select is(api.vinculo_detalle(:'v_otra') ->> 'posible_duplicado', null, 'otro documento del mismo estudiante no es duplicado');
select is(api.vinculo_detalle(:'v_e2') ->> 'posible_duplicado', null, 'la misma cuenta con otro estudiante no es duplicado');
select is(api.vinculo_detalle(:'v_ce') ->> 'posible_duplicado', null, 'un carné de extranjería con otro número tampoco es duplicado');
select ok(pg_temp.marcada(:'v1') and pg_temp.marcada(:'v2'), 'la bandeja marca las dos solicitudes');
select ok(not pg_temp.marcada(:'v_otra') and not pg_temp.marcada(:'v_e2') and not pg_temp.marcada(:'v_ce'), 'y solo esas dos');

-- Al aprobar una, la otra sigue marcada (ya hay un vínculo aprobado con ese documento).
select is(api.vinculo_aprobar(gen_random_uuid(), :'v1', 'PRESENCIAL') ->> 'estado', 'APROBADO', 'se aprueba la primera');
select is(api.vinculo_detalle(:'v2') -> 'posible_duplicado' ->> 'estado', 'APROBADO', 'la pendiente avisa que la otra ya está aprobada');
select is(api.vinculo_detalle(:'v1') ->> 'posible_duplicado', null, 'una solicitud ya resuelta no lleva marca');

-- Al rechazar la duplicada, desaparece la marca.
select is(api.vinculo_rechazar(gen_random_uuid(), :'v2', 'Solicitud duplicada') ->> 'estado', 'RECHAZADO', 'se rechaza la duplicada');
select pg_temp.actuar_como_postgres();
select pg_temp.solicitud(:'m2', :'e2', now()) as v3 \gset
select pg_temp.actuar_como(:'aux', :'s_aux');
select is(api.vinculo_detalle(:'v3') -> 'posible_duplicado' ->> 'id', :'v_e2', 'una solicitud nueva de la otra cuenta vuelve a marcarse');
select pg_temp.actuar_como_postgres();
update app.vinculo_apoderado set estado = 'RETIRADO', resuelto_en = now() where id = :'v_e2';
select pg_temp.actuar_como(:'aux', :'s_aux');
select is(api.vinculo_detalle(:'v3') ->> 'posible_duplicado', null, 'una solicitud retirada o rechazada no cuenta');

-- El apoderado no recibe la marca en sus propios datos (N-99).
select pg_temp.actuar_como_postgres();
select ok(not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'api' and p.proname like 'familia%' and p.prosrc like '%posible_duplicado%'),
  'ninguna función de la familia devuelve la marca');

select * from finish();
rollback;
