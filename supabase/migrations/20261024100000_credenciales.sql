-- =============================================================================
-- Credenciales (carnets QR)
-- Requisitos: RF-QR-01 a RF-QR-05, invariante 14 · Base Maestra §5, §6.5, §10,
--             §11.3 · escenario E-08 · ADR-07
-- Qué hace:
--   - app.credencial: una por emisión, con la HUELLA SHA-256 del token (el
--     token en claro lo genera la API, va al PDF y nunca llega a la base),
--     estado ACTIVA/REVOCADA e índice único parcial: una ACTIVA por estudiante.
--   - app.lote_credencial: emisión o reposición de uno o varios estudiantes,
--     con la huella del lote (para detectar un reintento cuyo PDF se perdió).
--   - api.credenciales_emitir: emite (el estudiante no debe tener carnet
--     activo) o repone (revoca solo las credenciales de esos estudiantes, con
--     motivo). Bloquea las filas de los estudiantes: dos reposiciones
--     simultáneas nunca dejan dos activas (E-08). Idempotente por operation_id
--     sobre el CONTENIDO de negocio (estudiantes, tipo, motivo), no sobre los
--     tokens: un reintento devuelve el lote anterior y la API detecta por la
--     huella del lote que el PDF ya no se puede regenerar.
--   - api.credenciales_listar (por aula), api.credencial_historial (por
--     estudiante) y api.credencial_resolver (token → estudiante; exige sesión
--     de ADMIN o AUXILIAR, RF-QR-05).
--   - Autorización (§5): ADMIN y AUXILIAR en todas las aulas; DOCENTE solo en
--     sus aulas de TUTORÍA vigentes.
-- Reversión:  no aplica (estructura nueva).
-- =============================================================================

create table app.lote_credencial (
  id           uuid primary key default gen_random_uuid(),
  tipo         text not null,
  aula_id      uuid references app.aula (id) on delete restrict,
  cantidad     integer not null,
  motivo       text,
  huella_lote  text not null,
  emitido_por  uuid not null,
  emitido_en   timestamptz not null default now(),
  constraint lote_credencial_tipo_valido check (tipo in ('EMISION', 'REPOSICION')),
  constraint lote_credencial_cantidad_valida check (cantidad between 1 and 200),
  constraint lote_credencial_huella_formato check (huella_lote ~ '^[0-9a-f]{64}$'),
  constraint lote_credencial_reposicion_con_motivo check (tipo <> 'REPOSICION' or motivo is not null)
);
comment on table app.lote_credencial is
  'Emisión o reposición de carnets. El PDF no se guarda: solo la huella del lote (Base §6.5).';
alter table app.lote_credencial enable row level security;

create table app.credencial (
  id                      uuid primary key default gen_random_uuid(),
  estudiante_id           uuid not null references app.estudiante (id) on delete restrict,
  token_hash              text not null unique,
  estado                  text not null default 'ACTIVA',
  lote_id                 uuid not null references app.lote_credencial (id) on delete restrict,
  emitida_por             uuid not null,
  emitida_en              timestamptz not null default clock_timestamp(),
  revocada_en             timestamptz,
  revocada_por            uuid,
  motivo_revocacion       text,
  credencial_anterior_id  uuid references app.credencial (id) on delete restrict,
  constraint credencial_estado_valido check (estado in ('ACTIVA', 'REVOCADA')),
  constraint credencial_hash_formato check (token_hash ~ '^[0-9a-f]{64}$'),
  constraint credencial_revocacion_coherente check (
    (estado = 'ACTIVA' and revocada_en is null and revocada_por is null and motivo_revocacion is null)
    or (estado = 'REVOCADA' and revocada_en is not null and revocada_por is not null and motivo_revocacion is not null))
);
comment on table app.credencial is
  'Carnet QR de un estudiante. Guarda solo la huella SHA-256 del token (RF-QR-01). '
  'Una sola ACTIVA por estudiante (invariante 14).';
alter table app.credencial enable row level security;
create unique index credencial_activa_unica on app.credencial (estudiante_id) where estado = 'ACTIVA';
create index credencial_estudiante_idx on app.credencial (estudiante_id, emitida_en desc);

