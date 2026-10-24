-- =============================================================================
-- Resultado de operaciones inciertas para cualquier cuenta
-- Requisitos: RF-ASI-05, RNF-04 · Base Maestra §9.5, N-170 · ADR-07, ADR-14
-- Qué hace:   api.operacion_resultado (misma firma) exige una cuenta con sesión
--             vigente de cualquier tipo (app.exigir_cuenta) en lugar de una del
--             personal. Así la familia también confirma sus operaciones tras un
--             fallo de red (hallazgo R4 de la revisión integral). Sigue viendo
--             solo las propias: el filtro por actor no cambia.
-- Reversión:  volver a crear la función con app.exigir_personal(null, false).
-- =============================================================================

create or replace function api.operacion_resultado(p_operation_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_cuenta app.cuenta;
begin
  v_cuenta := app.exigir_cuenta(false);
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
  'Resultado confirmado de una operación propia (personal o familia, N-170), o null si no se confirmó o no es propia.';
