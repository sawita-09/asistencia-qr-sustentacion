-- Alertas tempranas de asistencia: detección (F14, §6.16, N-203, N-204, N-206, N-207, ADR-17; E-25 y E-26).
-- Datos sintéticos con patrones conocidos, en un año 2025 ficticio y con un instante de evaluación
-- fijo (viernes 28-11-2025, 20:30 de Lima), para que la prueba no dependa de la fecha real:
-- 60 días lectivos cerrados (D1 el más antiguo, D60 = 27-11-2025) en dos aulas de 3.º.
--   3.º A (12): Estable (3 faltas repartidas), Sube (4 faltas recientes), Racha (3 seguidas al final),
--     Nuevo (llega en D53 y falta 5 de 8), Justificado (5 faltas recientes, todas J), Suspendido
--     (suspendido D55–D58), Tarde (5 tardanzas recientes), Retirado (como Sube, se retira después)
--     y cuatro Relleno siempre presentes.
--   3.º B (6): dos con faltas repartidas y tres días atípicos recientes (faltan 5 de 6).
begin;
create extension if not exists pgtap with schema extensions;
\ir ../ayudantes/autenticacion.psql
select plan(91);

select pg_temp.crear_personal('admin@prueba.local', array['ADMIN']) as admin \gset
select pg_temp.crear_sesion(:'admin') as s_admin \gset
select pg_temp.crear_personal('aux@prueba.local', array['AUXILIAR']) as aux \gset
select pg_temp.crear_personal('doc@prueba.local', array['DOCENTE']) as doc \gset
select pg_temp.simular_jwt(:'admin', :'s_admin');

-- Calendario sintético: los 60 días lectivos anteriores al 28-11-2025 ----------------------------------
create table pg_temp.dias as
select row_number() over (order by x.d) as n, x.d::date as fecha
  from (select d from generate_series(date '2025-11-27' - 120, date '2025-11-27', interval '1 day') d
         where extract(isodow from d) <= 5 order by d desc limit 60) x;
create function pg_temp.d(p_n int) returns date language sql as $$ select fecha from pg_temp.dias where n = p_n; $$;
select '2025-11-28 20:30:00-05'::timestamptz as instante \gset
select is(pg_temp.d(60), date '2025-11-27', 'D60 es el 27-11-2025');
select is(pg_temp.d(1), date '2025-09-05', 'D1 es el 05-09-2025');

insert into app.anio_escolar (id, anio, inicio, fin, estado)
values ('a0000000-0000-0000-0000-000000002025', 2025, '2025-01-01', '2025-12-31', 'ACTIVO');
insert into app.aula (id, anio_id, grado, seccion) values
  ('a0000000-0000-0000-0000-00000000003a', 'a0000000-0000-0000-0000-000000002025', 3, 'A'),
  ('a0000000-0000-0000-0000-00000000003b', 'a0000000-0000-0000-0000-000000002025', 3, 'B');

create function pg_temp.estudiante(p_apellidos text, p_aula uuid, p_desde date) returns uuid language plpgsql as $$
declare v_id uuid;
begin
  insert into app.estudiante (apellidos, nombres, fecha_nacimiento, creado_por)
  values (p_apellidos, 'Prueba', '2011-05-01', (select id from app.cuenta where tipo = 'PERSONAL' limit 1)) returning id into v_id;
  insert into app.asignacion_estudiante (estudiante_id, aula_id, anio_id, vigencia, origen, registrada_por)
  values (v_id, p_aula, 'a0000000-0000-0000-0000-000000002025', daterange(p_desde, '2026-01-01'), 'REGISTRO',
          (select id from app.cuenta where tipo = 'PERSONAL' limit 1));
  return v_id;
