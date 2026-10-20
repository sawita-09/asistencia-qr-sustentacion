-- =============================================================================
-- Años escolares, grados y aulas
-- Requisitos: RF-ORG-01, RF-ORG-02 · Base Maestra §5, §7.9, §10
-- Qué hace:
--   - app.grado: catálogo 1–5 con el nombre en palabras (reporte mensual §6.10.1).
--   - app.anio_escolar: rango de fechas y estado PREPARACION → ACTIVO →
--     EN_CIERRE → CERRADO ⇄ REABIERTO. Un solo ACTIVO (índice único parcial);
--     sin solapes entre años. En C1 se usan PREPARACION y ACTIVO; al activar
--     un año, el ACTIVO anterior pasa a EN_CIERRE (§7.9). Cerrar y reabrir
--     llegan en C2 (F9).
--   - app.aula: año + grado + sección, única; se inhabilita, no se borra.
--     Inhabilitar exige resolver antes sus asignaciones vigentes: la
--     comprobación (app.exigir_aula_inhabilitable) la amplían las migraciones
--     de asignaciones docentes (F3) y de estudiantes (F4).
--   - RPC: crear y activar años, corregir sus fechas, crear aulas, cambiar su
--     estado y listar. Solo ADMIN escribe; cualquier personal consulta.
-- Reversión:  no aplica (estructura nueva).
-- =============================================================================

create table app.grado (
  numero  smallint primary key,
  nombre  text not null unique,
  constraint grado_numero_valido check (numero between 1 and 5)
);
alter table app.grado enable row level security;
insert into app.grado (numero, nombre) values
  (1, 'PRIMERO'), (2, 'SEGUNDO'), (3, 'TERCERO'), (4, 'CUARTO'), (5, 'QUINTO');

create table app.anio_escolar (
  id              uuid primary key default gen_random_uuid(),
  anio            integer not null unique,
  inicio          date not null,
  fin             date not null,
  estado          text not null default 'PREPARACION',
  creado_en       timestamptz not null default now(),
  actualizado_en  timestamptz not null default now(),
  constraint anio_escolar_valor_valido check (anio between 2020 and 2100),
  constraint anio_escolar_rango_valido check (inicio < fin),
  constraint anio_escolar_fechas_del_anio check (
    extract(year from inicio) = anio and extract(year from fin) = anio
  ),
  constraint anio_escolar_estado_valido check (
    estado in ('PREPARACION', 'ACTIVO', 'EN_CIERRE', 'CERRADO', 'REABIERTO')
  ),
  constraint anio_escolar_sin_solapes exclude using gist (daterange(inicio, fin, '[]') with &&)
);
comment on table app.anio_escolar is
  'Año escolar con rango inclusivo [inicio, fin] y estado (Base §7.9). Un solo ACTIVO.';
alter table app.anio_escolar enable row level security;
create unique index anio_escolar_activo_unico on app.anio_escolar ((true)) where estado = 'ACTIVO';

create table app.aula (
  id              uuid primary key default gen_random_uuid(),
  anio_id         uuid not null references app.anio_escolar (id) on delete restrict,
  grado           smallint not null references app.grado (numero),
  seccion         text not null,
  estado          text not null default 'ACTIVA',
  creada_en       timestamptz not null default now(),
  actualizada_en  timestamptz not null default now(),
  constraint aula_seccion_valida check (seccion ~ '^[A-Z0-9]{1,3}$'),
  constraint aula_estado_valido check (estado in ('ACTIVA', 'INHABILITADA')),
  constraint aula_unica_por_anio unique (anio_id, grado, seccion)
);
comment on table app.aula is
  'Aula = año escolar + grado + sección (Base §4). No se borra: se inhabilita.';
alter table app.aula enable row level security;
create index aula_anio_idx on app.aula (anio_id);

-- -----------------------------------------------------------------------------
-- Ayudantes
-- -----------------------------------------------------------------------------
create function app.marcar_actualizado_en()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.actualizado_en := now();
  return new;
end;
$$;

