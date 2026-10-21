-- =============================================================================
-- Consultar el resultado de una operación
-- Requisitos: RF-ASI-05, RNF-04 · Base Maestra §9.5 · ADR-07
-- Qué hace:   cuando la red falla y la interfaz no sabe si un comando se
--             confirmó («incierto»), consulta su resultado por operation_id sin
--             repetirlo. Solo se ve el resultado de operaciones propias; una
--             clave ajena o inexistente responde igual (null), sin revelar nada.
-- Reversión:  no aplica (función nueva).
-- =============================================================================

create function api.operacion_resultado(p_operation_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_cuenta app.cuenta;
begin
  v_cuenta := app.exigir_personal(null, false);
  return (
    select o.resultado
      from app.operacion_idempotente o
     where o.operation_id = p_operation_id
       and o.tipo_actor = 'USUARIO'
       and o.actor_id = v_cuenta.id
  );
end;
$$;

comment on function api.operacion_resultado(uuid) is
  'Resultado confirmado de una operación propia, o null si no se confirmó (o no es propia).';

revoke all on function api.operacion_resultado(uuid) from public, anon, authenticated, service_role;
grant execute on function api.operacion_resultado(uuid) to authenticated;
