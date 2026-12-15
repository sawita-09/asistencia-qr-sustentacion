-- =============================================================================
-- Asistente: la frase guardada tampoco lleva nombres del personal ni de los
-- apoderados, correos ni números de 7 cifras o más
-- Requisitos: Base Maestra §6.17 (RF-ASE-02 y 13) · N-242 · ADR-21 · hallazgo 22 de la
--             revisión del 12-12-2026
-- Qué cambia (decisión de la responsable, 15-12-2026):
--   - api.asistente_nombres_personas() (solo service_role, como api.asistente_nombres):
--     nombres y apellidos de TODAS las cuentas (personal y familias), sin id, correo, rol
--     ni nada más. El backend los usa solo para taparlos («[PERSONA]») en la frase que se
--     guarda 90 días; nunca se devuelven a nadie.
--   - api.asistente_registrar(): además de los números de 8 cifras, descarta la frase si
--     trae un número de 7 cifras o más seguidas (DNI antiguos, teléfonos fijos) o un
--     correo. El backend ya los tapa; esto es la segunda barrera.
-- Reversión: quitar api.asistente_nombres_personas y volver a crear api.asistente_registrar
--            con su versión de 20261210100000.
-- =============================================================================

create function api.asistente_nombres_personas()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object('nombres', p.nombres, 'apellidos', p.apellidos)
                            order by p.apellidos, p.nombres), '[]'::jsonb)
    from (select distinct c.nombres, c.apellidos from app.cuenta c) p;
$$;
comment on function api.asistente_nombres_personas() is
  'F17 (RF-ASE-02/13): nombres y apellidos del personal y de los apoderados, solo para taparlos en la frase guardada. Solo service_role.';

create or replace function api.asistente_registrar(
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
  if v_frase is not null and (char_length(v_frase) > 300 or v_frase ~ '[0-9]{7,}'
      or v_frase ~ '[^[:space:]@]+@[^[:space:]@]+\.[[:alpha:]]{2,}') then
    -- Un documento, un teléfono o un correo no se guarda: la pregunta se registra sin la frase.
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
-- Permisos
-- -----------------------------------------------------------------------------
revoke all on function api.asistente_nombres_personas() from public, anon, authenticated, service_role;
revoke all on function api.asistente_registrar(text, jsonb, boolean, integer, text) from public, anon, authenticated, service_role;

grant execute on function api.asistente_registrar(text, jsonb, boolean, integer, text) to authenticated;
-- Los nombres de todas las cuentas: solo el backend (como los de los estudiantes).
grant execute on function api.asistente_nombres_personas() to service_role;
