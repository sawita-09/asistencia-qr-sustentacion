-- Estadísticas (RF-REP-05/06, E-20), actividad (RF-REP-08) y auditoría (RF-AUD-01).
begin;
create extension if not exists pgtap with schema extensions;
\ir ../ayudantes/autenticacion.psql
select plan(27);

select pg_temp.crear_personal('admin@prueba.local', array['ADMIN']) as admin \gset
select pg_temp.crear_sesion(:'admin') as s_admin \gset
select pg_temp.crear_personal('aux@prueba.local', array['AUXILIAR']) as aux \gset
select pg_temp.crear_sesion(:'aux') as s_aux \gset
select pg_temp.crear_personal('tutor@prueba.local', array['DOCENTE']) as tutor \gset
select pg_temp.crear_sesion(:'tutor') as s_tutor \gset
create function pg_temp.hoy() returns date language sql security definer set search_path = '' as $$ select app.fecha_escolar(); $$;
-- Estados diarios ficticios (la estadística lee la misma fuente que el reporte).
create function pg_temp.estados(p_est uuid, p_desde date, p_lista text[]) returns void language plpgsql security definer set search_path = '' as $$
declare
  v_asig app.asignacion_estudiante;
  v_i int := 0;
  v_c text;
begin
  foreach v_c in array p_lista loop
    v_asig := app.asignacion_en_fecha(p_est, p_desde + v_i);
    insert into app.estado_diario (estudiante_id, fecha, asignacion_id, aula_id, resultado_base, origen, clasificacion_final)
    values (p_est, p_desde + v_i, v_asig.id, v_asig.aula_id,
            case v_c when 'PUNTUAL' then 'PUNTUAL' when 'TARDANZA' then 'TARDANZA' when 'TARDANZA_JUSTIFICADA' then 'TARDANZA'
                     when 'PENDIENTE' then 'PENDIENTE_PUNTUALIDAD' else 'FALTA' end,
            case when v_c in ('FALTA', 'JUSTIFICADA') then 'CIERRE' when v_c = 'PENDIENTE' then 'PRESENCIA' else 'MANUAL' end,
            v_c);
    v_i := v_i + 1;
  end loop;
end; $$;
create function pg_temp.aula(j jsonb, nombre text) returns jsonb language sql as $$
  select a from jsonb_array_elements(j -> 'aulas') a where a ->> 'aula' = nombre; $$;

-- Los 16 días ficticios van antes de hoy y en el mismo año escolar que hoy (el tutor y la actividad
-- se consultan con la fecha de hoy), y api.anio_crear exige un solo año calendario: el año es el
-- calendario entero y el tramo empieza el 1 del mes anterior, o el 01-01 en enero y febrero. Del 01-01
-- al 16-01 no caben 16 días antes de hoy en el año: la prueba se salta (vacaciones; antes fallaba
-- todo enero y febrero, revisión del 12-12-2026).
select extract(month from pg_temp.hoy()) = 1 and extract(day from pg_temp.hoy()) <= 16 as sin_tramo \gset
\if :sin_tramo
select skip('Del 01-01 al 16-01 no caben 16 días antes de hoy dentro del mismo año escolar', 27);
\else
select greatest(date_trunc('month', pg_temp.hoy()) - interval '1 month', date_trunc('year', pg_temp.hoy()))::date as desde \gset
select (pg_temp.hoy() - 1) as hasta \gset

select pg_temp.actuar_como(:'admin', :'s_admin');
select extract(year from pg_temp.hoy())::int as y \gset
select api.anio_crear(gen_random_uuid(), :y, make_date(:y, 1, 1), make_date(:y, 12, 31)) ->> 'id' as anio \gset
select api.anio_activar(gen_random_uuid(), :'anio');
select api.aula_crear(gen_random_uuid(), :'anio', 1, 'A') ->> 'id' as a1a \gset
select api.aula_crear(gen_random_uuid(), :'anio', 1, 'B') ->> 'id' as a1b \gset
select api.aula_crear(gen_random_uuid(), :'anio', 2, 'A') ->> 'id' as a2a \gset
select api.asignacion_docente_crear(gen_random_uuid(), :'tutor', :'a1a', 'TUTORIA');
select pg_temp.actuar_como(:'aux', :'s_aux');
select (api.estudiante_registrar(gen_random_uuid(), 'Aguilar', 'Ana', '2012-05-01', 'DNI', '79100001', :'a1a', :'desde') -> 'estudiante' ->> 'id') as e1 \gset
select (api.estudiante_registrar(gen_random_uuid(), 'Benites', 'Luis', '2012-05-01', 'DNI', '79100002', :'a1b', :'desde') -> 'estudiante' ->> 'id') as e2 \gset
select (api.estudiante_registrar(gen_random_uuid(), 'Cruz', 'Mía', '2012-05-01', 'DNI', '79100003', :'a2a', :'desde') -> 'estudiante' ->> 'id') as e3 \gset
select pg_temp.actuar_como_postgres();
-- E-20: P=8, T=1, U=1, F=2, J=3 (+1 pendiente, que no entra al porcentaje).
select pg_temp.estados(:'e1', :'desde', array['PUNTUAL','PUNTUAL','PUNTUAL','PUNTUAL','PUNTUAL','PUNTUAL','PUNTUAL','PUNTUAL',
  'TARDANZA','TARDANZA_JUSTIFICADA','FALTA','FALTA','JUSTIFICADA','JUSTIFICADA','JUSTIFICADA','PENDIENTE']);
