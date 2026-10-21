-- =============================================================================
-- Estudiantes: comandos
-- Requisitos: RF-EST-02, RF-EST-03, RF-EST-05, RF-EST-06, RF-EST-07,
--             RF-EST-08 · Base Maestra §5 (matriz), §4 (invariantes 1, 2, 4,
--             10) · ADR-03, ADR-04, ADR-07
-- Qué hace:   RPC de escritura de ADMIN y AUXILIAR (FALLECIMIENTO solo ADMIN),
--             todas idempotentes por operation_id y auditadas en la misma
--             transacción:
--               - estudiante_registrar: identidad + documento + asignación
--                 desde la fecha efectiva (RF-EST-02). Advierte homónimos.
--               - estudiante_incorporar: nueva asignación de un estudiante ya
--                 registrado (reincorporación o año nuevo).
--               - estudiante_cambiar_aula: aula anterior hasta D-1 y nueva
--                 desde D, con motivo; nunca dos aulas el mismo día.
--               - estudiante_terminar_asignacion: traslado, retiro o
--                 fallecimiento desde D (deja de exigirse asistencia), con motivo.
--               - estudiante_corregir_datos, estudiante_documento_agregar y
--                 estudiante_documento_corregir: con motivo y control de
--                 duplicados; nunca fusionan identidades.
--             Una asignación que empieza antes de hoy pasa por
--             app.revisar_incorporacion (RF-EST-08, N-16).
-- Reversión:  funciones nuevas; se eliminan sin tocar datos.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Ayudantes
-- -----------------------------------------------------------------------------
-- Texto comparable para homónimos y búsqueda: minúsculas, sin tildes, espacios simples.
create function app.texto_busqueda(p_texto text)
returns text
language sql
immutable
set search_path = ''
as $$
  select pg_catalog.regexp_replace(pg_catalog.btrim(pg_catalog.lower(pg_catalog.translate(
           coalesce(p_texto, ''), 'ÁÉÍÓÚÜÑáéíóúüñ', 'AEIOUUNaeiouun'))), '\s+', ' ', 'g');
$$;

create function app.validar_fecha_nacimiento(p_fecha date)
returns date
language plpgsql
set search_path = ''
as $$
begin
  if p_fecha is null or p_fecha < date '1900-01-01' or p_fecha >= app.fecha_escolar() then
    perform app.lanzar('fecha_nacimiento_invalida', 'Indica una fecha de nacimiento válida (anterior a hoy).', 422);
  end if;
  return p_fecha;
end;
$$;

create function app.estudiante_o_error(p_estudiante_id uuid)
returns app.estudiante
language plpgsql
set search_path = ''
as $$
declare
  v_estudiante app.estudiante;
begin
  -- Bloquea al estudiante: sus comandos de asignación se ejecutan de uno en uno.
  select * into v_estudiante from app.estudiante where id = p_estudiante_id for update;
  if not found then
    perform app.lanzar('estudiante_no_encontrado', 'No existe ese estudiante.', 404);
  end if;
  return v_estudiante;
end;
$$;

-- Aula donde se puede asignar desde una fecha: activa, año no cerrado y fecha
-- dentro del año. Devuelve el año (bloqueado).
create function app.anio_para_asignar(p_aula app.aula, p_fecha date)
returns app.anio_escolar
language plpgsql
set search_path = ''
as $$
declare
  v_anio app.anio_escolar;
begin
  if p_fecha is null then
    perform app.lanzar('fecha_efectiva_requerida', 'Indica la fecha efectiva.', 422);
  end if;
  if p_aula.estado <> 'ACTIVA' then
    perform app.lanzar('aula_inhabilitada', 'El aula está inhabilitada.', 409);
  end if;
  v_anio := app.anio_o_error(p_aula.anio_id);
  perform app.exigir_anio_modificable(v_anio);
  if p_fecha < v_anio.inicio or p_fecha > v_anio.fin then
    perform app.lanzar('fecha_fuera_del_anio', 'La fecha efectiva debe estar dentro del año escolar del aula.', 422);
  end if;
  return v_anio;
end;
$$;

