-- Cerrar y reabrir el año escolar (RF-ANO-01, §7.9; E-19).
-- El año va del primer día del mes anterior hasta ayer: el mes actual se
-- considera terminado (termina el año) aunque el mes calendario no. Si ayer cae en enero,
-- el año es noviembre-diciembre del año pasado.
begin;
create extension if not exists pgtap with schema extensions;
\ir ../ayudantes/autenticacion.psql
select plan(20);

select pg_temp.crear_personal('admin@prueba.local', array['ADMIN']) as admin \gset
select pg_temp.crear_sesion(:'admin') as s_admin \gset
select pg_temp.crear_personal('aux@prueba.local', array['AUXILIAR']) as aux \gset
select pg_temp.crear_sesion(:'aux') as s_aux \gset

create function pg_temp.hoy() returns date language sql security definer set search_path = '' as $$ select app.fecha_escolar(); $$;
create function pg_temp.estado_anio(p uuid) returns text language sql security definer set search_path = '' as $$
  select estado from app.anio_escolar where id = p; $$;
create function pg_temp.cerrar_dias(p_aula uuid, p_desde date, p_hasta date) returns void language plpgsql as $$
declare d date;
begin
  for d in select g::date from generate_series(p_desde, p_hasta, interval '1 day') g where extract(isodow from g) <= 5 loop
    perform api.cierre_diario_ejecutar(gen_random_uuid(), 'AULA', d, p_aula);
  end loop;
end; $$;
create function pg_temp.cerrar_mes(p_mes date, p_aula uuid) returns text language sql as $$
  select api.cierre_mensual_ejecutar(gen_random_uuid(), p_mes, 'AULA', p_aula) -> 'aulas' -> 0 ->> 'estado'; $$;

-- api.anio_crear exige que el año empiece y termine en el mismo año calendario: si ayer cae en
-- enero, el mes anterior es del año pasado, así que se usan noviembre y diciembre del año pasado
-- (el año ya terminó; el resto de la prueba no cambia).
select case when extract(month from pg_temp.hoy() - 1) = 1
            then make_date(extract(year from pg_temp.hoy() - 1)::int - 1, 12, 31)
            else pg_temp.hoy() - 1 end as fin \gset
select date_trunc('month', :'fin'::date)::date as mes2 \gset
select (:'mes2'::date - interval '1 month')::date as mes1 \gset
select (select d::date from generate_series(:'mes1'::date, :'mes1'::date + 6, interval '1 day') d where extract(isodow from d) <= 5 limit 1) as d1 \gset

select pg_temp.actuar_como(:'admin', :'s_admin');
select extract(year from :'mes1'::date)::int as y \gset
select api.anio_crear(gen_random_uuid(), :y, :'mes1', :'fin') ->> 'id' as anio \gset
select api.anio_activar(gen_random_uuid(), :'anio');
select api.aula_crear(gen_random_uuid(), :'anio', 1, 'A') ->> 'id' as a1a \gset
select pg_temp.actuar_como_postgres();
insert into app.horario_version (apertura, entrada, tolerancia_minutos, limite_qr, salida_regular, fin_salida, motivo)
values (time '00:00', time '00:00', 0, time '23:58', time '23:58', time '23:59', 'Prueba');

select pg_temp.actuar_como(:'aux', :'s_aux');
select (api.estudiante_registrar(gen_random_uuid(), 'Aguilar', 'Prueba', '2012-05-01', 'DNI', '77000001', :'a1a', :'mes1')
        -> 'estudiante' ->> 'id') as e1 \gset
select pg_temp.cerrar_dias(:'a1a', :'mes1', :'fin');
select is(pg_temp.cerrar_mes(:'mes1', :'a1a'), 'CERRADO', 'el primer mes se cierra');
select is(pg_temp.cerrar_mes(:'mes2', :'a1a'), 'CERRADO',
  'el último mes se cierra al terminar el año escolar, aunque el mes calendario siga');

-- E-19: con un mes abierto no se cierra el año ------------------------------------------------------------------
select pg_temp.actuar_como(:'admin', :'s_admin');
select api.cierre_mensual_reabrir(gen_random_uuid(), :'a1a', :'mes2', 'Revisión');
select is(jsonb_array_length(api.anio_meses_abiertos(:'anio')), 1, 'se informa el mes que falta cerrar');
select throws_ok(format($$ select api.anio_cerrar(gen_random_uuid(), %L) $$, :'anio'), 'PT409',
  'Para cerrar el año, todos sus meses deben estar cerrados. Faltan 1 mes(es): revísalos en Cierre mensual.',
  'un año con un mes abierto no se cierra (E-19)');
