-- =============================================================================
-- Predicción del riesgo de inasistencia (F19, B2): modelo, características y puntuación
-- Requisitos: RF-PRE-01 a 05 · Base Maestra §6.19 · N-239 a N-241 · ADR-20
-- Qué hace:   guarda el modelo entrenado en la PC con DATOS SIMULADOS (coeficientes de
--             una regresión logística sobre 9 características, con sus métricas), calcula
--             las características en SQL con la misma definición que
--             backend/scripts/riesgo_caracteristicas.py, puntúa cada noche a los
--             estudiantes evaluados (probabilidad de 3 o más faltas sin justificar en sus
--             próximos 20 días evaluables; riesgo ALTO, MEDIO o BAJO con sus 3 factores)
--             desde app.analisis_extra, y expone la lista y el riesgo de un estudiante
--             con el mismo ámbito que las alertas (administrador y auxiliar, todo; el
--             tutor, su aula). No abre alertas ni avisa a nadie: es una lista para mirar.
-- Solo demostración: esta rama no se fusiona ni se publica (N-237); la guarda del punto 0
--             hace fallar la migración en cualquier base con usuarios reales. La
--             predicción está APAGADA por defecto (prediccion_activa; D9).
-- Reversión:  volver a la versión de app.analisis_extra de 20261208100000, `drop function`
--             de las funciones nuevas, `drop table` de las dos tablas y `alter table …
--             drop column prediccion_activa`.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 0. Guarda (N-237): solo para la pila de demostración (como en 20261208100000).
-- -----------------------------------------------------------------------------
do $$
begin
  if exists (
    select 1 from auth.users u
     where u.email is not null
       and u.email not like '%@demo.local' and u.email not like '%@e2e.local' and u.email not like '%@prueba.local'
  ) then
    raise exception 'Migración 20261209100000 (predicción, F19): solo para la pila de demostración (N-237). '
      'Esta base tiene usuarios reales; no se aplica.';
  end if;
end $$;

-- -----------------------------------------------------------------------------
-- 1. Interruptor (D9): apagado por defecto; la demo lo enciende.
-- -----------------------------------------------------------------------------
alter table app.alerta_configuracion
  add column prediccion_activa boolean not null default false;
comment on column app.alerta_configuracion.prediccion_activa is
  'Predicción del riesgo (F19, N-241): apagada por defecto; solo la demostración la enciende.';

-- -----------------------------------------------------------------------------
-- 2. Modelo (N-240): coeficientes versionados con sus métricas y el origen de los datos.
-- -----------------------------------------------------------------------------
create table app.prediccion_modelo (
  id               uuid primary key default gen_random_uuid(),
  version          text not null unique,
  origen_datos     text not null,
  descripcion      text not null,
  entrenado_en     timestamptz not null,
  caracteristicas  text[] not null,
  medias           jsonb not null,
  coeficientes     jsonb not null,
  intercepto       numeric not null,
  umbral_alto      numeric not null,
  umbral_medio     numeric not null,
  metricas         jsonb not null default '{}'::jsonb,
  activo           boolean not null default false,
  creado_en        timestamptz not null default clock_timestamp(),
  constraint prediccion_modelo_origen_valido check (origen_datos in ('SIMULADOS', 'REALES')),
  constraint prediccion_modelo_umbrales_validos check (
    umbral_alto > umbral_medio and umbral_medio > 0 and umbral_alto < 1),
  constraint prediccion_modelo_coeficientes_completos check (
    coeficientes ?& caracteristicas and medias ?& caracteristicas)
);
comment on table app.prediccion_modelo is
  'Modelos de riesgo de inasistencia (F19, N-240): regresión logística sobre características crudas; uno activo.';
alter table app.prediccion_modelo enable row level security;
create unique index prediccion_modelo_un_activo on app.prediccion_modelo ((true)) where activo;

