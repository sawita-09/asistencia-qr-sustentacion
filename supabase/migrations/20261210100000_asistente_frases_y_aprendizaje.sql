-- =============================================================================
-- Asistente: frases para mejorar el modelo propio, corrección del administrador,
-- aprendizaje dentro del sistema y preguntas recomendadas por perfil
-- Requisitos: Base Maestra §6.17 (RF-ASE-13 a 16) · N-242 · ADR-21 (reemplaza la
--             parte de ADR-18 que no guardaba la frase)
-- Qué hace:
--   - app.asistente_uso guarda ahora la FRASE ya filtrada (sin nombres de estudiantes
--     ni números de 8 cifras o más) y el PERFIL de quien pregunta (ADMIN, AUXILIAR,
--     TUTOR o DOCENTE). La frase se borra sola a los 90 días (N-242: decisión de la
--     responsable, 04-12-2026); la fila sigue para las cuentas por perfil.
--   - api.asistente_preguntas(): el administrador ve cada pregunta con el nombre y el
--     perfil de quien la hizo, la frase, lo que entendió el asistente y el voto.
--   - api.asistente_corregir(): el administrador marca la intención correcta (o
--     confirma la que dio el asistente). Queda en la auditoría.
--   - api.asistente_ejemplos() (solo service_role): las frases corregidas, para que el
--     backend las use al instante sin reentrenar (aprendizaje dentro del sistema).
--   - api.asistente_entrenamiento(): el administrador descarga las frases corregidas
--     para reentrenar el modelo completo en la PC.
--   - api.asistente_recomendadas(): las preguntas más comunes de un perfil en 30 días
--     (sin aula ni grado: valen para cualquiera de ese perfil).
-- Reversión:  columnas y funciones nuevas; quitarlas con otra migración.
-- =============================================================================

alter table app.asistente_uso
  add column frase              text,
  add column perfil             text,
  add column intencion_correcta text,
  add column revisado_por       uuid references app.cuenta (id) on delete set null,
  add column revisado_en        timestamptz,
  -- La frase llega filtrada por el backend; la base igual rechaza documentos y teléfonos.
  add constraint asistente_uso_frase check (
    frase is null
    or (char_length(frase) between 1 and 300 and frase !~ '[0-9]{8,}' and frase !~ '[[:cntrl:]]')),
  add constraint asistente_uso_perfil check (
    perfil is null or perfil in ('ADMIN', 'AUXILIAR', 'TUTOR', 'DOCENTE')),
  add constraint asistente_uso_correcta check (
    intencion_correcta is null or intencion_correcta ~ '^[a-z_]{3,40}$'),
  add constraint asistente_uso_revision check ((intencion_correcta is null) = (revisado_en is null));
comment on table app.asistente_uso is
  'Uso del asistente: intención, parámetros, perfil y la frase filtrada (90 días, N-242); nunca el estudiante.';
comment on column app.asistente_uso.frase is
  'Frase con los nombres de estudiantes tapados ([ESTUDIANTE]). Se borra a los 90 días (N-242).';
create index asistente_uso_perfil on app.asistente_uso (perfil, creado_en desc);
create index asistente_uso_corregidas on app.asistente_uso (revisado_en desc)
  where intencion_correcta is not null;

