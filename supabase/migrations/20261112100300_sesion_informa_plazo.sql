-- =============================================================================
-- La sesión informa su plazo de inactividad al navegador
-- Requisitos: RF-ACC-05 · Base Maestra §11.2, N-116, N-143, N-167 · hallazgo R1
--             de la revisión integral
-- Qué hace:   app.resumen_cuenta (misma firma) agrega `inactividad_segundos`:
--             3600 para el personal y 604800 (7 días) para una cuenta solo de
--             familia, según app.inactividad_maxima(cuenta). El navegador cerraba
--             la sesión de la familia a la hora porque no conocía el plazo. Lo
--             devuelven api.sesion_iniciar y api.mi_cuenta.
-- Reversión:  volver a crear app.resumen_cuenta desde 20261109100000.
-- =============================================================================

create or replace function app.resumen_cuenta(p_cuenta app.cuenta, p_sesion app.sesion_actividad)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object(
    'id', p_cuenta.id,
    'tipo', p_cuenta.tipo,
    'nombres', p_cuenta.nombres,
    'apellidos', p_cuenta.apellidos,
    'correo', (select u.email from auth.users u where u.id = p_cuenta.id),
    'roles', to_jsonb(app.roles_vigentes(p_cuenta.id)),
    'apoderado', app.es_apoderado(p_cuenta.id),
    'sesion_vence_en', p_sesion.ultima_actividad_humana + app.inactividad_maxima(p_cuenta.id),
    'inactividad_segundos', extract(epoch from app.inactividad_maxima(p_cuenta.id))::integer
  );
$$;
