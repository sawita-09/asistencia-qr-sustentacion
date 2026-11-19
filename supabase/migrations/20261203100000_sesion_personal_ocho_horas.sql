-- =============================================================================
-- Sesión del personal: ocho horas de inactividad
-- Requisitos: RF-ACC-05, RNF-03 · Base Maestra N-143, N-167, N-200, N-227
-- Qué hace:   el personal ya no usa solo laptops compartidas: también entra
--             desde su celular, y volver a ingresar cada hora estorba. El
--             plazo de inactividad humana del personal pasa de una hora a
--             ocho (una jornada); las cuentas solo de familia siguen con siete
--             días. El navegador lee el plazo de `inactividad_segundos`, así
--             que no hay otro cambio de contrato.
-- Reversión:  volver a crear las dos funciones con interval '1 hour'.
-- =============================================================================

create or replace function app.inactividad_maxima(p_cuenta_id uuid)
returns interval
language sql
stable
set search_path = ''
as $$
  select case when exists (select 1 from app.cuenta c where c.id = p_cuenta_id and c.tipo = 'FAMILIA')
              then interval '7 days' else interval '8 hours' end;
$$;
comment on function app.inactividad_maxima(uuid) is
  'N-143 y N-227: 7 días sin actividad para una cuenta solo de familia; ocho horas para el personal (aunque sea apoderado).';

-- La variante sin parámetros quedó de la primera versión; se mantiene coherente.
create or replace function app.inactividad_maxima()
returns interval
language sql
immutable
set search_path = ''
as $$
  select interval '8 hours';
$$;

revoke all on function app.inactividad_maxima(uuid) from public, anon, authenticated, service_role;
revoke all on function app.inactividad_maxima() from public, anon, authenticated, service_role;