end; $$;
-- Cierra un día del aula: ingreso manual (puntual o tardanza) para quien no falta, cierre y recálculo.
create function pg_temp.cerrar(p_aula uuid, p_fecha date, p_faltan uuid[], p_tarde uuid[]) returns void language plpgsql as $$
declare r record; v_actor uuid := (select id from app.cuenta where tipo = 'PERSONAL' limit 1);
begin
  for r in select s.estudiante_id, s.id as asignacion_id from app.asignacion_estudiante s where s.aula_id = p_aula and s.vigencia @> p_fecha loop
    if not (r.estudiante_id = any (p_faltan)) then
      insert into app.hecho_asistencia (estudiante_id, fecha, tipo, origen, clasificacion, actor_id, operation_id, asignacion_id, aula_id)
      values (r.estudiante_id, p_fecha, 'INGRESO', 'MANUAL', case when r.estudiante_id = any (p_tarde) then 'TARDANZA' else 'PUNTUAL' end,
              v_actor, gen_random_uuid(), r.asignacion_id, p_aula);
    end if;
  end loop;
  insert into app.cierre_diario (aula_id, fecha, modalidad, responsable_id) values (p_aula, p_fecha, 'MANUAL', v_actor);
  for r in select s.estudiante_id from app.asignacion_estudiante s where s.aula_id = p_aula and s.vigencia @> p_fecha loop
    perform app.recalcular_estado_diario(r.estudiante_id, p_fecha);
  end loop;
end; $$;
create function pg_temp.justificar(p_estudiante uuid, p_fechas date[], p_alcance text) returns void language plpgsql as $$
declare v_id uuid; f date;
begin
  insert into app.justificacion (estudiante_id, alcance, referencia, creada_por)
  values (p_estudiante, p_alcance, 'Oficio de prueba', (select id from app.cuenta where tipo = 'PERSONAL' limit 1)) returning id into v_id;
  foreach f in array p_fechas loop
    insert into app.justificacion_fecha (justificacion_id, estudiante_id, fecha) values (v_id, p_estudiante, f);
    perform app.recalcular_estado_diario(p_estudiante, f);
  end loop;
end; $$;
create function pg_temp.ejecutar() returns jsonb language sql as $$
  select app.alertas_ejecutar('2025-11-28 20:30:00-05'::timestamptz, 'MANUAL', null); $$;
create function pg_temp.alerta(p_tipo text, p_estudiante uuid, p_estado text default 'ABIERTA') returns app.alerta_asistencia language sql as $$
  select * from app.alerta_asistencia where tipo = p_tipo and estudiante_id = p_estudiante and estado = p_estado
   order by detectada_en desc limit 1; $$;
create function pg_temp.alerta_aula(p_aula uuid, p_estado text default 'ABIERTA') returns app.alerta_asistencia language sql as $$
  select * from app.alerta_asistencia where tipo = 'AULA_FALTAS' and aula_id = p_aula and estado = p_estado
   order by detectada_en desc limit 1; $$;
create function pg_temp.n_alertas(p_estudiante uuid, p_tipo text default null) returns int language sql as $$
  select count(*)::int from app.alerta_asistencia where estudiante_id = p_estudiante and (p_tipo is null or tipo = p_tipo); $$;

