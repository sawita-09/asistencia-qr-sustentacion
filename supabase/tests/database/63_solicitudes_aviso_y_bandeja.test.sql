-- Solicitudes de apoderados: aviso en la campana al llegar, filtro por aula y conteos (F13d; N-181, N-182).
begin;
create extension if not exists pgtap with schema extensions;
\ir ../ayudantes/autenticacion.psql
select plan(17);

select pg_temp.crear_personal('admin@prueba.local', array['ADMIN']) as admin \gset
select pg_temp.crear_sesion(:'admin') as s_admin \gset
select pg_temp.crear_personal('aux@prueba.local', array['AUXILIAR']) as aux \gset
select pg_temp.crear_sesion(:'aux') as s_aux \gset
select pg_temp.crear_personal('aux.inactivo@prueba.local', array['AUXILIAR']) as aux_inactivo \gset
select pg_temp.crear_personal('doc@prueba.local', array['DOCENTE']) as doc \gset
select pg_temp.crear_sesion(:'doc') as s_doc \gset
update app.cuenta set estado = 'INACTIVA' where id = :'aux_inactivo';

create function pg_temp.hoy() returns date language sql security definer set search_path = '' as $$ select app.fecha_escolar(); $$;
select pg_temp.actuar_como(:'admin', :'s_admin');
select extract(year from pg_temp.hoy())::int as y \gset
select api.anio_crear(gen_random_uuid(), :y, make_date(:y, 1, 2), make_date(:y, 12, 30)) as anio_json \gset
select (:'anio_json'::jsonb) ->> 'id' as anio \gset
select ((:'anio_json'::jsonb) ->> 'inicio')::date as inicio \gset
select api.anio_activar(gen_random_uuid(), :'anio') is not null;
select api.aula_crear(gen_random_uuid(), :'anio', 1, 'A') ->> 'id' as a1a \gset
select api.aula_crear(gen_random_uuid(), :'anio', 2, 'B') ->> 'id' as a2b \gset
select pg_temp.actuar_como(:'aux', :'s_aux');
select api.estudiante_registrar(gen_random_uuid(), 'Quispe', 'Ana', '2012-05-01', 'DNI', '70000001', :'a1a', :'inicio') -> 'estudiante' ->> 'id' as e1 \gset
select api.estudiante_registrar(gen_random_uuid(), 'Rojas', 'Luis', '2012-06-01', 'DNI', '70000002', :'a2b', :'inicio') -> 'estudiante' ->> 'id' as e2 \gset
select pg_temp.actuar_como_postgres();

create function pg_temp.familia(p_correo text) returns uuid language plpgsql as $$
declare v uuid := pg_temp.crear_usuario(p_correo);
begin
  insert into app.cuenta (id, tipo, nombres, apellidos) values (v, 'FAMILIA', 'Rosa', 'Prueba');
  insert into app.apoderado values (v, 'DNI', '41234567', '987654321', (app.aviso_privacidad_vigente()).version, now());
  return v;
end; $$;
-- Como lo hace api.familia_solicitar_vinculo: la solicitud guarda el aula con la que coincidió.
create function pg_temp.solicitud(p_apoderado uuid, p_estudiante uuid, p_aula uuid, p_estado text default 'PENDIENTE') returns uuid language plpgsql as $$
declare v uuid;
begin
  insert into app.vinculo_apoderado (apoderado_id, estudiante_id, parentesco, identificado_con, grado, seccion, aula_id)
  select p_apoderado, p_estudiante, 'MADRE', 'DNI', x.grado, x.seccion, x.id from app.aula x where x.id = p_aula
  returning id into v;
  if p_estado <> 'PENDIENTE' then
    update app.vinculo_apoderado
       set estado = p_estado, resuelto_en = now(), motivo = case when p_estado = 'APROBADO' then null else 'Prueba' end,
           resuelto_por = (select id from app.cuenta where tipo = 'PERSONAL' order by creada_en limit 1),
           aprobado_por = case when p_estado = 'APROBADO' then (select id from app.cuenta where tipo = 'PERSONAL' order by creada_en limit 1) end,
           aprobado_en = case when p_estado = 'APROBADO' then now() end,
           verificacion = case when p_estado = 'APROBADO' then 'PRESENCIAL' end
     where id = v;
  end if;
  return v;
