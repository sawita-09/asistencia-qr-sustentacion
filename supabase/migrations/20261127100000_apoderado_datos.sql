-- =============================================================================
-- Datos del apoderado: el celular lo cambia él; nombre, apellidos y documento los
-- corrige la institución a su pedido
-- Requisitos: RF-APO-01 · Base Maestra N-213 · pedido de la usuaria del 11-11-2026
-- Qué hace:
--   - api.familia_mis_datos: el apoderado ve sus datos (nombres, apellidos,
--     correo, documento, celular) y si su correo lo puede cambiar él (solo una
--     cuenta de familia: el correo del personal lo administra la institución).
--   - api.familia_telefono_cambiar: el apoderado cambia su celular (N-110), con
--     auditoría.
--   - api.apoderado_datos_corregir: el administrador, el auxiliar o la tutora del
--     aula (el mismo ámbito que la solicitud, N-210) corrige nombres, apellidos y
--     documento del apoderado desde una de sus solicitudes, con motivo. Son los
--     datos que se verificaron al aprobar: el apoderado no los cambia solo. Nadie
--     corrige los suyos (N-118) y los de una cuenta del personal solo el
--     administrador.
-- Reversión:  drop de las tres funciones y de app.datos_del_apoderado (no toca datos).
-- =============================================================================

create function app.datos_del_apoderado(p_cuenta_id uuid)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object(
    'nombres', c.nombres, 'apellidos', c.apellidos, 'correo', u.email,
    'correo_pendiente', nullif(u.email_change, ''),
    'correo_editable', c.tipo = 'FAMILIA',
    'tipo_documento', a.tipo_documento, 'numero_documento', a.numero_documento, 'telefono', a.telefono,
    'actualizado_en', greatest(a.actualizado_en, c.actualizada_en))
    from app.cuenta c
    join app.apoderado a on a.cuenta_id = c.id
    join auth.users u on u.id = c.id
   where c.id = p_cuenta_id;
$$;

create function app.exigir_perfil_apoderado(p_registrar_actividad boolean)
returns app.cuenta
language plpgsql
set search_path = ''
as $$
declare
  v_actor app.cuenta := app.exigir_cuenta(p_registrar_actividad);
begin
  if not app.es_apoderado(v_actor.id) then
    perform app.lanzar('no_apoderado', 'Esta sección es para los apoderados.', 403);
  end if;
  return v_actor;
end;
$$;

create function api.familia_mis_datos()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor app.cuenta;
begin
  v_actor := app.exigir_perfil_apoderado(false);
  return app.datos_del_apoderado(v_actor.id);
end;
$$;

