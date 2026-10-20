-- =============================================================================
-- Importación de nóminas PDF
-- Requisitos: RF-IMP-01, 02, 04, 05, 06, 07, 11 · RF-EST-08 · Base Maestra §6.4,
--             §10 (lote_importacion, lote_fila) · N-16, N-19, N-20 · ADR-03, ADR-07
-- Qué hace:   la API lee el PDF (no lo guarda) y envía a la base el encabezado,
--             el Resumen y las filas leídas. La base es la autoridad:
--               - api.importacion_previsualizar: valida el encabezado contra la
--                 institución y el aula (RF-IMP-02) y clasifica cada fila
--                 (VALIDA para registrar o incorporar, DUPLICADA, EN_CONFLICTO,
--                 RECHAZADA). No escribe nada.
--               - api.importacion_confirmar: con las filas elegidas y su fecha
--                 efectiva, revalida TODO y aplica completo o nada; guarda el lote
--                 (huella del archivo, resumen) y el resultado por fila sin copiar
--                 datos personales (solo referencias al estudiante). Idempotente.
--             Duplicados solo por documento, nunca por nombre (RF-IMP-06). Un
--             documento ya registrado con otro nombre o fecha de nacimiento queda
--             EN_CONFLICTO (N-20): no se une ni se corrige solo.
-- Reversión:  estructura nueva. La compensación de un lote equivocado es C2
--             (RF-IMP-09).
-- =============================================================================

create table app.lote_importacion (
  id              uuid primary key default gen_random_uuid(),
  operation_id    uuid not null unique,
  aula_id         uuid not null references app.aula (id) on delete restrict,
  anio_id         uuid not null references app.anio_escolar (id) on delete restrict,
  huella_archivo  text not null,
  encabezado      jsonb not null,
  resumen         jsonb not null,
  autor           uuid not null,
  creado_en       timestamptz not null default now(),
  constraint lote_importacion_huella_formato check (huella_archivo ~ '^[0-9a-f]{64}$')
);
comment on table app.lote_importacion is
  'Lote de una nómina importada (RF-IMP-05). Guarda la huella SHA-256 del PDF, nunca el PDF. '
  'encabezado: solo datos institucionales; resumen: conteos.';
alter table app.lote_importacion enable row level security;

create table app.lote_fila (
  lote_id         uuid not null references app.lote_importacion (id) on delete restrict,
  orden           integer not null,
  resultado       text not null,
  clasificacion   text not null,
  motivo          text,
  estudiante_id   uuid references app.estudiante (id) on delete restrict,
  asignacion_id   uuid references app.asignacion_estudiante (id) on delete restrict,
  fecha_efectiva  date,
  primary key (lote_id, orden),
  constraint lote_fila_resultado_valido check (resultado in ('REGISTRADA', 'INCORPORADA', 'OMITIDA')),
  constraint lote_fila_clasificacion_valida check (clasificacion in ('VALIDA', 'DUPLICADA', 'EN_CONFLICTO', 'RECHAZADA')),
  constraint lote_fila_aplicada_completa check (
    resultado = 'OMITIDA' or (estudiante_id is not null and asignacion_id is not null and fecha_efectiva is not null))
);
comment on table app.lote_fila is
  'Resultado por fila de un lote. Sin nombres ni documentos: solo la referencia al estudiante.';
alter table app.lote_fila enable row level security;
create index lote_fila_estudiante_idx on app.lote_fila (estudiante_id);

-- -----------------------------------------------------------------------------
-- Encabezado de la nómina contra la institución y el aula (RF-IMP-02)
-- -----------------------------------------------------------------------------
create function app.validar_encabezado_nomina(p_aula app.aula, p_anio app.anio_escolar, p_encabezado jsonb)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_institucion app.institucion;
  v_diferencias text[] := array[]::text[];
