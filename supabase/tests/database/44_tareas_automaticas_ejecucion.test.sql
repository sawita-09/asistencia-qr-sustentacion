-- Cierre y salida automáticos (RF-ASI-14, RF-SAL-07, N-72 a N-82). El reloj se
-- simula con el instante que recibe app.ejecutar_tareas; la fecha D es ayer.
begin;
create extension if not exists pgtap with schema extensions;
\ir ../ayudantes/autenticacion.psql
select plan(39);

select pg_temp.crear_personal('admin@prueba.local', array['ADMIN']) as admin \gset
select pg_temp.crear_sesion(:'admin') as s_admin \gset
select pg_temp.crear_personal('aux@prueba.local', array['AUXILIAR']) as aux \gset
select pg_temp.crear_sesion(:'aux') as s_aux \gset

create function pg_temp.hoy() returns date language sql security definer set search_path = '' as $$ select app.fecha_escolar(); $$;
create function pg_temp.estado(p uuid, f date) returns text language sql security definer set search_path = '' as $$
  select coalesce((select origen || '/' || clasificacion_final from app.estado_diario where estudiante_id = p and fecha = f), 'SIN_ESTADO'); $$;
create function pg_temp.perm(p uuid, f date) returns text language sql security definer set search_path = '' as $$
  select app.permanencia(p, f); $$;
create function pg_temp.ejecucion(p_tarea text, p_aula uuid, p_fecha date) returns app.tarea_ejecucion language sql security definer set search_path = '' as $$
  select * from app.tarea_ejecucion where tarea = p_tarea and aula_id = p_aula and fecha = p_fecha; $$;
-- Corre la revisión como lo haría pg_cron, en el instante simulado (hora local de D).
create function pg_temp.correr(p_fecha date, p_hora time) returns jsonb language plpgsql as $$
begin
  perform app.iniciar_proceso_sistema('pg_cron:prueba');
  return app.ejecutar_tareas(app.instante_escolar(p_fecha, p_hora), 'PG_CRON');
end; $$;

select pg_temp.hoy() - 1 as d \gset
select pg_temp.hoy() - 2 as d0 \gset

select pg_temp.actuar_como(:'admin', :'s_admin');
select extract(year from pg_temp.hoy())::int as y \gset
select api.anio_crear(gen_random_uuid(), :y, make_date(:y, 1, 2), make_date(:y, 12, 30)) ->> 'id' as anio \gset
select api.anio_activar(gen_random_uuid(), :'anio');
select api.aula_crear(gen_random_uuid(), :'anio', 1, 'A') ->> 'id' as a1a \gset
select api.aula_crear(gen_random_uuid(), :'anio', 1, 'B') ->> 'id' as a1b \gset
select api.aula_crear(gen_random_uuid(), :'anio', 1, 'C') ->> 'id' as a1c \gset
select api.calendario_excepcion_crear(gen_random_uuid(), :'anio', :'d', 'INSTITUCION', null, null, 'JORNADA_ESPECIAL', null, 'Prueba');
select api.calendario_excepcion_crear(gen_random_uuid(), :'anio', :'d0', 'INSTITUCION', null, null, 'JORNADA_ESPECIAL', null, 'Prueba');
select pg_temp.actuar_como_postgres();
-- Límite QR 08:00 y fin de salida 14:30: cierre previsto 08:15, salida prevista 15:00.
insert into app.horario_version (apertura, entrada, tolerancia_minutos, limite_qr, salida_regular, fin_salida, motivo, vigente_desde)
values (time '07:00', time '07:30', 0, time '08:00', time '14:00', time '14:30', 'Prueba', now() - interval '30 days');
update app.tarea_configuracion set activa = true where tarea = 'CIERRE_DIARIO';

-- Estudiantes desde D0: solo D0 y D entran en la revisión.
select pg_temp.actuar_como(:'aux', :'s_aux');
create function pg_temp.alumno(p_apellido text, p_dni text, p_aula uuid) returns uuid language sql as $$
  select (api.estudiante_registrar(gen_random_uuid(), p_apellido, 'Prueba', '2012-05-01', 'DNI', p_dni, p_aula, pg_temp.hoy() - 2)
          -> 'estudiante' ->> 'id')::uuid; $$;
