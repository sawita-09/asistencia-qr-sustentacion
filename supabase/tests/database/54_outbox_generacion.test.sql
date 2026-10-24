-- Outbox: generación en la transacción del hecho, desde las RPC reales de asistencia
-- (RF-NOT-01 a RF-NOT-03, N-135, N-145 a N-149, N-153, N-154).
begin;
create extension if not exists pgtap with schema extensions;
\ir ../ayudantes/autenticacion.psql
select plan(41);

select pg_temp.crear_personal('admin@prueba.local', array['ADMIN']) as admin \gset
select pg_temp.crear_sesion(:'admin') as s_admin \gset
select pg_temp.crear_personal('aux@prueba.local', array['AUXILIAR']) as aux \gset
select pg_temp.crear_sesion(:'aux') as s_aux \gset

create function pg_temp.hoy() returns date language sql security definer set search_path = '' as $$ select app.fecha_escolar(); $$;
create function pg_temp.h(p text) returns text language sql as $$ select encode(sha256(convert_to(p, 'UTF8')), 'hex'); $$;
-- Resumen de los avisos de un estudiante, en orden: TIPO(C si es corrección):CÓDIGO[ESTADO si no está activo].
create function pg_temp.avisos(p uuid) returns text language sql security definer set search_path = '' as $$
  select coalesce(string_agg(o.tipo || case when o.correccion then '(C)' else '' end || ':'
                             || coalesce(o.datos ->> 'movimiento', o.datos ->> 'clasificacion', '')
                             || case when o.estado <> 'ACTIVO' then '[' || o.estado || ']' else '' end,
                             ' ' order by o.creado_en, o.id), '')
    from app.outbox o where o.estudiante_id = p; $$;
create function pg_temp.ultimo(p uuid) returns app.outbox language sql security definer set search_path = '' as $$
  select * from app.outbox o where o.estudiante_id = p order by o.creado_en desc, o.id desc limit 1; $$;
create function pg_temp.entregas(p_outbox uuid) returns int language sql security definer set search_path = '' as $$
  select count(*)::int from app.entrega e where e.outbox_id = p_outbox and e.estado = 'PENDIENTE'; $$;
-- Simula que el despachador ya envió lo pendiente del estudiante (el despacho real es el bloque siguiente).
create function pg_temp.salio(p uuid) returns void language sql security definer set search_path = '' as $$
  update app.entrega e set estado = 'ENVIADA', enviada_en = clock_timestamp(), intentos = 1
    from app.outbox o where o.id = e.outbox_id and o.estudiante_id = p and e.estado = 'PENDIENTE'; $$;
create function pg_temp.hecho_tipo(p uuid, p_tipo text) returns uuid language sql security definer set search_path = '' as $$
  select h.id from app.hecho_asistencia h where h.estudiante_id = p and h.tipo = p_tipo and h.anulado_en is null
   order by h.registrada_en desc limit 1; $$;
-- Familia con cuenta, perfil, vínculo y (si se pide) una suscripción activa.
create function pg_temp.familia(p_correo text, p_estudiante uuid, p_estado text default 'APROBADO', p_suscripcion boolean default true)
returns uuid language plpgsql as $$
declare v uuid := pg_temp.crear_usuario(p_correo); v_personal uuid;
begin
  insert into app.cuenta (id, tipo, nombres, apellidos) values (v, 'FAMILIA', 'Rosa', 'Prueba');
  insert into app.apoderado values (v, 'DNI', '41234567', '987654321', (app.aviso_privacidad_vigente()).version, now());
  select id into v_personal from app.cuenta where tipo = 'PERSONAL' limit 1;
  if p_estado = 'APROBADO' then
    insert into app.vinculo_apoderado (apoderado_id, estudiante_id, parentesco, identificado_con, grado, seccion, aula_id,
                                       estado, aprobado_por, aprobado_en, verificacion, resuelto_por, resuelto_en)
    values (v, p_estudiante, 'MADRE', 'DNI', 1, 'A', (select id from app.aula limit 1), 'APROBADO',
            v_personal, now(), 'PRESENCIAL', v_personal, now());
  else
    insert into app.vinculo_apoderado (apoderado_id, estudiante_id, parentesco, identificado_con, grado, seccion, aula_id)
    values (v, p_estudiante, 'MADRE', 'DNI', 1, 'A', (select id from app.aula limit 1));
  end if;
  if p_suscripcion then
    insert into app.suscripcion (apoderado_id, destino) values (v, jsonb_build_object('endpoint', 'https://fcm.googleapis.com/fcm/send/' || v));
  end if;
  return v;
