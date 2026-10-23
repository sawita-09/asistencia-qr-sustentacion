-- =============================================================================
-- Incidencias docentes (E2, F10e): modelo
-- Requisitos: RF-INC-01 a RF-INC-05 · Base Maestra §6.12, §10, N-84 a N-96
-- Qué hace:
--   - app.incidencia: un caso de una sola aula (N-84) con curso, fecha y hora
--     de la situación, observación (N-86), estado (RF-INC-02) y responsable
--     actual. Los estados guardan coherencia con sus datos (resultado al
--     resolver, motivo al cancelar; N-90).
--   - app.incidencia_estudiante y app.incidencia_destinatario: los estudiantes
--     reportados y los auxiliares que reciben el caso (lista fijada al crear,
--     N-87; la reasignación puede añadir uno, N-89).
--   - app.incidencia_evento: el historial del caso (creación, ediciones, notas,
--     asumir, reasignar, resolver, cancelar). Solo inserciones.
--   - app.incidencia_visible(cuenta, incidencia): administrador, autor o
--     destinatario (matriz §5).
--   Nada de esto toca la asistencia (RF-INC-05).
-- Reversión:  no aplica (tablas nuevas, vacías).
-- =============================================================================

create table app.incidencia (
  id                  uuid primary key default gen_random_uuid(),
  aula_id             uuid not null references app.aula (id) on delete restrict,
  autor_id            uuid not null references app.cuenta (id) on delete restrict,
  curso               text not null,
  fecha               date not null,
  hora                time not null,
  observacion         text not null,
  para_todos          boolean not null default false,
  estado              text not null default 'PENDIENTE',
  responsable_id      uuid references app.cuenta (id) on delete restrict,
  resultado           text,
  resuelta_en         timestamptz,
  motivo_cancelacion  text,
  cancelada_en        timestamptz,
  creada_en           timestamptz not null default clock_timestamp(),
  actualizada_en      timestamptz not null default clock_timestamp(),
  constraint incidencia_estado_valido check (estado in ('PENDIENTE', 'EN_ATENCION', 'RESUELTA', 'CANCELADA')),
  constraint incidencia_curso_valido check (
    char_length(curso) between 2 and 80 and curso = btrim(curso) and curso !~ '[[:cntrl:]]'),
  constraint incidencia_observacion_valida check (
    char_length(observacion) between 3 and 1000 and observacion = btrim(observacion)
    and observacion !~ '[\x01-\x09\x0b-\x1f\x7f]'),
  constraint incidencia_resultado_valido check (
    resultado is null or (char_length(resultado) between 3 and 1000 and resultado !~ '[\x01-\x09\x0b-\x1f\x7f]')),
  constraint incidencia_estado_coherente check (
    case estado
      when 'PENDIENTE' then responsable_id is null and resultado is null and resuelta_en is null
                            and motivo_cancelacion is null and cancelada_en is null
      when 'EN_ATENCION' then responsable_id is not null and resultado is null and resuelta_en is null
                              and motivo_cancelacion is null and cancelada_en is null
      when 'RESUELTA' then responsable_id is not null and resultado is not null and resuelta_en is not null
                           and motivo_cancelacion is null and cancelada_en is null
      when 'CANCELADA' then responsable_id is null and resultado is null and resuelta_en is null
                            and motivo_cancelacion is not null and cancelada_en is not null
    end)
);
comment on table app.incidencia is
  'Incidencia comunicada por un docente a los auxiliares (RF-INC-01). Nunca cambia la asistencia (RF-INC-05).';
comment on column app.incidencia.para_todos is
  'Se eligió «todos los auxiliares»: la lista se fijó al crear el caso (N-87).';
alter table app.incidencia enable row level security;
create index incidencia_aula_fecha_idx on app.incidencia (aula_id, fecha)
  where estado in ('PENDIENTE', 'EN_ATENCION');
create index incidencia_autor_idx on app.incidencia (autor_id, creada_en desc);
create index incidencia_responsable_idx on app.incidencia (responsable_id) where responsable_id is not null;