-- Estudiantes ---------------------------------------------------------------------------------------
select pg_temp.estudiante('Estable', 'a0000000-0000-0000-0000-00000000003a', pg_temp.d(1)) as est \gset
select pg_temp.estudiante('Sube', 'a0000000-0000-0000-0000-00000000003a', pg_temp.d(1)) as sube \gset
select pg_temp.estudiante('Racha', 'a0000000-0000-0000-0000-00000000003a', pg_temp.d(1)) as racha \gset
select pg_temp.estudiante('Nuevo', 'a0000000-0000-0000-0000-00000000003a', pg_temp.d(53)) as nuevo \gset
select pg_temp.estudiante('Justificado', 'a0000000-0000-0000-0000-00000000003a', pg_temp.d(1)) as just \gset
select pg_temp.estudiante('Suspendido', 'a0000000-0000-0000-0000-00000000003a', pg_temp.d(1)) as susp \gset
select pg_temp.estudiante('Tarde', 'a0000000-0000-0000-0000-00000000003a', pg_temp.d(1)) as tarde \gset
select pg_temp.estudiante('Retirado', 'a0000000-0000-0000-0000-00000000003a', pg_temp.d(1)) as ret \gset
select pg_temp.estudiante('Relleno Uno', 'a0000000-0000-0000-0000-00000000003a', pg_temp.d(1)) as k1 \gset
select pg_temp.estudiante('Relleno Dos', 'a0000000-0000-0000-0000-00000000003a', pg_temp.d(1)) as k2 \gset
select pg_temp.estudiante('Relleno Tres', 'a0000000-0000-0000-0000-00000000003a', pg_temp.d(1)) as k3 \gset
select pg_temp.estudiante('Relleno Cuatro', 'a0000000-0000-0000-0000-00000000003a', pg_temp.d(1)) as k4 \gset
select pg_temp.estudiante('Be Uno', 'a0000000-0000-0000-0000-00000000003b', pg_temp.d(1)) as b1 \gset
select pg_temp.estudiante('Be Dos', 'a0000000-0000-0000-0000-00000000003b', pg_temp.d(1)) as b2 \gset
select pg_temp.estudiante('Be Tres', 'a0000000-0000-0000-0000-00000000003b', pg_temp.d(1)) as b3 \gset
select pg_temp.estudiante('Be Cuatro', 'a0000000-0000-0000-0000-00000000003b', pg_temp.d(1)) as b4 \gset
select pg_temp.estudiante('Be Cinco', 'a0000000-0000-0000-0000-00000000003b', pg_temp.d(1)) as b5 \gset
select pg_temp.estudiante('Be Seis', 'a0000000-0000-0000-0000-00000000003b', pg_temp.d(1)) as b6 \gset
insert into app.suspension (estudiante_id, desde, hasta, referencia, motivo, creada_por)
values (:'susp', pg_temp.d(55), pg_temp.d(58), 'Acta 9', 'Prueba de suspensión', :'admin');

-- Historia: 60 días cerrados en las dos aulas ---------------------------------------------------------
-- (psql no sustituye variables dentro de un bloque DO: se pasan por parámetros de sesión.)
select set_config('prueba.est', :'est', false), set_config('prueba.sube', :'sube', false), set_config('prueba.racha', :'racha', false),
       set_config('prueba.nuevo', :'nuevo', false), set_config('prueba.just', :'just', false), set_config('prueba.susp', :'susp', false),
       set_config('prueba.tarde', :'tarde', false), set_config('prueba.ret', :'ret', false), set_config('prueba.b1', :'b1', false),
       set_config('prueba.b2', :'b2', false), set_config('prueba.b3', :'b3', false), set_config('prueba.b4', :'b4', false),
       set_config('prueba.b5', :'b5', false);
do $$
declare n int; f date;
  est uuid := current_setting('prueba.est')::uuid; sube uuid := current_setting('prueba.sube')::uuid;
  racha uuid := current_setting('prueba.racha')::uuid; nuevo uuid := current_setting('prueba.nuevo')::uuid;
  just uuid := current_setting('prueba.just')::uuid; susp uuid := current_setting('prueba.susp')::uuid;
  tarde uuid := current_setting('prueba.tarde')::uuid; ret uuid := current_setting('prueba.ret')::uuid;
  b1 uuid := current_setting('prueba.b1')::uuid; b2 uuid := current_setting('prueba.b2')::uuid;
  b3 uuid := current_setting('prueba.b3')::uuid; b4 uuid := current_setting('prueba.b4')::uuid;
  b5 uuid := current_setting('prueba.b5')::uuid;
  faltan uuid[]; tardes uuid[];
begin
  for n in 1..60 loop
    f := pg_temp.d(n);
    faltan := '{}'; tardes := '{}';
    if n in (5, 25, 45) then faltan := faltan || est; end if;
    if n in (10, 30, 52, 55, 57, 59) then faltan := faltan || sube || ret; end if;
    if n in (58, 59, 60) then faltan := faltan || racha; end if;
    if n in (54, 56, 57, 58, 60) then faltan := faltan || nuevo; end if;
    if n in (52, 54, 56, 58, 60) then faltan := faltan || just; end if;
    if n between 55 and 58 then faltan := faltan || susp; end if;
    if n in (12, 30, 51, 53, 55, 57, 59) then tardes := tardes || tarde; end if;
    perform pg_temp.cerrar('a0000000-0000-0000-0000-00000000003a', f, faltan, tardes);
    faltan := '{}';
    if n in (5, 15, 25, 35, 45) then faltan := faltan || b1; end if;
    if n in (10, 20, 30, 40, 50) then faltan := faltan || b2; end if;
    if n in (56, 57, 59) then faltan := array[b1, b2, b3, b4, b5]; end if;
    perform pg_temp.cerrar('a0000000-0000-0000-0000-00000000003b', f, faltan, '{}');
  end loop;
