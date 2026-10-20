-- =============================================================================
-- Estudiantes, documentos y asignaciones (estructura y núcleo)
-- Requisitos: RF-EST-01, RF-EST-03, RF-EST-06, RF-EST-07, RF-EST-08,
--             RF-ORG-02 · Base Maestra §4 (invariantes 1 y 2), §10, §18
--             (N-01, N-12, N-16, N-17, N-18) · ADR-03, ADR-05
-- Qué hace:
--   - app.estudiante: UUID interno + ID visible EST-000001 de una secuencia
--     global que nunca se reutiliza (el número y el UUID no se pueden cambiar).
--   - app.documento_estudiante: historial de documentos. Un VIGENTE por tipo y
--     estudiante; (tipo, número) único entre los vigentes. Corregir un error
--     ANULA el documento erróneo (libera el número) y crea otro vigente. Con
--     código y DNI, ambos quedan vigentes (N-18).
--   - app.causa_termino (catálogo) y app.asignacion_estudiante: rango
--     semiabierto [inicio, fin+1) dentro del año, sin superposición para un
--     estudiante (EXCLUDE con btree_gist).
--   - app.caso_revision: estructura mínima (la bandeja es C2, F8). En F4 solo
--     se abre por incorporación retroactiva cuando el aula ya tiene registros
--     o cierres entre la fecha efectiva y ayer (N-16); en F4 todavía no existen
--     registros: app.aula_tiene_registros_entre la amplía F7.
--   - Inhabilitar un aula exige terminar también sus asignaciones de
--     estudiantes, y corregir las fechas de un año mueve las asignaciones
--     abiertas (de estudiantes y docentes) al nuevo fin y rechaza dejar alguna
--     fuera del año (antes solo se validaba el solape entre años).
-- Reversión:  estructura nueva. api.anio_actualizar_fechas y
--             app.exigir_aula_inhabilitable vuelven a su versión de F3
--             (20261020100000 y 20261020100400) si se retira esta migración.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Estudiante
-- -----------------------------------------------------------------------------
create sequence app.estudiante_numero_seq as bigint start 1 minvalue 1 no cycle;

create table app.estudiante (
  id                uuid primary key default gen_random_uuid(),
  numero            bigint not null default nextval('app.estudiante_numero_seq') unique,
  codigo            text generated always as (
                      'EST-' || case when numero < 1000000 then lpad(numero::text, 6, '0')
                                     else numero::text end) stored,
  apellidos         text not null,
  nombres           text not null,
  fecha_nacimiento  date not null,
  creado_por        uuid,
  creado_en         timestamptz not null default now(),
  actualizado_en    timestamptz not null default now(),
  constraint estudiante_numero_positivo check (numero > 0),
  constraint estudiante_codigo_unico unique (codigo),
  constraint estudiante_nacimiento_valido check (fecha_nacimiento >= date '1900-01-01')
);
alter sequence app.estudiante_numero_seq owned by app.estudiante.numero;
comment on table app.estudiante is
  'Estudiante: UUID interno y ID visible EST-000001 (secuencia global, nunca reutilizada; N-01). '
  'Fecha de nacimiento visible solo para ADMIN y AUXILIAR (N-12).';
alter table app.estudiante enable row level security;

create function app.impedir_cambio_identidad_estudiante()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.id <> old.id or new.numero <> old.numero then
    raise exception 'La identidad del estudiante (UUID e ID visible) no se modifica.';
  end if;
  new.actualizado_en := now();
  return new;
end;
$$;

create trigger estudiante_identidad_inmutable
  before update on app.estudiante
  for each row execute function app.impedir_cambio_identidad_estudiante();

