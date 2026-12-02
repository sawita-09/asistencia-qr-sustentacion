-- Familia: consulta de la asistencia de sus hijos y sesión de 7 días (RF-APO-05, invariante 9, N-133 a N-144).
begin;
create extension if not exists pgtap with schema extensions;
\ir ../ayudantes/autenticacion.psql
select plan(34);

select pg_temp.crear_personal('admin@prueba.local', array['ADMIN']) as admin \gset
select pg_temp.crear_sesion(:'admin') as s_admin \gset
select pg_temp.crear_personal('aux@prueba.local', array['AUXILIAR']) as aux \gset
select pg_temp.crear_sesion(:'aux') as s_aux \gset

create function pg_temp.hoy() returns date language sql security definer set search_path = '' as $$ select app.fecha_escolar(); $$;
-- Día hábil n-ésimo antes de hoy, y el último sábado antes de hoy.
create function pg_temp.habil(p_n int) returns date language sql as $$
  select d::date from generate_series(app.fecha_escolar() - 1, app.fecha_escolar() - 40, interval '-1 day') d
   where extract(isodow from d) < 6 offset p_n - 1 limit 1; $$;
create function pg_temp.sabado() returns date language sql as $$
  select d::date from generate_series(app.fecha_escolar() - 1, app.fecha_escolar() - 7, interval '-1 day') d
   where extract(isodow from d) = 6 limit 1; $$;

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
-- Hoy es lectivo aunque la prueba corra en fin de semana.
insert into app.calendario_excepcion (anio_id, fecha, alcance, tipo, motivo)
values (:'anio', pg_temp.hoy(), 'INSTITUCION', 'JORNADA_ESPECIAL', 'Prueba');

-- Familias con vínculo aprobado: f1 con Ana, f2 con Luis. El auxiliar aux también es apoderado de Ana.
create function pg_temp.familia(p_correo text) returns uuid language plpgsql as $$
declare v uuid := pg_temp.crear_usuario(p_correo);
begin
  insert into app.cuenta (id, tipo, nombres, apellidos) values (v, 'FAMILIA', 'Rosa', 'Prueba');
  insert into app.apoderado values (v, 'DNI', '41234567', '987654321', (app.aviso_privacidad_vigente()).version, now());
  return v;
end; $$;
create function pg_temp.aprobar(p_apoderado uuid, p_estudiante uuid) returns uuid language sql as $$
  insert into app.vinculo_apoderado (apoderado_id, estudiante_id, parentesco, identificado_con, grado, seccion, aula_id,
                                     estado, aprobado_por, aprobado_en, verificacion, resuelto_por, resuelto_en)
  select p_apoderado, p_estudiante, 'MADRE', 'DNI', 1, 'A', (select id from app.aula limit 1), 'APROBADO',
         c.id, now(), 'PRESENCIAL', c.id, now()
    from app.cuenta c where c.tipo = 'PERSONAL' and c.id <> p_apoderado limit 1
  returning id; $$;
select pg_temp.familia('rosa@familia.pe') as f1 \gset
select pg_temp.crear_sesion(:'f1') as s_f1 \gset
select pg_temp.familia('juan@familia.pe') as f2 \gset
select pg_temp.crear_sesion(:'f2') as s_f2 \gset
select pg_temp.aprobar(:'f1', :'e1') as v1 \gset
select pg_temp.aprobar(:'f2', :'e2');
insert into app.apoderado values (:'aux', 'DNI', '41112222', '912345678', (app.aviso_privacidad_vigente()).version, now());
select pg_temp.aprobar(:'aux', :'e1');

-- Hechos de Ana: d1 puntual con salida temporal y retorno; d2 falta con cierre y luego justificada;
-- d3 tardanza; hoy, sin registro y sin cierre.
select pg_temp.habil(1) as d1 \gset
select pg_temp.habil(2) as d2 \gset
select pg_temp.habil(3) as d3 \gset
select pg_temp.sabado() as sab \gset
select id as asig from app.asignacion_estudiante where estudiante_id = :'e1' \gset
create function pg_temp.hecho(p_fecha date, p_tipo text, p_hora time, p_clas text default null,
                              p_autorizacion uuid default null, p_rel uuid default null) returns uuid language sql as $$
  insert into app.hecho_asistencia (estudiante_id, fecha, tipo, origen, hora_observada, clasificacion, actor_id,
                                    operation_id, asignacion_id, aula_id, autorizacion_id, relacionado_id)
  select s.estudiante_id, p_fecha, p_tipo, 'MANUAL', p_hora, p_clas, (select id from app.cuenta where tipo = 'PERSONAL' limit 1),
         gen_random_uuid(), s.id, s.aula_id, p_autorizacion, p_rel
    from app.asignacion_estudiante s where s.estudiante_id = (select id from app.estudiante where apellidos = 'Quispe')
  returning id; $$;
