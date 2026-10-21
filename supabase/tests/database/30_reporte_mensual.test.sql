-- Datos del reporte mensual: preliminar en vivo y definitivo desde su versión (RF-REP-01/03, RF-MES-02; E-21).
begin;
create extension if not exists pgtap with schema extensions;
\ir ../ayudantes/autenticacion.psql
select plan(14);

select pg_temp.crear_personal('admin@prueba.local', array['ADMIN']) as admin \gset
select pg_temp.crear_sesion(:'admin') as s_admin \gset
select pg_temp.crear_personal('aux@prueba.local', array['AUXILIAR']) as aux \gset
select pg_temp.crear_sesion(:'aux') as s_aux \gset
select pg_temp.crear_personal('doc@prueba.local', array['DOCENTE']) as doc \gset
select pg_temp.crear_sesion(:'doc') as s_doc \gset
create function pg_temp.hoy() returns date language sql security definer set search_path = '' as $$ select app.fecha_escolar(); $$;
create function pg_temp.cerrar_dias(p_aula uuid, p_mes date) returns void language plpgsql as $$
declare d date;
begin
  for d in select g::date from generate_series(p_mes, (p_mes + interval '1 month - 1 day')::date, interval '1 day') g
            where extract(isodow from g) <= 5 loop
    perform api.cierre_diario_ejecutar(gen_random_uuid(), 'AULA', d, p_aula);
  end loop;
end; $$;
create function pg_temp.rep(p_mes date, p_aula uuid) returns jsonb language sql as $$
  select api.reporte_mensual(p_mes, 'AULA', p_aula) -> 'aulas' -> 0; $$;

select (date_trunc('month', pg_temp.hoy()) - interval '1 month')::date as mes \gset
select (select d::date from generate_series(:'mes'::date, :'mes'::date + 6, interval '1 day') d where extract(isodow from d) <= 5 limit 1) as d1 \gset

select pg_temp.actuar_como(:'admin', :'s_admin');
select extract(year from pg_temp.hoy())::int as y \gset
select api.anio_crear(gen_random_uuid(), :y, make_date(:y, 1, 2), make_date(:y, 12, 30)) ->> 'id' as anio \gset
select api.anio_activar(gen_random_uuid(), :'anio');
select api.aula_crear(gen_random_uuid(), :'anio', 3, 'B') ->> 'id' as a3b \gset
select pg_temp.actuar_como_postgres();
insert into app.horario_version (apertura, entrada, tolerancia_minutos, limite_qr, salida_regular, fin_salida, motivo)
values (time '00:00', time '00:00', 0, time '23:58', time '23:58', time '23:59', 'Prueba');

select pg_temp.actuar_como(:'aux', :'s_aux');
-- Un apellido que empieza con «=» debe viajar como texto (E-21: el Excel lo escribe como texto).
select (api.estudiante_registrar(gen_random_uuid(), '=SUMA(A1)', 'Ana', '2012-05-01', 'DNI', '78000001', :'a3b', :'mes')
        -> 'estudiante' ->> 'id') as e1 \gset
select api.asistencia_ingreso_manual(gen_random_uuid(), :'e1', :'d1', 'TARDANZA');

select is(pg_temp.rep(:'mes', :'a3b') ->> 'tipo', 'PRELIMINAR', 'con el mes abierto, el reporte es preliminar');
select is(pg_temp.rep(:'mes', :'a3b') ->> 'version', null, 'sin número de versión');
select is(pg_temp.rep(:'mes', :'a3b') -> 'filas' -> 0 -> 'celdas' -> (extract(day from :'d1'::date)::int - 1) ->> 's', 'T',
  'muestra la clasificación registrada');
select is(pg_temp.rep(:'mes', :'a3b') -> 'filas' -> 0 -> 'celdas' -> (extract(day from :'d1'::date)::int) ->> 's', '',
  'un día sin cierre queda en blanco (N-29)');
select is(pg_temp.rep(:'mes', :'a3b') ->> 'grado_nombre', 'TERCERO', 'el grado va en palabras');
select is(pg_temp.rep(:'mes', :'a3b') -> 'filas' -> 0 ->> 'apellidos', '=SUMA(A1)', 'el texto con «=» se devuelve tal cual (E-21)');
select isnt(api.reporte_mensual(:'mes', 'AULA', :'a3b') -> 'institucion' ->> 'codigo_modular', null, 'incluye el encabezado institucional');

select pg_temp.cerrar_dias(:'a3b', :'mes');
select api.cierre_mensual_ejecutar(gen_random_uuid(), :'mes', 'AULA', :'a3b');
select is(pg_temp.rep(:'mes', :'a3b') ->> 'tipo', 'DEFINITIVO', 'cerrado el mes, el reporte es definitivo');
select is(pg_temp.rep(:'mes', :'a3b') ->> 'version', '1', 'con su número de versión');

-- RF-MES-02: corregir el nombre después del cierre no cambia el definitivo.
select api.estudiante_corregir_datos(gen_random_uuid(), :'e1', 'Quispe', 'Ana', '2012-05-01', 'Error de digitación');
select is(pg_temp.rep(:'mes', :'a3b') -> 'filas' -> 0 ->> 'apellidos', '=SUMA(A1)',
  'el definitivo conserva el nombre tal como se mostró al cerrar');
select pg_temp.actuar_como(:'admin', :'s_admin');
select api.cierre_mensual_reabrir(gen_random_uuid(), :'a3b', :'mes', 'Corrección de nombre');
select is(pg_temp.rep(:'mes', :'a3b') ->> 'tipo', 'PRELIMINAR', 'reabierto, vuelve a ser preliminar');
select is(pg_temp.rep(:'mes', :'a3b') -> 'filas' -> 0 ->> 'apellidos', 'Quispe', '…con el nombre corregido');
select is(jsonb_array_length(api.reporte_mensual(:'mes', 'SECUNDARIA') -> 'aulas'), 1, 'por alcance: una entrada por aula (N-31)');

select pg_temp.actuar_como(:'doc', :'s_doc');
select throws_ok(format($$ select api.reporte_mensual(%L, 'AULA', %L) $$, :'mes', :'a3b'), 'PT403', null,
  'el docente no exporta el reporte mensual');

select * from finish();
rollback;