-- -----------------------------------------------------------------------------
-- Documentos
-- -----------------------------------------------------------------------------
-- Formato por tipo (N-17). El número se guarda como texto: conserva los ceros
-- iniciales (E-06).
create function app.documento_formato_valido(p_tipo text, p_numero text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select case p_tipo
           when 'DNI' then p_numero ~ '^[0-9]{8}$'
           when 'CODIGO_ESTUDIANTE' then p_numero ~ '^[0-9]{14}$'
           when 'CE' then p_numero ~ '^[0-9A-Z]{6,12}$'
           when 'PASAPORTE' then p_numero ~ '^[0-9A-Z]{6,12}$'
           else false
         end;
$$;

create table app.documento_estudiante (
  id                uuid primary key default gen_random_uuid(),
  estudiante_id     uuid not null references app.estudiante (id) on delete restrict,
  tipo              text not null,
  numero            text not null,
  estado            text not null default 'VIGENTE',
  reemplaza_a       uuid references app.documento_estudiante (id) on delete restrict,
  registrado_por    uuid,
  registrado_en     timestamptz not null default now(),
  anulado_por       uuid,
  anulado_en        timestamptz,
  motivo_anulacion  text,
  constraint documento_tipo_valido check (tipo in ('DNI', 'CODIGO_ESTUDIANTE', 'CE', 'PASAPORTE')),
  constraint documento_formato check (app.documento_formato_valido(tipo, numero)),
  constraint documento_estado_valido check (estado in ('VIGENTE', 'ANULADO')),
  constraint documento_anulacion_completa check (
    (estado = 'VIGENTE' and anulado_en is null and motivo_anulacion is null)
    or (estado = 'ANULADO' and anulado_en is not null and motivo_anulacion is not null))
);
comment on table app.documento_estudiante is
  'Historial de documentos (RF-EST-03). VIGENTE: en uso. ANULADO: era un error y se corrigió '
  '(queda en el historial y libera el número). Un vigente por tipo; (tipo, número) único entre vigentes.';
alter table app.documento_estudiante enable row level security;
create unique index documento_vigente_unico on app.documento_estudiante (tipo, numero) where estado = 'VIGENTE';
create unique index documento_vigente_por_tipo on app.documento_estudiante (estudiante_id, tipo) where estado = 'VIGENTE';
create index documento_estudiante_idx on app.documento_estudiante (estudiante_id);

-- Normaliza (mayúsculas, sin espacios) y valida un documento.
create function app.normalizar_documento(p_tipo text, p_numero text)
returns text
language plpgsql
set search_path = ''
as $$
declare
  v_numero text := pg_catalog.upper(pg_catalog.regexp_replace(coalesce(p_numero, ''), '\s', '', 'g'));
begin
  if p_tipo is null or p_tipo not in ('DNI', 'CODIGO_ESTUDIANTE', 'CE', 'PASAPORTE') then
    perform app.lanzar('tipo_documento_invalido',
      'El tipo de documento debe ser DNI, CODIGO_ESTUDIANTE, CE o PASAPORTE.', 422);
  end if;
  if not app.documento_formato_valido(p_tipo, v_numero) then
    perform app.lanzar('documento_invalido', case p_tipo
      when 'DNI' then 'El DNI debe tener 8 dígitos.'
      when 'CODIGO_ESTUDIANTE' then 'El código de estudiante debe tener 14 dígitos.'
      else 'El CE o pasaporte debe tener de 6 a 12 letras o dígitos.' end, 422);
  end if;
  return v_numero;
end;
$$;

-- Documento que se muestra en listados y reportes: DNI > CE > pasaporte > código (N-18).
create function app.documento_principal(p_estudiante_id uuid)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object('tipo', d.tipo, 'numero', d.numero)
    from app.documento_estudiante d
   where d.estudiante_id = p_estudiante_id and d.estado = 'VIGENTE'
   order by case d.tipo when 'DNI' then 1 when 'CE' then 2 when 'PASAPORTE' then 3 else 4 end
   limit 1;
$$;

-- Si (tipo, número) ya es un documento vigente de OTRO estudiante, rechaza
-- indicando su ID visible: nunca se fusionan identidades (RF-EST-05).
create function app.exigir_documento_libre(p_tipo text, p_numero text, p_estudiante_id uuid)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_codigo text;
begin
  select e.codigo into v_codigo
    from app.documento_estudiante d
    join app.estudiante e on e.id = d.estudiante_id
   where d.tipo = p_tipo and d.numero = p_numero and d.estado = 'VIGENTE'
     and d.estudiante_id is distinct from p_estudiante_id;
  if v_codigo is not null then
    perform app.lanzar('documento_duplicado',
      format('Ese documento ya pertenece al estudiante %s. Revisa si es la misma persona: el sistema no une registros.', v_codigo),
      409);
  end if;
end;
$$;

-- -----------------------------------------------------------------------------
-- Causas de término y asignaciones
-- -----------------------------------------------------------------------------
create table app.causa_termino (
  codigo       text primary key,
  descripcion  text not null,
  manual       boolean not null,
  solo_admin   boolean not null default false,
  orden        smallint not null unique
);
comment on table app.causa_termino is
  'Catálogo de causas de término (RF-EST-07). manual: se elige al terminar una asignación; '
  'CAMBIO_AULA la pone el cambio de aula y FIN_DE_AÑO el cierre del año (C2).';
alter table app.causa_termino enable row level security;
insert into app.causa_termino (codigo, descripcion, manual, solo_admin, orden) values
  ('CAMBIO_AULA', 'Cambio de aula', false, false, 1),
  ('TRASLADO_OTRA_IE', 'Traslado a otra institución educativa', true, false, 2),
  ('RETIRO', 'Retiro', true, false, 3),
  ('FALLECIMIENTO', 'Fallecimiento', true, true, 4),
  ('FIN_DE_AÑO', 'Fin del año escolar', false, false, 5);

-- Permite la clave foránea compuesta (aula, año) de las asignaciones.
alter table app.aula add constraint aula_id_anio_unico unique (id, anio_id);

create table app.asignacion_estudiante (
  id                     uuid primary key default gen_random_uuid(),
  estudiante_id          uuid not null references app.estudiante (id) on delete restrict,
  aula_id                uuid not null,
  anio_id                uuid not null,
  vigencia               daterange not null,
  origen                 text not null,
  asignacion_anterior_id uuid references app.asignacion_estudiante (id) on delete restrict,
  causa_termino          text references app.causa_termino (codigo),
  motivo_termino         text,
  registrada_por         uuid,
  registrada_en          timestamptz not null default now(),
  terminada_por          uuid,
  terminada_en           timestamptz,
  constraint asignacion_estudiante_aula_fk foreign key (aula_id, anio_id)
    references app.aula (id, anio_id) on delete restrict,
  constraint asignacion_estudiante_vigencia_valida check (
    not isempty(vigencia) and lower_inc(vigencia) and not upper_inc(vigencia)
    and not lower_inf(vigencia) and not upper_inf(vigencia)),
  constraint asignacion_estudiante_origen_valido check (
    origen in ('REGISTRO', 'INCORPORACION', 'CAMBIO_AULA', 'IMPORTACION')),
  constraint asignacion_estudiante_sin_superposicion exclude using gist (
    estudiante_id extensions.gist_uuid_ops with =,
    vigencia with &&)
);
comment on table app.asignacion_estudiante is
  'Estudiante ↔ aula en [inicio, fin+1) dentro del año (RF-EST-06). Sin superposición (invariante 2). '
  'causa_termino nula: abierta hasta el fin del año.';
alter table app.asignacion_estudiante enable row level security;
create index asignacion_estudiante_aula_idx on app.asignacion_estudiante using gist (aula_id extensions.gist_uuid_ops, vigencia);
create index asignacion_estudiante_anio_idx on app.asignacion_estudiante (anio_id);

-- La vigencia no sale del año del aula (también fuera de las RPC).
create function app.validar_asignacion_en_anio()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_anio app.anio_escolar;
begin
  select * into v_anio from app.anio_escolar where id = new.anio_id;
  if lower(new.vigencia) < v_anio.inicio or upper(new.vigencia) > v_anio.fin + 1 then
    perform app.lanzar('asignacion_fuera_del_anio',
      'Las fechas de la asignación deben estar dentro del año escolar.', 422);
  end if;
  return new;
end;
$$;

create trigger asignacion_estudiante_dentro_del_anio
  before insert or update of vigencia, aula_id, anio_id on app.asignacion_estudiante
  for each row execute function app.validar_asignacion_en_anio();

-- Asignación que cubre una fecha (como máximo una, por el EXCLUDE).
create function app.asignacion_en_fecha(p_estudiante_id uuid, p_fecha date)
returns app.asignacion_estudiante
language sql
stable
set search_path = ''
as $$
  select * from app.asignacion_estudiante
   where estudiante_id = p_estudiante_id and vigencia @> p_fecha;
$$;

-- -----------------------------------------------------------------------------
-- Casos en revisión (estructura mínima; la bandeja y su resolución son F8)
-- -----------------------------------------------------------------------------
create table app.caso_revision (
  id             uuid primary key default gen_random_uuid(),
  tipo           text not null,
  estado         text not null default 'ABIERTO',
  estudiante_id  uuid references app.estudiante (id) on delete restrict,
  aula_id        uuid references app.aula (id) on delete restrict,
  desde          date,
  hasta          date,
  referencias    jsonb not null default '{}'::jsonb,
  creado_por     uuid,
  creado_en      timestamptz not null default now(),
  resuelto_por   uuid,
  resuelto_en    timestamptz,
  resolucion     text,
  constraint caso_revision_tipo_valido check (tipo in (
    'INCORPORACION_RETROACTIVA', 'SUSPENSION_RETROACTIVA', 'CAMBIO_CALENDARIO',
    'SALIDA_AUTOMATICA_INCIERTA', 'CONFLICTO_CIERRE')),
  constraint caso_revision_estado_valido check (estado in ('ABIERTO', 'RESUELTO', 'DESCARTADO')),
  constraint caso_revision_rango_valido check (desde is null or hasta is null or desde <= hasta)
);
comment on table app.caso_revision is
  'Situación que el sistema no resuelve solo (Base §4, RF-REV-01). La bandeja y la resolución son C2 (F8).';
alter table app.caso_revision enable row level security;
create index caso_revision_estudiante_idx on app.caso_revision (estudiante_id) where estado = 'ABIERTO';

-- ¿El aula tiene hechos de asistencia o cierres diarios entre dos fechas?
-- En F4 todavía no existen esas tablas: siempre falso. F7 la amplía (N-16).
create function app.aula_tiene_registros_entre(p_aula_id uuid, p_desde date, p_hasta date)
returns boolean
language plpgsql
stable
set search_path = ''
as $$
begin
  if p_aula_id is null or p_desde is null or p_hasta is null or p_desde > p_hasta then
    return false;
  end if;
  return false;
end;
$$;

-- RF-EST-08 (N-16): una asignación que empieza antes de hoy abre un caso en
-- revisión solo si su aula ya tiene registros o cierres en [inicio, ayer]. No
-- inventa presencias ni faltas. Devuelve el id del caso o NULL.
create function app.revisar_incorporacion(p_asignacion_id uuid)
returns uuid
language plpgsql
set search_path = ''
as $$
declare
  v_asignacion app.asignacion_estudiante;
  v_hasta date;
  v_caso uuid;
begin
  select * into v_asignacion from app.asignacion_estudiante where id = p_asignacion_id;
  if not found then
    return null;
  end if;
  v_hasta := least(app.fecha_escolar() - 1, upper(v_asignacion.vigencia) - 1);
  if lower(v_asignacion.vigencia) > v_hasta then
    return null;
  end if;
  if not app.aula_tiene_registros_entre(v_asignacion.aula_id, lower(v_asignacion.vigencia), v_hasta) then
    return null;
  end if;

  insert into app.caso_revision (tipo, estudiante_id, aula_id, desde, hasta, referencias, creado_por)
  values ('INCORPORACION_RETROACTIVA', v_asignacion.estudiante_id, v_asignacion.aula_id,
          lower(v_asignacion.vigencia), v_hasta,
          jsonb_build_object('asignacion_id', v_asignacion.id, 'origen', v_asignacion.origen),
          (select actor_id from app.actor_actual()))
  returning id into v_caso;
  perform app.auditar('caso_revision.abrir', 'caso_revision', v_caso::text, null,
    jsonb_build_object('tipo', 'INCORPORACION_RETROACTIVA', 'asignacion_id', v_asignacion.id,
                       'desde', lower(v_asignacion.vigencia), 'hasta', v_hasta));
  return v_caso;
end;
$$;

-- -----------------------------------------------------------------------------
-- Ajustes a la organización escolar
-- -----------------------------------------------------------------------------
create or replace function app.exigir_aula_inhabilitable(p_aula_id uuid)
returns void
language plpgsql
set search_path = ''
as $$
begin
  if exists (select 1 from app.asignacion_docente
              where aula_id = p_aula_id and upper(vigencia) > app.fecha_escolar()) then
    perform app.lanzar('aula_con_asignaciones',
      'El aula tiene asignaciones docentes vigentes o futuras. Termínalas antes de inhabilitarla.', 409);
  end if;
  if exists (select 1 from app.asignacion_estudiante
              where aula_id = p_aula_id and upper(vigencia) > app.fecha_escolar()) then
    perform app.lanzar('aula_con_estudiantes',
      'El aula tiene estudiantes asignados vigentes o futuros. Cámbialos de aula o termina sus asignaciones antes de inhabilitarla.', 409);
  end if;
end;
$$;

-- Al corregir las fechas del año, las asignaciones abiertas (hasta el fin del
-- año) siguen al nuevo fin. Se rechaza dejar cualquier asignación fuera.
create function app.ajustar_asignaciones_al_anio(p_anio app.anio_escolar, p_inicio date, p_fin date)
returns void
language plpgsql
set search_path = ''
as $$
begin
  if exists (select 1 from app.asignacion_estudiante a
              where a.anio_id = p_anio.id
                and (lower(a.vigencia) < p_inicio
                     or lower(a.vigencia) > p_fin
                     or ((a.causa_termino is not null or upper(a.vigencia) <> p_anio.fin + 1)
                         and upper(a.vigencia) > p_fin + 1)))
     or exists (select 1 from app.asignacion_docente d join app.aula x on x.id = d.aula_id
                 where x.anio_id = p_anio.id
                   and (lower(d.vigencia) < p_inicio
                        or lower(d.vigencia) > p_fin
                        or (upper(d.vigencia) <> p_anio.fin + 1 and upper(d.vigencia) > p_fin + 1))) then
    perform app.lanzar('asignaciones_fuera_del_anio',
      'Hay asignaciones de estudiantes o docentes que quedarían fuera de las nuevas fechas. Corrígelas antes.', 409);
  end if;

  update app.asignacion_estudiante
     set vigencia = daterange(lower(vigencia), p_fin + 1, '[)')
   where anio_id = p_anio.id and causa_termino is null and upper(vigencia) = p_anio.fin + 1
     and p_fin <> p_anio.fin;
  update app.asignacion_docente d
     set vigencia = daterange(lower(d.vigencia), p_fin + 1, '[)')
    from app.aula x
   where x.id = d.aula_id and x.anio_id = p_anio.id
     and d.motivo_termino is null and upper(d.vigencia) = p_anio.fin + 1 and p_fin <> p_anio.fin;
end;
$$;

create or replace function api.anio_actualizar_fechas(
  p_operation_id uuid,
  p_anio_id uuid,
  p_inicio date,
  p_fin date,
  p_motivo text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_anio app.anio_escolar;
  v_motivo text;
  v_contenido jsonb;
  v_previo jsonb;
  v_antes jsonb;
  v_resultado jsonb;
begin
  perform app.exigir_personal(array['ADMIN'], true);
  v_motivo := app.exigir_motivo(p_motivo);
  if p_inicio is null or p_fin is null or p_inicio >= p_fin then
    perform app.lanzar('rango_invalido', 'La fecha de inicio debe ser anterior a la de fin.', 422);
  end if;

  v_contenido := jsonb_build_object('anio_id', p_anio_id, 'inicio', p_inicio, 'fin', p_fin, 'motivo', v_motivo);
  v_previo := app.idempotencia_iniciar(p_operation_id, 'anio.actualizar_fechas', v_contenido);
  if v_previo is not null then
    return v_previo;
  end if;

  v_anio := app.anio_o_error(p_anio_id);
  perform app.exigir_anio_modificable(v_anio);
  if extract(year from p_inicio) <> v_anio.anio or extract(year from p_fin) <> v_anio.anio then
    perform app.lanzar('fechas_fuera_del_anio', 'El inicio y el fin deben pertenecer al año indicado.', 422);
  end if;
  if exists (select 1 from app.anio_escolar
              where id <> p_anio_id
                and daterange(inicio, fin, '[]') && daterange(p_inicio, p_fin, '[]')) then
    perform app.lanzar('anio_se_solapa', 'Las fechas se superponen con otro año escolar.', 409);
  end if;

  v_antes := app.resumen_anio(p_anio_id);
  update app.anio_escolar set inicio = p_inicio, fin = p_fin
   where id = p_anio_id and (inicio, fin) is distinct from (p_inicio, p_fin);
  if (v_anio.inicio, v_anio.fin) is distinct from (p_inicio, p_fin) then
    -- Después de guardar el rango nuevo (el disparador de las asignaciones lo
    -- usa); v_anio conserva el rango anterior para reconocer las abiertas.
    perform app.ajustar_asignaciones_al_anio(v_anio, p_inicio, p_fin);
  end if;
  v_resultado := app.resumen_anio(p_anio_id);
  if v_antes is distinct from v_resultado then
    perform app.auditar('anio.actualizar_fechas', 'anio_escolar', p_anio_id::text, v_antes, v_resultado, v_motivo);
  end if;
  perform app.idempotencia_registrar(p_operation_id, 'anio.actualizar_fechas', v_contenido, v_resultado);
  return v_resultado;
end;
$$;

-- -----------------------------------------------------------------------------
-- Privilegios
-- -----------------------------------------------------------------------------
revoke all on sequence app.estudiante_numero_seq from public, anon, authenticated, service_role;
revoke all on table app.estudiante from public, anon, authenticated, service_role;
revoke all on table app.documento_estudiante from public, anon, authenticated, service_role;
revoke all on table app.causa_termino from public, anon, authenticated, service_role;
revoke all on table app.asignacion_estudiante from public, anon, authenticated, service_role;
revoke all on table app.caso_revision from public, anon, authenticated, service_role;

revoke all on function app.impedir_cambio_identidad_estudiante() from public, anon, authenticated, service_role;
revoke all on function app.documento_formato_valido(text, text) from public, anon, authenticated, service_role;
revoke all on function app.normalizar_documento(text, text) from public, anon, authenticated, service_role;
revoke all on function app.documento_principal(uuid) from public, anon, authenticated, service_role;
revoke all on function app.exigir_documento_libre(text, text, uuid) from public, anon, authenticated, service_role;
revoke all on function app.validar_asignacion_en_anio() from public, anon, authenticated, service_role;
revoke all on function app.asignacion_en_fecha(uuid, date) from public, anon, authenticated, service_role;
revoke all on function app.aula_tiene_registros_entre(uuid, date, date) from public, anon, authenticated, service_role;
revoke all on function app.revisar_incorporacion(uuid) from public, anon, authenticated, service_role;
revoke all on function app.exigir_aula_inhabilitable(uuid) from public, anon, authenticated, service_role;
revoke all on function app.ajustar_asignaciones_al_anio(app.anio_escolar, date, date) from public, anon, authenticated, service_role;
revoke all on function api.anio_actualizar_fechas(uuid, uuid, date, date, text) from public, anon, authenticated, service_role;
grant execute on function api.anio_actualizar_fechas(uuid, uuid, date, date, text) to authenticated;