end $$;
-- Justificado: sus cinco faltas recientes están justificadas (F → J).
select pg_temp.justificar(:'just', array[pg_temp.d(52), pg_temp.d(54), pg_temp.d(56), pg_temp.d(58), pg_temp.d(60)], 'FALTA');

select 'a0000000-0000-0000-0000-000000002025' as anio \gset
select 'a0000000-0000-0000-0000-00000000003a' as a3a \gset
select 'a0000000-0000-0000-0000-00000000003b' as a3b \gset

-- La preparación dejó lo que se esperaba -----------------------------------------------------------------
select is((select clasificacion_final from app.estado_diario where estudiante_id = :'just' and fecha = pg_temp.d(52)), 'JUSTIFICADA',
  'las faltas del justificado quedaron como J');
select is((select clasificacion_final from app.estado_diario where estudiante_id = :'susp' and fecha = pg_temp.d(56)), 'FALTA',
  'el suspendido tiene F del cierre en los días suspendidos');
select is((select count(*)::int from app.alerta_dias_evaluables(:'anio', date '2025-11-28')
            where estudiante_id = :'susp' and fecha between pg_temp.d(55) and pg_temp.d(58)), 0,
  'los días suspendidos no son evaluables (N-203)');
select is((select count(*)::int from app.alerta_dias_evaluables(:'anio', date '2025-11-28') where estudiante_id = :'est'), 60,
  'el estable tiene 60 días evaluables');
select is((select count(distinct fecha)::int from app.alerta_dias_evaluables(:'anio', date '2025-11-28') where aula_id = :'a3b' and atipico), 3,
  '3.º B tiene tres días atípicos (faltó el 40 % o más)');
select is((select count(*)::int from app.alerta_dias_evaluables(:'anio', date '2025-11-28') where aula_id = :'a3a' and atipico), 0,
  '3.º A no tiene días atípicos');

-- Cola binomial exacta y evaluación de una tasa (N-204) ---------------------------------------------------
select is(round(app.binomial_cola(10, 3, 0.05), 6),
          round(1 - (power(0.95::numeric, 10) + 10 * 0.05 * power(0.95::numeric, 9) + 45 * 0.0025 * power(0.95::numeric, 8)), 6),
  'P(X >= 3 | n = 10, p = 0,05) coincide con la suma de términos');
select is(app.binomial_cola(10, 0, 0.5), 1::numeric, 'cero o más éxitos es seguro');
select is(app.binomial_cola(10, 11, 0.5), 0::numeric, 'más éxitos que ensayos es imposible');
select is(app.binomial_cola(10, 10, 0.5), 0.0009765625::numeric, 'diez de diez con p = 0,5');
select is(app.binomial_cola(5, 1, 0), 0::numeric, 'con p = 0 no hay éxitos');
select is((select e ->> 'base' || '|' || (e ->> 'cumple') || '|' || (e ->> 'nivel')
             from app.alerta_evaluar_tasa(10, 4, 40, 1, 440, 4, (select c from app.alerta_configuracion c)) e), 'PROPIA|true|ALTA',
  '4 de 10 con 1 de 40 habitual: alerta ALTA frente a lo propio');
select is((select (e ->> 'cumple') from app.alerta_evaluar_tasa(10, 2, 40, 0, 440, 4, (select c from app.alerta_configuracion c)) e), 'false',
  '2 faltas no bastan aunque sean raras (piso de 3 eventos)');
select is((select e ->> 'base' || '|' || (e ->> 'cumple') || '|' || (e ->> 'nivel')
             from app.alerta_evaluar_tasa(8, 5, 0, 0, 440, 6, (select c from app.alerta_configuracion c)) e), 'AULA|true|ALTA',
  'sin línea base propia se compara con el aula');
