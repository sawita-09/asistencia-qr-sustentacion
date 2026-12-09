-- Semilla de DEMOSTRACIÓN con datos FICTICIOS realistas (supabase/demo/entorno_demo.sh).
-- Variables (las pasa el script): :admin, :aux, :doc, :fam (ids de auth.users ya creados por la
-- API de Auth), :token_qr a :token_qr_5 (tokens en claro de carnets tecleables; en la base solo
-- va su huella), :fecha_demo (aaaa-mm-dd; vacío = hoy) y :hora_demo (HH:MM; vacío = 09:00).
-- Se ejecuta como postgres sobre la pila efímera; nunca sobre otra base. Nombres, documentos y
-- fechas son inventados; cualquier parecido con personas reales es casual (regla 3.1 de AGENTS.md).
--
-- Qué deja: 3 cuentas del personal y 1 de familia (vínculo aprobado), el año escolar activo con
-- feriados y vacaciones, un horario real y una excepción de horario para el día de la demo,
-- 5 aulas (1.º A, 1.º B, 2.º A, 2.º B, 3.º A) con 137 estudiantes y carnets, todos los días
-- lectivos cerrados hasta la víspera, los meses anteriores cerrados (salvo el último en 1.º A y
-- 1.º B, para cerrarlo en la demo), justificaciones, una regularización, una suspensión vigente,
-- una salida temporal con retorno, una permanencia para el día de la demo, una incidencia
-- pendiente del docente y las alertas de asistencia ya calculadas. Los ingresos van como QR del
-- auxiliar; nada queda «de prueba».
--
-- La asistencia es SIMULADA (F18-B1): la genera backend/scripts/simulacion_asistencia.py con
-- perfiles de estudiante (estable, falta los lunes, pareja que falta junta, empeora, abandona…)
-- y entorno_demo.sh pone su fragmento SQL ANTES de este archivo. El fragmento deja las tablas
-- temporales demo_parametros, demo_calendario, demo_aula y demo_plan (un registro por
-- estudiante y día lectivo) y la VERDAD de cada estudiante en simulacion.verdad, para medir si
-- los patrones se detectan. Sin ese fragmento la semilla falla al empezar.
\set ON_ERROR_STOP on
\set QUIET on
-- Sin «begin … commit» global: cada bloque es su propia transacción y la historia confirma día
-- por día, porque las RPC toman un bloqueo consultivo por estudiante y día que dura hasta el
-- commit (una sola transacción agota la tabla de bloqueos de la pila local). Si algo falla,
-- la base queda a medias: el script la reinicia en la siguiente ejecución.

select set_config('demo.admin', :'admin', false);
select set_config('demo.aux', :'aux', false);
select set_config('demo.doc', :'doc', false);
select set_config('demo.fam', :'fam', false);
select set_config('demo.tokens', concat_ws(',', :'token_qr', :'token_qr_2', :'token_qr_3', :'token_qr_4', :'token_qr_5'), false);
-- Demo en la nube (prueba de carga del escáner): con `token_base`, los carnets sin token fijo
-- tienen uno derivado de esa clave secreta y de la clave del estudiante; vacía, al azar.
\if :{?token_base}
\else
  \set token_base ''
\endif
select set_config('demo.token_base', :'token_base', false);
select set_config('demo.fecha', :'fecha_demo', false);
select set_config('demo.hora', :'hora_demo', false);

-- Para llamar a las RPC (exigen auth.uid() y un session_id real) se fingen sesiones de Auth que
-- se borran al final.
create function pg_temp.como(p_cuenta uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims',
    json_build_object('sub', p_cuenta, 'role', 'authenticated', 'session_id', p_cuenta)::text, true);
end $$;

-- 1. Cuentas ---------------------------------------------------------------------------------
do $$
declare
  v_admin uuid := current_setting('demo.admin')::uuid;
  v_aux uuid := current_setting('demo.aux')::uuid;
  v_doc uuid := current_setting('demo.doc')::uuid;
  v_fam uuid := current_setting('demo.fam')::uuid;
