-- =============================================================================
-- Información institucional editable
-- Requisitos: RF-ORG-05 · Base Maestra §5, §6.10.1, §10, invariante 10
-- Qué hace:   expone la fila única de app.institucion (migración
--             20261019193533) para consultarla (cualquier personal) y editarla
--             (solo ADMIN, con motivo y auditoría de antes/después). Solo se
--             editan los campos del encabezado de reportes; la zona horaria no
--             se cambia desde la aplicación (reclasificaría fechas). El logo
--             queda pendiente de decisión (Base N-15): la infraestructura
--             gratuita no tiene Storage activado.
-- Reversión:  no aplica (solo funciones nuevas).
-- =============================================================================

create function app.resumen_institucion()
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object(
    'numero_ie', i.numero_ie, 'nombre_ie', i.nombre_ie, 'codigo_modular', i.codigo_modular,
    'dre_codigo', i.dre_codigo, 'dre_nombre', i.dre_nombre,
    'ugel_codigo', i.ugel_codigo, 'ugel_nombre', i.ugel_nombre,
    'gestion', i.gestion, 'nivel', i.nivel, 'turno', i.turno,
    'departamento', i.departamento, 'provincia', i.provincia, 'distrito', i.distrito,
    'zona_horaria', i.zona_horaria, 'actualizado_en', i.actualizado_en
  )
  from app.institucion i where i.id;
$$;

create function api.institucion_consultar()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform app.exigir_personal(null, false);
  return app.resumen_institucion();
end;
$$;

-- p_datos: objeto con los campos a cambiar (solo los permitidos). Los que no
-- vengan se conservan.
create function api.institucion_actualizar(
  p_operation_id uuid,
  p_datos jsonb,
  p_motivo text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  c_permitidos constant text[] := array['numero_ie', 'nombre_ie', 'codigo_modular', 'dre_codigo',
    'dre_nombre', 'ugel_codigo', 'ugel_nombre', 'gestion', 'nivel', 'turno', 'departamento',
    'provincia', 'distrito'];
  v_motivo text;
  v_clave text;
  v_valor text;
  v_limpios jsonb := '{}'::jsonb;
  v_contenido jsonb;
  v_previo jsonb;
  v_antes jsonb;
  v_actual app.institucion;
  v_resultado jsonb;
begin
  perform app.exigir_personal(array['ADMIN'], true);
  v_motivo := app.exigir_motivo(p_motivo);
  if p_datos is null or jsonb_typeof(p_datos) <> 'object' or p_datos = '{}'::jsonb then
    perform app.lanzar('datos_requeridos', 'Indica al menos un campo para actualizar.', 422);
  end if;

  for v_clave, v_valor in select key, value #>> '{}' from jsonb_each(p_datos) loop
    if not (v_clave = any (c_permitidos)) then
      perform app.lanzar('campo_no_permitido', 'Uno de los campos no se puede editar desde la aplicación.', 422);
    end if;
    v_valor := pg_catalog.regexp_replace(pg_catalog.btrim(coalesce(v_valor, '')), '\s+', ' ', 'g');
    if v_valor = '' or pg_catalog.char_length(v_valor) > 120 or v_valor ~ '[[:cntrl:]]' then
      perform app.lanzar('valor_invalido', 'Cada campo es obligatorio y admite hasta 120 caracteres.', 422);
    end if;
    v_limpios := v_limpios || jsonb_build_object(v_clave, v_valor);
  end loop;

  v_contenido := jsonb_build_object('datos', v_limpios, 'motivo', v_motivo);
  v_previo := app.idempotencia_iniciar(p_operation_id, 'institucion.actualizar', v_contenido);
  if v_previo is not null then
    return v_previo;
  end if;

  select * into v_actual from app.institucion where id for update;
  v_antes := app.resumen_institucion();
  -- Mezcla: la fila actual con los campos nuevos encima.
  v_actual := jsonb_populate_record(v_actual, v_limpios);
  update app.institucion set
    numero_ie = v_actual.numero_ie, nombre_ie = v_actual.nombre_ie, codigo_modular = v_actual.codigo_modular,
    dre_codigo = v_actual.dre_codigo, dre_nombre = v_actual.dre_nombre,
    ugel_codigo = v_actual.ugel_codigo, ugel_nombre = v_actual.ugel_nombre,
    gestion = v_actual.gestion, nivel = v_actual.nivel, turno = v_actual.turno,
    departamento = v_actual.departamento, provincia = v_actual.provincia, distrito = v_actual.distrito
  where id;
  v_resultado := app.resumen_institucion();

  if (v_antes - 'actualizado_en') is distinct from (v_resultado - 'actualizado_en') then
    perform app.auditar('institucion.actualizar', 'institucion', 'true', v_antes, v_resultado, v_motivo);
  end if;
  perform app.idempotencia_registrar(p_operation_id, 'institucion.actualizar', v_contenido, v_resultado);
  return v_resultado;
end;
$$;

revoke all on function app.resumen_institucion() from public, anon, authenticated, service_role;
revoke all on function api.institucion_consultar() from public, anon, authenticated, service_role;
revoke all on function api.institucion_actualizar(uuid, jsonb, text) from public, anon, authenticated, service_role;
grant execute on function api.institucion_consultar() to authenticated;
grant execute on function api.institucion_actualizar(uuid, jsonb, text) to authenticated;