create function app.marcar_actualizada_en()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.actualizada_en := now();
  return new;
end;
$$;

create trigger anio_escolar_marcar_actualizacion
  before update on app.anio_escolar
  for each row execute function app.marcar_actualizado_en();

create trigger aula_marcar_actualizacion
  before update on app.aula
  for each row execute function app.marcar_actualizada_en();

create function app.anio_o_error(p_anio_id uuid)
returns app.anio_escolar
language plpgsql
set search_path = ''
as $$
declare
  v_anio app.anio_escolar;
begin
  select * into v_anio from app.anio_escolar where id = p_anio_id for update;
  if not found then
    perform app.lanzar('anio_no_encontrado', 'No existe ese año escolar.', 404);
  end if;
  return v_anio;
end;
$$;

create function app.aula_o_error(p_aula_id uuid)
returns app.aula
language plpgsql
set search_path = ''
as $$
declare
  v_aula app.aula;
begin
  select * into v_aula from app.aula where id = p_aula_id for update;
  if not found then
    perform app.lanzar('aula_no_encontrada', 'No existe esa aula.', 404);
  end if;
  return v_aula;
end;
$$;

-- Un año CERRADO no admite cambios de organización (invariante 11).
create function app.exigir_anio_modificable(p_anio app.anio_escolar)
returns void
language plpgsql
set search_path = ''
as $$
begin
  if p_anio.estado = 'CERRADO' then
    perform app.lanzar('anio_cerrado', 'El año escolar está cerrado y no admite cambios.', 409);
  end if;
end;
$$;

-- Ampliada por las migraciones de asignaciones docentes (F3) y estudiantes (F4).
create function app.exigir_aula_inhabilitable(p_aula_id uuid)
returns void
language plpgsql
set search_path = ''
as $$
begin
  -- Todavía no existen asignaciones: nada que comprobar.
  perform 1 where p_aula_id is not null;
end;
$$;

create function app.normalizar_seccion(p_seccion text)
returns text
language plpgsql
set search_path = ''
as $$
declare
  v_seccion text := pg_catalog.upper(pg_catalog.btrim(coalesce(p_seccion, '')));
begin
  if v_seccion !~ '^[A-Z0-9]{1,3}$' then
    perform app.lanzar('seccion_invalida', 'La sección debe tener de 1 a 3 letras o dígitos (por ejemplo, A).', 422);
  end if;
  return v_seccion;
end;
$$;

create function app.anio_activo()
returns app.anio_escolar
language sql
stable
set search_path = ''
as $$
  select * from app.anio_escolar where estado = 'ACTIVO';
$$;

-- -----------------------------------------------------------------------------
-- Representaciones para la interfaz
-- -----------------------------------------------------------------------------
create function app.resumen_anio(p_anio_id uuid)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object(
    'id', a.id,
    'anio', a.anio,
    'inicio', a.inicio,
    'fin', a.fin,
    'estado', a.estado,
    'aulas', (select count(*) from app.aula x where x.anio_id = a.id and x.estado = 'ACTIVA'),
    'creado_en', a.creado_en
  )
  from app.anio_escolar a
  where a.id = p_anio_id;
$$;

create function app.nombre_aula(p_grado smallint, p_seccion text)
returns text
language sql
immutable
set search_path = ''
as $$
  select p_grado::text || '.º ' || p_seccion;
$$;

create function app.resumen_aula(p_aula_id uuid)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object(
    'id', x.id,
    'anio_id', x.anio_id,
    'anio', a.anio,
    'grado', x.grado,
    'grado_nombre', g.nombre,
    'seccion', x.seccion,
    'nombre', app.nombre_aula(x.grado, x.seccion),
    'estado', x.estado,
    'creada_en', x.creada_en
  )
  from app.aula x
  join app.anio_escolar a on a.id = x.anio_id
  join app.grado g on g.numero = x.grado
  where x.id = p_aula_id;
$$;