create table app.prediccion_estudiante (
  estudiante_id    uuid primary key references app.estudiante (id) on delete cascade,
  anio_id          uuid not null references app.anio_escolar (id) on delete cascade,
  aula_id          uuid not null references app.aula (id) on delete cascade,
  modelo_id        uuid not null references app.prediccion_modelo (id) on delete cascade,
  fecha            date not null,
  dias             integer not null,
  probabilidad     numeric not null,
  nivel            text not null,
  caracteristicas  jsonb not null,
  factores         jsonb not null,
  calculada_en     timestamptz not null,
  ejecucion_id     uuid references app.alerta_ejecucion (id) on delete set null,
  constraint prediccion_estudiante_nivel_valido check (nivel in ('ALTO', 'MEDIO', 'BAJO')),
  constraint prediccion_estudiante_probabilidad_valida check (probabilidad >= 0 and probabilidad <= 1),
  constraint prediccion_estudiante_dias_validos check (dias >= 40)
);
comment on table app.prediccion_estudiante is
  'Último riesgo estimado por estudiante (F19): probabilidad, nivel y los 3 factores que más pesan. No es una alerta.';
alter table app.prediccion_estudiante enable row level security;
create index prediccion_estudiante_por_nivel on app.prediccion_estudiante (anio_id, nivel, probabilidad desc);
create index prediccion_estudiante_por_aula on app.prediccion_estudiante (aula_id);

-- El modelo entrenado (backend/scripts/riesgo_modelo.json, generado por entrenar_riesgo.py).
insert into app.prediccion_modelo (version, origen_datos, descripcion, entrenado_en, caracteristicas, medias,
                                   coeficientes, intercepto, umbral_alto, umbral_medio, metricas, activo)
values (
  '1', 'SIMULADOS',
  'Regresión logística entrenada con asistencia SIMULADA (backend/scripts/simulacion_asistencia.py, 24 aulas, semilla 20261208); objetivo: 3 o más faltas sin justificar en los 20 días evaluables siguientes.',
  '2026-12-03T04:36:11',
  array['f10', 'f20', 'f40', 'tendencia', 'racha', 't20', 'dias_ultima', 'max_dia', 'tasa_aula']::text[],
  '{"f10": 0.5406, "f20": 1.0705, "f40": 2.0944, "tendencia": 0.0466, "racha": 0.0797, "t20": 1.4185, "dias_ultima": 17.9875, "max_dia": 1.2193, "tasa_aula": 0.0535}'::jsonb,
  '{"f10": 0.059991, "f20": 0.256981, "f40": 0.230792, "tendencia": -0.094369, "racha": 0.129706, "t20": -0.050997, "dias_ultima": -0.015724, "max_dia": 0.032954, "tasa_aula": -4.87765}'::jsonb,
  -2.741467, 0.4, 0.2,
  '{"entrenamiento": {"puntos": 9408, "positivos": 999, "hasta": "2026-08-31"}, "evaluacion": {"puntos": 6720, "positivos": 930, "prevalencia": 0.138, "desde": "2026-09-03", "hasta": "2026-11-06"}, "auc": 0.799, "por_umbral": [{"umbral": 0.2, "precision": 0.505, "exhaustividad": 0.448, "marcados": 826}, {"umbral": 0.3, "precision": 0.595, "exhaustividad": 0.306, "marcados": 479}, {"umbral": 0.4, "precision": 0.657, "exhaustividad": 0.198, "marcados": 280}, {"umbral": 0.5, "precision": 0.713, "exhaustividad": 0.128, "marcados": 167}, {"umbral": 0.6, "precision": 0.75, "exhaustividad": 0.081, "marcados": 100}], "umbral_alto": {"umbral": 0.4, "precision": 0.657, "exhaustividad": 0.198, "marcados": 280}, "umbral_medio": {"umbral": 0.2, "precision": 0.505, "exhaustividad": 0.448, "marcados": 826}, "regla_simple": {"precision": 0.348, "exhaustividad": 0.624, "marcados": 1668, "auc": 0.7178728619978828}, "calibracion": [{"desde": 0.0, "hasta": 0.2, "n": 5894, "prevista": 0.064, "observada": 0.087}, {"desde": 0.2, "hasta": 0.4, "n": 546, "prevista": 0.281, "observada": 0.427}, {"desde": 0.4, "hasta": 0.6, "n": 180, "prevista": 0.485, "observada": 0.606}, {"desde": 0.6, "hasta": 0.8, "n": 62, "prevista": 0.689, "observada": 0.677}, {"desde": 0.8, "hasta": 1.0, "n": 38, "prevista": 0.916, "observada": 0.868}]}'::jsonb,
  true);

