-- Predicción del riesgo de inasistencia (F19, §6.19, N-239 a N-241, ADR-20).
-- Datos sintéticos en el año 2025 ficticio con instante fijo (viernes 28-11-2025, 20:30 de Lima):
-- 60 días lectivos cerrados (D1 = 05-09-2025, D60 = 28-11-2025) en 3.º A (7 estudiantes):
--   Riesgo       faltas en D22, D31, D45, D55, D59 y D60; tardanza en D53 → f10 3, f20 4, f40 6,
--                tendencia 2, racha 2, t20 1, última 0, max_dia 3 (viernes 45, 55 y 60). El resto de
--                su aula (6 estudiantes, Nuevo incluido) faltó 2 de 120 estudiante-días: 0,0167
--   Estable      siempre presente
--   RellenoUno   faltas en D50 y D58 (para la tasa del aula de los demás)
--   Relleno 2-4  siempre presentes
--   Nuevo        llega en D30 (31 días evaluables): sin predicción
-- Y 3.º B con un estudiante presente, para el ámbito del tutor.
begin;
create extension if not exists pgtap with schema extensions;
\ir ../ayudantes/autenticacion.psql
\ir ../ayudantes/alertas_datos.psql
select plan(44);

select pg_temp.crear_personal('admin@prueba.local', array['ADMIN']) as admin \gset
select pg_temp.crear_sesion(:'admin') as s_admin \gset
select pg_temp.crear_personal('aux@prueba.local', array['AUXILIAR']) as aux \gset
select pg_temp.crear_sesion(:'aux') as s_aux \gset
select pg_temp.crear_personal('tutor@prueba.local', array['DOCENTE']) as tutor \gset
select pg_temp.crear_sesion(:'tutor') as s_tutor \gset
select pg_temp.crear_personal('curso@prueba.local', array['DOCENTE']) as curso \gset
select pg_temp.crear_sesion(:'curso') as s_curso \gset
select pg_temp.crear_usuario('familia@prueba.local') as fam \gset
insert into app.cuenta (id, tipo, nombres, apellidos) values (:'fam', 'FAMILIA', 'Rosa', 'Prueba');
select pg_temp.crear_sesion(:'fam') as s_fam \gset
select pg_temp.simular_jwt(:'admin', :'s_admin');

create table pg_temp.dias as
select row_number() over (order by x.d) as n, x.d::date as fecha
  from (select d from generate_series(date '2025-11-28' - 120, date '2025-11-28', interval '1 day') d
         where extract(isodow from d) <= 5 order by d desc limit 60) x;
select is(pg_temp.d(60), date '2025-11-28', 'D60 es el viernes 28-11-2025');

insert into app.anio_escolar (id, anio, inicio, fin, estado)
values ('a0000000-0000-0000-0000-000000002025', 2025, '2025-01-01', '2025-12-31', 'ACTIVO');
insert into app.aula (id, anio_id, grado, seccion) values
  ('a0000000-0000-0000-0000-00000000003a', 'a0000000-0000-0000-0000-000000002025', 3, 'A'),
  ('a0000000-0000-0000-0000-00000000003b', 'a0000000-0000-0000-0000-000000002025', 3, 'B');
insert into app.asignacion_docente (cuenta_id, aula_id, tipo, vigencia, creada_por) values
  (:'tutor', 'a0000000-0000-0000-0000-00000000003b', 'TUTORIA', daterange('2025-01-01', null), :'admin'),
  (:'curso', 'a0000000-0000-0000-0000-00000000003a', 'CURSO', daterange('2025-01-01', null), :'admin');

select pg_temp.estudiante('Riesgo', 'a0000000-0000-0000-0000-00000000003a', pg_temp.d(1)) as riesgo \gset
select pg_temp.estudiante('Estable', 'a0000000-0000-0000-0000-00000000003a', pg_temp.d(1)) as estable \gset
select pg_temp.estudiante('RellenoUno', 'a0000000-0000-0000-0000-00000000003a', pg_temp.d(1)) as k1 \gset
select pg_temp.estudiante('RellenoDos', 'a0000000-0000-0000-0000-00000000003a', pg_temp.d(1)) as k2 \gset
select pg_temp.estudiante('RellenoTres', 'a0000000-0000-0000-0000-00000000003a', pg_temp.d(1)) as k3 \gset
select pg_temp.estudiante('RellenoCuatro', 'a0000000-0000-0000-0000-00000000003a', pg_temp.d(1)) as k4 \gset
select pg_temp.estudiante('Nuevo', 'a0000000-0000-0000-0000-00000000003a', pg_temp.d(30)) as nuevo \gset
select pg_temp.estudiante('BeUno', 'a0000000-0000-0000-0000-00000000003b', pg_temp.d(1)) as b1 \gset

select set_config('prueba.riesgo', :'riesgo', false), set_config('prueba.k1', :'k1', false);
do $$
declare n int; faltan uuid[]; tardes uuid[];
  riesgo uuid := current_setting('prueba.riesgo')::uuid; k1 uuid := current_setting('prueba.k1')::uuid;