end; $$;

select pg_temp.hoy() - 1 as ayer \gset
select pg_temp.actuar_como(:'admin', :'s_admin');
select extract(year from pg_temp.hoy())::int as y \gset
select api.anio_crear(gen_random_uuid(), :y, make_date(:y, 1, 2), make_date(:y, 12, 30)) as anio_json \gset
select (:'anio_json'::jsonb) ->> 'id' as anio \gset
select ((:'anio_json'::jsonb) ->> 'inicio')::date as inicio \gset
select api.anio_activar(gen_random_uuid(), :'anio');
select api.aula_crear(gen_random_uuid(), :'anio', 1, 'A') ->> 'id' as a1a \gset
select api.aula_crear(gen_random_uuid(), :'anio', 1, 'B') ->> 'id' as a1b \gset
-- Hoy y ayer son lectivos. Ventana de salida 23:58–23:59: todo lo anterior es «antes de la salida».
select api.calendario_excepcion_crear(gen_random_uuid(), :'anio', pg_temp.hoy(), 'INSTITUCION', null, null, 'JORNADA_ESPECIAL', null, 'Prueba');
select api.calendario_excepcion_crear(gen_random_uuid(), :'anio', :'ayer', 'INSTITUCION', null, null, 'JORNADA_ESPECIAL', null, 'Prueba');
select pg_temp.actuar_como(:'aux', :'s_aux');
select api.estudiante_registrar(gen_random_uuid(), 'Quispe', 'Ana', '2012-05-01', 'DNI', '70000001', :'a1a', :'inicio') -> 'estudiante' ->> 'id' as e1 \gset
select api.estudiante_registrar(gen_random_uuid(), 'Rojas', 'Luis', '2012-06-01', 'DNI', '70000002', :'a1a', :'inicio') -> 'estudiante' ->> 'id' as e2 \gset
select api.estudiante_registrar(gen_random_uuid(), 'Soto', 'Mía', '2012-07-01', 'DNI', '70000003', :'a1a', :'inicio') -> 'estudiante' ->> 'id' as e3 \gset
select api.estudiante_registrar(gen_random_uuid(), 'Torres', 'Iván', '2012-08-01', 'DNI', '70000004', :'a1a', :'inicio') -> 'estudiante' ->> 'id' as e4 \gset
select api.estudiante_registrar(gen_random_uuid(), 'Ureta', 'Eva', '2012-09-01', 'DNI', '70000005', :'a1b', :'inicio') -> 'estudiante' ->> 'id' as e5 \gset
select api.estudiante_registrar(gen_random_uuid(), 'Vega', 'Leo', '2012-10-01', 'DNI', '70000006', :'a1a', :'inicio') -> 'estudiante' ->> 'id' as e6 \gset
select api.credenciales_emitir(gen_random_uuid(), jsonb_build_array(
  jsonb_build_object('estudiante_id', :'e1', 'token_hash', pg_temp.h('TOKENE1QQQQQQQQQQQQQQQQQQ'))), false, null, repeat('0', 64));
select pg_temp.actuar_como_postgres();
insert into app.horario_version (apertura, entrada, tolerancia_minutos, limite_qr, salida_regular, fin_salida, motivo)
values (time '00:00', time '00:00', 0, time '23:57', time '23:58', time '23:59', 'Prueba del outbox');
select id as horario from app.horario_version order by vigente_desde desc limit 1 \gset

