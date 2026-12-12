-- Cambio de aula con fecha pasada sobre días que ya tenían registros (revisión del 12-12-2026,
-- hallazgo 29; N-30, RF-EST-08, RF-REP-05): el día sigue al aula vigente del estudiante.
-- Usa el mes anterior al actual como «mes terminado».
begin;
create extension if not exists pgtap with schema extensions;
\ir ../ayudantes/autenticacion.psql
select plan(21);

select pg_temp.crear_personal('admin@prueba.local', array['ADMIN']) as admin \gset
select pg_temp.crear_sesion(:'admin') as s_admin \gset
select pg_temp.crear_personal('aux@prueba.local', array['AUXILIAR']) as aux \gset
select pg_temp.crear_sesion(:'aux') as s_aux \gset

create function pg_temp.hoy() returns date language sql security definer set search_path = '' as $$ select app.fecha_escolar(); $$;
create function pg_temp.horario() returns void language plpgsql security definer set search_path = '' as $$
begin
  insert into app.horario_version (apertura, entrada, tolerancia_minutos, limite_qr, salida_regular, fin_salida, motivo)
  values (time '00:00', time '00:00', 0, time '23:58', time '23:58', time '23:59', 'Prueba');
end; $$;
create function pg_temp.registrar(p_apellido text, p_dni text, p_aula uuid, p_inicio date) returns uuid language sql as $$
  select (api.estudiante_registrar(gen_random_uuid(), p_apellido, 'Prueba', '2012-05-01', 'DNI', p_dni, p_aula, p_inicio)
          -> 'estudiante' ->> 'id')::uuid; $$;
-- n-ésimo día lectivo (lunes a viernes) del mes.
create function pg_temp.lectivo(p_mes date, n int) returns date language sql as $$
  select d::date from generate_series(p_mes, (p_mes + interval '1 month - 1 day')::date, interval '1 day') d
   where extract(isodow from d) <= 5 order by d offset n - 1 limit 1; $$;
create function pg_temp.cerrar_dias(p_aula uuid, p_mes date) returns void language plpgsql as $$
declare d date;
begin
  for d in select g::date from generate_series(p_mes, (p_mes + interval '1 month - 1 day')::date, interval '1 day') g
            where extract(isodow from g) <= 5 loop
    perform api.cierre_diario_ejecutar(gen_random_uuid(), 'AULA', d, p_aula);
  end loop;
end; $$;
create function pg_temp.vp(p_mes date, p_aula uuid) returns jsonb language sql as $$
  select api.cierre_mensual_vista_previa(p_mes, 'AULA', p_aula) -> 'aulas' -> 0; $$;
create function pg_temp.celda(p_cierre uuid, p_est uuid, p_dia int) returns text language sql security definer set search_path = '' as $$
  select coalesce(nullif(celdas -> (p_dia - 1) ->> 's', ''), celdas -> (p_dia - 1) ->> 'z', '')
    from app.cierre_mensual_fila where cierre_id = p_cierre and estudiante_id = p_est; $$;

select (date_trunc('month', pg_temp.hoy()) - interval '1 month')::date as mes \gset
select pg_temp.lectivo(:'mes', 1) as d1, pg_temp.lectivo(:'mes', 2) as d2, pg_temp.lectivo(:'mes', 3) as d3,
       pg_temp.lectivo(:'mes', 4) as d4, pg_temp.lectivo(:'mes', 5) as d5, pg_temp.lectivo(:'mes', 8) as d8 \gset
select (select d::date from generate_series(:'mes'::date, :'mes'::date + 6, interval '1 day') d where extract(isodow from d) = 6) as sabado \gset

create function pg_temp.estado(p uuid, f date) returns text language sql security definer set search_path = '' as $$
  select coalesce((select e.origen || '/' || e.clasificacion_final || '/' || app.nombre_aula(a.grado, a.seccion)
                     from app.estado_diario e join app.aula a on a.id = e.aula_id
                    where e.estudiante_id = p and e.fecha = f), 'SIN_ESTADO'); $$;
-- La asignación guardada en el estado es la vigente en esa fecha.
create function pg_temp.asignacion_al_dia(p uuid, f date) returns boolean language sql security definer set search_path = '' as $$
  select e.asignacion_id = (app.asignacion_en_fecha(p, f)).id from app.estado_diario e where e.estudiante_id = p and e.fecha = f; $$;
create function pg_temp.aula_del_ingreso(p uuid, f date) returns text language sql security definer set search_path = '' as $$
  select app.nombre_aula(a.grado, a.seccion) from app.hecho_asistencia h join app.aula a on a.id = h.aula_id
   where h.estudiante_id = p and h.fecha = f and h.tipo = 'INGRESO' and h.anulado_en is null; $$;