select is((select (e ->> 'cumple_propia') || '|' || (e ->> 'cumple_aula') || '|' || (e ->> 'cumple')
             from app.alerta_evaluar_tasa(10, 3, 40, 8, 400, 20, (select c from app.alerta_configuracion c)) e), 'false|true|true',
  'quien falta 1 de 5 y sigue igual no cambia frente a sí mismo, pero sí frente a su aula');
select is((select (e ->> 'cumple') from app.alerta_evaluar_tasa(10, 6, 40, 8, 400, 20, (select c from app.alerta_configuracion c)) e), 'true',
  'y frente a sí mismo recién con 6 de 10');
select is((select (e ->> 'cumple_propia') || '|' || (e ->> 'cumple') from app.alerta_evaluar_tasa(10, 3, 20, 0, 400, 80, (select c from app.alerta_configuracion c)) e), 'false|false',
  'quien nunca faltó en un aula donde se falta mucho no alarma con 3 faltas: la contracción hacia el aula');

-- Primera ejecución --------------------------------------------------------------------------------------
select (select count(*) from app.outbox) as outbox_antes \gset
-- F18 (rama de demostración): estos datos también tienen patrones de día y de faltas juntas (p. ej.
-- Sube y Retirado faltan los mismos días). Aquí se apagan con su interruptor para probar solo F14;
-- los patrones se prueban en la 85.
update app.alerta_configuracion set patrones_activos = false;
select pg_temp.ejecutar() as r1 \gset
select is((:'r1'::jsonb) ->> 'estado', 'HECHA', 'la ejecución termina');
select is((:'r1'::jsonb) ->> 'estudiantes', '18', 'evaluó a los 18 estudiantes con asignación vigente');
select is((:'r1'::jsonb) ->> 'aulas', '2', 'y a las dos aulas');
select is((:'r1'::jsonb) ->> 'nuevas', '8', 'ocho alertas nuevas');
select is((:'r1'::jsonb) ->> 'altas', '7', 'siete de nivel ALTA');
select is((select count(*) from app.outbox)::int, :outbox_antes, 'la ejecución no escribe en el outbox (E-26)');
select is(pg_temp.n_alertas(:'est'), 0, 'el estable no tiene alertas');
select is(pg_temp.n_alertas(:'just'), 0, 'el justificado no tiene alertas (J no es falta)');
select is(pg_temp.n_alertas(:'susp'), 0, 'el suspendido no tiene alertas');
select is(pg_temp.n_alertas(:'k1') + pg_temp.n_alertas(:'k2') + pg_temp.n_alertas(:'k3') + pg_temp.n_alertas(:'k4'), 0, 'los de relleno tampoco');
select is(pg_temp.n_alertas(:'b1') + pg_temp.n_alertas(:'b2') + pg_temp.n_alertas(:'b3') + pg_temp.n_alertas(:'b4') + pg_temp.n_alertas(:'b5'), 0,
  'los días atípicos de 3.º B no producen alertas individuales');

select is((pg_temp.alerta('FALTAS', :'sube')).nivel, 'ALTA', 'Sube: alerta de faltas ALTA');
select is((pg_temp.alerta('FALTAS', :'sube')).desde, pg_temp.d(51), 'Sube: la ventana reciente empieza en D51');
select is((pg_temp.alerta('FALTAS', :'sube')).hasta, pg_temp.d(60), 'Sube: y termina en D60');
select is(((pg_temp.alerta('FALTAS', :'sube')).cifras -> 'reciente' ->> 'x') || '/' || ((pg_temp.alerta('FALTAS', :'sube')).cifras -> 'reciente' ->> 'n'),
  '4/10', 'Sube: 4 faltas de 10 recientes');
select is(((pg_temp.alerta('FALTAS', :'sube')).cifras -> 'propia' ->> 'x') || '/' || ((pg_temp.alerta('FALTAS', :'sube')).cifras -> 'propia' ->> 'n'),
  '1/40', 'Sube: 1 falta de 40 en su línea base');
