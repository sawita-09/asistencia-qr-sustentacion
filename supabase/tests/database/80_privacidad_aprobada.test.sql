-- Aviso de privacidad aprobado por la Dirección (N-115) y autorización escrita para vincular a
-- quien no es padre, madre ni tutor legal (N-223). El aviso vigente ya no es borrador y dice la
-- regla; un registro con la versión del borrador se rechaza; a un tío, un abuelo, un hermano
-- mayor u «otro» no se le aprueba sin dejar constancia de la autorización; a madre, padre y
-- tutor se les aprueba como antes, también con la llamada de cuatro parámetros.
begin;
create extension if not exists pgtap with schema extensions;
\ir ../ayudantes/autenticacion.psql
select plan(19);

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
select pg_temp.actuar_como_postgres();

-- El aviso vigente (N-115) --------------------------------------------------------------------------------------
select is((app.aviso_privacidad_vigente()).version, '2026-11-18', 'rige la versión aprobada el 18-11-2026');
select is((app.aviso_privacidad_vigente()).borrador, false, 'y ya no es borrador');
select ok((app.aviso_privacidad_vigente()).texto not like '%BORRADOR%', 'el texto no dice «borrador»');
select ok((app.aviso_privacidad_vigente()).texto like '%autorización escrita%', 'dice que otro familiar necesita autorización escrita');
select ok((app.aviso_privacidad_vigente()).texto like '%Autoridad Nacional de Protección de Datos Personales%',
  'y a dónde acudir si no se atiende un pedido');
select is(api.familia_aviso_privacidad() ->> 'version', '2026-11-18', 'el registro público muestra esa versión');
select is(api.familia_aviso_privacidad() ->> 'borrador', 'false', 'como aprobada');
select throws_ok($$ select app.datos_apoderado('DNI', '41234567', '987654321', '2026-10-24-borrador') $$, 'PT422', null,
  'un registro que acepta el borrador anterior se rechaza: debe aceptar el aprobado');
select lives_ok($$ select app.datos_apoderado('DNI', '41234567', '987654321', '2026-11-18') $$, 'y con la versión aprobada pasa');

-- Autorización escrita (N-223) ----------------------------------------------------------------------------------
create function pg_temp.familia(p_correo text, p_documento text) returns uuid language plpgsql as $$
declare v uuid := pg_temp.crear_usuario(p_correo);
begin
  insert into app.cuenta (id, tipo, nombres, apellidos) values (v, 'FAMILIA', 'Rosa', 'Prueba');
  insert into app.apoderado values (v, 'DNI', p_documento, '987654321', (app.aviso_privacidad_vigente()).version, now());
  return v;
end; $$;
create function pg_temp.solicitud(p_apoderado uuid, p_estudiante uuid, p_parentesco text) returns uuid language sql as $$
  insert into app.vinculo_apoderado (apoderado_id, estudiante_id, parentesco, parentesco_otro, identificado_con, grado, seccion, aula_id, solicitado_en)
  select p_apoderado, p_estudiante, p_parentesco, case when p_parentesco = 'OTRO' then 'Madrina' end, 'DNI', x.grado, x.seccion, x.id, now()
    from app.asignacion_estudiante s join app.aula x on x.id = s.aula_id
   where s.estudiante_id = p_estudiante limit 1
  returning id; $$;

select pg_temp.solicitud(pg_temp.familia('madre@familia.pe', '41000001'), :'e1', 'MADRE') as v_madre \gset
select pg_temp.solicitud(pg_temp.familia('tutor@familia.pe', '41000002'), :'e1', 'TUTOR_LEGAL') as v_tutor \gset
select pg_temp.solicitud(pg_temp.familia('tio@familia.pe', '41000003'), :'e1', 'TIO') as v_tio \gset
select pg_temp.solicitud(pg_temp.familia('abuela@familia.pe', '41000004'), :'e1', 'ABUELO') as v_abuela \gset
select pg_temp.solicitud(pg_temp.familia('hermano@familia.pe', '41000005'), :'e1', 'HERMANO_MAYOR') as v_hermano \gset
select pg_temp.solicitud(pg_temp.familia('otro@familia.pe', '41000006'), :'e1', 'OTRO') as v_otro \gset

select pg_temp.actuar_como(:'aux', :'s_aux');
select is(api.vinculo_detalle(:'v_madre') ->> 'requiere_autorizacion', 'false', 'a la madre no se le pide autorización');
select is(api.vinculo_detalle(:'v_tio') ->> 'requiere_autorizacion', 'true', 'al tío sí');
select throws_ok(format($$ select api.vinculo_aprobar(gen_random_uuid(), %L, 'PRESENCIAL') $$, :'v_tio'), 'PT422',
  'Quien solicita no es el padre, la madre ni el tutor legal: para aprobar hace falta la autorización escrita de uno de ellos.',
  'sin la autorización escrita no se aprueba al tío');
select throws_ok(format($$ select api.vinculo_aprobar(gen_random_uuid(), %L, 'PRESENCIAL', null, false) $$, :'v_abuela'), 'PT422', null,
  'ni a la abuela');
select throws_ok(format($$ select api.vinculo_aprobar(gen_random_uuid(), %L, 'LLAMADA', null, null) $$, :'v_hermano'), 'PT422', null,
  'ni al hermano mayor (un nulo cuenta como «no»)');
select throws_ok(format($$ select api.vinculo_aprobar(gen_random_uuid(), %L, 'FICHA_MATRICULA') $$, :'v_otro'), 'PT422', null,
  'ni a «otro»');
select is(api.vinculo_aprobar(gen_random_uuid(), :'v_tio', 'PRESENCIAL', null, true) ->> 'autorizacion_escrita', 'true',
  'con la autorización se aprueba y queda la constancia');
select is(api.vinculo_aprobar(gen_random_uuid(), :'v_madre', 'LLAMADA') ->> 'estado', 'APROBADO',
  'a la madre se la aprueba como antes, con la llamada de cuatro parámetros');
select is(api.vinculo_aprobar(gen_random_uuid(), :'v_tutor', 'PRESENCIAL', null, true) ->> 'autorizacion_escrita', 'false',
  'al tutor legal no le queda constancia aunque se marque: no aplica');
select pg_temp.actuar_como_postgres();
select is((select string_agg((a.despues ->> 'autorizacion_escrita'), ',' order by a.despues ->> 'autorizacion_escrita')
             from app.auditoria a
            where a.accion = 'vinculo.aprobar' and a.entidad_id in (:'v_madre', :'v_tutor', :'v_tio')), 'false,false,true',
  'la auditoría guarda si hubo autorización escrita');

select * from finish();
rollback;