end; $$;
create function pg_temp.avisos_de(p uuid) returns int language sql security definer set search_path = '' as $$
  select count(*)::int from app.aviso_interno where destinatario_id = p and tipo = 'SOLICITUD_APODERADO'; $$;

-- Aviso al llegar una solicitud (N-181) --------------------------------------------------------------------------------
select pg_temp.familia('rosa@familia.pe') as f1 \gset
select pg_temp.familia('juan@familia.pe') as f2 \gset
select pg_temp.familia('eva@familia.pe') as f3 \gset
select pg_temp.solicitud(:'f1', :'e1', :'a1a') as v1 \gset
select is(pg_temp.avisos_de(:'admin'), 1, 'el administrador recibe un aviso por la solicitud nueva');
select is(pg_temp.avisos_de(:'aux'), 1, 'y cada auxiliar activo también');
select is(pg_temp.avisos_de(:'aux_inactivo'), 0, 'un auxiliar desactivado, no');
select is(pg_temp.avisos_de(:'doc'), 0, 'el docente tampoco');
select pg_temp.actuar_como(:'aux', :'s_aux');
select api.avisos_listar() -> 'avisos' -> 0 as aviso \gset
select is(:'aviso'::jsonb ->> 'titulo', 'Nueva solicitud de apoderado: Quispe, Ana (1.º A)', 'el aviso dice de quién y de qué aula');
select is(:'aviso'::jsonb -> 'referencia' ->> 'vinculo_id', :'v1', 'y lleva a la solicitud');
select pg_temp.actuar_como_postgres();
select pg_temp.solicitud(:'f2', :'e2', :'a2b', 'APROBADO') as v2 \gset
select pg_temp.solicitud(:'f3', :'e1', :'a1a', 'RECHAZADO') as v3 \gset
select pg_temp.solicitud(:'f2', :'e1', :'a1a') as v4 \gset
select is(pg_temp.avisos_de(:'aux'), 4, 'un aviso por cada solicitud que llega (las resueltas después siguen contando el suyo)');

-- Bandeja: filtro por aula y conteos (N-182) ----------------------------------------------------------------------------
select hasnt_function('api', 'vinculos_listar', array['text', 'text', 'integer', 'integer'], 'la firma sin aula ya no existe');
select ok(has_function_privilege('authenticated', 'api.vinculos_listar(text, text, integer, integer, uuid)', 'EXECUTE')
          and not has_function_privilege('anon', 'api.vinculos_listar(text, text, integer, integer, uuid)', 'EXECUTE'),
  'solo authenticated consulta la bandeja');
select pg_temp.actuar_como(:'aux', :'s_aux');
select api.vinculos_listar() as b \gset
select is((:'b'::jsonb ->> 'total')::int, 2, 'por defecto, las pendientes');
select is(:'b'::jsonb -> 'conteos', '{"pendientes": 2, "aprobados": 1, "rechazados": 1, "revocados": 0, "retirados": 0}'::jsonb,
  'conteos por estado de toda la institución, sin depender del filtro');
select is((api.vinculos_listar('PENDIENTE', null, 50, 0, :'a1a') ->> 'total')::int, 2, 'por aula: las que coincidieron con 1.º A');
select is((api.vinculos_listar('PENDIENTE', null, 50, 0, :'a2b') ->> 'total')::int, 0, 'ninguna pendiente coincidió con 2.º B');
select is((api.vinculos_listar(null, null, 50, 0, :'a2b') ->> 'total')::int, 1, 'con todos los estados, la aprobada de 2.º B');
select is((api.vinculos_listar(null, 'Rojas', 50, 0, :'a2b') ->> 'total')::int, 1, 'el aula se combina con la búsqueda');
select is((api.vinculos_listar(null, 'Rojas', 50, 0, :'a1a') ->> 'total')::int, 0, 'y no se mezclan');
select is((api.vinculos_listar(null, 'Rojas', 50, 0, :'a1a') -> 'conteos' ->> 'aprobados')::int, 1,
  'los conteos no cambian con los filtros');

select * from finish();
rollback;
