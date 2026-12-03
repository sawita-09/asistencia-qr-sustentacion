-- Patrones de asistencia (F18, §6.18, N-234 a N-236): día de la semana (P1) y faltan juntos (P3).
-- Datos sintéticos con patrones conocidos, en un año 2025 ficticio y con un instante fijo
-- (viernes 28-11-2025, 20:30 de Lima): 100 días lectivos cerrados = 20 semanas completas
-- (D1 = lunes 14-07-2025, D100 = viernes 28-11-2025), en 3.º A (13 estudiantes):
--   Lunes        falta 8 de 20 lunes y 1 miércoles               → DIA_FALTAS (lunes)
--   LunesJust    falta esos mismos 8 lunes, todos justificados    → nada (ni con Lunes)
--   Viernes      falta 8 viernes, uno de ellos un día atípico     → DIA_FALTAS (viernes, n = 19)
--   Pocos        falta 3 jueves y nada más                        → nada: podría ser azar (sin la
--                corrección por mirar los cinco días saldría: cola 0,008 frente a 0,04 corregida)
--   TardeMie     llega tarde 9 de 20 miércoles                     → DIA_TARDANZAS (miércoles)
--   Falton       10 faltas, 2 por cada día de la semana           → nada
--   ParA, ParB   faltan juntos 6 días y cada uno 1 vez solo        → FALTAN_JUNTOS (uno con otro)
--   ParC         6 faltas, solo 1 junto con ellos                  → nada
--   Relleno ×4   presentes (faltan el día atípico)
-- El viernes D50 es atípico (faltan 6 de 13): no cuenta para ningún patrón.
begin;
create extension if not exists pgtap with schema extensions;
\ir ../ayudantes/autenticacion.psql
select plan(63);

select pg_temp.crear_personal('admin@prueba.local', array['ADMIN']) as admin \gset
select pg_temp.crear_sesion(:'admin') as s_admin \gset
select pg_temp.crear_personal('aux@prueba.local', array['AUXILIAR']) as aux \gset
select pg_temp.crear_sesion(:'aux') as s_aux \gset
select pg_temp.crear_personal('tutor@prueba.local', array['DOCENTE']) as tutor \gset
select pg_temp.crear_sesion(:'tutor') as s_tutor \gset
select pg_temp.simular_jwt(:'admin', :'s_admin');

-- Calendario: 100 días de semana hasta el viernes 28-11-2025 -------------------------------------------
create table pg_temp.dias as
select row_number() over (order by x.d) as n, x.d::date as fecha
  from (select d from generate_series(date '2025-11-28' - 200, date '2025-11-28', interval '1 day') d
         where extract(isodow from d) <= 5 order by d desc limit 100) x;
create function pg_temp.d(p_n int) returns date language sql as $$ select fecha from pg_temp.dias where n = p_n; $$;
select is(pg_temp.d(1), date '2025-07-14', 'D1 es el lunes 14-07-2025');
select is(pg_temp.d(100), date '2025-11-28', 'D100 es el viernes 28-11-2025');

insert into app.anio_escolar (id, anio, inicio, fin, estado)
values ('a0000000-0000-0000-0000-000000002025', 2025, '2025-01-01', '2025-12-31', 'ACTIVO');
insert into app.aula (id, anio_id, grado, seccion)
values ('a0000000-0000-0000-0000-00000000003a', 'a0000000-0000-0000-0000-000000002025', 3, 'A');
-- El tutor de 3.º A (vigente también hoy, para la bandeja).
insert into app.asignacion_docente (cuenta_id, aula_id, tipo, vigencia, creada_por)
values (:'tutor', 'a0000000-0000-0000-0000-00000000003a', 'TUTORIA', daterange('2025-01-01', null), :'admin');

create function pg_temp.estudiante(p_apellidos text) returns uuid language plpgsql as $$
declare v_id uuid;
begin
  insert into app.estudiante (apellidos, nombres, fecha_nacimiento, creado_por)
  values (p_apellidos, 'Prueba', '2011-05-01', (select id from app.cuenta where tipo = 'PERSONAL' limit 1)) returning id into v_id;
  insert into app.asignacion_estudiante (estudiante_id, aula_id, anio_id, vigencia, origen, registrada_por)
  values (v_id, 'a0000000-0000-0000-0000-00000000003a', 'a0000000-0000-0000-0000-000000002025', daterange('2025-07-01', '2026-01-01'),
          'REGISTRO', (select id from app.cuenta where tipo = 'PERSONAL' limit 1));
  return v_id;