-- -----------------------------------------------------------------------------
-- Autorización por ámbito: ADMIN y AUXILIAR en todo; DOCENTE solo tutorías.
-- -----------------------------------------------------------------------------
create function app.exigir_carnets_en_aula(p_actor app.cuenta, p_aula_id uuid)
returns void
language plpgsql
set search_path = ''
as $$
begin
  if app.roles_vigentes(p_actor.id) && array['ADMIN', 'AUXILIAR'] then
    return;
  end if;
  if p_aula_id is null
     or not exists (select 1 from app.aulas_asignadas(p_actor.id, app.fecha_escolar(), 'TUTORIA') a where a = p_aula_id) then
    perform app.lanzar('permiso_denegado', 'Solo puedes gestionar los carnets de tus aulas de tutoría.', 403);
  end if;
end;
$$;

create function app.resumen_credencial(p_id uuid)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object(
    'id', c.id,
    'estudiante_id', c.estudiante_id,
    'estado', c.estado,
    'lote_id', c.lote_id,
    'emitida_en', c.emitida_en,
    'revocada_en', c.revocada_en,
    'motivo_revocacion', c.motivo_revocacion,
    'credencial_anterior_id', c.credencial_anterior_id
  )
  from app.credencial c where c.id = p_id;
$$;

-- Datos que van impresos en el carnet (RF-QR-02): nombre, ID y la institución.
-- Nunca grado, sección ni documento.
create function app.datos_carnet(p_estudiante_id uuid, p_fecha date)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object(
    'estudiante_id', e.id,
    'codigo', e.codigo,
    'apellidos', e.apellidos,
    'nombres', e.nombres,
    'aula_id', (app.asignacion_en_fecha(e.id, p_fecha)).aula_id
  )
  from app.estudiante e where e.id = p_estudiante_id;
$$;