begin
  for n in 1..60 loop
    faltan := '{}'; tardes := '{}';
    if n in (22, 31, 45, 55, 59, 60) then faltan := faltan || riesgo; end if;
    if n = 53 then tardes := tardes || riesgo; end if;
    if n in (50, 58) then faltan := faltan || k1; end if;
    perform pg_temp.cerrar('a0000000-0000-0000-0000-00000000003a', pg_temp.d(n), faltan, tardes);
    perform pg_temp.cerrar('a0000000-0000-0000-0000-00000000003b', pg_temp.d(n), '{}', '{}');
  end loop;
end $$;

-- Modelo guardado ---------------------------------------------------------------------------------------
select is((select count(*)::int from app.prediccion_modelo where activo), 1, 'hay un modelo activo');
select is((select origen_datos from app.prediccion_modelo where activo), 'SIMULADOS', 'entrenado con datos simulados');
select is((select cardinality(caracteristicas) from app.prediccion_modelo where activo), 9, 'con las 9 características');
select throws_ok($$insert into app.prediccion_modelo (version, origen_datos, descripcion, entrenado_en, caracteristicas, medias,
                    coeficientes, intercepto, umbral_alto, umbral_medio, activo)
                  values ('x', 'SIMULADOS', 'x', now(), array['f10'], '{"f10": 0}', '{"f10": 0}', 0, 0.4, 0.2, true)$$,
  '23505', null, 'solo puede haber un modelo activo');
select throws_ok($$insert into app.prediccion_modelo (version, origen_datos, descripcion, entrenado_en, caracteristicas, medias,
                    coeficientes, intercepto, umbral_alto, umbral_medio)
                  values ('y', 'SIMULADOS', 'y', now(), array['f10', 'f20'], '{"f10": 0}', '{"f10": 0, "f20": 1}', 0, 0.4, 0.2)$$,
  '23514', null, 'cada característica necesita coeficiente y media');
select is((select prediccion_activa from app.alerta_configuracion), false, 'la predicción está apagada por defecto (D9)');

-- Características (N-239) ----------------------------------------------------------------------------------
select * into temp riesgo_x from app.riesgo_caracteristicas('a0000000-0000-0000-0000-000000002025', date '2025-11-28') where estudiante_id = :'riesgo';
select is((select (f10, f20, f40, tendencia, racha, t20, dias_ultima, max_dia)::text from riesgo_x),
  '(3,4,6,2,2,1,0,3)', 'Riesgo: f10, f20, f40, tendencia, racha, t20, días desde la última y día concentrado');
select is((select tasa_aula from riesgo_x), 0.0167, 'Riesgo: el resto del aula faltó 2 de 120 estudiante-días (Nuevo cuenta en el aula)');
select is((select dias from riesgo_x), 60, 'Riesgo: 60 días evaluables');
select is((select (f40, racha, dias_ultima, max_dia, tasa_aula)::text from app.riesgo_caracteristicas('a0000000-0000-0000-0000-000000002025', date '2025-11-28')
            where estudiante_id = :'estable'), '(0,0,40,0,0.0500)', 'Estable: sin faltas; su aula, 6 de 120');
select is((select count(*)::int from app.riesgo_caracteristicas('a0000000-0000-0000-0000-000000002025', date '2025-11-28')
            where estudiante_id = :'nuevo'), 0, 'Nuevo: con 31 días no se calcula');
select is((select count(*)::int from app.riesgo_caracteristicas('a0000000-0000-0000-0000-000000002025', date '2025-11-28')), 7,
  'siete estudiantes con 40 días o más (seis de 3.º A y uno de 3.º B)');
-- Mirar atrás: al cierre de D40 Riesgo solo llevaba 2 faltas.
select is((select (f20, f40, racha)::text from app.riesgo_caracteristicas('a0000000-0000-0000-0000-000000002025', pg_temp.d(40))
            where estudiante_id = :'riesgo'), '(2,2,0)', 'al cierre de D40 las cifras son las de entonces');

-- Evaluación y niveles -------------------------------------------------------------------------------------
select * into temp riesgo_ev from app.riesgo_evaluar('a0000000-0000-0000-0000-000000002025', date '2025-11-28');
select is((select probabilidad from riesgo_ev where estudiante_id = :'riesgo'), 0.4721, 'Riesgo: probabilidad con la fórmula logística (igual que Python: 0,4721)');
select is((select nivel from riesgo_ev where estudiante_id = :'riesgo'), 'ALTO', 'Riesgo: nivel ALTO (≥ 0,4)');
select is((select probabilidad from riesgo_ev where estudiante_id = :'estable'), 0.0262, 'Estable: probabilidad baja (Python: 0,0262)');
select is((select nivel from riesgo_ev where estudiante_id = :'estable'), 'BAJO', 'Estable: nivel BAJO');
select is((select jsonb_array_length(factores) from riesgo_ev where estudiante_id = :'riesgo'), 3, 'tres factores');
select is((select factores -> 0 ->> 'nombre' from riesgo_ev where estudiante_id = :'riesgo'), 'f40', 'el que más pesa: faltas en 40 días');
select is((select factores -> 0 ->> 'efecto' from riesgo_ev where estudiante_id = :'riesgo'), 'SUBE', '…y sube el riesgo');
select is((select factores -> 1 ->> 'nombre' from riesgo_ev where estudiante_id = :'riesgo'), 'f20', 'segundo: faltas en 20 días');

