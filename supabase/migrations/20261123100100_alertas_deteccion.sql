-- =============================================================================
-- Alertas tempranas de asistencia: detección (F14, B1)
-- Requisitos: RF-ALE-01 a 03, 06 · Base Maestra §6.16 y §9.6 · N-203, N-204, N-206, N-207 · ADR-17
-- Qué hace:   calcula los días evaluables (N-203), la cola binomial exacta y la
--             evaluación de tasas con línea base propia contraída hacia el aula
--             (N-204), la explicación con cifras, y la ejecución completa que abre,
--             actualiza y caduca alertas (N-206), avisa a la campana y queda
--             registrada (N-207). Tarea diaria de pg_cron a las 20:30 de Lima.
-- Reversión:  `cron.unschedule('asistencia-qr-alertas')` y `drop function` de las
--             funciones de este archivo. Las alertas ya creadas se conservan.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Cola binomial exacta: P(X >= k) con X ~ Binomial(n, p). Para n pequeño
--    (ventanas de hasta unas decenas de días) se suma término a término.
-- -----------------------------------------------------------------------------
create function app.binomial_cola(p_n integer, p_k integer, p_p numeric)
returns numeric
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_p numeric := least(greatest(p_p, 0), 1);
  v_comb numeric := 1;
  v_suma numeric := 0;
begin
  if p_n is null or p_k is null or p_p is null or p_n < 0 then
    return null;
  end if;
  if p_k <= 0 then
    return 1;
  end if;
  if p_k > p_n then
    return 0;
  end if;
  for i in 1..p_n loop
    v_comb := v_comb * (p_n - i + 1) / i;
    if i >= p_k then
      v_suma := v_suma + v_comb * power(v_p, i) * power(1 - v_p, p_n - i);
    end if;
  end loop;
  return least(round(v_suma, 10), 1);
end;
$$;
comment on function app.binomial_cola(integer, integer, numeric) is
  'Probabilidad de k o más éxitos en n ensayos con probabilidad p (N-204).';

-- -----------------------------------------------------------------------------
-- 2. Días evaluables de un año (N-203): lectivo, con cierre diario vigente, con fila
--    en el estado diario y sin suspensión aplicable. Cada fila lleva la marca de
--    «día atípico del aula» (faltó el 40 % o más de un aula de al menos 5).
-- -----------------------------------------------------------------------------
create function app.alerta_dias_evaluables(p_anio_id uuid, p_hasta date)
returns table (estudiante_id uuid, aula_id uuid, fecha date, clasificacion text, atipico boolean)
language sql
stable
set search_path = ''
as $$
  with conf as (select aula_minimo_estudiantes, aula_dia_atipico_pct from app.alerta_configuracion),
  cierres as (
    select c.aula_id, c.fecha
      from app.cierre_diario c
      join app.aula x on x.id = c.aula_id
     where x.anio_id = p_anio_id and c.deshecho_en is null and c.fecha <= p_hasta
       and (select d.lectivo from app.dia_escolar(c.aula_id, c.fecha) d)
  ),
  estados as (
    select e.estudiante_id, e.aula_id, e.fecha, e.clasificacion_final
      from app.estado_diario e
      join cierres c on c.aula_id = e.aula_id and c.fecha = e.fecha
     where app.suspension_aplicable(e.estudiante_id, e.fecha) is null
  ),
  dias as (
    select s.aula_id, s.fecha, count(*) as n, count(*) filter (where s.clasificacion_final = 'FALTA') as faltas
      from estados s
     group by s.aula_id, s.fecha
  )
  select s.estudiante_id, s.aula_id, s.fecha, s.clasificacion_final,
         (d.n >= conf.aula_minimo_estudiantes and 100.0 * d.faltas / d.n >= conf.aula_dia_atipico_pct) as atipico
    from estados s
    join dias d on d.aula_id = s.aula_id and d.fecha = s.fecha
    cross join conf;
$$;
comment on function app.alerta_dias_evaluables(uuid, date) is
  'Días evaluables por estudiante de un año hasta una fecha, con la marca de día atípico del aula (N-203).';

-- Agregado por aula y día (para la línea base del aula y la alerta del aula).
create function app.alerta_aula_dias(p_anio_id uuid, p_hasta date)
returns table (aula_id uuid, fecha date, atipico boolean, n bigint, faltas bigint, asistidos bigint, tardanzas bigint)
language sql
stable
set search_path = ''
as $$
  select d.aula_id, d.fecha, bool_or(d.atipico), count(*),
         count(*) filter (where d.clasificacion = 'FALTA'),
         count(*) filter (where d.clasificacion in ('PUNTUAL', 'TARDANZA', 'TARDANZA_JUSTIFICADA')),
         count(*) filter (where d.clasificacion = 'TARDANZA')
    from app.alerta_dias_evaluables(p_anio_id, p_hasta) d
   group by d.aula_id, d.fecha;
$$;

-- -----------------------------------------------------------------------------
-- 3. Evaluación de una tasa (N-204): línea base propia con contracción hacia el
--    aula (o la del aula si no hay propia), piso de p, prueba binomial exacta frente
--    a lo habitual en el estudiante y frente a su aula, pisos de eventos y factor.
-- -----------------------------------------------------------------------------
create function app.alerta_evaluar_tasa(
  p_n_r integer, p_x_r integer, p_n_b integer, p_x_b integer, p_n_a integer, p_x_a integer,
  p_conf app.alerta_configuracion
)
returns jsonb
language plpgsql
stable
set search_path = ''
as $$
declare
  v_p_aula numeric := case when p_n_a > 0 then p_x_a::numeric / p_n_a else 0 end;
  v_p_aula_piso numeric;
  v_base text;
  v_p numeric;
  v_tasa numeric := case when p_n_r > 0 then p_x_r::numeric / p_n_r else 0 end;
  v_cola_propia numeric;
  v_cola_aula numeric;
  v_cumple_propia boolean;
  v_cumple_aula boolean;
  v_cola numeric;
