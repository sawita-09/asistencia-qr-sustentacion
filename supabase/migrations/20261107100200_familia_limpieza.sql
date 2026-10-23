-- =============================================================================
-- Familia (E3, F11a): limpieza de cuentas sin uso
-- Requisitos: Base Maestra §11.5, N-103, N-112 · ADR-09 · Ley 29733
-- Qué hace:   app.limpiar_familias(instante), que pg_cron ejecuta cada día a
--             las 03:00 de Lima:
--   - borra las cuentas de familia que no confirmaron el correo en 48 horas
--     (sus datos y su usuario de Auth);
--   - borra los usuarios de Auth invitados por un registro de familia que
--     nunca llegó a crear la cuenta (respuesta perdida), pasadas 48 horas;
--   - borra las cuentas de familia que pasan 30 días sin ningún vínculo
--     aprobado ni pendiente (contados desde la última resolución o el
--     registro);
--   - vacía los registros durables de más de 48 horas (contienen datos del
--     formulario) y los intentos de más de 30 días.
--   Cada borrado de cuenta se audita sin datos personales. Una cuenta del
--   personal nunca se borra: si también es apoderado, conserva su perfil.
-- Reversión:  cron.unschedule('asistencia-qr-limpieza-familias') y borrar la
--             función con otra migración. Lo borrado no se recupera.
-- =============================================================================

create function app.borrar_cuenta_familia(p_cuenta_id uuid, p_motivo text)
returns void
language plpgsql
set search_path = ''
as $$
begin
  if not exists (select 1 from app.cuenta c where c.id = p_cuenta_id and c.tipo = 'FAMILIA') then
    perform app.lanzar('cuenta_no_familia', 'Solo se borran cuentas de familia.', 409);
  end if;
  perform app.auditar('familia.borrar', 'cuenta', p_cuenta_id::text, null, null, p_motivo);
  delete from app.vinculo_apoderado where apoderado_id = p_cuenta_id;
  delete from app.apoderado where cuenta_id = p_cuenta_id;
  delete from app.sesion_actividad where cuenta_id = p_cuenta_id;
  delete from app.operacion_idempotente where actor_id = p_cuenta_id;
  delete from app.cuenta where id = p_cuenta_id;
  delete from auth.users where id = p_cuenta_id;
end;
$$;

create function app.limpiar_familias(p_instante timestamptz default clock_timestamp())
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_id uuid;
  v_sin_confirmar integer := 0;
  v_huerfanos integer := 0;
  v_sin_vinculo integer := 0;
  v_registros integer;
  v_intentos integer;
begin
  perform app.iniciar_proceso_sistema('pg_cron:limpieza_familias');

  -- 48 horas sin confirmar el correo (N-103).
  for v_id in
    select c.id from app.cuenta c join auth.users u on u.id = c.id
     where c.tipo = 'FAMILIA' and u.email_confirmed_at is null and u.last_sign_in_at is null
       and u.created_at < p_instante - interval '48 hours'
  loop
    perform app.borrar_cuenta_familia(v_id, 'Correo sin confirmar en 48 horas (N-103)');
    v_sin_confirmar := v_sin_confirmar + 1;
  end loop;

  -- Usuarios de Auth invitados por un registro de familia que nunca creó la cuenta.
  for v_id in
    select u.id from auth.users u
     where u.invited_at is not null and u.email_confirmed_at is null
       and u.created_at < p_instante - interval '48 hours'
       and not exists (select 1 from app.cuenta c where c.id = u.id)
       and exists (select 1 from app.registro_familia r where r.correo = pg_catalog.lower(u.email))
  loop
    perform app.auditar('familia.borrar_usuario_huerfano', 'usuario', v_id::text);
    delete from auth.users where id = v_id;
    v_huerfanos := v_huerfanos + 1;
  end loop;

  -- 30 días sin ningún vínculo aprobado ni pendiente (N-103).
  for v_id in
    select c.id from app.cuenta c
     where c.tipo = 'FAMILIA'
       and not exists (select 1 from app.vinculo_apoderado w
                        where w.apoderado_id = c.id and w.estado in ('PENDIENTE', 'APROBADO'))
       and greatest(c.creada_en, coalesce((select max(w.resuelto_en) from app.vinculo_apoderado w where w.apoderado_id = c.id),
                                          c.creada_en)) < p_instante - interval '30 days'
  loop
    perform app.borrar_cuenta_familia(v_id, 'Sin vínculos aprobados ni pendientes en 30 días (N-103)');
    v_sin_vinculo := v_sin_vinculo + 1;
  end loop;

  delete from app.registro_familia where creada_en < p_instante - interval '48 hours';
  get diagnostics v_registros = row_count;
  delete from app.registro_intento where creado_en < p_instante - interval '30 days';
  get diagnostics v_intentos = row_count;

  return jsonb_build_object('sin_confirmar', v_sin_confirmar, 'usuarios_huerfanos', v_huerfanos,
    'sin_vinculo', v_sin_vinculo, 'registros', v_registros, 'intentos', v_intentos);
end;
$$;
comment on function app.limpiar_familias(timestamptz) is
  'N-103: borra cuentas de familia sin confirmar (48 h) o sin vínculos (30 días) y datos temporales del registro.';

-- 03:00 de Lima = 08:00 UTC (pg_cron usa UTC).
select cron.schedule('asistencia-qr-limpieza-familias', '0 8 * * *', 'select app.limpiar_familias()');

revoke all on function app.borrar_cuenta_familia(uuid, text) from public, anon, authenticated, service_role;
revoke all on function app.limpiar_familias(timestamptz) from public, anon, authenticated, service_role;