-- Puntuación nocturna (N-241) ------------------------------------------------------------------------------
create function pg_temp.ejecutar() returns jsonb language sql as $$
  select app.alertas_ejecutar('2025-11-28 20:30:00-05'::timestamptz, 'MANUAL', null); $$;
-- Los patrones de F18 se apagan: aquí se prueba solo la predicción (los de Riesgo se prueban en la 85).
update app.alerta_configuracion set patrones_activos = false;
select pg_temp.ejecutar() as e0 \gset
select is((:'e0'::jsonb) ->> 'estado', 'HECHA', 'la ejecución termina');
select is((select count(*)::int from app.prediccion_estudiante), 0, 'apagada, no puntúa a nadie');
update app.alerta_configuracion set prediccion_activa = true;
select pg_temp.ejecutar() as e1 \gset
select is((select count(*)::int from app.prediccion_estudiante), 7, 'encendida, puntúa a los siete con 40 días');
select is((select nivel from app.prediccion_estudiante where estudiante_id = :'riesgo'), 'ALTO', 'Riesgo queda ALTO');
select is((select fecha from app.prediccion_estudiante where estudiante_id = :'riesgo'), date '2025-11-28', 'al cierre del último día evaluable');
select is((select ejecucion_id from app.prediccion_estudiante where estudiante_id = :'riesgo'), ((:'e1'::jsonb) ->> 'ejecucion_id')::uuid,
  'con la ejecución que la calculó');
select is((select count(*)::int from app.alerta_asistencia where estudiante_id = :'riesgo' and tipo not in ('FALTAS', 'TARDANZAS', 'RACHA_FALTAS')),
  0, 'la predicción no abre alertas');
-- Se vuelve a calcular (sin duplicar) y quien deja el año desaparece de la lista.
select pg_temp.ejecutar() as e2 \gset
select is((select count(*)::int from app.prediccion_estudiante), 7, 'repetir no duplica');
update app.asignacion_estudiante set vigencia = daterange(lower(vigencia), '2025-11-20') where estudiante_id = :'k4';
select pg_temp.ejecutar() as e3 \gset
select is((select count(*)::int from app.prediccion_estudiante where estudiante_id = :'k4'), 0, 'quien ya no tiene asignación sale de la lista');

-- Quién ve (RF-PRE-04) ------------------------------------------------------------------------------------
select metricas ->> 'auc' as auc_modelo from app.prediccion_modelo where activo \gset
select pg_temp.actuar_como(:'aux', :'s_aux');
select api.riesgo_listar() as l1 \gset
select is((:'l1'::jsonb) ->> 'total', '1', 'el auxiliar ve la lista: solo Riesgo está en alto o medio');
select is((:'l1'::jsonb) ->> 'evaluados', '6', 'seis evaluados');
select is((:'l1'::jsonb) -> 'filas' -> 0 -> 'estudiante' ->> 'apellidos', 'Riesgo', 'con el nombre del estudiante');
select is((:'l1'::jsonb) -> 'filas' -> 0 -> 'aula' ->> 'nombre', '3.º A', 'y su aula');
select is((:'l1'::jsonb) -> 'modelo' ->> 'origen_datos', 'SIMULADOS', 'la lista dice que el modelo se entrenó con datos simulados');
select is((:'l1'::jsonb) -> 'modelo' -> 'metricas' ->> 'auc', :'auc_modelo', 'con sus métricas');
select is(api.riesgo_listar(true) ->> 'total', '6', 'con los bajos, todos los evaluados');
select is(api.riesgo_estudiante(:'estable') -> 'prediccion' ->> 'nivel', 'BAJO', 'el riesgo de un estudiante para su ficha');
select is((api.riesgo_estudiante(:'nuevo') -> 'prediccion')::text, 'null', 'sin 40 días no hay predicción (null)');
select pg_temp.actuar_como(:'tutor', :'s_tutor');
select is(api.riesgo_listar(true) ->> 'total', '1', 'el tutor de 3.º B solo ve a los suyos');
select throws_ok(format('select api.riesgo_estudiante(%L)', :'riesgo'), 'PT404', null, 'y no el de un estudiante de otra aula');
select pg_temp.actuar_como(:'curso', :'s_curso');
select throws_ok('select api.riesgo_listar()', 'PT403', null, 'el docente de curso no ve la lista');
select pg_temp.actuar_como(:'fam', :'s_fam');
select throws_ok('select api.riesgo_listar()', 'PT403', null, 'la familia tampoco');

select * from finish();
rollback;