end; $$;
create function pg_temp.cerrar(p_fecha date, p_faltan uuid[], p_tarde uuid[]) returns void language plpgsql as $$
declare r record; v_actor uuid := (select id from app.cuenta where tipo = 'PERSONAL' limit 1);
begin
  for r in select s.estudiante_id, s.id as asignacion_id from app.asignacion_estudiante s
            where s.aula_id = 'a0000000-0000-0000-0000-00000000003a' and s.vigencia @> p_fecha loop
    if not (r.estudiante_id = any (p_faltan)) then
      insert into app.hecho_asistencia (estudiante_id, fecha, tipo, origen, clasificacion, actor_id, operation_id, asignacion_id, aula_id)
      values (r.estudiante_id, p_fecha, 'INGRESO', 'MANUAL', case when r.estudiante_id = any (p_tarde) then 'TARDANZA' else 'PUNTUAL' end,
              v_actor, gen_random_uuid(), r.asignacion_id, 'a0000000-0000-0000-0000-00000000003a');
    end if;
  end loop;
  insert into app.cierre_diario (aula_id, fecha, modalidad, responsable_id)
  values ('a0000000-0000-0000-0000-00000000003a', p_fecha, 'MANUAL', v_actor);
  for r in select s.estudiante_id from app.asignacion_estudiante s
            where s.aula_id = 'a0000000-0000-0000-0000-00000000003a' and s.vigencia @> p_fecha loop
    perform app.recalcular_estado_diario(r.estudiante_id, p_fecha);
  end loop;
end; $$;
create function pg_temp.justificar(p_estudiante uuid, p_fechas date[]) returns void language plpgsql as $$
declare v_id uuid; f date;
begin
  insert into app.justificacion (estudiante_id, alcance, referencia, creada_por)
  values (p_estudiante, 'FALTA', 'Constancia de terapia', (select id from app.cuenta where tipo = 'PERSONAL' limit 1)) returning id into v_id;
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
create function pg_temp.n_patrones(p_estudiante uuid) returns int language sql as $$
  select count(*)::int from app.alerta_asistencia
   where estudiante_id = p_estudiante and tipo in ('DIA_FALTAS', 'DIA_TARDANZAS', 'FALTAN_JUNTOS'); $$;

select pg_temp.estudiante('Lunes') as lunes \gset
select pg_temp.estudiante('LunesJust') as lunesj \gset
select pg_temp.estudiante('Viernes') as viernes \gset
select pg_temp.estudiante('Pocos') as pocos \gset
select pg_temp.estudiante('TardeMie') as tardemie \gset
select pg_temp.estudiante('Falton') as falton \gset
select pg_temp.estudiante('ParA') as para \gset
select pg_temp.estudiante('ParB') as parb \gset
select pg_temp.estudiante('ParC') as parc \gset
select pg_temp.estudiante('Relleno Uno') as k1 \gset
select pg_temp.estudiante('Relleno Dos') as k2 \gset
select pg_temp.estudiante('Relleno Tres') as k3 \gset
select pg_temp.estudiante('Relleno Cuatro') as k4 \gset

-- Historia (psql no sustituye variables dentro de un bloque DO: van por parámetros de sesión).
select set_config('prueba.lunes', :'lunes', false), set_config('prueba.lunesj', :'lunesj', false),
       set_config('prueba.viernes', :'viernes', false), set_config('prueba.pocos', :'pocos', false),
       set_config('prueba.tardemie', :'tardemie', false), set_config('prueba.falton', :'falton', false),
       set_config('prueba.para', :'para', false), set_config('prueba.parb', :'parb', false), set_config('prueba.parc', :'parc', false),
       set_config('prueba.k', concat_ws(',', :'k1', :'k2', :'k3', :'k4'), false);
do $$
declare n int; faltan uuid[]; tardes uuid[];
  lunes uuid := current_setting('prueba.lunes')::uuid; lunesj uuid := current_setting('prueba.lunesj')::uuid;
  viernes uuid := current_setting('prueba.viernes')::uuid; pocos uuid := current_setting('prueba.pocos')::uuid;
  tardemie uuid := current_setting('prueba.tardemie')::uuid; falton uuid := current_setting('prueba.falton')::uuid;
  para uuid := current_setting('prueba.para')::uuid; parb uuid := current_setting('prueba.parb')::uuid;
  parc uuid := current_setting('prueba.parc')::uuid; k uuid[] := string_to_array(current_setting('prueba.k'), ',')::uuid[];
