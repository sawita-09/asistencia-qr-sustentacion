-- =============================================================================
-- Alertas: la frase atribuye la probabilidad a la comparación de la que sale
-- Requisitos: Base Maestra §6.16 (RF-ALE-03: explicación con cifras) · N-204
-- Qué corrige (hallado el 10-12-2026 al preparar el informe de la IA):
--   app.alerta_evaluar_tasa compara lo reciente con el ritmo del estudiante Y con el de
--   su aula, y guarda en «cola» la MENOR de las dos que cumplen. La frase decía siempre
--   «Con su ritmo habitual» si la comparación propia cumplía, aunque la cifra mostrada
--   fuera la del aula. Ejemplo: 9 faltas en 10 días con 12 de 40 habituales (p = 0,254)
--   es «1 vez de cada ~29 000» frente a su ritmo y «menos de 1 en un millón» frente a su
--   aula; la frase daba la segunda como si fuera la primera.
--   Ahora: la frase dice de qué comparación sale la cifra y, si la otra también cumple,
--   la agrega entre paréntesis. La decisión (abrir, nivel) no cambia.
--   Las alertas abiertas se reescriben en la siguiente evaluación (nocturna o «Recalcular
--   ahora»), que actualiza la explicación.
-- Reversión: volver a crear app.alerta_explicacion como en 20261123100100 y quitar las
--   dos funciones nuevas.
-- =============================================================================

-- Qué comparación dio la cifra que se muestra («cola»).
create function app.alerta_frase_ritmo(p_cifras jsonb)
returns text
language sql
immutable
set search_path = ''
as $$
  select case
    when (p_cifras ->> 'cumple_propia')::boolean and p_cifras ->> 'base' = 'PROPIA'
         and (p_cifras ->> 'cola')::numeric = (p_cifras ->> 'cola_propia')::numeric
      then 'Con su ritmo habitual'
    else 'Con el ritmo de su aula'
  end;
$$;
comment on function app.alerta_frase_ritmo(jsonb) is
  'De qué comparación sale la probabilidad de la alerta: su ritmo habitual o el de su aula.';

-- Si la otra comparación también cumple, su cifra entre paréntesis.
create function app.alerta_frase_otra_cola(p_cifras jsonb)
returns text
language sql
immutable
set search_path = ''
as $$
  select case
    when not coalesce((p_cifras ->> 'cumple_propia')::boolean, false)
         or not coalesce((p_cifras ->> 'cumple_aula')::boolean, false)
         or p_cifras ->> 'base' <> 'PROPIA'
      then ''
    when app.alerta_frase_ritmo(p_cifras) = 'Con su ritmo habitual'
      then ' (con el ritmo de su aula, ' || app.alerta_frase_azar((p_cifras ->> 'cola_aula')::numeric) || ')'
    else ' (con su propio ritmo, ' || app.alerta_frase_azar((p_cifras ->> 'cola_propia')::numeric) || ')'
  end;
$$;
comment on function app.alerta_frase_otra_cola(jsonb) is
  'La probabilidad de la otra comparación, si también cumple, para la frase de la alerta.';

create or replace function app.alerta_explicacion(p_tipo text, p_cifras jsonb)
returns text
language plpgsql
stable
set search_path = ''
as $$
declare
  v_r jsonb := p_cifras -> 'reciente';
  v_b jsonb := p_cifras -> 'propia';
  v_a jsonb := p_cifras -> 'aula';
  v_periodo text;
  v_texto text;
  v_ritmo text;