begin
  perform app.crear_primer_administrador(v_admin, 'Carmen', 'Rodríguez Paredes');
  insert into app.cuenta (id, tipo, nombres, apellidos) values
    (v_aux, 'PERSONAL', 'Jorge Luis', 'Mendoza Quispe'),
    (v_doc, 'PERSONAL', 'Rosa María', 'Vargas Díaz'),
    (v_fam, 'FAMILIA', 'Patricia', 'Flores Ramírez');
  insert into app.cuenta_rol (cuenta_id, rol) values (v_aux, 'AUXILIAR'), (v_doc, 'DOCENTE');
  insert into app.apoderado (cuenta_id, tipo_documento, numero_documento, telefono, privacidad_version, privacidad_aceptada_en)
  select v_fam, 'DNI', '43217654', '987654321', version, now() - interval '3 days'
    from app.aviso_privacidad order by version desc limit 1;
  insert into auth.sessions (id, user_id, created_at, updated_at)
  values (v_admin, v_admin, now(), now()), (v_aux, v_aux, now(), now()), (v_doc, v_doc, now(), now());
end $$;

-- 2. Año escolar, calendario, horario, aulas y docente --------------------------------------
do $$
declare
  v_admin uuid := current_setting('demo.admin')::uuid;
  v_doc uuid := current_setting('demo.doc')::uuid;
  v_fecha date := coalesce(nullif(current_setting('demo.fecha'), '')::date, app.fecha_escolar());
  v_hora time := coalesce(nullif(current_setting('demo.hora'), '')::time, time '09:00');
  v_anio int := extract(year from v_fecha)::int;
  v_anio_id uuid; v_inicio date; v_fin date;
begin
  -- Inicio, fin y días no lectivos los fija el generador (un solo origen para el calendario).
  select p.inicio, p.fin into v_inicio, v_fin from demo_parametros p where p.fecha = v_fecha;
  if not found then
    raise exception 'El fragmento simulado es de otra fecha (%, la demo es el %).',
      (select fecha from demo_parametros), v_fecha;
  end if;
  insert into app.anio_escolar (anio, inicio, fin, estado) values
    (v_anio - 2, make_date(v_anio - 2, 3, 11), make_date(v_anio - 2, 12, 13), 'CERRADO'),
    (v_anio - 1, make_date(v_anio - 1, 3, 10), make_date(v_anio - 1, 12, 12), 'CERRADO'),
    (v_anio, v_inicio, v_fin, 'ACTIVO');
  select id into v_anio_id from app.anio_escolar where anio = v_anio;
  perform set_config('demo.anio_id', v_anio_id::text, false);
  perform set_config('demo.inicio', v_inicio::text, false);
  perform set_config('demo.fin', v_fin::text, false);
  perform set_config('demo.fecha', v_fecha::text, false);
  perform set_config('demo.hora', v_hora::text, false);

  -- Feriados nacionales y vacaciones de medio año (del generador).
  insert into app.calendario_excepcion (anio_id, fecha, alcance, tipo, categoria, motivo, creada_por)
  select v_anio_id, c.fecha, 'INSTITUCION', 'NO_LECTIVO', c.categoria, c.motivo, v_admin
    from demo_calendario c order by c.fecha;
  -- El día de la demo es lectivo aunque caiga en fin de semana.
  if extract(isodow from v_fecha) > 5 then
    insert into app.calendario_excepcion (anio_id, fecha, alcance, tipo, motivo, creada_por)
    values (v_anio_id, v_fecha, 'INSTITUCION', 'JORNADA_ESPECIAL', 'Jornada de demostración del sistema', v_admin);
  end if;

  -- Horario real del turno mañana (versión 1, para toda la historia) y una versión 2 que rige desde
  -- el día de la demo: puntual hasta la hora de la demo + 10 min, QR hasta 4 h después, salida desde
  -- entonces y hasta 7 h después. Es una versión y no una excepción porque la franja del escáner
  -- muestra el horario general vigente (N-184). Las horas se acotan como intervalos desde las
  -- 00:00: «time + interval» da la vuelta a medianoche.
  insert into app.horario_version (apertura, entrada, tolerancia_minutos, limite_qr, salida_regular, fin_salida, motivo, creada_por, vigente_desde)
  values (time '07:00', time '07:30', 10, time '08:30', time '14:45', time '15:30', 'Horario del turno mañana', v_admin,
          (v_inicio::timestamp) at time zone 'America/Lima');
  insert into app.horario_version (apertura, entrada, tolerancia_minutos, limite_qr, salida_regular, fin_salida, motivo, creada_por, vigente_desde)
  values (time '00:00' + greatest(least(v_hora - time '00:00' - interval '2 hours', interval '6 hours 30 minutes'), interval '0'),
          v_hora, 10,
          time '00:00' + least(v_hora - time '00:00' + interval '4 hours', interval '23 hours 40 minutes'),
          time '00:00' + least(v_hora - time '00:00' + interval '4 hours', interval '23 hours 40 minutes'),
          time '00:00' + least(v_hora - time '00:00' + interval '7 hours', interval '23 hours 55 minutes'),
          'Jornada de demostración del sistema', v_admin, (v_fecha::timestamp) at time zone 'America/Lima');

  insert into app.aula (anio_id, grado, seccion)
  select v_anio_id, a.grado, a.seccion from demo_aula a order by a.grado, a.seccion;
  -- La docente es tutora de 1.º A y dicta un curso en 2.º A.
  insert into app.asignacion_docente (cuenta_id, aula_id, tipo, vigencia, creada_por)
  select v_doc, x.id, case when x.grado = 1 then 'TUTORIA' else 'CURSO' end, daterange(v_inicio, v_fin + 1, '[)'), v_admin
    from app.aula x where x.anio_id = v_anio_id and (x.grado, x.seccion) in ((1, 'A'), (2, 'A'));