begin
  for n in 1..100 loop
    faltan := '{}'; tardes := '{}';
    -- Lunes: n ≡ 1 (mód 5). Miércoles: n ≡ 3. Viernes: n ≡ 0.
    if n in (1, 11, 21, 31, 46, 56, 71, 86) then faltan := faltan || lunes || lunesj; end if;
    if n = 38 then faltan := faltan || lunes; end if;
    if n in (10, 20, 30, 50, 60, 75, 85, 95) then faltan := faltan || viernes; end if;
    if n in (14, 39, 64) then faltan := faltan || pocos; end if;
    if n in (3, 13, 23, 33, 43, 53, 63, 73, 83) then tardes := tardes || tardemie; end if;
    if n in (2, 9, 16, 23, 30, 37, 44, 51, 58, 65) then faltan := faltan || falton; end if;
    if n in (4, 17, 28, 41, 62, 73) then faltan := faltan || para || parb; end if;
    if n = 90 then faltan := faltan || para; end if;
    if n = 97 then faltan := faltan || parb; end if;
    if n in (4, 33, 47, 66, 81, 88) then faltan := faltan || parc; end if;
    if n = 50 then faltan := faltan || k || pocos; end if;  -- día atípico: 6 de 13
    perform pg_temp.cerrar(pg_temp.d(n), faltan, tardes);
  end loop;
end $$;
select pg_temp.justificar(:'lunesj', array(select pg_temp.d(n) from unnest(array[1, 11, 21, 31, 46, 56, 71, 86]) n));

-- Parámetros y tipos (N-236, N-234) ---------------------------------------------------------------------
select is((select (patron_ventana_dias, patron_minimo_dias, patron_umbral, juntos_minimo, juntos_proporcion, juntos_umbral,
                   patron_silencio_dias, patrones_activos)::text
             from app.alerta_configuracion), '(120,6,0.01,4,0.5,0.02,30,t)', 'parámetros de los patrones con sus valores iniciales');
select throws_ok($$update app.alerta_configuracion set juntos_proporcion = 0$$, '23514', null, 'la configuración rechaza valores inválidos');
select lives_ok($$insert into app.alerta_asistencia (tipo, anio_id, aula_id, estudiante_id, nivel, desde, hasta, explicacion)
                  values ('DIA_TARDANZAS', 'a0000000-0000-0000-0000-000000002025', 'a0000000-0000-0000-0000-00000000003a',
                          (select id from app.estudiante where apellidos = 'Relleno Uno'), 'MEDIA', '2025-11-01', '2025-11-02', 'x');
                  delete from app.alerta_asistencia where explicacion = 'x'$$, 'los tipos nuevos son válidos');
select throws_ok($$insert into app.alerta_asistencia (tipo, anio_id, aula_id, estudiante_id, nivel, desde, hasta, explicacion)
                   values ('OTRO', 'a0000000-0000-0000-0000-000000002025', 'a0000000-0000-0000-0000-00000000003a',
                           null, 'MEDIA', '2025-11-01', '2025-11-02', 'x')$$, '23514', null, 'un tipo desconocido no');

-- Ejecución ---------------------------------------------------------------------------------------------
-- Con el interruptor apagado (N-236) la ejecución corre, pero no calcula ningún patrón.
update app.alerta_configuracion set patrones_activos = false;
select pg_temp.ejecutar() as e0 \gset
select is((select count(*)::int from app.alerta_asistencia where tipo in ('DIA_FALTAS', 'DIA_TARDANZAS', 'FALTAN_JUNTOS')), 0,
  'con los patrones apagados no se calcula ninguno');
update app.alerta_configuracion set patrones_activos = true;
select pg_temp.ejecutar() as e1 \gset
select is((:'e1'::jsonb) ->> 'estado', 'HECHA', 'la ejecución termina');