begin
  v_periodo := to_char((v_r ->> 'desde')::date, 'DD/MM') || '–' || to_char((v_r ->> 'hasta')::date, 'DD/MM');
  if p_tipo = 'FALTAS' then
    v_texto := 'Faltó ' || (v_r ->> 'x') || ' de sus últimos ' || (v_r ->> 'n') || ' días evaluables (' || v_periodo || ').';
    if p_cifras ->> 'base' = 'PROPIA' then
      v_texto := v_texto || ' Lo habitual en este estudiante es '
        || app.alerta_frase_habitual((v_b ->> 'x')::bigint, (v_b ->> 'n')::bigint, 'días')
        || ' (' || to_char((v_b ->> 'desde')::date, 'DD/MM') || '–' || to_char((v_b ->> 'hasta')::date, 'DD/MM') || ');'
        || ' en su aula, ' || app.alerta_frase_habitual((v_a ->> 'x')::bigint, (v_a ->> 'n')::bigint, 'estudiante-días') || '.';
    else
      v_texto := v_texto || ' Todavía no tiene línea base propia (' || coalesce(v_b ->> 'n', '0')
        || ' días evaluables): se compara con su aula, donde lo habitual es '
        || app.alerta_frase_habitual((v_a ->> 'x')::bigint, (v_a ->> 'n')::bigint, 'estudiante-días') || '.';
    end if;
    v_ritmo := app.alerta_frase_ritmo(p_cifras);
    v_texto := v_texto || ' ' || v_ritmo || ', ' || (v_r ->> 'x') || ' faltas o más en ' || (v_r ->> 'n')
      || ' días pasarían por azar ' || app.alerta_frase_azar((p_cifras ->> 'cola')::numeric)
      || app.alerta_frase_otra_cola(p_cifras) || '.';
    if p_cifras ->> 'base' = 'PROPIA' and not (p_cifras ->> 'cumple_propia')::boolean then
      v_texto := v_texto || ' Frente a su propio ritmo no se sale de lo normal; frente a su aula, sí.';
    end if;
    return v_texto;
  elsif p_tipo = 'TARDANZAS' then
    v_texto := 'Llegó tarde ' || (v_r ->> 'x') || ' de los ' || (v_r ->> 'n') || ' días que asistió (' || v_periodo || ').';
    if p_cifras ->> 'base' = 'PROPIA' then
      v_texto := v_texto || ' Lo habitual en este estudiante es '
        || app.alerta_frase_habitual((v_b ->> 'x')::bigint, (v_b ->> 'n')::bigint, 'días asistidos')
        || ' (' || to_char((v_b ->> 'desde')::date, 'DD/MM') || '–' || to_char((v_b ->> 'hasta')::date, 'DD/MM') || ');'
        || ' en su aula, ' || app.alerta_frase_habitual((v_a ->> 'x')::bigint, (v_a ->> 'n')::bigint, 'asistencias') || '.';
    else
      v_texto := v_texto || ' Todavía no tiene línea base propia (' || coalesce(v_b ->> 'n', '0')
        || ' días asistidos): se compara con su aula, donde lo habitual es '
        || app.alerta_frase_habitual((v_a ->> 'x')::bigint, (v_a ->> 'n')::bigint, 'asistencias') || '.';
    end if;
    v_ritmo := app.alerta_frase_ritmo(p_cifras);
    v_texto := v_texto || ' ' || v_ritmo || ', ' || (v_r ->> 'x') || ' tardanzas o más en ' || (v_r ->> 'n')
      || ' días pasarían por azar ' || app.alerta_frase_azar((p_cifras ->> 'cola')::numeric)
      || app.alerta_frase_otra_cola(p_cifras) || '.';
    if p_cifras ->> 'base' = 'PROPIA' and not (p_cifras ->> 'cumple_propia')::boolean then
      v_texto := v_texto || ' Frente a su propio ritmo no se sale de lo normal; frente a su aula, sí.';
    end if;
    return v_texto;
  elsif p_tipo = 'RACHA_FALTAS' then
    return 'Lleva ' || (p_cifras ->> 'racha') || ' días evaluables seguidos con falta sin justificar ('
      || to_char((p_cifras ->> 'desde')::date, 'DD/MM') || ' a ' || to_char((p_cifras ->> 'hasta')::date, 'DD/MM') || ').';
  elsif p_tipo = 'AULA_FALTAS' then
    v_texto := 'En ' || (p_cifras ->> 'aula') || ' faltó en promedio el ' || (v_r ->> 'media')
      || ' % de los estudiantes en sus últimos ' || (v_r ->> 'dias') || ' días cerrados (' || v_periodo || ');'
      || ' lo habitual en el aula es ' || (v_b ->> 'media') || ' % (± ' || (v_b ->> 'desviacion') || ') en los '
      || (v_b ->> 'dias') || ' días anteriores.';
    if exists (select 1 from jsonb_array_elements(v_r -> 'detalle') d where (d ->> 'atipico')::boolean) then
      v_texto := v_texto || ' Días atípicos: '
        || (select string_agg(to_char((d ->> 'fecha')::date, 'DD/MM') || ' (' || (d ->> 'tasa') || ' %)', ', ' order by d ->> 'fecha')
              from jsonb_array_elements(v_r -> 'detalle') d where (d ->> 'atipico')::boolean) || '.';
    end if;
    return v_texto;
  end if;
  return null;
end;
$$;

comment on function app.alerta_explicacion(text, jsonb) is
  'Explicación en español de una alerta a partir de sus cifras (RF-ALE-03). Sin nombres ni documentos.';

revoke all on function app.alerta_frase_ritmo(jsonb) from public, anon, authenticated, service_role;
revoke all on function app.alerta_frase_otra_cola(jsonb) from public, anon, authenticated, service_role;
revoke all on function app.alerta_explicacion(text, jsonb) from public, anon, authenticated, service_role;