-- Ana (e1) tiene dos familias con suscripción; Luis (e2), familia sin suscripción; Mía (e3), sin familia;
-- Iván (e4), vínculo pendiente con suscripción; Eva (e5, 1.º B) y Leo (e6), una familia cada uno.
select pg_temp.familia('rosa@familia.pe', :'e1') as f1 \gset
select pg_temp.familia('juan@familia.pe', :'e1') as f2 \gset
select pg_temp.familia('luz@familia.pe', :'e2', 'APROBADO', false);
select pg_temp.familia('sara@familia.pe', :'e4', 'PENDIENTE');
select pg_temp.familia('eva@familia.pe', :'e5');
select pg_temp.familia('leo@familia.pe', :'e6');

-- Cuándo se genera (N-149) -------------------------------------------------------------------------------
select pg_temp.actuar_como(:'aux', :'s_aux');
select api.asistencia_ingreso_manual(gen_random_uuid(), e, null, 'PUNTUAL') from unnest(array[:'e2', :'e3', :'e4']::uuid[]) e;
select pg_temp.actuar_como_postgres();
select is(pg_temp.avisos(:'e2'), '', 'sin suscripción activa no se genera aviso');
select is(pg_temp.avisos(:'e3'), '', 'sin familia no se genera aviso');
select is(pg_temp.avisos(:'e4'), '', 'con el vínculo pendiente no se genera aviso');
select is(app.outbox_encolar(:'e1', :'inicio'::date - 1, 'CLASIFICACION', false, null, '{}', null), null,
  'fuera del año que ve la familia no se genera aviso (N-138)');

-- Ingreso: un solo aviso con su clasificación (RF-NOT-01) -------------------------------------------------
select pg_temp.actuar_como(:'aux', :'s_aux');
select api.asistencia_ingreso_qr(gen_random_uuid(), 'TOKENE1QQQQQQQQQQQQQQQQQQ');
select pg_temp.actuar_como_postgres();
select is(pg_temp.avisos(:'e1'), 'INGRESO:' || (select clasificacion_final from app.estado_diario where estudiante_id = :'e1' and fecha = pg_temp.hoy()),
  'el ingreso por QR genera un solo aviso, con la clasificación final');
select ok((pg_temp.ultimo(:'e1')).datos ->> 'hora' ~ '^[0-2][0-9]:[0-5][0-9]$'
          and (pg_temp.ultimo(:'e1')).datos ->> 'registro' = 'INGRESO', 'el aviso lleva la hora (HH:MI) y el tipo de registro');
select is(pg_temp.entregas((pg_temp.ultimo(:'e1')).id), 2, 'una entrega por suscripción de cada familia');
select is((pg_temp.ultimo(:'e1')).hecho_id, pg_temp.hecho_tipo(:'e1', 'INGRESO'), 'el aviso apunta al hecho');

-- Anular el ingreso antes de que salga el aviso: se retira sin corrección (N-147).
select pg_temp.actuar_como(:'aux', :'s_aux');
select api.asistencia_anular_ingreso(gen_random_uuid(), pg_temp.hecho_tipo(:'e1', 'INGRESO'), 'Carnet de otro estudiante');
select pg_temp.actuar_como_postgres();
select alike(pg_temp.avisos(:'e1'), 'INGRESO:%[REEMPLAZADO]', 'el ingreso anulado que no salió se reemplaza y no hay corrección');
select is((select count(*)::int from app.entrega e join app.outbox o on o.id = e.outbox_id
            where o.estudiante_id = :'e1' and e.estado <> 'DESCARTADA'), 0, 'sus entregas se descartan');

select pg_temp.actuar_como(:'aux', :'s_aux');
select api.asistencia_ingreso_manual(gen_random_uuid(), :'e1', null, 'PUNTUAL', null, null, 'Llegó con su madre');
select pg_temp.actuar_como_postgres();
select is((pg_temp.ultimo(:'e1')).tipo || ':' || ((pg_temp.ultimo(:'e1')).datos ->> 'clasificacion'), 'INGRESO:PUNTUAL',
  'el ingreso manual también avisa');
