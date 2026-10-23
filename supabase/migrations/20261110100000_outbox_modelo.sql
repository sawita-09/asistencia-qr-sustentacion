-- =============================================================================
-- Outbox de avisos a la familia (E3, F11d): modelo
-- Requisitos: RF-NOT-01, RF-NOT-02, RF-NOT-04 · Base Maestra §6.13, §9.6, §10,
--             §11.5, N-145 a N-155 · ADR-10
-- Qué hace:
--   - app.suscripcion: destino de un canal (hoy solo WEB_PUSH) de un apoderado.
--     Solo la estructura (N-150): el alta, la baja y la protección de los datos
--     de destino llegan en F11e.
--   - app.outbox: un aviso por hecho o cambio de clasificación de un estudiante
--     (N-145, N-146). Solo códigos, nunca nombres (N-153). Vence a las 12 horas
--     (N-151). ACTIVO, REEMPLAZADO por un aviso posterior del mismo día (N-147)
--     o DESCARTADO porque su hecho se anuló antes de salir.
--   - app.entrega: un intento de envío del aviso a una suscripción. La clave
--     (aviso, suscripción) es la deduplicación; ENVIADA no significa leída
--     (RF-NOT-02, N-152). Hasta 5 intentos (N-151).
--   Las tablas de avisos son derivadas: se borran en cascada con el
--   estudiante, el hecho o el apoderado, y a los 30 días (N-152).
-- Reversión:  no aplica (tablas nuevas, vacías).
-- =============================================================================

create table app.suscripcion (
  id              uuid primary key default gen_random_uuid(),
  apoderado_id    uuid not null references app.apoderado (cuenta_id) on delete cascade,
  canal           text not null default 'WEB_PUSH',
  destino         jsonb not null,
  estado          text not null default 'ACTIVA',
  creado_en       timestamptz not null default clock_timestamp(),
  actualizado_en  timestamptz not null default clock_timestamp(),
  constraint suscripcion_canal_valido check (canal in ('WEB_PUSH')),
  constraint suscripcion_destino_valido check (jsonb_typeof(destino) = 'object'),
  constraint suscripcion_estado_valido check (estado in ('ACTIVA', 'CADUCADA', 'BAJA'))
);
comment on table app.suscripcion is
  'Destino de un canal de avisos de un apoderado (ADR-10, N-150). CADUCADA: el servicio del canal la rechazó; '
  'BAJA: la quitó el apoderado.';
alter table app.suscripcion enable row level security;
create index suscripcion_activa_idx on app.suscripcion (apoderado_id) where estado = 'ACTIVA';

create trigger suscripcion_marcar_actualizado
  before update on app.suscripcion
  for each row execute function app.marcar_actualizado_en();

create table app.outbox (
  id             uuid primary key default gen_random_uuid(),
  estudiante_id  uuid not null references app.estudiante (id) on delete cascade,
  fecha          date not null,
  tipo           text not null,
  correccion     boolean not null default false,
  hecho_id       uuid references app.hecho_asistencia (id) on delete cascade,
  datos          jsonb not null default '{}'::jsonb,
  clave          text,
  estado         text not null default 'ACTIVO',
  creado_en      timestamptz not null default clock_timestamp(),
  vence_en       timestamptz not null default clock_timestamp() + interval '12 hours',
  cerrado_en     timestamptz,
  constraint outbox_tipo_valido check (tipo in ('INGRESO', 'CLASIFICACION', 'MOVIMIENTO', 'MOVIMIENTO_ANULADO')),
  constraint outbox_hecho_requerido check ((tipo = 'CLASIFICACION') = (hecho_id is null)),
  constraint outbox_datos_validos check (jsonb_typeof(datos) = 'object'),
  constraint outbox_estado_valido check (estado in ('ACTIVO', 'REEMPLAZADO', 'DESCARTADO')),
  constraint outbox_cierre_coherente check ((estado = 'ACTIVO') = (cerrado_en is null)),
  constraint outbox_vence_despues check (vence_en > creado_en),
  constraint outbox_clave_unica unique (clave)
);
comment on table app.outbox is
  'Avisos a la familia nacidos en la transacción del hecho (RF-NOT-02, N-145). Solo códigos, sin nombres (N-153).';
comment on column app.outbox.clave is
  'Deduplicación de los avisos de un hecho: HECHO:<id> o ANULACION:<id>. Nula en los de clasificación.';
alter table app.outbox enable row level security;
create index outbox_activo_dia_idx on app.outbox (estudiante_id, fecha) where estado = 'ACTIVO';
create index outbox_hecho_idx on app.outbox (hecho_id) where hecho_id is not null;
create index outbox_creado_idx on app.outbox (creado_en);

create table app.entrega (
  id                uuid primary key default gen_random_uuid(),
  outbox_id         uuid not null references app.outbox (id) on delete cascade,
  suscripcion_id    uuid not null references app.suscripcion (id) on delete cascade,
  estado            text not null default 'PENDIENTE',
  intentos          smallint not null default 0,
  disponible_desde  timestamptz not null default clock_timestamp(),
  reclamada_hasta   timestamptz,
  ultimo_error      text,
  enviada_en        timestamptz,
  creado_en         timestamptz not null default clock_timestamp(),
  actualizado_en    timestamptz not null default clock_timestamp(),
  constraint entrega_unica unique (outbox_id, suscripcion_id),
  constraint entrega_estado_valido check (estado in
    ('PENDIENTE', 'RECLAMADA', 'REINTENTO', 'ENVIADA', 'FALLIDA', 'DESCARTADA', 'VENCIDA')),
  constraint entrega_intentos_validos check (intentos between 0 and 5),
  constraint entrega_reclamo_coherente check ((estado = 'RECLAMADA') = (reclamada_hasta is not null)),
  constraint entrega_envio_coherente check ((estado = 'ENVIADA') = (enviada_en is not null)),
  constraint entrega_error_valido check (ultimo_error is null or ultimo_error ~ '^[a-z0-9_]{1,60}$')
);
comment on table app.entrega is
  'Envío de un aviso a una suscripción (RF-NOT-02). Única por aviso y suscripción (deduplicación). '
  'ENVIADA significa aceptada por el servicio del canal, no leída (N-152).';
comment on column app.entrega.ultimo_error is 'Código corto del último error (nunca el mensaje del servicio ni datos personales).';
alter table app.entrega enable row level security;
create index entrega_por_reclamar_idx on app.entrega (disponible_desde) where estado in ('PENDIENTE', 'REINTENTO');
create index entrega_reclamada_idx on app.entrega (reclamada_hasta) where estado = 'RECLAMADA';
create index entrega_suscripcion_idx on app.entrega (suscripcion_id);

create trigger entrega_marcar_actualizado
  before update on app.entrega
  for each row execute function app.marcar_actualizado_en();

revoke all on table app.suscripcion, app.outbox, app.entrega from public, anon, authenticated, service_role;