-- Perfil para las recomendaciones: el rol principal; un docente con tutoría es TUTOR.
create function app.asistente_perfil(p_cuenta uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when 'ADMIN' = any (app.roles_vigentes(p_cuenta)) then 'ADMIN'
    when 'AUXILIAR' = any (app.roles_vigentes(p_cuenta)) then 'AUXILIAR'
    when cardinality(array(select app.aulas_asignadas_al_empezar(p_cuenta, 'TUTORIA'))) > 0
      then 'TUTOR'
    else 'DOCENTE'
  end;
$$;

-- Las frases de más de 90 días se borran (la fila queda para las cuentas por perfil).
create function app.asistente_olvidar_frases()
returns void
language sql
security definer
set search_path = ''
as $$
  update app.asistente_uso set frase = null
   where frase is not null and creado_en < clock_timestamp() - interval '90 days';
$$;

-- -----------------------------------------------------------------------------
-- Registro con la frase (reemplaza a la versión de 4 parámetros)
-- -----------------------------------------------------------------------------
drop function api.asistente_registrar(text, jsonb, boolean, integer);

create function api.asistente_registrar(
  p_intencion text,
  p_parametros jsonb,
  p_entendida boolean,
  p_tiempo_ms integer,
  p_frase text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor app.cuenta;
  v_id uuid;
  v_frase text := nullif(btrim(regexp_replace(coalesce(p_frase, ''), '[[:cntrl:]]+', ' ', 'g')), '');
begin
  v_actor := app.exigir_personal(array['ADMIN', 'AUXILIAR', 'DOCENTE'], true);
  if p_intencion is null or p_intencion !~ '^[a-z_]{3,40}$' then
    perform app.lanzar('intencion_invalida', 'La intención no es válida.', 422);
  end if;
  if p_parametros is not null and (jsonb_typeof(p_parametros) <> 'object'
      or p_parametros - array['cuando', 'aula', 'grado', 'indicador', 'tema'] <> '{}'::jsonb
      or octet_length(p_parametros::text) > 300) then
    perform app.lanzar('parametros_no_permitidos',
      'Solo se registran cuándo, aula, grado, indicador y tema.', 422);
  end if;
  if v_frase is not null and (char_length(v_frase) > 300 or v_frase ~ '[0-9]{8,}') then
    -- Un documento o un teléfono no se guarda: la pregunta se registra sin la frase.
    v_frase := null;
  end if;
  delete from app.asistente_uso
   where cuenta_id = v_actor.id and creado_en < clock_timestamp() - interval '1 year';
  perform app.asistente_olvidar_frases();
  insert into app.asistente_uso (cuenta_id, intencion, parametros, entendida, tiempo_ms, frase, perfil)
  values (v_actor.id, p_intencion, coalesce(p_parametros, '{}'::jsonb), coalesce(p_entendida, false),
          least(greatest(coalesce(p_tiempo_ms, 0), 0), 600000), v_frase,
          app.asistente_perfil(v_actor.id))
  returning id into v_id;
  return v_id;
end;
$$;

-- -----------------------------------------------------------------------------
-- Apartado del administrador
-- -----------------------------------------------------------------------------
create function api.asistente_preguntas(
  p_perfil text default null,
  p_solo_sin_revisar boolean default false,
  p_limite integer default 100
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform app.exigir_personal(array['ADMIN'], false);
  if p_perfil is not null and p_perfil not in ('ADMIN', 'AUXILIAR', 'TUTOR', 'DOCENTE') then
    perform app.lanzar('perfil_invalido', 'El perfil no es válido.', 422);
  end if;
  perform app.asistente_olvidar_frases();
  return jsonb_build_object(
    'resumen', (
      select jsonb_build_object(
        'total', count(*),
        'con_frase', count(*) filter (where u.frase is not null),
        'sin_revisar', count(*) filter (where u.frase is not null and u.intencion_correcta is null),
        'corregidas', count(*) filter (where u.intencion_correcta is not null
                                         and u.intencion_correcta <> u.intencion),
        'no_sirvio', count(*) filter (where u.util is false))
        from app.asistente_uso u
       where u.creado_en > clock_timestamp() - interval '90 days'),
    'preguntas', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', u.id, 'creado_en', u.creado_en,
               'persona', c.apellidos || ', ' || c.nombres, 'perfil', u.perfil,
               'frase', u.frase, 'intencion', u.intencion, 'parametros', u.parametros,
               'entendida', u.entendida, 'util', u.util,
               'intencion_correcta', u.intencion_correcta, 'revisado_en', u.revisado_en)
             order by u.creado_en desc)
        from (select * from app.asistente_uso x
               where x.creado_en > clock_timestamp() - interval '90 days'
                 and (p_perfil is null or x.perfil = p_perfil)
                 and (not coalesce(p_solo_sin_revisar, false)
                      or (x.frase is not null and x.intencion_correcta is null))
               order by x.creado_en desc
               limit least(greatest(coalesce(p_limite, 100), 1), 500)) u
        join app.cuenta c on c.id = u.cuenta_id), '[]'::jsonb));
end;
$$;

create function api.asistente_corregir(p_id uuid, p_intencion text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor app.cuenta;
  v_uso app.asistente_uso;
begin
  v_actor := app.exigir_personal(array['ADMIN'], true);
  if p_intencion is null or p_intencion !~ '^[a-z_]{3,40}$' then
    perform app.lanzar('intencion_invalida', 'La intención no es válida.', 422);
  end if;
  -- Primero se bloquea la fila y después se revisa (AGENTS §5).
  select * into v_uso from app.asistente_uso where id = p_id for update;
  if not found then
    perform app.lanzar('pregunta_no_encontrada', 'No existe esa pregunta.', 404);
  end if;
  if v_uso.frase is null then
    perform app.lanzar('pregunta_sin_frase',
      'Esa pregunta ya no tiene su frase (pasaron 90 días): no sirve para enseñar al asistente.', 409);
  end if;
  update app.asistente_uso
     set intencion_correcta = p_intencion, revisado_por = v_actor.id, revisado_en = clock_timestamp()
   where id = p_id;
  -- La auditoría no copia la frase: basta con qué se corrigió.
  perform app.auditar('asistente.corregir', 'asistente_uso', p_id::text,
    jsonb_build_object('intencion', v_uso.intencion, 'intencion_correcta', v_uso.intencion_correcta),
    jsonb_build_object('intencion_correcta', p_intencion));
  return jsonb_build_object('id', p_id, 'intencion_correcta', p_intencion);
end;
$$;

-- Frases corregidas (vigentes, < 90 días). Las mismas para el backend y para descargar.
create function app.asistente_frases_corregidas()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object('frase', u.frase, 'intencion', u.intencion_correcta)
                            order by u.revisado_en), '[]'::jsonb)
    from app.asistente_uso u
   where u.intencion_correcta is not null and u.frase is not null
     and u.creado_en > clock_timestamp() - interval '90 days';