-- -----------------------------------------------------------------------------
-- RPC: años escolares
-- -----------------------------------------------------------------------------
create function api.anio_crear(
  p_operation_id uuid,
  p_anio integer,
  p_inicio date,
  p_fin date
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_contenido jsonb;
  v_previo jsonb;
  v_id uuid;
  v_resultado jsonb;
begin
  perform app.exigir_personal(array['ADMIN'], true);
  if p_anio is null or p_inicio is null or p_fin is null then
    perform app.lanzar('datos_incompletos', 'Indica el año, la fecha de inicio y la de fin.', 422);
  end if;
  if p_inicio >= p_fin then
    perform app.lanzar('rango_invalido', 'La fecha de inicio debe ser anterior a la de fin.', 422);
  end if;
  if extract(year from p_inicio) <> p_anio or extract(year from p_fin) <> p_anio then
    perform app.lanzar('fechas_fuera_del_anio', 'El inicio y el fin deben pertenecer al año indicado.', 422);
  end if;

  v_contenido := jsonb_build_object('anio', p_anio, 'inicio', p_inicio, 'fin', p_fin);
  v_previo := app.idempotencia_iniciar(p_operation_id, 'anio.crear', v_contenido);
  if v_previo is not null then
    return v_previo;
  end if;

  if exists (select 1 from app.anio_escolar where anio = p_anio) then
    perform app.lanzar('anio_ya_existe', 'Ese año escolar ya está registrado.', 409);
  end if;
  if exists (select 1 from app.anio_escolar
              where daterange(inicio, fin, '[]') && daterange(p_inicio, p_fin, '[]')) then
    perform app.lanzar('anio_se_solapa', 'Las fechas se superponen con otro año escolar.', 409);
  end if;

  insert into app.anio_escolar (anio, inicio, fin) values (p_anio, p_inicio, p_fin) returning id into v_id;
  v_resultado := app.resumen_anio(v_id);
  perform app.auditar('anio.crear', 'anio_escolar', v_id::text, null, v_resultado);
  perform app.idempotencia_registrar(p_operation_id, 'anio.crear', v_contenido, v_resultado);
  return v_resultado;
end;
$$;

-- Activar: PREPARACION → ACTIVO. El ACTIVO anterior pasa a EN_CIERRE (§7.9).
create function api.anio_activar(
  p_operation_id uuid,
  p_anio_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_anio app.anio_escolar;
  v_anterior app.anio_escolar;
  v_contenido jsonb;
  v_previo jsonb;
  v_antes jsonb;
  v_resultado jsonb;
begin
  perform app.exigir_personal(array['ADMIN'], true);
  v_contenido := jsonb_build_object('anio_id', p_anio_id);
  v_previo := app.idempotencia_iniciar(p_operation_id, 'anio.activar', v_contenido);
  if v_previo is not null then
    return v_previo;
  end if;

  -- Serializa las activaciones: la fila guardiana ya existe para el personal;
  -- aquí basta con bloquear los años implicados en orden estable.
  perform 1 from app.anio_escolar order by anio for update;
  v_anio := app.anio_o_error(p_anio_id);
  if v_anio.estado = 'ACTIVO' then
    return app.resumen_anio(p_anio_id);
  end if;
  if v_anio.estado <> 'PREPARACION' then
    perform app.lanzar('anio_no_activable', 'Solo se puede activar un año en preparación.', 409);
  end if;

  select * into v_anterior from app.anio_escolar where estado = 'ACTIVO';
  if found then
    if v_anterior.anio > v_anio.anio then
      perform app.lanzar('anio_anterior_al_activo', 'No se puede activar un año anterior al que está activo.', 409);
    end if;
    update app.anio_escolar set estado = 'EN_CIERRE' where id = v_anterior.id;
    perform app.auditar('anio.en_cierre', 'anio_escolar', v_anterior.id::text,
      app.resumen_anio(v_anterior.id) || jsonb_build_object('estado', 'ACTIVO'), app.resumen_anio(v_anterior.id));
  end if;

  v_antes := app.resumen_anio(p_anio_id);
  update app.anio_escolar set estado = 'ACTIVO' where id = p_anio_id;
  v_resultado := app.resumen_anio(p_anio_id);
  perform app.auditar('anio.activar', 'anio_escolar', p_anio_id::text, v_antes, v_resultado);
  perform app.idempotencia_registrar(p_operation_id, 'anio.activar', v_contenido, v_resultado);
  return v_resultado;
end;
$$;

-- Corregir las fechas (con motivo). Cambiar la configuración no reclasifica el
-- pasado (invariante 7): las fechas con registros se tratan en F7+ como caso en revisión.
create function api.anio_actualizar_fechas(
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
  v_resultado := app.resumen_anio(p_anio_id);
  if v_antes is distinct from v_resultado then
    perform app.auditar('anio.actualizar_fechas', 'anio_escolar', p_anio_id::text, v_antes, v_resultado, v_motivo);
  end if;
  perform app.idempotencia_registrar(p_operation_id, 'anio.actualizar_fechas', v_contenido, v_resultado);
  return v_resultado;
end;
$$;

create function api.anios_listar()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform app.exigir_personal(null, false);
  return coalesce(
    (select jsonb_agg(app.resumen_anio(a.id) order by a.anio desc) from app.anio_escolar a),
    '[]'::jsonb);
end;
$$;

-- -----------------------------------------------------------------------------
-- RPC: aulas
-- -----------------------------------------------------------------------------
create function api.aula_crear(
  p_operation_id uuid,
  p_anio_id uuid,
  p_grado integer,
  p_seccion text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_anio app.anio_escolar;
  v_seccion text;
  v_contenido jsonb;
  v_previo jsonb;
  v_id uuid;
  v_resultado jsonb;
begin
  perform app.exigir_personal(array['ADMIN'], true);
  v_seccion := app.normalizar_seccion(p_seccion);
  if p_grado is null or not exists (select 1 from app.grado where numero = p_grado) then
    perform app.lanzar('grado_invalido', 'El grado debe estar entre 1 y 5.', 422);
  end if;

  v_contenido := jsonb_build_object('anio_id', p_anio_id, 'grado', p_grado, 'seccion', v_seccion);
  v_previo := app.idempotencia_iniciar(p_operation_id, 'aula.crear', v_contenido);
  if v_previo is not null then
    return v_previo;
  end if;

  v_anio := app.anio_o_error(p_anio_id);
  perform app.exigir_anio_modificable(v_anio);
  if exists (select 1 from app.aula where anio_id = p_anio_id and grado = p_grado and seccion = v_seccion) then
    perform app.lanzar('aula_ya_existe', 'Ya existe esa aula en el año escolar.', 409);
  end if;

  insert into app.aula (anio_id, grado, seccion) values (p_anio_id, p_grado, v_seccion) returning id into v_id;
  v_resultado := app.resumen_aula(v_id);
  perform app.auditar('aula.crear', 'aula', v_id::text, null, v_resultado);
  perform app.idempotencia_registrar(p_operation_id, 'aula.crear', v_contenido, v_resultado);
  return v_resultado;
end;
$$;

create function api.aula_cambiar_estado(
  p_operation_id uuid,
  p_aula_id uuid,
  p_estado text,
  p_motivo text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_aula app.aula;
  v_motivo text;
  v_contenido jsonb;
  v_previo jsonb;
  v_antes jsonb;
  v_resultado jsonb;
begin
  perform app.exigir_personal(array['ADMIN'], true);
  if p_estado is null or p_estado not in ('ACTIVA', 'INHABILITADA') then
    perform app.lanzar('estado_invalido', 'El estado debe ser ACTIVA o INHABILITADA.', 422);
  end if;
  v_motivo := app.exigir_motivo(p_motivo);

  v_contenido := jsonb_build_object('aula_id', p_aula_id, 'estado', p_estado, 'motivo', v_motivo);
  v_previo := app.idempotencia_iniciar(p_operation_id, 'aula.cambiar_estado', v_contenido);
  if v_previo is not null then
    return v_previo;
  end if;

  v_aula := app.aula_o_error(p_aula_id);
  perform app.exigir_anio_modificable(app.anio_o_error(v_aula.anio_id));
  v_antes := app.resumen_aula(p_aula_id);
  if v_aula.estado <> p_estado then
    if p_estado = 'INHABILITADA' then
      perform app.exigir_aula_inhabilitable(p_aula_id);
    end if;
    update app.aula set estado = p_estado where id = p_aula_id;
    v_resultado := app.resumen_aula(p_aula_id);
    perform app.auditar('aula.cambiar_estado', 'aula', p_aula_id::text, v_antes, v_resultado, v_motivo);
  else
    v_resultado := v_antes;
  end if;
  perform app.idempotencia_registrar(p_operation_id, 'aula.cambiar_estado', v_contenido, v_resultado);
  return v_resultado;
end;
$$;

create function api.aulas_listar(p_anio_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform app.exigir_personal(null, false);
  return coalesce(
    (select jsonb_agg(app.resumen_aula(x.id) order by x.grado, x.seccion)
       from app.aula x where x.anio_id = p_anio_id),
    '[]'::jsonb);
end;
$$;

create function api.grados_listar()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform app.exigir_personal(null, false);
  return (select jsonb_agg(jsonb_build_object('numero', numero, 'nombre', nombre) order by numero) from app.grado);
end;
$$;

-- -----------------------------------------------------------------------------
-- Privilegios
-- -----------------------------------------------------------------------------
revoke all on table app.grado, app.anio_escolar, app.aula from public, anon, authenticated, service_role;
revoke all on function app.marcar_actualizado_en() from public, anon, authenticated, service_role;
revoke all on function app.marcar_actualizada_en() from public, anon, authenticated, service_role;
revoke all on function app.anio_o_error(uuid) from public, anon, authenticated, service_role;
revoke all on function app.aula_o_error(uuid) from public, anon, authenticated, service_role;
revoke all on function app.exigir_anio_modificable(app.anio_escolar) from public, anon, authenticated, service_role;
revoke all on function app.exigir_aula_inhabilitable(uuid) from public, anon, authenticated, service_role;
revoke all on function app.normalizar_seccion(text) from public, anon, authenticated, service_role;
revoke all on function app.anio_activo() from public, anon, authenticated, service_role;
revoke all on function app.resumen_anio(uuid) from public, anon, authenticated, service_role;
revoke all on function app.nombre_aula(smallint, text) from public, anon, authenticated, service_role;
revoke all on function app.resumen_aula(uuid) from public, anon, authenticated, service_role;

revoke all on function api.anio_crear(uuid, integer, date, date) from public, anon, authenticated, service_role;
revoke all on function api.anio_activar(uuid, uuid) from public, anon, authenticated, service_role;
revoke all on function api.anio_actualizar_fechas(uuid, uuid, date, date, text) from public, anon, authenticated, service_role;
revoke all on function api.anios_listar() from public, anon, authenticated, service_role;
revoke all on function api.aula_crear(uuid, uuid, integer, text) from public, anon, authenticated, service_role;
revoke all on function api.aula_cambiar_estado(uuid, uuid, text, text) from public, anon, authenticated, service_role;
revoke all on function api.aulas_listar(uuid) from public, anon, authenticated, service_role;
revoke all on function api.grados_listar() from public, anon, authenticated, service_role;

grant execute on function api.anio_crear(uuid, integer, date, date) to authenticated;
grant execute on function api.anio_activar(uuid, uuid) to authenticated;
grant execute on function api.anio_actualizar_fechas(uuid, uuid, date, date, text) to authenticated;
grant execute on function api.anios_listar() to authenticated;
grant execute on function api.aula_crear(uuid, uuid, integer, text) to authenticated;
grant execute on function api.aula_cambiar_estado(uuid, uuid, text, text) to authenticated;
grant execute on function api.aulas_listar(uuid) to authenticated;
grant execute on function api.grados_listar() to authenticated;
