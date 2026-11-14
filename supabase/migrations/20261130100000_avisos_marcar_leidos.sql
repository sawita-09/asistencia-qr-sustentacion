-- =============================================================================
-- Marcar varios avisos como leídos de una vez (N-222)
-- Requisitos: RF-MES-05 · Base Maestra §18 (N-222)
-- Qué hace:   api.avisos_marcar_leidos(uuid[]) marca como leídos, en una sola
--             llamada, los avisos de la cuenta que la pantalla acaba de mostrar
--             (al abrir la campana o al entrar a «Avisos»). Solo toca avisos del
--             propio actor que sigan sin leer: los ids ajenos, inexistentes o ya
--             leídos se ignoran sin error (no revela si existen) y la fecha de
--             lectura de un aviso ya leído no cambia.
--             Recibe la lista de lo mostrado y no «todos», para no marcar un
--             aviso que llegó después de pintar la pantalla y nadie vio.
--             api.aviso_marcar_leido (uno por uno) se conserva.
-- Reversión:  drop function api.avisos_marcar_leidos(uuid[]).
-- =============================================================================

create function api.avisos_marcar_leidos(p_aviso_ids uuid[])
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor app.cuenta;
  v_marcados int;
begin
  -- Abrir la campana o la bandeja es un gesto de la persona: cuenta como actividad.
  v_actor := app.exigir_personal(null, true);
  -- La bandeja entrega 50 avisos como máximo (api.avisos_listar).
  if p_aviso_ids is null or cardinality(p_aviso_ids) > 100 then
    perform app.lanzar('lista_invalida', 'Indica hasta 100 avisos.', 422);
  end if;
  update app.aviso_interno
     set leido_en = clock_timestamp()
   where destinatario_id = v_actor.id
     and leido_en is null
     and id = any(p_aviso_ids);
  get diagnostics v_marcados = row_count;
  return jsonb_build_object(
    'marcados', v_marcados,
    'no_leidos', (select count(*) from app.aviso_interno
                   where destinatario_id = v_actor.id and leido_en is null));
end;
$$;

comment on function api.avisos_marcar_leidos(uuid[]) is
  'Marca como leídos los avisos del actor indicados (N-222). Ignora los ajenos y los ya leídos.';

revoke all on function api.avisos_marcar_leidos(uuid[]) from public, anon, authenticated, service_role;
grant execute on function api.avisos_marcar_leidos(uuid[]) to authenticated;