-- P1: día de la semana
select is((pg_temp.alerta('DIA_FALTAS', :'lunes')).nivel, 'MEDIA', 'Lunes: patrón de faltas, nivel MEDIA');
select is(((pg_temp.alerta('DIA_FALTAS', :'lunes')).cifras -> 'dias' -> 0 ->> 'dia')::int, 1, 'Lunes: el día es el lunes');
select is((pg_temp.alerta('DIA_FALTAS', :'lunes')).cifras -> 'dias' -> 0 ->> 'n', '20', 'Lunes: 20 lunes evaluables');
select is((pg_temp.alerta('DIA_FALTAS', :'lunes')).cifras -> 'dias' -> 0 ->> 'x', '8', 'Lunes: 8 faltas');
select is((pg_temp.alerta('DIA_FALTAS', :'lunes')).cifras -> 'dias' -> 0 -> 'otros' ->> 'x', '1', 'Lunes: 1 falta los demás días');
select is((pg_temp.alerta('DIA_FALTAS', :'lunes')).cifras -> 'dias' -> 0 -> 'otros' ->> 'n', '79', 'Lunes: de 79 días (sin los lunes ni el viernes atípico)');
select is((pg_temp.alerta('DIA_FALTAS', :'lunes')).cifras -> 'dias' -> 0 -> 'aula' ->> 'x', '6',
  'Lunes: el resto del aula faltó 6 lunes (la pareja 2, Falton 2 y ParC 2; las justificadas no cuentan)');
select is((pg_temp.alerta('DIA_FALTAS', :'lunes')).cifras -> 'dias' -> 0 -> 'aula' ->> 'n', '240', 'Lunes: de 12 × 20 lunes');
select is(jsonb_array_length((pg_temp.alerta('DIA_FALTAS', :'lunes')).cifras -> 'dias' -> 0 -> 'fechas'), 8, 'Lunes: con las 8 fechas');
select is((pg_temp.alerta('DIA_FALTAS', :'lunes')).desde, pg_temp.d(1), 'Lunes: desde el primer lunes evaluable');
select is((pg_temp.alerta('DIA_FALTAS', :'lunes')).hasta, pg_temp.d(96), 'Lunes: hasta el último');
select ok((pg_temp.alerta('DIA_FALTAS', :'lunes')).explicacion like 'Faltó sin justificar 8 de 20 lunes evaluables (14/07–24/11); los demás días, 1 de cada 79 (1 de 79 días). En el resto de su aula, los lunes: %',
  'Lunes: explicación con cifras');
select ok((pg_temp.alerta('DIA_FALTAS', :'lunes')).explicacion like '%(ya contando que se revisan los cinco días de la semana).',
  'Lunes: la explicación dice que se corrigió por los cinco días');

select is((pg_temp.alerta('DIA_FALTAS', :'viernes')).cifras -> 'dias' -> 0 ->> 'n', '19', 'Viernes: el viernes atípico no cuenta (19)');
select is((pg_temp.alerta('DIA_FALTAS', :'viernes')).cifras -> 'dias' -> 0 ->> 'x', '7', 'Viernes: 7 faltas evaluables');
select is(((pg_temp.alerta('DIA_FALTAS', :'viernes')).cifras -> 'dias' -> 0 ->> 'dia')::int, 5, 'Viernes: el día es el viernes');

select is((pg_temp.alerta('DIA_TARDANZAS', :'tardemie')).cifras -> 'dias' -> 0 ->> 'x', '9', 'TardeMie: 9 tardanzas');
select is(((pg_temp.alerta('DIA_TARDANZAS', :'tardemie')).cifras -> 'dias' -> 0 ->> 'dia')::int, 3, 'TardeMie: los miércoles');
select ok((pg_temp.alerta('DIA_TARDANZAS', :'tardemie')).explicacion like 'Llegó tarde 9 de los 20 miércoles que asistió%',
  'TardeMie: explicación de tardanzas');

select is(pg_temp.n_patrones(:'lunesj'), 0, 'LunesJust: las faltas justificadas no forman patrón (ni con Lunes)');
select is(pg_temp.n_patrones(:'pocos'), 0, 'Pocos: 3 jueves podrían ser azar (corregido por los cinco días)');
select is(pg_temp.n_patrones(:'falton'), 0, 'Falton: faltas repartidas en la semana no son patrón');
select is(pg_temp.n_patrones(:'parc'), 0, 'ParC: una sola coincidencia no es patrón');
select is((select count(*)::int from app.alerta_asistencia where tipo in ('DIA_FALTAS', 'DIA_TARDANZAS', 'FALTAN_JUNTOS')
             and estudiante_id = any (array[:'k1', :'k2', :'k3', :'k4']::uuid[])), 0, 'los de relleno no tienen patrones');
