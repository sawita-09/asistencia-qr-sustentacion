-- Cierre mensual versionado, reapertura, mes cerrado y avisos internos
-- (RF-MES-01 a 05, RF-COR-03, N-29, N-30; E-18, E-22).
-- Usa el mes anterior al actual como «mes terminado».
begin;
create extension if not exists pgtap with schema extensions;
\ir ../ayudantes/autenticacion.psql
select plan(45);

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

select pg_temp.actuar_como(:'admin', :'s_admin');
select extract(year from pg_temp.hoy())::int as y \gset
select api.anio_crear(gen_random_uuid(), :y, make_date(:y, 1, 2), make_date(:y, 12, 30)) ->> 'id' as anio \gset
select api.anio_activar(gen_random_uuid(), :'anio');
select api.aula_crear(gen_random_uuid(), :'anio', 1, 'A') ->> 'id' as a1a \gset
select api.aula_crear(gen_random_uuid(), :'anio', 1, 'B') ->> 'id' as a1b \gset
select pg_temp.horario();

select pg_temp.actuar_como(:'aux', :'s_aux');
select pg_temp.registrar('Benites', '76000002', :'a1a', :'mes') as e1 \gset
select pg_temp.registrar('Aguilar', '76000001', :'a1a', :'mes') as e2 \gset
-- e2 cambia a 1.º B desde el 8.º día lectivo (N-30).
select api.estudiante_cambiar_aula(gen_random_uuid(), :'e2', :'a1b', :'d8', 'Cambio de sección');
select api.asistencia_ingreso_manual(gen_random_uuid(), :'e1', :'d1', 'PUNTUAL');
select api.asistencia_ingreso_manual(gen_random_uuid(), :'e1', :'d2', 'TARDANZA');
select api.justificacion_registrar(gen_random_uuid(), :'e1', array[:'d3'::date], 'FALTA', 'Certificado 1');
select api.asistencia_confirmar_presencia(gen_random_uuid(), :'e1', :'d4');

-- Requisitos del cierre (RF-MES-01) ------------------------------------------------------------------------
select is(pg_temp.vp(date_trunc('month', pg_temp.hoy())::date, :'a1a') ->> 'estado', 'MES_EN_CURSO', 'el mes en curso no se cierra');
select is(pg_temp.vp(:'mes', :'a1a') ->> 'estado', 'DIAS_SIN_CERRAR', 'sin cerrar sus días, el mes no se cierra');
select ok(jsonb_array_length(pg_temp.vp(:'mes', :'a1a') -> 'dias_sin_cerrar') >= 18, 'la vista previa lista los días sin cierre');
select pg_temp.cerrar_dias(:'a1a', :'mes');
select pg_temp.cerrar_dias(:'a1b', :'mes');
select is(pg_temp.vp(:'mes', :'a1a') ->> 'estado', 'PENDIENTES', 'una clasificación pendiente impide el cierre (RF-COR-03)');
select is((pg_temp.vp(:'mes', :'a1a') ->> 'pendientes')::int, 1, '…y se cuenta');
select api.asistencia_regularizar(gen_random_uuid(), :'e1', :'d4', 'PUNTUAL', 'Llegó a tiempo', 'Constancia');
select is(pg_temp.vp(:'mes', :'a1a') ->> 'estado', 'LISTO', 'con todo cerrado y sin pendientes, está listo');
select is((pg_temp.vp(:'mes', :'a1a') ->> 'salidas_sin_registrar')::int, 3, 'las salidas sin registrar son solo observaciones');
select is(api.meses_pendientes_cierre() -> 0 ->> 'mes', :'mes', 'el mes terminado aparece como pendiente de cierre');

-- Cerrar (RF-MES-02) -----------------------------------------------------------------------------------------
select api.cierre_mensual_ejecutar('ffffffff-0000-0000-0000-000000000c01', :'mes', 'GRADO', null, 1) as c1 \gset
select is((select string_agg((a ->> 'aula') || ':' || (a ->> 'estado'), ' ' order by a ->> 'aula')
             from jsonb_array_elements((:'c1'::jsonb) -> 'aulas') a), '1.º A:CERRADO 1.º B:CERRADO', 'cierra por lote con resultado por aula');