end $$;

-- 3. Estudiantes, documentos, asignaciones y carnets ----------------------------------------
create temp table demo_est (
  grado int, seccion text, idx int, aula_id uuid, estudiante_id uuid, asignacion_id uuid, credencial_id uuid,
  clave text primary key, perfil text
);
do $$
declare
  v_admin uuid := current_setting('demo.admin')::uuid;
  v_anio_id uuid := current_setting('demo.anio_id')::uuid;
  v_inicio date := current_setting('demo.inicio')::date;
  v_fin date := current_setting('demo.fin')::date;
  v_tokens text[] := string_to_array(current_setting('demo.tokens'), ',');
  ap1 text[] := array['Acosta', 'Aguirre', 'Alvarado', 'Benites', 'Cabrera', 'Carrasco', 'Castillo', 'Chávez', 'Córdova', 'Delgado',
    'Espinoza', 'Figueroa', 'Gamarra', 'Guerrero', 'Huamán', 'Jara', 'León', 'Mamani', 'Medina', 'Montoya', 'Navarro', 'Ortiz',
    'Palacios', 'Paredes', 'Quispe', 'Ramos', 'Reyes', 'Salazar', 'Torres', 'Valverde', 'Vega', 'Zavaleta'];
  ap2 text[] := array['Alva', 'Ascencio', 'Bazán', 'Campos', 'Cerna', 'Cruz', 'Dávila', 'Escobar', 'Flores', 'Gálvez', 'Gonzales',
    'Herrera', 'Ibáñez', 'Lázaro', 'Loyola', 'Luna', 'Marín', 'Mejía', 'Moreno', 'Núñez', 'Oliva', 'Pinedo', 'Ríos', 'Rojas',
    'Sánchez', 'Silva', 'Tapia', 'Urbina', 'Vásquez', 'Zapata'];
  nom text[] := array['Adriana', 'Alejandro', 'Alondra', 'Ana Lucía', 'Andrés', 'Ángel', 'Brenda', 'Bruno', 'Camila', 'Carlos',
    'Daniela', 'Diego', 'Estefany', 'Fabián', 'Fernanda', 'Gabriel', 'Génesis', 'Ian', 'Isabella', 'Jefferson', 'Jhon', 'Jimena',
    'José Luis', 'Kevin', 'Luciana', 'Luis Ángel', 'Marcelo', 'María Fernanda', 'Mateo', 'Mía', 'Nicol', 'Óscar', 'Paolo', 'Renato',
    'Rodrigo', 'Samantha', 'Sebastián', 'Valeria', 'Xiomara', 'Yamilet'];
  r record; i int; k int := 0; v_est uuid; v_asig uuid; v_lote uuid; v_cred uuid; v_token text;
  v_emision timestamptz;