select is((select count(*)::int from app.alerta_asistencia where tipo = 'DIA_FALTAS'), 2, 'solo dos patrones de día con faltas');
select is((select count(*)::int from app.alerta_asistencia where tipo = 'DIA_TARDANZAS'), 1, 'y uno de tardanzas');

-- P3: faltan juntos
select is((pg_temp.alerta('FALTAN_JUNTOS', :'para')).cifras -> 'companeros' -> 0 ->> 'estudiante_id', :'parb', 'ParA falta junto con ParB');
select is((pg_temp.alerta('FALTAN_JUNTOS', :'parb')).cifras -> 'companeros' -> 0 ->> 'estudiante_id', :'para', 'y ParB con ParA');
select is((pg_temp.alerta('FALTAN_JUNTOS', :'para')).cifras -> 'companeros' -> 0 ->> 'juntos', '6', '6 faltas el mismo día');
select is((pg_temp.alerta('FALTAN_JUNTOS', :'para')).cifras -> 'companeros' -> 0 ->> 'faltas_propias', '7', 'de 7 propias');
select is((pg_temp.alerta('FALTAN_JUNTOS', :'para')).cifras -> 'companeros' -> 0 ->> 'dias', '99', 'en 99 días evaluables (sin el atípico)');
select is((pg_temp.alerta('FALTAN_JUNTOS', :'para')).cifras ->> 'pares_aula', '78', 'corregido por los 78 pares del aula');
select is((pg_temp.alerta('FALTAN_JUNTOS', :'para')).desde, pg_temp.d(4), 'desde la primera falta juntos');
select is((pg_temp.alerta('FALTAN_JUNTOS', :'para')).hasta, pg_temp.d(73), 'hasta la última');
select ok((pg_temp.alerta('FALTAN_JUNTOS', :'para')).explicacion like
  'Faltó 6 veces el mismo día que otro estudiante de su aula: 6 de sus 7 faltas sin justificar (el otro estudiante tuvo 7) en 99 días evaluables; coincidieron entre el % y el %. Si faltaran sin relación, coincidirían unas 0,5 veces;%',
  'explicación sin nombres y con lo que daría el azar');
select is((select count(*)::int from app.alerta_asistencia where tipo = 'FALTAN_JUNTOS'), 2, 'solo la pareja');

-- Una segunda ejecución actualiza los patrones: el paso de caducar de F14 no los cierra.
select pg_temp.ejecutar() as e2 \gset
select is((:'e2'::jsonb) ->> 'nuevas', '0', 'la segunda ejecución no abre nada nuevo');
select is((pg_temp.alerta('DIA_FALTAS', :'lunes')).actualizaciones, 1, 'el patrón sigue abierto y se actualizó');
select is((select count(*)::int from app.alerta_asistencia where tipo in ('DIA_FALTAS', 'DIA_TARDANZAS', 'FALTAN_JUNTOS')
             and estado = 'CADUCADA'), 0, 'ningún patrón caducó');

-- Histéresis: un patrón abierto admite hasta el doble del umbral antes de caducar ------------------------
select ((pg_temp.alerta('DIA_FALTAS', :'viernes')).cifras -> 'dias' -> 0 ->> 'cola_ajustada')::numeric as cola_viernes \gset
select ok(:cola_viernes > 0, 'la cola de Viernes es medible');
update app.alerta_configuracion set patron_umbral = :cola_viernes * 0.7;
select pg_temp.ejecutar() as e3 \gset
select is((pg_temp.alerta('DIA_FALTAS', :'viernes')).estado, 'ABIERTA', 'con la cola entre el umbral y el doble, el patrón abierto sigue abierto');
select is((pg_temp.alerta('DIA_FALTAS', :'viernes')).actualizaciones, 2, '…y se actualizó');
update app.alerta_configuracion set patron_umbral = :cola_viernes * 0.4;
select pg_temp.ejecutar() as e4 \gset
select is((pg_temp.alerta('DIA_FALTAS', :'viernes', 'CADUCADA')).motivo_caducidad, 'YA_NO_SE_CUMPLE', 'por debajo de la mitad del umbral, caduca');
update app.alerta_configuracion set patron_umbral = 0.01;
select pg_temp.ejecutar() as e5 \gset
select is((pg_temp.alerta('DIA_FALTAS', :'viernes')).estado, 'ABIERTA', 'una caducada no silencia: vuelve a abrirse');