create function app.resumen_asignacion_estudiante(p_asignacion_id uuid)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object(
    'id', s.id,
    'aula', jsonb_build_object('id', x.id, 'nombre', app.nombre_aula(x.grado, x.seccion),
                               'grado', x.grado, 'seccion', x.seccion,
                               'anio_id', a.id, 'anio', a.anio),
    'inicio', lower(s.vigencia),
    'fin', upper(s.vigencia) - 1,
    'origen', s.origen,
    'causa_termino', s.causa_termino,
    'causa_descripcion', c.descripcion,
    'motivo_termino', s.motivo_termino,
    'vigente', s.vigencia @> app.fecha_escolar()
  )
  from app.asignacion_estudiante s
  join app.aula x on x.id = s.aula_id
  join app.anio_escolar a on a.id = s.anio_id
  left join app.causa_termino c on c.codigo = s.causa_termino
  where s.id = p_asignacion_id;
$$;

-- Resumen para listados. p_sensible: incluye documento principal y fecha de
-- nacimiento (solo ADMIN y AUXILIAR, Base §5 y N-12).
create function app.resumen_estudiante(p_estudiante_id uuid, p_sensible boolean, p_fecha date)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object(
    'id', e.id,
    'codigo', e.codigo,
    'apellidos', e.apellidos,
    'nombres', e.nombres,
    'aula', (select jsonb_build_object('id', x.id, 'nombre', app.nombre_aula(x.grado, x.seccion),
                                       'anio', a.anio, 'asignacion_id', s.id)
               from app.asignacion_estudiante s
               join app.aula x on x.id = s.aula_id
               join app.anio_escolar a on a.id = s.anio_id
              where s.estudiante_id = e.id and s.vigencia @> p_fecha)
  ) || case when p_sensible then jsonb_build_object(
         'fecha_nacimiento', e.fecha_nacimiento,
         'documento', app.documento_principal(e.id))
       else '{}'::jsonb end
  from app.estudiante e
  where e.id = p_estudiante_id;
$$;

create function app.resumen_documento(p_documento_id uuid)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object(
    'id', d.id, 'tipo', d.tipo, 'numero', d.numero, 'estado', d.estado,
    'registrado_en', d.registrado_en, 'anulado_en', d.anulado_en,
    'motivo_anulacion', d.motivo_anulacion, 'reemplaza_a', d.reemplaza_a)
  from app.documento_estudiante d
  where d.id = p_documento_id;
$$;

-- Ficha completa (ADMIN y AUXILIAR): datos, documentos con historial,
-- asignaciones con historial y casos abiertos.
create function app.detalle_estudiante(p_estudiante_id uuid)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select app.resumen_estudiante(e.id, true, app.fecha_escolar()) || jsonb_build_object(
    'creado_en', e.creado_en,
    'documentos', coalesce((select jsonb_agg(app.resumen_documento(d.id) order by d.estado desc, d.registrado_en, d.id)
                              from app.documento_estudiante d where d.estudiante_id = e.id), '[]'::jsonb),
    'asignaciones', coalesce((select jsonb_agg(app.resumen_asignacion_estudiante(s.id) order by lower(s.vigencia))
                                from app.asignacion_estudiante s where s.estudiante_id = e.id), '[]'::jsonb),
    'casos_abiertos', (select count(*) from app.caso_revision c
                        where c.estudiante_id = e.id and c.estado = 'ABIERTO'))
  from app.estudiante e
  where e.id = p_estudiante_id;
$$;

-- Inserta un documento vigente; un choque concurrente con el índice único se
-- informa como duplicado (nunca como error interno).
create function app.insertar_documento(p_estudiante_id uuid, p_tipo text, p_numero text, p_reemplaza_a uuid)
returns uuid
language plpgsql
set search_path = ''
as $$
declare
  v_id uuid;
begin
  perform app.exigir_documento_libre(p_tipo, p_numero, p_estudiante_id);
  begin
    insert into app.documento_estudiante (estudiante_id, tipo, numero, reemplaza_a, registrado_por)
    values (p_estudiante_id, p_tipo, p_numero, p_reemplaza_a, (select actor_id from app.actor_actual()))
    returning id into v_id;
  exception when unique_violation then
    perform app.lanzar('documento_duplicado', 'Ese documento acaba de registrarse para otro estudiante.', 409);
  end;
  return v_id;
end;
$$;

-- Inserta una asignación; la superposición (EXCLUDE) se informa como 409.
create function app.insertar_asignacion(
  p_estudiante_id uuid, p_aula app.aula, p_inicio date, p_fin_exclusivo date, p_origen text,
  p_anterior uuid default null, p_causa text default null, p_motivo text default null)