begin
  v_emision := ((v_inicio + 3)::timestamp + interval '10 hours') at time zone 'America/Lima';
  for r in
    select x.id, x.grado, x.seccion, a.n
      from app.aula x join demo_aula a on (a.grado, a.seccion) = (x.grado, x.seccion)
     where x.anio_id = v_anio_id order by a.orden
  loop
    k := k + 1;
    insert into app.lote_credencial (tipo, aula_id, cantidad, huella_lote, emitido_por, emitido_en)
    values ('EMISION', r.id, r.n, encode(sha256(convert_to(r.id::text, 'UTF8')), 'hex'), v_admin, v_emision)
    returning id into v_lote;
    for i in 1..r.n loop
      insert into app.estudiante (apellidos, nombres, fecha_nacimiento, creado_por, creado_en)
      values (ap1[1 + (k * 7 + i * 3) % array_length(ap1, 1)] || ' ' || ap2[1 + (k * 5 + i * 7) % array_length(ap2, 1)],
              nom[1 + (k * 11 + i * 13) % array_length(nom, 1)],
              make_date(extract(year from v_inicio)::int - 11 - r.grado, 1 + (i * 5) % 12, 1 + (i * 7) % 28),
              v_admin, (v_inicio::timestamp + interval '9 hours') at time zone 'America/Lima')
      returning id into v_est;
      insert into app.documento_estudiante (estudiante_id, tipo, numero, registrado_por)
      values (v_est, 'DNI', '7' || lpad((1000000 + k * 1000 + i)::text, 7, '0'), v_admin);
      insert into app.asignacion_estudiante (estudiante_id, aula_id, anio_id, vigencia, origen, registrada_por)
      values (v_est, r.id, v_anio_id, daterange(v_inicio, v_fin, '[]'), 'REGISTRO', v_admin)
      returning id into v_asig;
      -- Carnets con token conocido (los demás, huellas al azar): 1.º A n.º 1, 1.º B n.º 1 y 2.º A
      -- n.º 1 se teclean como un lector USB; 1.º A n.º 3 y n.º 6 (Daniela y Carlos, los carnets
      -- impresos del guion) se leen con la cámara, y como el token es fijo la hoja impresa sigue
      -- valiendo aunque se vuelva a crear la pila.
      v_token := case
        when r.grado = 1 and r.seccion = 'A' and i = 1 then v_tokens[1]
        when r.grado = 1 and r.seccion = 'B' and i = 1 then v_tokens[2]
        when r.grado = 2 and r.seccion = 'A' and i = 1 then v_tokens[3]
        when r.grado = 1 and r.seccion = 'A' and i = 3 then v_tokens[4]
        when r.grado = 1 and r.seccion = 'A' and i = 6 then v_tokens[5]
        when current_setting('demo.token_base') <> '' then
          'CARGA' || upper(substr(encode(sha256(convert_to(
            current_setting('demo.token_base') || ':' || r.grado || r.seccion || '-' || lpad(i::text, 2, '0'),
            'UTF8')), 'hex'), 1, 24))
        else gen_random_uuid()::text end;
      insert into app.credencial (estudiante_id, token_hash, lote_id, emitida_por, emitida_en)
      values (v_est, encode(sha256(convert_to(v_token, 'UTF8')), 'hex'), v_lote, v_admin, v_emision)
      returning id into v_cred;
      insert into demo_est
      select r.grado, r.seccion, i, r.id, v_est, v_asig, v_cred, v.clave, v.perfil
        from simulacion.verdad v where v.clave = r.grado || r.seccion || '-' || lpad(i::text, 2, '0');
      if not found then raise exception 'Sin verdad simulada para %.º % n.º %', r.grado, r.seccion, i; end if;
      update simulacion.verdad set estudiante_id = v_est where clave = r.grado || r.seccion || '-' || lpad(i::text, 2, '0');
    end loop;
  end loop;
  -- Una estudiante sin aula (lista «Estudiantes sin aula», RF-EST-10).
  insert into app.estudiante (apellidos, nombres, fecha_nacimiento, creado_por)
  values ('Huanca Rojas', 'Yadira', make_date(extract(year from v_inicio)::int - 13, 6, 14), v_admin)
  returning id into v_est;
  insert into app.documento_estudiante (estudiante_id, tipo, numero, registrado_por) values (v_est, 'DNI', '71009999', v_admin);
end $$;

