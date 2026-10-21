-- Segunda revisión de la auditoría (20-10-2026): marcación solo en el año ACTIVO,
-- activación del año siguiente desde el día posterior al fin del activo (N-34, §7.9)
-- y recálculo de los días que una asignación deja de cubrir (invariante 8, RF-REP-05).
-- Fechas relativas a hoy: Y-1 (1-sep a 31-dic, ya terminado), Y (todo el año de hoy)
-- e Y+1 (en preparación).
begin;
create extension if not exists pgtap with schema extensions;
\ir ../ayudantes/autenticacion.psql
select plan(20);

select pg_temp.crear_personal('admin@prueba.local', array['ADMIN']) as admin \gset
select pg_temp.crear_sesion(:'admin') as s_admin \gset
select pg_temp.crear_personal('aux@prueba.local', array['AUXILIAR']) as aux \gset
select pg_temp.crear_sesion(:'aux') as s_aux \gset

create function pg_temp.estado(p uuid, f date) returns text language sql security definer set search_path = '' as $$
  select coalesce((select origen || '/' || clasificacion_final from app.estado_diario where estudiante_id = p and fecha = f), 'SIN_ESTADO'); $$;
create function pg_temp.estado_anio(p uuid) returns text language sql security definer set search_path = '' as $$
  select estado from app.anio_escolar where id = p; $$;

select app.fecha_escolar() as hoy \gset
select extract(year from :'hoy'::date)::int as y \gset
select :y - 1 as y0 \gset
select :y + 1 as y2 \gset
select make_date(:y0, 9, 1) as sep \gset

select pg_temp.actuar_como_postgres();
insert into app.horario_version (apertura, entrada, tolerancia_minutos, limite_qr, salida_regular, fin_salida, motivo)
values (time '00:00', time '00:00', 0, time '23:58', time '23:58', time '23:59', 'Prueba');

select pg_temp.actuar_como(:'admin', :'s_admin');
select api.anio_crear(gen_random_uuid(), :y0, :'sep', make_date(:y0, 12, 31)) ->> 'id' as anio0 \gset
select api.anio_crear(gen_random_uuid(), :y, make_date(:y, 1, 1), make_date(:y, 12, 31)) ->> 'id' as anio1 \gset
select api.anio_crear(gen_random_uuid(), :y2, make_date(:y2, 1, 1), make_date(:y2, 12, 31)) ->> 'id' as anio2 \gset
select api.aula_crear(gen_random_uuid(), :'anio0', 4, 'A') ->> 'id' as aula0 \gset
select api.aula_crear(gen_random_uuid(), :'anio1', 4, 'A') ->> 'id' as aula1 \gset
select is(api.anio_activar(gen_random_uuid(), :'anio0') ->> 'estado', 'ACTIVO', 'sin año activo, se activa el año ya terminado');

-- Año en PREPARACION que abarca hoy: nada de asistencia (§7.9) ---------------------------------------
select pg_temp.actuar_como_postgres();
-- Hoy es lectivo aunque sea fin de semana.
insert into app.calendario_excepcion (anio_id, fecha, alcance, tipo, motivo)
values (:'anio1', :'hoy', 'INSTITUCION', 'JORNADA_ESPECIAL', 'Prueba');
select pg_temp.actuar_como(:'aux', :'s_aux');
select (api.estudiante_registrar(gen_random_uuid(), 'Aguilar', 'Ana', '2012-05-01', 'DNI', '81000001', :'aula1', make_date(:y, 1, 1)) -> 'estudiante' ->> 'id') as e1 \gset
select (api.estudiante_registrar(gen_random_uuid(), 'Benites', 'Luis', '2012-05-01', 'DNI', '81000002', :'aula1', make_date(:y, 1, 1)) -> 'estudiante' ->> 'id') as e2 \gset
select pg_temp.actuar_como_postgres();
with l as (insert into app.lote_credencial (tipo, aula_id, cantidad, huella_lote, emitido_por)
           values ('EMISION', :'aula1', 1, repeat('0', 64), :'admin') returning id)
insert into app.credencial (estudiante_id, token_hash, lote_id, emitida_por)
select :'e1', encode(sha256(convert_to('PRUEBA33TOKENAAAAAAAAAAA1', 'UTF8')), 'hex'), l.id, :'admin' from l;
select pg_temp.actuar_como(:'aux', :'s_aux');
select throws_like($$ select api.asistencia_ingreso_qr(gen_random_uuid(), 'PRUEBA33TOKENAAAAAAAAAAA1') $$,
  '%todavía está en preparación%', 'un año en PREPARACION que abarca hoy no acepta el QR');
select throws_like(format($$ select api.asistencia_ingreso_manual(gen_random_uuid(), %L, %L, 'PUNTUAL') $$, :'e2', :'hoy'),
  '%todavía está en preparación%', 'ni el ingreso manual');
select throws_like(format($$ select api.justificacion_registrar(gen_random_uuid(), %L, array[%L::date], 'FALTA', 'Certificado') $$, :'e2', :'hoy'),
  '%todavía está en preparación%', 'ni justificaciones');
select throws_like(format($$ select api.cierre_diario_ejecutar(gen_random_uuid(), 'AULA', %L, %L) $$, :'hoy', :'aula1'),
  '%todavía está en preparación%', 'ni el cierre del día');