begin
  select * into v_institucion from app.institucion limit 1;
  if coalesce(p_encabezado ->> 'numero_ie', '') <> v_institucion.numero_ie
     or coalesce(p_encabezado ->> 'codigo_modular', '')
        <> pg_catalog.regexp_replace(pg_catalog.split_part(v_institucion.codigo_modular, '-', 1), '\D', '', 'g') then
    v_diferencias := array_append(v_diferencias, 'la institución (número o código modular)');
  end if;
  if coalesce(p_encabezado ->> 'nivel', '') <> 'SEC' then
    v_diferencias := array_append(v_diferencias, 'el nivel (debe ser secundaria)');
  end if;
  if coalesce(p_encabezado ->> 'anio', '') <> p_anio.anio::text then
    v_diferencias := array_append(v_diferencias, format('el año (la nómina es de %s y el aula, de %s)',
                                             coalesce(p_encabezado ->> 'anio', '?'), p_anio.anio));
  end if;
  if coalesce(p_encabezado ->> 'grado', '') <> p_aula.grado::text
     or pg_catalog.upper(coalesce(p_encabezado ->> 'seccion', '')) <> p_aula.seccion then
    v_diferencias := array_append(v_diferencias, format('el grado y la sección (la nómina es de %s.º %s y elegiste %s)',
      coalesce(p_encabezado ->> 'grado', '?'), coalesce(p_encabezado ->> 'seccion', '?'),
      app.nombre_aula(p_aula.grado, p_aula.seccion)));
  end if;
  if cardinality(v_diferencias) > 0 then
    perform app.lanzar('nomina_no_corresponde',
      'La nómina no corresponde al aula elegida: no coincide ' || array_to_string(v_diferencias, '; ') || '.', 422);
  end if;
end;
$$;

-- -----------------------------------------------------------------------------
-- Clasificación de una fila (RF-IMP-04, RF-IMP-06)
-- Devuelve {orden, clasificacion, accion, motivo, mensaje, estudiante, datos}.
-- accion: REGISTRAR (documento nuevo) o INCORPORAR (estudiante existente sin
-- aula en ese periodo); solo en filas VALIDA.
-- -----------------------------------------------------------------------------
create function app.clasificar_fila_nomina(p_aula app.aula, p_anio app.anio_escolar, p_fila jsonb, p_fecha date)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_tipo text := p_fila ->> 'tipo_documento';
  v_numero text;
  v_apellidos text;
  v_nombres text;
  v_nacimiento date;
  v_estudiante app.estudiante;
  v_otra app.asignacion_estudiante;
  v_base jsonb;
  v_motivo text;
  v_mensaje text;
