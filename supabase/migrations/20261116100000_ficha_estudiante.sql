-- =============================================================================
-- La ficha del estudiante como centro: sus casos en revisión y el aviso de WhatsApp
-- Requisitos: RF-REV-01 · Base Maestra §5, N-115, N-178, N-179 · revisión de
--             la usuaria U7 y U11 (F13c)
-- Qué hace:
--   - api.casos_revision_listar: se agrega p_estudiante_id (al final, para que
--     las llamadas por posición sigan valiendo) para mostrar en la ficha los
--     casos de ese estudiante. «abiertos» sigue contando toda la institución.
--   - Versión nueva del aviso de privacidad, todavía BORRADOR (N-115): informa
--     que el personal puede escribir por WhatsApp al celular registrado
--     (N-179). Las familias ya registradas conservan la versión que aceptaron.
-- Reversión:  recrear la versión de 20261026100300 y borrar la versión
--             2026-10-24-borrador si ninguna familia la aceptó.
-- =============================================================================

drop function api.casos_revision_listar(text, text, integer, integer);

create function api.casos_revision_listar(
  p_estado text default 'ABIERTO',
  p_tipo text default null,
  p_limite integer default 50,
  p_desplazamiento integer default 0,
  p_estudiante_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_limite integer := least(greatest(coalesce(p_limite, 50), 1), 100);
  v_desplazamiento integer := greatest(coalesce(p_desplazamiento, 0), 0);
begin
  perform app.exigir_personal(array['ADMIN', 'AUXILIAR'], false);
  if p_estado is not null and p_estado not in ('ABIERTO', 'RESUELTO', 'DESCARTADO') then
    perform app.lanzar('estado_invalido', 'El estado debe ser ABIERTO, RESUELTO o DESCARTADO.', 422);
  end if;
  return jsonb_build_object(
    'total', (select count(*) from app.caso_revision c
               where (p_estado is null or c.estado = p_estado) and (p_tipo is null or c.tipo = p_tipo)
                 and (p_estudiante_id is null or c.estudiante_id = p_estudiante_id)),
    'abiertos', (select count(*) from app.caso_revision where estado = 'ABIERTO'),
    'limite', v_limite,
    'desplazamiento', v_desplazamiento,
    'filas', coalesce((
      select jsonb_agg(app.resumen_caso(t.id) order by t.orden)
        from (select c.id, row_number() over (
                       order by case when c.estado = 'ABIERTO' then c.creado_en end asc nulls last,
                                c.resuelto_en desc nulls last, c.id) as orden
                from app.caso_revision c
               where (p_estado is null or c.estado = p_estado) and (p_tipo is null or c.tipo = p_tipo)
                 and (p_estudiante_id is null or c.estudiante_id = p_estudiante_id)
               order by orden
               limit v_limite offset v_desplazamiento) t), '[]'::jsonb));
end;
$$;

insert into app.aviso_privacidad (version, borrador, texto) values ('2026-10-24-borrador', true,
$aviso$Aviso de privacidad — Registro de apoderados (BORRADOR, pendiente de aprobación institucional)

Responsable: Institución Educativa N.º 88021 «Alfonso Ugarte», Nuevo Chimbote.

Finalidad: verificar que usted es apoderado de un estudiante de la institución y, una vez aprobado el vínculo por el personal, permitirle consultar la asistencia de ese estudiante y recibir avisos sobre ella.

Datos que se guardan: sus nombres y apellidos, su correo, su documento (DNI o carné de extranjería), su celular, el parentesco con el estudiante y la fecha en que aceptó este aviso. Para verificar al estudiante se usan los datos que usted indica (documento o ID del carnet, fecha de nacimiento, grado y sección); no se guardan copias de ellos.

Quién los ve: el administrador y los auxiliares de la institución, para aprobar o rechazar el vínculo. No se comparten con terceros.

Contacto: el personal de la institución puede escribirle por WhatsApp al celular registrado sobre la asistencia del estudiante. Le escribe una persona del personal, no un sistema automático; el sistema no lee ni guarda esos mensajes.

Conservación: si no confirma su correo en 48 horas, o si pasa 30 días sin ningún vínculo aprobado ni pendiente, su cuenta y sus datos se eliminan. Mientras tenga vínculos se conservan; puede pedir su eliminación en cualquier momento.

Sus derechos: puede pedir acceso, rectificación, cancelación u oposición sobre sus datos (Ley N.º 29733 y su reglamento) en la dirección de la institución.$aviso$);

-- -----------------------------------------------------------------------------
-- Privilegios
-- -----------------------------------------------------------------------------
revoke all on function api.casos_revision_listar(text, text, integer, integer, uuid)
  from public, anon, authenticated, service_role;
grant execute on function api.casos_revision_listar(text, text, integer, integer, uuid) to authenticated;
