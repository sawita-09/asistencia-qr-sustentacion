-- =============================================================================
-- Reloj escolar con la autorización del núcleo
-- Requisitos: RF-ACC-01 («desactivar bloquea la siguiente operación»),
--             RF-ACC-05, RF-ACC-07 · Base Maestra §5, §9.3
-- Qué hace:   api.reloj_escolar() pasaba con cualquier JWT de `authenticated`,
--             también de una cuenta desactivada o de una sesión vencida
--             (hallazgo H08). Ahora exige, como toda RPC del personal, sesión
--             vigente y cuenta activa (sin contar como actividad humana: es una
--             consulta). Se recrea en PL/pgSQL volátil porque puede lanzar
--             errores de negocio. Mismo nombre y mismo tipo de retorno.
-- Reversión:  recrear la versión de la migración 20261019193533.
-- =============================================================================

drop function api.reloj_escolar();

create function api.reloj_escolar()
returns table (fecha_escolar date, hora_escolar time, instante timestamptz, zona_horaria text)
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform app.exigir_personal(null, false);
  return query select app.fecha_escolar(now()), app.hora_escolar(now()), now(), app.zona_horaria();
end;
$$;

comment on function api.reloj_escolar() is
  'Fecha y hora oficiales del servidor en la zona institucional, para personal con sesión '
  'vigente y cuenta activa. La interfaz las muestra; nunca calcula la fecha escolar por '
  'su cuenta (Base Maestra §7.1).';

revoke all on function api.reloj_escolar() from public, anon, authenticated, service_role;
grant execute on function api.reloj_escolar() to authenticated;
