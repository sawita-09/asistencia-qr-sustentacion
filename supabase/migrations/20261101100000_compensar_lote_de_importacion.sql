-- =============================================================================
-- Compensar un lote de importación equivocado (RF-IMP-09)
-- Requisitos: RF-IMP-09 · Base Maestra §5 («recuperar o compensar un lote»: solo
--             ADMIN), §6.4 · N-38, N-39 · invariantes 8 y 11
-- Qué hace:
--   - app.asignacion_anulada: historial de asignaciones anuladas. Una asignación
--     anulada pasa COMPLETA a esta tabla (mismo id, quién, cuándo, motivo y
--     compensación) y sale de app.asignacion_estudiante: deja de contar en todo
--     el sistema (asistencia, reportes, listas) sin tocar las consultas
--     existentes. No se pierde nada: la ficha del estudiante la muestra.
--   - app.compensacion_lote: una compensación por lote, con motivo y autor.
--   - api.lotes_importacion_listar: lotes con sus conteos y su compensación.
--   - api.lote_compensacion_vista_previa: por fila, las dependencias de su
--     asignación (N-39): ingresos o salidas, regularizaciones, justificaciones,
--     meses cerrados y movimientos posteriores (cambio de aula o término).
--     También los días con F derivada del cierre, que no bloquean: se quitan
--     (sin asignación no se exige asistencia, invariante 8).
--   - api.lote_compensar: todo o nada. Bloquea las asignaciones del lote,
--     vuelve a evaluar y, sin dependencias, anula cada asignación, quita sus
--     estados derivados (con historial), descarta sus casos de incorporación
--     retroactiva y lo audita. Los estudiantes, sus documentos y sus carnets
--     se conservan (N-38).
--   - app.detalle_estudiante: agrega las asignaciones anuladas de la ficha.
--   - lote_fila.asignacion_id deja de ser clave foránea: tras compensar, el id
--     está en app.asignacion_anulada.
-- Reversión:  no aplica para los datos (una compensación no se deshace: se
--             vuelve a importar en el aula correcta). Estructura: quitar las
--             funciones y tablas nuevas y restaurar la clave foránea si no hay
--             compensaciones.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Estructura
-- -----------------------------------------------------------------------------
create table app.compensacion_lote (
  id         uuid primary key default gen_random_uuid(),
  lote_id    uuid not null unique references app.lote_importacion (id) on delete restrict,
  motivo     text not null,
  actor_id   uuid not null,
  creada_en  timestamptz not null default clock_timestamp(),
  resumen    jsonb not null
);
comment on table app.compensacion_lote is
  'Compensación de un lote de importación equivocado (RF-IMP-09, N-38): una por lote, con motivo y autor.';
alter table app.compensacion_lote enable row level security;

create table app.asignacion_anulada (
  id                     uuid primary key,
  estudiante_id          uuid not null references app.estudiante (id) on delete restrict,
  aula_id                uuid not null references app.aula (id) on delete restrict,
  anio_id                uuid not null references app.anio_escolar (id) on delete restrict,
  vigencia               daterange not null,
  origen                 text not null,
  asignacion_anterior_id uuid,
  causa_termino          text,
  motivo_termino         text,
  registrada_por         uuid,
  registrada_en          timestamptz not null,
  terminada_por          uuid,
  terminada_en           timestamptz,
  anulada_por            uuid not null,
  anulada_en             timestamptz not null default clock_timestamp(),
  motivo_anulacion       text not null,
  compensacion_id        uuid references app.compensacion_lote (id) on delete restrict
);
comment on table app.asignacion_anulada is
  'Asignaciones anuladas (N-38): copia completa, fuera de app.asignacion_estudiante para que no cuenten en nada.';
alter table app.asignacion_anulada enable row level security;
create index asignacion_anulada_estudiante_idx on app.asignacion_anulada (estudiante_id);

alter table app.lote_fila drop constraint lote_fila_asignacion_id_fkey;
comment on column app.lote_fila.asignacion_id is
  'Asignación creada por la fila: en app.asignacion_estudiante o, si el lote se compensó, en app.asignacion_anulada.';