select pg_temp.alumno('Uno', '72000001', :'a1a') as e1 \gset
select pg_temp.alumno('Dos', '72000002', :'a1a') as e2 \gset
select pg_temp.alumno('Tres', '72000003', :'a1a') as e3 \gset
select pg_temp.alumno('Cuatro', '72000004', :'a1a') as e4 \gset
select pg_temp.alumno('Cinco', '72000005', :'a1a') as e5 \gset
select pg_temp.alumno('Seis', '72000006', :'a1a') as e6 \gset
select pg_temp.alumno('Siete', '72000007', :'a1b') as e7 \gset
select pg_temp.alumno('Ocho', '72000008', :'a1c') as e8 \gset
select api.asistencia_ingreso_manual(gen_random_uuid(), e, :'d', 'PUNTUAL', time '07:40')
  from unnest(array[:'e1', :'e3', :'e4', :'e5', :'e6', :'e7']::uuid[]) e;
-- 1.º B: D0 cerrado y deshecho a mano (N-82); D cerrado a mano antes de la tarea.
select api.cierre_diario_ejecutar(gen_random_uuid(), 'AULA', :'d0', :'a1b');
select api.cierre_diario_ejecutar(gen_random_uuid(), 'AULA', :'d', :'a1b');
select pg_temp.actuar_como(:'admin', :'s_admin');
select api.cierre_diario_deshacer(gen_random_uuid(), :'a1b', :'d0', 'Se cerró por error');
select pg_temp.actuar_como_postgres();
-- 1.º C fallará: un disparador de prueba rechaza su cierre.
create function pg_temp.romper() returns trigger language plpgsql as $$
begin
  if new.aula_id = current_setting('prueba.aula_rota')::uuid then raise exception 'Falla simulada'; end if;
  return new;
end; $$;
select set_config('prueba.aula_rota', :'a1c', true);
create trigger prueba_romper before insert on app.cierre_diario for each row execute function pg_temp.romper();

-- Cierre automático ------------------------------------------------------------------------------------------
select pg_temp.correr(:'d', '08:10') as r0 \gset
select is((select count(*)::int from app.cierre_diario where aula_id = :'a1a' and fecha = :'d'), 0,
  'antes de la hora prevista (límite QR + 15) no cierra (N-72)');
select is((pg_temp.ejecucion('CIERRE_DIARIO', :'a1a', :'d0')).estado, 'HECHA', 'el día anterior atrasado sí se recupera (N-75)');
select pg_temp.correr(:'d', '16:00') as r1 \gset
select is((:'r1'::jsonb) ->> 'hechas', '1', 'a la hora prevista cierra el día pendiente');
select is((select modalidad || '/' || proceso from app.cierre_diario where aula_id = :'a1a' and fecha = :'d' and deshecho_en is null),
  'AUTOMATICO/tareas_automaticas', 'el cierre queda como automático');
select is((select hora_prevista from app.cierre_diario where aula_id = :'a1a' and fecha = :'d'), app.instante_escolar(:'d', '08:15'),
  'guarda la hora prevista');
select is(pg_temp.estado(:'e2', :'d'), 'CIERRE/FALTA', 'quien no ingresó queda con F del cierre');
select is(pg_temp.estado(:'e1', :'d'), 'MANUAL/PUNTUAL', 'quien ingresó conserva su clasificación');
select is((pg_temp.ejecucion('CIERRE_DIARIO', :'a1b', :'d0')).estado, 'OMITIDA', 'un día cuyo cierre se deshizo a mano no se cierra solo (N-82)');
select is((pg_temp.ejecucion('CIERRE_DIARIO', :'a1b', :'d0')).detalle ->> 'omitida',
  'Un cierre de ese día se deshizo a mano: no se vuelve a cerrar solo.', '…y lo explica');