-- -----------------------------------------------------------------------------
-- 3. Características (N-239): la misma definición que riesgo_caracteristicas.py, sobre
--    los días evaluables de F14 (sin días atípicos, de lunes a viernes). Ventanas en días
--    evaluables del propio estudiante; solo quien tiene 40 o más. «tasa_aula» = faltas del
--    resto del aula en sus últimos 20 días, por estudiante-día.
-- -----------------------------------------------------------------------------
create function app.riesgo_caracteristicas(p_anio_id uuid, p_hasta date)
returns table (
  estudiante_id uuid, aula_id uuid, fecha date, dias integer,
  f10 integer, f20 integer, f40 integer, tendencia integer, racha integer, t20 integer,
  dias_ultima integer, max_dia integer, tasa_aula numeric
)
language sql
stable
set search_path = ''
as $$
  with d as (
    select e.estudiante_id, e.aula_id, e.fecha, e.clasificacion,
           row_number() over (partition by e.estudiante_id order by e.fecha desc) as rn
      from app.alerta_dias_evaluables(p_anio_id, p_hasta) e
     where not e.atipico and extract(isodow from e.fecha) <= 5
  ),
  base as (
    select d.estudiante_id,
           count(*)::integer as n,
           max(d.fecha) as fecha,
           (array_agg(d.aula_id order by d.fecha desc))[1] as aula_id,
           count(*) filter (where d.rn <= 10 and d.clasificacion = 'FALTA')::integer as f10,
           count(*) filter (where d.rn <= 20 and d.clasificacion = 'FALTA')::integer as f20,
           count(*) filter (where d.rn <= 40 and d.clasificacion = 'FALTA')::integer as f40,
           (coalesce(min(d.rn) filter (where d.clasificacion <> 'FALTA'), count(*) + 1) - 1)::integer as racha,
           count(*) filter (where d.rn <= 20 and d.clasificacion = 'TARDANZA')::integer as t20,
           coalesce(min(d.rn) filter (where d.rn <= 40 and d.clasificacion = 'FALTA') - 1, 40)::integer as dias_ultima
      from d
     group by d.estudiante_id
    having count(*) >= 40
  ),
  por_dia as (
    select x.estudiante_id, max(x.c)::integer as max_dia
      from (select d.estudiante_id, extract(isodow from d.fecha) as dow, count(*) as c
              from d where d.rn <= 40 and d.clasificacion = 'FALTA'
             group by d.estudiante_id, extract(isodow from d.fecha)) x
     group by x.estudiante_id
  ),
  recientes as (
    select d.estudiante_id, d.aula_id, (d.clasificacion = 'FALTA') as falta from d where d.rn <= 20
  ),
  aula as (
    select r.aula_id, count(*) as n, count(*) filter (where r.falta) as f from recientes r group by r.aula_id
  ),
  propio as (
    select r.estudiante_id, count(*) as n, count(*) filter (where r.falta) as f from recientes r group by r.estudiante_id
  )
  select b.estudiante_id, b.aula_id, b.fecha, b.n, b.f10, b.f20, b.f40, b.f20 - (b.f40 - b.f20), b.racha, b.t20,
         b.dias_ultima, coalesce(pd.max_dia, 0),
         case when coalesce(a.n, 0) - p.n > 0 then round((a.f - p.f)::numeric / (a.n - p.n), 4) else 0 end
    from base b
    left join por_dia pd on pd.estudiante_id = b.estudiante_id
    join propio p on p.estudiante_id = b.estudiante_id
    left join aula a on a.aula_id = b.aula_id;
$$;
comment on function app.riesgo_caracteristicas(uuid, date) is
  'Características del riesgo de inasistencia (F19, N-239) al cierre de una fecha; igual que riesgo_caracteristicas.py.';

