-- =============================================================================
-- Revisar o descartar una alerta exige poder verla (hallazgo P3 del mapa del código)
-- Requisitos: RF-ALE-04, RF-ALE-05 · Base Maestra §5, §6.16, N-205
-- Qué hace:   app.alerta_cerrar (misma firma; la usan api.alerta_revisar y
--             api.alerta_descartar) comprueba el ámbito del actor con
--             app.alerta_ambito y app.alerta_visible, como la bandeja y el detalle.
--             Antes, un auxiliar podía cerrar por su id una alerta de un año ya
--             cerrado, que no ve. Ahora responde 404 «La alerta no existe.», igual
--             que el detalle. El administrador conserva su ámbito (todos los años).
-- Reversión:  volver a crear app.alerta_cerrar desde 20261123100200.
-- =============================================================================

create or replace function app.alerta_cerrar(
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
  v_ambito record;
begin
  v_actor := app.exigir_personal(array['ADMIN', 'AUXILIAR'], true);
  -- P3: el mismo ámbito que la bandeja y el detalle (N-205).
  v_ambito := app.alerta_ambito(v_actor);
  v_contenido := jsonb_build_object('alerta_id', p_alerta_id, 'texto', p_texto);
  v_previo := app.idempotencia_iniciar(p_operation_id, v_comando, v_contenido);
  if v_previo is not null then
    return v_previo;
  end if;
  -- Primero se bloquea la fila y después se revisa su estado.
  select * into v_alerta from app.alerta_asistencia where id = p_alerta_id for update;
  if v_alerta.id is null
     or not app.alerta_visible(v_alerta, v_ambito.todo, v_ambito.cerrados, v_ambito.tutorias) then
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

revoke all on function app.alerta_cerrar(uuid, uuid, text, text) from public, anon, authenticated, service_role;