select is((select count(*)::int from app.cierre_diario where aula_id = :'a1b' and fecha = :'d0' and deshecho_en is null), 0, '…sin crear otro cierre');
select is((pg_temp.ejecucion('CIERRE_DIARIO', :'a1b', :'d')).estado, 'OMITIDA', 'un aula ya cerrada a mano se omite');
select is((select count(*)::int from app.auditoria where accion = 'cierre_diario.automatico' and tipo_actor = 'SISTEMA'), 2,
  'cada cierre automático se audita con el actor SISTEMA');

-- Fallos (N-81) ------------------------------------------------------------------------------------------------
select is((pg_temp.ejecucion('CIERRE_DIARIO', :'a1c', :'d')).estado, 'FALLO', 'un error se registra como fallo');
select ok((pg_temp.ejecucion('CIERRE_DIARIO', :'a1c', :'d')).error like '%Falla simulada%', '…con el error');
select is((select count(*)::int from app.aviso_interno where tipo = 'TAREA_FALLIDA' and destinatario_id = :'admin'), 2,
  'el administrador recibe un aviso por cada tarea fallida (D0 y D)');
select is((select count(*)::int from app.cierre_diario where aula_id = :'a1a'), 2, 'el fallo de un aula no deshace las demás');
select pg_temp.correr(:'d', '16:05');
select pg_temp.correr(:'d', '16:10');
select pg_temp.correr(:'d', '16:15');
select is((pg_temp.ejecucion('CIERRE_DIARIO', :'a1c', :'d')).intentos, 3, 'se reintenta hasta tres veces');
select is((select count(*)::int from app.aviso_interno where tipo = 'TAREA_FALLIDA' and destinatario_id = :'admin'), 2,
  '…sin repetir el aviso');
drop trigger prueba_romper on app.cierre_diario;
select is((pg_temp.correr(:'d', '16:20')) ->> 'hechas', '0', 'después de tres intentos ya no se reintenta solo');
select is((pg_temp.correr(:'d', '16:25')) ->> 'hechas', '0', 'una tarea hecha no se repite (idempotente)');
select is((select count(*)::int from app.cierre_diario where aula_id = :'a1a' and fecha = :'d'), 1, '…ni duplica el cierre');

-- Salida automática (N-76 a N-79) ------------------------------------------------------------------------------
select pg_temp.actuar_como(:'aux', :'s_aux');
select api.asistencia_salida_manual(gen_random_uuid(), :'e3', :'d', '14:10', null);
select api.movimiento_salida_temporal(gen_random_uuid(), :'e5', :'d', 'Cita', 'Director', '11:00', '10:00');
select pg_temp.actuar_como_postgres();
insert into app.autorizacion_movimiento (tipo, fecha, hasta, hora_limite, motivo, autoriza, responsable, registrada_por)
values ('PERMANENCIA', :'d', :'d', '14:45', 'Taller', 'Director', 'Prof. Vega', :'aux') returning id as p4 \gset
insert into app.autorizacion_movimiento_estudiante values (:'p4', :'e4');
insert into app.bloqueo (operacion, medio, alcance, aula_id, desde, motivo, creado_por)
values ('SALIDA', 'AMBOS', 'AULA', :'a1b', app.instante_escolar(:'d', '00:00'), 'Simulacro', :'admin');
-- Los ingresos se registraron «a su hora» (07:40), salvo el de Seis, cargado tarde.
update app.hecho_asistencia set registrada_en = app.instante_escolar(:'d', '07:40')
 where fecha = :'d' and tipo = 'INGRESO' and estudiante_id <> :'e6';
update app.tarea_configuracion set activa = true where tarea = 'SALIDA_AUTOMATICA';

select pg_temp.correr(:'d', '14:55') as s0 \gset
select is((select count(*)::int from app.hecho_asistencia where tipo = 'SALIDA_AUTOMATICA'), 0,
  'antes del fin de la salida + 30 no hay salida automática (N-73)');
select pg_temp.correr(:'d', '15:05') as s1 \gset
select is((select tipo || '/' || origen || '/' || coalesce(hora_observada::text, 'sin hora') || '/' || hora_programada
             from app.hecho_asistencia where estudiante_id = :'e1' and fecha = :'d' and tipo = 'SALIDA_AUTOMATICA'),
  'SALIDA_AUTOMATICA/SISTEMA/sin hora/15:00:00', 'quien estaba dentro recibe la salida automática sin hora observada (invariante 6)');