begin
  v_base := jsonb_build_object('orden', (p_fila ->> 'orden')::integer,
    'datos', jsonb_build_object('apellidos', p_fila ->> 'apellidos', 'nombres', p_fila ->> 'nombres',
      'tipo_documento', v_tipo, 'numero_documento', p_fila ->> 'numero_documento',
      'fecha_nacimiento', p_fila ->> 'fecha_nacimiento', 'situacion', p_fila ->> 'situacion'),
    'repetida_en', coalesce(p_fila -> 'repetida_en', '[]'::jsonb));

  -- Rechazos de forma: la lectura falló o los datos no pasan las mismas validaciones del registro.
  if jsonb_array_length(coalesce(p_fila -> 'problemas', '[]'::jsonb)) > 0 then
    v_motivo := 'lectura_incompleta';
    v_mensaje := 'No se pudo leer la fila completa del PDF. Regístralo a mano.';
  elsif p_fecha is null or p_fecha < p_anio.inicio or p_fecha > p_anio.fin then
    v_motivo := 'fecha_fuera_del_anio';
    v_mensaje := 'La fecha efectiva debe estar dentro del año escolar del aula.';
  else
    begin
      v_numero := app.normalizar_documento(v_tipo, p_fila ->> 'numero_documento');
      v_apellidos := app.normalizar_nombre(p_fila ->> 'apellidos');
      v_nombres := app.normalizar_nombre(p_fila ->> 'nombres');
      v_nacimiento := app.validar_fecha_nacimiento((p_fila ->> 'fecha_nacimiento')::date);
    exception when others then
      v_motivo := 'datos_invalidos';
      v_mensaje := 'La fila tiene un documento, nombre o fecha de nacimiento no válido.';
    end;
  end if;
  if v_motivo is not null then
    return v_base || jsonb_build_object('clasificacion', 'RECHAZADA', 'accion', null,
                                        'motivo', v_motivo, 'mensaje', v_mensaje, 'estudiante', null);
  end if;

  select e.* into v_estudiante
    from app.documento_estudiante d join app.estudiante e on e.id = d.estudiante_id
   where d.tipo = v_tipo and d.numero = v_numero and d.estado = 'VIGENTE';
  if not found then
    return v_base || jsonb_build_object('clasificacion', 'VALIDA', 'accion', 'REGISTRAR',
      'motivo', null, 'mensaje', null, 'estudiante', null);
  end if;

  v_base := v_base || jsonb_build_object('estudiante',
    jsonb_build_object('id', v_estudiante.id, 'codigo', v_estudiante.codigo));
  if app.texto_busqueda(v_estudiante.apellidos) <> app.texto_busqueda(v_apellidos)
     or app.texto_busqueda(v_estudiante.nombres) <> app.texto_busqueda(v_nombres)
     or v_estudiante.fecha_nacimiento <> v_nacimiento then
    return v_base || jsonb_build_object('clasificacion', 'EN_CONFLICTO', 'accion', null,
      'motivo', 'documento_con_otros_datos',
      'mensaje', format('El documento ya está registrado (%s) con otro nombre o fecha de nacimiento. Revísalo antes: el sistema no une registros.', v_estudiante.codigo));
  end if;

  select * into v_otra from app.asignacion_estudiante
   where estudiante_id = v_estudiante.id and vigencia && daterange(p_fecha, p_anio.fin + 1, '[)')
   order by lower(vigencia) limit 1;
  if found and v_otra.aula_id = p_aula.id then
    return v_base || jsonb_build_object('clasificacion', 'DUPLICADA', 'accion', null,
      'motivo', 'ya_en_el_aula', 'mensaje', format('%s ya está en esta aula.', v_estudiante.codigo));
  elsif found then
    return v_base || jsonb_build_object('clasificacion', 'EN_CONFLICTO', 'accion', null,
      'motivo', 'en_otra_aula',
      'mensaje', format('%s ya tiene otra aula en esas fechas. El cambio de aula se hace desde su ficha.', v_estudiante.codigo));
  end if;
  return v_base || jsonb_build_object('clasificacion', 'VALIDA', 'accion', 'INCORPORAR',
    'motivo', null, 'mensaje', format('Ya está registrado como %s: se incorpora al aula con su mismo ID.', v_estudiante.codigo));
end;
$$;

-- Prepara la importación: autoriza, valida el encabezado y el tamaño. Devuelve
-- el aula; el aula y su año quedan bloqueados hasta el final de la transacción.
create function app.preparar_importacion(p_aula_id uuid, p_encabezado jsonb, p_filas jsonb, p_actividad boolean)
returns app.aula
language plpgsql
set search_path = ''
as $$
declare
  v_aula app.aula;
  v_anio app.anio_escolar;
begin
  perform app.exigir_personal(array['ADMIN', 'AUXILIAR'], p_actividad);
  if p_aula_id is null then
    perform app.lanzar('aula_requerida', 'Indica el aula.', 422);
  end if;
  if p_filas is null or jsonb_typeof(p_filas) <> 'array' or jsonb_array_length(p_filas) > 1000 then
    perform app.lanzar('filas_invalidas', 'La nómina debe tener entre 1 y 1.000 filas.', 422);
  end if;
  v_aula := app.aula_o_error(p_aula_id);
  if v_aula.estado <> 'ACTIVA' then
    perform app.lanzar('aula_inhabilitada', 'El aula está inhabilitada.', 409);
  end if;
  v_anio := app.anio_o_error(v_aula.anio_id);
  perform app.exigir_anio_modificable(v_anio);
  perform app.validar_encabezado_nomina(v_aula, v_anio, p_encabezado);
  return v_aula;
end;
$$;

-- Fecha efectiva propuesta: el inicio del periodo lectivo de la nómina, dentro del año (RF-IMP-04).
create function app.fecha_propuesta_nomina(p_anio app.anio_escolar, p_encabezado jsonb)
returns date
language sql
stable
set search_path = ''
as $$
  select least(greatest(coalesce(nullif(p_encabezado ->> 'inicio', '')::date, p_anio.inicio), p_anio.inicio), p_anio.fin);