select is(api.cierre_mensual_ejecutar('ffffffff-0000-0000-0000-000000000c01', :'mes', 'GRADO', null, 1), :'c1'::jsonb,
  'el reintento devuelve el mismo resultado');
select is(api.cierre_mensual_ejecutar(gen_random_uuid(), :'mes', 'AULA', :'a1a') -> 'aulas' -> 0 ->> 'estado', 'YA_CERRADO',
  'cerrar de nuevo no crea otra versión');
select pg_temp.actuar_como_postgres();
select (select id from app.cierre_mensual where aula_id = :'a1a' and estado = 'VIGENTE') as cierre1 \gset
select is((select version from app.cierre_mensual where id = :'cierre1'), 1, 'primera versión');
select is((select string_agg(apellidos, ' ' order by orden) from app.cierre_mensual_fila where cierre_id = :'cierre1'),
  'Aguilar Benites', 'la instantánea guarda el orden alfabético (N-14)');
select is(pg_temp.celda(:'cierre1', :'e1', extract(day from :'d1'::date)::int), '.', 'puntual se guarda como «.»');
select is(pg_temp.celda(:'cierre1', :'e1', extract(day from :'d2'::date)::int), 'T', 'tardanza como «T»');
select is(pg_temp.celda(:'cierre1', :'e1', extract(day from :'d3'::date)::int), 'J', 'justificada como «J»');
select is(pg_temp.celda(:'cierre1', :'e1', extract(day from :'d5'::date)::int), 'F', 'falta del cierre como «F»');
select is(pg_temp.celda(:'cierre1', :'e1', extract(day from :'sabado'::date)::int), 'NO_ACADEMICO', 'el sábado es día no académico');
select is(pg_temp.celda(:'cierre1', :'e2', extract(day from :'d8'::date)::int), 'TRASLADADO',
  'en el aula anterior, el cambio de sección se sombrea como trasladado (N-30)');
select is(pg_temp.celda((select id from app.cierre_mensual where aula_id = :'a1b' and estado = 'VIGENTE'), :'e2',
  extract(day from :'d1'::date)::int), 'SIN_MATRICULA', 'en la nueva aula, antes del cambio: sin matrícula');
select is((select documento ->> 'numero' from app.cierre_mensual_fila where cierre_id = :'cierre1' and estudiante_id = :'e1'),
  '76000002', 'la instantánea guarda el documento tal como se mostró');
select is((select count(*)::int from app.aviso_interno where destinatario_id = :'admin' and tipo = 'CIERRE_MENSUAL'), 2,
  'un aviso por aula cerrada al administrador, sin duplicados (RF-MES-05)');
select is((select count(*)::int from app.aviso_interno where destinatario_id = :'aux'), 0, 'el auxiliar no recibe esos avisos');
select is((select count(*)::int from app.auditoria where accion = 'cierre_mensual.ejecutar'), 2, 'cada cierre queda auditado');

-- Mes cerrado: rechaza cambios directos e indirectos (E-18, E-22) ----------------------------------------------------------
select pg_temp.actuar_como(:'aux', :'s_aux');
select is(jsonb_array_length(api.meses_pendientes_cierre()), 0, 'ya no quedan meses pendientes');
select throws_ok(format($$ select api.calendario_excepcion_crear(gen_random_uuid(), %L, %L, 'INSTITUCION', null, null, 'NO_LECTIVO', null, 'Feriado') $$,
  :'anio', :'d5'), 'PT409', null, 'no se cambia el calendario de un mes cerrado');
select throws_ok(format($$ select api.justificacion_registrar(gen_random_uuid(), %L, array[%L::date], 'FALTA', 'Oficio') $$, :'e1', :'d5'),
  'PT409', 'El mes de esa fecha ya está cerrado para el aula: un administrador debe reabrirlo para cambiarlo.',
  'no se justifica en un mes cerrado (RF-JUS-03)');
select throws_ok(format($$ select api.asistencia_regularizar(gen_random_uuid(), %L, %L, 'PUNTUAL', 'Motivo', 'Fundamento') $$, :'e1', :'d5'),
  'PT409', null, 'ni se regulariza');
select throws_ok(format($$ select api.asistencia_ingreso_manual(gen_random_uuid(), %L, %L, 'PUNTUAL', null, 'CARGA_CONTINGENCIA') $$, :'e1', :'d5'),
  'PT409', null, 'la carga de contingencia después del cierre mensual se rechaza (E-22)');
