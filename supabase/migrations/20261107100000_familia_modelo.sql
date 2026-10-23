-- =============================================================================
-- Familia (E3, F11a): modelo
-- Requisitos: RF-APO-01 a RF-APO-04 · Base Maestra §6.13, §10, §11.5,
--             N-97 a N-118 · ADR-14
-- Qué hace:
--   - app.aviso_privacidad: textos versionados del aviso de privacidad (Ley
--     29733, N-115). El primero nace como BORRADOR.
--   - app.apoderado: perfil de apoderado unido a una cuenta (ADR-14). Una
--     cuenta FAMILIA o una del PERSONAL lo tiene si la persona es apoderado:
--     «rol APODERADO» = tener este perfil. Guarda documento (DNI o CE, N-109),
--     celular (N-110) y la versión del aviso aceptada.
--   - app.vinculo_apoderado: solicitud y vínculo apoderado ↔ estudiante, con
--     parentesco (N-111), cómo se identificó al estudiante (N-99), el aula con
--     que coincidió y su estado (PENDIENTE, APROBADO, RECHAZADO, REVOCADO). Un
--     solo vínculo abierto (pendiente o aprobado) por apoderado y estudiante.
--   - app.registro_familia: estado durable del registro público por
--     operation_id (como las invitaciones del personal, ADR-07).
--   - app.registro_intento: intentos del registro para los límites (N-112).
--     La conexión y el correo se guardan solo como huellas.
-- Reversión:  no aplica (tablas nuevas, vacías).
-- =============================================================================

create table app.aviso_privacidad (
  version       text primary key,
  texto         text not null,
  borrador      boolean not null default true,
  publicado_en  timestamptz not null default clock_timestamp(),
  constraint aviso_privacidad_version_valida check (version ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}(-[a-z0-9]+)?$'),
  constraint aviso_privacidad_texto_valido check (char_length(texto) between 100 and 20000)
);
comment on table app.aviso_privacidad is
  'Aviso de privacidad del registro de familias (Ley 29733, N-115). Rige la versión más reciente.';
alter table app.aviso_privacidad enable row level security;

create table app.apoderado (
  cuenta_id               uuid primary key references app.cuenta (id) on delete restrict,
  tipo_documento          text not null,
  numero_documento        text not null,
  telefono                text not null,
  privacidad_version      text not null references app.aviso_privacidad (version) on delete restrict,
  privacidad_aceptada_en  timestamptz not null,
  creado_en               timestamptz not null default clock_timestamp(),
  actualizado_en          timestamptz not null default clock_timestamp(),
  constraint apoderado_tipo_documento_valido check (tipo_documento in ('DNI', 'CE')),
  constraint apoderado_documento_valido check (
    (tipo_documento = 'DNI' and numero_documento ~ '^[0-9]{8}$')
    or (tipo_documento = 'CE' and numero_documento ~ '^[0-9A-Z]{9,12}$')),
  constraint apoderado_telefono_valido check (telefono ~ '^9[0-9]{8}$')
);
comment on table app.apoderado is
  'Perfil de apoderado de una cuenta (ADR-14): tenerlo equivale al rol APODERADO. '
  'Puede estar en una cuenta FAMILIA o en una del PERSONAL.';
alter table app.apoderado enable row level security;
create index apoderado_documento_idx on app.apoderado (tipo_documento, numero_documento);

create table app.vinculo_apoderado (
  id                 uuid primary key default gen_random_uuid(),
  apoderado_id       uuid not null references app.apoderado (cuenta_id) on delete restrict,
  estudiante_id      uuid not null references app.estudiante (id) on delete restrict,
  parentesco         text not null,
  parentesco_otro    text,
  identificado_con   text not null,
  grado              smallint not null,
  seccion            text not null,
  aula_id            uuid not null references app.aula (id) on delete restrict,
  estado             text not null default 'PENDIENTE',
  solicitado_en      timestamptz not null default clock_timestamp(),
  resuelto_por       uuid references app.cuenta (id) on delete restrict,
  resuelto_en        timestamptz,
  motivo             text,
  constraint vinculo_parentesco_valido check (parentesco in (
    'MADRE', 'PADRE', 'TUTOR_LEGAL', 'ABUELO', 'TIO', 'HERMANO_MAYOR', 'OTRO')),
  constraint vinculo_parentesco_otro_coherente check (
    (parentesco = 'OTRO' and parentesco_otro is not null
     and char_length(parentesco_otro) between 3 and 60 and parentesco_otro !~ '[[:cntrl:]]')
    or (parentesco <> 'OTRO' and parentesco_otro is null)),
  constraint vinculo_identificado_valido check (identificado_con in (
    'DNI', 'CE', 'CODIGO_ESTUDIANTE', 'PASAPORTE', 'ID_ESTUDIANTE')),
  constraint vinculo_estado_valido check (estado in ('PENDIENTE', 'APROBADO', 'RECHAZADO', 'REVOCADO')),
  constraint vinculo_resolucion_coherente check (
    (estado = 'PENDIENTE' and resuelto_por is null and resuelto_en is null and motivo is null)
    or (estado = 'APROBADO' and resuelto_por is not null and resuelto_en is not null)
    or (estado in ('RECHAZADO', 'REVOCADO') and resuelto_en is not null and motivo is not null)),
  -- N-118: nadie aprueba su propia solicitud.
  constraint vinculo_no_autoaprobado check (resuelto_por is distinct from apoderado_id)
);
comment on table app.vinculo_apoderado is
  'Solicitud y vínculo apoderado ↔ estudiante (RF-APO-02 a 04). Pendiente no da acceso; '
  'cada vínculo se aprueba por separado (N-13) y nadie aprueba el suyo (N-118).';