-- 4. Historia: ingresos por QR y cierres diarios hasta la víspera -------------------------
-- Día por día y con un commit por día (ver la nota del inicio). Lo que pasa cada día con cada
-- estudiante viene del plan simulado: PUNTUAL y TARDANZA dejan su ingreso por QR; FALTA y
-- FALTA_JUSTIFICADA no dejan ingreso y el cierre diario pone la falta (la justificación va en 5).
do $$
declare
  v_aux uuid := current_setting('demo.aux')::uuid;
  v_fecha date := current_setting('demo.fecha')::date;
  v_inicio date := current_setting('demo.inicio')::date;
  v_anio_id uuid := current_setting('demo.anio_id')::uuid;
  v_dias date[]; L int; v_hv uuid; v_aulas uuid[]; r record; i int; v_d date;
begin
  select array_agg(g::date order by g) into v_dias
    from generate_series(v_inicio, v_fecha - 1, interval '1 day') g
   where extract(isodow from g) <= 5
     and not exists (select 1 from app.calendario_excepcion c where c.fecha = g::date and c.tipo = 'NO_LECTIVO');
  L := coalesce(array_length(v_dias, 1), 0);
  perform set_config('demo.ultimo_dia', coalesce(v_dias[L]::text, ''), false);
  if L = 0 then
    raise notice 'Sin días lectivos antes de la fecha de la demo: sin historia de asistencia.';
    return;
  end if;
  -- El plan debe cubrir exactamente estos días y a todos los estudiantes.
  if (select array_agg(distinct fecha order by fecha) from demo_plan) is distinct from v_dias then
    raise exception 'Los días del plan simulado no coinciden con los días lectivos de la semilla.';
  end if;
  if (select count(*) from demo_plan p join demo_est e on e.clave = p.clave) <> L * (select count(*) from demo_est) then
    raise exception 'El plan simulado no tiene un registro por estudiante y día.';
  end if;
  select id into v_hv from app.horario_version order by vigente_desde asc limit 1;
  select array_agg(id) into v_aulas from app.aula where anio_id = v_anio_id;

  for i in 1..L loop
    v_d := v_dias[i];
    perform pg_temp.como(v_aux);
    insert into app.hecho_asistencia (estudiante_id, fecha, tipo, origen, hora_observada, registrada_en, clasificacion,
                                      actor_id, operation_id, credencial_id, asignacion_id, aula_id, horario_version_id)
    select e.estudiante_id, v_d, 'INGRESO', 'QR', p.hora, ((v_d + p.hora)::timestamp) at time zone 'America/Lima',
           p.clasificacion, v_aux, gen_random_uuid(), e.credencial_id, e.asignacion_id, e.aula_id, v_hv
      from demo_plan p join demo_est e on e.clave = p.clave
     where p.fecha = v_d and p.clasificacion in ('PUNTUAL', 'TARDANZA');
    for r in select h.estudiante_id from app.hecho_asistencia h where h.tipo = 'INGRESO' and h.fecha = v_d loop
      perform app.recalcular_estado_diario(r.estudiante_id, v_d);
    end loop;
    -- Cierre diario con la RPC real (pone F a quien no ingresó y audita).
    begin
      perform api.cierre_diario_ejecutar_aulas(gen_random_uuid(), v_d, v_aulas);
    exception when others then
      raise notice 'No se cerró el %: %', v_d, sqlerrm;
    end;
    commit;
  end loop;
end $$;

-- 5. Justificaciones, regularización, suspensión, movimientos, permanencia e incidencia ----
do $$
declare
  v_admin uuid := current_setting('demo.admin')::uuid;
  v_aux uuid := current_setting('demo.aux')::uuid;
  v_doc uuid := current_setting('demo.doc')::uuid;
  v_fecha date := current_setting('demo.fecha')::date;
  v_ultimo date := nullif(current_setting('demo.ultimo_dia'), '')::date;
  v_anio_id uuid := current_setting('demo.anio_id')::uuid;
  v_hora time := current_setting('demo.hora')::time;
  r record; k int := 0; v_est uuid; v_aula uuid; v_ref text[];