-- -----------------------------------------------------------------------------
-- Dependencias de una asignación (N-39)
-- -----------------------------------------------------------------------------
create function app.dependencias_asignacion(p_asignacion_id uuid)
returns jsonb
language sql
stable
set search_path = ''
as $$
  with a as (select * from app.asignacion_estudiante where id = p_asignacion_id),
  d as (
    select
      (select count(*) from app.hecho_asistencia h, a
        where h.asignacion_id = a.id and h.anulado_en is null)::int as ingresos,
      (select count(*) from app.regularizacion r, a
        where r.estudiante_id = a.estudiante_id and a.vigencia @> r.fecha)::int as regularizaciones,
      (select count(distinct j.id) from app.justificacion_fecha f join app.justificacion j on j.id = f.justificacion_id, a
        where f.estudiante_id = a.estudiante_id and a.vigencia @> f.fecha and j.estado = 'ACTIVA')::int as justificaciones,
      (select coalesce(jsonb_agg(to_char(c.mes, 'YYYY-MM') order by c.mes), '[]'::jsonb) from app.cierre_mensual c, a
        where c.aula_id = a.aula_id and c.estado = 'VIGENTE'
          and daterange(c.mes, (c.mes + interval '1 month')::date) && a.vigencia) as meses_cerrados,
      (select a.causa_termino is not null
              or exists (select 1 from app.asignacion_estudiante s where s.asignacion_anterior_id = a.id) from a) as movimiento_posterior,
      (select count(*) from app.estado_diario e, a where e.asignacion_id = a.id)::int as dias_derivados
  )
  select jsonb_build_object(
    'ingresos', d.ingresos, 'regularizaciones', d.regularizaciones, 'justificaciones', d.justificaciones,
    'meses_cerrados', d.meses_cerrados, 'movimiento_posterior', d.movimiento_posterior,
    'dias_derivados', d.dias_derivados,
    'bloqueada', d.ingresos > 0 or d.regularizaciones > 0 or d.justificaciones > 0
                 or jsonb_array_length(d.meses_cerrados) > 0 or d.movimiento_posterior)
  from d;
$$;

create function app.resumen_compensacion(p_lote_id uuid)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object('id', c.id, 'creada_en', c.creada_en, 'por', app.nombre_cuenta(c.actor_id),
                            'motivo', c.motivo, 'resumen', c.resumen)
    from app.compensacion_lote c where c.lote_id = p_lote_id;
$$;

-- Vista previa: una sola fuente para la pantalla y para la compensación.
create function app.evaluar_compensacion_lote(p_lote_id uuid)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_lote app.lote_importacion;
  v_filas jsonb;
begin
  select * into v_lote from app.lote_importacion where id = p_lote_id;
  if not found then
    perform app.lanzar('lote_no_encontrado', 'No existe ese lote de importación.', 404);
  end if;
  select coalesce(jsonb_agg(jsonb_build_object(
           'orden', f.orden, 'resultado', f.resultado,
           'estudiante', jsonb_build_object('id', e.id, 'codigo', e.codigo, 'apellidos', e.apellidos, 'nombres', e.nombres),
           'asignacion', case when s.id is null then null else jsonb_build_object(
             'id', s.id, 'inicio', lower(s.vigencia), 'fin', upper(s.vigencia) - 1) end,
           'dependencias', case when s.id is null then null else app.dependencias_asignacion(s.id) end)
           order by f.orden), '[]'::jsonb)
    into v_filas
    from app.lote_fila f
    join app.estudiante e on e.id = f.estudiante_id
    left join app.asignacion_estudiante s on s.id = f.asignacion_id
   where f.lote_id = p_lote_id and f.resultado <> 'OMITIDA';

  return jsonb_build_object(
    'lote', jsonb_build_object(
      'id', v_lote.id, 'creado_en', v_lote.creado_en, 'autor', app.nombre_cuenta(v_lote.autor),
      'aula', (select app.nombre_aula(x.grado, x.seccion) from app.aula x where x.id = v_lote.aula_id),
      'anio', (select a.anio from app.anio_escolar a where a.id = v_lote.anio_id)),
    'compensacion', app.resumen_compensacion(p_lote_id),
    'filas', v_filas,
    'bloqueadas', (select count(*) from jsonb_array_elements(v_filas) x
                    where (x -> 'dependencias' ->> 'bloqueada')::boolean),
    'compensable', app.resumen_compensacion(p_lote_id) is null
                   and jsonb_array_length(v_filas) > 0
                   and not exists (select 1 from jsonb_array_elements(v_filas) x
                                    where x -> 'asignacion' = 'null'::jsonb
                                       or (x -> 'dependencias' ->> 'bloqueada')::boolean));
end;
$$;