begin
  if p_n_b >= p_conf.minimo_base_propia then
    v_base := 'PROPIA';
    v_p := (p_x_b + p_conf.pseudo_dias * v_p_aula) / (p_n_b + p_conf.pseudo_dias);
  else
    v_base := 'AULA';
    v_p := v_p_aula;
  end if;
  v_p := greatest(v_p, p_conf.probabilidad_minima);
  v_p_aula_piso := greatest(v_p_aula, p_conf.probabilidad_minima);
  v_cola_propia := app.binomial_cola(p_n_r, p_x_r, v_p);
  v_cola_aula := app.binomial_cola(p_n_r, p_x_r, v_p_aula_piso);
  v_cumple_propia := p_n_r >= p_conf.ventana_reciente_minima and p_x_r >= p_conf.minimo_eventos
    and v_cola_propia <= p_conf.umbral_probabilidad and v_tasa >= p_conf.factor_minimo * v_p;
  v_cumple_aula := p_n_r >= p_conf.ventana_reciente_minima and p_x_r >= p_conf.minimo_eventos
    and v_cola_aula <= p_conf.umbral_probabilidad and v_tasa >= p_conf.factor_minimo * v_p_aula_piso;
  v_cola := least(case when v_cumple_propia then v_cola_propia end, case when v_cumple_aula then v_cola_aula end);
  return jsonb_build_object(
    'cumple', v_cumple_propia or v_cumple_aula,
    'cumple_propia', v_cumple_propia,
    'cumple_aula', v_cumple_aula,
    'base', v_base,
    'p', round(v_p, 4),
    'p_aula', round(v_p_aula, 4),
    'tasa', round(v_tasa, 4),
    'cola_propia', v_cola_propia,
    'cola_aula', v_cola_aula,
    'cola', v_cola,
    'nivel', case when (v_cola is not null and v_cola <= p_conf.umbral_probabilidad_alta) or p_x_r >= p_conf.eventos_nivel_alta
                  then 'ALTA' else 'MEDIA' end);
end;
$$;
comment on function app.alerta_evaluar_tasa(integer, integer, integer, integer, integer, integer, app.alerta_configuracion) is
  'Decide si una tasa reciente se sale de lo habitual (N-204). Devuelve las cifras de la decisión.';

