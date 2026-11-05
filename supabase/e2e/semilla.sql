-- Semilla FICTICIA del entorno de punta a punta (supabase/e2e/entorno_e2e.sh).
-- Variables: :admin, :aux, :doc (ids de auth.users ya creados por la API de Auth)
-- y :token_qr, :token_qr_2 (tokens en claro de dos carnets; en la base solo va su huella).
-- Se ejecuta como postgres sobre la pila efímera; nunca sobre otra base.
\set ON_ERROR_STOP on
begin;

-- Cuentas de personal (la primera administradora por el procedimiento de instalación).
select app.crear_primer_administrador(:'admin', 'Directora', 'Prueba E2E');
insert into app.cuenta (id, tipo, nombres, apellidos) values
  (:'aux', 'PERSONAL', 'Auxiliar', 'Prueba E2E'),
  (:'doc', 'PERSONAL', 'Docente', 'Prueba E2E');
insert into app.cuenta_rol (cuenta_id, rol) values (:'aux', 'AUXILIAR'), (:'doc', 'DOCENTE');

-- Año escolar del año actual (ACTIVO), tres aulas y un horario de prueba con la
-- ventana QR abierta todo el día (el cierre de hoy se permite a cualquier hora).
create temp table semilla as
select extract(year from app.fecha_escolar())::int as anio, app.fecha_escolar() as hoy,
       (date_trunc('month', app.fecha_escolar()) - interval '1 month')::date as mes_anterior;
insert into app.anio_escolar (anio, inicio, fin, estado)
select anio, make_date(anio, 1, 1), make_date(anio, 12, 31), 'ACTIVO' from semilla;
insert into app.aula (anio_id, grado, seccion)
select a.id, g, s from app.anio_escolar a, (values (1, 'A'), (1, 'B'), (2, 'A')) v(g, s);
insert into app.horario_version (apertura, entrada, tolerancia_minutos, limite_qr, salida_regular, fin_salida, motivo)
values (time '00:00', time '00:00', 0, time '23:58', time '23:58', time '23:59', 'Horario de prueba E2E');
-- Hoy es lectivo aunque sea fin de semana (jornada especial).
insert into app.calendario_excepcion (anio_id, fecha, alcance, tipo, motivo)
select a.id, s.hoy, 'INSTITUCION', 'JORNADA_ESPECIAL', 'Prueba E2E' from app.anio_escolar a, semilla s;

-- Estudiantes ficticios: tres en 1.º A, dos en 1.º B, desde el inicio del año.
create temp table alumnos (apellidos text, nombres text, dni text, seccion text);
insert into alumnos values
  ('Aguilar Prueba', 'Ana', '90000001', 'A'), ('Benites Prueba', 'Luis', '90000002', 'A'), ('Cruz Prueba', 'Mía', '90000003', 'A'),
  ('Díaz Prueba', 'Pedro', '90000004', 'B'), ('Espinoza Prueba', 'Rosa', '90000005', 'B');
insert into app.estudiante (apellidos, nombres, fecha_nacimiento, creado_por)
select apellidos, nombres, date '2012-05-01', :'admin' from alumnos order by dni;
insert into app.documento_estudiante (estudiante_id, tipo, numero, registrado_por)
select e.id, 'DNI', al.dni, :'admin' from app.estudiante e join alumnos al on al.apellidos = e.apellidos;
insert into app.asignacion_estudiante (estudiante_id, aula_id, anio_id, vigencia, origen, registrada_por)
select e.id, x.id, x.anio_id, daterange(a.inicio, a.fin, '[]'), 'REGISTRO', :'admin'
  from app.estudiante e join alumnos al on al.apellidos = e.apellidos
  join app.aula x on x.grado = 1 and x.seccion = al.seccion join app.anio_escolar a on a.id = x.anio_id;

-- Un estudiante sin ninguna aula registrada (lista «Sin aula», RF-EST-10).
with e as (insert into app.estudiante (apellidos, nombres, fecha_nacimiento, creado_por)
           values ('Huamán Prueba', 'Teo', date '2012-05-01', :'admin') returning id)
insert into app.documento_estudiante (estudiante_id, tipo, numero, registrado_por)
select e.id, 'DNI', '90000009', :'admin' from e;

-- El docente es tutor de 1.º A.
insert into app.asignacion_docente (cuenta_id, aula_id, tipo, vigencia, creada_por)
select :'doc', x.id, 'TUTORIA', daterange(a.inicio, a.fin + 1, '[)'), :'admin'
  from app.aula x join app.anio_escolar a on a.id = x.anio_id where x.grado = 1 and x.seccion = 'A';

