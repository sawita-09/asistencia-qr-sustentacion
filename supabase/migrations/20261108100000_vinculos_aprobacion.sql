-- =============================================================================
-- Vínculos de apoderados (E3, F11b): aprobar, rechazar, revocar y retirar
-- Requisitos: RF-APO-03, RF-APO-04, invariante 9 · Base Maestra §5, §11.5,
--             N-118, N-120 a N-131 · ADR-14
-- Qué hace:
--   - app.vinculo_apoderado: guarda quién aprobó, cuándo y cómo verificó al
--     apoderado (N-120) en columnas propias, para no perderlo si luego se revoca;
--     agrega el estado RETIRADO (N-122). Nadie aprueba ni resuelve lo suyo (N-118).
--   - api.vinculo_aprobar / _rechazar / _revocar (ADMIN y AUXILIAR): con
--     verificación o motivo; si dos resuelven a la vez gana el primero (N-128);
--     solo se aprueba con el estudiante en un aula vigente de un año no cerrado y
--     con el correo del apoderado confirmado (N-127).
--   - api.familia_retirar_vinculo: el apoderado retira lo suyo, sin motivo (N-122).
--   - api.vinculos_listar, api.vinculo_detalle, api.vinculos_contador y
--     api.estudiante_apoderados: bandeja, datos para decidir (N-124 a N-126),
--     contador del menú (N-125) y apoderados en la ficha (N-129).
--   - api.familia_resumen deja de mostrar el motivo (N-121).
-- Reversión:  la tabla está vacía en producción al aplicarse (el registro de
--             familias sigue cerrado, N-119). Las funciones nuevas se borran con
--             otra migración; familia_resumen vuelve a 20261107100100.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Modelo
-- -----------------------------------------------------------------------------
alter table app.vinculo_apoderado
  add column aprobado_por       uuid references app.cuenta (id) on delete restrict,
  add column aprobado_en        timestamptz,
  add column verificacion       text,
  add column verificacion_otro  text,
  drop constraint vinculo_estado_valido,
  drop constraint vinculo_resolucion_coherente,
  drop constraint vinculo_no_autoaprobado,
  add constraint vinculo_estado_valido check (estado in ('PENDIENTE', 'APROBADO', 'RECHAZADO', 'REVOCADO', 'RETIRADO')),
  add constraint vinculo_verificacion_valida check (
    (verificacion is null and verificacion_otro is null)
    or (verificacion in ('PRESENCIAL', 'LLAMADA', 'FICHA_MATRICULA') and verificacion_otro is null)
    or (verificacion = 'OTRO' and char_length(verificacion_otro) between 3 and 200 and verificacion_otro !~ '[[:cntrl:]]')),
  add constraint vinculo_resolucion_coherente check (
    case estado
      when 'PENDIENTE' then aprobado_por is null and aprobado_en is null and verificacion is null
                            and resuelto_por is null and resuelto_en is null and motivo is null
      when 'APROBADO' then aprobado_por is not null and aprobado_en is not null and verificacion is not null
                           and resuelto_por is not null and resuelto_en is not null and motivo is null
      when 'RECHAZADO' then aprobado_por is null and resuelto_por is not null and resuelto_en is not null
                            and motivo is not null
      when 'REVOCADO' then aprobado_por is not null and resuelto_por is not null and resuelto_en is not null
                           and motivo is not null
      -- Retirado por el propio apoderado (N-122): sin persona del personal ni motivo.
      when 'RETIRADO' then resuelto_por is null and resuelto_en is not null and motivo is null
    end),
  -- N-118: nadie aprueba ni resuelve su propia solicitud.
  add constraint vinculo_no_autoaprobado check (
    aprobado_por is distinct from apoderado_id and resuelto_por is distinct from apoderado_id);
comment on column app.vinculo_apoderado.verificacion is
  'Cómo confirmó quien aprobó que es el apoderado (N-120): PRESENCIAL, LLAMADA, FICHA_MATRICULA u OTRO.';
create index vinculo_apoderado_idx on app.vinculo_apoderado (apoderado_id);

-- -----------------------------------------------------------------------------
-- Ayudas
-- -----------------------------------------------------------------------------
-- Días hábiles (lunes a viernes) transcurridos entre dos fechas (N-124).
create function app.dias_habiles(p_desde date, p_hasta date)
returns integer
language sql
immutable
set search_path = ''
as $$
  select count(*)::integer
    from generate_series(p_desde + 1, p_hasta, interval '1 day') d
   where extract(isodow from d) < 6;