select is(pg_temp.perm(:'e1', :'d'), 'SALIDA_AUTOMATICA_NO_CONFIRMADA', '…y queda «salida automática sin confirmar»');
select is((select count(*)::int from app.hecho_asistencia where estudiante_id = :'e3' and tipo = 'SALIDA_AUTOMATICA'), 0,
  'quien ya salió no la recibe');
select is((select count(*)::int from app.hecho_asistencia where estudiante_id = :'e4' and tipo = 'SALIDA_AUTOMATICA'), 0,
  'quien tiene permanencia ese día no la recibe, aunque esté vencida (N-76)');
select is(pg_temp.perm(:'e5', :'d'), 'FUERA_TEMPORAL', 'quien está fuera con salida temporal sigue pendiente de retorno');
select is((select count(*)::int from app.hecho_asistencia where estudiante_id = :'e6' and tipo = 'SALIDA_AUTOMATICA'), 0,
  'con registros posteriores a la hora prevista no se marca (N-77)…');
select is((select tipo from app.caso_revision where estudiante_id = :'e6'), 'SALIDA_AUTOMATICA_INCIERTA', '…se abre un caso en revisión');
select is((pg_temp.ejecucion('SALIDA_AUTOMATICA', :'a1b', :'d')).detalle ->> 'omitida', 'Bloqueo de salida vigente: Simulacro',
  'un bloqueo de salida del aula la omite (N-79)');
select is(pg_temp.estado(:'e1', :'d'), 'MANUAL/PUNTUAL', 'la salida automática no cambia la clasificación');

-- Consultas y confirmación (N-78) -----------------------------------------------------------------------------------
select pg_temp.actuar_como(:'aux', :'s_aux');
select is((select f -> 'salida' ->> 'tipo' from jsonb_array_elements(api.relacion_diaria(:'d', :'a1a') -> 'filas') f
            where f ->> 'estudiante_id' = :'e1'), 'SALIDA_AUTOMATICA', 'la relación diaria la distingue');
select is((select f ->> 'categoria' from jsonb_array_elements(api.pendientes_salida(:'d', :'a1a') -> 'filas') f
            where f ->> 'estudiante_id' = :'e1'), 'AUTOMATICA_SIN_CONFIRMAR', 'figura en Pendientes de salida');
select api.asistencia_salida_manual(gen_random_uuid(), :'e1', :'d', '15:20', null) as c1 \gset
select is((:'c1'::jsonb) -> 'hecho' ->> 'tipo', 'CONFIRMACION_SALIDA', 'una salida observada posterior la confirma, sin motivo');
select is(pg_temp.perm(:'e1', :'d'), 'SALIDA_DEFINITIVA', 'confirmada, la salida es definitiva');
select pg_temp.actuar_como_postgres();
select is((select count(*)::int from app.hecho_asistencia where estudiante_id = :'e1' and fecha = :'d'
             and tipo in ('SALIDA_AUTOMATICA', 'CONFIRMACION_SALIDA') and anulado_en is null), 2, 'se conservan ambos hechos');

-- «Ejecutar ahora», pg_cron y privilegios -----------------------------------------------------------------------------
select pg_temp.actuar_como(:'aux', :'s_aux');
select throws_ok($$ select api.tareas_automaticas_ejecutar(gen_random_uuid()) $$, 'PT403', null, 'el auxiliar no fuerza la ejecución (N-80)');
select pg_temp.actuar_como(:'admin', :'s_admin');
select ok(api.tareas_automaticas_ejecutar(gen_random_uuid()) ? 'hechas', 'el administrador la fuerza con «Ejecutar ahora»');
select pg_temp.actuar_como_postgres();
select is((select schedule from cron.job where jobname = 'asistencia-qr-tareas-automaticas'), '*/5 * * * *',
  'pg_cron revisa cada 5 minutos (N-74)');

select * from finish();
rollback;