-- -----------------------------------------------------------------------------
-- RPC
-- -----------------------------------------------------------------------------
create function api.lotes_importacion_listar(
  p_anio_id uuid default null,
  p_limite integer default 50,
  p_desplazamiento integer default 0
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_limite integer := least(greatest(coalesce(p_limite, 50), 1), 100);
  v_desplazamiento integer := greatest(coalesce(p_desplazamiento, 0), 0);
begin
  perform app.exigir_personal(array['ADMIN'], false);
  return jsonb_build_object(
    'total', (select count(*) from app.lote_importacion l where p_anio_id is null or l.anio_id = p_anio_id),
    'limite', v_limite, 'desplazamiento', v_desplazamiento,
    'filas', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', l.id, 'creado_en', l.creado_en, 'autor', app.nombre_cuenta(l.autor),
               'aula', app.nombre_aula(x.grado, x.seccion), 'anio', a.anio,
               'registradas', (select count(*) from app.lote_fila f where f.lote_id = l.id and f.resultado = 'REGISTRADA'),
               'incorporadas', (select count(*) from app.lote_fila f where f.lote_id = l.id and f.resultado = 'INCORPORADA'),
               'omitidas', (select count(*) from app.lote_fila f where f.lote_id = l.id and f.resultado = 'OMITIDA'),
               'compensacion', app.resumen_compensacion(l.id))
             order by l.creado_en desc, l.id)
        from (select * from app.lote_importacion l2 where p_anio_id is null or l2.anio_id = p_anio_id
               order by l2.creado_en desc, l2.id limit v_limite offset v_desplazamiento) l
        join app.aula x on x.id = l.aula_id
        join app.anio_escolar a on a.id = l.anio_id), '[]'::jsonb));
end;
$$;

