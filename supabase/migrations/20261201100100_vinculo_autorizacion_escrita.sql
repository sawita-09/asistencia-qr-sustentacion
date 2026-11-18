-- =============================================================================
-- Autorización escrita para vincular a quien no es padre, madre ni tutor (N-223)
-- Requisitos: Base Maestra §11 · N-223 (precisa N-120 y N-111) · N-115 · Ley N.º 29733
-- Qué hace:   - app.vinculo_apoderado.autorizacion_escrita: constancia de que quien
--               aprobó recibió la autorización escrita del padre, la madre o el
--               tutor legal.
--             - app.parentesco_requiere_autorizacion: ABUELO, TIO, HERMANO_MAYOR y
--               OTRO la requieren.
--             - api.vinculo_aprobar gana p_autorizacion_escrita (por defecto false):
--               sin ella no se aprueba a esos parentescos. La firma anterior de
--               cuatro parámetros sigue funcionando para madre, padre y tutor.
--             - app.resumen_vinculo expone autorizacion_escrita y
--               requiere_autorizacion.
--             Los vínculos ya aprobados no cambian.
-- Reversión:  volver a crear api.vinculo_aprobar y app.resumen_vinculo como en
--             20261125100000 y 20261108100000; `drop function
--             app.parentesco_requiere_autorizacion`; la columna puede quedar.
-- =============================================================================
alter table app.vinculo_apoderado
  add column autorizacion_escrita boolean not null default false;
comment on column app.vinculo_apoderado.autorizacion_escrita is
  'Quien aprobó dejó constancia de la autorización escrita del padre, la madre o el tutor legal (N-223).';

create function app.parentesco_requiere_autorizacion(p_parentesco text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select p_parentesco is not null and p_parentesco not in ('MADRE', 'PADRE', 'TUTOR_LEGAL');
$$;
comment on function app.parentesco_requiere_autorizacion(text) is
  'Quien no es padre, madre ni tutor legal necesita la autorización escrita de uno de ellos (N-223).';

create or replace function app.resumen_vinculo(p_id uuid)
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
    'autorizacion_escrita', w.autorizacion_escrita,
    'requiere_autorizacion', app.parentesco_requiere_autorizacion(w.parentesco),
    'apoderado', jsonb_build_object('id', c.id, 'nombre', c.nombres || ' ' || c.apellidos),
    'estudiante', jsonb_build_object('id', e.id, 'codigo', e.codigo, 'apellidos', e.apellidos, 'nombres', e.nombres))
  from app.vinculo_apoderado w
  join app.cuenta c on c.id = w.apoderado_id
  join app.estudiante e on e.id = w.estudiante_id
  where w.id = p_id;
$$;

drop function api.vinculo_aprobar(uuid, uuid, text, text);
create function api.vinculo_aprobar(
  p_operation_id uuid, p_vinculo_id uuid, p_verificacion text, p_verificacion_otro text default null,
  p_autorizacion_escrita boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor app.cuenta;
  v app.vinculo_apoderado;
  v_otro text := nullif(pg_catalog.btrim(coalesce(p_verificacion_otro, '')), '');
  v_autorizacion boolean := coalesce(p_autorizacion_escrita, false);
  v_contenido jsonb;
  v_previo jsonb;
  v_resultado jsonb;
  v_aulas uuid[];
begin
  v_actor := app.exigir_personal(array['ADMIN', 'AUXILIAR', 'DOCENTE'], true);
  v_aulas := app.vinculo_ambito(v_actor);
  if p_verificacion is null or p_verificacion not in ('PRESENCIAL', 'LLAMADA', 'FICHA_MATRICULA', 'OTRO') then
    perform app.lanzar('verificacion_requerida', 'Indica cómo confirmaste que es el apoderado.', 422);
  end if;
  if p_verificacion = 'OTRO' and (v_otro is null or pg_catalog.char_length(v_otro) not between 3 and 200) then
    perform app.lanzar('verificacion_requerida', 'Describe cómo lo confirmaste (entre 3 y 200 caracteres).', 422);
  end if;
  v_contenido := jsonb_build_object('vinculo_id', p_vinculo_id, 'verificacion', p_verificacion,
    'verificacion_otro', case when p_verificacion = 'OTRO' then v_otro end,
    'autorizacion_escrita', v_autorizacion);
  v_previo := app.idempotencia_iniciar(p_operation_id, 'vinculo.aprobar', v_contenido);
  if v_previo is not null then
    return v_previo;
  end if;

  v := app.vinculo_o_error(p_vinculo_id);
  perform app.exigir_vinculo_visible(v, v_aulas);
  perform app.exigir_vinculo_resoluble(v, array['PENDIENTE'], v_actor.id);
  if app.parentesco_requiere_autorizacion(v.parentesco) and not v_autorizacion then
    perform app.lanzar('autorizacion_escrita_requerida',
      'Quien solicita no es el padre, la madre ni el tutor legal: para aprobar hace falta la autorización escrita de uno de ellos.', 422);
  end if;
  if (app.aula_vigente_estudiante(v.estudiante_id)).id is null then
    perform app.lanzar('estudiante_sin_aula',
      'El estudiante ya no tiene un aula vigente: no se puede aprobar. Rechaza la solicitud.', 409);
  end if;
  if not exists (select 1 from auth.users u where u.id = v.apoderado_id and u.email_confirmed_at is not null) then
    perform app.lanzar('correo_sin_confirmar',
      'El apoderado todavía no confirmó su correo. Podrás aprobarla cuando lo haga.', 409);
  end if;

  -- Solo queda constancia cuando hacía falta: para madre, padre o tutor no aplica.
  v_autorizacion := v_autorizacion and app.parentesco_requiere_autorizacion(v.parentesco);
  update app.vinculo_apoderado
     set estado = 'APROBADO', aprobado_por = v_actor.id, aprobado_en = clock_timestamp(),
         verificacion = p_verificacion, verificacion_otro = case when p_verificacion = 'OTRO' then v_otro end,
         autorizacion_escrita = v_autorizacion,
         resuelto_por = v_actor.id, resuelto_en = clock_timestamp()
   where id = p_vinculo_id;
  v_resultado := app.resumen_vinculo(p_vinculo_id);
  perform app.auditar('vinculo.aprobar', 'vinculo_apoderado', p_vinculo_id::text, null,
    jsonb_build_object('verificacion', p_verificacion, 'autorizacion_escrita', v_autorizacion,
                       'estudiante_id', v.estudiante_id, 'apoderado_id', v.apoderado_id));
  perform app.idempotencia_registrar(p_operation_id, 'vinculo.aprobar', v_contenido, v_resultado);
  return v_resultado;
end;
$$;
comment on function api.vinculo_aprobar(uuid, uuid, text, text, boolean) is
  'Aprueba un vínculo indicando cómo se verificó al apoderado (N-120) y, si no es padre, madre ni tutor, con la autorización escrita (N-223).';

revoke all on function app.parentesco_requiere_autorizacion(text) from public, anon, authenticated, service_role;
revoke all on function api.vinculo_aprobar(uuid, uuid, text, text, boolean) from public, anon, authenticated, service_role;
grant execute on function api.vinculo_aprobar(uuid, uuid, text, text, boolean) to authenticated;
