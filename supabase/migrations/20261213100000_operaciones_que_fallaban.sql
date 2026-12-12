-- =============================================================================
-- Tres operaciones que fallaban con un error interno en vez de terminar o explicar
-- Requisitos: RF-DAT-01 (limpieza de años, N-191) · RF-IMP-09 (deshacer importación, N-38/N-39)
--             · horarios versionados (Base §6.3)
-- Qué corrige (hallado en la revisión del código del 11/12-12-2026):
--   1. api.anio_limpiar fallaba siempre con un año real: borraba el historial de las
--      incidencias (un disparador lo prohíbe), las autorizaciones de movimiento antes que
--      los hechos que apuntan a ellas y las regularizaciones antes que los estados diarios
--      que apuntan a ellas. Ahora marca el año primero, borra en el orden de las
--      referencias, y el disparador del historial deja borrar solo si el año de la
--      incidencia ya está marcado como limpiado.
--   2. api.horario_excepcion_eliminar daba un error de clave foránea (502) si la excepción
--      ya se había usado en un ingreso o en un día. Ahora responde 409 «excepcion_en_uso».
--      No cambia qué se puede eliminar: solo cómo se dice.
--   3. app.dependencias_asignacion no contaba los ingresos anulados, que siguen guardados
--      y apuntan a la asignación: «Deshacer importación» pasaba la revisión y fallaba al
--      borrar (502). Ahora se informan aparte («ingresos_anulados») y bloquean el lote.
-- Mismas firmas: los privilegios se conservan; se reafirman al final por la regla del proyecto.
-- =============================================================================

CREATE OR REPLACE FUNCTION app.impedir_modificar_historial_incidencia()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
begin
  -- Única salida: la limpieza de un año cerrado (api.anio_limpiar marca el año antes de borrar).
  if tg_op = 'DELETE' and tg_level = 'ROW' and exists (
       select 1 from app.incidencia i
         join app.aula x on x.id = i.aula_id
         join app.anio_escolar a on a.id = x.anio_id
        where i.id = old.incidencia_id and a.limpiado_en is not null) then
    return old;
  end if;
  perform app.lanzar('historial_inmutable', 'El historial de la incidencia no se puede modificar ni eliminar.', 403);
  return null;
end;
$function$;