select pg_temp.hecho(:'d1', 'INGRESO', '07:42', 'PUNTUAL');
insert into app.autorizacion_movimiento (tipo, fecha, motivo, autoriza, registrada_por, hora_prevista_retorno)
values ('SALIDA_TEMPORAL', :'d1', 'Cita médica confidencial', 'Director Pérez', :'aux', '10:30') returning id as aut \gset
insert into app.autorizacion_movimiento_estudiante (autorizacion_id, estudiante_id) values (:'aut', :'e1');
select pg_temp.hecho(:'d1', 'SALIDA_TEMPORAL', '10:00', null, :'aut') as temporal \gset
select pg_temp.hecho(:'d1', 'RETORNO', '10:40', null, null, :'temporal');
select pg_temp.hecho(:'d1', 'SALIDA_REGULAR', '13:30');
select app.recalcular_estado_diario(:'e1', :'d1');
insert into app.cierre_diario (aula_id, fecha, modalidad, responsable_id) values (:'a1a', :'d2', 'MANUAL', :'aux');
select app.recalcular_estado_diario(:'e1', :'d2');
insert into app.justificacion (estudiante_id, alcance, referencia, creada_por)
values (:'e1', 'FALTA', 'Certificado médico N.º 4471', :'aux') returning id as jus \gset
insert into app.justificacion_fecha (justificacion_id, estudiante_id, fecha) values (:'jus', :'e1', :'d2');
select app.recalcular_estado_diario(:'e1', :'d2');
select pg_temp.hecho(:'d3', 'INGRESO', '08:05', 'TARDANZA');
select app.recalcular_estado_diario(:'e1', :'d3');

-- Hijos de la familia (N-141) ------------------------------------------------------------------------------
select pg_temp.actuar_como(:'f1', :'s_f1');
select api.familia_estudiantes() as hijos \gset
select is(jsonb_array_length(:'hijos'::jsonb), 1, 'la familia ve solo a su hija');
select is((:'hijos'::jsonb) -> 0 ->> 'aula', '1.º A', 'con su aula');
select is((:'hijos'::jsonb) -> 0 -> 'hoy' ->> 'estado', 'SIN_REGISTRO', 'hoy, todavía sin registro…');
select is((:'hijos'::jsonb) -> 0 -> 'hoy' ->> 'cierre_pendiente', 'true', '…y antes del cierre: «Aún sin registro» (N-136)');
select ok(not ((:'hijos'::jsonb) -> 0 ? 'documento'), 'sin el documento del estudiante (N-135)');

-- Un día con ingreso y movimientos (N-133) -------------------------------------------------------------------
select api.familia_dia(:'e1', :'d1') as dia1 \gset
select is((:'dia1'::jsonb) ->> 'estado', 'PUNTUAL', 'la clasificación del día');
select is((:'dia1'::jsonb) ->> 'hora_ingreso', '07:42', 'la hora de ingreso en formato del sistema (N-144)');
select is((:'dia1'::jsonb) ->> 'hora_salida', '13:30', 'la hora de salida');
select is((select string_agg(m ->> 'tipo' || ' ' || (m ->> 'hora'), ', ') from jsonb_array_elements((:'dia1'::jsonb) -> 'movimientos') m),
  'SALIDA_TEMPORAL 10:00, RETORNO 10:40', 'los movimientos con tipo y hora');
select ok((:'dia1'::text) !~ 'Cita médica|Director|Nombre|Apellido', 'sin motivo, sin quién autorizó y sin nombres del personal (N-133)');

-- Falta justificada, tardanza y días sin clases (N-134, N-137) -------------------------------------------------
select api.familia_dia(:'e1', :'d2') as dia2 \gset
select is((:'dia2'::jsonb) ->> 'estado', 'JUSTIFICADA', 'la falta justificada');
select is((:'dia2'::jsonb) ->> 'justificacion', 'FALTA', 'con lo que cubre la justificación');
select ok((:'dia2'::text) !~ 'Certificado', 'sin la referencia de la justificación (N-134)');
select is(api.familia_dia(:'e1', :'d3') ->> 'estado', 'TARDANZA', 'la tardanza');
select is(api.familia_dia(:'e1', :'sab') ->> 'estado', 'SIN_CLASES', 'un sábado: sin clases');
select is(api.familia_dia(:'e1', pg_temp.hoy() + 1) ->> 'estado', 'FUTURO', 'un día futuro');

