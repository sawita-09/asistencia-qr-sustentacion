-- =============================================================================
-- Outbox de avisos a la familia (E3, F11d): contrato de despacho y limpieza
-- Requisitos: RF-NOT-02 · Base Maestra §9.6, N-08, N-149, N-151, N-152, N-155
-- Qué hace:
--   - api.outbox_reclamar: el despachador (la Edge Function de F11e, con
--     service_role) reclama entregas con plazo de 2 minutos. Al reclamar se
--     comprueba en SQL que el aviso siga activo y sin vencer, que el vínculo
--     siga aprobado y que la suscripción y la cuenta sigan activas (§9.6).
--     SKIP LOCKED: dos despachadores nunca toman la misma entrega. Un reclamo
--     vencido se vuelve a reclamar (entrega al menos una vez).
--   - api.entrega_registrar: registra el resultado del intento reclamado. Un
--     error temporal reintenta con esperas de 1, 2, 4 y 8 minutos hasta el
--     quinto intento (N-151); una suscripción rechazada por el servicio queda
--     CADUCADA. El número de intento evita que un despachador atrasado pise
--     un reclamo posterior.
--   - app.limpiar_avisos (pg_cron, diaria): marca vencidas las entregas sin
--     salir y borra los avisos de más de 30 días (N-152).
--   Ningún paso se audita: la entrega es el registro (N-152).
-- Reversión:  cron.unschedule('asistencia-qr-limpieza-avisos') y drop de las
--             funciones (los avisos quedan sin despachar).
-- =============================================================================

create function api.outbox_reclamar(p_limite integer default 50)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ahora timestamptz := clock_timestamp();
  v_e record;
  v_estado text;
  v_reclamadas jsonb := '[]'::jsonb;
begin
  perform app.iniciar_proceso_sistema('edge:despacho_avisos');
  if p_limite is null or p_limite not between 1 and 100 then
    perform app.lanzar('limite_invalido', 'El límite de entregas por reclamo va de 1 a 100.', 422);
  end if;

  for v_e in
    select e.id, e.estado, e.intentos, o.id as outbox_id, o.estado as outbox_estado, o.vence_en, o.estudiante_id,
           o.fecha, o.tipo, o.correccion, o.datos, s.canal, s.destino,
           s.estado = 'ACTIVA'
             and exists (select 1 from app.cuenta c where c.id = s.apoderado_id and c.estado = 'ACTIVA')
             and exists (select 1 from app.vinculo_apoderado v
                          where v.apoderado_id = s.apoderado_id and v.estudiante_id = o.estudiante_id
                            and v.estado = 'APROBADO') as elegible
      from app.entrega e
      join app.outbox o on o.id = e.outbox_id
      join app.suscripcion s on s.id = e.suscripcion_id
     where (e.estado in ('PENDIENTE', 'REINTENTO') and e.disponible_desde <= v_ahora)
        or (e.estado = 'RECLAMADA' and e.reclamada_hasta <= v_ahora)
     order by e.disponible_desde, e.id
     limit p_limite
     for update of e skip locked
  loop
    v_estado := case
      when v_e.outbox_estado <> 'ACTIVO' or not v_e.elegible then 'DESCARTADA'
      when v_e.vence_en <= v_ahora then 'VENCIDA'
      when v_e.intentos >= 5 then 'FALLIDA'  -- su último reclamo venció sin resultado
      else 'RECLAMADA' end;
    update app.entrega
       set estado = v_estado,
           intentos = intentos + case when v_estado = 'RECLAMADA' then 1 else 0 end,
           reclamada_hasta = case when v_estado = 'RECLAMADA' then v_ahora + interval '2 minutes' end,
           ultimo_error = case when v_estado = 'FALLIDA' then 'reclamo_vencido' else ultimo_error end
     where id = v_e.id;
    if v_estado = 'RECLAMADA' then
      v_reclamadas := v_reclamadas || jsonb_build_object(
        'entrega_id', v_e.id, 'intento', v_e.intentos + 1, 'canal', v_e.canal, 'destino', v_e.destino,
        'aviso', jsonb_build_object('id', v_e.outbox_id, 'tipo', v_e.tipo, 'correccion', v_e.correccion,
                                    'estudiante_id', v_e.estudiante_id, 'fecha', v_e.fecha, 'datos', v_e.datos));
    end if;
  end loop;

  return jsonb_build_object('entregas', v_reclamadas, 'reclamo_hasta', v_ahora + interval '2 minutes');
end;
$$;
comment on function api.outbox_reclamar(integer) is
  'Despacho (N-08, N-155): reclama entregas elegibles con plazo de 2 minutos; solo service_role.';