CREATE OR REPLACE FUNCTION app.dependencias_asignacion(p_asignacion_id uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  with a as (select * from app.asignacion_estudiante where id = p_asignacion_id),
  d as (
    select
      (select count(*) from app.hecho_asistencia h, a
        where h.asignacion_id = a.id and h.anulado_en is null)::int as ingresos,
      (select count(*) from app.hecho_asistencia h, a
        where h.asignacion_id = a.id and h.anulado_en is not null)::int as ingresos_anulados,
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
    'ingresos', d.ingresos, 'ingresos_anulados', d.ingresos_anulados, 'regularizaciones', d.regularizaciones, 'justificaciones', d.justificaciones,
    'meses_cerrados', d.meses_cerrados, 'movimiento_posterior', d.movimiento_posterior,
    'dias_derivados', d.dias_derivados,
    'bloqueada', d.ingresos > 0 or d.ingresos_anulados > 0 or d.regularizaciones > 0 or d.justificaciones > 0
                 or jsonb_array_length(d.meses_cerrados) > 0 or d.movimiento_posterior)
  from d;
$function$;

CREATE OR REPLACE FUNCTION api.horario_excepcion_eliminar(p_operation_id uuid, p_excepcion_id uuid, p_motivo text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_motivo text;
  v_contenido jsonb;
  v_previo jsonb;
  v_antes jsonb;
  v_anio_id uuid;
begin
  perform app.exigir_personal(array['ADMIN', 'AUXILIAR'], true);
  v_motivo := app.exigir_motivo(p_motivo);
  v_contenido := jsonb_build_object('excepcion_id', p_excepcion_id, 'motivo', v_motivo);
  v_previo := app.idempotencia_iniciar(p_operation_id, 'horario.excepcion_eliminar', v_contenido);
  if v_previo is not null then
    return v_previo;
  end if;

  select anio_id into v_anio_id from app.horario_excepcion where id = p_excepcion_id for update;
  if not found then
    perform app.lanzar('excepcion_no_encontrada', 'No existe esa excepción de horario.', 404);
  end if;
  perform app.exigir_anio_modificable(app.anio_o_error(v_anio_id));
  -- Los registros de ese día guardan con qué horario se clasificaron: si alguno apunta a esta
  -- excepción, eliminarla los dejaría sin su regla (y la base lo impide con una clave foránea).
  if exists (select 1 from app.hecho_asistencia where horario_excepcion_id = p_excepcion_id)
     or exists (select 1 from app.estado_diario where horario_excepcion_id = p_excepcion_id) then
    perform app.lanzar('excepcion_en_uso',
      'Este horario especial ya se usó para registrar asistencia y no se puede eliminar.', 409);
  end if;
  v_antes := app.resumen_horario_excepcion(p_excepcion_id);
  delete from app.horario_excepcion where id = p_excepcion_id;
  perform app.auditar('horario.excepcion_eliminar', 'horario_excepcion', p_excepcion_id::text, v_antes, null, v_motivo);
  perform app.idempotencia_registrar(p_operation_id, 'horario.excepcion_eliminar', v_contenido, v_antes);
  return v_antes;
end;
$function$;

CREATE OR REPLACE FUNCTION api.anio_limpiar(p_operation_id uuid, p_anio_id uuid, p_exportacion_id uuid, p_motivo text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_actor app.cuenta;
  v_motivo text;
  v_anio app.anio_escolar;
  v_exportacion app.exportacion_anio;
  v_elegibilidad jsonb;
  v_contenido jsonb;
  v_previo jsonb;
  v_cerrado_en timestamptz;
  v_aulas uuid[];
  v_justificaciones uuid[];
  v_borrado jsonb := '{}'::jsonb;
  v_n integer;
  v_resumen integer;
  v_seudonimizadas integer;
  v_resultado jsonb;
begin
  v_actor := app.exigir_personal(array['ADMIN'], true);
  v_motivo := app.exigir_motivo(p_motivo);
  v_contenido := jsonb_build_object('anio_id', p_anio_id, 'exportacion_id', p_exportacion_id, 'motivo', v_motivo);
  v_previo := app.idempotencia_iniciar(p_operation_id, 'anio.limpiar', v_contenido);
  if v_previo is not null then
    return v_previo;
  end if;

  -- Primero se bloquea la fila del año y después se revisa (lección de F13a).
  perform 1 from app.anio_escolar where id = p_anio_id for update;
  v_anio := app.anio_o_error(p_anio_id);
  v_elegibilidad := app.anio_limpieza_elegibilidad(v_anio);
  if v_anio.limpiado_en is not null then
    perform app.lanzar('anio_ya_limpiado', 'Este año ya fue limpiado.', 409);
  end if;
  if v_anio.estado <> 'CERRADO' then
    perform app.lanzar('anio_no_cerrado', 'Solo se limpia un año cerrado.', 409);
  end if;
  if not (v_elegibilidad ->> 'elegible')::boolean then
    perform app.lanzar('anio_en_conservacion',
      'Este año todavía no se puede limpiar: la política de conservación de la institución pide más años cerrados después de él.', 409);
  end if;

  -- Exportación verificada: del mismo año y posterior a su último cierre.
  select * into v_exportacion from app.exportacion_anio where id = p_exportacion_id;
  if v_exportacion.id is null then
    perform app.lanzar('exportacion_requerida', 'Antes de limpiar hay que exportar el año y archivar la exportación.', 409);
  end if;
  if v_exportacion.anio_id <> p_anio_id then
    perform app.lanzar('exportacion_de_otro_anio', 'La exportación indicada no corresponde a este año.', 409);
  end if;
  select max(ocurrido_en) into v_cerrado_en from app.auditoria
   where accion = 'anio.cerrar' and entidad = 'anio_escolar' and entidad_id = p_anio_id::text;
  if v_cerrado_en is not null and v_exportacion.generada_en < v_cerrado_en then
    perform app.lanzar('exportacion_anterior_al_cierre', 'La exportación es anterior al último cierre del año: vuelve a exportar.', 409);
  end if;

  select coalesce(array_agg(id), '{}') into v_aulas from app.aula where anio_id = p_anio_id;

  -- a) Resumen agregado por aula y mes, antes de borrar.
  insert into app.resumen_anio_aula_mes
    (anio_id, aula_id, grado, seccion, mes, estudiantes, puntuales, tardanzas, tardanzas_justificadas, faltas, justificadas, pendientes)
  select p_anio_id, e.aula_id, a.grado, a.seccion, date_trunc('month', e.fecha)::date,
         count(distinct e.estudiante_id),
         count(*) filter (where e.clasificacion_final = 'PUNTUAL'),
         count(*) filter (where e.clasificacion_final = 'TARDANZA'),
         count(*) filter (where e.clasificacion_final = 'TARDANZA_JUSTIFICADA'),
         count(*) filter (where e.clasificacion_final = 'FALTA'),
         count(*) filter (where e.clasificacion_final = 'JUSTIFICADA'),
         count(*) filter (where e.clasificacion_final = 'PENDIENTE')
    from app.estado_diario e join app.aula a on a.id = e.aula_id
   where e.aula_id = any (v_aulas)
   group by e.aula_id, a.grado, a.seccion, date_trunc('month', e.fecha)
  on conflict (aula_id, mes) do nothing;
  get diagnostics v_resumen = row_count;

  -- b) Seudonimizar las instantáneas: quedan el UUID, el orden y las celdas.
  update app.cierre_mensual_fila f set apellidos = '', nombres = '', documento = null
    from app.cierre_mensual c
   where c.id = f.cierre_id and c.aula_id = any (v_aulas)
     and (f.apellidos <> '' or f.nombres <> '' or f.documento is not null);
  get diagnostics v_seudonimizadas = row_count;

  -- c0) Marcar el año antes de borrar: el historial de las incidencias solo se deja borrar
  -- cuando su año ya está marcado como limpiado (app.impedir_modificar_historial_incidencia).
  update app.anio_escolar
     set limpiado_en = clock_timestamp(), limpiado_por = v_actor.id, exportacion_id = p_exportacion_id
   where id = p_anio_id;

  -- c) Borrar los registros operativos del año, respetando las referencias: los estados
  -- antes que las regularizaciones, y los hechos antes que las autorizaciones de movimiento.
  delete from app.entrega where outbox_id in (select id from app.outbox where fecha between v_anio.inicio and v_anio.fin);
  delete from app.outbox where fecha between v_anio.inicio and v_anio.fin;
  get diagnostics v_n = row_count; v_borrado := v_borrado || jsonb_build_object('avisos', v_n);

  -- Alertas de asistencia del año (N-208).
  delete from app.alerta_asistencia where anio_id = p_anio_id;
  get diagnostics v_n = row_count; v_borrado := v_borrado || jsonb_build_object('alertas', v_n);

  delete from app.incidencia_evento where incidencia_id in (select id from app.incidencia where aula_id = any (v_aulas));
  delete from app.incidencia_destinatario where incidencia_id in (select id from app.incidencia where aula_id = any (v_aulas));
  delete from app.incidencia_estudiante where incidencia_id in (select id from app.incidencia where aula_id = any (v_aulas));
  delete from app.incidencia where aula_id = any (v_aulas);
  get diagnostics v_n = row_count; v_borrado := v_borrado || jsonb_build_object('incidencias', v_n);

  delete from app.caso_revision
   where aula_id = any (v_aulas) or (aula_id is null and desde between v_anio.inicio and v_anio.fin);
  get diagnostics v_n = row_count; v_borrado := v_borrado || jsonb_build_object('casos', v_n);

  delete from app.tarea_ejecucion where aula_id = any (v_aulas);

  delete from app.suspension_excepcion
   where suspension_id in (select id from app.suspension where desde >= v_anio.inicio and hasta <= v_anio.fin);
  delete from app.suspension where desde >= v_anio.inicio and hasta <= v_anio.fin;
  get diagnostics v_n = row_count; v_borrado := v_borrado || jsonb_build_object('suspensiones', v_n);

  delete from app.estado_diario_historial where fecha between v_anio.inicio and v_anio.fin;
  delete from app.estado_diario where aula_id = any (v_aulas);
  get diagnostics v_n = row_count; v_borrado := v_borrado || jsonb_build_object('estados', v_n);

  delete from app.regularizacion where fecha between v_anio.inicio and v_anio.fin;
  get diagnostics v_n = row_count; v_borrado := v_borrado || jsonb_build_object('regularizaciones', v_n);

  -- Justificaciones: se borran las fechas del año y después las justificaciones que se
  -- quedaron sin fechas (las que también cubrían otro año se conservan).
  with borradas as (
    delete from app.justificacion_fecha where fecha between v_anio.inicio and v_anio.fin
    returning justificacion_id)
  select coalesce(array_agg(distinct justificacion_id), '{}') into v_justificaciones from borradas;
  delete from app.justificacion j
   where j.id = any (v_justificaciones)
     and not exists (select 1 from app.justificacion_fecha f where f.justificacion_id = j.id)
     and not exists (select 1 from app.regularizacion r where r.justificacion_id = j.id);
  get diagnostics v_n = row_count; v_borrado := v_borrado || jsonb_build_object('justificaciones', v_n);

  delete from app.hecho_asistencia where aula_id = any (v_aulas);
  get diagnostics v_n = row_count; v_borrado := v_borrado || jsonb_build_object('hechos', v_n);

  delete from app.autorizacion_movimiento_estudiante
   where autorizacion_id in (select id from app.autorizacion_movimiento where fecha between v_anio.inicio and v_anio.fin);
  delete from app.autorizacion_movimiento where fecha between v_anio.inicio and v_anio.fin;
  get diagnostics v_n = row_count; v_borrado := v_borrado || jsonb_build_object('movimientos', v_n);

  delete from app.cierre_diario where aula_id = any (v_aulas);
  get diagnostics v_n = row_count; v_borrado := v_borrado || jsonb_build_object('cierres_diarios', v_n);

  delete from app.asignacion_anulada where anio_id = p_anio_id;
  delete from app.compensacion_lote where lote_id in (select id from app.lote_importacion where anio_id = p_anio_id);
  delete from app.lote_fila where lote_id in (select id from app.lote_importacion where anio_id = p_anio_id);
  delete from app.lote_importacion where anio_id = p_anio_id;
  get diagnostics v_n = row_count; v_borrado := v_borrado || jsonb_build_object('lotes', v_n);

  v_resultado := jsonb_build_object(
    'anio', app.resumen_anio(p_anio_id),
    'borrado', v_borrado,
    'seudonimizadas', v_seudonimizadas,
    'resumen_filas', v_resumen,
    'exportacion_id', p_exportacion_id);
  perform app.auditar('anio.limpiar', 'anio_escolar', p_anio_id::text,
    jsonb_build_object('estado', v_anio.estado, 'limpiado_en', null), v_resultado, v_motivo);
  perform app.idempotencia_registrar(p_operation_id, 'anio.limpiar', v_contenido, v_resultado);
  return v_resultado;
end;
$function$;

revoke all on function app.impedir_modificar_historial_incidencia() from public, anon, authenticated, service_role;
revoke all on function app.dependencias_asignacion(uuid) from public, anon, authenticated, service_role;
revoke all on function api.horario_excepcion_eliminar(uuid, uuid, text) from public, anon, authenticated, service_role;
grant execute on function api.horario_excepcion_eliminar(uuid, uuid, text) to authenticated;
revoke all on function api.anio_limpiar(uuid, uuid, uuid, text) from public, anon, authenticated, service_role;
grant execute on function api.anio_limpiar(uuid, uuid, uuid, text) to authenticated;
