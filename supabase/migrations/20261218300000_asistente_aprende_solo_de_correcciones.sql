-- =============================================================================
-- Asistente: solo aprende de las CORRECCIONES, no de «Está bien»
-- Requisitos: Base Maestra §6.17 (RF-ASE-15) · N-242 · ADR-21 · hallazgo 20 de la
--             revisión del 12-12-2026
-- Qué cambia (decisión de la responsable, 15-12-2026):
--   - «Está bien» (la intención correcta es la que dio el asistente) solo marca la pregunta
--     como revisada y bien entendida: NO enseña. Antes la frase pasaba a ser un ejemplo
--     global sin su conversación: «¿y en 2B?» confirmada hacía que «y en 3A», sin pregunta
--     anterior, se entendiera como la intención de aquella conversación.
--   - El asistente aprende solo de «Corregir» (intención distinta de la entendida) y solo
--     con frases de 3 palabras o más (una frase más corta no dice lo bastante sin su
--     contexto).
--   - El criterio vive en app.asistente_frase_ensena() y lo usan a la vez los ejemplos del
--     backend (api.asistente_ejemplos) y la descarga para reentrenar
--     (api.asistente_entrenamiento): las dos llaman a app.asistente_frases_corregidas().
--   - Las preguntas ya confirmadas con «Está bien» en bases existentes dejan de usarse como
--     ejemplo por el mismo filtro (no se borra ni se cambia ningún dato).
--   - api.asistente_corregir() devuelve además «ensena» (si la corrección se usará para
--     aprender) y la auditoría lo registra.
-- Reversión: volver a crear las dos funciones con su versión de 20261210100000 y quitar
--            app.asistente_frase_ensena.
-- =============================================================================

-- Si una pregunta revisada enseña al asistente: intención corregida (distinta de la
-- entendida) y frase de 3 palabras o más.
create function app.asistente_frase_ensena(p_frase text, p_intencion text, p_intencion_correcta text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select coalesce(
    p_intencion_correcta is not null
    and p_intencion_correcta <> p_intencion
    and cardinality(regexp_split_to_array(btrim(p_frase), '[[:space:]]+')) >= 3, false);
$$;
comment on function app.asistente_frase_ensena(text, text, text) is
  'RF-ASE-15: solo una corrección (intención distinta) de una frase de 3 palabras o más enseña al asistente.';

-- Frases que enseñan (vigentes, < 90 días). Las mismas para el backend y para descargar.
create or replace function app.asistente_frases_corregidas()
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
     and u.creado_en > clock_timestamp() - interval '90 days'
     and app.asistente_frase_ensena(u.frase, u.intencion, u.intencion_correcta);
$$;

create or replace function api.asistente_corregir(p_id uuid, p_intencion text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor app.cuenta;
  v_uso app.asistente_uso;
  v_ensena boolean;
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
  -- «Está bien» (la misma intención) solo la marca como revisada; no enseña.
  v_ensena := app.asistente_frase_ensena(v_uso.frase, v_uso.intencion, p_intencion);
  update app.asistente_uso
     set intencion_correcta = p_intencion, revisado_por = v_actor.id, revisado_en = clock_timestamp()
   where id = p_id;
  -- La auditoría no copia la frase: basta con qué se corrigió.
  perform app.auditar('asistente.corregir', 'asistente_uso', p_id::text,
    jsonb_build_object('intencion', v_uso.intencion, 'intencion_correcta', v_uso.intencion_correcta),
    jsonb_build_object('intencion_correcta', p_intencion, 'ensena', v_ensena));
  return jsonb_build_object('id', p_id, 'intencion_correcta', p_intencion, 'ensena', v_ensena);
end;
$$;

-- -----------------------------------------------------------------------------
-- Permisos (los mismos que tenían; la función nueva no se concede a nadie)
-- -----------------------------------------------------------------------------
revoke all on function app.asistente_frase_ensena(text, text, text) from public, anon, authenticated, service_role;
revoke all on function app.asistente_frases_corregidas() from public, anon, authenticated, service_role;
revoke all on function api.asistente_corregir(uuid, text) from public, anon, authenticated, service_role;

grant execute on function api.asistente_corregir(uuid, text) to authenticated;