create function api.familia_telefono_cambiar(p_operation_id uuid, p_telefono text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor app.cuenta;
  v_telefono text;
  v_anterior text;
  v_contenido jsonb;
  v_previo jsonb;
  v_resultado jsonb;
begin
  v_actor := app.exigir_perfil_apoderado(true);
  v_telefono := app.normalizar_telefono(p_telefono);
  v_contenido := jsonb_build_object('telefono', v_telefono);
  v_previo := app.idempotencia_iniciar(p_operation_id, 'apoderado.telefono_cambiar', v_contenido);
  if v_previo is not null then
    return v_previo;
  end if;

  select telefono into v_anterior from app.apoderado where cuenta_id = v_actor.id for update;
  if v_anterior is distinct from v_telefono then
    update app.apoderado set telefono = v_telefono where cuenta_id = v_actor.id;
    perform app.auditar('apoderado.telefono_cambiar', 'apoderado', v_actor.id::text,
      jsonb_build_object('telefono', v_anterior), jsonb_build_object('telefono', v_telefono));
  end if;
  v_resultado := app.datos_del_apoderado(v_actor.id);
  perform app.idempotencia_registrar(p_operation_id, 'apoderado.telefono_cambiar', v_contenido, v_resultado);
  return v_resultado;
end;
$$;

create function api.apoderado_datos_corregir(
  p_operation_id uuid,
  p_vinculo_id uuid,
  p_nombres text,
  p_apellidos text,
  p_tipo_documento text,
  p_numero_documento text,
  p_motivo text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor app.cuenta;
  v_aulas uuid[];
  v app.vinculo_apoderado;
  v_cuenta app.cuenta;
  v_apoderado app.apoderado;
  v_nombres text;
  v_apellidos text;
  v_numero text := pg_catalog.upper(pg_catalog.regexp_replace(coalesce(p_numero_documento, ''), '\s', '', 'g'));
  v_motivo text;
  v_contenido jsonb;
  v_previo jsonb;
  v_antes jsonb;
  v_despues jsonb;
  v_resultado jsonb;
begin
  v_actor := app.exigir_personal(array['ADMIN', 'AUXILIAR', 'DOCENTE'], true);
  v_aulas := app.vinculo_ambito(v_actor);
  v_motivo := app.exigir_motivo(p_motivo);
  v_nombres := app.normalizar_nombre(p_nombres);
  v_apellidos := app.normalizar_nombre(p_apellidos);
  if p_tipo_documento is null or p_tipo_documento not in ('DNI', 'CE') then
    perform app.lanzar('tipo_documento_invalido', 'El documento debe ser DNI o carné de extranjería.', 422);
  end if;
  if (p_tipo_documento = 'DNI' and v_numero !~ '^[0-9]{8}$')
     or (p_tipo_documento = 'CE' and v_numero !~ '^[0-9A-Z]{9,12}$') then
    perform app.lanzar('documento_invalido', case p_tipo_documento
      when 'DNI' then 'El DNI debe tener 8 dígitos.' else 'El carné de extranjería debe tener de 9 a 12 letras o dígitos.' end, 422);
  end if;

  v_contenido := jsonb_build_object('vinculo_id', p_vinculo_id, 'nombres', v_nombres, 'apellidos', v_apellidos,
    'tipo_documento', p_tipo_documento, 'numero_documento', v_numero, 'motivo', v_motivo);
  v_previo := app.idempotencia_iniciar(p_operation_id, 'apoderado.datos_corregir', v_contenido);
  if v_previo is not null then
    return v_previo;
  end if;

  select * into v from app.vinculo_apoderado where id = p_vinculo_id;
  if not found then
    perform app.lanzar('vinculo_no_encontrado', 'La solicitud no existe.', 404);
  end if;
  perform app.exigir_vinculo_visible(v, v_aulas);
  if v.apoderado_id = v_actor.id then
    perform app.lanzar('propia_solicitud', 'Tus propios datos los corrige otra persona de la institución.', 403);
  end if;
  -- Primero se bloquean las filas y después se revisa (lección de AGENTS.md §5).
  select * into v_cuenta from app.cuenta where id = v.apoderado_id for update;
  select * into v_apoderado from app.apoderado where cuenta_id = v.apoderado_id for update;
  if v_cuenta.tipo = 'PERSONAL' and not app.roles_vigentes(v_actor.id) && array['ADMIN'] then
    perform app.lanzar('permiso_denegado', 'Los datos de una cuenta del personal los corrige el administrador.', 403);
  end if;

  v_antes := jsonb_build_object('nombres', v_cuenta.nombres, 'apellidos', v_cuenta.apellidos,
    'tipo_documento', v_apoderado.tipo_documento, 'numero_documento', v_apoderado.numero_documento);
  v_despues := jsonb_build_object('nombres', v_nombres, 'apellidos', v_apellidos,
    'tipo_documento', p_tipo_documento, 'numero_documento', v_numero);
  if v_antes is distinct from v_despues then
    update app.cuenta set nombres = v_nombres, apellidos = v_apellidos, actualizada_en = now()
     where id = v_cuenta.id;
    update app.apoderado set tipo_documento = p_tipo_documento, numero_documento = v_numero
     where cuenta_id = v_cuenta.id;
    perform app.auditar('apoderado.datos_corregir', 'apoderado', v_cuenta.id::text, v_antes, v_despues, v_motivo);
  end if;
  v_resultado := app.datos_del_apoderado(v_cuenta.id) || jsonb_build_object('vinculo_id', v.id);
  perform app.idempotencia_registrar(p_operation_id, 'apoderado.datos_corregir', v_contenido, v_resultado);
  return v_resultado;
end;
$$;

-- -----------------------------------------------------------------------------
-- Privilegios
-- -----------------------------------------------------------------------------
revoke all on function app.datos_del_apoderado(uuid) from public, anon, authenticated, service_role;
revoke all on function app.exigir_perfil_apoderado(boolean) from public, anon, authenticated, service_role;
revoke all on function api.familia_mis_datos() from public, anon, authenticated, service_role;
revoke all on function api.familia_telefono_cambiar(uuid, text) from public, anon, authenticated, service_role;
revoke all on function api.apoderado_datos_corregir(uuid, uuid, text, text, text, text, text)
  from public, anon, authenticated, service_role;
grant execute on function api.familia_mis_datos() to authenticated;
grant execute on function api.familia_telefono_cambiar(uuid, text) to authenticated;
grant execute on function api.apoderado_datos_corregir(uuid, uuid, text, text, text, text, text) to authenticated;