-- Silencio por plazo (N-238): revisado, no vuelve en 30 días; después sí, si se mantiene ------------------
select (pg_temp.alerta('DIA_FALTAS', :'lunes')).id as lunes_id \gset
select pg_temp.actuar_como(:'aux', :'s_aux');
select api.alerta_revisar(gen_random_uuid(), :'lunes_id', 'Conversado con la familia');
select pg_temp.actuar_como_postgres();
-- La RPC cierra con el reloj real; la prueba evalúa en un instante fijo de 2025: se fecha el cierre
-- respecto de ese instante (10 días antes, dentro del plazo; después, 31 días antes, fuera de él).
update app.alerta_asistencia set cerrada_en = timestamptz '2025-11-28 20:30:00-05' - interval '10 days' where id = :'lunes_id';
select pg_temp.ejecutar() as e6 \gset
select is(pg_temp.n_patrones(:'lunes'), 1, 'revisado hace menos de 30 días: silencio, no se abre otro');
update app.alerta_asistencia set cerrada_en = timestamptz '2025-11-28 20:30:00-05' - interval '31 days' where id = :'lunes_id';
select pg_temp.ejecutar() as e7 \gset
select is(pg_temp.n_patrones(:'lunes'), 2, 'pasado el plazo, el patrón que se mantiene vuelve a abrirse');
select is((pg_temp.alerta('DIA_FALTAS', :'lunes')).estado, 'ABIERTA', '…como una alerta nueva');

-- Cambio de sección (w33) con el último cierre todavía en 3.º A: el patrón lleva el aula vigente ----------
insert into app.aula (id, anio_id, grado, seccion)
values ('a0000000-0000-0000-0000-00000000003b', 'a0000000-0000-0000-0000-000000002025', 3, 'B');
update app.asignacion_estudiante set vigencia = daterange('2025-07-01', '2025-11-28') where estudiante_id = :'viernes';
insert into app.asignacion_estudiante (estudiante_id, aula_id, anio_id, vigencia, origen, registrada_por)
values (:'viernes', 'a0000000-0000-0000-0000-00000000003b', 'a0000000-0000-0000-0000-000000002025',
        daterange('2025-11-28', '2026-01-01'), 'REGISTRO', :'admin');
select pg_temp.ejecutar() as e8 \gset
select is((pg_temp.alerta('DIA_FALTAS', :'viernes')).aula_id, 'a0000000-0000-0000-0000-00000000003b'::uuid,
  'el patrón pasa al aula de la asignación vigente, aunque el último día cerrado sea del aula anterior');

-- Quién ve (N-235) ----------------------------------------------------------------------------------------
select id as juntos_id from app.alerta_asistencia where tipo = 'FALTAN_JUNTOS' and estudiante_id = :'para' \gset
select pg_temp.actuar_como(:'aux', :'s_aux');
select is(api.alertas_listar('ABIERTA', 'FALTAN_JUNTOS') ->> 'total', '2', 'el auxiliar ve «faltan juntos»');
select is(api.alertas_listar('ABIERTA', 'DIA_FALTAS') ->> 'total', '2', 'y filtra por los tipos nuevos');
select api.alerta_detalle(:'juntos_id') as det \gset
select is((:'det'::jsonb) -> 'companeros' -> 0 ->> 'apellidos', 'ParB', 'el detalle muestra al compañero');
select is((:'det'::jsonb) -> 'companeros' -> 0 ->> 'juntos', '6', 'con cuántas veces faltaron juntos');
select pg_temp.actuar_como(:'tutor', :'s_tutor');
select is(api.alertas_listar('ABIERTA', 'DIA_FALTAS') ->> 'total', '1', 'el tutor de 3.º A ve los patrones de día de su aula (Viernes ya está en 3.º B)');
select is(api.alertas_listar('ABIERTA', 'FALTAN_JUNTOS') ->> 'total', '0', 'pero no «faltan juntos»');
select throws_ok(format('select api.alerta_detalle(%L)', :'juntos_id'), 'PT404', null, 'ni su detalle (404)');

select * from finish();
rollback;