$$;

-- Aula vigente hoy del estudiante, en un año no cerrado (N-127).
create function app.aula_vigente_estudiante(p_estudiante_id uuid)
returns app.aula
language sql
stable
set search_path = ''
as $$
  select x.* from app.asignacion_estudiante s
    join app.aula x on x.id = s.aula_id
    join app.anio_escolar a on a.id = x.anio_id and a.estado <> 'CERRADO'
   where s.estudiante_id = p_estudiante_id and s.vigencia @> app.fecha_escolar()
   limit 1;
$$;

create function app.vinculo_o_error(p_id uuid)
returns app.vinculo_apoderado
language plpgsql
set search_path = ''
as $$
declare
  v app.vinculo_apoderado;
begin
  select * into v from app.vinculo_apoderado where id = p_id for update;
  if not found then
    perform app.lanzar('vinculo_no_encontrado', 'La solicitud no existe.', 404);
  end if;
  return v;
end;
$$;

-- Estado esperado (N-128) y regla de N-118 para el personal.
create function app.exigir_vinculo_resoluble(p_vinculo app.vinculo_apoderado, p_estados text[], p_actor_id uuid)
returns void
language plpgsql
set search_path = ''
as $$
begin
  if p_vinculo.apoderado_id = p_actor_id then
    perform app.lanzar('autoaprobacion', 'Es tu propia solicitud: debe resolverla otra persona.', 403);
  end if;
  if not (p_vinculo.estado = any (p_estados)) then
    perform app.lanzar('vinculo_ya_resuelto', 'Esta solicitud ya fue resuelta.', 409);
  end if;
end;
$$;

create function app.resumen_vinculo(p_id uuid)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object(
    'id', w.id, 'estado', w.estado, 'parentesco', w.parentesco, 'parentesco_otro', w.parentesco_otro,
    'grado', w.grado, 'seccion', w.seccion, 'identificado_con', w.identificado_con,
    'solicitado_en', w.solicitado_en, 'resuelto_en', w.resuelto_en,
    'resuelto_por', app.nombre_cuenta(w.resuelto_por), 'motivo', w.motivo,
    'aprobado_en', w.aprobado_en, 'aprobado_por', app.nombre_cuenta(w.aprobado_por),
    'verificacion', w.verificacion, 'verificacion_otro', w.verificacion_otro,
    'apoderado', jsonb_build_object('id', c.id, 'nombre', c.nombres || ' ' || c.apellidos),
    'estudiante', jsonb_build_object('id', e.id, 'codigo', e.codigo, 'apellidos', e.apellidos, 'nombres', e.nombres))
  from app.vinculo_apoderado w
  join app.cuenta c on c.id = w.apoderado_id
  join app.estudiante e on e.id = w.estudiante_id
  where w.id = p_id;
$$;

