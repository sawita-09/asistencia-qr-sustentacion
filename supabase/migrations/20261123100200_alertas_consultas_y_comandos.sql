-- =============================================================================
-- Alertas tempranas de asistencia: consultas y comandos (F14, B1)
-- Requisitos: RF-ALE-04 a 07 · Base Maestra §5 y §6.16 · N-205, N-206, N-207 · ADR-17
-- Qué hace:   expone la bandeja (listar con filtros y contador de abiertas), el
--             detalle, el estado del cálculo, y los comandos revisar, descartar,
--             recalcular y configurar (idempotentes y auditados). Quién ve: el
--             administrador todo, el auxiliar los años no cerrados, el tutor solo
--             lectura de sus aulas de tutoría; la familia y el docente de curso, nada.
--             La auditoría legible reconoce las entidades nuevas.
-- Reversión:  `drop function` de las funciones de este archivo y volver a la versión
--             anterior de app.etiqueta_auditoria (migración 20261114100000).
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Ámbito del actor (§5, N-205): qué alertas puede ver.
-- -----------------------------------------------------------------------------
create function app.alerta_ambito(p_actor app.cuenta, out todo boolean, out cerrados boolean, out tutorias uuid[])
language plpgsql
set search_path = ''
as $$
declare
  v_roles text[] := app.roles_vigentes(p_actor.id);
begin
  if v_roles && array['ADMIN'] then
    todo := true; cerrados := true; tutorias := null;
  elsif v_roles && array['AUXILIAR'] then
    todo := true; cerrados := false; tutorias := null;
  else
    todo := false; cerrados := false;
    tutorias := coalesce((select array_agg(a) from app.aulas_asignadas(p_actor.id, app.fecha_escolar(), 'TUTORIA') a), '{}');
    if cardinality(tutorias) = 0 then
      perform app.lanzar('permiso_denegado', 'Solo los tutores consultan las alertas de sus aulas de tutoría.', 403);
    end if;
  end if;
end;
$$;

create function app.alerta_visible(p_alerta app.alerta_asistencia, p_todo boolean, p_cerrados boolean, p_tutorias uuid[])
returns boolean
language sql
stable
set search_path = ''
as $$
  select (p_todo or p_alerta.aula_id = any (coalesce(p_tutorias, '{}')))
     and (p_cerrados or exists (select 1 from app.anio_escolar y where y.id = p_alerta.anio_id and y.estado <> 'CERRADO'));
$$;

-- -----------------------------------------------------------------------------
-- 2. Resumen de una alerta para la interfaz. Las cifras completas solo en el detalle.
-- -----------------------------------------------------------------------------
create function app.resumen_alerta(p_id uuid, p_detalle boolean)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object(
    'id', a.id, 'tipo', a.tipo, 'estado', a.estado, 'nivel', a.nivel,
    'desde', a.desde, 'hasta', a.hasta, 'explicacion', a.explicacion,
    'detectada_en', a.detectada_en, 'actualizada_en', a.actualizada_en, 'actualizaciones', a.actualizaciones,
    'cerrada_en', a.cerrada_en, 'cerrada_por', app.nombre_cuenta(a.cerrada_por),
    'nota', a.nota, 'motivo', a.motivo, 'motivo_caducidad', a.motivo_caducidad,
    'estudiante', case when e.id is null then null else jsonb_build_object(
      'id', e.id, 'codigo', e.codigo, 'apellidos', e.apellidos, 'nombres', e.nombres) end,
    'aula', jsonb_build_object('id', x.id, 'nombre', app.nombre_aula(x.grado, x.seccion)),
    'anio', jsonb_build_object('id', y.id, 'anio', y.anio, 'estado', y.estado),
    'cifras', case when p_detalle then a.cifras end)
  from app.alerta_asistencia a
  join app.aula x on x.id = a.aula_id
  join app.anio_escolar y on y.id = a.anio_id
  left join app.estudiante e on e.id = a.estudiante_id
  where a.id = p_id;
$$;