-- -----------------------------------------------------------------------------
-- 4. Evaluación (sin escribir): probabilidad, nivel y los 3 factores con el modelo activo.
--    Sirve también para mirar atrás («qué habría dicho el 30-10») en la demostración.
-- -----------------------------------------------------------------------------
create function app.riesgo_evaluar(p_anio_id uuid, p_hasta date)
returns table (
  estudiante_id uuid, aula_id uuid, fecha date, dias integer, probabilidad numeric, nivel text,
  caracteristicas jsonb, factores jsonb, modelo_id uuid
)
language sql
stable
set search_path = ''
as $$
  with m as (select * from app.prediccion_modelo where activo),
  x as (
    select c.*, jsonb_build_object(
      'f10', c.f10, 'f20', c.f20, 'f40', c.f40, 'tendencia', c.tendencia, 'racha', c.racha, 't20', c.t20,
      'dias_ultima', c.dias_ultima, 'max_dia', c.max_dia, 'tasa_aula', c.tasa_aula) as xs
      from app.riesgo_caracteristicas(p_anio_id, p_hasta) c
  ),
  z as (
    select x.*, m.id as modelo_id, m.umbral_alto, m.umbral_medio,
           m.intercepto + (select sum((m.coeficientes ->> k)::numeric * (x.xs ->> k)::numeric)
                             from unnest(m.caracteristicas) k) as z,
           (select jsonb_agg(jsonb_build_object('nombre', t.k, 'valor', t.v, 'peso', round(t.w, 3),
                                                'efecto', case when t.w > 0 then 'SUBE' else 'BAJA' end)
                             order by abs(t.w) desc)
              from (select k, (x.xs ->> k)::numeric as v,
                           (m.coeficientes ->> k)::numeric * ((x.xs ->> k)::numeric - (m.medias ->> k)::numeric) as w
                      from unnest(m.caracteristicas) k
                     order by abs((m.coeficientes ->> k)::numeric * ((x.xs ->> k)::numeric - (m.medias ->> k)::numeric)) desc
                     limit 3) t) as factores
      from x cross join m
  )
  select z.estudiante_id, z.aula_id, z.fecha, z.dias,
         round((1 / (1 + exp(-(z.z::double precision))))::numeric, 4) as probabilidad,
         case when 1 / (1 + exp(-(z.z::double precision))) >= z.umbral_alto then 'ALTO'
              when 1 / (1 + exp(-(z.z::double precision))) >= z.umbral_medio then 'MEDIO'
              else 'BAJO' end,
         z.xs, coalesce(z.factores, '[]'::jsonb), z.modelo_id
    from z;
$$;
comment on function app.riesgo_evaluar(uuid, date) is
  'Riesgo estimado de cada estudiante al cierre de una fecha con el modelo activo (F19). No escribe.';

-- -----------------------------------------------------------------------------
-- 5. Puntuación nocturna (N-241): guarda el último riesgo de los estudiantes evaluados hoy,
--    con el aula de su asignación vigente. Apagada o sin modelo activo, no hace nada.
-- -----------------------------------------------------------------------------
create function app.riesgo_puntuar(
  p_ejecucion_id uuid, p_instante timestamptz, p_anio_id uuid, p_hoy date,
  p_conf app.alerta_configuracion, p_evaluados uuid[]
)
returns integer
language plpgsql
set search_path = ''
as $$
declare
  v_n integer := 0;