-- Carnet de Ana con un token conocido (solo para teclearlo en el escáner).
with l as (
  insert into app.lote_credencial (tipo, aula_id, cantidad, huella_lote, emitido_por)
  select 'EMISION', x.id, 1, repeat('0', 64), :'admin' from app.aula x where x.grado = 1 and x.seccion = 'A' returning id
)
insert into app.credencial (estudiante_id, token_hash, lote_id, emitida_por)
select e.id, encode(sha256(convert_to(:'token_qr', 'UTF8')), 'hex'), l.id, :'admin'
  from app.estudiante e, l where e.apellidos = 'Aguilar Prueba';
-- Carnet de Rosa (1.º B), para el ingreso cuya respuesta se pierde tras confirmarse.
with l as (
  insert into app.lote_credencial (tipo, aula_id, cantidad, huella_lote, emitido_por)
  select 'EMISION', x.id, 1, repeat('1', 64), :'admin' from app.aula x where x.grado = 1 and x.seccion = 'B' returning id
)
insert into app.credencial (estudiante_id, token_hash, lote_id, emitida_por)
select e.id, encode(sha256(convert_to(:'token_qr_2', 'UTF8')), 'hex'), l.id, :'admin'
  from app.estudiante e, l where e.apellidos = 'Espinoza Prueba';

-- Estudiantes de 2.º A con carnet propio para el escáner sin conexión: Sofía y Tomás (F12b-1,
-- N-195) y Lucía (arranque sin red, F12b-2). Sus pruebas no dependen de lo que otras registren.
with e as (
  insert into app.estudiante (apellidos, nombres, fecha_nacimiento, creado_por)
  values ('Sinred Prueba', 'Sofía', date '2012-05-01', :'admin'), ('Sinred Prueba', 'Tomás', date '2012-05-01', :'admin'),
         ('Sinred Prueba', 'Lucía', date '2012-05-01', :'admin')
  returning id, nombres
), d as (
  insert into app.documento_estudiante (estudiante_id, tipo, numero, registrado_por)
  select e.id, 'DNI', case e.nombres when 'Sofía' then '90000011' when 'Tomás' then '90000012' else '90000013' end,
         :'admin' from e
  returning estudiante_id
), s as (
  insert into app.asignacion_estudiante (estudiante_id, aula_id, anio_id, vigencia, origen, registrada_por)
  select e.id, x.id, x.anio_id, daterange(a.inicio, a.fin, '[]'), 'REGISTRO', :'admin'
    from e join app.aula x on x.grado = 2 and x.seccion = 'A' join app.anio_escolar a on a.id = x.anio_id
  returning estudiante_id
), l as (
  insert into app.lote_credencial (tipo, aula_id, cantidad, huella_lote, emitido_por)
  select 'EMISION', x.id, 3, repeat('2', 64), :'admin' from app.aula x where x.grado = 2 and x.seccion = 'A' returning id
)
insert into app.credencial (estudiante_id, token_hash, lote_id, emitida_por)
select e.id, encode(sha256(convert_to(case e.nombres when 'Sofía' then :'token_qr_3' when 'Tomás' then :'token_qr_4'
                                       else :'token_qr_5' end, 'UTF8')), 'hex'),
       l.id, :'admin'
  from e, l;

-- Mes anterior (si cae dentro del año): días lectivos cerrados en 1.º A y 1.º B,
-- con dos ingresos manuales de Ana, para probar el cierre mensual y el reporte.
-- (psql no sustituye variables dentro de un bloque DO: se pasa por un parámetro de sesión.)
select set_config('e2e.admin', :'admin', false);
do $$
declare
  v_mes date; v_fin date; v_admin uuid := current_setting('e2e.admin')::uuid; v_aula record; d date; v_est record; n int := 0;
