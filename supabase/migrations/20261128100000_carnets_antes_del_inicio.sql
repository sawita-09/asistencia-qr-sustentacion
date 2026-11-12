-- =============================================================================
-- Carnets antes del primer día: el listado del aula incluye a los estudiantes cuya
-- asignación todavía no empieza
-- Requisitos: RF-QR-02, RF-QR-03 · Base Maestra N-214 · preparación del piloto (11-11-2026)
-- Qué hace:
--   - api.credenciales_listar: lista a los estudiantes con asignación al aula vigente
--     hoy **o próxima** (que aún no empieza). Antes solo mostraba a los vigentes hoy:
--     con la nómina cargada para el primer día de clases, la pantalla de Carnets salía
--     vacía y no se podían imprimir los carnets con anticipación, aunque
--     api.credenciales_emitir sí los admite («asignación vigente ni próxima»).
--   - Cada fila trae «desde»: la fecha en que empieza su asignación si todavía no
--     empezó, o null si ya está en el aula.
--   Un estudiante retirado o trasladado (asignación terminada) sigue sin aparecer.
-- Reversión:  volver a crear la función con «s.vigencia @> v_hoy» (no toca datos).
-- =============================================================================

create or replace function api.credenciales_listar(p_aula_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor app.cuenta;
  v_hoy date := app.fecha_escolar();
begin
  v_actor := app.exigir_personal(array['ADMIN', 'AUXILIAR', 'DOCENTE'], false);
  perform app.aula_o_error(p_aula_id);
  perform app.exigir_carnets_en_aula(v_actor, p_aula_id);
  return jsonb_build_object(
    'aula_id', p_aula_id,
    'fecha', v_hoy,
    'filas', coalesce((
      select jsonb_agg(jsonb_build_object(
               'estudiante_id', e.id, 'codigo', e.codigo, 'apellidos', e.apellidos, 'nombres', e.nombres,
               'desde', case when x.desde > v_hoy then x.desde end,
               'credencial', (select app.resumen_credencial(c.id) from app.credencial c
                               where c.estudiante_id = e.id and c.estado = 'ACTIVA'),
               'total_emitidas', (select count(*) from app.credencial c where c.estudiante_id = e.id))
             order by e.apellidos, e.nombres, e.codigo)
        from (select s.estudiante_id, min(lower(s.vigencia)) as desde
                from app.asignacion_estudiante s
               where s.aula_id = p_aula_id and upper(s.vigencia) > v_hoy
               group by s.estudiante_id) x
        join app.estudiante e on e.id = x.estudiante_id), '[]'::jsonb));
end;
$$;

-- -----------------------------------------------------------------------------
-- Privilegios (los mismos; se repiten por la regla de cada migración)
-- -----------------------------------------------------------------------------
revoke all on function api.credenciales_listar(uuid) from public, anon, authenticated, service_role;
grant execute on function api.credenciales_listar(uuid) to authenticated;