-- -----------------------------------------------------------------------------
-- Emitir o reponer
-- p_items: [{"estudiante_id": uuid, "token_hash": hex64}, ...]
-- -----------------------------------------------------------------------------
create function api.credenciales_emitir(
  p_operation_id uuid,
  p_items jsonb,
  p_reposicion boolean,
  p_motivo text,
  p_huella_lote text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor app.cuenta;
  v_hoy date := app.fecha_escolar();
  v_motivo text;
  v_ids uuid[];
  v_hashes text[];
  v_contenido jsonb;
  v_previo jsonb;
  v_item record;
  v_aulas uuid[];
  v_aula uuid;
  v_lote_id uuid;
  v_anterior app.credencial;
  v_cred_id uuid;
  v_emitidas jsonb := '[]'::jsonb;
  v_resultado jsonb;
begin
  v_actor := app.exigir_personal(array['ADMIN', 'AUXILIAR', 'DOCENTE'], true);
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    perform app.lanzar('items_requeridos', 'Indica al menos un estudiante.', 422);
  end if;
  if jsonb_array_length(p_items) > 200 then
    perform app.lanzar('demasiados_items', 'Se emiten como máximo 200 carnets por vez.', 422);
  end if;
  if p_huella_lote is null or p_huella_lote !~ '^[0-9a-f]{64}$' then
    perform app.lanzar('huella_invalida', 'La huella del lote no es válida.', 422);
  end if;
  v_motivo := case when coalesce(p_reposicion, false) then app.exigir_motivo(p_motivo) else null end;

  select array_agg((i ->> 'estudiante_id')::uuid order by i ->> 'estudiante_id'),
         array_agg(i ->> 'token_hash')
    into v_ids, v_hashes
    from jsonb_array_elements(p_items) i;
  if exists (select 1 from unnest(v_hashes) h where h is null or h !~ '^[0-9a-f]{64}$')
     or (select count(distinct h) from unnest(v_hashes) h) <> cardinality(v_hashes) then
    perform app.lanzar('token_invalido', 'Las huellas de los tokens no son válidas o se repiten.', 422);
  end if;
  if (select count(distinct x) from unnest(v_ids) x) <> cardinality(v_ids) then
    perform app.lanzar('estudiante_repetido', 'Un estudiante aparece más de una vez.', 422);
  end if;

  -- Idempotencia sobre el contenido de negocio (no sobre los tokens, que cambian en cada intento).
  v_contenido := jsonb_build_object('estudiantes', to_jsonb(v_ids), 'reposicion', coalesce(p_reposicion, false), 'motivo', v_motivo);
  v_previo := app.idempotencia_iniciar(p_operation_id, 'credencial.emitir', v_contenido);
  if v_previo is not null then
    return v_previo;
  end if;

  -- Serializa por estudiante (E-08): dos reposiciones a la vez nunca dejan dos activas.
  perform 1 from app.estudiante where id = any (v_ids) order by id for update;
  if (select count(*) from app.estudiante where id = any (v_ids)) <> cardinality(v_ids) then
    perform app.lanzar('estudiante_no_encontrado', 'Uno de los estudiantes no existe.', 404);
  end if;

  for v_item in
    select (i ->> 'estudiante_id')::uuid as estudiante_id, i ->> 'token_hash' as token_hash
      from jsonb_array_elements(p_items) i
  loop
    v_aula := (app.asignacion_en_fecha(v_item.estudiante_id, v_hoy)).aula_id;
    if v_aula is null and not exists (
         select 1 from app.asignacion_estudiante s
          where s.estudiante_id = v_item.estudiante_id and upper(s.vigencia) > v_hoy) then
      perform app.lanzar('estudiante_sin_asignacion',
        'Uno de los estudiantes no tiene asignación vigente ni próxima: no se le emite carnet.', 409);
    end if;
    perform app.exigir_carnets_en_aula(v_actor, v_aula);
    v_aulas := array_append(v_aulas, v_aula);
  end loop;

  insert into app.lote_credencial (tipo, aula_id, cantidad, motivo, huella_lote, emitido_por)
  values (case when coalesce(p_reposicion, false) then 'REPOSICION' else 'EMISION' end,
          case when (select count(distinct a) from unnest(v_aulas) a) = 1 then v_aulas[1] end,
          cardinality(v_ids), v_motivo, p_huella_lote, v_actor.id)
  returning id into v_lote_id;

  for v_item in
    select (i ->> 'estudiante_id')::uuid as estudiante_id, i ->> 'token_hash' as token_hash
      from jsonb_array_elements(p_items) i
  loop
    select * into v_anterior from app.credencial
     where estudiante_id = v_item.estudiante_id and estado = 'ACTIVA' for update;
    if found then
      if not coalesce(p_reposicion, false) then
        perform app.lanzar('credencial_ya_activa',
          'Uno de los estudiantes ya tiene un carnet activo. Usa la reposición para reemplazarlo.', 409);
      end if;
      update app.credencial
         set estado = 'REVOCADA', revocada_en = clock_timestamp(), revocada_por = v_actor.id, motivo_revocacion = v_motivo
       where id = v_anterior.id;
    end if;

    insert into app.credencial (estudiante_id, token_hash, lote_id, emitida_por, credencial_anterior_id)
    values (v_item.estudiante_id, v_item.token_hash, v_lote_id, v_actor.id,
            case when found then v_anterior.id end)
    returning id into v_cred_id;

    perform app.auditar(
      case when coalesce(p_reposicion, false) then 'credencial.reponer' else 'credencial.emitir' end,
      'credencial', v_cred_id::text,
      case when v_anterior.id is not null then app.resumen_credencial(v_anterior.id) end,
      app.resumen_credencial(v_cred_id), v_motivo);

    v_emitidas := v_emitidas || (app.datos_carnet(v_item.estudiante_id, v_hoy)
                                 || jsonb_build_object('credencial_id', v_cred_id));
    v_anterior := null;
  end loop;

  v_resultado := jsonb_build_object(
    'lote_id', v_lote_id,
    'tipo', case when coalesce(p_reposicion, false) then 'REPOSICION' else 'EMISION' end,
    'huella_lote', p_huella_lote,
    'emitido_en', now(),
    'institucion', (select jsonb_build_object('numero_ie', numero_ie, 'nombre_ie', nombre_ie) from app.institucion where id),
    'emitidas', v_emitidas);
  perform app.idempotencia_registrar(p_operation_id, 'credencial.emitir', v_contenido, v_resultado);
  return v_resultado;
end;
$$;

-- -----------------------------------------------------------------------------
-- Consultas
-- -----------------------------------------------------------------------------
-- Estudiantes del aula (asignación vigente hoy) con su carnet activo, si lo tienen.
create function api.credenciales_listar(p_aula_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor app.cuenta;
  v_hoy date := app.fecha_escolar();
begin
  v_actor := app.exigir_personal(array['ADMIN', 'AUXILIAR', 'DOCENTE'], false);
  perform app.aula_o_error(p_aula_id);
  perform app.exigir_carnets_en_aula(v_actor, p_aula_id);
  return jsonb_build_object(
    'aula_id', p_aula_id,
    'fecha', v_hoy,
    'filas', coalesce((
      select jsonb_agg(jsonb_build_object(
               'estudiante_id', e.id, 'codigo', e.codigo, 'apellidos', e.apellidos, 'nombres', e.nombres,
               'credencial', (select app.resumen_credencial(c.id) from app.credencial c
                               where c.estudiante_id = e.id and c.estado = 'ACTIVA'),
               'total_emitidas', (select count(*) from app.credencial c where c.estudiante_id = e.id))
             order by e.apellidos, e.nombres, e.codigo)
        from app.asignacion_estudiante s
        join app.estudiante e on e.id = s.estudiante_id
       where s.aula_id = p_aula_id and s.vigencia @> v_hoy), '[]'::jsonb));
end;
$$;

create function api.credencial_historial(p_estudiante_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor app.cuenta;
begin
  v_actor := app.exigir_personal(array['ADMIN', 'AUXILIAR', 'DOCENTE'], false);
  perform app.estudiante_o_error(p_estudiante_id);
  perform app.exigir_carnets_en_aula(v_actor, (app.asignacion_en_fecha(p_estudiante_id, app.fecha_escolar())).aula_id);
  return coalesce((select jsonb_agg(app.resumen_credencial(c.id) order by c.emitida_en desc)
                     from app.credencial c where c.estudiante_id = p_estudiante_id), '[]'::jsonb);
end;
$$;

-- Token → estudiante (RF-QR-05). Solo con sesión autorizada; nunca pública.
-- La huella se calcula sobre el token normalizado (mayúsculas, sin espacios).
create function api.credencial_resolver(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_token text := pg_catalog.upper(pg_catalog.regexp_replace(coalesce(p_token, ''), '\s', '', 'g'));
  v_cred app.credencial;
begin
  perform app.exigir_personal(array['ADMIN', 'AUXILIAR'], true);
  if v_token !~ '^[A-Z0-9]{20,64}$' then
    perform app.lanzar('credencial_desconocida', 'El código QR no corresponde a ningún carnet.', 404);
  end if;
  select * into v_cred from app.credencial
   where token_hash = pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(v_token, 'UTF8')), 'hex');
  if not found then
    perform app.lanzar('credencial_desconocida', 'El código QR no corresponde a ningún carnet.', 404);
  end if;
  if v_cred.estado <> 'ACTIVA' then
    perform app.lanzar('credencial_revocada', 'Este carnet fue repuesto y ya no es válido.', 409);
  end if;
  return jsonb_build_object(
    'credencial_id', v_cred.id,
    'emitida_en', v_cred.emitida_en,
    'estudiante', app.resumen_estudiante(v_cred.estudiante_id, false, app.fecha_escolar()));
end;
$$;

-- -----------------------------------------------------------------------------
-- Privilegios
-- -----------------------------------------------------------------------------
revoke all on table app.lote_credencial, app.credencial from public, anon, authenticated, service_role;
revoke all on function app.exigir_carnets_en_aula(app.cuenta, uuid) from public, anon, authenticated, service_role;
revoke all on function app.resumen_credencial(uuid) from public, anon, authenticated, service_role;
revoke all on function app.datos_carnet(uuid, date) from public, anon, authenticated, service_role;
revoke all on function api.credenciales_emitir(uuid, jsonb, boolean, text, text) from public, anon, authenticated, service_role;
revoke all on function api.credenciales_listar(uuid) from public, anon, authenticated, service_role;
revoke all on function api.credencial_historial(uuid) from public, anon, authenticated, service_role;
revoke all on function api.credencial_resolver(text) from public, anon, authenticated, service_role;
grant execute on function api.credenciales_emitir(uuid, jsonb, boolean, text, text) to authenticated;
grant execute on function api.credenciales_listar(uuid) to authenticated;
grant execute on function api.credencial_historial(uuid) to authenticated;
grant execute on function api.credencial_resolver(text) to authenticated;