begin
  if not p_conf.prediccion_activa or not exists (select 1 from app.prediccion_modelo where activo) then
    return 0;
  end if;
  delete from app.prediccion_estudiante pe
   where pe.anio_id = p_anio_id and not (pe.estudiante_id = any (p_evaluados));
  insert into app.prediccion_estudiante (estudiante_id, anio_id, aula_id, modelo_id, fecha, dias, probabilidad, nivel,
                                         caracteristicas, factores, calculada_en, ejecucion_id)
  select r.estudiante_id, p_anio_id, s.aula_id, r.modelo_id, r.fecha, r.dias, r.probabilidad, r.nivel,
         r.caracteristicas, r.factores, p_instante, p_ejecucion_id
    from app.riesgo_evaluar(p_anio_id, p_hoy) r
    join lateral (
      select s.aula_id
        from app.asignacion_estudiante s
        join app.aula x on x.id = s.aula_id
       where s.estudiante_id = r.estudiante_id and s.anio_id = p_anio_id and s.vigencia @> p_hoy and x.estado = 'ACTIVA'
       order by lower(s.vigencia) desc limit 1
    ) s on true
   where r.estudiante_id = any (p_evaluados)
  on conflict (estudiante_id) do update
     set anio_id = excluded.anio_id, aula_id = excluded.aula_id, modelo_id = excluded.modelo_id,
         fecha = excluded.fecha, dias = excluded.dias, probabilidad = excluded.probabilidad, nivel = excluded.nivel,
         caracteristicas = excluded.caracteristicas, factores = excluded.factores,
         calculada_en = excluded.calculada_en, ejecucion_id = excluded.ejecucion_id;
  get diagnostics v_n = row_count;
  return v_n;
end;
$$;
comment on function app.riesgo_puntuar(uuid, timestamptz, uuid, date, app.alerta_configuracion, uuid[]) is
  'Puntuación nocturna del riesgo (F19, N-241): guarda el último riesgo de los estudiantes evaluados.';

-- El punto de extensión de la ejecución nocturna (20261208100000) suma la puntuación.
create or replace function app.analisis_extra(
  p_ejecucion_id uuid, p_instante timestamptz, p_anio_id uuid, p_hoy date,
  p_conf app.alerta_configuracion, p_evaluados uuid[],
  out nuevas integer, out actualizadas integer
)
language plpgsql
set search_path = ''
as $$
begin
  select p.nuevas, p.actualizadas into nuevas, actualizadas
    from app.patrones_ejecutar(p_ejecucion_id, p_instante, p_anio_id, p_hoy, p_conf, p_evaluados) p;
  perform app.riesgo_puntuar(p_ejecucion_id, p_instante, p_anio_id, p_hoy, p_conf, p_evaluados);
end;
$$;
comment on function app.analisis_extra(uuid, timestamptz, uuid, date, app.alerta_configuracion, uuid[]) is
  'Punto de extensión de app.alertas_ejecutar: F18 patrones y F19 puntuación del riesgo.';

-- -----------------------------------------------------------------------------
-- 6. Consultas (RF-PRE-04): el mismo ámbito que las alertas (app.alerta_ambito).
-- -----------------------------------------------------------------------------
create function app.resumen_prediccion_modelo(p_id uuid)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object(
    'id', m.id, 'version', m.version, 'origen_datos', m.origen_datos, 'descripcion', m.descripcion,
    'entrenado_en', m.entrenado_en, 'caracteristicas', to_jsonb(m.caracteristicas),
    'umbral_alto', m.umbral_alto, 'umbral_medio', m.umbral_medio, 'metricas', m.metricas)
  from app.prediccion_modelo m where m.id = p_id;
$$;

create function app.resumen_prediccion(p_estudiante_id uuid)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object(
    'estudiante', jsonb_build_object('id', e.id, 'codigo', e.codigo, 'apellidos', e.apellidos, 'nombres', e.nombres),
    'aula', jsonb_build_object('id', x.id, 'nombre', app.nombre_aula(x.grado, x.seccion)),
    'probabilidad', p.probabilidad, 'nivel', p.nivel, 'fecha', p.fecha, 'dias', p.dias,
    'factores', p.factores, 'caracteristicas', p.caracteristicas, 'calculada_en', p.calculada_en)
  from app.prediccion_estudiante p
  join app.estudiante e on e.id = p.estudiante_id
  join app.aula x on x.id = p.aula_id
  where p.estudiante_id = p_estudiante_id;
$$;

