-- =============================================================================
-- Anular una asignación docente registrada por error
-- Requisitos: RF-ACC-03, RF-ORG-02 · Base §4, §5 · revisión del código del 11/12-12-2026,
--             hallazgo 9
-- Qué corrige:
--   Una asignación docente equivocada (otro docente, otra aula, otro tipo) solo se podía
--   «terminar antes», y el último día no puede ser anterior al primero: si todavía no había
--   empezado, no había forma de retirarla y bloqueaba crear la correcta (sin solapes) e
--   inhabilitar el aula.
--   api.asignacion_docente_anular(operation_id, asignacion_id, motivo), solo ADMIN, con
--   idempotencia, motivo obligatorio y auditoría, la ELIMINA si:
--   - todavía no empezó (inicio posterior a hoy), o
--   - empezó HOY y el docente no hizo nada en esa aula hoy.
--   En otro caso: 409 «asignacion_ya_empezo» o «asignacion_con_actividad» (usar «Terminar antes»).
-- Decisiones:
--   - Se borra la fila: la vigencia no puede quedar vacía (check asignacion_docente_vigencia_no_vacia)
--     y ninguna tabla referencia app.asignacion_docente. La auditoría «asignacion_docente.anular»
--     guarda en «antes» el resumen y la fila completa (quién la creó y cuándo), y el motivo.
--     Marcar un estado obligaría a filtrarlo en app.aulas_asignadas y en todas las consultas que
--     leen la tabla; borrar deja todo lo demás igual.
--   - «Hizo algo hoy en esa aula» = alguna de estas cosas registradas hoy (fecha de la institución)
--     por esa cuenta: un hecho de asistencia en el aula; una incidencia del aula (crearla, editarla,
--     una nota…, todo pasa por la auditoría); aprobar o rechazar la solicitud de una familia de un
--     estudiante del aula; o cualquier acción auditada cuyo «antes» o «después» nombre el aula o a
--     un estudiante del aula. Las consultas (ver la relación diaria, la ficha) no dejan rastro y no
--     cuentan: anular tampoco las deshace.
-- Reversión: drop function api.asignacion_docente_anular(uuid, uuid, text) (no toca datos; las
--            filas borradas se reconstruyen desde la auditoría).
-- =============================================================================

create function app.docente_actuo_en_aula(p_cuenta_id uuid, p_aula_id uuid, p_fecha date)
returns boolean
language sql
stable
set search_path = ''
as $$
  with estudiantes as (
    select s.estudiante_id from app.asignacion_estudiante s
     where s.aula_id = p_aula_id and s.vigencia @> p_fecha
  )
  select exists (select 1 from app.hecho_asistencia h
                  where h.actor_id = p_cuenta_id and h.aula_id = p_aula_id and h.fecha = p_fecha)
      or exists (select 1 from app.incidencia i
                  where i.autor_id = p_cuenta_id and i.aula_id = p_aula_id
                    and app.fecha_escolar(i.creada_en) = p_fecha)
      or exists (
        select 1 from app.auditoria a
         where a.actor_id = p_cuenta_id
           -- Un día de la institución cabe entre estos dos instantes (cualquier zona horaria).
           and a.ocurrido_en >= p_fecha::timestamptz - interval '1 day'
           and a.ocurrido_en < p_fecha::timestamptz + interval '2 days'
           and app.fecha_escolar(a.ocurrido_en) = p_fecha
           and ((a.entidad = 'incidencia'
                 and a.entidad_id in (select i.id::text from app.incidencia i where i.aula_id = p_aula_id))
                or (a.entidad = 'vinculo_apoderado'
                    and a.entidad_id in (select v.id::text from app.vinculo_apoderado v
                                          where v.estudiante_id in (select estudiante_id from estudiantes)))
                or coalesce(a.despues ->> 'aula_id', a.antes ->> 'aula_id') = p_aula_id::text
                or coalesce(a.despues ->> 'estudiante_id', a.antes ->> 'estudiante_id')
                     in (select estudiante_id::text from estudiantes)));
$$;
comment on function app.docente_actuo_en_aula(uuid, uuid, date) is
  'Hallazgo 9: ¿la cuenta dejó algún registro en el aula ese día? (asistencia, incidencias, solicitudes, auditoría).';

create function api.asignacion_docente_anular(
  p_operation_id uuid,
  p_asignacion_id uuid,
  p_motivo text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_asignacion app.asignacion_docente;
  v_hoy date := app.fecha_escolar();
  v_motivo text;
  v_contenido jsonb;
  v_previo jsonb;
  v_resumen jsonb;
begin
  perform app.exigir_personal(array['ADMIN'], true);
  v_motivo := app.exigir_motivo(p_motivo);
  v_contenido := jsonb_build_object('asignacion_id', p_asignacion_id, 'motivo', v_motivo);
  v_previo := app.idempotencia_iniciar(p_operation_id, 'asignacion_docente.anular', v_contenido);
  if v_previo is not null then
    return v_previo;
  end if;

  select * into v_asignacion from app.asignacion_docente where id = p_asignacion_id for update;
  if not found then
    perform app.lanzar('asignacion_no_encontrada', 'No existe esa asignación docente.', 404);
  end if;
  perform app.exigir_anio_modificable(app.anio_o_error((select anio_id from app.aula where id = v_asignacion.aula_id)));
  if lower(v_asignacion.vigencia) < v_hoy then
    perform app.lanzar('asignacion_ya_empezo',
      'Esta asignación empezó el ' || pg_catalog.to_char(lower(v_asignacion.vigencia), 'DD/MM/YYYY')
      || ': ya no se puede anular. Usa «Terminar antes».', 409);
  end if;
  if lower(v_asignacion.vigencia) = v_hoy
     and app.docente_actuo_en_aula(v_asignacion.cuenta_id, v_asignacion.aula_id, v_hoy) then
    perform app.lanzar('asignacion_con_actividad',
      'El docente ya registró algo hoy en esta aula: no se puede anular. Usa «Terminar antes».', 409);
  end if;

  v_resumen := app.resumen_asignacion_docente(p_asignacion_id);
  delete from app.asignacion_docente where id = p_asignacion_id;
  perform app.auditar('asignacion_docente.anular', 'asignacion_docente', p_asignacion_id::text,
    v_resumen || jsonb_build_object('fila', to_jsonb(v_asignacion)), null, v_motivo);
  perform app.idempotencia_registrar(p_operation_id, 'asignacion_docente.anular', v_contenido, v_resumen);
  return v_resumen;
end;
$$;
comment on function api.asignacion_docente_anular(uuid, uuid, text) is
  'Hallazgo 9: elimina una asignación docente que no empezó (o empezó hoy sin actividad); solo ADMIN, auditada.';

revoke all on function app.docente_actuo_en_aula(uuid, uuid, date) from public, anon, authenticated, service_role;
revoke all on function api.asignacion_docente_anular(uuid, uuid, text) from public, anon, authenticated, service_role;
grant execute on function api.asignacion_docente_anular(uuid, uuid, text) to authenticated;
