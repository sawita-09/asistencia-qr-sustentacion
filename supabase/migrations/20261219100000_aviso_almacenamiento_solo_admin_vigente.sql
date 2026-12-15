-- =============================================================================
-- El aviso de almacenamiento solo llega a administradores con el rol vigente
-- Requisitos: Base Maestra §11.4, N-192 (aviso del 70 % del límite) · hallazgo menor de la
--             revisión del 12-12-2026
-- Qué cambia: app.avisar_almacenamiento() buscaba a los destinatarios con «tiene una
--             fila ADMIN en app.cuenta_rol», sin mirar `revocado_en`: a quien ya no es
--             administrador (rol quitado) le seguía llegando el aviso. Ahora usa
--             app.roles_vigentes(), como app.ejecutar_tareas(). Lo demás no cambia
--             (cuenta PERSONAL y ACTIVA, una sola vez mientras siga encima del 70 %).
-- Versión de partida: 20261120100000_limpieza_anios_cerrados.sql (la única).
-- Reversión: volver a crear la función con su versión de 20261120100000.
-- =============================================================================

create or replace function app.avisar_almacenamiento(p_limite_bytes bigint default 524288000)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_medida jsonb;
  v_porcentaje numeric;
  v_estado app.almacenamiento_estado;
  v_avisados integer := 0;
begin
  perform app.iniciar_proceso_sistema('pg_cron:almacenamiento');
  v_medida := app.tamano_base(p_limite_bytes);
  v_porcentaje := (v_medida ->> 'porcentaje')::numeric;
  select * into v_estado from app.almacenamiento_estado for update;
  if v_porcentaje >= 70 and not v_estado.encima then
    insert into app.aviso_interno (destinatario_id, tipo, titulo, referencia, clave)
    select c.id, 'ALMACENAMIENTO',
           'La base de datos usa el ' || v_porcentaje || ' % del límite del plan: planifica la exportación y limpieza de años cerrados',
           v_medida, 'almacenamiento|' || to_char(clock_timestamp(), 'YYYY-MM-DD HH24:MI:SS.US')
      from app.cuenta c
     where c.tipo = 'PERSONAL' and c.estado = 'ACTIVA'
       and 'ADMIN' = any (app.roles_vigentes(c.id));
    get diagnostics v_avisados = row_count;
  end if;
  update app.almacenamiento_estado
     set encima = v_porcentaje >= 70, porcentaje = v_porcentaje, actualizado_en = clock_timestamp();
  return v_medida || jsonb_build_object('encima', v_porcentaje >= 70, 'avisados', v_avisados);
end;
$$;

-- Función interna: la ejecuta pg_cron como postgres; no se concede a nadie (como antes).
revoke all on function app.avisar_almacenamiento(bigint) from public, anon, authenticated, service_role;
