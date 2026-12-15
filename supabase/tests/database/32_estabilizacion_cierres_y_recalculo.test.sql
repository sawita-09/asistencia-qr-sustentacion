-- Estabilización (auditoría 20-10-2026): recálculo sin asignación, FIN_DE_AÑO al
-- cerrar el año y bloqueo compartido del mes (invariantes 8 y 11; RF-EST-07; E-19).
-- El año va del primer día del mes anterior hasta ayer (como en 29).
begin;
create extension if not exists pgtap with schema extensions;
\ir ../ayudantes/autenticacion.psql
select plan(16);

select pg_temp.crear_personal('admin@prueba.local', array['ADMIN']) as admin \gset
select pg_temp.crear_sesion(:'admin') as s_admin \gset
select pg_temp.crear_personal('aux@prueba.local', array['AUXILIAR']) as aux \gset
select pg_temp.crear_sesion(:'aux') as s_aux \gset

create function pg_temp.hoy() returns date language sql security definer set search_path = '' as $$ select app.fecha_escolar(); $$;
create function pg_temp.estado(p uuid, f date) returns text language sql security definer set search_path = '' as $$
  select coalesce((select origen || '/' || clasificacion_final from app.estado_diario where estudiante_id = p and fecha = f), 'SIN_ESTADO'); $$;
create function pg_temp.causa(p uuid) returns text language sql security definer set search_path = '' as $$
  select coalesce(causa_termino, 'NULL') from app.asignacion_estudiante where estudiante_id = p order by lower(vigencia) limit 1; $$;
create function pg_temp.recalcular(p uuid, f date) returns text language sql security definer set search_path = '' as $$
  select coalesce((app.recalcular_estado_diario(p, f)).clasificacion_final, 'SIN_ESTADO'); $$;
create function pg_temp.cerrar_dias(p_aula uuid, p_desde date, p_hasta date) returns void language plpgsql as $$
declare d date;
begin
  for d in select g::date from generate_series(p_desde, p_hasta, interval '1 day') g where extract(isodow from g) <= 5 loop
    perform api.cierre_diario_ejecutar(gen_random_uuid(), 'AULA', d, p_aula);
  end loop;
end; $$;
-- Bloqueos consultivos de la transacción actual sobre la clave del mes.
create function pg_temp.bloqueos_mes(p_aula uuid, p_fecha date) returns text language sql security definer set search_path = '' as $$
  select coalesce(string_agg(l.mode, ' ' order by l.mode), 'NINGUNO')
    from pg_catalog.pg_locks l
   where l.locktype = 'advisory' and l.pid = pg_catalog.pg_backend_pid() and l.granted
     and ((l.classid::bigint << 32) | l.objid::bigint) = app.clave_bloqueo_mes(p_aula, p_fecha); $$;
create function pg_temp.periodo(p_aula uuid, p_fecha date) returns void language sql security definer set search_path = '' as $$
  select app.periodo_abierto_o_error(p_aula, p_fecha); $$;

select (date_trunc('month', pg_temp.hoy()) - interval '1 month')::date as mes1 \gset
-- api.anio_crear exige el mismo año calendario: en enero (mes anterior = diciembre del año
-- pasado) el año de la prueba termina el 31-12 en vez de ayer.
select least(pg_temp.hoy() - 1, make_date(extract(year from :'mes1'::date)::int, 12, 31)) as fin \gset
select (select d::date from generate_series(:'mes1'::date, :'mes1'::date + 6, interval '1 day') d where extract(isodow from d) <= 5 order by d offset 1 limit 1) as d2 \gset
select (select d::date from generate_series(:'mes1'::date, :'mes1'::date + 6, interval '1 day') d where extract(isodow from d) <= 5 order by d offset 2 limit 1) as d3 \gset

select pg_temp.actuar_como(:'admin', :'s_admin');
select extract(year from :'mes1'::date)::int as y \gset
select api.anio_crear(gen_random_uuid(), :y, :'mes1', :'fin') ->> 'id' as anio \gset
select api.anio_activar(gen_random_uuid(), :'anio');
select api.aula_crear(gen_random_uuid(), :'anio', 2, 'C') ->> 'id' as a2c \gset
-- Aulas sin estudiantes, solo para observar el bloqueo del mes dentro de esta transacción.
select api.aula_crear(gen_random_uuid(), :'anio', 2, 'D') ->> 'id' as a2d \gset
select api.aula_crear(gen_random_uuid(), :'anio', 2, 'E') ->> 'id' as a2e \gset
select pg_temp.actuar_como_postgres();
insert into app.horario_version (apertura, entrada, tolerancia_minutos, limite_qr, salida_regular, fin_salida, motivo)
values (time '00:00', time '00:00', 0, time '23:58', time '23:58', time '23:59', 'Prueba');

select pg_temp.actuar_como(:'aux', :'s_aux');
select (api.estudiante_registrar(gen_random_uuid(), 'Aguilar', 'Ana', '2012-05-01', 'DNI', '80000001', :'a2c', :'mes1') -> 'estudiante' ->> 'id') as e1 \gset
select (api.estudiante_registrar(gen_random_uuid(), 'Benites', 'Luis', '2012-05-01', 'DNI', '80000002', :'a2c', :'mes1') -> 'estudiante' ->> 'id') as e2 \gset
select (api.estudiante_registrar(gen_random_uuid(), 'Cruz', 'Mía', '2012-05-01', 'DNI', '80000003', :'a2c', :'mes1') -> 'estudiante' ->> 'id') as e3 \gset