create function api.riesgo_listar(p_incluir_bajo boolean default false, p_aula_id uuid default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor app.cuenta;
  v_ambito record;
begin
  v_actor := app.exigir_personal(array['ADMIN', 'AUXILIAR', 'DOCENTE'], false);
  v_ambito := app.alerta_ambito(v_actor);
  return (
    with visibles as (
      select p.*
        from app.prediccion_estudiante p
        join app.anio_escolar y on y.id = p.anio_id
       where y.estado = 'ACTIVO'
         and (v_ambito.todo or p.aula_id = any (coalesce(v_ambito.tutorias, '{}')))
         and (p_aula_id is null or p.aula_id = p_aula_id)
    ),
    filtradas as (
      select v.* from visibles v where coalesce(p_incluir_bajo, false) or v.nivel in ('ALTO', 'MEDIO')
    )
    select jsonb_build_object(
      'activa', (select c.prediccion_activa from app.alerta_configuracion c),
      'modelo', (select app.resumen_prediccion_modelo(m.id) from app.prediccion_modelo m where m.activo),
      'calculada_en', (select max(v.calculada_en) from visibles v),
      'evaluados', (select count(*) from visibles),
      'altos', (select count(*) from visibles v where v.nivel = 'ALTO'),
      'medios', (select count(*) from visibles v where v.nivel = 'MEDIO'),
      'total', (select count(*) from filtradas),
      'filas', coalesce((
        select jsonb_agg(app.resumen_prediccion(f.estudiante_id) order by f.probabilidad desc, f.estudiante_id)
          from (select * from filtradas order by probabilidad desc limit 500) f), '[]'::jsonb)));
end;
$$;
comment on function api.riesgo_listar(boolean, uuid) is
  'Riesgo estimado de inasistencia (F19, RF-PRE-04): alto y medio por defecto; el tutor solo su aula.';

create function api.riesgo_estudiante(p_estudiante_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor app.cuenta;
  v_ambito record;
  v_aula uuid;
begin
  v_actor := app.exigir_personal(array['ADMIN', 'AUXILIAR', 'DOCENTE'], false);
  v_ambito := app.alerta_ambito(v_actor);
  if not exists (select 1 from app.estudiante e where e.id = p_estudiante_id) then
    perform app.lanzar('estudiante_no_encontrado', 'El estudiante no existe.', 404);
  end if;
  if not v_ambito.todo then
    select p.aula_id into v_aula from app.prediccion_estudiante p where p.estudiante_id = p_estudiante_id;
    if v_aula is null then
      v_aula := (app.aula_vigente_estudiante(p_estudiante_id)).id;
    end if;
    if v_aula is null or not (v_aula = any (coalesce(v_ambito.tutorias, '{}'))) then
      perform app.lanzar('estudiante_no_encontrado', 'El estudiante no existe.', 404);
    end if;
  end if;
  return jsonb_build_object(
    'activa', (select c.prediccion_activa from app.alerta_configuracion c),
    'modelo', (select app.resumen_prediccion_modelo(m.id) from app.prediccion_modelo m where m.activo),
    'prediccion', app.resumen_prediccion(p_estudiante_id));
end;
$$;
comment on function api.riesgo_estudiante(uuid) is
  'Riesgo estimado de un estudiante para su ficha (F19); null si no tiene 40 días evaluables o la predicción está apagada.';

-- -----------------------------------------------------------------------------
-- 7. Privilegios.
-- -----------------------------------------------------------------------------
revoke all on function app.riesgo_caracteristicas(uuid, date) from public, anon, authenticated, service_role;
revoke all on function app.riesgo_evaluar(uuid, date) from public, anon, authenticated, service_role;
revoke all on function app.riesgo_puntuar(uuid, timestamptz, uuid, date, app.alerta_configuracion, uuid[])
  from public, anon, authenticated, service_role;
revoke all on function app.resumen_prediccion_modelo(uuid) from public, anon, authenticated, service_role;
revoke all on function app.resumen_prediccion(uuid) from public, anon, authenticated, service_role;
revoke all on function api.riesgo_listar(boolean, uuid) from public, anon, authenticated, service_role;
revoke all on function api.riesgo_estudiante(uuid) from public, anon, authenticated, service_role;
grant execute on function api.riesgo_listar(boolean, uuid) to authenticated;
grant execute on function api.riesgo_estudiante(uuid) to authenticated;