-- Mes y año (N-138, N-140) ------------------------------------------------------------------------------------
select api.familia_mes(:'e1', :'d1') as mes \gset
select is((:'mes'::jsonb) ->> 'mes', date_trunc('month', :'d1'::date)::date::text, 'devuelve el mes pedido');
select is(jsonb_array_length((:'mes'::jsonb) -> 'dias'),
  -- Hasta el fin del mes o del año de la prueba (30-12): en diciembre son 30 días.
  extract(day from least(date_trunc('month', :'d1'::date) + interval '1 month - 1 day',
                         make_date(:y, 12, 30)))::int, 'con todos sus días');
select is(((:'mes'::jsonb) -> 'resumen_anio' ->> 'puntuales')::int, 1, 'el resumen del año cuenta los puntuales');
select is(((:'mes'::jsonb) -> 'resumen_anio' ->> 'porcentaje')::numeric, 100.0,
  'el porcentaje del año usa la fórmula de las estadísticas (J fuera, T cuenta como asistencia)');
select throws_ok(format($$ select api.familia_mes(%L, %L) $$, :'e1', make_date(:y - 1, 6, 1)), 'PT422', null,
  'solo el año escolar actual (N-138)');
select throws_ok(format($$ select api.familia_dia(%L, %L) $$, :'e1', make_date(:y + 1, 3, 1)), 'PT422', null,
  'ni días de otro año');

-- Acceso solo a lo propio (matriz §5, invariante 9) -------------------------------------------------------------
select throws_ok(format($$ select api.familia_dia(%L, %L) $$, :'e2', :'d1'), 'PT404', null,
  'un estudiante ajeno responde «no existe»');
select throws_ok(format($$ select api.familia_mes(%L) $$, :'e2'), 'PT404', null, '…también en el mes');
select pg_temp.actuar_como_postgres();
update app.vinculo_apoderado set estado = 'REVOCADO', motivo = 'Prueba', resuelto_en = now() where id = :'v1';
select pg_temp.actuar_como(:'f1', :'s_f1');
select throws_ok(format($$ select api.familia_dia(%L, %L) $$, :'e1', :'d1'), 'PT404', null,
  'revocado el vínculo, la siguiente consulta ya no lo ve (invariante 9)');
select is(api.familia_estudiantes(), '[]'::jsonb, '…ni aparece entre sus hijos');
select pg_temp.actuar_como_postgres();

-- Estudiante retirado (N-142) ---------------------------------------------------------------------------------
update app.asignacion_estudiante set vigencia = daterange(lower(vigencia), :'d2'::date) where estudiante_id = :'e2';
select pg_temp.actuar_como(:'f2', :'s_f2');
select is(api.familia_estudiantes() -> 0 ->> 'aula', null, 'un estudiante retirado aparece sin aula vigente');
select is(api.familia_dia(:'e2', :'d1') ->> 'estado', 'SIN_AULA', 'después del retiro, sin aula');
select isnt(api.familia_dia(:'e2', :'d3') ->> 'estado', 'SIN_AULA', 'antes del retiro se ve su historial');

-- Sesión de 7 días para la familia, ocho horas para el personal (N-143, N-227) -------------------------------------------
select pg_temp.actuar_como_postgres();
update app.sesion_actividad set ultima_actividad_humana = now() - interval '3 days' where session_id = :'s_f2';
select pg_temp.actuar_como(:'f2', :'s_f2');
select lives_ok($$ select api.mi_cuenta() $$, 'una familia sigue con la sesión tras 3 días sin actividad');
select is((api.mi_cuenta() ->> 'inactividad_segundos')::int, 604800,
  'la sesión informa su plazo al navegador: 7 días para la cuenta solo de familia (N-167)');
select pg_temp.actuar_como_postgres();
update app.sesion_actividad set ultima_actividad_humana = now() - interval '8 days' where session_id = :'s_f2';
select pg_temp.actuar_como(:'f2', :'s_f2');
select throws_ok($$ select api.mi_cuenta() $$, 'PT401', null, '…pero vence a los 7 días');
select pg_temp.actuar_como(:'aux', :'s_aux');
select is((api.mi_cuenta() ->> 'inactividad_segundos')::int, 28800,
  'y ocho horas para el personal, aunque sea apoderado (N-167, N-227)');
select pg_temp.actuar_como_postgres();
update app.sesion_actividad set ultima_actividad_humana = now() - interval '9 hours' where session_id = :'s_aux';
select pg_temp.actuar_como(:'aux', :'s_aux');
select throws_ok($$ select api.mi_cuenta() $$, 'PT401', null,
  'el auxiliar que también es apoderado mantiene el plazo del personal');
select pg_temp.actuar_como_postgres();

select * from finish();
rollback;