select is((pg_temp.alerta('FALTAS', :'sube')).cifras ->> 'base', 'PROPIA', 'Sube: se comparó con su propia línea base');
select is(((pg_temp.alerta('FALTAS', :'sube')).cifras -> 'aula' ->> 'dias')::int, 40, 'Sube: la línea base del aula son 40 días');
select alike((pg_temp.alerta('FALTAS', :'sube')).explicacion, 'Faltó 4 de sus últimos 10 días evaluables (%', 'Sube: la explicación empieza por lo reciente');
select alike((pg_temp.alerta('FALTAS', :'sube')).explicacion, '%Lo habitual en este estudiante es 1 de cada 40 (1 de 40 días%', 'Sube: y dice lo habitual en él');
select alike((pg_temp.alerta('FALTAS', :'sube')).explicacion, '%Con su ritmo habitual, 4 faltas o más en 10 días pasarían por azar alrededor de 1 vez de cada %',
  'Sube: y cuántas veces pasaría por azar');
select is(pg_temp.n_alertas(:'sube', 'RACHA_FALTAS'), 0, 'Sube: sin racha (faltas no seguidas)');

select is((pg_temp.alerta('RACHA_FALTAS', :'racha')).nivel, 'MEDIA', 'Racha: racha de 3 (MEDIA)');
select is((pg_temp.alerta('RACHA_FALTAS', :'racha')).desde, pg_temp.d(58), 'Racha: empieza en D58');
select is((pg_temp.alerta('RACHA_FALTAS', :'racha')).hasta, pg_temp.d(60), 'Racha: termina en D60');
select is((pg_temp.alerta('RACHA_FALTAS', :'racha')).explicacion, 'Lleva 3 días evaluables seguidos con falta sin justificar ('
  || to_char(pg_temp.d(58), 'DD/MM') || ' a ' || to_char(pg_temp.d(60), 'DD/MM') || ').', 'Racha: explicación con las fechas');
select is((pg_temp.alerta('FALTAS', :'racha')).nivel, 'ALTA', 'Racha: tres faltas de quien nunca faltaba también son alerta de faltas');

select is((pg_temp.alerta('FALTAS', :'nuevo')).cifras ->> 'base', 'AULA', 'Nuevo: sin línea base propia se compara con el aula');
select is(((pg_temp.alerta('FALTAS', :'nuevo')).cifras -> 'reciente' ->> 'x') || '/' || ((pg_temp.alerta('FALTAS', :'nuevo')).cifras -> 'reciente' ->> 'n'),
  '5/8', 'Nuevo: 5 faltas de sus 8 días');
select alike((pg_temp.alerta('FALTAS', :'nuevo')).explicacion, '%Todavía no tiene línea base propia (0 días evaluables): se compara con su aula%',
  'Nuevo: la explicación lo dice');
select is(pg_temp.n_alertas(:'nuevo', 'RACHA_FALTAS'), 0, 'Nuevo: sin racha vigente (asistió en D59)');

select is((pg_temp.alerta('TARDANZAS', :'tarde')).nivel, 'ALTA', 'Tarde: alerta de tardanzas ALTA');
select is(((pg_temp.alerta('TARDANZAS', :'tarde')).cifras -> 'reciente' ->> 'x') || '/' || ((pg_temp.alerta('TARDANZAS', :'tarde')).cifras -> 'reciente' ->> 'n'),
  '5/10', 'Tarde: 5 tardanzas en 10 días asistidos');
select is(((pg_temp.alerta('TARDANZAS', :'tarde')).cifras -> 'propia' ->> 'x') || '/' || ((pg_temp.alerta('TARDANZAS', :'tarde')).cifras -> 'propia' ->> 'n'),
  '2/40', 'Tarde: 2 de 40 en su línea base');
select alike((pg_temp.alerta('TARDANZAS', :'tarde')).explicacion, 'Llegó tarde 5 de los 10 días que asistió (%', 'Tarde: explicación');
select is(pg_temp.n_alertas(:'tarde', 'FALTAS'), 0, 'Tarde: sin alerta de faltas');