-- 3. Recálculo sin asignación efectiva (retiro retroactivo) -------------------------------------------------
select api.asistencia_regularizar(gen_random_uuid(), :'e1', :'d2', 'FALTA', 'No vino', 'Lista de clase');
select api.justificacion_registrar(gen_random_uuid(), :'e1', array[:'d2'::date], 'FALTA', 'Certificado') -> 'justificacion' ->> 'id' as j1 \gset
select api.asistencia_ingreso_manual(gen_random_uuid(), :'e2', :'d2', 'PUNTUAL');
select is(pg_temp.estado(:'e1', :'d2'), 'REGULARIZACION/JUSTIFICADA', 'preparación: «Ausente» justificado');
-- Retiro desde d2: la asignación ya no cubre ese día (la regularización y la justificación quedan).
select api.estudiante_terminar_asignacion(gen_random_uuid(), :'e1', :'d2', 'RETIRO', 'Se retiró del colegio');
select api.estudiante_terminar_asignacion(gen_random_uuid(), :'e2', :'d2', 'RETIRO', 'Se retiró del colegio');
select lives_ok(format($$ select api.justificacion_anular(gen_random_uuid(), %L, 'Registrada por error') $$, :'j1'),
  'anular la justificación de un día sin asignación ya no falla con un error interno');
select is(pg_temp.estado(:'e1', :'d2'), 'SIN_ESTADO',
  'sin asignación efectiva ni ingreso, el día queda sin estado (invariante 8)');
select is(pg_temp.recalcular(:'e2', :'d2'), 'PUNTUAL',
  'un ingreso físico sí sostiene el estado aunque la asignación haya terminado después');
select pg_temp.actuar_como_postgres();
select is((select clasificacion_final from app.estado_diario_historial where estudiante_id = :'e1' and fecha = :'d2'
            order by id desc limit 1), 'PENDIENTE', 'el historial registra el paso a pendiente');

-- 1. Bloqueo compartido del mes en toda modificación --------------------------------------------------------
select is(pg_temp.bloqueos_mes(:'a2d', :'d3'), 'NINGUNO', 'sin modificar el mes de un aula no hay bloqueo sobre él');
select pg_temp.periodo(:'a2d', :'d3');
select is(pg_temp.bloqueos_mes(:'a2d', :'d3'), 'ShareLock',
  'comprobar que el mes está abierto toma el bloqueo compartido del mes (espera a un cierre mensual en curso)');
select is(pg_temp.bloqueos_mes(:'a2e', :'d3'), 'NINGUNO', 'otra aula sigue sin bloqueo');
select pg_temp.actuar_como(:'aux', :'s_aux');
select api.calendario_excepcion_crear(gen_random_uuid(), :'anio', :'d3', 'AULA', null, :'a2e', 'NO_LECTIVO', null, 'Prueba', 'SIN_CLASES');
select api.estudiante_incorporar(gen_random_uuid(), :'e1', :'a2c', :'d3');
select pg_temp.actuar_como_postgres();
select is(pg_temp.bloqueos_mes(:'a2e', :'d3'), 'ShareLock',
  'el calendario (y las asignaciones) también toman el bloqueo compartido, vía disparador');
select is(app.clave_bloqueo_mes(:'a2c', :'d3'), app.clave_bloqueo_mes(:'a2c', :'mes1'),
  'todos los días de un mes comparten la misma clave de bloqueo');

-- 4. FIN_DE_AÑO al cerrar el año ----------------------------------------------------------------------------
select pg_temp.actuar_como(:'aux', :'s_aux');
select pg_temp.cerrar_dias(:'a2c', :'mes1', :'fin');
select api.cierre_mensual_ejecutar(gen_random_uuid(), :'mes1', 'AULA', :'a2c');
select api.cierre_mensual_ejecutar(gen_random_uuid(), date_trunc('month', :'fin'::date)::date, 'AULA', :'a2c');
select pg_temp.actuar_como(:'admin', :'s_admin');
select is(pg_temp.causa(:'e3'), 'NULL', 'antes de cerrar el año la asignación abierta no tiene causa');
select is(api.anio_cerrar(gen_random_uuid(), :'anio') ->> 'estado', 'CERRADO', 'el año se cierra');
select is(pg_temp.causa(:'e3'), 'FIN_DE_AÑO', 'al cerrar el año, la asignación abierta termina por FIN_DE_AÑO (RF-EST-07)');
select is(pg_temp.causa(:'e2'), 'RETIRO', 'una asignación ya terminada conserva su causa');
select pg_temp.actuar_como_postgres();
select is((select (despues ->> 'asignaciones_fin_de_anio')::int from app.auditoria where accion = 'anio.cerrar' order by id desc limit 1), 2,
  'la auditoría del cierre del año cuenta las asignaciones terminadas (e3 y la incorporación de e1)');
select ok((select terminada_por = :'admin' and terminada_en is not null from app.asignacion_estudiante
            where estudiante_id = :'e3'), 'queda quién y cuándo las terminó');

select * from finish();
rollback;