-- -----------------------------------------------------------------------------
-- 4. Explicación en español a partir de las cifras (RF-ALE-03). Sin nombres ni
--    documentos: la pantalla agrega el nombre desde el estudiante.
-- -----------------------------------------------------------------------------
create function app.alerta_frase_habitual(p_x bigint, p_n bigint, p_unidad text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case
    when p_n is null or p_n = 0 then 'sin datos'
    when p_x = 0 then 'ninguna en ' || p_n || ' ' || p_unidad
    when p_x >= p_n then 'todos los ' || p_unidad
    else '1 de cada ' || round(p_n::numeric / p_x) || ' (' || p_x || ' de ' || p_n || ' ' || p_unidad || ')'
  end;
$$;

create function app.alerta_frase_azar(p_cola numeric)
returns text
language sql
immutable
set search_path = ''
as $$
  select case
    when p_cola is null then 'no se puede estimar'
    when p_cola >= 0.5 then 'más de la mitad de las veces'
    when p_cola <= 0 or 1 / p_cola > 1000000 then 'menos de 1 vez en un millón'
    else 'alrededor de 1 vez de cada ' || round(1 / p_cola)
  end;
$$;

create function app.alerta_explicacion(p_tipo text, p_cifras jsonb)
returns text
language plpgsql
stable
set search_path = ''
as $$
declare
  v_r jsonb := p_cifras -> 'reciente';
  v_b jsonb := p_cifras -> 'propia';
  v_a jsonb := p_cifras -> 'aula';
  v_periodo text;
  v_texto text;
  v_ritmo text;
begin
  v_periodo := to_char((v_r ->> 'desde')::date, 'DD/MM') || '–' || to_char((v_r ->> 'hasta')::date, 'DD/MM');
  if p_tipo = 'FALTAS' then
    v_texto := 'Faltó ' || (v_r ->> 'x') || ' de sus últimos ' || (v_r ->> 'n') || ' días evaluables (' || v_periodo || ').';
    if p_cifras ->> 'base' = 'PROPIA' then
      v_texto := v_texto || ' Lo habitual en este estudiante es '
        || app.alerta_frase_habitual((v_b ->> 'x')::bigint, (v_b ->> 'n')::bigint, 'días')
        || ' (' || to_char((v_b ->> 'desde')::date, 'DD/MM') || '–' || to_char((v_b ->> 'hasta')::date, 'DD/MM') || ');'
        || ' en su aula, ' || app.alerta_frase_habitual((v_a ->> 'x')::bigint, (v_a ->> 'n')::bigint, 'estudiante-días') || '.';
    else
      v_texto := v_texto || ' Todavía no tiene línea base propia (' || coalesce(v_b ->> 'n', '0')
        || ' días evaluables): se compara con su aula, donde lo habitual es '
        || app.alerta_frase_habitual((v_a ->> 'x')::bigint, (v_a ->> 'n')::bigint, 'estudiante-días') || '.';
    end if;
    v_ritmo := case when (p_cifras ->> 'cumple_propia')::boolean and p_cifras ->> 'base' = 'PROPIA'
                    then 'Con su ritmo habitual' else 'Con el ritmo de su aula' end;
    v_texto := v_texto || ' ' || v_ritmo || ', ' || (v_r ->> 'x') || ' faltas o más en ' || (v_r ->> 'n')
      || ' días pasarían por azar ' || app.alerta_frase_azar((p_cifras ->> 'cola')::numeric) || '.';
    if p_cifras ->> 'base' = 'PROPIA' and not (p_cifras ->> 'cumple_propia')::boolean then
      v_texto := v_texto || ' Frente a su propio ritmo no se sale de lo normal; frente a su aula, sí.';
    end if;
    return v_texto;
  elsif p_tipo = 'TARDANZAS' then
    v_texto := 'Llegó tarde ' || (v_r ->> 'x') || ' de los ' || (v_r ->> 'n') || ' días que asistió (' || v_periodo || ').';
    if p_cifras ->> 'base' = 'PROPIA' then
      v_texto := v_texto || ' Lo habitual en este estudiante es '
        || app.alerta_frase_habitual((v_b ->> 'x')::bigint, (v_b ->> 'n')::bigint, 'días asistidos')
        || ' (' || to_char((v_b ->> 'desde')::date, 'DD/MM') || '–' || to_char((v_b ->> 'hasta')::date, 'DD/MM') || ');'
        || ' en su aula, ' || app.alerta_frase_habitual((v_a ->> 'x')::bigint, (v_a ->> 'n')::bigint, 'asistencias') || '.';
    else
      v_texto := v_texto || ' Todavía no tiene línea base propia (' || coalesce(v_b ->> 'n', '0')
        || ' días asistidos): se compara con su aula, donde lo habitual es '
        || app.alerta_frase_habitual((v_a ->> 'x')::bigint, (v_a ->> 'n')::bigint, 'asistencias') || '.';
    end if;
    v_ritmo := case when (p_cifras ->> 'cumple_propia')::boolean and p_cifras ->> 'base' = 'PROPIA'
                    then 'Con su ritmo habitual' else 'Con el ritmo de su aula' end;
    v_texto := v_texto || ' ' || v_ritmo || ', ' || (v_r ->> 'x') || ' tardanzas o más en ' || (v_r ->> 'n')
      || ' días pasarían por azar ' || app.alerta_frase_azar((p_cifras ->> 'cola')::numeric) || '.';
    if p_cifras ->> 'base' = 'PROPIA' and not (p_cifras ->> 'cumple_propia')::boolean then
      v_texto := v_texto || ' Frente a su propio ritmo no se sale de lo normal; frente a su aula, sí.';
    end if;
    return v_texto;
  elsif p_tipo = 'RACHA_FALTAS' then
    return 'Lleva ' || (p_cifras ->> 'racha') || ' días evaluables seguidos con falta sin justificar ('
      || to_char((p_cifras ->> 'desde')::date, 'DD/MM') || ' a ' || to_char((p_cifras ->> 'hasta')::date, 'DD/MM') || ').';
  elsif p_tipo = 'AULA_FALTAS' then
    v_texto := 'En ' || (p_cifras ->> 'aula') || ' faltó en promedio el ' || (v_r ->> 'media')
      || ' % de los estudiantes en sus últimos ' || (v_r ->> 'dias') || ' días cerrados (' || v_periodo || ');'
      || ' lo habitual en el aula es ' || (v_b ->> 'media') || ' % (± ' || (v_b ->> 'desviacion') || ') en los '
      || (v_b ->> 'dias') || ' días anteriores.';
    if exists (select 1 from jsonb_array_elements(v_r -> 'detalle') d where (d ->> 'atipico')::boolean) then
      v_texto := v_texto || ' Días atípicos: '
        || (select string_agg(to_char((d ->> 'fecha')::date, 'DD/MM') || ' (' || (d ->> 'tasa') || ' %)', ', ' order by d ->> 'fecha')
              from jsonb_array_elements(v_r -> 'detalle') d where (d ->> 'atipico')::boolean) || '.';
    end if;
    return v_texto;
  end if;
  return null;
end;
$$;

-- -----------------------------------------------------------------------------
-- 5. Abrir, actualizar o callar una alerta (N-206). Devuelve NUEVA, ACTUALIZADA o
--    SILENCIO. Bloquea la fila abierta para convivir con revisar y descartar.
-- -----------------------------------------------------------------------------
create function app.alerta_registrar(
  p_ejecucion_id uuid, p_instante timestamptz, p_tipo text, p_anio_id uuid, p_aula_id uuid, p_estudiante_id uuid,
  p_nivel text, p_desde date, p_hasta date, p_cifras jsonb, p_explicacion text
)
returns text
language plpgsql
set search_path = ''
as $$
declare
  v_abierta app.alerta_asistencia;
begin
  select * into v_abierta from app.alerta_asistencia a
   where a.tipo = p_tipo and a.estado = 'ABIERTA'
     and ((p_estudiante_id is not null and a.estudiante_id = p_estudiante_id)
          or (p_estudiante_id is null and a.estudiante_id is null and a.aula_id = p_aula_id))
   for update;
  if found then
    update app.alerta_asistencia
       set anio_id = p_anio_id, aula_id = p_aula_id, nivel = p_nivel, desde = p_desde, hasta = p_hasta,
           cifras = p_cifras, explicacion = p_explicacion, actualizada_en = p_instante,
           actualizaciones = actualizaciones + 1, ejecucion_id = p_ejecucion_id
     where id = v_abierta.id;
    return 'ACTUALIZADA';
  end if;
  -- Silencio: una revisada o descartada cuyo periodo se superpone con el nuevo.
  if exists (select 1 from app.alerta_asistencia a
              where a.tipo = p_tipo and a.estado in ('REVISADA', 'DESCARTADA') and a.hasta >= p_desde
                and ((p_estudiante_id is not null and a.estudiante_id = p_estudiante_id)
                     or (p_estudiante_id is null and a.estudiante_id is null and a.aula_id = p_aula_id))) then
    return 'SILENCIO';
  end if;
  insert into app.alerta_asistencia (tipo, anio_id, aula_id, estudiante_id, estado, nivel, desde, hasta, cifras, explicacion,
                                     detectada_en, actualizada_en, ejecucion_id)
  values (p_tipo, p_anio_id, p_aula_id, p_estudiante_id, 'ABIERTA', p_nivel, p_desde, p_hasta, p_cifras, p_explicacion,
          p_instante, p_instante, p_ejecucion_id);
  return 'NUEVA';
end;
$$;

-- -----------------------------------------------------------------------------
-- 6. Ejecución completa (N-207): evalúa los años ACTIVOS, abre, actualiza y caduca
--    alertas, avisa a la campana cuando hay nuevas y registra la ejecución. Un
--    fallo se registra y avisa a los administradores sin dejar nada a medias.
-- -----------------------------------------------------------------------------
create function app.alertas_ejecutar(p_instante timestamptz, p_origen text, p_actor_id uuid)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_conf app.alerta_configuracion;
  v_hoy date := app.fecha_escolar(p_instante);
  v_ejecucion uuid := gen_random_uuid();
  v_inicio timestamptz := clock_timestamp();
  v_anio app.anio_escolar;
  v_estudiantes integer := 0;
  v_aulas integer := 0;
  v_nuevas integer := 0;
  v_actualizadas integer := 0;
  v_caducadas integer := 0;
  v_altas integer := 0;
  v_n integer;
  v_evaluados uuid[];
  v_aulas_evaluadas uuid[];
  r record;
  v_c text;
  v_racha integer;
  v_eval jsonb;
  v_cifras jsonb;
  v_resultado text;
  v_nivel text;
  v_sd numeric;
  v_z numeric;
  v_dif numeric;
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('alertas|ejecucion', 7));
  select * into v_conf from app.alerta_configuracion;
  if not v_conf.activa then
    insert into app.alerta_ejecucion (id, instante, fecha, origen, actor_id, estado)
    values (v_ejecucion, p_instante, v_hoy, p_origen, p_actor_id, 'OMITIDA');
    return jsonb_build_object('ejecucion_id', v_ejecucion, 'estado', 'OMITIDA', 'fecha', v_hoy, 'activa', false,
                              'estudiantes', 0, 'aulas', 0, 'nuevas', 0, 'actualizadas', 0, 'caducadas', 0, 'altas', 0);
  end if;

  begin
    insert into app.alerta_ejecucion (id, instante, fecha, origen, actor_id, estado)
    values (v_ejecucion, p_instante, v_hoy, p_origen, p_actor_id, 'HECHA');

    -- Las alertas abiertas de un año que dejó de estar activo caducan (N-206).
    update app.alerta_asistencia a
       set estado = 'CADUCADA', cerrada_en = p_instante, motivo_caducidad = 'ANIO_NO_ACTIVO'
      from app.anio_escolar y
     where y.id = a.anio_id and a.estado = 'ABIERTA' and y.estado <> 'ACTIVO';
    get diagnostics v_n = row_count;
    v_caducadas := v_caducadas + v_n;

    for v_anio in select * from app.anio_escolar where estado = 'ACTIVO' order by anio loop
      v_evaluados := '{}';
      v_aulas_evaluadas := '{}';

      -- a) Estudiantes con asignación vigente hoy en un aula activa, con sus ventanas.
      for r in
        with vigentes as (
          select s.estudiante_id, s.aula_id
            from app.asignacion_estudiante s
            join app.aula x on x.id = s.aula_id
           where s.anio_id = v_anio.id and s.vigencia @> v_hoy and x.estado = 'ACTIVA'
        ),
        dias as (
          select * from app.alerta_dias_evaluables(v_anio.id, v_hoy)
        ),
        aula_dias as (
          select d.aula_id, d.fecha, bool_or(d.atipico) as atipico, count(*) as n,
                 count(*) filter (where d.clasificacion = 'FALTA') as faltas,
                 count(*) filter (where d.clasificacion in ('PUNTUAL', 'TARDANZA', 'TARDANZA_JUSTIFICADA')) as asistidos,
                 count(*) filter (where d.clasificacion = 'TARDANZA') as tardanzas
            from dias d
           group by d.aula_id, d.fecha
        ),
        propios as (
          select d.estudiante_id, d.fecha, d.clasificacion,
                 d.clasificacion = 'FALTA' as falta,
                 d.clasificacion = 'TARDANZA' as tardanza,
                 d.clasificacion in ('PUNTUAL', 'TARDANZA', 'TARDANZA_JUSTIFICADA') as asistio,
                 row_number() over (partition by d.estudiante_id order by d.fecha desc) as n
            from dias d
            join vigentes v on v.estudiante_id = d.estudiante_id
           where not d.atipico
        ),
        asistidos as (
          select p.estudiante_id, p.fecha, p.tardanza,
                 row_number() over (partition by p.estudiante_id order by p.fecha desc) as n
            from propios p
           where p.asistio
        ),
        ventanas as (
          select v.estudiante_id, v.aula_id,
                 max(p.fecha) as ultimo,
                 count(p.fecha) filter (where p.n <= v_conf.ventana_reciente) as n_r,
                 count(p.fecha) filter (where p.n <= v_conf.ventana_reciente and p.falta) as f_r,
                 min(p.fecha) filter (where p.n <= v_conf.ventana_reciente) as desde_r,
                 max(p.fecha) filter (where p.n <= v_conf.ventana_reciente) as hasta_r,
                 count(p.fecha) filter (where p.n > v_conf.ventana_reciente
                                          and p.n <= v_conf.ventana_reciente + v_conf.ventana_base) as n_b,
                 count(p.fecha) filter (where p.n > v_conf.ventana_reciente
                                          and p.n <= v_conf.ventana_reciente + v_conf.ventana_base and p.falta) as f_b,
                 min(p.fecha) filter (where p.n > v_conf.ventana_reciente
                                        and p.n <= v_conf.ventana_reciente + v_conf.ventana_base) as desde_b,
                 max(p.fecha) filter (where p.n > v_conf.ventana_reciente
                                        and p.n <= v_conf.ventana_reciente + v_conf.ventana_base) as hasta_b,
                 array_agg(p.clasificacion order by p.fecha desc) filter (where p.fecha is not null) as clasificaciones,
                 array_agg(p.fecha order by p.fecha desc) filter (where p.fecha is not null) as fechas
            from vigentes v
            left join propios p on p.estudiante_id = v.estudiante_id
           group by v.estudiante_id, v.aula_id
        ),
        ventanas_t as (
          select a.estudiante_id,
                 count(*) filter (where a.n <= v_conf.ventana_reciente) as np_r,
                 count(*) filter (where a.n <= v_conf.ventana_reciente and a.tardanza) as t_r,
                 min(a.fecha) filter (where a.n <= v_conf.ventana_reciente) as desde_rt,
                 max(a.fecha) filter (where a.n <= v_conf.ventana_reciente) as hasta_rt,
                 count(*) filter (where a.n > v_conf.ventana_reciente
                                    and a.n <= v_conf.ventana_reciente + v_conf.ventana_base) as np_b,
                 count(*) filter (where a.n > v_conf.ventana_reciente
                                    and a.n <= v_conf.ventana_reciente + v_conf.ventana_base and a.tardanza) as t_b,
                 min(a.fecha) filter (where a.n > v_conf.ventana_reciente
                                        and a.n <= v_conf.ventana_reciente + v_conf.ventana_base) as desde_bt,
                 max(a.fecha) filter (where a.n > v_conf.ventana_reciente
                                        and a.n <= v_conf.ventana_reciente + v_conf.ventana_base) as hasta_bt
            from asistidos a
           group by a.estudiante_id
        )
        select w.estudiante_id, w.aula_id, w.ultimo, w.n_r, w.f_r, w.desde_r, w.hasta_r, w.n_b, w.f_b, w.desde_b, w.hasta_b,
               w.clasificaciones, w.fechas,
               coalesce(t.np_r, 0) as np_r, coalesce(t.t_r, 0) as t_r, t.desde_rt, t.hasta_rt,
               coalesce(t.np_b, 0) as np_b, coalesce(t.t_b, 0) as t_b, t.desde_bt, t.hasta_bt,
               coalesce(a.dias_a, 0) as dias_a, coalesce(a.n_a, 0) as n_a, coalesce(a.f_a, 0) as f_a,
               coalesce(a.np_a, 0) as np_a, coalesce(a.t_a, 0) as t_a, a.desde_a, a.hasta_a
          from ventanas w
          left join ventanas_t t on t.estudiante_id = w.estudiante_id
          left join lateral (
            select count(*) as dias_a, sum(x.n) as n_a, sum(x.faltas) as f_a, sum(x.asistidos) as np_a, sum(x.tardanzas) as t_a,
                   min(x.fecha) as desde_a, max(x.fecha) as hasta_a
              from (select ad.* from aula_dias ad
                     where ad.aula_id = w.aula_id and not ad.atipico and ad.fecha < w.desde_r
                     order by ad.fecha desc
                     limit v_conf.ventana_base) x
          ) a on true
         order by w.estudiante_id
      loop
        v_estudiantes := v_estudiantes + 1;
        -- Sin días evaluables recientes no hay nada nuevo que decir (N-203).
        if r.ultimo is null or r.ultimo < v_hoy - v_conf.vigencia_dias then
          continue;
        end if;
        v_evaluados := v_evaluados || r.estudiante_id;

        -- Racha vigente de faltas sin justificar (N-203).
        v_racha := 0;
        if r.clasificaciones is not null then
          foreach v_c in array r.clasificaciones loop
            exit when v_c <> 'FALTA';
            v_racha := v_racha + 1;
          end loop;
        end if;
        if v_racha >= v_conf.racha_minima then
          v_cifras := jsonb_build_object('racha', v_racha, 'desde', r.fechas[v_racha], 'hasta', r.fechas[1],
                                         'fechas', to_jsonb(r.fechas[1:v_racha]));
          v_resultado := app.alerta_registrar(v_ejecucion, p_instante, 'RACHA_FALTAS', v_anio.id, r.aula_id, r.estudiante_id,
            case when v_racha >= v_conf.eventos_nivel_alta then 'ALTA' else 'MEDIA' end,
            r.fechas[v_racha], r.fechas[1], v_cifras, app.alerta_explicacion('RACHA_FALTAS', v_cifras));
          if v_resultado = 'NUEVA' then
            v_nuevas := v_nuevas + 1;
            if v_racha >= v_conf.eventos_nivel_alta then v_altas := v_altas + 1; end if;
          elsif v_resultado = 'ACTUALIZADA' then
            v_actualizadas := v_actualizadas + 1;
          end if;
        end if;

        -- Tasas: solo con línea base del aula suficiente (N-204).
        if r.dias_a >= v_conf.minimo_base_aula_dias then
          if r.n_r >= v_conf.ventana_reciente_minima then
            v_eval := app.alerta_evaluar_tasa(r.n_r::integer, r.f_r::integer, r.n_b::integer, r.f_b::integer, r.n_a::integer, r.f_a::integer, v_conf);
            if (v_eval ->> 'cumple')::boolean then
              v_nivel := v_eval ->> 'nivel';
              v_cifras := v_eval || jsonb_build_object(
                'reciente', jsonb_build_object('n', r.n_r, 'x', r.f_r, 'desde', r.desde_r, 'hasta', r.hasta_r),
                'propia', jsonb_build_object('n', r.n_b, 'x', r.f_b, 'desde', r.desde_b, 'hasta', r.hasta_b,
                                             'usable', r.n_b >= v_conf.minimo_base_propia),
                'aula', jsonb_build_object('dias', r.dias_a, 'n', r.n_a, 'x', r.f_a, 'desde', r.desde_a, 'hasta', r.hasta_a));
              v_resultado := app.alerta_registrar(v_ejecucion, p_instante, 'FALTAS', v_anio.id, r.aula_id, r.estudiante_id,
                v_nivel, r.desde_r, r.hasta_r, v_cifras, app.alerta_explicacion('FALTAS', v_cifras));
              if v_resultado = 'NUEVA' then
                v_nuevas := v_nuevas + 1;
                if v_nivel = 'ALTA' then v_altas := v_altas + 1; end if;
              elsif v_resultado = 'ACTUALIZADA' then
                v_actualizadas := v_actualizadas + 1;
              end if;
            end if;
          end if;
          if r.np_r >= v_conf.ventana_reciente_minima then
            v_eval := app.alerta_evaluar_tasa(r.np_r::integer, r.t_r::integer, r.np_b::integer, r.t_b::integer, r.np_a::integer, r.t_a::integer, v_conf);
            if (v_eval ->> 'cumple')::boolean then
              v_nivel := v_eval ->> 'nivel';
              v_cifras := v_eval || jsonb_build_object(
                'reciente', jsonb_build_object('n', r.np_r, 'x', r.t_r, 'desde', r.desde_rt, 'hasta', r.hasta_rt),
                'propia', jsonb_build_object('n', r.np_b, 'x', r.t_b, 'desde', r.desde_bt, 'hasta', r.hasta_bt,
                                             'usable', r.np_b >= v_conf.minimo_base_propia),
                'aula', jsonb_build_object('dias', r.dias_a, 'n', r.np_a, 'x', r.t_a, 'desde', r.desde_a, 'hasta', r.hasta_a));
              v_resultado := app.alerta_registrar(v_ejecucion, p_instante, 'TARDANZAS', v_anio.id, r.aula_id, r.estudiante_id,
                v_nivel, r.desde_rt, r.hasta_rt, v_cifras, app.alerta_explicacion('TARDANZAS', v_cifras));
              if v_resultado = 'NUEVA' then
                v_nuevas := v_nuevas + 1;
                if v_nivel = 'ALTA' then v_altas := v_altas + 1; end if;
              elsif v_resultado = 'ACTUALIZADA' then
                v_actualizadas := v_actualizadas + 1;
              end if;
            end if;
          end if;
        end if;
      end loop;

      -- b) Aulas activas con estudiantes: tasa diaria de faltas frente a su propia línea base.
      for r in
        with num as (
          select ad.aula_id, ad.fecha, ad.n, ad.faltas, ad.atipico,
                 round(100.0 * ad.faltas / ad.n, 1) as tasa,
                 row_number() over (partition by ad.aula_id order by ad.fecha desc) as rn
            from app.alerta_aula_dias(v_anio.id, v_hoy) ad
           where ad.n > 0
        )
        select x.id as aula_id, app.nombre_aula(x.grado, x.seccion) as aula, max(num.fecha) as ultimo,
               count(*) filter (where num.rn <= v_conf.aula_ventana_reciente) as dias_r,
               avg(num.tasa) filter (where num.rn <= v_conf.aula_ventana_reciente) as media_r,
               min(num.fecha) filter (where num.rn <= v_conf.aula_ventana_reciente) as desde_r,
               max(num.fecha) filter (where num.rn <= v_conf.aula_ventana_reciente) as hasta_r,
               count(*) filter (where num.rn > v_conf.aula_ventana_reciente
                                  and num.rn <= v_conf.aula_ventana_reciente + v_conf.aula_ventana_base) as dias_b,
               avg(num.tasa) filter (where num.rn > v_conf.aula_ventana_reciente
                                       and num.rn <= v_conf.aula_ventana_reciente + v_conf.aula_ventana_base) as media_b,
               stddev_samp(num.tasa) filter (where num.rn > v_conf.aula_ventana_reciente
                                               and num.rn <= v_conf.aula_ventana_reciente + v_conf.aula_ventana_base) as sd_b,
               min(num.fecha) filter (where num.rn > v_conf.aula_ventana_reciente
                                        and num.rn <= v_conf.aula_ventana_reciente + v_conf.aula_ventana_base) as desde_b,
               max(num.fecha) filter (where num.rn > v_conf.aula_ventana_reciente
                                        and num.rn <= v_conf.aula_ventana_reciente + v_conf.aula_ventana_base) as hasta_b,
               jsonb_agg(jsonb_build_object('fecha', num.fecha, 'tasa', num.tasa, 'n', num.n, 'faltas', num.faltas, 'atipico', num.atipico)
                         order by num.fecha) filter (where num.rn <= v_conf.aula_ventana_reciente) as detalle
          from app.aula x
          join num on num.aula_id = x.id
         where x.anio_id = v_anio.id and x.estado = 'ACTIVA'
           and exists (select 1 from app.asignacion_estudiante s where s.aula_id = x.id and s.vigencia @> v_hoy)
         group by x.id, x.grado, x.seccion
         order by x.grado, x.seccion
      loop
        v_aulas := v_aulas + 1;
        if r.ultimo < v_hoy - v_conf.vigencia_dias then
          continue;
        end if;
        v_aulas_evaluadas := v_aulas_evaluadas || r.aula_id;
        if r.dias_r >= v_conf.aula_ventana_reciente and r.dias_b >= v_conf.aula_ventana_base then
          v_sd := greatest(coalesce(r.sd_b, 0), v_conf.aula_desviacion_minima);
          v_dif := r.media_r - r.media_b;
          v_z := v_dif / (v_sd / sqrt(r.dias_r));
          if v_z >= v_conf.aula_z and v_dif >= v_conf.aula_diferencia_puntos then
            v_nivel := case when r.media_r >= 2 * r.media_b then 'ALTA' else 'MEDIA' end;
            v_cifras := jsonb_build_object(
              'aula', r.aula,
              'reciente', jsonb_build_object('dias', r.dias_r, 'media', round(r.media_r, 1), 'desde', r.desde_r, 'hasta', r.hasta_r,
                                             'detalle', r.detalle),
              'propia', jsonb_build_object('dias', r.dias_b, 'media', round(r.media_b, 1), 'desviacion', round(v_sd, 1),
                                           'desde', r.desde_b, 'hasta', r.hasta_b),
              'z', round(v_z, 2), 'diferencia', round(v_dif, 1), 'nivel', v_nivel);
            v_resultado := app.alerta_registrar(v_ejecucion, p_instante, 'AULA_FALTAS', v_anio.id, r.aula_id, null,
              v_nivel, r.desde_r, r.hasta_r, v_cifras, app.alerta_explicacion('AULA_FALTAS', v_cifras));
            if v_resultado = 'NUEVA' then
              v_nuevas := v_nuevas + 1;
              if v_nivel = 'ALTA' then v_altas := v_altas + 1; end if;
            elsif v_resultado = 'ACTUALIZADA' then
              v_actualizadas := v_actualizadas + 1;
            end if;
          end if;
        end if;
      end loop;

      -- c) Caducar (N-206): lo evaluado que ya no se cumple, sin asignación, aula inhabilitada.
      update app.alerta_asistencia a
         set estado = 'CADUCADA', cerrada_en = p_instante, motivo_caducidad = 'YA_NO_SE_CUMPLE'
       where a.estado = 'ABIERTA' and a.anio_id = v_anio.id and a.ejecucion_id is distinct from v_ejecucion
         and ((a.estudiante_id is not null and a.estudiante_id = any (v_evaluados))
              or (a.estudiante_id is null and a.aula_id = any (v_aulas_evaluadas)));
      get diagnostics v_n = row_count;
      v_caducadas := v_caducadas + v_n;
      update app.alerta_asistencia a
         set estado = 'CADUCADA', cerrada_en = p_instante, motivo_caducidad = 'SIN_ASIGNACION'
       where a.estado = 'ABIERTA' and a.anio_id = v_anio.id and a.estudiante_id is not null
         and not exists (select 1 from app.asignacion_estudiante s
                          where s.estudiante_id = a.estudiante_id and s.anio_id = v_anio.id and s.vigencia @> v_hoy);
      get diagnostics v_n = row_count;
      v_caducadas := v_caducadas + v_n;
      update app.alerta_asistencia a
         set estado = 'CADUCADA', cerrada_en = p_instante, motivo_caducidad = 'AULA_INHABILITADA'
       where a.estado = 'ABIERTA' and a.anio_id = v_anio.id and a.estudiante_id is null
         and exists (select 1 from app.aula x where x.id = a.aula_id and x.estado <> 'ACTIVA');
      get diagnostics v_n = row_count;
      v_caducadas := v_caducadas + v_n;
    end loop;

    -- d) Un aviso resumen por ejecución con alertas nuevas (N-205), a administradores y auxiliares.
    if v_nuevas > 0 then
      insert into app.aviso_interno (destinatario_id, tipo, titulo, referencia, clave)
      select c.id, 'ALERTAS_ASISTENCIA',
             v_nuevas || case when v_nuevas = 1 then ' alerta nueva' else ' alertas nuevas' end || ' de asistencia por revisar'
               || case when v_altas > 0 then ' (' || v_altas || case when v_altas = 1 then ' alta)' else ' altas)' end else '' end,
             jsonb_build_object('ejecucion_id', v_ejecucion, 'fecha', v_hoy, 'nuevas', v_nuevas, 'altas', v_altas),
             'alertas|' || v_ejecucion::text
        from app.cuenta c
       where c.tipo = 'PERSONAL' and c.estado = 'ACTIVA' and app.roles_vigentes(c.id) && array['ADMIN', 'AUXILIAR']
      on conflict (destinatario_id, clave) do nothing;
    end if;

    -- e) Registro de la ejecución y limpieza de las viejas (N-208).
    delete from app.alerta_ejecucion
     where instante < p_instante - make_interval(days => v_conf.ejecuciones_dias) and id <> v_ejecucion;
    update app.alerta_ejecucion
       set estudiantes = v_estudiantes, aulas = v_aulas, nuevas = v_nuevas, actualizadas = v_actualizadas,
           caducadas = v_caducadas,
           duracion_ms = (extract(epoch from (clock_timestamp() - v_inicio)) * 1000)::integer
     where id = v_ejecucion;
  exception when others then
    -- Se deshace todo lo de esta ejecución; queda el fallo y se avisa (como N-81).
    insert into app.alerta_ejecucion (id, instante, fecha, origen, actor_id, estado, error,
                                      duracion_ms)
    values (v_ejecucion, p_instante, v_hoy, p_origen, p_actor_id, 'FALLO', sqlerrm,
            (extract(epoch from (clock_timestamp() - v_inicio)) * 1000)::integer);
    insert into app.aviso_interno (destinatario_id, tipo, titulo, referencia, clave)
    select c.id, 'ALERTAS_FALLO',
           'Falló el cálculo de las alertas de asistencia · ' || pg_catalog.to_char(v_hoy, 'DD/MM/YYYY'),
           jsonb_build_object('ejecucion_id', v_ejecucion, 'fecha', v_hoy),
           'alertas_fallo|' || v_ejecucion::text
      from app.cuenta c
     where c.tipo = 'PERSONAL' and c.estado = 'ACTIVA' and 'ADMIN' = any (app.roles_vigentes(c.id))
    on conflict (destinatario_id, clave) do nothing;
    return jsonb_build_object('ejecucion_id', v_ejecucion, 'estado', 'FALLO', 'fecha', v_hoy, 'error', sqlerrm,
                              'estudiantes', 0, 'aulas', 0, 'nuevas', 0, 'actualizadas', 0, 'caducadas', 0, 'altas', 0);
  end;

  return jsonb_build_object('ejecucion_id', v_ejecucion, 'estado', 'HECHA', 'fecha', v_hoy, 'activa', true,
                            'estudiantes', v_estudiantes, 'aulas', v_aulas, 'nuevas', v_nuevas,
                            'actualizadas', v_actualizadas, 'caducadas', v_caducadas, 'altas', v_altas,
                            'duracion_ms', (extract(epoch from (clock_timestamp() - v_inicio)) * 1000)::integer);