select pg_temp.estados(:'e2', :'desde', array['PUNTUAL', 'FALTA']);
select pg_temp.estados(:'e3', :'desde', array['JUSTIFICADA', 'JUSTIFICADA']);
insert into app.horario_version (apertura, entrada, tolerancia_minutos, limite_qr, salida_regular, fin_salida, motivo)
values (time '00:00', time '00:00', 0, time '23:58', time '23:58', time '23:59', 'Prueba');
-- Los estados ficticios caen en días seguidos: los sábados y domingos del tramo se declaran con
-- clases, porque las estadísticas solo cuentan días lectivos (hallazgo 34).
insert into app.calendario_excepcion (anio_id, fecha, alcance, tipo, motivo)
select :'anio', d::date, 'INSTITUCION', 'JORNADA_ESPECIAL', 'Prueba: fin de semana con clases'
  from generate_series(:'desde'::date, least(:'desde'::date + 20, :'hasta'::date), interval '1 day') d where extract(isodow from d) > 5;
select pg_temp.actuar_como(:'admin', :'s_admin');
select api.calendario_excepcion_crear(gen_random_uuid(), :'anio', pg_temp.hoy(), 'INSTITUCION', null, null, 'JORNADA_ESPECIAL', null, 'Prueba');

-- Estadísticas -------------------------------------------------------------------------------------------------
select pg_temp.actuar_como(:'aux', :'s_aux');
select api.estadisticas(:'desde', :'hasta', 'SECUNDARIA') as est \gset
select is(pg_temp.aula(:'est', '1.º A') ->> 'porcentaje', '83.3', 'E-20: P=8, T=1, U=1, F=2, J=3 → 83,3 %');
select is((pg_temp.aula(:'est', '1.º A') ->> 'justificadas')::int, 3, 'las J se cuentan pero quedan fuera del porcentaje');
select is((pg_temp.aula(:'est', '1.º A') ->> 'pendientes')::int, 1, 'los pendientes se informan aparte (RF-REP-07)');
select is(pg_temp.aula(:'est', '1.º B') ->> 'porcentaje', '50.0', 'un decimal');
select is(pg_temp.aula(:'est', '2.º A') ->> 'porcentaje', null, 'sin días evaluables: sin porcentaje');
select is((select g ->> 'porcentaje' from jsonb_array_elements((:'est'::jsonb) -> 'grados') g where (g ->> 'grado')::int = 1), '78.6',
  'el grado suma conteos (11/14 = 78,6 %), no promedia porcentajes (66,7 %)');
select is((:'est'::jsonb) -> 'total' ->> 'porcentaje', '78.6', 'la secundaria también suma conteos');
select is(api.estadisticas(:'desde', :'hasta', 'SECUNDARIA') -> 'estudiantes', 'null'::jsonb, 'por estudiante solo en la vista de un aula');
select is(jsonb_array_length(api.estadisticas(:'desde', :'hasta', 'AULA', :'a1a') -> 'estudiantes'), 1, 'en un aula, una fila por estudiante');
select throws_ok(format($$ select api.estadisticas(%L, %L, 'SECUNDARIA') $$, :'hasta', :'desde'), 'PT422', null, 'el rango se valida');

-- Días sin cerrar: las faltas nacen con el cierre, así que el porcentaje de esos días solo cuenta a quienes llegaron.
select is((api.estadisticas(:'desde', :'hasta', 'SECUNDARIA') ->> 'dias_sin_cerrar')::int, 10,
  'sin ningún cierre, cuentan los 10 días con ingresos (los de solo faltas, justificadas o pendientes no)');
select pg_temp.actuar_como_postgres();
insert into app.cierre_diario (aula_id, fecha, modalidad, responsable_id)
select :'a1a', (:'desde')::date + i, 'MANUAL', :'admin' from generate_series(0, 9) i;
select pg_temp.actuar_como(:'aux', :'s_aux');
select is((api.estadisticas(:'desde', :'hasta', 'AULA', :'a1a') ->> 'dias_sin_cerrar')::int, 0, 'un aula con todos sus días cerrados: ninguno');
select is((api.estadisticas(:'desde', :'hasta', 'SECUNDARIA') ->> 'dias_sin_cerrar')::int, 1,
  'basta un aula sin cerrar (1.º B, el primer día) para que el día cuente');
