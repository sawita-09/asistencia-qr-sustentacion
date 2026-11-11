-- Revisar o descartar una alerta exige poder verla (hallazgo P3, N-205): el auxiliar no ve las
-- alertas de un año cerrado en la bandeja, así que tampoco puede cerrarlas por su id; el
-- administrador sí (su ámbito incluye los años cerrados). En el año vigente nada cambia.
begin;
create extension if not exists pgtap with schema extensions;
\ir ../ayudantes/autenticacion.psql
select plan(8);

select pg_temp.crear_personal('admin@prueba.local', array['ADMIN']) as admin \gset
select pg_temp.crear_sesion(:'admin') as s_admin \gset
select pg_temp.crear_personal('aux@prueba.local', array['AUXILIAR']) as aux \gset
select pg_temp.crear_sesion(:'aux') as s_aux \gset

create function pg_temp.hoy() returns date language sql security definer set search_path = '' as $$ select app.fecha_escolar(); $$;

-- Año vigente (un aula y un estudiante) y el anterior (dos aulas).
select pg_temp.actuar_como(:'admin', :'s_admin');
select extract(year from pg_temp.hoy())::int as y \gset
select (:y - 1) as y0 \gset
select api.anio_crear(gen_random_uuid(), :y0, make_date(:y0, 1, 1), make_date(:y0, 12, 31)) ->> 'id' as anio_viejo \gset
select api.aula_crear(gen_random_uuid(), :'anio_viejo', 2, 'A') ->> 'id' as aula_vieja \gset
select api.aula_crear(gen_random_uuid(), :'anio_viejo', 2, 'B') ->> 'id' as aula_vieja_b \gset
select api.anio_crear(gen_random_uuid(), :y, make_date(:y, 1, 1), make_date(:y, 12, 31)) ->> 'id' as anio \gset
select api.anio_activar(gen_random_uuid(), :'anio');
select api.aula_crear(gen_random_uuid(), :'anio', 3, 'A') ->> 'id' as aula \gset
select pg_temp.actuar_como(:'aux', :'s_aux');
select (api.estudiante_registrar(gen_random_uuid(), 'Aguilar', 'Ana', '2011-05-01', 'DNI', '78100001', :'aula', make_date(:y, 1, 1))
        -> 'estudiante' ->> 'id') as e1 \gset

-- Alertas abiertas (como postgres): dos del año anterior y dos del vigente.
select pg_temp.actuar_como_postgres();
insert into app.alerta_ejecucion (id, fecha, origen, estado, estudiantes, aulas, nuevas)
values ('aaaaaaaa-0000-0000-0000-000000000071', pg_temp.hoy(), 'PG_CRON', 'HECHA', 1, 2, 4);
create function pg_temp.alerta(p_aula uuid, p_estudiante uuid) returns uuid language sql as $$
  insert into app.alerta_asistencia (tipo, anio_id, aula_id, estudiante_id, estado, nivel, desde, hasta, cifras, explicacion, ejecucion_id)
  select case when p_estudiante is null then 'AULA_FALTAS' else 'FALTAS' end, x.anio_id, p_aula, p_estudiante, 'ABIERTA', 'ALTA',
         pg_temp.hoy() - 14, pg_temp.hoy() - 1, '{}'::jsonb, 'Explicación de prueba', 'aaaaaaaa-0000-0000-0000-000000000071'
    from app.aula x where x.id = p_aula
  returning id; $$;
select pg_temp.alerta(:'aula_vieja', null) as vieja1 \gset
select pg_temp.alerta(:'aula_vieja_b', null) as vieja2 \gset
select pg_temp.alerta(:'aula', :'e1') as vigente1 \gset
select pg_temp.alerta(:'aula', null) as vigente2 \gset
-- El año anterior queda cerrado (directamente: aquí solo importa su estado).
update app.anio_escolar set estado = 'CERRADO' where id = :'anio_viejo';

-- Auxiliar: las del año cerrado no existen para él.
select pg_temp.actuar_como(:'aux', :'s_aux');
select is(api.alertas_listar('ABIERTA', null, null, :'aula_vieja') ->> 'total', '0',
  'la bandeja del auxiliar no muestra las alertas de un año cerrado');
select throws_ok(format($$ select api.alerta_revisar(gen_random_uuid(), %L, 'Nota') $$, :'vieja1'), 'PT404', 'La alerta no existe.',
  'el auxiliar no revisa por su id una alerta de un año cerrado');
select throws_ok(format($$ select api.alerta_descartar(gen_random_uuid(), %L, 'Motivo válido') $$, :'vieja2'), 'PT404', 'La alerta no existe.',
  'ni la descarta');
select pg_temp.actuar_como_postgres();
select is((select count(*)::int from app.alerta_asistencia where id in (:'vieja1', :'vieja2') and estado = 'ABIERTA'), 2,
  'las dos siguen abiertas');

-- En el año vigente, el auxiliar revisa y descarta como siempre.
select pg_temp.actuar_como(:'aux', :'s_aux');
select is(api.alerta_revisar(gen_random_uuid(), :'vigente1', 'Hablé con la familia') ->> 'estado', 'REVISADA',
  'el auxiliar revisa una alerta del año vigente');
select is(api.alerta_descartar(gen_random_uuid(), :'vigente2', 'Ya se atendió en el aula') ->> 'estado', 'DESCARTADA',
  'y descarta otra');

-- El administrador ve y cierra las del año cerrado.
select pg_temp.actuar_como(:'admin', :'s_admin');
select is(api.alerta_revisar(gen_random_uuid(), :'vieja1', 'Revisada al cerrar el año') ->> 'estado', 'REVISADA',
  'el administrador revisa una alerta de un año cerrado');
select is(api.alerta_descartar(gen_random_uuid(), :'vieja2', 'Ya no corresponde') ->> 'estado', 'DESCARTADA',
  'y descarta otra');

select * from finish();
rollback;