end;
$$;
comment on function app.alertas_ejecutar(timestamptz, text, uuid) is
  'Detección de patrones de asistencia (Base §6.16, N-207): abre, actualiza y caduca alertas y registra la ejecución.';

-- -----------------------------------------------------------------------------
-- 7. Tarea diaria (ADR-09): 20:30 de Lima = 01:30 UTC del día siguiente.
-- -----------------------------------------------------------------------------
create function app.alertas_cron()
returns jsonb
language plpgsql
set search_path = ''
as $$
begin
  perform app.iniciar_proceso_sistema('pg_cron:alertas');
  return app.alertas_ejecutar(clock_timestamp(), 'PG_CRON', null);
end;
$$;
select cron.schedule('asistencia-qr-alertas', '30 1 * * *', 'select app.alertas_cron()');

-- -----------------------------------------------------------------------------
-- 8. Privilegios: todo interno; nadie más que el dueño lo ejecuta.
-- -----------------------------------------------------------------------------
revoke all on function app.binomial_cola(integer, integer, numeric) from public, anon, authenticated, service_role;
revoke all on function app.alerta_dias_evaluables(uuid, date) from public, anon, authenticated, service_role;
revoke all on function app.alerta_aula_dias(uuid, date) from public, anon, authenticated, service_role;
revoke all on function app.alerta_evaluar_tasa(integer, integer, integer, integer, integer, integer, app.alerta_configuracion)
  from public, anon, authenticated, service_role;
revoke all on function app.alerta_frase_habitual(bigint, bigint, text) from public, anon, authenticated, service_role;
revoke all on function app.alerta_frase_azar(numeric) from public, anon, authenticated, service_role;
revoke all on function app.alerta_explicacion(text, jsonb) from public, anon, authenticated, service_role;
revoke all on function app.alerta_registrar(uuid, timestamptz, text, uuid, uuid, uuid, text, date, date, jsonb, text)
  from public, anon, authenticated, service_role;
revoke all on function app.alertas_ejecutar(timestamptz, text, uuid) from public, anon, authenticated, service_role;
revoke all on function app.alertas_cron() from public, anon, authenticated, service_role;