returns uuid
language plpgsql
set search_path = ''
as $$
declare
  v_id uuid;
  v_actor uuid := (select actor_id from app.actor_actual());
begin
  begin
    insert into app.asignacion_estudiante (estudiante_id, aula_id, anio_id, vigencia, origen,
                                           asignacion_anterior_id, causa_termino, motivo_termino,
                                           registrada_por, terminada_por, terminada_en)
    values (p_estudiante_id, p_aula.id, p_aula.anio_id, daterange(p_inicio, p_fin_exclusivo, '[)'), p_origen,
            p_anterior, p_causa, p_motivo, v_actor,
            case when p_causa is not null then v_actor end,
            case when p_causa is not null then now() end)
    returning id into v_id;
  exception when exclusion_violation then
    perform app.lanzar('asignacion_superpuesta',
      'El estudiante ya tiene un aula asignada en esas fechas. Para cambiarlo de aula usa «Cambiar de aula».', 409);
  end;
  return v_id;
end;
$$;

-- -----------------------------------------------------------------------------
-- Registrar (RF-EST-02)
-- -----------------------------------------------------------------------------
create function api.estudiante_registrar(
  p_operation_id uuid,
  p_apellidos text,
  p_nombres text,
  p_fecha_nacimiento date,
  p_tipo_documento text,
  p_numero_documento text,
  p_aula_id uuid,
  p_fecha_efectiva date
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor app.cuenta;
  v_apellidos text;
  v_nombres text;
  v_numero text;
  v_contenido jsonb;
  v_previo jsonb;
  v_aula app.aula;
  v_anio app.anio_escolar;
  v_homonimos integer;
  v_estudiante uuid;
  v_asignacion uuid;
  v_caso uuid;
  v_advertencias jsonb := '[]'::jsonb;
  v_resultado jsonb;
begin
  v_actor := app.exigir_personal(array['ADMIN', 'AUXILIAR'], true);
  v_apellidos := app.normalizar_nombre(p_apellidos);
  v_nombres := app.normalizar_nombre(p_nombres);
  perform app.validar_fecha_nacimiento(p_fecha_nacimiento);
  v_numero := app.normalizar_documento(p_tipo_documento, p_numero_documento);
  if p_aula_id is null then
    perform app.lanzar('aula_requerida', 'Indica el aula.', 422);
  end if;
  if p_fecha_efectiva is null then
    perform app.lanzar('fecha_efectiva_requerida', 'Indica la fecha efectiva.', 422);
  end if;

  v_contenido := jsonb_build_object('apellidos', v_apellidos, 'nombres', v_nombres,
    'fecha_nacimiento', p_fecha_nacimiento, 'tipo_documento', p_tipo_documento,
    'numero_documento', v_numero, 'aula_id', p_aula_id, 'fecha_efectiva', p_fecha_efectiva);
  v_previo := app.idempotencia_iniciar(p_operation_id, 'estudiante.registrar', v_contenido);
  if v_previo is not null then
    return v_previo;
  end if;

  v_aula := app.aula_o_error(p_aula_id);
  v_anio := app.anio_para_asignar(v_aula, p_fecha_efectiva);
  perform app.exigir_documento_libre(p_tipo_documento, v_numero, null);

  -- Los homónimos son personas distintas (RF-EST-04): se advierte, no se rechaza.
  select count(*)::integer into v_homonimos
    from app.estudiante e
   where app.texto_busqueda(e.apellidos) = app.texto_busqueda(v_apellidos)
     and app.texto_busqueda(e.nombres) = app.texto_busqueda(v_nombres);
  if v_homonimos > 0 then
    v_advertencias := v_advertencias || jsonb_build_object('codigo', 'homonimos', 'cantidad', v_homonimos,
      'mensaje', 'Ya hay estudiantes con los mismos apellidos y nombres. Se registró como otra persona: revisa el documento y la fecha de nacimiento.');
  end if;

  insert into app.estudiante (apellidos, nombres, fecha_nacimiento, creado_por)
  values (v_apellidos, v_nombres, p_fecha_nacimiento, v_actor.id)
  returning id into v_estudiante;
  perform app.insertar_documento(v_estudiante, p_tipo_documento, v_numero, null);
  v_asignacion := app.insertar_asignacion(v_estudiante, v_aula, p_fecha_efectiva, v_anio.fin + 1, 'REGISTRO');
  v_caso := app.revisar_incorporacion(v_asignacion);
  if v_caso is not null then
    v_advertencias := v_advertencias || jsonb_build_object('codigo', 'caso_revision', 'caso_id', v_caso,
      'mensaje', 'La fecha efectiva es anterior a hoy y el aula ya tiene registros en ese periodo: se abrió un caso en revisión.');
  end if;

  v_resultado := jsonb_build_object(
    'estudiante', app.detalle_estudiante(v_estudiante),
    'advertencias', v_advertencias);
  perform app.auditar('estudiante.registrar', 'estudiante', v_estudiante::text, null, v_resultado -> 'estudiante');
  perform app.idempotencia_registrar(p_operation_id, 'estudiante.registrar', v_contenido, v_resultado);
  return v_resultado;
end;
$$;

-- -----------------------------------------------------------------------------
-- Incorporar a un estudiante ya registrado (reincorporación o año nuevo)
-- -----------------------------------------------------------------------------
create function api.estudiante_incorporar(
  p_operation_id uuid,
  p_estudiante_id uuid,
  p_aula_id uuid,
  p_fecha_efectiva date
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_contenido jsonb;
  v_previo jsonb;
  v_aula app.aula;
  v_anio app.anio_escolar;
  v_asignacion uuid;
  v_caso uuid;
  v_advertencias jsonb := '[]'::jsonb;
  v_resultado jsonb;
begin
  perform app.exigir_personal(array['ADMIN', 'AUXILIAR'], true);
  if p_aula_id is null then
    perform app.lanzar('aula_requerida', 'Indica el aula.', 422);
  end if;
  v_contenido := jsonb_build_object('estudiante_id', p_estudiante_id, 'aula_id', p_aula_id,
                                    'fecha_efectiva', p_fecha_efectiva);
  v_previo := app.idempotencia_iniciar(p_operation_id, 'estudiante.incorporar', v_contenido);
  if v_previo is not null then
    return v_previo;
  end if;

  perform app.estudiante_o_error(p_estudiante_id);
  v_aula := app.aula_o_error(p_aula_id);
  v_anio := app.anio_para_asignar(v_aula, p_fecha_efectiva);
  v_asignacion := app.insertar_asignacion(p_estudiante_id, v_aula, p_fecha_efectiva, v_anio.fin + 1, 'INCORPORACION');
  v_caso := app.revisar_incorporacion(v_asignacion);
  if v_caso is not null then
    v_advertencias := v_advertencias || jsonb_build_object('codigo', 'caso_revision', 'caso_id', v_caso,
      'mensaje', 'La fecha efectiva es anterior a hoy y el aula ya tiene registros en ese periodo: se abrió un caso en revisión.');
  end if;

  v_resultado := jsonb_build_object('estudiante', app.detalle_estudiante(p_estudiante_id),
                                    'advertencias', v_advertencias);
  perform app.auditar('estudiante.incorporar', 'asignacion_estudiante', v_asignacion::text, null,
                      app.resumen_asignacion_estudiante(v_asignacion));
  perform app.idempotencia_registrar(p_operation_id, 'estudiante.incorporar', v_contenido, v_resultado);
  return v_resultado;
end;
$$;

-- -----------------------------------------------------------------------------
-- Cambio de aula efectivo en D (RF-EST-06)
-- -----------------------------------------------------------------------------
create function api.estudiante_cambiar_aula(
  p_operation_id uuid,
  p_estudiante_id uuid,
  p_aula_id uuid,
  p_fecha_efectiva date,
  p_motivo text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_motivo text;
  v_contenido jsonb;
  v_previo jsonb;
  v_actual app.asignacion_estudiante;
  v_aula app.aula;
  v_antes jsonb;
  v_nueva uuid;
  v_caso uuid;
  v_advertencias jsonb := '[]'::jsonb;
  v_resultado jsonb;
begin
  perform app.exigir_personal(array['ADMIN', 'AUXILIAR'], true);
  v_motivo := app.exigir_motivo(p_motivo);
  if p_aula_id is null then
    perform app.lanzar('aula_requerida', 'Indica el aula.', 422);
  end if;
  if p_fecha_efectiva is null then
    perform app.lanzar('fecha_efectiva_requerida', 'Indica la fecha efectiva.', 422);
  end if;
  v_contenido := jsonb_build_object('estudiante_id', p_estudiante_id, 'aula_id', p_aula_id,
                                    'fecha_efectiva', p_fecha_efectiva, 'motivo', v_motivo);
  v_previo := app.idempotencia_iniciar(p_operation_id, 'estudiante.cambiar_aula', v_contenido);
  if v_previo is not null then
    return v_previo;
  end if;

  perform app.estudiante_o_error(p_estudiante_id);
  select * into v_actual from app.asignacion_estudiante
   where estudiante_id = p_estudiante_id and vigencia @> p_fecha_efectiva
     for update;
  if not found then
    perform app.lanzar('sin_aula_en_fecha',
      'El estudiante no tiene aula asignada en esa fecha. Para asignarle una, usa «Incorporar».', 409);
  end if;
  if v_actual.aula_id = p_aula_id then
    perform app.lanzar('misma_aula', 'El estudiante ya está en esa aula en esa fecha.', 422);
  end if;
  if lower(v_actual.vigencia) = p_fecha_efectiva then
    perform app.lanzar('cambio_mismo_dia',
      'El estudiante empieza en su aula actual ese mismo día y no puede tener dos aulas el mismo día. Elige una fecha posterior.', 409);
  end if;

  v_aula := app.aula_o_error(p_aula_id);
  if v_aula.anio_id <> v_actual.anio_id then
    perform app.lanzar('aula_de_otro_anio', 'El aula nueva debe ser del mismo año escolar.', 422);
  end if;
  perform app.anio_para_asignar(v_aula, p_fecha_efectiva);

  v_antes := app.resumen_asignacion_estudiante(v_actual.id);
  -- Aula anterior hasta D-1; la nueva, desde D hasta donde llegaba la anterior
  -- (si la anterior ya tenía un término programado, lo hereda).
  update app.asignacion_estudiante
     set vigencia = daterange(lower(vigencia), p_fecha_efectiva, '[)'),
         causa_termino = 'CAMBIO_AULA', motivo_termino = v_motivo,
         terminada_por = (select actor_id from app.actor_actual()), terminada_en = now()
   where id = v_actual.id;
  v_nueva := app.insertar_asignacion(p_estudiante_id, v_aula, p_fecha_efectiva, upper(v_actual.vigencia),
                                     'CAMBIO_AULA', v_actual.id, v_actual.causa_termino, v_actual.motivo_termino);
  v_caso := app.revisar_incorporacion(v_nueva);
  if v_caso is not null then
    v_advertencias := v_advertencias || jsonb_build_object('codigo', 'caso_revision', 'caso_id', v_caso,
      'mensaje', 'La fecha efectiva es anterior a hoy y el aula ya tiene registros en ese periodo: se abrió un caso en revisión.');
  end if;

  v_resultado := jsonb_build_object('estudiante', app.detalle_estudiante(p_estudiante_id),
                                    'advertencias', v_advertencias);
  perform app.auditar('estudiante.cambiar_aula', 'estudiante', p_estudiante_id::text, v_antes,
    jsonb_build_object('anterior', app.resumen_asignacion_estudiante(v_actual.id),
                       'nueva', app.resumen_asignacion_estudiante(v_nueva)), v_motivo);
  perform app.idempotencia_registrar(p_operation_id, 'estudiante.cambiar_aula', v_contenido, v_resultado);
  return v_resultado;
end;
$$;

-- -----------------------------------------------------------------------------
-- Traslado, retiro o fallecimiento desde D (RF-EST-06, RF-EST-07)
-- -----------------------------------------------------------------------------
create function api.estudiante_terminar_asignacion(
  p_operation_id uuid,
  p_estudiante_id uuid,
  p_fecha_efectiva date,
  p_causa text,
  p_motivo text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor app.cuenta;
  v_causa app.causa_termino;
  v_motivo text;
  v_contenido jsonb;
  v_previo jsonb;
  v_actual app.asignacion_estudiante;
  v_antes jsonb;
  v_resultado jsonb;
begin
  v_actor := app.exigir_personal(array['ADMIN', 'AUXILIAR'], true);
  select * into v_causa from app.causa_termino where codigo = p_causa and manual;
  if not found then
    perform app.lanzar('causa_invalida', 'La causa debe ser TRASLADO_OTRA_IE, RETIRO o FALLECIMIENTO.', 422);
  end if;
  if v_causa.solo_admin and not ('ADMIN' = any (app.roles_vigentes(v_actor.id))) then
    perform app.lanzar('permiso_denegado', 'No tienes permiso para realizar esta operación.', 403);
  end if;
  v_motivo := app.exigir_motivo(p_motivo);
  if p_fecha_efectiva is null then
    perform app.lanzar('fecha_efectiva_requerida', 'Indica la fecha efectiva.', 422);
  end if;
  v_contenido := jsonb_build_object('estudiante_id', p_estudiante_id, 'fecha_efectiva', p_fecha_efectiva,
                                    'causa', p_causa, 'motivo', v_motivo);
  v_previo := app.idempotencia_iniciar(p_operation_id, 'estudiante.terminar_asignacion', v_contenido);
  if v_previo is not null then
    return v_previo;
  end if;

  perform app.estudiante_o_error(p_estudiante_id);
  select * into v_actual from app.asignacion_estudiante
   where estudiante_id = p_estudiante_id and vigencia @> p_fecha_efectiva
     for update;
  if not found then
    perform app.lanzar('sin_aula_en_fecha', 'El estudiante no tiene aula asignada en esa fecha.', 409);
  end if;
  if lower(v_actual.vigencia) = p_fecha_efectiva then
    perform app.lanzar('termino_mismo_dia',
      'La asignación empieza ese mismo día: la fecha efectiva del término debe ser posterior a su inicio.', 409);
  end if;
  perform app.exigir_anio_modificable(app.anio_o_error(v_actual.anio_id));

  v_antes := app.resumen_asignacion_estudiante(v_actual.id);
  -- La asistencia deja de exigirse desde D: el último día en el aula es D-1.
  update app.asignacion_estudiante
     set vigencia = daterange(lower(vigencia), p_fecha_efectiva, '[)'),
         causa_termino = p_causa, motivo_termino = v_motivo,
         terminada_por = v_actor.id, terminada_en = now()
   where id = v_actual.id;

  v_resultado := jsonb_build_object('estudiante', app.detalle_estudiante(p_estudiante_id),
                                    'advertencias', '[]'::jsonb);
  perform app.auditar('estudiante.terminar_asignacion', 'asignacion_estudiante', v_actual.id::text,
                      v_antes, app.resumen_asignacion_estudiante(v_actual.id), v_motivo);
  perform app.idempotencia_registrar(p_operation_id, 'estudiante.terminar_asignacion', v_contenido, v_resultado);
  return v_resultado;
end;
$$;

-- -----------------------------------------------------------------------------
-- Corregir datos personales (invariante 10)
-- -----------------------------------------------------------------------------
create function api.estudiante_corregir_datos(
  p_operation_id uuid,
  p_estudiante_id uuid,
  p_apellidos text,
  p_nombres text,
  p_fecha_nacimiento date,
  p_motivo text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_apellidos text;
  v_nombres text;
  v_motivo text;
  v_contenido jsonb;
  v_previo jsonb;
  v_estudiante app.estudiante;
  v_antes jsonb;
  v_resultado jsonb;
begin
  perform app.exigir_personal(array['ADMIN', 'AUXILIAR'], true);
  v_apellidos := app.normalizar_nombre(p_apellidos);
  v_nombres := app.normalizar_nombre(p_nombres);
  perform app.validar_fecha_nacimiento(p_fecha_nacimiento);
  v_motivo := app.exigir_motivo(p_motivo);
  v_contenido := jsonb_build_object('estudiante_id', p_estudiante_id, 'apellidos', v_apellidos,
    'nombres', v_nombres, 'fecha_nacimiento', p_fecha_nacimiento, 'motivo', v_motivo);
  v_previo := app.idempotencia_iniciar(p_operation_id, 'estudiante.corregir_datos', v_contenido);
  if v_previo is not null then
    return v_previo;
  end if;

  v_estudiante := app.estudiante_o_error(p_estudiante_id);
  v_antes := jsonb_build_object('apellidos', v_estudiante.apellidos, 'nombres', v_estudiante.nombres,
                                'fecha_nacimiento', v_estudiante.fecha_nacimiento);
  if (v_estudiante.apellidos, v_estudiante.nombres, v_estudiante.fecha_nacimiento)
     is not distinct from (v_apellidos, v_nombres, p_fecha_nacimiento) then
    perform app.lanzar('sin_cambios', 'Los datos indicados son los mismos que ya están registrados.', 422);
  end if;
  update app.estudiante
     set apellidos = v_apellidos, nombres = v_nombres, fecha_nacimiento = p_fecha_nacimiento
   where id = p_estudiante_id;

  v_resultado := app.detalle_estudiante(p_estudiante_id);
  perform app.auditar('estudiante.corregir_datos', 'estudiante', p_estudiante_id::text, v_antes,
    jsonb_build_object('apellidos', v_apellidos, 'nombres', v_nombres, 'fecha_nacimiento', p_fecha_nacimiento),
    v_motivo);
  perform app.idempotencia_registrar(p_operation_id, 'estudiante.corregir_datos', v_contenido, v_resultado);
  return v_resultado;
end;
$$;

-- -----------------------------------------------------------------------------
-- Documentos (RF-EST-03, RF-EST-05)
-- -----------------------------------------------------------------------------
-- Agrega un documento de otro tipo (por ejemplo, el DNI de quien tenía código).
create function api.estudiante_documento_agregar(
  p_operation_id uuid,
  p_estudiante_id uuid,
  p_tipo text,
  p_numero text,
  p_motivo text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_numero text;
  v_motivo text;
  v_contenido jsonb;
  v_previo jsonb;
  v_documento uuid;
  v_resultado jsonb;
begin
  perform app.exigir_personal(array['ADMIN', 'AUXILIAR'], true);
  v_numero := app.normalizar_documento(p_tipo, p_numero);
  v_motivo := app.exigir_motivo(p_motivo);
  v_contenido := jsonb_build_object('estudiante_id', p_estudiante_id, 'tipo', p_tipo,
                                    'numero', v_numero, 'motivo', v_motivo);
  v_previo := app.idempotencia_iniciar(p_operation_id, 'estudiante.documento_agregar', v_contenido);
  if v_previo is not null then
    return v_previo;
  end if;

  perform app.estudiante_o_error(p_estudiante_id);
  if exists (select 1 from app.documento_estudiante
              where estudiante_id = p_estudiante_id and tipo = p_tipo and estado = 'VIGENTE') then
    perform app.lanzar('documento_tipo_vigente',
      'El estudiante ya tiene un documento vigente de ese tipo. Si está mal, corrígelo.', 409);
  end if;
  v_documento := app.insertar_documento(p_estudiante_id, p_tipo, v_numero, null);

  v_resultado := app.detalle_estudiante(p_estudiante_id);
  perform app.auditar('estudiante.documento_agregar', 'documento_estudiante', v_documento::text, null,
                      app.resumen_documento(v_documento), v_motivo);
  perform app.idempotencia_registrar(p_operation_id, 'estudiante.documento_agregar', v_contenido, v_resultado);
  return v_resultado;
end;
$$;

-- Corrige un documento vigente mal registrado: el anterior queda ANULADO en el
-- historial y el nuevo pasa a vigente. Si el número correcto pertenece a otro
-- estudiante, se rechaza: no se unen registros.
create function api.estudiante_documento_corregir(
  p_operation_id uuid,
  p_documento_id uuid,
  p_tipo text,
  p_numero text,
  p_motivo text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_numero text;
  v_motivo text;
  v_contenido jsonb;
  v_previo jsonb;
  v_estudiante_id uuid;
  v_anterior app.documento_estudiante;
  v_documento uuid;
  v_resultado jsonb;
begin
  perform app.exigir_personal(array['ADMIN', 'AUXILIAR'], true);
  v_numero := app.normalizar_documento(p_tipo, p_numero);
  v_motivo := app.exigir_motivo(p_motivo);
  v_contenido := jsonb_build_object('documento_id', p_documento_id, 'tipo', p_tipo,
                                    'numero', v_numero, 'motivo', v_motivo);
  v_previo := app.idempotencia_iniciar(p_operation_id, 'estudiante.documento_corregir', v_contenido);
  if v_previo is not null then
    return v_previo;
  end if;

  select estudiante_id into v_estudiante_id from app.documento_estudiante where id = p_documento_id;
  if not found then
    perform app.lanzar('documento_no_encontrado', 'No existe ese documento.', 404);
  end if;
  perform app.estudiante_o_error(v_estudiante_id);
  select * into v_anterior from app.documento_estudiante where id = p_documento_id for update;
  if v_anterior.estado <> 'VIGENTE' then
    perform app.lanzar('documento_no_vigente', 'Solo se corrige un documento vigente.', 409);
  end if;
  if v_anterior.tipo = p_tipo and v_anterior.numero = v_numero then
    perform app.lanzar('sin_cambios', 'El documento indicado es el mismo que ya está registrado.', 422);
  end if;
  if p_tipo <> v_anterior.tipo and exists (
       select 1 from app.documento_estudiante
        where estudiante_id = v_estudiante_id and tipo = p_tipo and estado = 'VIGENTE') then
    perform app.lanzar('documento_tipo_vigente',
      'El estudiante ya tiene un documento vigente de ese tipo. Corrige ese documento.', 409);
  end if;

  update app.documento_estudiante
     set estado = 'ANULADO', anulado_en = now(), motivo_anulacion = v_motivo,
         anulado_por = (select actor_id from app.actor_actual())
   where id = p_documento_id;
  v_documento := app.insertar_documento(v_estudiante_id, p_tipo, v_numero, p_documento_id);

  v_resultado := app.detalle_estudiante(v_estudiante_id);
  perform app.auditar('estudiante.documento_corregir', 'documento_estudiante', v_documento::text,
                      app.resumen_documento(p_documento_id), app.resumen_documento(v_documento), v_motivo);
  perform app.idempotencia_registrar(p_operation_id, 'estudiante.documento_corregir', v_contenido, v_resultado);
  return v_resultado;
end;
$$;

-- -----------------------------------------------------------------------------
-- Privilegios
-- -----------------------------------------------------------------------------
revoke all on function app.texto_busqueda(text) from public, anon, authenticated, service_role;
revoke all on function app.validar_fecha_nacimiento(date) from public, anon, authenticated, service_role;
revoke all on function app.estudiante_o_error(uuid) from public, anon, authenticated, service_role;
revoke all on function app.anio_para_asignar(app.aula, date) from public, anon, authenticated, service_role;
revoke all on function app.resumen_asignacion_estudiante(uuid) from public, anon, authenticated, service_role;
revoke all on function app.resumen_estudiante(uuid, boolean, date) from public, anon, authenticated, service_role;
revoke all on function app.resumen_documento(uuid) from public, anon, authenticated, service_role;
revoke all on function app.detalle_estudiante(uuid) from public, anon, authenticated, service_role;
revoke all on function app.insertar_documento(uuid, text, text, uuid) from public, anon, authenticated, service_role;
revoke all on function app.insertar_asignacion(uuid, app.aula, date, date, text, uuid, text, text) from public, anon, authenticated, service_role;

revoke all on function api.estudiante_registrar(uuid, text, text, date, text, text, uuid, date) from public, anon, authenticated, service_role;
revoke all on function api.estudiante_incorporar(uuid, uuid, uuid, date) from public, anon, authenticated, service_role;
revoke all on function api.estudiante_cambiar_aula(uuid, uuid, uuid, date, text) from public, anon, authenticated, service_role;
revoke all on function api.estudiante_terminar_asignacion(uuid, uuid, date, text, text) from public, anon, authenticated, service_role;
revoke all on function api.estudiante_corregir_datos(uuid, uuid, text, text, date, text) from public, anon, authenticated, service_role;
revoke all on function api.estudiante_documento_agregar(uuid, uuid, text, text, text) from public, anon, authenticated, service_role;
revoke all on function api.estudiante_documento_corregir(uuid, uuid, text, text, text) from public, anon, authenticated, service_role;

grant execute on function api.estudiante_registrar(uuid, text, text, date, text, text, uuid, date) to authenticated;
grant execute on function api.estudiante_incorporar(uuid, uuid, uuid, date) to authenticated;
grant execute on function api.estudiante_cambiar_aula(uuid, uuid, uuid, date, text) to authenticated;
grant execute on function api.estudiante_terminar_asignacion(uuid, uuid, date, text, text) to authenticated;
grant execute on function api.estudiante_corregir_datos(uuid, uuid, text, text, date, text) to authenticated;
grant execute on function api.estudiante_documento_agregar(uuid, uuid, text, text, text) to authenticated;
grant execute on function api.estudiante_documento_corregir(uuid, uuid, text, text, text) to authenticated;