begin
  if v_ultimo is null then return; end if;
  perform pg_temp.como(v_aux);
  -- Faltas justificadas del plan simulado: cada episodio de enfermedad (días lectivos seguidos)
  -- y, para la terapia de los lunes, una constancia por mes.
  for r in
    with j as (
      select e.estudiante_id, e.perfil, p.fecha, d.n - row_number() over (partition by e.estudiante_id order by p.fecha) as isla
        from demo_plan p join demo_est e on e.clave = p.clave
        join (select fecha, row_number() over (order by fecha) as n from (select distinct fecha from demo_plan) x) d on d.fecha = p.fecha
       where p.clasificacion = 'FALTA_JUSTIFICADA'
    )
    select estudiante_id, perfil, array_agg(fecha order by fecha) as fechas, min(fecha) as desde
      from j
     group by estudiante_id, perfil, case when perfil = 'ENFERMEDAD' then isla::text else to_char(fecha, 'YYYY-MM') end
     order by min(fecha)
  loop
    k := k + 1;
    perform api.justificacion_registrar(gen_random_uuid(), r.estudiante_id, r.fechas, 'FALTA',
      case when r.perfil = 'ENFERMEDAD' then 'Certificado médico N.º ' || lpad((300 + k)::text, 4, '0') || '-' || extract(year from r.desde)
           else 'Constancia de terapia de lenguaje (' || to_char(r.desde, 'MM/YYYY') || ')' end);
  end loop;
  k := 0;
  v_ref := array['Certificado médico N.º 0457-2026', 'Oficio de la familia: viaje por salud', 'Constancia de atención de EsSalud'];
  -- Tres estudiantes «faltones ocasionales» con dos faltas recientes justificadas.
  for r in
    select ed.estudiante_id, (array_agg(ed.fecha order by ed.fecha desc))[1:2] as fechas
      from app.estado_diario ed join demo_est e on e.estudiante_id = ed.estudiante_id
     where ed.clasificacion_final = 'FALTA' and ed.fecha >= v_fecha - 45 and e.perfil = 'FALTON_OCASIONAL'
     group by ed.estudiante_id having count(*) >= 2 order by max(ed.fecha) desc limit 3
  loop
    k := k + 1;
    perform api.justificacion_registrar(gen_random_uuid(), r.estudiante_id, r.fechas, 'FALTA', v_ref[k]);
  end loop;
  -- Una tardanza justificada (cita médica).
  select ed.estudiante_id, ed.fecha into r
    from app.estado_diario ed join demo_est e on e.estudiante_id = ed.estudiante_id
   where ed.clasificacion_final = 'TARDANZA' and ed.fecha >= v_fecha - 30 and e.perfil = 'TARDON'
   order by ed.fecha desc limit 1;
  if found then
    perform api.justificacion_registrar(gen_random_uuid(), r.estudiante_id, array[r.fecha], 'TARDANZA', 'Constancia de cita médica (posta de salud)');
  end if;
  -- Una regularización: una falta que en realidad fue un ingreso no registrado.
  select ed.estudiante_id, ed.fecha into r
    from app.estado_diario ed join demo_est e on e.estudiante_id = ed.estudiante_id
   where ed.clasificacion_final = 'FALTA' and ed.fecha between v_fecha - 25 and v_fecha - 12 and e.perfil = 'FALTON_OCASIONAL'
   order by ed.fecha desc limit 1;
  if found then
    perform api.asistencia_regularizar(gen_random_uuid(), r.estudiante_id, r.fecha, 'PUNTUAL',
      'Ingreso no registrado', 'Llegó a las 07:20; el lector no funcionó esa mañana (acta de la auxiliar)');
  end if;
  -- Suspensión vigente el día de la demo (la registra la administradora).
  perform pg_temp.como(v_admin);
  select estudiante_id into v_est from demo_est where grado = 2 and seccion = 'B' and idx = 5;
  begin
    perform api.suspension_registrar(gen_random_uuid(), v_est, v_fecha, v_fecha + 1,
      'Resolución Directoral N.º 089-2026', 'Suspensión de dos días por agresión a un compañero');
  exception when others then raise notice 'Sin suspensión: %', sqlerrm; end;
  -- Salida temporal con retorno el último día lectivo (1.º A n.º 4) y permanencia el día de la demo.
  perform pg_temp.como(v_aux);
  select estudiante_id into v_est from demo_est where grado = 1 and seccion = 'A' and idx = 4;
  begin
    perform api.movimiento_salida_temporal(gen_random_uuid(), v_est, v_ultimo, 'Cita médica', 'Madre, por llamada', time '11:30', time '10:15');
    perform api.movimiento_retorno(gen_random_uuid(), v_est, v_ultimo, time '11:40', null);
  exception when others then raise notice 'Sin salida temporal: %', sqlerrm; end;
  begin
    perform api.permanencia_crear(gen_random_uuid(),
      (select array_agg(estudiante_id) from demo_est where grado = 1 and seccion = 'A' and idx in (6, 7)),
      v_fecha, v_fecha, time '00:00' + least(greatest(v_hora - time '00:00' + interval '7 hours', interval '16 hours'), interval '23 hours 50 minutes'),
      'Ensayo de danza por el aniversario', 'Subdirección', 'Prof. Rosa Vargas', v_doc);
  exception when others then raise notice 'Sin permanencia: %', sqlerrm; end;
  -- Incidencia pendiente de la tutora (1.º A n.º 5), el último día lectivo.
  perform pg_temp.como(v_doc);
  select estudiante_id, aula_id into v_est, v_aula from demo_est where grado = 1 and seccion = 'A' and idx = 5;
  begin
    perform api.incidencia_crear(gen_random_uuid(), v_aula, array[v_est], 'Comunicación', v_ultimo, time '10:30',
      'Se retiró del aula sin permiso durante el cambio de hora y volvió a los veinte minutos. Agradeceré conversar con la familia.',
      true);
  exception when others then raise notice 'Sin incidencia: %', sqlerrm; end;