select ok(not (pg_temp.ultimo(:'e1')).correccion, 'un ingreso de hoy no es corrección');
select pg_temp.salio(:'e1');

-- Movimientos (N-146) --------------------------------------------------------------------------------------
select pg_temp.actuar_como(:'aux', :'s_aux');
select api.movimiento_salida_temporal(gen_random_uuid(), :'e1', null, 'Cita médica', 'Subdirectora', '23:57');
select pg_temp.actuar_como_postgres();
select is((pg_temp.ultimo(:'e1')).datos, jsonb_build_object('movimiento', 'SALIDA_TEMPORAL', 'hora',
            to_char((select hora_observada from app.hecho_asistencia where id = pg_temp.hecho_tipo(:'e1', 'SALIDA_TEMPORAL')), 'HH24:MI')),
  'la salida temporal avisa con su tipo y hora, sin motivo ni quién autorizó (N-133, N-153)');
select pg_temp.actuar_como(:'aux', :'s_aux');
select api.movimiento_retorno(gen_random_uuid(), :'e1', null, null, 'Volvió');
select pg_temp.actuar_como_postgres();
select alike(pg_temp.avisos(:'e1'), '%MOVIMIENTO:SALIDA_TEMPORAL MOVIMIENTO:RETORNO', 'el retorno avisa');

-- Anular un movimiento que no salió: se descarta sin corrección (N-147).
select pg_temp.actuar_como(:'aux', :'s_aux');
select api.movimiento_anular(gen_random_uuid(), pg_temp.hecho_tipo(:'e1', 'RETORNO'), 'Registrado por error');
select pg_temp.actuar_como_postgres();
select alike(pg_temp.avisos(:'e1'), '%MOVIMIENTO:RETORNO[DESCARTADO]', 'el retorno anulado que no salió se descarta, sin corrección');
select pg_temp.salio(:'e1');

select pg_temp.actuar_como(:'aux', :'s_aux');
select api.movimiento_convertir_definitiva(gen_random_uuid(), pg_temp.hecho_tipo(:'e1', 'SALIDA_TEMPORAL'), 'No regresará', 'Director');
select api.movimiento_reingreso(gen_random_uuid(), :'e1', null, 'Olvidó su mochila', 'Coordinadora');
select pg_temp.actuar_como_postgres();
select alike(pg_temp.avisos(:'e1'), '%MOVIMIENTO:SALIDA_ANTICIPADA MOVIMIENTO:REINGRESO', 'la conversión en definitiva y el reingreso avisan');

-- Un comando rechazado no deja avisos (misma transacción).
select count(*)::int as antes from app.outbox \gset
select pg_temp.actuar_como(:'aux', :'s_aux');
select throws_ok(format($$ select api.movimiento_retorno(gen_random_uuid(), %L, null) $$, :'e1'), 'PT409', null,
  'un retorno sin salida temporal se rechaza');
select pg_temp.actuar_como_postgres();
select is((select count(*)::int from app.outbox), :antes, 'el comando rechazado no dejó avisos');

-- Anular un movimiento que ya salió: corrección (N-148).
select pg_temp.salio(:'e1');
select pg_temp.actuar_como(:'aux', :'s_aux');
select api.movimiento_anular(gen_random_uuid(), pg_temp.hecho_tipo(:'e1', 'REINGRESO'), 'No volvió');
select pg_temp.actuar_como_postgres();
select alike(pg_temp.avisos(:'e1'), '%MOVIMIENTO:REINGRESO MOVIMIENTO_ANULADO(C):REINGRESO', 'la anulación de un movimiento ya avisado se corrige');
select is((pg_temp.ultimo(:'e1')).clave, 'ANULACION:' || (pg_temp.ultimo(:'e1')).hecho_id, 'la clave de la anulación deduplica');

