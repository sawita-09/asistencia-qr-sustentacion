-- Permanencias autorizadas: modelo y vigencia (RF-SAL-06, N-62, N-64, N-67, N-68).
begin;
create extension if not exists pgtap with schema extensions;
\ir ../ayudantes/autenticacion.psql
select plan(14);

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
select api.estudiante_registrar(gen_random_uuid(), 'Quispe', 'Ana', '2012-05-01', 'DNI', '70000001', :'a1a', :'inicio') -> 'estudiante' ->> 'id' as e1 \gset
select api.estudiante_registrar(gen_random_uuid(), 'Rojas', 'Luis', '2012-06-01', 'DNI', '70000002', :'a1a', :'inicio') -> 'estudiante' ->> 'id' as e2 \gset
select pg_temp.actuar_como_postgres();

create function pg_temp.permanencia(p_desde date, p_hasta date, p_limite time, p_estudiantes uuid[]) returns uuid language plpgsql as $$
declare v uuid;
begin
  insert into app.autorizacion_movimiento (tipo, fecha, hasta, hora_limite, motivo, autoriza, responsable, registrada_por)
  values ('PERMANENCIA', p_desde, p_hasta, p_limite, 'Ensayo del desfile', 'Director', 'Prof. Rivas', gen_random_uuid())
  returning id into v;
  insert into app.autorizacion_movimiento_estudiante (autorizacion_id, estudiante_id) select v, unnest(p_estudiantes);
  return v;
end; $$;

-- Coherencia del tipo -------------------------------------------------------------------------------------
select throws_ok($$ insert into app.autorizacion_movimiento (tipo, fecha, motivo, autoriza, registrada_por)
                    values ('PERMANENCIA', current_date, 'Taller', 'Director', gen_random_uuid()) $$,
  '23514', null, 'una permanencia exige hasta, hora límite y responsable');
select throws_ok($$ insert into app.autorizacion_movimiento (tipo, fecha, hasta, hora_limite, motivo, autoriza, responsable, registrada_por)
                    values ('PERMANENCIA', current_date, current_date + 31, '17:00', 'Taller', 'Director', 'Prof. Rivas', gen_random_uuid()) $$,
  '23514', null, 'una permanencia dura como máximo 31 días (N-62)');
select throws_ok($$ insert into app.autorizacion_movimiento (tipo, fecha, hasta, hora_limite, motivo, autoriza, responsable, registrada_por)
                    values ('PERMANENCIA', current_date, current_date - 1, '17:00', 'Taller', 'Director', 'Prof. Rivas', gen_random_uuid()) $$,
  '23514', null, 'hasta no puede ser anterior a desde');
select throws_ok($$ insert into app.autorizacion_movimiento (tipo, fecha, motivo, autoriza, responsable, registrada_por)
                    values ('SALIDA_ANTICIPADA', current_date, 'Cita', 'Director', 'Prof. Rivas', gen_random_uuid()) $$,
  '23514', null, 'solo una permanencia lleva responsable');
select lives_ok($$ insert into app.autorizacion_movimiento (tipo, fecha, hasta, hora_limite, motivo, autoriza, responsable, registrada_por)
                   values ('PERMANENCIA', current_date, current_date + 30, '17:00', 'Taller', 'Director', 'Prof. Rivas', gen_random_uuid()) $$,
  '31 días (desde + 30) se admiten');

-- Vigencia ------------------------------------------------------------------------------------------------
select pg_temp.permanencia(pg_temp.hoy(), pg_temp.hoy() + 2, '17:00', array[:'e1', :'e2']::uuid[]) as p1 \gset
select is((app.permanencia_vigente(:'e1', pg_temp.hoy())).id::text, :'p1', 'cubre al estudiante el primer día');
select is((app.permanencia_vigente(:'e1', pg_temp.hoy() + 2)).id::text, :'p1', '…y el último');
select is((app.permanencia_vigente(:'e1', pg_temp.hoy() + 3)).id, null, '…pero no después');
select pg_temp.permanencia(pg_temp.hoy(), pg_temp.hoy(), '18:30', array[:'e1']::uuid[]) as p2 \gset
select is((app.permanencia_vigente(:'e1', pg_temp.hoy())).id::text, :'p2', 'con dos permanencias rige la de hora límite más tardía');
update app.autorizacion_movimiento set anulada_en = clock_timestamp(), anulada_por = :'admin', motivo_anulacion = 'Se suspendió' where id = :'p2';
select is((app.permanencia_vigente(:'e1', pg_temp.hoy())).id::text, :'p1', 'una permanencia anulada deja de regir (N-67)');
update app.autorizacion_movimiento_estudiante set quitado_en = clock_timestamp(), quitado_por = :'admin', motivo_quitado = 'No participa'
 where autorizacion_id = :'p1' and estudiante_id = :'e2';
select is((app.permanencia_vigente(:'e2', pg_temp.hoy())).id, null, 'un estudiante quitado deja de estar cubierto');
select is(jsonb_array_length(app.resumen_autorizacion(:'p1') -> 'estudiantes'), 2, 'el resumen conserva al quitado…');
select ok((select x ->> 'quitado_en' is not null from jsonb_array_elements(app.resumen_autorizacion(:'p1') -> 'estudiantes') x
            where x ->> 'estudiante_id' = :'e2'), '…marcado como quitado');
select ok(not has_function_privilege('authenticated', 'app.permanencia_vigente(uuid, date)', 'EXECUTE'), 'la vigencia es interna');

select * from finish();
rollback;