select is((pg_temp.alerta('FALTAS', :'ret')).nivel, 'ALTA', 'Retirado: alerta de faltas antes del retiro');

select is((pg_temp.alerta_aula(:'a3b')).nivel, 'ALTA', '3.º B: caída del aula ALTA');
select is((pg_temp.alerta_aula(:'a3b')).cifras -> 'reciente' ->> 'media', '50.0', '3.º B: 50 % de faltas en promedio en los últimos 5 días');
select is((select count(*)::int from jsonb_array_elements((pg_temp.alerta_aula(:'a3b')).cifras -> 'reciente' -> 'detalle') d where (d ->> 'atipico')::boolean), 3,
  '3.º B: tres días atípicos en el detalle');
select alike((pg_temp.alerta_aula(:'a3b')).explicacion, 'En 3.º B faltó en promedio el 50.0 % de los estudiantes en sus últimos 5 días cerrados (%',
  '3.º B: explicación');
select alike((pg_temp.alerta_aula(:'a3b')).explicacion, '%Días atípicos: %', '3.º B: lista los días atípicos');
select isnt((pg_temp.alerta_aula(:'a3a')).id, null, '3.º A: cuatro estudiantes a la vez también mueven la tasa del aula');

select is((select count(*)::int from app.aviso_interno where destinatario_id = :'admin' and tipo = 'ALERTAS_ASISTENCIA'), 1, 'un aviso resumen al administrador');
select is((select count(*)::int from app.aviso_interno where destinatario_id = :'aux' and tipo = 'ALERTAS_ASISTENCIA'), 1, 'y uno al auxiliar');
select is((select count(*)::int from app.aviso_interno where destinatario_id = :'doc' and tipo = 'ALERTAS_ASISTENCIA'), 0, 'ninguno al docente');
select is((select titulo from app.aviso_interno where destinatario_id = :'aux' and tipo = 'ALERTAS_ASISTENCIA'),
  '8 alertas nuevas de asistencia por revisar (7 altas)', 'el aviso resume cuántas y cuántas altas');
select is((select estado || '|' || origen || '|' || estudiantes from app.alerta_ejecucion), 'HECHA|MANUAL|18', 'la ejecución quedó registrada');

-- Segunda ejecución: idempotente ---------------------------------------------------------------------------
select pg_temp.ejecutar() as r2 \gset
select is(((:'r2'::jsonb) ->> 'nuevas') || '|' || ((:'r2'::jsonb) ->> 'actualizadas') || '|' || ((:'r2'::jsonb) ->> 'caducadas'), '0|8|0',
  'repetir no abre otra: actualiza las ocho');
select is((select count(*)::int from app.alerta_asistencia where estado = 'ABIERTA'), 8, 'siguen abiertas las ocho');
select is((pg_temp.alerta('FALTAS', :'sube')).actualizaciones, 1, 'la de Sube cuenta una actualización');
select is((select count(*)::int from app.aviso_interno where tipo = 'ALERTAS_ASISTENCIA'), 2, 'sin nuevas no hay otro aviso');

-- Apagadas (N-207) -----------------------------------------------------------------------------------------
update app.alerta_configuracion set activa = false;
select pg_temp.ejecutar() as r3 \gset
select is((:'r3'::jsonb) ->> 'estado', 'OMITIDA', 'apagadas, la ejecución se omite');
select is((pg_temp.alerta('FALTAS', :'sube')).actualizaciones, 1, 'y no toca las alertas');
update app.alerta_configuracion set activa = true;

-- Retiro: la alerta caduca sin asignación (N-206) ------------------------------------------------------------
update app.asignacion_estudiante set vigencia = daterange(lower(vigencia), date '2025-11-28') where estudiante_id = :'ret';
select pg_temp.ejecutar() as r4 \gset
select is((:'r4'::jsonb) ->> 'estudiantes', '17', 'el retirado ya no se evalúa');
select is((pg_temp.alerta('FALTAS', :'ret', 'CADUCADA')).motivo_caducidad, 'SIN_ASIGNACION', 'su alerta caduca por falta de asignación');
select is(pg_temp.n_alertas(:'ret'), 1, 'y no se abre otra');