begin
  select mes_anterior into v_mes from semilla;
  v_fin := (v_mes + interval '1 month - 1 day')::date;
  if not exists (select 1 from app.anio_escolar a where daterange(a.inicio, a.fin, '[]') @> v_mes) then
    raise notice 'El mes anterior no cae dentro del año escolar: sin datos de cierre mensual.';
    return;
  end if;
  perform set_config('request.jwt.claims', json_build_object('sub', v_admin, 'role', 'authenticated')::text, true);
  for v_est in select e.id from app.estudiante e where e.apellidos = 'Aguilar Prueba' loop
    for d in select g::date from generate_series(v_mes, v_fin, interval '1 day') g where extract(isodow from g) <= 5 limit 2 loop
      n := n + 1;
      insert into app.hecho_asistencia (estudiante_id, fecha, tipo, origen, clasificacion, actor_id, operation_id, asignacion_id, aula_id)
      select v_est.id, d, 'INGRESO', 'MANUAL', case when n = 1 then 'PUNTUAL' else 'TARDANZA' end, v_admin, gen_random_uuid(), s.id, s.aula_id
        from app.asignacion_estudiante s where s.estudiante_id = v_est.id;
      perform app.recalcular_estado_diario(v_est.id, d);
    end loop;
  end loop;
  for v_aula in select x.id from app.aula x where x.grado = 1 loop
    for d in select g::date from generate_series(v_mes, v_fin, interval '1 day') g where extract(isodow from g) <= 5 loop
      insert into app.cierre_diario (aula_id, fecha, modalidad, responsable_id) values (v_aula.id, d, 'MANUAL', v_admin);
      for v_est in select s.estudiante_id from app.asignacion_estudiante s where s.aula_id = v_aula.id and s.vigencia @> d loop
        perform app.recalcular_estado_diario(v_est.estudiante_id, d);
      end loop;
    end loop;
  end loop;
end $$;

-- Año antiguo CERRADO y elegible para la limpieza (N-191, F12a): 2023 con un aula, dos
-- estudiantes ya retirados, dos meses con días cerrados (un ingreso puntual y uno con
-- tardanza) y sus cierres mensuales; más 2024 y 2025 cerrados sin aulas (N-09: dos
-- cerrados posteriores). Todo ficticio.
do $$
declare
  v_admin uuid := current_setting('e2e.admin')::uuid;
  v_anio uuid; v_aula uuid; v_est uuid; v_asig uuid; d date; n int := 0; v_mes date;
begin
  insert into app.anio_escolar (anio, inicio, fin, estado) values (2023, '2023-03-01', '2023-04-28', 'EN_CIERRE')
  returning id into v_anio;
  insert into app.anio_escolar (anio, inicio, fin, estado) values
    (2024, '2024-03-01', '2024-12-13', 'CERRADO'), (2025, '2025-03-03', '2025-12-12', 'CERRADO');
  insert into app.aula (anio_id, grado, seccion) values (v_anio, 5, 'Z') returning id into v_aula;
  for v_est in
    insert into app.estudiante (apellidos, nombres, fecha_nacimiento, creado_por)
    values ('Antiguo Prueba', 'Carla', '2007-02-02', v_admin), ('Antiguo Prueba', 'Diego', '2007-03-03', v_admin)
    returning id
  loop
    insert into app.documento_estudiante (estudiante_id, tipo, numero, registrado_por)
    values (v_est, 'DNI', '9100000' || (n + 1), v_admin);
    insert into app.asignacion_estudiante (estudiante_id, aula_id, anio_id, vigencia, origen, causa_termino, terminada_en)
    values (v_est, v_aula, v_anio, daterange('2023-03-01', '2023-04-29'), 'REGISTRO', 'FIN_DE_AÑO', '2023-04-29')
    returning id into v_asig;
    n := n + 1;
    insert into app.hecho_asistencia (estudiante_id, fecha, tipo, origen, clasificacion, actor_id, operation_id, asignacion_id, aula_id)
    values (v_est, '2023-03-01', 'INGRESO', 'MANUAL', case when n = 1 then 'PUNTUAL' else 'TARDANZA' end, v_admin, gen_random_uuid(), v_asig, v_aula);
  end loop;
  -- La RPC del cierre mensual exige una sesión vigente: se crea una para la semilla.
  insert into auth.sessions (id, user_id, created_at, updated_at) values ('5e3e0000-0000-4000-8000-000000002023', v_admin, now(), now());
  insert into app.sesion_actividad (session_id, cuenta_id) values ('5e3e0000-0000-4000-8000-000000002023', v_admin);
  perform set_config('request.jwt.claims',
    json_build_object('sub', v_admin, 'role', 'authenticated', 'session_id', '5e3e0000-0000-4000-8000-000000002023')::text, true);
  for d in select g::date from generate_series('2023-03-01'::date, '2023-04-28'::date, interval '1 day') g where extract(isodow from g) <= 5 loop
    insert into app.cierre_diario (aula_id, fecha, modalidad, responsable_id) values (v_aula, d, 'MANUAL', v_admin);
    for v_est in select s.estudiante_id from app.asignacion_estudiante s where s.aula_id = v_aula loop
      perform app.recalcular_estado_diario(v_est, d);
    end loop;
  end loop;
  foreach v_mes in array array['2023-03-01'::date, '2023-04-01'::date] loop
    perform api.cierre_mensual_ejecutar(gen_random_uuid(), v_mes, 'AULA', v_aula);
  end loop;
  update app.anio_escolar set estado = 'CERRADO' where id = v_anio;
