-- =============================================================================
-- Personal: cancelar y reenviar invitaciones, y lista por rol (F13a)
-- Requisitos: RF-ACC-01, RF-ACC-02 · Base Maestra §5, N-171, N-172, N-174 ·
--             ADR-04, ADR-07 · U1 y U3 de la revisión de la usuaria
-- Qué hace:
--   - api.personal_invitacion_cancelar: el administrador cancela, con motivo, la
--     invitación de una cuenta que aún no se activó (correo sin confirmar). En una
--     sola transacción borra sus asignaciones docentes, sus destinos de
--     incidencias, sus roles, la cuenta y su usuario de inicio de sesión, y lo
--     audita (N-171). Si la persona ya activó la cuenta, se rechaza: corresponde
--     desactivarla. El usuario de Auth se bloquea antes de comprobar, así una
--     activación simultánea no puede quedar a medias.
--   - api.personal_invitacion_reenviar: el administrador pide reenviar la
--     invitación de una cuenta pendiente; la RPC lo audita y devuelve el correo
--     para que la API llame a Auth (N-172). Un minuto entre reenvíos.
--   - api.personal_listar agrega el filtro p_rol y los conteos por rol (N-174).
--     Cambia la firma: se borra la anterior.
-- Reversión:  drop de las dos RPC nuevas y volver a crear personal_listar desde
--             su migración original (sin p_rol).
-- =============================================================================

create function app.exigir_invitacion_pendiente(p_cuenta_id uuid)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_confirmado timestamptz;
begin
  -- Primero se bloquea la fila del usuario de Auth y después se mira si ya activó:
  -- una activación en curso hace esperar y, al terminar, se ve confirmada. (Poner la
  -- condición dentro del FOR UPDATE no bloquearía la fila mientras siga sin confirmar.)
  select u.email_confirmed_at into v_confirmado from auth.users u where u.id = p_cuenta_id for update;
  if v_confirmado is not null then
    perform app.lanzar('invitacion_ya_activada',
      'La persona ya activó su cuenta: desactívala en lugar de cancelar la invitación.', 409);
  end if;
end;
$$;
comment on function app.exigir_invitacion_pendiente(uuid) is
  'N-171, N-172: la cuenta del personal aún no se activó (correo sin confirmar).';