-- Revisión y silencio (N-206) --------------------------------------------------------------------------------
update app.alerta_asistencia set estado = 'REVISADA', cerrada_en = clock_timestamp(), cerrada_por = :'aux', nota = 'Hablé con la familia'
 where id = (pg_temp.alerta('FALTAS', :'sube')).id;
select pg_temp.ejecutar() as r5 \gset
select is((:'r5'::jsonb) ->> 'nuevas', '0', 'revisada, no se reabre mientras el periodo se superponga');
select is(pg_temp.n_alertas(:'sube', 'FALTAS'), 1, 'Sube sigue con una sola alerta de faltas');
update app.alerta_asistencia set desde = pg_temp.d(41), hasta = pg_temp.d(50) where id = (pg_temp.alerta('FALTAS', :'sube', 'REVISADA')).id;
select pg_temp.ejecutar() as r6 \gset
select is((:'r6'::jsonb) ->> 'nuevas', '1', 'cuando el periodo ya no se superpone, se abre otra');
select is((pg_temp.alerta('FALTAS', :'sube')).desde, pg_temp.d(51), 'la nueva alerta de Sube está abierta con su ventana');

-- Justificación posterior: caduca sola (N-206) --------------------------------------------------------------
select pg_temp.justificar(:'nuevo', array[pg_temp.d(54), pg_temp.d(56), pg_temp.d(57), pg_temp.d(58), pg_temp.d(60)], 'FALTA');
select pg_temp.ejecutar() as r7 \gset
select is((pg_temp.alerta('FALTAS', :'nuevo', 'CADUCADA')).motivo_caducidad, 'YA_NO_SE_CUMPLE', 'justificadas las faltas, la alerta caduca');
select is(pg_temp.n_alertas(:'nuevo'), 1, 'y no queda ninguna abierta de Nuevo');

-- Cierre deshecho: el día deja de contar -----------------------------------------------------------------------
update app.cierre_diario set deshecho_en = clock_timestamp(), deshecho_por = :'admin', motivo_deshacer = 'Prueba'
 where aula_id = :'a3a' and fecha = pg_temp.d(60);
select app.recalcular_estado_diario(s.estudiante_id, pg_temp.d(60)) from app.asignacion_estudiante s where s.aula_id = :'a3a' and s.vigencia @> pg_temp.d(60);
select pg_temp.ejecutar() as r8 \gset
select is((pg_temp.alerta('RACHA_FALTAS', :'racha', 'CADUCADA')).motivo_caducidad, 'YA_NO_SE_CUMPLE', 'sin D60, la racha de 3 ya no existe');
select is((pg_temp.alerta('FALTAS', :'sube')).desde, pg_temp.d(50), 'la ventana de Sube retrocede un día');
select is((pg_temp.alerta('FALTAS', :'sube')).hasta, pg_temp.d(59), 'y termina en D59');

-- Un fallo se registra y avisa sin dejar nada a medias ------------------------------------------------------
select (select count(*) from app.alerta_asistencia where estado = 'ABIERTA') as abiertas_antes \gset
create or replace function app.alerta_frase_azar(p_cola numeric) returns text language plpgsql immutable set search_path = '' as $$
begin raise exception 'Fallo simulado'; end; $$;
select pg_temp.ejecutar() as r9 \gset
select is((:'r9'::jsonb) ->> 'estado', 'FALLO', 'la ejecución informa el fallo');
select alike((:'r9'::jsonb) ->> 'error', '%Fallo simulado%', 'con su causa');
select is((select count(*)::int from app.alerta_ejecucion where estado = 'FALLO'), 1, 'queda registrada como fallida');
select is((select count(*)::int from app.aviso_interno where tipo = 'ALERTAS_FALLO' and destinatario_id = :'admin'), 1, 'avisa al administrador');
select is((select count(*)::int from app.aviso_interno where tipo = 'ALERTAS_FALLO' and destinatario_id = :'aux'), 0, 'no al auxiliar');
select is((select count(*) from app.alerta_asistencia where estado = 'ABIERTA')::int, :abiertas_antes, 'las alertas quedan como estaban');

select * from finish();
rollback;