create function api.entrega_registrar(p_entrega_id uuid, p_intento integer, p_resultado text, p_error text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ahora timestamptz := clock_timestamp();
  v_e app.entrega;
  v_estado text;
begin
  perform app.iniciar_proceso_sistema('edge:despacho_avisos');
  if p_resultado is null or p_resultado not in ('ENVIADA', 'ERROR_TEMPORAL', 'ERROR_PERMANENTE', 'SUSCRIPCION_CADUCADA') then
    perform app.lanzar('resultado_invalido', 'El resultado es ENVIADA, ERROR_TEMPORAL, ERROR_PERMANENTE o SUSCRIPCION_CADUCADA.', 422);
  end if;
  if p_error is not null and p_error !~ '^[a-z0-9_]{1,60}$' then
    perform app.lanzar('error_invalido', 'El error se registra como un código corto (minúsculas, números y guion bajo).', 422);
  end if;

  select * into v_e from app.entrega where id = p_entrega_id for update;
  if v_e.id is null then
    perform app.lanzar('entrega_no_encontrada', 'La entrega no existe.', 404);
  end if;
  if v_e.estado <> 'RECLAMADA' or v_e.intentos is distinct from p_intento then
    -- Ya se registró, o su reclamo venció y otro despachador la tomó.
    perform app.lanzar('entrega_no_reclamada', 'La entrega no está reclamada con ese intento.', 409);
  end if;

  v_estado := case p_resultado
    when 'ENVIADA' then 'ENVIADA'
    when 'ERROR_TEMPORAL' then case when v_e.intentos >= 5 then 'FALLIDA' else 'REINTENTO' end
    else 'FALLIDA' end;
  update app.entrega
     set estado = v_estado,
         reclamada_hasta = null,
         enviada_en = case when v_estado = 'ENVIADA' then v_ahora end,
         ultimo_error = case when v_estado = 'ENVIADA' then null
                             else coalesce(p_error, pg_catalog.lower(p_resultado)) end,
         -- Esperas de 1, 2, 4 y 8 minutos tras los intentos 1 a 4 (N-151).
         disponible_desde = case when v_estado = 'REINTENTO'
                                 then v_ahora + make_interval(mins => (2 ^ (v_e.intentos - 1))::integer)
                                 else disponible_desde end
   where id = v_e.id;

  if p_resultado = 'SUSCRIPCION_CADUCADA' then
    -- El servicio ya no reconoce el destino: no se le vuelve a enviar nada.
    update app.suscripcion set estado = 'CADUCADA' where id = v_e.suscripcion_id and estado = 'ACTIVA';
    update app.entrega set estado = 'DESCARTADA'
     where suscripcion_id = v_e.suscripcion_id and estado in ('PENDIENTE', 'REINTENTO');
  end if;

  return jsonb_build_object('entrega_id', v_e.id, 'estado', v_estado);
end;
$$;
comment on function api.entrega_registrar(uuid, integer, text, text) is
  'Despacho (N-151, N-155): resultado del intento reclamado; solo service_role. ENVIADA no significa leída.';

-- Limpieza diaria (N-152).
create function app.limpiar_avisos(p_instante timestamptz default clock_timestamp())
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_vencidas integer;
  v_borrados integer;
begin
  perform app.iniciar_proceso_sistema('pg_cron:limpieza_avisos');
  update app.entrega e set estado = 'VENCIDA'
    from app.outbox o
   where o.id = e.outbox_id and e.estado in ('PENDIENTE', 'REINTENTO') and o.vence_en <= p_instante;
  get diagnostics v_vencidas = row_count;
  delete from app.outbox o
   where o.creado_en < p_instante - interval '30 days'
     and not exists (select 1 from app.entrega e
                      where e.outbox_id = o.id and e.estado = 'RECLAMADA' and e.reclamada_hasta > p_instante);
  get diagnostics v_borrados = row_count;
  return jsonb_build_object('entregas_vencidas', v_vencidas, 'avisos_borrados', v_borrados);
end;
$$;
comment on function app.limpiar_avisos(timestamptz) is
  'N-152: marca vencidas las entregas que no salieron y borra los avisos de más de 30 días.';

-- 03:15 de Lima = 08:15 UTC (pg_cron usa UTC), después de la limpieza de familias.
select cron.schedule('asistencia-qr-limpieza-avisos', '15 8 * * *', 'select app.limpiar_avisos()');

revoke all on function api.outbox_reclamar(integer), api.entrega_registrar(uuid, integer, text, text),
  app.limpiar_avisos(timestamptz)
  from public, anon, authenticated, service_role;
-- Solo la Edge Function de despacho, con la clave secreta (N-155).
grant execute on function api.outbox_reclamar(integer), api.entrega_registrar(uuid, integer, text, text) to service_role;