$$;

-- -----------------------------------------------------------------------------
-- Vista previa (sin escrituras)
-- -----------------------------------------------------------------------------
create function api.importacion_previsualizar(p_aula_id uuid, p_encabezado jsonb, p_filas jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_aula app.aula;
  v_anio app.anio_escolar;
  v_fecha date;
  v_filas jsonb;
  v_vistos text[] := array[]::text[];
  v_fila jsonb;
  v_clasificada jsonb;
  v_clave text;
begin
  v_aula := app.preparar_importacion(p_aula_id, p_encabezado, p_filas, false);
  v_anio := app.anio_o_error(v_aula.anio_id);
  v_fecha := app.fecha_propuesta_nomina(v_anio, p_encabezado);
  v_filas := '[]'::jsonb;
  for v_fila in select value from jsonb_array_elements(p_filas) order by (value ->> 'orden')::integer loop
    v_clasificada := app.clasificar_fila_nomina(v_aula, v_anio, v_fila, v_fecha);
    v_clave := (v_fila ->> 'tipo_documento') || ':' || (v_fila ->> 'numero_documento');
    if v_clasificada ->> 'clasificacion' = 'VALIDA' and v_clave = any (v_vistos) then
      v_clasificada := v_clasificada || jsonb_build_object('clasificacion', 'RECHAZADA', 'accion', null,
        'motivo', 'repetida_en_la_nomina', 'mensaje', 'El documento aparece dos veces en la nómina.');
    end if;
    v_vistos := v_vistos || v_clave;
    v_filas := v_filas || v_clasificada;
  end loop;

  return jsonb_build_object(
    'aula', app.resumen_aula(v_aula.id),
    'fecha_propuesta', v_fecha,
    'filas', v_filas,
    'conteos', (select jsonb_object_agg(c, n) from (
                  select f ->> 'clasificacion' as c, count(*) as n
                    from jsonb_array_elements(v_filas) f group by 1) x));
end;
$$;

-- -----------------------------------------------------------------------------
-- Confirmación: revalida todo y aplica completo o nada (RF-IMP-05)
-- p_seleccion: [{orden, fecha_efectiva}] de las filas que el usuario confirmó.
-- -----------------------------------------------------------------------------
create function api.importacion_confirmar(
  p_operation_id uuid,
  p_aula_id uuid,
  p_huella text,
  p_encabezado jsonb,
  p_resumen jsonb,
  p_filas jsonb,
  p_seleccion jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor app.cuenta;
  v_aula app.aula;
  v_anio app.anio_escolar;
  v_contenido jsonb;
  v_previo jsonb;
  v_lote uuid;
  v_fila jsonb;
  v_elegida jsonb;
  v_clasificada jsonb;
  v_fecha date;
  v_estudiante uuid;
  v_asignacion uuid;
  v_caso uuid;
  v_vistos text[] := array[]::text[];
  v_clave text;
  v_resultados jsonb := '[]'::jsonb;
  v_registradas integer := 0;
  v_incorporadas integer := 0;
  v_casos integer := 0;
  v_resumen jsonb;
  v_resultado jsonb;
begin
  v_actor := app.exigir_personal(array['ADMIN', 'AUXILIAR'], true);
  if p_huella is null or p_huella !~ '^[0-9a-f]{64}$' then
    perform app.lanzar('huella_invalida', 'Falta la huella del archivo.', 422);
  end if;
  if p_seleccion is null or jsonb_typeof(p_seleccion) <> 'array' or jsonb_array_length(p_seleccion) = 0 then
    perform app.lanzar('sin_filas', 'Elige al menos una fila válida para importar.', 422);
  end if;
  v_contenido := jsonb_build_object('aula_id', p_aula_id, 'huella', p_huella, 'seleccion', p_seleccion);
  v_previo := app.idempotencia_iniciar(p_operation_id, 'importacion.confirmar', v_contenido);
  if v_previo is not null then
    return v_previo;
  end if;

  v_aula := app.preparar_importacion(p_aula_id, p_encabezado, p_filas, true);
  v_anio := app.anio_o_error(v_aula.anio_id);
  if exists (select 1 from jsonb_array_elements(p_seleccion) s
              where not exists (select 1 from jsonb_array_elements(p_filas) f
                                 where (f ->> 'orden') = (s ->> 'orden'))) then
    perform app.lanzar('fila_inexistente', 'Una fila elegida no está en la nómina.', 422);
  end if;

  insert into app.lote_importacion (operation_id, aula_id, anio_id, huella_archivo, encabezado, resumen, autor)
  values (p_operation_id, v_aula.id, v_anio.id, p_huella,
          jsonb_build_object('anio', p_encabezado ->> 'anio', 'grado', p_encabezado ->> 'grado',
                             'seccion', p_encabezado ->> 'seccion', 'inicio', p_encabezado ->> 'inicio',
                             'fin', p_encabezado ->> 'fin'),
          '{}'::jsonb, v_actor.id)
  returning id into v_lote;

  for v_fila in select value from jsonb_array_elements(p_filas) order by (value ->> 'orden')::integer loop
    -- NULL si el usuario no eligió esta fila.
    v_elegida := (select value from jsonb_array_elements(p_seleccion)
                   where value ->> 'orden' = v_fila ->> 'orden' limit 1);
    v_fecha := case when v_elegida is not null then (v_elegida ->> 'fecha_efectiva')::date
                    else app.fecha_propuesta_nomina(v_anio, p_encabezado) end;
    v_clasificada := app.clasificar_fila_nomina(v_aula, v_anio, v_fila, v_fecha);
    v_clave := (v_fila ->> 'tipo_documento') || ':' || (v_fila ->> 'numero_documento');
    if v_clasificada ->> 'clasificacion' = 'VALIDA' and v_clave = any (v_vistos) then
      v_clasificada := v_clasificada || jsonb_build_object('clasificacion', 'RECHAZADA', 'accion', null,
        'motivo', 'repetida_en_la_nomina');
    end if;
    v_vistos := v_vistos || v_clave;

    if v_elegida is null then
      insert into app.lote_fila (lote_id, orden, resultado, clasificacion, motivo, estudiante_id)
      values (v_lote, (v_fila ->> 'orden')::integer, 'OMITIDA', v_clasificada ->> 'clasificacion',
              coalesce(v_clasificada ->> 'motivo', 'no_elegida'),
              (v_clasificada -> 'estudiante' ->> 'id')::uuid);
      v_resultados := v_resultados || jsonb_build_object('orden', (v_fila ->> 'orden')::integer,
        'resultado', 'OMITIDA', 'clasificacion', v_clasificada ->> 'clasificacion');
      continue;
    end if;

    -- Se revalida: si una fila elegida dejó de ser válida, no se aplica nada.
    if v_clasificada ->> 'clasificacion' <> 'VALIDA' then
      perform app.lanzar('importacion_cambio',
        format('La fila %s ya no se puede importar (%s). Vuelve a cargar la vista previa.',
               v_fila ->> 'orden', coalesce(v_clasificada ->> 'mensaje', v_clasificada ->> 'motivo')), 409);
    end if;

    if v_clasificada ->> 'accion' = 'REGISTRAR' then
      insert into app.estudiante (apellidos, nombres, fecha_nacimiento, creado_por)
      values (app.normalizar_nombre(v_fila ->> 'apellidos'), app.normalizar_nombre(v_fila ->> 'nombres'),
              (v_fila ->> 'fecha_nacimiento')::date, v_actor.id)
      returning id into v_estudiante;
      perform app.insertar_documento(v_estudiante, v_fila ->> 'tipo_documento',
        app.normalizar_documento(v_fila ->> 'tipo_documento', v_fila ->> 'numero_documento'), null);
      v_registradas := v_registradas + 1;
    else
      v_estudiante := (v_clasificada -> 'estudiante' ->> 'id')::uuid;
      perform app.estudiante_o_error(v_estudiante);
      v_incorporadas := v_incorporadas + 1;
    end if;
    v_asignacion := app.insertar_asignacion(v_estudiante, v_aula, v_fecha, v_anio.fin + 1, 'IMPORTACION');
    v_caso := app.revisar_incorporacion(v_asignacion);
    if v_caso is not null then
      v_casos := v_casos + 1;
    end if;

    insert into app.lote_fila (lote_id, orden, resultado, clasificacion, estudiante_id, asignacion_id, fecha_efectiva)
    values (v_lote, (v_fila ->> 'orden')::integer,
            case when v_clasificada ->> 'accion' = 'REGISTRAR' then 'REGISTRADA' else 'INCORPORADA' end,
            'VALIDA', v_estudiante, v_asignacion, v_fecha);
    v_resultados := v_resultados || jsonb_build_object('orden', (v_fila ->> 'orden')::integer,
      'resultado', case when v_clasificada ->> 'accion' = 'REGISTRAR' then 'REGISTRADA' else 'INCORPORADA' end,
      'clasificacion', 'VALIDA',
      'estudiante', (select jsonb_build_object('id', e.id, 'codigo', e.codigo, 'apellidos', e.apellidos, 'nombres', e.nombres)
                       from app.estudiante e where e.id = v_estudiante),
      'caso_revision_id', v_caso);
  end loop;

  v_resumen := jsonb_build_object(
    'filas', jsonb_array_length(p_filas),
    'total_nomina', (p_resumen ->> 'total')::integer,
    'hombres', (p_resumen ->> 'hombres')::integer,
    'mujeres', (p_resumen ->> 'mujeres')::integer,
    'repetidas', coalesce((p_resumen ->> 'repetidas')::integer, 0),
    'registradas', v_registradas,
    'incorporadas', v_incorporadas,
    'omitidas', jsonb_array_length(p_filas) - v_registradas - v_incorporadas,
    'casos_revision', v_casos);
  update app.lote_importacion set resumen = v_resumen where id = v_lote;

  v_resultado := jsonb_build_object('lote_id', v_lote, 'aula', app.resumen_aula(v_aula.id),
                                    'resumen', v_resumen, 'filas', v_resultados);
  perform app.auditar('importacion.confirmar', 'lote_importacion', v_lote::text, null,
    jsonb_build_object('aula_id', v_aula.id, 'huella', p_huella, 'resumen', v_resumen,
      'estudiantes', (select coalesce(jsonb_agg(jsonb_build_object('orden', orden, 'resultado', resultado,
                                                                    'estudiante_id', estudiante_id)
                                                order by orden), '[]'::jsonb)
                        from app.lote_fila where lote_id = v_lote and resultado <> 'OMITIDA')));
  perform app.idempotencia_registrar(p_operation_id, 'importacion.confirmar', v_contenido, v_resultado);
  return v_resultado;
end;
$$;

-- -----------------------------------------------------------------------------
-- Privilegios
-- -----------------------------------------------------------------------------
revoke all on table app.lote_importacion from public, anon, authenticated, service_role;
revoke all on table app.lote_fila from public, anon, authenticated, service_role;
revoke all on function app.validar_encabezado_nomina(app.aula, app.anio_escolar, jsonb) from public, anon, authenticated, service_role;
revoke all on function app.clasificar_fila_nomina(app.aula, app.anio_escolar, jsonb, date) from public, anon, authenticated, service_role;
revoke all on function app.preparar_importacion(uuid, jsonb, jsonb, boolean) from public, anon, authenticated, service_role;
revoke all on function app.fecha_propuesta_nomina(app.anio_escolar, jsonb) from public, anon, authenticated, service_role;
revoke all on function api.importacion_previsualizar(uuid, jsonb, jsonb) from public, anon, authenticated, service_role;
revoke all on function api.importacion_confirmar(uuid, uuid, text, jsonb, jsonb, jsonb, jsonb) from public, anon, authenticated, service_role;
grant execute on function api.importacion_previsualizar(uuid, jsonb, jsonb) to authenticated;
grant execute on function api.importacion_confirmar(uuid, uuid, text, jsonb, jsonb, jsonb, jsonb) to authenticated;
