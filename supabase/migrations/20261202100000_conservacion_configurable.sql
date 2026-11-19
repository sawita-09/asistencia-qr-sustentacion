-- =============================================================================
-- Conservación configurable de los años cerrados
-- Requisitos: RF-DAT-01 · Base Maestra §11.4 (N-09, N-191, N-224)
-- Qué hace:   la institución elige cuántos años cerrados conserva en línea
--             (0, 1 o 2) antes de que un año pueda limpiarse. Hasta ahora eran
--             siempre dos. El valor inicial sigue siendo 2: nada cambia hasta
--             que el administrador lo decida, con motivo y auditoría. La
--             limpieza sigue sin ser automática.
-- Reversión:  api.conservacion_establecer(2, motivo) devuelve el comportamiento
--             anterior; la columna puede quedarse.
-- =============================================================================

alter table app.institucion
  add column anios_cerrados_conservados smallint not null default 2,
  add constraint institucion_conservacion_valida
    check (anios_cerrados_conservados between 0 and 2);

comment on column app.institucion.anios_cerrados_conservados is
  'Años cerrados que se conservan en línea además del año en curso (N-224). Un año '
  'cerrado es elegible para la limpieza cuando tiene al menos esta cantidad de años '
  'cerrados posteriores. 0 = se puede limpiar apenas se cierra.';

-- Elegibilidad: CERRADO, no limpiado y con los años cerrados posteriores que pide
-- la política vigente de la institución.
create or replace function app.anio_limpieza_elegibilidad(p_anio app.anio_escolar)
returns jsonb
language sql
stable
set search_path = ''
as $$
  with posteriores as (
    select count(*)::int as n from app.anio_escolar x
     where x.anio > p_anio.anio and x.estado in ('CERRADO', 'REABIERTO')),
  politica as (
    select i.anios_cerrados_conservados::int as requeridos from app.institucion i)
  select jsonb_build_object(
    'cerrados_posteriores', p.n,
    'requeridos', q.requeridos,
    'elegible', p_anio.estado = 'CERRADO' and p_anio.limpiado_en is null and p.n >= q.requeridos,
    'motivo_no_elegible',
      case
        when p_anio.limpiado_en is not null then 'ya_limpiado'
        when p_anio.estado <> 'CERRADO' then 'no_cerrado'
        when p.n < q.requeridos then 'conservacion'
      end)
    from posteriores p cross join politica q;
$$;

revoke all on function app.anio_limpieza_elegibilidad(app.anio_escolar) from public, anon, authenticated, service_role;

-- -----------------------------------------------------------------------------
-- Cambiar la política. Solo el administrador, con motivo. Repetir el mismo valor
-- no cambia nada ni deja auditoría (el comando es idempotente por naturaleza).
-- -----------------------------------------------------------------------------
create function api.conservacion_establecer(p_anios integer, p_motivo text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_motivo text;
  v_antes smallint;
begin
  perform app.exigir_personal(array['ADMIN'], true);
  v_motivo := app.exigir_motivo(p_motivo);
  if p_anios is null or p_anios not between 0 and 2 then
    perform app.lanzar('conservacion_invalida',
      'Se pueden conservar en línea 0, 1 o 2 años cerrados.', 422);
  end if;

  select anios_cerrados_conservados into v_antes from app.institucion where id for update;
  if v_antes is null then
    perform app.lanzar('institucion_no_configurada', 'La institución aún no está configurada.', 409);
  end if;

  if v_antes <> p_anios then
    update app.institucion
       set anios_cerrados_conservados = p_anios, actualizado_en = now()
     where id;
    perform app.auditar('institucion.conservacion', 'institucion', 'true',
      jsonb_build_object('anios_cerrados_conservados', v_antes),
      jsonb_build_object('anios_cerrados_conservados', p_anios), v_motivo);
  end if;

  return jsonb_build_object('anios_cerrados_conservados', p_anios);
end;
$$;

comment on function api.conservacion_establecer(integer, text) is
  'Fija cuántos años cerrados se conservan en línea (0 a 2) antes de poder limpiar (N-224).';

revoke all on function api.conservacion_establecer(integer, text) from public, anon, authenticated, service_role;
grant execute on function api.conservacion_establecer(integer, text) to authenticated;

-- -----------------------------------------------------------------------------
-- api.anio_limpiar: misma función que en 20261123100000; solo cambia el mensaje
-- de «año en conservación», que ya no puede decir «los dos últimos».
-- -----------------------------------------------------------------------------
create or replace function api.anio_limpiar(p_operation_id uuid, p_anio_id uuid, p_exportacion_id uuid, p_motivo text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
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

  -- c) Borrar los registros operativos del año, respetando las referencias.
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

  delete from app.autorizacion_movimiento_estudiante
   where autorizacion_id in (select id from app.autorizacion_movimiento where fecha between v_anio.inicio and v_anio.fin);
  delete from app.autorizacion_movimiento where fecha between v_anio.inicio and v_anio.fin;
  get diagnostics v_n = row_count; v_borrado := v_borrado || jsonb_build_object('movimientos', v_n);

  delete from app.tarea_ejecucion where aula_id = any (v_aulas);

  delete from app.suspension_excepcion
   where suspension_id in (select id from app.suspension where desde >= v_anio.inicio and hasta <= v_anio.fin);
  delete from app.suspension where desde >= v_anio.inicio and hasta <= v_anio.fin;
  get diagnostics v_n = row_count; v_borrado := v_borrado || jsonb_build_object('suspensiones', v_n);

  delete from app.regularizacion where fecha between v_anio.inicio and v_anio.fin;
  get diagnostics v_n = row_count; v_borrado := v_borrado || jsonb_build_object('regularizaciones', v_n);

  delete from app.estado_diario_historial where fecha between v_anio.inicio and v_anio.fin;
  delete from app.estado_diario where aula_id = any (v_aulas);
  get diagnostics v_n = row_count; v_borrado := v_borrado || jsonb_build_object('estados', v_n);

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

  delete from app.cierre_diario where aula_id = any (v_aulas);
  get diagnostics v_n = row_count; v_borrado := v_borrado || jsonb_build_object('cierres_diarios', v_n);

  delete from app.asignacion_anulada where anio_id = p_anio_id;
  delete from app.compensacion_lote where lote_id in (select id from app.lote_importacion where anio_id = p_anio_id);
  delete from app.lote_fila where lote_id in (select id from app.lote_importacion where anio_id = p_anio_id);
  delete from app.lote_importacion where anio_id = p_anio_id;
  get diagnostics v_n = row_count; v_borrado := v_borrado || jsonb_build_object('lotes', v_n);

  -- d) Marcar el año.
  update app.anio_escolar
     set limpiado_en = clock_timestamp(), limpiado_por = v_actor.id, exportacion_id = p_exportacion_id
   where id = p_anio_id;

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
$$;

revoke all on function api.anio_limpiar(uuid, uuid, uuid, text) from public, anon, authenticated, service_role;
grant execute on function api.anio_limpiar(uuid, uuid, uuid, text) to authenticated;