end $$;

-- F14: historia sintética de 3.º A para las alertas de asistencia, con patrones conocidos
-- (como la prueba pgTAP 69): ocho estudiantes y los últimos 30 días lectivos cerrados
-- anteriores a hoy (dentro del año). «Sube» falta 4 de sus últimos 10 días; «Racha» falta
-- los 3 últimos; los demás asisten siempre (Estable tiene una falta antigua). Si el año
-- recién empezó y no hay 15 días lectivos, no se genera (y la e2e de alertas no aplica).
do $$
declare
  v_admin uuid := current_setting('e2e.admin')::uuid;
  v_hoy date; v_anio uuid; v_aula uuid; v_dias date[]; v_ultimo int; v_est uuid; v_sube uuid; v_racha uuid; v_estable uuid;
  n int; d date; faltan uuid[]; r record;
begin
  select hoy into v_hoy from semilla;
  select id into v_anio from app.anio_escolar where estado = 'ACTIVO';
  select array_agg(x.d order by x.d) into v_dias
    from (select g::date as d from generate_series(v_hoy - 60, v_hoy - 1, interval '1 day') g
           where extract(isodow from g) <= 5 and g >= make_date(extract(year from v_hoy)::int, 1, 1)
           order by g desc limit 30) x;
  v_ultimo := coalesce(array_length(v_dias, 1), 0);
  if v_ultimo < 15 then
    raise notice 'El año recién empezó: sin historia de alertas para 3.º A.';
    return;
  end if;
  insert into app.aula (anio_id, grado, seccion) values (v_anio, 3, 'A') returning id into v_aula;
  for n in 1..8 loop
    insert into app.estudiante (apellidos, nombres, fecha_nacimiento, creado_por)
    values ('Alerta Prueba', (array['Sube', 'Racha', 'Estable', 'Beto', 'Carla', 'Dani', 'Eli', 'Fer'])[n], '2011-05-01', v_admin)
    returning id into v_est;
    insert into app.documento_estudiante (estudiante_id, tipo, numero, registrado_por) values (v_est, 'DNI', '9300000' || n, v_admin);
    insert into app.asignacion_estudiante (estudiante_id, aula_id, anio_id, vigencia, origen, registrada_por)
    values (v_est, v_aula, v_anio, daterange(v_dias[1], make_date(extract(year from v_hoy)::int, 12, 31), '[]'), 'REGISTRO', v_admin);
    if n = 1 then v_sube := v_est; elsif n = 2 then v_racha := v_est; elsif n = 3 then v_estable := v_est; end if;
  end loop;
  perform set_config('request.jwt.claims', json_build_object('sub', v_admin, 'role', 'authenticated')::text, true);
  for n in 1..v_ultimo loop
    d := v_dias[n];
    faltan := '{}';
    if n in (v_ultimo - 8, v_ultimo - 5, v_ultimo - 3, v_ultimo - 1) then faltan := faltan || v_sube; end if;
    if n >= v_ultimo - 2 then faltan := faltan || v_racha; end if;
    if n = 2 then faltan := faltan || v_estable; end if;
    for r in select s.estudiante_id, s.id as asignacion_id from app.asignacion_estudiante s where s.aula_id = v_aula loop
      if not (r.estudiante_id = any (faltan)) then
        insert into app.hecho_asistencia (estudiante_id, fecha, tipo, origen, clasificacion, actor_id, operation_id, asignacion_id, aula_id)
        values (r.estudiante_id, d, 'INGRESO', 'MANUAL', 'PUNTUAL', v_admin, gen_random_uuid(), r.asignacion_id, v_aula);
      end if;
    end loop;
    insert into app.cierre_diario (aula_id, fecha, modalidad, responsable_id) values (v_aula, d, 'MANUAL', v_admin);
    for r in select s.estudiante_id from app.asignacion_estudiante s where s.aula_id = v_aula loop
      perform app.recalcular_estado_diario(r.estudiante_id, d);
    end loop;
  end loop;
end $$;

commit;