-- -----------------------------------------------------------------------------
-- Aprobar (N-120, N-127, N-128, N-118)
-- -----------------------------------------------------------------------------
create function api.vinculo_aprobar(p_operation_id uuid, p_vinculo_id uuid, p_verificacion text, p_verificacion_otro text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor app.cuenta;
  v app.vinculo_apoderado;
  v_otro text := nullif(pg_catalog.btrim(coalesce(p_verificacion_otro, '')), '');
  v_contenido jsonb;
  v_previo jsonb;
  v_resultado jsonb;
begin
  v_actor := app.exigir_personal(array['ADMIN', 'AUXILIAR'], true);
  if p_verificacion is null or p_verificacion not in ('PRESENCIAL', 'LLAMADA', 'FICHA_MATRICULA', 'OTRO') then
    perform app.lanzar('verificacion_requerida', 'Indica cómo confirmaste que es el apoderado.', 422);
  end if;
  if p_verificacion = 'OTRO' and (v_otro is null or pg_catalog.char_length(v_otro) not between 3 and 200) then
    perform app.lanzar('verificacion_requerida', 'Describe cómo lo confirmaste (entre 3 y 200 caracteres).', 422);
  end if;
  v_contenido := jsonb_build_object('vinculo_id', p_vinculo_id, 'verificacion', p_verificacion,
    'verificacion_otro', case when p_verificacion = 'OTRO' then v_otro end);
  v_previo := app.idempotencia_iniciar(p_operation_id, 'vinculo.aprobar', v_contenido);
  if v_previo is not null then
    return v_previo;
  end if;

  v := app.vinculo_o_error(p_vinculo_id);
  perform app.exigir_vinculo_resoluble(v, array['PENDIENTE'], v_actor.id);
  if (app.aula_vigente_estudiante(v.estudiante_id)).id is null then
    perform app.lanzar('estudiante_sin_aula',
      'El estudiante ya no tiene un aula vigente: no se puede aprobar. Rechaza la solicitud.', 409);
  end if;
  if not exists (select 1 from auth.users u where u.id = v.apoderado_id and u.email_confirmed_at is not null) then
    perform app.lanzar('correo_sin_confirmar',
      'El apoderado todavía no confirmó su correo. Podrás aprobarla cuando lo haga.', 409);
  end if;

  update app.vinculo_apoderado
     set estado = 'APROBADO', aprobado_por = v_actor.id, aprobado_en = clock_timestamp(),
         verificacion = p_verificacion, verificacion_otro = case when p_verificacion = 'OTRO' then v_otro end,
         resuelto_por = v_actor.id, resuelto_en = clock_timestamp()
   where id = p_vinculo_id;
  v_resultado := app.resumen_vinculo(p_vinculo_id);
  perform app.auditar('vinculo.aprobar', 'vinculo_apoderado', p_vinculo_id::text, null,
    jsonb_build_object('verificacion', p_verificacion, 'estudiante_id', v.estudiante_id, 'apoderado_id', v.apoderado_id));
  perform app.idempotencia_registrar(p_operation_id, 'vinculo.aprobar', v_contenido, v_resultado);
  return v_resultado;
end;
$$;

-- -----------------------------------------------------------------------------
-- Rechazar (pendiente) y revocar (aprobado), con motivo interno (N-121)
-- -----------------------------------------------------------------------------
create function app.cerrar_vinculo(
  p_operation_id uuid, p_vinculo_id uuid, p_motivo text, p_desde text, p_hasta text, p_comando text
)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_actor app.cuenta;
  v app.vinculo_apoderado;
  v_motivo text;
  v_contenido jsonb;
  v_previo jsonb;
  v_resultado jsonb;
begin
  v_actor := app.exigir_personal(array['ADMIN', 'AUXILIAR'], true);
  v_motivo := app.exigir_motivo(p_motivo);
  v_contenido := jsonb_build_object('vinculo_id', p_vinculo_id, 'motivo', v_motivo);
  v_previo := app.idempotencia_iniciar(p_operation_id, p_comando, v_contenido);
  if v_previo is not null then
    return v_previo;
  end if;
  v := app.vinculo_o_error(p_vinculo_id);
  perform app.exigir_vinculo_resoluble(v, array[p_desde], v_actor.id);
  update app.vinculo_apoderado
     set estado = p_hasta, motivo = v_motivo, resuelto_por = v_actor.id, resuelto_en = clock_timestamp()
   where id = p_vinculo_id;
  v_resultado := app.resumen_vinculo(p_vinculo_id);
  perform app.auditar(p_comando, 'vinculo_apoderado', p_vinculo_id::text, null,
    jsonb_build_object('estado', p_hasta, 'estudiante_id', v.estudiante_id, 'apoderado_id', v.apoderado_id), v_motivo);
  perform app.idempotencia_registrar(p_operation_id, p_comando, v_contenido, v_resultado);
  return v_resultado;
end;
$$;

create function api.vinculo_rechazar(p_operation_id uuid, p_vinculo_id uuid, p_motivo text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  return app.cerrar_vinculo(p_operation_id, p_vinculo_id, p_motivo, 'PENDIENTE', 'RECHAZADO', 'vinculo.rechazar');
end;
$$;

-- Invariante 9: el acceso se corta en la siguiente petición (cada consulta lo comprueba).
create function api.vinculo_revocar(p_operation_id uuid, p_vinculo_id uuid, p_motivo text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  return app.cerrar_vinculo(p_operation_id, p_vinculo_id, p_motivo, 'APROBADO', 'REVOCADO', 'vinculo.revocar');
end;
$$;

-- -----------------------------------------------------------------------------
-- El apoderado retira su solicitud o su vínculo (N-122)
-- -----------------------------------------------------------------------------
create function api.familia_retirar_vinculo(p_operation_id uuid, p_vinculo_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor app.cuenta;
  v app.vinculo_apoderado;
  v_contenido jsonb := jsonb_build_object('vinculo_id', p_vinculo_id);
  v_previo jsonb;
  v_resultado jsonb;
begin
  v_actor := app.exigir_cuenta(true);
  v_previo := app.idempotencia_iniciar(p_operation_id, 'familia.retirar_vinculo', v_contenido);
  if v_previo is not null then
    return v_previo;
  end if;
  v := app.vinculo_o_error(p_vinculo_id);
  if v.apoderado_id <> v_actor.id then
    perform app.lanzar('vinculo_no_encontrado', 'La solicitud no existe.', 404);
  end if;
  if v.estado not in ('PENDIENTE', 'APROBADO') then
    perform app.lanzar('vinculo_ya_resuelto', 'Esta solicitud ya fue resuelta.', 409);
  end if;
  update app.vinculo_apoderado set estado = 'RETIRADO', resuelto_por = null, resuelto_en = clock_timestamp()
   where id = p_vinculo_id;
  v_resultado := jsonb_build_object('id', p_vinculo_id, 'estado', 'RETIRADO');
  perform app.auditar('familia.retirar_vinculo', 'vinculo_apoderado', p_vinculo_id::text, null,
    jsonb_build_object('estado_anterior', v.estado));
  perform app.idempotencia_registrar(p_operation_id, 'familia.retirar_vinculo', v_contenido, v_resultado);
  return v_resultado;
end;
$$;

-- -----------------------------------------------------------------------------
-- Bandeja (N-124, N-125, N-131)
-- -----------------------------------------------------------------------------
create function api.vinculos_listar(
  p_estado text default 'PENDIENTE', p_busqueda text default null, p_limite integer default 50, p_desplazamiento integer default 0
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor app.cuenta;
  v_hoy date := app.fecha_escolar();
  v_busqueda text := nullif(pg_catalog.btrim(coalesce(p_busqueda, '')), '');
  v_limite integer := least(greatest(coalesce(p_limite, 50), 1), 100);
begin
  v_actor := app.exigir_personal(array['ADMIN', 'AUXILIAR'], false);
  if p_estado is not null and p_estado not in ('PENDIENTE', 'APROBADO', 'RECHAZADO', 'REVOCADO', 'RETIRADO') then
    perform app.lanzar('estado_invalido', 'El estado elegido no existe.', 422);
  end if;
  return (
    with filas as (
      select w.*, c.nombres || ' ' || c.apellidos as solicitante, e.codigo, e.apellidos as e_apellidos, e.nombres as e_nombres
        from app.vinculo_apoderado w
        join app.cuenta c on c.id = w.apoderado_id
        join app.estudiante e on e.id = w.estudiante_id
       where (p_estado is null or w.estado = p_estado)
         and (v_busqueda is null
              or app.texto_busqueda(c.nombres || ' ' || c.apellidos || ' ' || e.apellidos || ' ' || e.nombres || ' ' || e.codigo)
                 like '%' || app.texto_busqueda(v_busqueda) || '%')
    )
    select jsonb_build_object(
      'total', (select count(*) from filas),
      'pendientes', (select count(*) from app.vinculo_apoderado where estado = 'PENDIENTE'),
      'filas', coalesce((
        select jsonb_agg(jsonb_build_object(
                 'id', f.id, 'estado', f.estado, 'parentesco', f.parentesco, 'parentesco_otro', f.parentesco_otro,
                 'grado', f.grado, 'seccion', f.seccion, 'solicitado_en', f.solicitado_en, 'resuelto_en', f.resuelto_en,
                 'dias_habiles_espera', case when f.estado = 'PENDIENTE'
                                             then app.dias_habiles(app.fecha_escolar(f.solicitado_en), v_hoy) end,
                 'solicitante', f.solicitante,
                 'estudiante', jsonb_build_object('codigo', f.codigo, 'apellidos', f.e_apellidos, 'nombres', f.e_nombres),
                 'propia', f.apoderado_id = v_actor.id)
               order by case when p_estado = 'PENDIENTE' then f.solicitado_en end asc,
                        coalesce(f.resuelto_en, f.solicitado_en) desc, f.id)
          from (select * from filas
                 order by case when p_estado = 'PENDIENTE' then filas.solicitado_en end asc,
                          coalesce(filas.resuelto_en, filas.solicitado_en) desc, filas.id
                 limit v_limite offset greatest(coalesce(p_desplazamiento, 0), 0)) f), '[]'::jsonb)));
end;
$$;

create function api.vinculos_contador()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform app.exigir_personal(array['ADMIN', 'AUXILIAR'], false);
  return jsonb_build_object('pendientes', (select count(*) from app.vinculo_apoderado where estado = 'PENDIENTE'));
end;
$$;

-- -----------------------------------------------------------------------------
-- Datos para decidir (N-126, N-127, N-131)
-- -----------------------------------------------------------------------------
create function api.vinculo_detalle(p_vinculo_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor app.cuenta;
  v app.vinculo_apoderado;
  v_aula app.aula;
begin
  v_actor := app.exigir_personal(array['ADMIN', 'AUXILIAR'], false);
  select * into v from app.vinculo_apoderado where id = p_vinculo_id;
  if not found then
    perform app.lanzar('vinculo_no_encontrado', 'La solicitud no existe.', 404);
  end if;
  v_aula := app.aula_vigente_estudiante(v.estudiante_id);
  return app.resumen_vinculo(v.id) || jsonb_build_object(
    'propia', v.apoderado_id = v_actor.id,
    'acciones', jsonb_build_object(
      'aprobar', v.estado = 'PENDIENTE' and v.apoderado_id <> v_actor.id and v_aula.id is not null,
      'rechazar', v.estado = 'PENDIENTE' and v.apoderado_id <> v_actor.id,
      'revocar', v.estado = 'APROBADO' and v.apoderado_id <> v_actor.id),
    'solicitante', (select jsonb_build_object(
        'nombres', c.nombres, 'apellidos', c.apellidos, 'correo', u.email,
        'correo_confirmado', u.email_confirmed_at is not null,
        'tipo_documento', a.tipo_documento, 'numero_documento', a.numero_documento, 'telefono', a.telefono,
        'es_personal', c.tipo = 'PERSONAL')
      from app.cuenta c join app.apoderado a on a.cuenta_id = c.id left join auth.users u on u.id = c.id
      where c.id = v.apoderado_id),
    'estudiante_detalle', (select jsonb_build_object(
        'fecha_nacimiento', e.fecha_nacimiento,
        'documento', (select jsonb_build_object('tipo', d.tipo, 'numero', d.numero)
                        from app.documento_estudiante d where d.estudiante_id = e.id and d.estado = 'VIGENTE'
                       order by case d.tipo when 'DNI' then 1 when 'CE' then 2 when 'PASAPORTE' then 3 else 4 end limit 1),
        'aula_actual', case when v_aula.id is not null then app.nombre_aula(v_aula.grado, v_aula.seccion) end,
        -- N-127: cambió de aula desde que se pidió.
        'cambio_de_aula', v_aula.id is not null and (v_aula.grado <> v.grado or v_aula.seccion <> v.seccion))
      from app.estudiante e where e.id = v.estudiante_id),
    'otros_apoderados', coalesce((
      select jsonb_agg(jsonb_build_object('nombre', c.nombres || ' ' || c.apellidos, 'parentesco', o.parentesco,
                                          'parentesco_otro', o.parentesco_otro, 'estado', o.estado)
             order by o.solicitado_en)
        from app.vinculo_apoderado o join app.cuenta c on c.id = o.apoderado_id
       where o.estudiante_id = v.estudiante_id and o.id <> v.id and o.estado in ('PENDIENTE', 'APROBADO')), '[]'::jsonb),
    'otras_solicitudes', coalesce((
      select jsonb_agg(jsonb_build_object('estudiante', e.apellidos || ', ' || e.nombres, 'codigo', e.codigo,
                                          'estado', o.estado, 'solicitado_en', o.solicitado_en)
             order by o.solicitado_en)
        from app.vinculo_apoderado o join app.estudiante e on e.id = o.estudiante_id
       where o.apoderado_id = v.apoderado_id and o.id <> v.id), '[]'::jsonb),
    -- N-123: antecedentes de la misma persona con el mismo estudiante.
    'antecedentes', coalesce((
      select jsonb_agg(jsonb_build_object('estado', o.estado, 'resuelto_en', o.resuelto_en, 'motivo', o.motivo)
             order by o.resuelto_en)
        from app.vinculo_apoderado o
       where o.apoderado_id = v.apoderado_id and o.estudiante_id = v.estudiante_id and o.id <> v.id
         and o.estado in ('RECHAZADO', 'REVOCADO', 'RETIRADO')), '[]'::jsonb));
end;
$$;

-- -----------------------------------------------------------------------------
-- Apoderados en la ficha del estudiante (N-129)
-- -----------------------------------------------------------------------------
create function api.estudiante_apoderados(p_estudiante_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor app.cuenta;
begin
  v_actor := app.exigir_personal(array['ADMIN', 'AUXILIAR'], false);
  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'id', w.id, 'estado', w.estado, 'parentesco', w.parentesco, 'parentesco_otro', w.parentesco_otro,
             'nombre', c.nombres || ' ' || c.apellidos, 'telefono', a.telefono,
             'solicitado_en', w.solicitado_en, 'aprobado_en', w.aprobado_en,
             'puede_revocar', w.estado = 'APROBADO' and w.apoderado_id <> v_actor.id)
           order by w.estado, w.solicitado_en)
      from app.vinculo_apoderado w
      join app.cuenta c on c.id = w.apoderado_id
      join app.apoderado a on a.cuenta_id = w.apoderado_id
     where w.estudiante_id = p_estudiante_id and w.estado in ('PENDIENTE', 'APROBADO')), '[]'::jsonb);
end;
$$;

-- -----------------------------------------------------------------------------
-- «Mi familia» sin el motivo interno (N-121)
-- -----------------------------------------------------------------------------
create or replace function api.familia_resumen()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor app.cuenta;
begin
  v_actor := app.exigir_cuenta(false);
  return jsonb_build_object(
    'apoderado', (select jsonb_build_object('tipo_documento', a.tipo_documento, 'numero_documento', a.numero_documento,
                    'telefono', a.telefono, 'privacidad_version', a.privacidad_version)
                    from app.apoderado a where a.cuenta_id = v_actor.id),
    'solicitudes', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', w.id, 'grado', w.grado, 'seccion', w.seccion, 'parentesco', w.parentesco,
               'parentesco_otro', w.parentesco_otro, 'estado', w.estado,
               'solicitado_en', w.solicitado_en, 'resuelto_en', w.resuelto_en,
               -- N-114: el nombre del estudiante solo con el vínculo aprobado.
               'estudiante', case when w.estado = 'APROBADO' then jsonb_build_object(
                 'id', e.id, 'codigo', e.codigo, 'apellidos', e.apellidos, 'nombres', e.nombres) end)
             order by w.solicitado_en desc)
        from app.vinculo_apoderado w join app.estudiante e on e.id = w.estudiante_id
       where w.apoderado_id = v_actor.id), '[]'::jsonb));