select pg_temp.actuar_como_postgres();
insert into app.cierre_diario (aula_id, fecha, modalidad, responsable_id) values (:'a1b', :'desde', 'MANUAL', :'admin');
select pg_temp.actuar_como(:'aux', :'s_aux');
select is((api.estadisticas(:'desde', :'hasta', 'SECUNDARIA') ->> 'dias_sin_cerrar')::int, 0, 'con todo cerrado: ninguno');
select pg_temp.actuar_como_postgres();
update app.cierre_diario set deshecho_en = clock_timestamp(), deshecho_por = :'admin', motivo_deshacer = 'Prueba'
 where aula_id = :'a1b' and fecha = :'desde';
select pg_temp.actuar_como(:'aux', :'s_aux');
select is((api.estadisticas(:'desde', :'hasta', 'SECUNDARIA') ->> 'dias_sin_cerrar')::int, 1, 'un cierre deshecho vuelve a contar como sin cerrar');

-- Matriz §5: el tutor ve solo su tutoría; el auxiliar no ve años cerrados --------------------------------------------
select pg_temp.actuar_como(:'tutor', :'s_tutor');
select is(api.estadisticas(:'desde', :'hasta', 'AULA', :'a1a') -> 'total' ->> 'porcentaje', '83.3', 'el tutor ve su tutoría');
select throws_ok(format($$ select api.estadisticas(%L, %L, 'AULA', %L) $$, :'desde', :'hasta', :'a1b'), 'PT403', null,
  'pero no otra aula');
select throws_ok(format($$ select api.estadisticas(%L, %L, 'SECUNDARIA') $$, :'desde', :'hasta'), 'PT403', null,
  'ni toda la secundaria');
select pg_temp.actuar_como_postgres();
update app.anio_escolar set estado = 'CERRADO' where id = :'anio';
select pg_temp.actuar_como(:'aux', :'s_aux');
select is(jsonb_array_length(api.estadisticas(:'desde', :'hasta', 'SECUNDARIA') -> 'aulas'), 0, 'el auxiliar no consulta años cerrados');
select pg_temp.actuar_como(:'admin', :'s_admin');
select is(jsonb_array_length(api.estadisticas(:'desde', :'hasta', 'SECUNDARIA') -> 'aulas'), 3, 'el administrador sí');
select pg_temp.actuar_como_postgres();
update app.anio_escolar set estado = 'ACTIVO' where id = :'anio';

-- Actividad (RF-REP-08) -------------------------------------------------------------------------------------------------
select pg_temp.actuar_como(:'aux', :'s_aux');
select api.asistencia_ingreso_manual('eeeeeeee-0000-0000-0000-000000000f01', :'e2', pg_temp.hoy(), 'PUNTUAL') is not null;
select api.asistencia_ingreso_manual('eeeeeeee-0000-0000-0000-000000000f01', :'e2', pg_temp.hoy(), 'PUNTUAL') is not null;
select api.actividad_resumen(pg_temp.hoy(), pg_temp.hoy()) as act \gset
select is(jsonb_array_length((:'act'::jsonb) -> 'personas'), 1, 'el auxiliar ve solo su actividad');
select is(((:'act'::jsonb) -> 'personas' -> 0 ->> 'ingresos_manuales')::int, 1, 'un reintento con la misma clave no suma');
select is((:'act'::jsonb) -> 'automaticos', 'null'::jsonb, 'los automáticos solo los ve el administrador');
select pg_temp.actuar_como(:'admin', :'s_admin');
select is(jsonb_array_length(api.actividad_resumen(pg_temp.hoy(), pg_temp.hoy()) -> 'personas'), 2,
  'el administrador ve a todo el personal de asistencia');

-- Auditoría (RF-AUD-01) --------------------------------------------------------------------------------------------------
select ok((api.auditoria_consultar(pg_temp.hoy(), pg_temp.hoy()) ->> 'total')::int
          > (select (api.auditoria_consultar(pg_temp.hoy(), pg_temp.hoy(), array['asistencia']) ->> 'total')::int),
  'el administrador ve toda la auditoría y puede filtrar por tema');
select pg_temp.actuar_como_postgres();
select count(*)::int as propias from app.auditoria
 where actor_id = :'aux' and ocurrido_en >= (pg_temp.hoy()::timestamp at time zone 'America/Lima') \gset
select pg_temp.actuar_como(:'aux', :'s_aux');
select is((api.auditoria_consultar(pg_temp.hoy(), pg_temp.hoy()) ->> 'total')::int, :propias,
  'el auxiliar solo ve su propia actividad');
select ok((select f ?& array['accion', 'actor', 'entidad', 'despues', 'ocurrido_en', 'request_id']
             from jsonb_array_elements(api.auditoria_consultar(pg_temp.hoy(), pg_temp.hoy(), array['asistencia']) -> 'filas') f
            where f ->> 'accion' = 'asistencia.ingreso_manual'),
  'cada fila trae acción, actor, entidad, cambios, instante y request_id');
\endif

select * from finish();
rollback;