end $$;

-- 6. Vínculo aprobado de la familia con 1.º A n.º 2 -----------------------------------------
insert into app.vinculo_apoderado (apoderado_id, estudiante_id, parentesco, identificado_con, grado, seccion, aula_id, estado,
                                   solicitado_en, resuelto_por, resuelto_en, aprobado_por, aprobado_en, verificacion)
select current_setting('demo.fam')::uuid, e.estudiante_id, 'MADRE', 'DNI', 1, 'A', e.aula_id, 'APROBADO',
       now() - interval '3 days', current_setting('demo.aux')::uuid, now() - interval '2 days',
       current_setting('demo.aux')::uuid, now() - interval '2 days', 'LLAMADA'
  from demo_est e where e.grado = 1 and e.seccion = 'A' and e.idx = 2;

-- 7. Cierres mensuales (todos los meses terminados; el último queda abierto en 1.º A y 1.º B) --
do $$
declare
  v_aux uuid := current_setting('demo.aux')::uuid;
  v_fecha date := current_setting('demo.fecha')::date;
  v_inicio date := current_setting('demo.inicio')::date;
  v_anio_id uuid := current_setting('demo.anio_id')::uuid;
  v_mes date; v_ultimo_mes date; r record;
begin
  v_ultimo_mes := (date_trunc('month', v_fecha) - interval '1 month')::date;
  v_mes := date_trunc('month', v_inicio)::date;
  while v_mes <= v_ultimo_mes loop
    perform pg_temp.como(v_aux);
    for r in select x.id, x.grado, x.seccion from app.aula x where x.anio_id = v_anio_id order by x.grado, x.seccion loop
      continue when v_mes = v_ultimo_mes and r.grado = 1;
      begin
        perform api.cierre_mensual_ejecutar(gen_random_uuid(), v_mes, 'AULA', r.id);
      exception when others then
        raise notice 'No se cerró % en %.º %: %', v_mes, r.grado, r.seccion, sqlerrm;
      end;
    end loop;
    v_mes := (v_mes + interval '1 month')::date;
    commit;
  end loop;
end $$;

-- 8. Avisos leídos, alertas calculadas y limpieza de las sesiones fingidas --------------------
update app.aviso_interno set leido_en = now() where leido_en is null;
-- F19 (solo demostración): la predicción del riesgo está apagada por defecto; aquí se enciende.
update app.alerta_configuracion set prediccion_activa = true;
select app.alertas_cron();
delete from app.sesion_actividad where session_id in (
  current_setting('demo.admin')::uuid, current_setting('demo.aux')::uuid, current_setting('demo.doc')::uuid);
delete from auth.sessions where id in (
  current_setting('demo.admin')::uuid, current_setting('demo.aux')::uuid, current_setting('demo.doc')::uuid);
drop table demo_est;