-- Casilla del reporte del mes: el símbolo o, si no hay, el sombreado.
create function pg_temp.casilla(p_aula uuid, p_mes date, p_est uuid, f date) returns text language sql security definer set search_path = '' as $$
  select coalesce(nullif(c ->> 's', ''), c ->> 'z', '')
    from jsonb_array_elements(app.matriz_mensual(p_aula, p_mes) -> 'filas') fila,
         jsonb_array_elements(fila -> 'celdas') with ordinality as t(c, n)
   where fila ->> 'estudiante_id' = p_est::text and n = extract(day from f)::int; $$;
create function pg_temp.total(p_mes date, p_aula uuid, p_clave text) returns int language sql as $$
  select (api.estadisticas(p_mes, (p_mes + interval '1 month - 1 day')::date, 'AULA', p_aula) -> 'total' ->> p_clave)::int; $$;

select (date_trunc('month', pg_temp.hoy()) - interval '1 month')::date as mes \gset
select pg_temp.lectivo(:'mes', 3) as d3, pg_temp.lectivo(:'mes', 4) as d4, pg_temp.lectivo(:'mes', 5) as d5,
       pg_temp.lectivo(:'mes', 6) as d6, pg_temp.lectivo(:'mes', 7) as d7 \gset
select (select max(d::date) from generate_series(:'mes'::date, (:'mes'::date + interval '1 month - 1 day')::date, interval '1 day') d
         where extract(isodow from d) <= 5) as ultimo \gset

select pg_temp.actuar_como(:'admin', :'s_admin');
select extract(year from pg_temp.hoy())::int as y \gset
select api.anio_crear(gen_random_uuid(), :y, make_date(:y, 1, 2), make_date(:y, 12, 30)) ->> 'id' as anio \gset
select api.anio_activar(gen_random_uuid(), :'anio');
select api.aula_crear(gen_random_uuid(), :'anio', 1, 'A') ->> 'id' as a1a \gset
select api.aula_crear(gen_random_uuid(), :'anio', 1, 'B') ->> 'id' as a1b \gset
select api.aula_crear(gen_random_uuid(), :'anio', 2, 'A') ->> 'id' as a2a \gset
select api.aula_crear(gen_random_uuid(), :'anio', 2, 'B') ->> 'id' as a2b \gset
select pg_temp.horario();

select pg_temp.actuar_como(:'aux', :'s_aux');
select pg_temp.registrar('Aguilar', '76000001', :'a1a', :'mes') as e1 \gset
select pg_temp.registrar('Benites', '76000002', :'a1b', :'mes') as e2 \gset
select pg_temp.registrar('Cruz', '76000003', :'a2a', :'mes') as e3 \gset
select pg_temp.registrar('Díaz', '76000004', :'a2b', :'mes') as e4 \gset
select pg_temp.registrar('Espinoza', '76000005', :'a1a', :'mes') as e5 \gset

-- 1. Cambio de aula informado tarde: e1 asistió a 1.º A los días 5 y 6 y pasa a 1.º B desde el día 5 -----
select api.asistencia_ingreso_manual(gen_random_uuid(), :'e1', :'d5', 'PUNTUAL') ->> 'resultado';
select api.asistencia_ingreso_manual(gen_random_uuid(), :'e1', :'d6', 'TARDANZA') ->> 'resultado';
select api.asistencia_ingreso_manual(gen_random_uuid(), :'e2', :'d5', 'PUNTUAL') ->> 'resultado';
select api.asistencia_ingreso_manual(gen_random_uuid(), :'e3', :'ultimo', 'PUNTUAL') ->> 'resultado';
select api.asistencia_ingreso_manual(gen_random_uuid(), :'e5', :'d5', 'PUNTUAL') ->> 'resultado';
select pg_temp.cerrar_dias(:'a1a', :'mes');
select pg_temp.cerrar_dias(:'a1b', :'mes');
select pg_temp.cerrar_dias(:'a2a', :'mes');
select pg_temp.cerrar_dias(:'a2b', :'mes');
select is(pg_temp.estado(:'e1', :'d5'), 'MANUAL/PUNTUAL/1.º A', 'preparación: el ingreso quedó en 1.º A');
select pg_temp.total(:'mes', :'a1b', 'puntuales') as puntuales_b \gset