select pg_temp.actuar_como(:'aux', :'s_aux');
select is(pg_temp.cerrar_mes(:'mes2', :'a1a'), 'CERRADO', 'se vuelve a cerrar el mes');
select throws_ok(format($$ select api.anio_cerrar(gen_random_uuid(), %L) $$, :'anio'), 'PT403', null, 'el auxiliar no cierra años');

select pg_temp.actuar_como(:'admin', :'s_admin');
select is(api.anio_cerrar('ffffffff-0000-0000-0000-000000000e01', :'anio') ->> 'estado', 'CERRADO',
  'con todos los meses cerrados, el año se cierra');
select is(api.anio_cerrar('ffffffff-0000-0000-0000-000000000e01', :'anio') ->> 'estado', 'CERRADO', 'el reintento devuelve lo mismo');
select throws_ok(format($$ select api.anio_cerrar(gen_random_uuid(), %L) $$, :'anio'), 'PT409', 'El año escolar ya está cerrado.',
  'no se cierra dos veces');

-- Año cerrado: nada cambia, ni siquiera reabriendo un mes ----------------------------------------------------------
select throws_ok(format($$ select api.cierre_mensual_reabrir(gen_random_uuid(), %L, %L, 'Corrección') $$, :'a1a', :'mes1'),
  'PT409', 'El periodo de esa fecha está cerrado: no admite cambios.', 'en un año cerrado no se reabre un mes');
select throws_ok(format($$ select api.asistencia_salida_manual(gen_random_uuid(), %L, %L, null, 'Motivo') $$, :'e1', :'d1'),
  'PT409', null, 'ni siquiera la salida manual');

-- Reabrir el año (RF-MES-04, §7.9) -----------------------------------------------------------------------------------
select pg_temp.actuar_como(:'aux', :'s_aux');
select throws_ok(format($$ select api.anio_reabrir(gen_random_uuid(), %L, 'Corrección') $$, :'anio'), 'PT403', null,
  'el auxiliar no reabre años');
select pg_temp.actuar_como(:'admin', :'s_admin');
select throws_ok(format($$ select api.anio_reabrir(gen_random_uuid(), %L, '') $$, :'anio'), 'PT422', null, 'reabrir exige motivo');
select is(api.anio_reabrir(gen_random_uuid(), :'anio', 'Corrección pedida por la UGEL') ->> 'estado', 'REABIERTO', 'el año queda reabierto');
select throws_ok(format($$ select api.asistencia_regularizar(gen_random_uuid(), %L, %L, 'PUNTUAL', 'Motivo', 'Fundamento') $$, :'e1', :'d1'),
  'PT409', 'El mes de esa fecha ya está cerrado para el aula: un administrador debe reabrirlo para cambiarlo.',
  'reabierto el año, sus meses siguen cerrados');
select api.cierre_mensual_reabrir(gen_random_uuid(), :'a1a', :'mes1', 'Corrección pedida por la UGEL');
select is(api.asistencia_regularizar(gen_random_uuid(), :'e1', :'d1', 'PUNTUAL', 'Estuvo', 'Oficio UGEL') ->> 'fecha', :'d1',
  'solo se corrige el mes reabierto explícitamente');
select throws_ok(format($$ select api.anio_cerrar(gen_random_uuid(), %L) $$, :'anio'), 'PT409', null,
  'con el mes reabierto, el año no se vuelve a cerrar');
select pg_temp.cerrar_mes(:'mes1', :'a1a');
select is(api.anio_cerrar(gen_random_uuid(), :'anio') ->> 'estado', 'CERRADO', 'cerrado de nuevo el mes, el año se cierra otra vez');
select pg_temp.actuar_como_postgres();
select is((select count(*)::int from app.auditoria where accion in ('anio.cerrar', 'anio.reabrir')), 3,
  'cerrar y reabrir el año quedan auditados');
select is((select count(*)::int from app.auditoria where accion = 'anio.reabrir' and motivo is not null), 1,
  'la reapertura del año guarda su motivo');

select * from finish();
rollback;