select throws_ok(format($$ select api.estudiante_cambiar_aula(gen_random_uuid(), %L, %L, %L, 'Corrección') $$, :'e1', :'a1b', :'d5'),
  'PT409', 'Ese cambio afecta días de un mes ya cerrado del aula: un administrador debe reabrirlo primero.',
  'ni se cambia una asignación que afecte días cerrados');
select throws_ok(format($$ select api.asistencia_salida_manual(gen_random_uuid(), %L, %L, null, null) $$, :'e1', :'d1'),
  'PT422', null, 'una salida en un mes cerrado exige motivo');
select is(api.asistencia_salida_manual(gen_random_uuid(), :'e1', :'d1', null, 'Se olvidó registrar') ->> 'resultado', 'CONFIRMADO',
  'pero con motivo se admite: no altera la clasificación ni el reporte (RF-MES-03)');

-- Reapertura (RF-MES-04) ---------------------------------------------------------------------------------------------
select throws_ok(format($$ select api.cierre_mensual_reabrir(gen_random_uuid(), %L, %L, 'Corrección') $$, :'a1a', :'mes'),
  'PT403', null, 'el auxiliar no reabre meses');
select pg_temp.actuar_como(:'admin', :'s_admin');
select throws_ok(format($$ select api.cierre_mensual_reabrir(gen_random_uuid(), %L, %L, '') $$, :'a1a', :'mes'),
  'PT422', null, 'reabrir exige motivo');
select is(api.cierre_mensual_reabrir(gen_random_uuid(), :'a1a', :'mes', 'Carga de contingencia tardía') ->> 'estado', 'LISTO',
  'reabierto, el mes vuelve a estar listo para cerrarse');
select throws_ok(format($$ select api.cierre_mensual_reabrir(gen_random_uuid(), %L, %L, 'Otra vez') $$, :'a1a', :'mes'),
  'PT409', 'Ese mes no está cerrado para el aula.', 'no se reabre un mes abierto');
select pg_temp.actuar_como(:'aux', :'s_aux');
select is(api.asistencia_ingreso_manual(gen_random_uuid(), :'e1', :'d5', 'TARDANZA', null, 'CARGA_CONTINGENCIA') ->> 'resultado', 'CONFIRMADO',
  'tras la reapertura, la contingencia se acepta (E-22)');
select is(api.cierre_mensual_ejecutar(gen_random_uuid(), :'mes', 'AULA', :'a1a') -> 'aulas' -> 0 -> 'cierre' ->> 'version', '2',
  'el nuevo cierre genera la versión 2');
select pg_temp.actuar_como_postgres();
select is((select string_agg(version || ':' || estado, ' ' order by version) from app.cierre_mensual where aula_id = :'a1a'),
  '1:SUSTITUIDA 2:VIGENTE', 'la versión anterior queda sustituida, nunca se borra');
select is(pg_temp.celda((select id from app.cierre_mensual where aula_id = :'a1a' and version = 2), :'e1', extract(day from :'d5'::date)::int),
  'T', 'la nueva versión refleja la carga de contingencia');
select is(pg_temp.celda(:'cierre1', :'e1', extract(day from :'d5'::date)::int), 'F', 'y la versión 1 se conserva tal cual');
select is((select count(*)::int from app.auditoria where accion = 'cierre_mensual.reabrir' and motivo is not null), 1,
  'la reapertura queda auditada con su motivo');

-- Avisos ---------------------------------------------------------------------------------------------------------------------
select pg_temp.actuar_como(:'admin', :'s_admin');
select api.avisos_listar() as av \gset
select is(((:'av'::jsonb) ->> 'no_leidos')::int, 3, 'el administrador tiene sus avisos sin leer');
select is((api.aviso_marcar_leido(((:'av'::jsonb) -> 'avisos' -> 0 ->> 'id')::uuid) ->> 'no_leidos')::int, 2, 'marcar como leído');
select pg_temp.actuar_como(:'aux', :'s_aux');
select throws_ok(format($$ select api.aviso_marcar_leido(%L) $$, (:'av'::jsonb) -> 'avisos' -> 0 ->> 'id'),
  'PT404', null, 'nadie marca los avisos de otro');

select * from finish();
rollback;