select is(api.estudiante_cambiar_aula(gen_random_uuid(), :'e1', :'a1b', :'d5', 'Cambio informado tarde') -> 'advertencias' -> 0 ->> 'codigo',
  'caso_revision', 'el cambio con fecha pasada abre un caso en revisión (RF-EST-08)');
select is(pg_temp.estado(:'e1', :'d5'), 'MANUAL/PUNTUAL/1.º B', 'el día con ingreso pasa al aula nueva y conserva su clasificación');
select is(pg_temp.estado(:'e1', :'d6'), 'MANUAL/TARDANZA/1.º B', 'también la tardanza del día siguiente');
select ok(pg_temp.asignacion_al_dia(:'e1', :'d5'), 'el estado apunta a la asignación vigente en esa fecha');
select is(pg_temp.aula_del_ingreso(:'e1', :'d5'), '1.º A', 'el ingreso conserva el aula donde se registró');
select is(pg_temp.estado(:'e1', :'d4'), 'CIERRE/FALTA/1.º A', 'los días anteriores al cambio siguen en el aula anterior');
select is(pg_temp.estado(:'e1', :'d7'), 'SIN_ESTADO', 'un día sin registros no recibe ni presencia ni falta (N-16)');

-- Reporte del mes (N-30) y estadísticas (RF-REP-05).
select is(pg_temp.casilla(:'a1b', :'mes', :'e1', :'d5'), '.', 'el reporte del aula nueva muestra la asistencia');
select is(pg_temp.casilla(:'a1b', :'mes', :'e1', :'d6'), 'T', 'y la tardanza');
select is(pg_temp.casilla(:'a1b', :'mes', :'e1', :'d4'), 'SIN_MATRICULA', 'antes del cambio, «Sin matrícula» en el aula nueva');
select is(pg_temp.casilla(:'a1a', :'mes', :'e1', :'d5'), 'TRASLADADO', 'el aula anterior lo muestra «Trasladado» desde el cambio');
select pg_temp.actuar_como(:'admin', :'s_admin');
select is(pg_temp.total(:'mes', :'a1b', 'puntuales'), :puntuales_b + 1, 'las estadísticas cuentan la asistencia en el aula nueva');
select is(pg_temp.total(:'mes', :'a1b', 'tardanzas'), 1, 'con su tardanza');
select is(pg_temp.total(:'mes', :'a1a', 'puntuales') + pg_temp.total(:'mes', :'a1a', 'tardanzas'), 1,
  'y ya no en el aula anterior (queda solo la de otro estudiante)');

-- Cierre mensual: los días con ingreso ya no figuran «sin clasificar» en el aula nueva.
select pg_temp.actuar_como(:'aux', :'s_aux');
select is((select count(*)::int from jsonb_array_elements(pg_temp.vp(:'mes', :'a1b') -> 'sin_clasificar') s
            where s ->> 'estudiante_id' = :'e1' and (s ->> 'fecha')::date in (:'d5', :'d6')), 0,
  'los días con ingreso no quedan «sin clasificar» en el aula nueva');
select ok((select count(*) from jsonb_array_elements(pg_temp.vp(:'mes', :'a1b') -> 'sin_clasificar') s
            where s ->> 'estudiante_id' = :'e1' and (s ->> 'fecha')::date = :'d7') = 1,
  'los días sin registros sí: los resuelve el auxiliar (N-61)');

-- 2. Con ingreso en todos los días que pasan al aula nueva, su mes queda listo para cerrar ------------
select is(pg_temp.vp(:'mes', :'a2b') ->> 'estado', 'LISTO', 'preparación: 2.º B listo para cerrar');
select api.estudiante_cambiar_aula(gen_random_uuid(), :'e3', :'a2b', :'ultimo', 'Cambio informado tarde');
select is(pg_temp.vp(:'mes', :'a2b') ->> 'estado', 'LISTO', 'el cambio con fecha pasada no bloquea el cierre mensual del aula nueva');

-- 3. Retiro con fecha pasada y nueva incorporación: el día con ingreso pasa al aula que lo cubre -------
select api.estudiante_terminar_asignacion(gen_random_uuid(), :'e5', :'d3', 'RETIRO', 'Retiro informado tarde');
select is(pg_temp.estado(:'e5', :'d5'), 'MANUAL/PUNTUAL/1.º A', 'sin asignación, el ingreso conserva su estado con el aula donde se registró');
select api.estudiante_incorporar(gen_random_uuid(), :'e5', :'a1b', :'d4');
select is(pg_temp.estado(:'e5', :'d5'), 'MANUAL/PUNTUAL/1.º B', 'al incorporarlo a otra aula desde antes, el día pasa a esa aula');

select * from finish();
rollback;
