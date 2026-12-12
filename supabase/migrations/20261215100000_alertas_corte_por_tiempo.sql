-- =============================================================================
-- Alertas: un cálculo cortado por tiempo deja registro y aviso
-- Requisitos: RF-ALE (alertas tempranas, Base §6.16) · N-208 (registro de ejecuciones)
-- Qué corrige (hallado en la revisión del código del 11/12-12-2026):
--   1. app.alertas_ejecutar atrapaba los fallos con «when others», que no incluye el corte
--      por tiempo (statement_timeout, 57014). Con muchos estudiantes el cálculo nocturno o
--      «Recalcular ahora» se cortaba y no quedaba ni la ejecución fallida ni el aviso al
--      administrador: la pantalla seguía mostrando el último cálculo bueno como si nada.
--      Ahora el corte se registra como FALLO, con su causa, y avisa igual que cualquier fallo.
--   2. La tarea nocturna corría con el plazo general de la base (2 minutos en la nube), que
--      no alcanza con unas 20 aulas. Tiene ahora su propio plazo de 20 minutos; corre a las
--      20:30 de Lima, sin nadie usando el sistema. «Recalcular ahora» conserva el plazo de
--      la API: si no alcanza, lo dice.
-- No cambia qué se calcula ni cuándo se alerta.
-- Misma firma: los privilegios se conservan; se reafirman al final por la regla del proyecto.
-- =============================================================================

CREATE OR REPLACE FUNCTION app.alertas_ejecutar(p_instante timestamp with time zone, p_origen text, p_actor_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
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
  v_extra_nuevas integer;
  v_extra_actualizadas integer;
  v_error text;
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

      -- a2) Análisis adicional (F18 patrones; F19 predicción): un solo punto de extensión,
      --     app.analisis_extra, para no copiar esta función en cada fase. Va antes de c) para
      --     que lo que abra o actualice no caduque en esta misma ejecución.
      select x.nuevas, x.actualizadas into v_extra_nuevas, v_extra_actualizadas
        from app.analisis_extra(v_ejecucion, p_instante, v_anio.id, v_hoy, v_conf, v_evaluados) x;
      v_nuevas := v_nuevas + v_extra_nuevas;
      v_actualizadas := v_actualizadas + v_extra_actualizadas;

      -- c) Caducar (N-206): lo evaluado que ya no se cumple, sin asignación, aula inhabilitada.
      update app.alerta_asistencia a
         set estado = 'CADUCADA', cerrada_en = p_instante, motivo_caducidad = 'YA_NO_SE_CUMPLE'
       where a.estado = 'ABIERTA' and a.anio_id = v_anio.id and a.ejecucion_id is distinct from v_ejecucion
         and ((a.estudiante_id is not null and a.estudiante_id = any (v_evaluados))
              or (a.estudiante_id is null and a.aula_id = any (v_aulas_evaluadas)))
         -- Con los patrones apagados no se evaluaron: se dejan como están (F18, N-236).
         and (v_conf.patrones_activos or a.tipo not in ('DIA_FALTAS', 'DIA_TARDANZAS', 'FALTAN_JUNTOS'));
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
  exception when query_canceled or others then
    -- Se deshace todo lo de esta ejecución; queda el fallo y se avisa (como N-81).
    -- «others» no atrapa el corte por tiempo (57014): sin nombrarlo, un cálculo que superaba el
    -- plazo se perdía sin registro ni aviso.
    v_error := case when sqlstate = '57014' then 'El cálculo se cortó porque superó el tiempo permitido.'
                    else sqlerrm end;
    insert into app.alerta_ejecucion (id, instante, fecha, origen, actor_id, estado, error,
                                      duracion_ms)
    values (v_ejecucion, p_instante, v_hoy, p_origen, p_actor_id, 'FALLO', v_error,
            (extract(epoch from (clock_timestamp() - v_inicio)) * 1000)::integer);
    insert into app.aviso_interno (destinatario_id, tipo, titulo, referencia, clave)
    select c.id, 'ALERTAS_FALLO',
           'Falló el cálculo de las alertas de asistencia · ' || pg_catalog.to_char(v_hoy, 'DD/MM/YYYY'),
           jsonb_build_object('ejecucion_id', v_ejecucion, 'fecha', v_hoy),
           'alertas_fallo|' || v_ejecucion::text
      from app.cuenta c
     where c.tipo = 'PERSONAL' and c.estado = 'ACTIVA' and 'ADMIN' = any (app.roles_vigentes(c.id))
    on conflict (destinatario_id, clave) do nothing;
    return jsonb_build_object('ejecucion_id', v_ejecucion, 'estado', 'FALLO', 'fecha', v_hoy, 'error', v_error,
                              'estudiantes', 0, 'aulas', 0, 'nuevas', 0, 'actualizadas', 0, 'caducadas', 0, 'altas', 0);
  end;

  return jsonb_build_object('ejecucion_id', v_ejecucion, 'estado', 'HECHA', 'fecha', v_hoy, 'activa', true,
                            'estudiantes', v_estudiantes, 'aulas', v_aulas, 'nuevas', v_nuevas,
                            'actualizadas', v_actualizadas, 'caducadas', v_caducadas, 'altas', v_altas,
                            'duracion_ms', (extract(epoch from (clock_timestamp() - v_inicio)) * 1000)::integer);
end;
$function$;

revoke all on function app.alertas_ejecutar(timestamptz, text, uuid) from public, anon, authenticated, service_role;

-- Mismo nombre: cron.schedule reemplaza la orden de la tarea que ya existe.
select cron.schedule('asistencia-qr-alertas', '30 1 * * *',
                     $$set statement_timeout = '20min'; select app.alertas_cron()$$);