create function api.personal_invitacion_cancelar(p_operation_id uuid, p_cuenta_id uuid, p_motivo text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_motivo text;
  v_contenido jsonb;
  v_previo jsonb;
  v_antes jsonb;
  v_asignaciones integer;
  v_resultado jsonb;
begin
  perform app.exigir_personal(array['ADMIN'], true);
  v_motivo := app.exigir_motivo(p_motivo);
  v_contenido := jsonb_build_object('cuenta_id', p_cuenta_id, 'motivo', v_motivo);
  v_previo := app.idempotencia_iniciar(p_operation_id, 'personal.cancelar_invitacion', v_contenido);
  if v_previo is not null then
    return v_previo;
  end if;

  -- Mismo orden de bloqueos que personal_cambiar_estado: guardia → cuenta → usuario.
  perform app.bloquear_guardia_administradores();
  perform app.cuenta_personal_o_error(p_cuenta_id);
  perform app.exigir_invitacion_pendiente(p_cuenta_id);
  v_antes := app.resumen_personal(p_cuenta_id);

  -- Una cuenta que nunca entró no puede tener otros registros propios; si los
  -- tuviera, el borrado falla por las claves foráneas y no se cancela nada.
  delete from app.asignacion_docente where cuenta_id = p_cuenta_id;
  get diagnostics v_asignaciones = row_count;
  delete from app.incidencia_destinatario where cuenta_id = p_cuenta_id;
  delete from app.cuenta_rol where cuenta_id = p_cuenta_id;
  delete from app.sesion_actividad where cuenta_id = p_cuenta_id;
  delete from app.cuenta where id = p_cuenta_id;
  delete from auth.users where id = p_cuenta_id;
  perform app.exigir_administrador_restante();

  perform app.auditar('personal.cancelar_invitacion', 'cuenta', p_cuenta_id::text, v_antes,
    jsonb_build_object('asignaciones_docentes_borradas', v_asignaciones), v_motivo);
  v_resultado := jsonb_build_object('cuenta_id', p_cuenta_id, 'estado', 'CANCELADA');
  perform app.idempotencia_registrar(p_operation_id, 'personal.cancelar_invitacion', v_contenido, v_resultado);
  return v_resultado;
end;
$$;
comment on function api.personal_invitacion_cancelar(uuid, uuid, text) is
  'N-171: el administrador cancela, con motivo, la invitación de una cuenta que aún no se activó.';

create function api.personal_invitacion_reenviar(p_operation_id uuid, p_cuenta_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_contenido jsonb := jsonb_build_object('cuenta_id', p_cuenta_id);
  v_previo jsonb;
  v_resultado jsonb;
begin
  perform app.exigir_personal(array['ADMIN'], true);
  v_previo := app.idempotencia_iniciar(p_operation_id, 'personal.reenviar_invitacion', v_contenido);
  if v_previo is not null then
    -- Reintento (por ejemplo, Auth no respondió): la API vuelve a enviar el mismo correo.
    return v_previo;
  end if;

  perform app.cuenta_personal_o_error(p_cuenta_id);
  perform app.exigir_invitacion_pendiente(p_cuenta_id);
  if exists (select 1 from app.auditoria a
              where a.accion = 'personal.reenviar_invitacion' and a.entidad = 'cuenta'
                and a.entidad_id = p_cuenta_id::text and a.ocurrido_en > clock_timestamp() - interval '1 minute') then
    perform app.lanzar('reenvio_reciente', 'La invitación se reenvió hace menos de un minuto. Espera un momento.', 409);
  end if;

  v_resultado := jsonb_build_object('cuenta_id', p_cuenta_id,
    'correo', (select u.email from auth.users u where u.id = p_cuenta_id));
  perform app.auditar('personal.reenviar_invitacion', 'cuenta', p_cuenta_id::text, null, null, null);
  perform app.idempotencia_registrar(p_operation_id, 'personal.reenviar_invitacion', v_contenido, v_resultado);
  return v_resultado;
end;
$$;
comment on function api.personal_invitacion_reenviar(uuid, uuid) is
  'N-172: el administrador reenvía la invitación de una cuenta que aún no se activó; la API envía el correo.';

drop function api.personal_listar(text, text, integer, integer);

create function api.personal_listar(p_buscar text default null, p_estado text default null, p_rol text default null,
                                    p_limite integer default 50, p_desplazamiento integer default 0)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_patron text;
  v_limite integer := least(greatest(coalesce(p_limite, 50), 1), 100);
  v_desplazamiento integer := greatest(coalesce(p_desplazamiento, 0), 0);
  v_total integer;
  v_filas jsonb;
  v_por_rol jsonb;
begin
  perform app.exigir_personal(array['ADMIN'], false);

  if p_estado is not null and p_estado not in ('ACTIVA', 'INACTIVA') then
    perform app.lanzar('estado_invalido', 'El estado debe ser ACTIVA o INACTIVA.', 422);
  end if;
  if p_rol is not null and p_rol not in ('ADMIN', 'AUXILIAR', 'DOCENTE') then
    perform app.lanzar('rol_invalido', 'El rol debe ser ADMIN, AUXILIAR o DOCENTE.', 422);
  end if;

  if nullif(pg_catalog.btrim(p_buscar), '') is not null then
    v_patron := '%' || pg_catalog.replace(pg_catalog.replace(pg_catalog.replace(
      pg_catalog.btrim(p_buscar), '\', '\\'), '%', '\%'), '_', '\_') || '%';
  end if;

  with base as (
    select c.id, c.apellidos, c.nombres, app.roles_vigentes(c.id) as roles
      from app.cuenta c
      join auth.users u on u.id = c.id
     where c.tipo = 'PERSONAL'
       and (p_estado is null or c.estado = p_estado)
       and (v_patron is null
            or c.nombres ilike v_patron
            or c.apellidos ilike v_patron
            or u.email ilike v_patron)
  ), filtradas as (
    select * from base where p_rol is null or p_rol = any(roles)
  )
  select (select count(*)::integer from filtradas),
         coalesce((select jsonb_agg(app.resumen_personal(p.id) order by p.apellidos, p.nombres, p.id)
                     from (select * from filtradas
                            order by apellidos, nombres, id
                            limit v_limite offset v_desplazamiento) p), '[]'::jsonb),
         -- N-174: cuántas personas hay por rol (con los mismos filtros de texto y estado).
         jsonb_build_object(
           'ADMIN', (select count(*) from base where 'ADMIN' = any(roles)),
           'AUXILIAR', (select count(*) from base where 'AUXILIAR' = any(roles)),
           'DOCENTE', (select count(*) from base where 'DOCENTE' = any(roles)))
    into v_total, v_filas, v_por_rol;

  return jsonb_build_object('total', v_total, 'limite', v_limite,
                            'desplazamiento', v_desplazamiento, 'por_rol', v_por_rol, 'filas', v_filas);
end;
$$;

revoke all on function app.exigir_invitacion_pendiente(uuid),
  api.personal_invitacion_cancelar(uuid, uuid, text), api.personal_invitacion_reenviar(uuid, uuid),
  api.personal_listar(text, text, text, integer, integer)
  from public, anon, authenticated, service_role;
grant execute on function api.personal_invitacion_cancelar(uuid, uuid, text), api.personal_invitacion_reenviar(uuid, uuid),
  api.personal_listar(text, text, text, integer, integer) to authenticated;
