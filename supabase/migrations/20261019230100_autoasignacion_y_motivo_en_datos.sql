-- =============================================================================
-- Roles sin autoasignación y motivo al corregir datos
-- Requisitos: RF-ACC-02 («sin autoasignación»), invariante 10 (motivo en toda
--             modificación sensible) · Base Maestra §4, §5
-- Qué hace:
--   - api.personal_actualizar_roles: además de impedir quitarse ADMIN, rechaza
--     que un administrador se añada a sí mismo cualquier rol que no tenga
--     (hallazgo H03 de la auditoría del 19-10-2026). Quitarse un rol distinto
--     de ADMIN sigue permitido.
--   - api.personal_actualizar_datos: exige motivo y lo guarda en la auditoría
--     (hallazgo D01). La firma cambia (se añade p_motivo); la anterior se
--     elimina porque la API es la única que la invoca.
-- Reversión:  recrear las versiones de la migración 20261019201903.
-- =============================================================================

create or replace function api.personal_actualizar_roles(
  p_operation_id uuid,
  p_cuenta_id uuid,
  p_roles text[],
  p_motivo text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor app.cuenta;
  v_roles text[];
  v_actuales text[];
  v_motivo text;
  v_contenido jsonb;
  v_previo jsonb;
  v_antes jsonb;
  v_resultado jsonb;
begin
  v_actor := app.exigir_personal(array['ADMIN'], true);
  v_roles := app.normalizar_roles(p_roles);
  v_motivo := app.exigir_motivo(p_motivo);

  v_contenido := jsonb_build_object('cuenta_id', p_cuenta_id, 'roles', v_roles, 'motivo', v_motivo);
  v_previo := app.idempotencia_iniciar(p_operation_id, 'personal.actualizar_roles', v_contenido);
  if v_previo is not null then
    return v_previo;
  end if;

  perform app.bloquear_guardia_administradores();
  perform app.cuenta_personal_o_error(p_cuenta_id);
  v_actuales := app.roles_vigentes(p_cuenta_id);

  if p_cuenta_id = v_actor.id then
    if 'ADMIN' = any (v_actuales) and not ('ADMIN' = any (v_roles)) then
      perform app.lanzar('autorretiro_no_permitido', 'No puedes quitarte el rol de administrador.', 403);
    end if;
    if exists (select 1 from unnest(v_roles) as r where not (r = any (v_actuales))) then
      perform app.lanzar('autoasignacion_no_permitida',
        'No puedes asignarte roles nuevos. Debe hacerlo otra persona administradora.', 403);
    end if;
  end if;

  if v_actuales = v_roles then
    v_resultado := app.resumen_personal(p_cuenta_id);
  else
    v_antes := app.resumen_personal(p_cuenta_id);

    update app.cuenta_rol
       set revocado_en = now(), revocado_por = v_actor.id
     where cuenta_id = p_cuenta_id and revocado_en is null and not (rol = any (v_roles));

    insert into app.cuenta_rol (cuenta_id, rol, otorgado_por)
    select p_cuenta_id, r, v_actor.id
      from unnest(v_roles) as r
     where not (r = any (v_actuales));

    perform app.exigir_administrador_restante();
    v_resultado := app.resumen_personal(p_cuenta_id);
    perform app.auditar('personal.actualizar_roles', 'cuenta', p_cuenta_id::text, v_antes, v_resultado, v_motivo);
  end if;

  perform app.idempotencia_registrar(p_operation_id, 'personal.actualizar_roles', v_contenido, v_resultado);
  return v_resultado;
end;
$$;

-- -----------------------------------------------------------------------------
-- Corregir nombres y apellidos, con motivo
-- -----------------------------------------------------------------------------
drop function api.personal_actualizar_datos(uuid, uuid, text, text);

create function api.personal_actualizar_datos(
  p_operation_id uuid,
  p_cuenta_id uuid,
  p_nombres text,
  p_apellidos text,
  p_motivo text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_nombres text;
  v_apellidos text;
  v_motivo text;
  v_contenido jsonb;
  v_previo jsonb;
  v_antes jsonb;
  v_resultado jsonb;
begin
  perform app.exigir_personal(array['ADMIN'], true);
  v_nombres := app.normalizar_nombre(p_nombres);
  v_apellidos := app.normalizar_nombre(p_apellidos);
  v_motivo := app.exigir_motivo(p_motivo);

  v_contenido := jsonb_build_object('cuenta_id', p_cuenta_id, 'nombres', v_nombres,
                                    'apellidos', v_apellidos, 'motivo', v_motivo);
  v_previo := app.idempotencia_iniciar(p_operation_id, 'personal.actualizar_datos', v_contenido);
  if v_previo is not null then
    return v_previo;
  end if;

  perform app.cuenta_personal_o_error(p_cuenta_id);
  v_antes := app.resumen_personal(p_cuenta_id);
  update app.cuenta set nombres = v_nombres, apellidos = v_apellidos
   where id = p_cuenta_id and (nombres, apellidos) is distinct from (v_nombres, v_apellidos);
  v_resultado := app.resumen_personal(p_cuenta_id);

  if v_antes is distinct from v_resultado then
    perform app.auditar('personal.actualizar_datos', 'cuenta', p_cuenta_id::text, v_antes, v_resultado, v_motivo);
  end if;

  perform app.idempotencia_registrar(p_operation_id, 'personal.actualizar_datos', v_contenido, v_resultado);
  return v_resultado;
end;
$$;

-- -----------------------------------------------------------------------------
-- Privilegios (create or replace conserva los de roles; la de datos es nueva)
-- -----------------------------------------------------------------------------
revoke all on function api.personal_actualizar_roles(uuid, uuid, text[], text) from public, anon, authenticated, service_role;
revoke all on function api.personal_actualizar_datos(uuid, uuid, text, text, text) from public, anon, authenticated, service_role;
grant execute on function api.personal_actualizar_roles(uuid, uuid, text[], text) to authenticated;
grant execute on function api.personal_actualizar_datos(uuid, uuid, text, text, text) to authenticated;