create table app.incidencia_estudiante (
  incidencia_id  uuid not null references app.incidencia (id) on delete restrict,
  estudiante_id  uuid not null references app.estudiante (id) on delete restrict,
  primary key (incidencia_id, estudiante_id)
);
comment on table app.incidencia_estudiante is 'Estudiantes reportados en una incidencia (RF-INC-01).';
alter table app.incidencia_estudiante enable row level security;
create index incidencia_estudiante_idx on app.incidencia_estudiante (estudiante_id);

create table app.incidencia_destinatario (
  incidencia_id    uuid not null references app.incidencia (id) on delete restrict,
  cuenta_id        uuid not null references app.cuenta (id) on delete restrict,
  por_reasignacion boolean not null default false,
  agregado_en      timestamptz not null default clock_timestamp(),
  primary key (incidencia_id, cuenta_id)
);
comment on table app.incidencia_destinatario is
  'Auxiliares que reciben la incidencia (RF-INC-01, N-87); una reasignación puede añadir uno (N-89).';
alter table app.incidencia_destinatario enable row level security;
create index incidencia_destinatario_idx on app.incidencia_destinatario (cuenta_id);

create table app.incidencia_evento (
  id             uuid primary key default gen_random_uuid(),
  incidencia_id  uuid not null references app.incidencia (id) on delete restrict,
  tipo           text not null,
  actor_id       uuid not null,
  texto          text,
  datos          jsonb not null default '{}'::jsonb,
  creado_en      timestamptz not null default clock_timestamp(),
  constraint incidencia_evento_tipo_valido check (tipo in (
    'CREADA', 'EDITADA', 'NOTA', 'ASUMIDA', 'REASIGNADA', 'RESUELTA', 'CANCELADA')),
  constraint incidencia_evento_texto_valido check (
    texto is null or (char_length(texto) between 3 and 1000 and texto !~ '[\x01-\x09\x0b-\x1f\x7f]'))
);
comment on table app.incidencia_evento is 'Historial de cada incidencia (solo inserciones).';
alter table app.incidencia_evento enable row level security;
create index incidencia_evento_idx on app.incidencia_evento (incidencia_id, creado_en);

-- -----------------------------------------------------------------------------
-- El historial no se modifica ni se borra
-- -----------------------------------------------------------------------------
create function app.impedir_modificar_historial_incidencia()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  perform app.lanzar('historial_inmutable', 'El historial de la incidencia no se puede modificar ni eliminar.', 403);
  return null;
end;
$$;

create trigger incidencia_evento_sin_update_delete
  before update or delete on app.incidencia_evento
  for each row execute function app.impedir_modificar_historial_incidencia();

create trigger incidencia_evento_sin_truncate
  before truncate on app.incidencia_evento
  for each statement execute function app.impedir_modificar_historial_incidencia();

-- -----------------------------------------------------------------------------
-- Quién ve una incidencia (matriz §5): el administrador todas; el autor las
-- suyas; el auxiliar las que recibe (también si ya la asumió otro, N-88).
-- -----------------------------------------------------------------------------
create function app.incidencia_visible(p_cuenta_id uuid, p_incidencia_id uuid)
returns boolean
language sql
stable
set search_path = ''
as $$
  select 'ADMIN' = any (app.roles_vigentes(p_cuenta_id))
      or exists (select 1 from app.incidencia i where i.id = p_incidencia_id and i.autor_id = p_cuenta_id)
      or exists (select 1 from app.incidencia_destinatario d
                  where d.incidencia_id = p_incidencia_id and d.cuenta_id = p_cuenta_id
                    and 'AUXILIAR' = any (app.roles_vigentes(p_cuenta_id)));
$$;
comment on function app.incidencia_visible(uuid, uuid) is
  'La cuenta puede consultar la incidencia (matriz §5): administrador, autor o auxiliar destinatario.';

revoke all on table app.incidencia, app.incidencia_estudiante, app.incidencia_destinatario, app.incidencia_evento
  from public, anon, authenticated, service_role;
revoke all on function app.impedir_modificar_historial_incidencia() from public, anon, authenticated, service_role;
revoke all on function app.incidencia_visible(uuid, uuid) from public, anon, authenticated, service_role;