$$;

create function api.asistente_ejemplos()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select app.asistente_frases_corregidas();
$$;

create function api.asistente_entrenamiento()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform app.exigir_personal(array['ADMIN'], true);
  perform app.auditar('asistente.descargar_frases', 'asistente_uso', 'entrenamiento', null,
    jsonb_build_object('frases', jsonb_array_length(app.asistente_frases_corregidas())));
  return app.asistente_frases_corregidas();
end;
$$;

-- -----------------------------------------------------------------------------
-- Preguntas recomendadas por perfil
-- -----------------------------------------------------------------------------
create function api.asistente_recomendadas(p_perfil text default null, p_limite integer default 5)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor app.cuenta;
  v_perfil text;
begin
  v_actor := app.exigir_personal(array['ADMIN', 'AUXILIAR', 'DOCENTE'], false);
  v_perfil := app.asistente_perfil(v_actor.id);
  -- Solo el administrador puede ver las de otro perfil (en su apartado).
  if p_perfil is not null and v_perfil = 'ADMIN' then
    if p_perfil not in ('ADMIN', 'AUXILIAR', 'TUTOR', 'DOCENTE') then
      perform app.lanzar('perfil_invalido', 'El perfil no es válido.', 422);
    end if;
    v_perfil := p_perfil;
  end if;
  return jsonb_build_object('perfil', v_perfil, 'preguntas', coalesce((
    select jsonb_agg(jsonb_build_object('intencion', r.intencion, 'parametros', r.parametros,
                                        'veces', r.veces, 'personas', r.personas)
                     order by r.personas desc, r.veces desc)
      from (select u.intencion,
                   -- Sin aula ni grado: la recomendación vale para todo el perfil.
                   u.parametros - array['aula', 'grado'] as parametros,
                   count(*) as veces, count(distinct u.cuenta_id) as personas
              from app.asistente_uso u
             where u.perfil = v_perfil and u.entendida and u.util is distinct from false
               and coalesce(u.intencion_correcta, u.intencion) = u.intencion
               and u.creado_en > clock_timestamp() - interval '30 days'
               and u.intencion not in ('no_entendida', 'no_permitida', 'saludo', 'agradecimiento')
             group by u.intencion, u.parametros - array['aula', 'grado']
             order by count(distinct u.cuenta_id) desc, count(*) desc
             limit least(greatest(coalesce(p_limite, 5), 1), 10)) r), '[]'::jsonb));
end;
$$;

-- -----------------------------------------------------------------------------
-- Permisos
-- -----------------------------------------------------------------------------
revoke all on function app.asistente_perfil(uuid) from public, anon, authenticated, service_role;
revoke all on function app.asistente_olvidar_frases() from public, anon, authenticated, service_role;
revoke all on function app.asistente_frases_corregidas() from public, anon, authenticated, service_role;
revoke all on function api.asistente_registrar(text, jsonb, boolean, integer, text) from public, anon, authenticated, service_role;
revoke all on function api.asistente_preguntas(text, boolean, integer) from public, anon, authenticated, service_role;
revoke all on function api.asistente_corregir(uuid, text) from public, anon, authenticated, service_role;
revoke all on function api.asistente_ejemplos() from public, anon, authenticated, service_role;
revoke all on function api.asistente_entrenamiento() from public, anon, authenticated, service_role;
revoke all on function api.asistente_recomendadas(text, integer) from public, anon, authenticated, service_role;

grant execute on function api.asistente_registrar(text, jsonb, boolean, integer, text) to authenticated;
grant execute on function api.asistente_preguntas(text, boolean, integer) to authenticated;
grant execute on function api.asistente_corregir(uuid, text) to authenticated;
grant execute on function api.asistente_entrenamiento() to authenticated;
grant execute on function api.asistente_recomendadas(text, integer) to authenticated;
-- Las frases corregidas de todos: solo el backend (como los nombres del filtro).
grant execute on function api.asistente_ejemplos() to service_role;