-- Activar el año siguiente (N-34) ------------------------------------------------------------------
select pg_temp.actuar_como(:'admin', :'s_admin');
select is(api.anio_activar(gen_random_uuid(), :'anio1') ->> 'estado', 'ACTIVO',
  'el año de hoy se activa porque el activo ya terminó (desde el día siguiente a su fin)');
select is(pg_temp.estado_anio(:'anio0'), 'EN_CIERRE', 'el año terminado pasa a EN_CIERRE');
select throws_like(format($$ select api.anio_activar(gen_random_uuid(), %L) $$, :'anio2'),
  '%sigue en curso hasta el 31/12/' || :y || ': el año siguiente se puede activar desde el 01/01/' || :y2 || '%',
  'no se activa el año siguiente mientras el activo abarque hoy; el mensaje dice desde cuándo');
select is(pg_temp.estado_anio(:'anio1'), 'ACTIVO', 'el año en curso sigue ACTIVO');
select is(pg_temp.estado_anio(:'anio2'), 'PREPARACION', 'el siguiente sigue en PREPARACION');
select lives_ok(format($$ select api.aula_crear(gen_random_uuid(), %L, 1, 'A') $$, :'anio2'),
  'el año siguiente se prepara sin activarlo');

select pg_temp.actuar_como(:'aux', :'s_aux');
select is(api.asistencia_ingreso_qr(gen_random_uuid(), 'PRUEBA33TOKENAAAAAAAAAAA1') ->> 'resultado', 'CONFIRMADO',
  'con el año ACTIVO el QR se acepta');

-- Un año EN_CIERRE que abarca hoy (datos anteriores a N-34) no admite la marcación del día -------------
select pg_temp.actuar_como_postgres();
update app.anio_escolar set estado = 'EN_CIERRE' where id = :'anio1';
select pg_temp.actuar_como(:'aux', :'s_aux');
select throws_like(format($$ select api.asistencia_ingreso_manual(gen_random_uuid(), %L, %L, 'PUNTUAL') $$, :'e2', :'hoy'),
  '%ya no está activo%', 'un año EN_CIERRE no admite la marcación del día');
select pg_temp.actuar_como_postgres();
update app.anio_escolar set estado = 'ACTIVO' where id = :'anio1';

-- Retiro retroactivo en Y-1 (EN_CIERRE): los días que deja de cubrir quedan sin estado -----------------
select (select array_agg(g::date order by g) from generate_series(:'sep'::date, :'sep'::date + 20, interval '1 day') g
         where extract(isodow from g) <= 5) as dias \gset
select (:'dias'::date[])[3] as d_retiro \gset
select (:'dias'::date[])[5] as d_ingreso \gset
select (:'dias'::date[])[10] as d_ultimo \gset
select pg_temp.actuar_como(:'aux', :'s_aux');
select (api.estudiante_registrar(gen_random_uuid(), 'Cruz', 'Mía', '2012-05-01', 'DNI', '81000003', :'aula0', :'sep') -> 'estudiante' ->> 'id') as e3 \gset
select api.asistencia_ingreso_manual(gen_random_uuid(), :'e3', :'d_ingreso', 'PUNTUAL') ->> 'resultado';
select count(*) from (select api.cierre_diario_ejecutar(gen_random_uuid(), 'AULA', d, :'aula0') from unnest(:'dias'::date[]) d
                       where d <= :'d_ultimo') t;
select is(pg_temp.estado(:'e3', :'d_ultimo'), 'CIERRE/FALTA', 'preparación: el cierre deja F');
select api.estudiante_terminar_asignacion(gen_random_uuid(), :'e3', :'d_retiro', 'RETIRO', 'Retiro informado tarde');
select pg_temp.actuar_como_postgres();
select is((select count(*)::int from app.estado_diario e where e.estudiante_id = :'e3' and e.fecha >= :'d_retiro'
            and e.clasificacion_final = 'FALTA'), 0,
  'tras el retiro retroactivo no quedan F en días sin asignación (invariante 8)');
select is(pg_temp.estado(:'e3', :'d_ingreso'), 'MANUAL/PUNTUAL', 'un ingreso físico sí conserva su estado');
select is((select clasificacion_final from app.estado_diario_historial where estudiante_id = :'e3' and fecha = :'d_ultimo'
            order by id desc limit 1), 'PENDIENTE', 'el historial registra el paso a pendiente');
select is((select count(*)::int from app.estado_diario where estudiante_id = :'e3' and fecha < :'d_retiro' and clasificacion_final = 'FALTA'), 2,
  'los días anteriores al retiro conservan su F');
select ok(not exists (select 1 from app.estado_diario e where not exists (
            select 1 from app.asignacion_estudiante s where s.estudiante_id = e.estudiante_id and s.vigencia @> e.fecha)
            and e.hecho_id is null),
  'ningún estado sin asignación efectiva ni ingreso físico');
select (select count(*)::int from jsonb_array_elements(app.matriz_mensual(:'aula0', :'sep') -> 'filas' -> 0 -> 'celdas') c
         where c ->> 's' = 'F') as f_matriz \gset
select pg_temp.actuar_como(:'admin', :'s_admin');
select is((api.estadisticas(:'sep', (:'sep'::date + 29), 'AULA', :'aula0') -> 'total' ->> 'faltas')::int, :f_matriz,
  'las estadísticas cuentan las mismas F que el reporte del mes (RF-REP-05)');

select * from finish();
rollback;