-- Una suscripción dada de baja deja de recibir (N-149).
update app.suscripcion set estado = 'BAJA' where apoderado_id = :'f2';
select pg_temp.actuar_como(:'aux', :'s_aux');
select api.movimiento_reingreso(gen_random_uuid(), :'e1', null, 'Volvió por fin', 'Coordinadora');
select pg_temp.actuar_como_postgres();
select is(pg_temp.entregas((pg_temp.ultimo(:'e1')).id), 1, 'solo recibe la suscripción activa');

-- Salida automática y su confirmación (N-146) ---------------------------------------------------------------
select pg_temp.actuar_como(:'aux', :'s_aux');
select api.asistencia_ingreso_manual(gen_random_uuid(), :'e5', null, 'PUNTUAL');
select pg_temp.actuar_como_postgres();
select app.iniciar_proceso_sistema('pg_cron:prueba');
select app.salida_automatica_aula(:'a1b', pg_temp.hoy(), clock_timestamp() + interval '1 hour', time '23:59', :'horario', null);
select is((pg_temp.ultimo(:'e5')).datos, '{"movimiento": "SALIDA_AUTOMATICA", "hora": "23:59"}'::jsonb,
  'la salida automática se indica como tal, con la hora programada');
select pg_temp.actuar_como(:'aux', :'s_aux');
select api.asistencia_salida_manual(gen_random_uuid(), :'e5', null, null, 'Salió con su padre');
select pg_temp.actuar_como_postgres();
select is((pg_temp.ultimo(:'e5')).datos ->> 'movimiento', 'CONFIRMACION_SALIDA', 'la confirmación de la salida automática avisa');

-- Falta al cierre, justificación y correcciones (N-147, N-148) ----------------------------------------------
select pg_temp.actuar_como(:'aux', :'s_aux');
select api.cierre_diario_ejecutar(gen_random_uuid(), 'AULA', :'ayer', :'a1a', null);
select pg_temp.actuar_como_postgres();
select is((select pg_temp.avisos(:'e6')), 'CLASIFICACION:FALTA', 'la F al cierre avisa (no es corrección)');
select pg_temp.actuar_como(:'aux', :'s_aux');
select api.justificacion_registrar(gen_random_uuid(), :'e6', array[:'ayer']::date[], 'FALTA', 'Certificado médico');
select pg_temp.actuar_como_postgres();
select is(pg_temp.avisos(:'e6'), 'CLASIFICACION:FALTA[REEMPLAZADO] CLASIFICACION:JUSTIFICADA',
  'si la F aún no salió, la justificación la reemplaza: solo el resultado final (N-135)');
select pg_temp.salio(:'e6');
select id as j6 from app.justificacion where estudiante_id = :'e6' \gset
select pg_temp.actuar_como(:'aux', :'s_aux');
select api.justificacion_anular(gen_random_uuid(), :'j6', 'Certificado inválido');
select pg_temp.actuar_como_postgres();
select is((select tipo || (case when correccion then '(C)' else '' end) || ':' || (datos ->> 'clasificacion') from pg_temp.ultimo(:'e6')),
  'CLASIFICACION(C):FALTA', 'un cambio de un día que ya tenía clasificación es corrección');
select pg_temp.salio(:'e6');

-- Deshacer el cierre: si la F ya salió, «Aún sin registro»; si no, solo se retira (N-148).
select pg_temp.actuar_como(:'admin', :'s_admin');
select api.cierre_diario_deshacer(gen_random_uuid(), :'a1a', :'ayer', 'Se cerró por error');
select pg_temp.actuar_como_postgres();
select is((select tipo || (case when correccion then '(C)' else '' end) || ':' || (datos ->> 'clasificacion') from pg_temp.ultimo(:'e6')),
  'CLASIFICACION(C):SIN_REGISTRO', 'deshacer el cierre de una F ya avisada dice «Aún sin registro»');