create function app.alerta_o_error(p_id uuid, p_todo boolean, p_cerrados boolean, p_tutorias uuid[])
returns app.alerta_asistencia
language plpgsql
set search_path = ''
as $$
declare
  v_alerta app.alerta_asistencia;
begin
  select * into v_alerta from app.alerta_asistencia where id = p_id;
  if v_alerta.id is null or not app.alerta_visible(v_alerta, p_todo, p_cerrados, p_tutorias) then
    perform app.lanzar('alerta_no_encontrada', 'La alerta no existe.', 404);
  end if;
  return v_alerta;
end;
$$;

-- -----------------------------------------------------------------------------
-- 3. Bandeja (RF-ALE-04): filtros por estado, tipo, nivel, aula y estudiante; el
--    contador de abiertas visibles no depende de los filtros.
-- -----------------------------------------------------------------------------
create function api.alertas_listar(
  p_estado text default 'ABIERTA',
  p_tipo text default null,
  p_nivel text default null,
  p_aula_id uuid default null,
  p_estudiante_id uuid default null,
  p_limite integer default 50,
  p_desplazamiento integer default 0
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor app.cuenta;
  v_ambito record;
  v_limite integer := least(greatest(coalesce(p_limite, 50), 1), 100);
  v_desplazamiento integer := greatest(coalesce(p_desplazamiento, 0), 0);
begin
  v_actor := app.exigir_personal(array['ADMIN', 'AUXILIAR', 'DOCENTE'], false);
  v_ambito := app.alerta_ambito(v_actor);
  if p_estado is not null and p_estado not in ('ABIERTA', 'REVISADA', 'DESCARTADA', 'CADUCADA') then
    perform app.lanzar('estado_invalido', 'El estado debe ser ABIERTA, REVISADA, DESCARTADA o CADUCADA.', 422);
  end if;
  if p_tipo is not null and p_tipo not in ('FALTAS', 'TARDANZAS', 'RACHA_FALTAS', 'AULA_FALTAS') then
    perform app.lanzar('tipo_invalido', 'El tipo de alerta no existe.', 422);
  end if;
  if p_nivel is not null and p_nivel not in ('ALTA', 'MEDIA') then
    perform app.lanzar('nivel_invalido', 'El nivel debe ser ALTA o MEDIA.', 422);
  end if;
  return (
    with visibles as (
      select a.*
        from app.alerta_asistencia a
       where app.alerta_visible(a, v_ambito.todo, v_ambito.cerrados, v_ambito.tutorias)
    ),
    filtradas as (
      select v.*
        from visibles v
       where (p_estado is null or v.estado = p_estado)
         and (p_tipo is null or v.tipo = p_tipo)
         and (p_nivel is null or v.nivel = p_nivel)
         and (p_aula_id is null or v.aula_id = p_aula_id)
         and (p_estudiante_id is null or v.estudiante_id = p_estudiante_id)
    )
    select jsonb_build_object(
      'total', (select count(*) from filtradas),
      'abiertas', (select count(*) from visibles where estado = 'ABIERTA'),
      'limite', v_limite,
      'desplazamiento', v_desplazamiento,
      'filas', coalesce((
        select jsonb_agg(app.resumen_alerta(t.id, false) order by t.orden)
          from (select f.id, row_number() over (
                         order by case when f.estado = 'ABIERTA' then 0 else 1 end,
                                  case when f.nivel = 'ALTA' then 0 else 1 end,
                                  coalesce(f.cerrada_en, f.actualizada_en) desc, f.id) as orden
                  from filtradas f
                 order by orden
                 limit v_limite offset v_desplazamiento) t), '[]'::jsonb)));
end;
$$;

-- -----------------------------------------------------------------------------
-- 4. Detalle (cifras completas y acciones del actor).
-- -----------------------------------------------------------------------------
create function api.alerta_detalle(p_alerta_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor app.cuenta;
  v_ambito record;
  v_alerta app.alerta_asistencia;
  v_actua boolean;
begin
  v_actor := app.exigir_personal(array['ADMIN', 'AUXILIAR', 'DOCENTE'], false);
  v_ambito := app.alerta_ambito(v_actor);
  v_alerta := app.alerta_o_error(p_alerta_id, v_ambito.todo, v_ambito.cerrados, v_ambito.tutorias);
  v_actua := v_ambito.todo and v_alerta.estado = 'ABIERTA';
  return app.resumen_alerta(v_alerta.id, true)
      || jsonb_build_object('acciones', jsonb_build_object('revisar', v_actua, 'descartar', v_actua));
end;
$$;

create function app.resumen_alerta_ejecucion(p_id uuid)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object(
    'id', e.id, 'instante', e.instante, 'fecha', e.fecha, 'origen', e.origen, 'actor', app.nombre_cuenta(e.actor_id),
    'estado', e.estado, 'estudiantes', e.estudiantes, 'aulas', e.aulas, 'nuevas', e.nuevas,
    'actualizadas', e.actualizadas, 'caducadas', e.caducadas, 'duracion_ms', e.duracion_ms, 'error', e.error)
  from app.alerta_ejecucion e where e.id = p_id;
$$;

-- -----------------------------------------------------------------------------
-- 5. Estado del cálculo (N-207): interruptor, parámetros, última ejecución y las
--    diez últimas. Sin datos de estudiantes.
-- -----------------------------------------------------------------------------
create function api.alertas_estado()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor app.cuenta;
begin
  v_actor := app.exigir_personal(array['ADMIN', 'AUXILIAR', 'DOCENTE'], false);
  perform app.alerta_ambito(v_actor);
  return (
    select jsonb_build_object(
      'activa', c.activa,
      'actualizada_en', c.actualizada_en,
      'actualizada_por', app.nombre_cuenta(c.actualizada_por),
      'configuracion', jsonb_build_object(
        'ventana_reciente', c.ventana_reciente, 'ventana_reciente_minima', c.ventana_reciente_minima,
        'ventana_base', c.ventana_base, 'minimo_base_propia', c.minimo_base_propia,
        'minimo_base_aula_dias', c.minimo_base_aula_dias, 'pseudo_dias', c.pseudo_dias,
        'probabilidad_minima', c.probabilidad_minima, 'umbral_probabilidad', c.umbral_probabilidad,
        'umbral_probabilidad_alta', c.umbral_probabilidad_alta, 'minimo_eventos', c.minimo_eventos,
        'eventos_nivel_alta', c.eventos_nivel_alta, 'factor_minimo', c.factor_minimo, 'racha_minima', c.racha_minima,
        'vigencia_dias', c.vigencia_dias, 'aula_dia_atipico_pct', c.aula_dia_atipico_pct,
        'aula_minimo_estudiantes', c.aula_minimo_estudiantes, 'aula_ventana_reciente', c.aula_ventana_reciente,
        'aula_ventana_base', c.aula_ventana_base, 'aula_desviacion_minima', c.aula_desviacion_minima,
        'aula_z', c.aula_z, 'aula_diferencia_puntos', c.aula_diferencia_puntos),
      'ultima', (select app.resumen_alerta_ejecucion(e.id) from app.alerta_ejecucion e
                  order by e.instante desc limit 1),
      'ejecuciones', coalesce((select jsonb_agg(app.resumen_alerta_ejecucion(e.id) order by e.instante desc)
                                 from (select id, instante from app.alerta_ejecucion order by instante desc limit 10) e), '[]'::jsonb))
    from app.alerta_configuracion c);
end;
$$;

-- -----------------------------------------------------------------------------
-- 6. Comandos (N-205, N-206): revisar (nota opcional) y descartar (motivo).
-- -----------------------------------------------------------------------------
create function app.alerta_cerrar(
  p_operation_id uuid, p_alerta_id uuid, p_estado text, p_texto text
)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_actor app.cuenta;
  v_comando text := case p_estado when 'REVISADA' then 'alerta.revisar' else 'alerta.descartar' end;
  v_contenido jsonb;
  v_previo jsonb;
  v_alerta app.alerta_asistencia;
  v_resultado jsonb;
begin
  v_actor := app.exigir_personal(array['ADMIN', 'AUXILIAR'], true);
  v_contenido := jsonb_build_object('alerta_id', p_alerta_id, 'texto', p_texto);
  v_previo := app.idempotencia_iniciar(p_operation_id, v_comando, v_contenido);
  if v_previo is not null then
    return v_previo;
  end if;
  -- Primero se bloquea la fila y después se revisa su estado.
  select * into v_alerta from app.alerta_asistencia where id = p_alerta_id for update;
  if v_alerta.id is null then
    perform app.lanzar('alerta_no_encontrada', 'La alerta no existe.', 404);
  end if;
  if v_alerta.estado <> 'ABIERTA' then
    perform app.lanzar('alerta_ya_cerrada',
      case v_alerta.estado
        when 'REVISADA' then 'La alerta ya fue marcada como revisada por ' || coalesce(app.nombre_cuenta(v_alerta.cerrada_por), 'otra persona') || '.'
        when 'DESCARTADA' then 'La alerta ya fue descartada por ' || coalesce(app.nombre_cuenta(v_alerta.cerrada_por), 'otra persona') || '.'
        else 'La alerta ya caducó: el patrón dejó de cumplirse o el estudiante dejó el aula.' end, 409);
  end if;
  update app.alerta_asistencia
     set estado = p_estado, cerrada_en = clock_timestamp(), cerrada_por = v_actor.id,
         nota = case when p_estado = 'REVISADA' then p_texto end,
         motivo = case when p_estado = 'DESCARTADA' then p_texto end
   where id = p_alerta_id;
  perform app.auditar(case p_estado when 'REVISADA' then 'alerta.revisar' else 'alerta.descartar' end,
    'alerta_asistencia', p_alerta_id::text,
    jsonb_build_object('estado', v_alerta.estado, 'tipo', v_alerta.tipo, 'nivel', v_alerta.nivel),
    jsonb_build_object('estado', p_estado, 'tipo', v_alerta.tipo, 'nivel', v_alerta.nivel), p_texto);
  v_resultado := app.resumen_alerta(p_alerta_id, true)
    || jsonb_build_object('acciones', jsonb_build_object('revisar', false, 'descartar', false));
  perform app.idempotencia_registrar(p_operation_id, v_comando, v_contenido, v_resultado);
  return v_resultado;
end;
$$;

create function api.alerta_revisar(p_operation_id uuid, p_alerta_id uuid, p_nota text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_nota text := nullif(pg_catalog.btrim(coalesce(p_nota, '')), '');
begin
  if v_nota is not null and char_length(v_nota) > 500 then
    perform app.lanzar('nota_invalida', 'La nota tiene un máximo de 500 caracteres.', 422);
  end if;
  return app.alerta_cerrar(p_operation_id, p_alerta_id, 'REVISADA', v_nota);
end;
$$;

create function api.alerta_descartar(p_operation_id uuid, p_alerta_id uuid, p_motivo text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  return app.alerta_cerrar(p_operation_id, p_alerta_id, 'DESCARTADA', app.exigir_motivo(p_motivo));
end;
$$;

-- -----------------------------------------------------------------------------
-- 7. Recalcular ahora (N-207): la misma ejecución que pg_cron, con el actor.
-- -----------------------------------------------------------------------------
create function api.alertas_recalcular(p_operation_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor app.cuenta;
  v_contenido jsonb;
  v_previo jsonb;
  v_resultado jsonb;
begin
  v_actor := app.exigir_personal(array['ADMIN', 'AUXILIAR'], true);
  v_contenido := jsonb_build_object('fecha', app.fecha_escolar());
  v_previo := app.idempotencia_iniciar(p_operation_id, 'alerta.recalcular', v_contenido);
  if v_previo is not null then
    return v_previo;
  end if;
  v_resultado := app.alertas_ejecutar(clock_timestamp(), 'MANUAL', v_actor.id);
  perform app.auditar('alerta.recalcular', 'alerta_ejecucion', v_resultado ->> 'ejecucion_id', null, v_resultado);
  perform app.idempotencia_registrar(p_operation_id, 'alerta.recalcular', v_contenido, v_resultado);
  return v_resultado;
end;
$$;

-- -----------------------------------------------------------------------------
-- 8. Interruptor (N-207): solo el administrador, con motivo.
-- -----------------------------------------------------------------------------
create function api.alertas_configurar(p_operation_id uuid, p_activa boolean, p_motivo text)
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
  v_antes app.alerta_configuracion;
  v_resultado jsonb;
begin
  v_actor := app.exigir_personal(array['ADMIN'], true);
  v_motivo := app.exigir_motivo(p_motivo);
  if p_activa is null then
    perform app.lanzar('configuracion_invalida', 'Indica si las alertas quedan activas o no.', 422);
  end if;
  v_contenido := jsonb_build_object('activa', p_activa, 'motivo', v_motivo);
  v_previo := app.idempotencia_iniciar(p_operation_id, 'alerta.configurar', v_contenido);
  if v_previo is not null then
    return v_previo;
  end if;
  select * into v_antes from app.alerta_configuracion for update;
  update app.alerta_configuracion
     set activa = p_activa, actualizada_por = v_actor.id, actualizada_en = clock_timestamp(), motivo = v_motivo;
  perform app.auditar('alerta.configurar', 'alerta_configuracion', 'unico',
    jsonb_build_object('activa', v_antes.activa), jsonb_build_object('activa', p_activa), v_motivo);
  v_resultado := jsonb_build_object('activa', p_activa, 'actualizada_en', clock_timestamp(),
                                    'actualizada_por', app.nombre_cuenta(v_actor.id));
  perform app.idempotencia_registrar(p_operation_id, 'alerta.configurar', v_contenido, v_resultado);
  return v_resultado;
end;
$$;

-- -----------------------------------------------------------------------------
-- 9. Auditoría legible (N-176): «sobre qué» de las entidades nuevas. Misma firma y
--    cuerpo que 20261114100000, más las alertas.
-- -----------------------------------------------------------------------------
create or replace function app.etiqueta_auditoria(p_entidad text, p_entidad_id text)
returns text
language plpgsql
stable
set search_path = ''
as $$
declare
  v_id uuid;
  v_estudiante uuid;
  v_aula uuid;
  v_texto text;
begin
  if p_entidad = 'alerta_configuracion' then
    return 'Alertas de asistencia';
  end if;
  if p_entidad_id is null
     or p_entidad_id !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    return null;
  end if;
  v_id := p_entidad_id::uuid;

  case p_entidad
    when 'cuenta', 'usuario' then
      return app.nombre_cuenta(v_id);
    when 'aula' then
      return (select app.nombre_aula(x.grado, x.seccion) from app.aula x where x.id = v_id);
    when 'anio_escolar' then
      return (select 'Año ' || a.anio from app.anio_escolar a where a.id = v_id);
    when 'asignacion_docente' then
      return (select app.nombre_cuenta(d.cuenta_id) || ' · ' || app.nombre_aula(x.grado, x.seccion)
                from app.asignacion_docente d join app.aula x on x.id = d.aula_id where d.id = v_id);
    when 'incidencia' then
      return (select app.nombre_aula(x.grado, x.seccion)
                from app.incidencia i join app.aula x on x.id = i.aula_id where i.id = v_id);
    when 'alerta_ejecucion' then
      return (select 'Cálculo de alertas · ' || pg_catalog.to_char(e.fecha, 'DD/MM/YYYY') from app.alerta_ejecucion e where e.id = v_id);
    when 'alerta_asistencia' then
      select a.estudiante_id, a.aula_id into v_estudiante, v_aula from app.alerta_asistencia a where a.id = v_id;
      if v_estudiante is null and v_aula is not null then
        return (select app.nombre_aula(x.grado, x.seccion) from app.aula x where x.id = v_aula);
      end if;
    when 'estudiante' then
      v_estudiante := v_id;
    when 'hecho_asistencia' then
      select h.estudiante_id, h.aula_id into v_estudiante, v_aula from app.hecho_asistencia h where h.id = v_id;
    when 'caso_revision' then
      select c.estudiante_id, c.aula_id into v_estudiante, v_aula from app.caso_revision c where c.id = v_id;
    when 'vinculo_apoderado' then
      select v.estudiante_id, v.aula_id into v_estudiante, v_aula from app.vinculo_apoderado v where v.id = v_id;
    when 'asignacion_estudiante' then
      select s.estudiante_id, s.aula_id into v_estudiante, v_aula from app.asignacion_estudiante s where s.id = v_id;
    when 'suspension' then
      select s.estudiante_id into v_estudiante from app.suspension s where s.id = v_id;
    when 'justificacion' then
      select j.estudiante_id into v_estudiante from app.justificacion j where j.id = v_id;
    when 'regularizacion' then
      select r.estudiante_id into v_estudiante from app.regularizacion r where r.id = v_id;
    when 'documento_estudiante' then
      select d.estudiante_id into v_estudiante from app.documento_estudiante d where d.id = v_id;
    when 'credencial' then
      select c.estudiante_id into v_estudiante from app.credencial c where c.id = v_id;
    else
      return null;
  end case;

  select e.apellidos || ', ' || e.nombres into v_texto from app.estudiante e where e.id = v_estudiante;
  if v_texto is not null and v_aula is not null then
    v_texto := v_texto || ' (' || (select app.nombre_aula(x.grado, x.seccion) from app.aula x where x.id = v_aula) || ')';
  end if;
  return v_texto;
end;
$$;

-- -----------------------------------------------------------------------------
-- 10. Privilegios.
-- -----------------------------------------------------------------------------
revoke all on function app.alerta_ambito(app.cuenta) from public, anon, authenticated, service_role;
revoke all on function app.alerta_visible(app.alerta_asistencia, boolean, boolean, uuid[]) from public, anon, authenticated, service_role;
revoke all on function app.resumen_alerta(uuid, boolean) from public, anon, authenticated, service_role;
revoke all on function app.alerta_o_error(uuid, boolean, boolean, uuid[]) from public, anon, authenticated, service_role;
revoke all on function app.resumen_alerta_ejecucion(uuid) from public, anon, authenticated, service_role;
revoke all on function app.alerta_cerrar(uuid, uuid, text, text) from public, anon, authenticated, service_role;
revoke all on function app.etiqueta_auditoria(text, text) from public, anon, authenticated, service_role;
revoke all on function api.alertas_listar(text, text, text, uuid, uuid, integer, integer) from public, anon, authenticated, service_role;
revoke all on function api.alerta_detalle(uuid) from public, anon, authenticated, service_role;
revoke all on function api.alertas_estado() from public, anon, authenticated, service_role;
revoke all on function api.alerta_revisar(uuid, uuid, text) from public, anon, authenticated, service_role;
revoke all on function api.alerta_descartar(uuid, uuid, text) from public, anon, authenticated, service_role;
revoke all on function api.alertas_recalcular(uuid) from public, anon, authenticated, service_role;
revoke all on function api.alertas_configurar(uuid, boolean, text) from public, anon, authenticated, service_role;
grant execute on function api.alertas_listar(text, text, text, uuid, uuid, integer, integer) to authenticated;
grant execute on function api.alerta_detalle(uuid) to authenticated;
grant execute on function api.alertas_estado() to authenticated;
grant execute on function api.alerta_revisar(uuid, uuid, text) to authenticated;
grant execute on function api.alerta_descartar(uuid, uuid, text) to authenticated;
grant execute on function api.alertas_recalcular(uuid) to authenticated;
grant execute on function api.alertas_configurar(uuid, boolean, text) to authenticated;