alter table app.vinculo_apoderado enable row level security;
create unique index vinculo_abierto_unico on app.vinculo_apoderado (apoderado_id, estudiante_id)
  where estado in ('PENDIENTE', 'APROBADO');
create index vinculo_estudiante_idx on app.vinculo_apoderado (estudiante_id) where estado = 'APROBADO';
create index vinculo_pendiente_idx on app.vinculo_apoderado (solicitado_en) where estado = 'PENDIENTE';

create table app.registro_familia (
  operation_id    uuid primary key,
  correo          text not null,
  huella          text not null,
  datos           jsonb not null,
  estado          text not null default 'RESERVADA',
  usuario_id      uuid,
  creada_en       timestamptz not null default clock_timestamp(),
  actualizada_en  timestamptz not null default clock_timestamp(),
  constraint registro_familia_estado_valido check (estado in ('RESERVADA', 'CONFIRMADA')),
  constraint registro_familia_confirmado_con_usuario check (estado <> 'CONFIRMADA' or usuario_id is not null),
  constraint registro_familia_huella_formato check (huella ~ '^[0-9a-f]{64}$')
);
comment on table app.registro_familia is
  'Estado durable del registro público de un apoderado por operation_id (ADR-07): RESERVADA '
  'mientras falta crear el usuario en Auth o la cuenta; CONFIRMADA cuando la cuenta existe.';
alter table app.registro_familia enable row level security;
create index registro_familia_correo_idx on app.registro_familia (correo) where estado = 'RESERVADA';

create table app.registro_intento (
  id               bigint generated always as identity primary key,
  huella_conexion  text not null,
  huella_correo    text,
  resultado        text not null,
  creado_en        timestamptz not null default clock_timestamp(),
  constraint registro_intento_resultado_valido check (resultado in ('FALLIDO', 'RESERVADO', 'LIMITADO')),
  constraint registro_intento_huellas_formato check (
    huella_conexion ~ '^[0-9a-f]{64}$' and (huella_correo is null or huella_correo ~ '^[0-9a-f]{64}$'))
);
comment on table app.registro_intento is
  'Intentos del registro de familias para los límites (N-112). Sin IP ni correo en claro.';
alter table app.registro_intento enable row level security;
create index registro_intento_conexion_idx on app.registro_intento (huella_conexion, creado_en);
create index registro_intento_correo_idx on app.registro_intento (huella_correo, creado_en)
  where huella_correo is not null;

-- -----------------------------------------------------------------------------
-- «Rol APODERADO» (ADR-14): la cuenta tiene perfil de apoderado.
-- -----------------------------------------------------------------------------
create function app.es_apoderado(p_cuenta_id uuid)
returns boolean
language sql
stable
set search_path = ''
as $$
  select exists (select 1 from app.apoderado a where a.cuenta_id = p_cuenta_id);
$$;
comment on function app.es_apoderado(uuid) is
  'La cuenta tiene el rol APODERADO (perfil en app.apoderado, ADR-14).';

create trigger apoderado_marcar_actualizado
  before update on app.apoderado
  for each row execute function app.marcar_actualizado_en();

-- Primer texto del aviso: borrador hasta que la usuaria y la institución lo aprueben (N-115).
insert into app.aviso_privacidad (version, borrador, texto) values ('2026-10-22-borrador', true,
$aviso$Aviso de privacidad — Registro de apoderados (BORRADOR, pendiente de aprobación institucional)

Responsable: Institución Educativa N.º 88021 «Alfonso Ugarte», Nuevo Chimbote.

Finalidad: verificar que usted es apoderado de un estudiante de la institución y, una vez aprobado el vínculo por el personal, permitirle consultar la asistencia de ese estudiante y recibir avisos sobre ella.

Datos que se guardan: sus nombres y apellidos, su correo, su documento (DNI o carné de extranjería), su celular, el parentesco con el estudiante y la fecha en que aceptó este aviso. Para verificar al estudiante se usan los datos que usted indica (documento o ID del carnet, fecha de nacimiento, grado y sección); no se guardan copias de ellos.

Quién los ve: el administrador y los auxiliares de la institución, para aprobar o rechazar el vínculo. No se comparten con terceros.

Conservación: si no confirma su correo en 48 horas, o si pasa 30 días sin ningún vínculo aprobado ni pendiente, su cuenta y sus datos se eliminan. Mientras tenga vínculos se conservan; puede pedir su eliminación en cualquier momento.

Sus derechos: puede pedir acceso, rectificación, cancelación u oposición sobre sus datos (Ley N.º 29733 y su reglamento) en la dirección de la institución.$aviso$);

revoke all on table app.aviso_privacidad, app.apoderado, app.vinculo_apoderado, app.registro_familia, app.registro_intento
  from public, anon, authenticated, service_role;
revoke all on function app.es_apoderado(uuid) from public, anon, authenticated, service_role;
