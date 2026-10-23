-- =============================================================================
-- Web Push (E3, F11e): programación del despacho
-- Requisitos: RF-NOT-02 · Base Maestra §9.6, §12, N-08, N-160
-- Qué hace:
--   - app.despacho_avisos_cron: cada minuto (pg_cron) decide si hay que
--     despertar a la Edge Function «despacho-avisos». Solo la llama de 06:00 a
--     20:00 de Lima (N-160) y si hay entregas por reclamar, para no gastar
--     invocaciones del plan gratuito. La llama con pg_net (asíncrono: no
--     bloquea la base) y un token compartido.
--   - La dirección de la función y el token se leen de Supabase Vault
--     (`despacho_avisos_url`, `despacho_avisos_token`): nunca están en el
--     repositorio. Si faltan, la tarea no hace nada (se configura en la nube,
--     docs/operacion/web-push.md).
-- Reversión:  cron.unschedule('asistencia-qr-despacho-avisos') y drop de la
--             función. pg_net puede quedar instalada.
-- =============================================================================

create extension if not exists pg_net;

create function app.despacho_avisos_cron(p_instante timestamptz default clock_timestamp())
returns text
language plpgsql
set search_path = ''
as $$
declare
  v_hora time := app.hora_escolar(p_instante);
  v_url text;
  v_token text;
begin
  if v_hora < time '06:00' or v_hora >= time '20:00' then
    return 'fuera_de_horario';
  end if;
  if not exists (select 1 from app.entrega e
                  where (e.estado in ('PENDIENTE', 'REINTENTO') and e.disponible_desde <= p_instante)
                     or (e.estado = 'RECLAMADA' and e.reclamada_hasta <= p_instante)) then
    return 'sin_pendientes';
  end if;
  select decrypted_secret into v_url from vault.decrypted_secrets where name = 'despacho_avisos_url';
  select decrypted_secret into v_token from vault.decrypted_secrets where name = 'despacho_avisos_token';
  if coalesce(v_url, '') !~ '^https?://' or coalesce(v_token, '') = '' then
    return 'sin_configurar';
  end if;
  perform net.http_post(
    url := v_url,
    body := '{}'::jsonb,
    headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || v_token),
    timeout_milliseconds := 10000);
  return 'invocada';
end;
$$;
comment on function app.despacho_avisos_cron(timestamptz) is
  'N-160: despierta a la Edge Function de despacho solo en horario y si hay entregas por reclamar.';

-- Cada minuto; el horario se decide en la función con la hora de Lima.
select cron.schedule('asistencia-qr-despacho-avisos', '* * * * *', 'select app.despacho_avisos_cron()');

revoke all on function app.despacho_avisos_cron(timestamptz) from public, anon, authenticated, service_role;