select pg_temp.salio(:'e6');
select pg_temp.actuar_como(:'aux', :'s_aux');
select api.cierre_diario_ejecutar(gen_random_uuid(), 'AULA', :'ayer', :'a1a', null);
select pg_temp.actuar_como(:'admin', :'s_admin');
select api.cierre_diario_deshacer(gen_random_uuid(), :'a1a', :'ayer', 'Otra vez por error');
select pg_temp.actuar_como_postgres();
select alike(pg_temp.avisos(:'e6'), '%CLASIFICACION(C):SIN_REGISTRO CLASIFICACION:FALTA[REEMPLAZADO]',
  'si la F no salió, deshacer el cierre solo la retira');
select pg_temp.actuar_como(:'aux', :'s_aux');
select api.cierre_diario_ejecutar(gen_random_uuid(), 'AULA', :'ayer', :'a1a', null);
select pg_temp.actuar_como_postgres();
select pg_temp.salio(:'e1');
select pg_temp.salio(:'e6');

select pg_temp.actuar_como(:'admin', :'s_admin');
select api.asistencia_regularizar(gen_random_uuid(), :'e1', :'ayer', 'TARDANZA', 'Llegó tarde y no se registró', 'Parte del auxiliar');
select pg_temp.actuar_como_postgres();
select is((select tipo || (case when correccion then '(C)' else '' end) || ':' || (datos ->> 'clasificacion') from pg_temp.ultimo(:'e1')),
  'CLASIFICACION(C):TARDANZA', 'la regularización de una F ya avisada es corrección');

-- Hechos de otro día (N-154) --------------------------------------------------------------------------------
select pg_temp.actuar_como(:'aux', :'s_aux');
select api.asistencia_ingreso_manual(gen_random_uuid(), :'e6', :'ayer', 'PUNTUAL', time '07:30', null, 'Registro tardío');
select pg_temp.actuar_como_postgres();
select is((select tipo || correccion::text || (datos ->> 'hora') from pg_temp.ultimo(:'e6')), 'INGRESOtrue07:30',
  'un ingreso de ayer se avisa como corrección, con su hora');
select pg_temp.actuar_como(:'aux', :'s_aux');
select api.asistencia_salida_manual(gen_random_uuid(), :'e6', :'ayer', time '23:58:30', 'Salida tardía');
select pg_temp.actuar_como_postgres();
select is((select tipo || correccion::text from pg_temp.ultimo(:'e6')), 'MOVIMIENTOtrue', 'un movimiento de ayer también es corrección');

-- Presencia confirmada (N-146) ------------------------------------------------------------------------------
select pg_temp.actuar_como(:'aux', :'s_aux');
select api.asistencia_confirmar_presencia(gen_random_uuid(), :'e6', null, 'Estaba en el aula');
select pg_temp.actuar_como_postgres();
select is((select (datos ->> 'registro') || ':' || (datos ->> 'clasificacion') from pg_temp.ultimo(:'e6')),
  'PRESENCIA_CONFIRMADA:PENDIENTE', 'la presencia confirmada avisa «Asistió, puntualidad por confirmar»');