create function api.lote_compensacion_vista_previa(p_lote_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform app.exigir_personal(array['ADMIN'], false);
  return app.evaluar_compensacion_lote(p_lote_id);
end;
$$;

create function api.lote_compensar(p_operation_id uuid, p_lote_id uuid, p_motivo text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor app.cuenta;
  v_motivo text;
  v_contenido jsonb;
  v_previo jsonb;
  v_lote app.lote_importacion;
  v_eval jsonb;
  v_compensacion uuid;
  v_asig app.asignacion_estudiante;
  v_estado app.estado_diario;
  v_anuladas integer := 0;
  v_dias integer := 0;
  v_casos integer := 0;
  v_n integer;
  v_resumen jsonb;
  v_resultado jsonb;
begin
  v_actor := app.exigir_personal(array['ADMIN'], true);
  v_motivo := app.exigir_motivo(p_motivo);
  v_contenido := jsonb_build_object('lote_id', p_lote_id, 'motivo', v_motivo);
  v_previo := app.idempotencia_iniciar(p_operation_id, 'importacion.compensar', v_contenido);
  if v_previo is not null then
    return v_previo;
  end if;

  select * into v_lote from app.lote_importacion where id = p_lote_id for update;
  if not found then
    perform app.lanzar('lote_no_encontrado', 'No existe ese lote de importación.', 404);
  end if;
  if exists (select 1 from app.compensacion_lote where lote_id = p_lote_id) then
    perform app.lanzar('lote_ya_compensado', 'Ese lote ya fue compensado.', 409);
  end if;
  perform app.exigir_anio_modificable(app.anio_o_error(v_lote.anio_id));
  -- Bloquea las asignaciones del lote: un ingreso o un cambio simultáneo espera o se ve.
  perform 1 from app.asignacion_estudiante
   where id in (select asignacion_id from app.lote_fila where lote_id = p_lote_id and resultado <> 'OMITIDA')
   order by id for update;

  v_eval := app.evaluar_compensacion_lote(p_lote_id);
  if jsonb_array_length(v_eval -> 'filas') = 0 then
    perform app.lanzar('lote_sin_filas', 'El lote no aplicó ninguna fila: no hay nada que compensar.', 409);
  end if;
  if not (v_eval ->> 'compensable')::boolean then
    perform app.lanzar('compensacion_bloqueada',
      'No se puede compensar: ' || (v_eval ->> 'bloqueadas') || ' fila(s) tienen asistencia, regularizaciones, '
      || 'justificaciones, meses cerrados o movimientos posteriores. Revísalas en la vista previa.', 409);
  end if;

  insert into app.compensacion_lote (lote_id, motivo, actor_id, resumen)
  values (p_lote_id, v_motivo, v_actor.id, '{}'::jsonb)
  returning id into v_compensacion;

  for v_asig in select s.* from app.asignacion_estudiante s
                 where s.id in (select asignacion_id from app.lote_fila where lote_id = p_lote_id and resultado <> 'OMITIDA')
                 order by s.id loop
    insert into app.asignacion_anulada (id, estudiante_id, aula_id, anio_id, vigencia, origen, asignacion_anterior_id,
      causa_termino, motivo_termino, registrada_por, registrada_en, terminada_por, terminada_en,
      anulada_por, motivo_anulacion, compensacion_id)
    values (v_asig.id, v_asig.estudiante_id, v_asig.aula_id, v_asig.anio_id, v_asig.vigencia, v_asig.origen,
      v_asig.asignacion_anterior_id, v_asig.causa_termino, v_asig.motivo_termino, v_asig.registrada_por,
      v_asig.registrada_en, v_asig.terminada_por, v_asig.terminada_en, v_actor.id, v_motivo, v_compensacion);

    -- F derivadas del cierre: sin asignación no se exige asistencia (invariante 8).
    for v_estado in delete from app.estado_diario where asignacion_id = v_asig.id returning * loop
      insert into app.estado_diario_historial (estudiante_id, fecha, resultado_base, origen, clasificacion_final)
      values (v_estado.estudiante_id, v_estado.fecha, null, null, 'PENDIENTE');
      v_dias := v_dias + 1;
    end loop;

    update app.caso_revision
       set estado = 'DESCARTADO', resuelto_por = v_actor.id, resuelto_en = clock_timestamp(),
           resolucion = 'Lote de importación compensado: ' || v_motivo
     where estado = 'ABIERTO' and tipo = 'INCORPORACION_RETROACTIVA' and referencias ->> 'asignacion_id' = v_asig.id::text;
    get diagnostics v_n = row_count;
    v_casos := v_casos + v_n;

    -- El disparador del mes cerrado (y su bloqueo compartido) también rige aquí.
    delete from app.asignacion_estudiante where id = v_asig.id;
    v_anuladas := v_anuladas + 1;
  end loop;

  v_resumen := jsonb_build_object('asignaciones_anuladas', v_anuladas, 'dias_recalculados', v_dias,
                                  'casos_descartados', v_casos);
  update app.compensacion_lote set resumen = v_resumen where id = v_compensacion;
  perform app.auditar('importacion.compensar', 'lote_importacion', p_lote_id::text, v_lote.resumen,
    v_resumen || jsonb_build_object('compensacion_id', v_compensacion), v_motivo);
  v_resultado := app.evaluar_compensacion_lote(p_lote_id) || jsonb_build_object('resultado', v_resumen);
  perform app.idempotencia_registrar(p_operation_id, 'importacion.compensar', v_contenido, v_resultado);
  return v_resultado;
end;
$$;

-- -----------------------------------------------------------------------------
-- Ficha del estudiante: también sus asignaciones anuladas
-- -----------------------------------------------------------------------------
create or replace function app.detalle_estudiante(p_estudiante_id uuid)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select app.resumen_estudiante(e.id, true, app.fecha_escolar()) || jsonb_build_object(
    'creado_en', e.creado_en,
    'documentos', coalesce((select jsonb_agg(app.resumen_documento(d.id) order by d.estado desc, d.registrado_en, d.id)
                              from app.documento_estudiante d where d.estudiante_id = e.id), '[]'::jsonb),
    'asignaciones', coalesce((select jsonb_agg(app.resumen_asignacion_estudiante(s.id) order by lower(s.vigencia))
                                from app.asignacion_estudiante s where s.estudiante_id = e.id), '[]'::jsonb),
    'asignaciones_anuladas', coalesce((select jsonb_agg(jsonb_build_object(
                                 'id', n.id, 'aula', app.nombre_aula(x.grado, x.seccion), 'anio', a.anio,
                                 'inicio', lower(n.vigencia), 'fin', upper(n.vigencia) - 1,
                                 'anulada_en', n.anulada_en, 'anulada_por', app.nombre_cuenta(n.anulada_por),
                                 'motivo', n.motivo_anulacion) order by n.anulada_en)
                                 from app.asignacion_anulada n
                                 join app.aula x on x.id = n.aula_id
                                 join app.anio_escolar a on a.id = n.anio_id
                                where n.estudiante_id = e.id), '[]'::jsonb),
    'casos_abiertos', (select count(*) from app.caso_revision c
                        where c.estudiante_id = e.id and c.estado = 'ABIERTO'))
  from app.estudiante e
  where e.id = p_estudiante_id;
$$;

-- -----------------------------------------------------------------------------
-- Privilegios
-- -----------------------------------------------------------------------------
revoke all on table app.compensacion_lote, app.asignacion_anulada from public, anon, authenticated, service_role;
revoke all on function app.dependencias_asignacion(uuid) from public, anon, authenticated, service_role;
revoke all on function app.resumen_compensacion(uuid) from public, anon, authenticated, service_role;
revoke all on function app.evaluar_compensacion_lote(uuid) from public, anon, authenticated, service_role;
revoke all on function app.detalle_estudiante(uuid) from public, anon, authenticated, service_role;
revoke all on function api.lotes_importacion_listar(uuid, integer, integer) from public, anon, authenticated, service_role;
revoke all on function api.lote_compensacion_vista_previa(uuid) from public, anon, authenticated, service_role;
revoke all on function api.lote_compensar(uuid, uuid, text) from public, anon, authenticated, service_role;
grant execute on function api.lotes_importacion_listar(uuid, integer, integer) to authenticated;
grant execute on function api.lote_compensacion_vista_previa(uuid) to authenticated;
grant execute on function api.lote_compensar(uuid, uuid, text) to authenticated;