end;
$$;

-- -----------------------------------------------------------------------------
-- Privilegios
-- -----------------------------------------------------------------------------
revoke all on function app.dias_habiles(date, date) from public, anon, authenticated, service_role;
revoke all on function app.aula_vigente_estudiante(uuid) from public, anon, authenticated, service_role;
revoke all on function app.vinculo_o_error(uuid) from public, anon, authenticated, service_role;
revoke all on function app.exigir_vinculo_resoluble(app.vinculo_apoderado, text[], uuid) from public, anon, authenticated, service_role;
revoke all on function app.resumen_vinculo(uuid) from public, anon, authenticated, service_role;
revoke all on function app.cerrar_vinculo(uuid, uuid, text, text, text, text) from public, anon, authenticated, service_role;
revoke all on function api.vinculo_aprobar(uuid, uuid, text, text) from public, anon, authenticated, service_role;
revoke all on function api.vinculo_rechazar(uuid, uuid, text) from public, anon, authenticated, service_role;
revoke all on function api.vinculo_revocar(uuid, uuid, text) from public, anon, authenticated, service_role;
revoke all on function api.familia_retirar_vinculo(uuid, uuid) from public, anon, authenticated, service_role;
revoke all on function api.vinculos_listar(text, text, integer, integer) from public, anon, authenticated, service_role;
revoke all on function api.vinculos_contador() from public, anon, authenticated, service_role;
revoke all on function api.vinculo_detalle(uuid) from public, anon, authenticated, service_role;
revoke all on function api.estudiante_apoderados(uuid) from public, anon, authenticated, service_role;

grant execute on function api.vinculo_aprobar(uuid, uuid, text, text) to authenticated;
grant execute on function api.vinculo_rechazar(uuid, uuid, text) to authenticated;
grant execute on function api.vinculo_revocar(uuid, uuid, text) to authenticated;
grant execute on function api.familia_retirar_vinculo(uuid, uuid) to authenticated;
grant execute on function api.vinculos_listar(text, text, integer, integer) to authenticated;
grant execute on function api.vinculos_contador() to authenticated;
grant execute on function api.vinculo_detalle(uuid) to authenticated;
grant execute on function api.estudiante_apoderados(uuid) to authenticated;