-- «Aún sin registro» solo tras un aviso enviado y nunca por quitar el aula (N-168, hallazgo R2) ---------------
-- Aula propia (1.º C) para no mezclar con los casos anteriores. Rita: familia aprobada SIN suscripción al
-- cierre; Tito: familia suscrita desde el principio.
select pg_temp.actuar_como(:'admin', :'s_admin');
select api.aula_crear(gen_random_uuid(), :'anio', 1, 'C') ->> 'id' as a1c \gset
select pg_temp.actuar_como(:'aux', :'s_aux');
select api.estudiante_registrar(gen_random_uuid(), 'Zapata', 'Rita', '2012-11-01', 'DNI', '70000007', :'a1c', :'inicio') -> 'estudiante' ->> 'id' as e7 \gset
select api.estudiante_registrar(gen_random_uuid(), 'Zevallos', 'Tito', '2012-12-01', 'DNI', '70000008', :'a1c', :'inicio') -> 'estudiante' ->> 'id' as e8 \gset
select pg_temp.actuar_como_postgres();
select pg_temp.familia('rita@familia.pe', :'e7', 'APROBADO', false) as f7 \gset
select pg_temp.familia('tito@familia.pe', :'e8');
select pg_temp.actuar_como(:'aux', :'s_aux');
select api.cierre_diario_ejecutar(gen_random_uuid(), 'AULA', :'ayer', :'a1c', null);
select pg_temp.actuar_como_postgres();
select is(pg_temp.avisos(:'e7'), '', 'sin suscripción, la F del cierre no genera aviso (N-149)');
select pg_temp.salio(:'e8');
-- La familia de Rita activa los avisos DESPUÉS de la F; luego se deshace el cierre.
insert into app.suscripcion (apoderado_id, destino) values (:'f7', '{"endpoint": "https://fcm.googleapis.com/fcm/send/rita"}');
select pg_temp.actuar_como(:'admin', :'s_admin');
select api.cierre_diario_deshacer(gen_random_uuid(), :'a1c', :'ayer', 'Se cerró por error');
select pg_temp.actuar_como_postgres();
select is(pg_temp.avisos(:'e7'), '',
  'deshacer el cierre de una F que la familia nunca recibió no genera «aún sin registro» (N-168)');
select is((select tipo || '(C):' || (datos ->> 'clasificacion') from pg_temp.ultimo(:'e8') where correccion),
  'CLASIFICACION(C):SIN_REGISTRO', 'si la F sí salió, deshacer el cierre sigue avisando «aún sin registro» (N-148)');
-- Retiro con fecha pasada: el día de ayer deja de tener aula.
select pg_temp.actuar_como(:'aux', :'s_aux');
select api.cierre_diario_ejecutar(gen_random_uuid(), 'AULA', :'ayer', :'a1c', null);
select pg_temp.actuar_como_postgres();
select pg_temp.salio(:'e8');
select count(*)::int as avisos_tito from app.outbox where estudiante_id = :'e8' \gset
select pg_temp.actuar_como(:'aux', :'s_aux');
select api.estudiante_terminar_asignacion(gen_random_uuid(), :'e8', :'ayer', 'RETIRO', 'Retiro informado tarde');
select pg_temp.actuar_como_postgres();
select is((select count(*)::int from app.estado_diario where estudiante_id = :'e8' and fecha = :'ayer'), 0,
  'preparación: el retiro con fecha de ayer quita el estado de ese día');
select is((select count(*)::int from app.outbox where estudiante_id = :'e8'), :avisos_tito,
  'un retiro con fecha pasada no genera correcciones «aún sin registro» (N-168, N-142)');

-- Contenido mínimo (N-153) y deduplicación ------------------------------------------------------------------
select is((select count(*)::int from app.outbox o, jsonb_object_keys(o.datos) k
            where k not in ('registro', 'hora', 'clasificacion', 'movimiento')), 0,
  'los avisos solo guardan códigos: tipo, hora, clasificación y movimiento');
select is((select count(*)::int from app.outbox o where o.datos::text ~ '\m(Quispe|Ana|Vega|Leo|Ureta|Eva)\M|7000000'), 0,
  'ningún aviso guarda nombres ni documentos');
select is((select count(*)::int from (select clave from app.outbox where clave is not null group by clave having count(*) > 1) d), 0,
  'ningún hecho tiene dos avisos con la misma clave');
select ok(not exists (select 1 from app.outbox o join app.hecho_asistencia h on h.id = o.hecho_id
                       where o.tipo in ('MOVIMIENTO', 'MOVIMIENTO_ANULADO') and h.tipo in ('INGRESO', 'PRESENCIA_CONFIRMADA')),
  'el ingreso nunca se avisa dos veces (como movimiento y como ingreso)');

select * from finish();
rollback;
