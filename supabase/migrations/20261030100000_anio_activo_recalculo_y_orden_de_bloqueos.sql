-- =============================================================================
-- Segunda revisión de la auditoría (20-10-2026): año activo para marcar,
-- recálculo al acortar una asignación y orden único de los bloqueos del mes
-- Requisitos: RF-ANO-01, RF-ORG-01, RF-REP-05, RF-EST-07, invariantes 8 y 11 ·
--             Base Maestra §7.9 · N-34 · ADR-08
-- Qué hace (cada punto se reprodujo antes de corregirlo):
--   1. Un año en PREPARACION que abarcaba hoy aceptaba el ingreso por QR, y un
--      año EN_CIERRE que abarcaba hoy (por activar antes de tiempo el
--      siguiente) aceptaba el ingreso manual del día (§7.9: ninguno admite la
--      marcación ordinaria). Ahora:
--        - un año en PREPARACION no admite asistencia, correcciones,
--          justificaciones ni cierres (app.asignacion_lectiva_o_error y
--          app.anio_abierto_o_error);
--        - un año EN_CIERRE o REABIERTO no admite la marcación del día (solo
--          fechas pasadas, con las reglas del mes cerrado);
--        - api.anio_activar rechaza activar el año siguiente mientras el
--          activo siga abarcando hoy: se permite desde el día siguiente a su
--          fin (N-34).
--   2. Un retiro retroactivo (o cualquier cambio que acorte una asignación)
--      dejaba filas de estado_diario (por ejemplo, F del cierre) en días sin
--      asignación: las estadísticas las contaban y el reporte mostraba
--      «Retirado» (invariante 8, RF-REP-05). Un disparador recalcula los días
--      que la asignación deja de cubrir; se corrigen también las filas que ya
--      estuvieran así (con auditoría del sistema).
--   3. El cierre mensual recorría las aulas por grado y sección, y el
--      disparador del calendario por id: con alcance de grado o secundaria y
--      una excepción de calendario a la vez, podían bloquearse mutuamente
--      (deadlock reproducido con dos operaciones). Todos toman los bloqueos
--      del mes en el mismo orden: grado, sección e id del aula.
-- Reversión:  volver a las versiones anteriores de las funciones
--             (20261025100000, 20261028100000, 20261029100000 y
--             20261020100000) y quitar el disparador
--             asignacion_estudiante_recalcular. Las filas corregidas por el
--             punto 2 eran inconsistentes y no se restauran.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Año activo para marcar (§7.9, N-34)
-- -----------------------------------------------------------------------------
create or replace function app.asignacion_lectiva_o_error(p_estudiante_id uuid, p_fecha date)
returns app.asignacion_estudiante
language plpgsql
set search_path = ''
as $$
declare
  v_asignacion app.asignacion_estudiante;
  v_anio app.anio_escolar;
  v_dia record;
begin
  v_asignacion := app.asignacion_en_fecha(p_estudiante_id, p_fecha);
  if v_asignacion.id is null then
    perform app.lanzar('sin_asignacion', 'El estudiante no tiene aula asignada en esa fecha: no se le exige asistencia.', 409);
  end if;
  select a.* into v_anio from app.anio_escolar a where a.id = v_asignacion.anio_id;
  if v_anio.estado = 'PREPARACION' then
    perform app.lanzar('anio_en_preparacion',
      'El año escolar ' || v_anio.anio || ' todavía está en preparación: un administrador debe activarlo para registrar asistencia.', 409);
  end if;
  -- La marcación del día solo en el año ACTIVO; EN_CIERRE y REABIERTO, solo fechas pasadas.
  if v_anio.estado in ('EN_CIERRE', 'REABIERTO') and p_fecha >= app.fecha_escolar() then
    perform app.lanzar('anio_no_activo',
      'El año escolar ' || v_anio.anio || ' ya no está activo: no admite la marcación del día.', 409);
  end if;
  select * into v_dia from app.dia_escolar(v_asignacion.aula_id, p_fecha);
  if not v_dia.lectivo then
    perform app.lanzar('dia_no_lectivo', 'Ese día no es lectivo para el aula del estudiante.', 409);
  end if;
  return v_asignacion;
end;
$$;

-- Justificaciones, correcciones y cierres de un aula cuyo año sigue en preparación.
create or replace function app.anio_abierto_o_error(p_aula_id uuid, p_fecha date)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_anio app.anio_escolar;
begin
  select a.* into v_anio from app.aula x join app.anio_escolar a on a.id = x.anio_id
   where x.id = p_aula_id and p_fecha between a.inicio and a.fin;
  if v_anio.estado = 'CERRADO' then
    perform app.lanzar('periodo_cerrado', 'El periodo de esa fecha está cerrado: no admite cambios.', 409);
  end if;
  if v_anio.estado = 'PREPARACION' then
    perform app.lanzar('anio_en_preparacion',
      'El año escolar ' || v_anio.anio || ' todavía está en preparación: un administrador debe activarlo para registrar asistencia.', 409);
  end if;
end;
$$;

create or replace function api.anio_activar(
  p_operation_id uuid,
  p_anio_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_anio app.anio_escolar;
  v_anterior app.anio_escolar;
  v_hoy date := app.fecha_escolar();
  v_contenido jsonb;
  v_previo jsonb;
  v_antes jsonb;
  v_resultado jsonb;
begin
  perform app.exigir_personal(array['ADMIN'], true);
  v_contenido := jsonb_build_object('anio_id', p_anio_id);
  v_previo := app.idempotencia_iniciar(p_operation_id, 'anio.activar', v_contenido);
  if v_previo is not null then
    return v_previo;
  end if;

  -- Serializa las activaciones: la fila guardiana ya existe para el personal;
  -- aquí basta con bloquear los años implicados en orden estable.
  perform 1 from app.anio_escolar order by anio for update;
  v_anio := app.anio_o_error(p_anio_id);
  if v_anio.estado = 'ACTIVO' then
    return app.resumen_anio(p_anio_id);
  end if;
  if v_anio.estado <> 'PREPARACION' then
    perform app.lanzar('anio_no_activable', 'Solo se puede activar un año en preparación.', 409);
  end if;

  select * into v_anterior from app.anio_escolar where estado = 'ACTIVO';
  if found then
    if v_anterior.anio > v_anio.anio then
      perform app.lanzar('anio_anterior_al_activo', 'No se puede activar un año anterior al que está activo.', 409);
    end if;
    -- N-34: no se pasa a EN_CIERRE un año que todavía está en curso.
    if v_anterior.fin >= v_hoy then
      perform app.lanzar('anio_activo_en_curso',
        'El año ' || v_anterior.anio || ' sigue en curso hasta el ' || to_char(v_anterior.fin, 'DD/MM/YYYY')
        || ': el año siguiente se puede activar desde el ' || to_char(v_anterior.fin + 1, 'DD/MM/YYYY')
        || '. Mientras tanto, prepara sus aulas y asignaciones sin activarlo.', 409);
    end if;
    update app.anio_escolar set estado = 'EN_CIERRE' where id = v_anterior.id;
    perform app.auditar('anio.en_cierre', 'anio_escolar', v_anterior.id::text,
      app.resumen_anio(v_anterior.id) || jsonb_build_object('estado', 'ACTIVO'), app.resumen_anio(v_anterior.id));
  end if;

  v_antes := app.resumen_anio(p_anio_id);
  update app.anio_escolar set estado = 'ACTIVO' where id = p_anio_id;
  v_resultado := app.resumen_anio(p_anio_id);
  perform app.auditar('anio.activar', 'anio_escolar', p_anio_id::text, v_antes, v_resultado);
  perform app.idempotencia_registrar(p_operation_id, 'anio.activar', v_contenido, v_resultado);
  return v_resultado;
end;
$$;

-- -----------------------------------------------------------------------------
-- 2. Recalcular los días que una asignación deja de cubrir (invariante 8)
-- -----------------------------------------------------------------------------
-- Solo los días que ya tienen estado: sin asignación ni ingreso físico quedan sin
-- estado (y en el historial). Los días que la asignación pasa a cubrir no se
-- recalculan: una incorporación no inventa faltas (RF-EST-08, N-16).
create function app.tg_asignacion_recalcular_dias()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_dias datemultirange;
  v_fecha date;
begin
  if tg_op = 'DELETE' or new.aula_id <> old.aula_id or new.estudiante_id <> old.estudiante_id then
    v_dias := datemultirange(old.vigencia);
  else
    v_dias := datemultirange(old.vigencia) - datemultirange(new.vigencia);
  end if;
  if isempty(v_dias) then
    return null;
  end if;
  for v_fecha in select e.fecha from app.estado_diario e
                  where e.estudiante_id = old.estudiante_id and v_dias @> e.fecha
                  order by e.fecha loop
    perform app.recalcular_estado_diario(old.estudiante_id, v_fecha);
  end loop;
  return null;
end;
$$;

create trigger asignacion_estudiante_recalcular
  after update or delete on app.asignacion_estudiante
  for each row execute function app.tg_asignacion_recalcular_dias();

-- Filas que ya quedaron sin asignación efectiva (retiros retroactivos anteriores).
do $$
declare
  v_fila record;
  v_dias integer := 0;
begin
  for v_fila in select e.estudiante_id, e.fecha from app.estado_diario e
                 where not exists (select 1 from app.asignacion_estudiante s
                                    where s.estudiante_id = e.estudiante_id and s.vigencia @> e.fecha)
                 order by e.estudiante_id, e.fecha loop
    perform app.recalcular_estado_diario(v_fila.estudiante_id, v_fila.fecha);
    v_dias := v_dias + 1;
  end loop;
  if v_dias > 0 then
    perform app.iniciar_proceso_sistema('migracion.recalculo_sin_asignacion');
    perform app.auditar('estado_diario.recalcular_sin_asignacion', 'estado_diario', 'migracion-20261030100000', null,
      jsonb_build_object('dias_recalculados', v_dias), 'Días sin asignación efectiva (invariante 8)');
  end if;
  raise notice 'Días sin asignación recalculados: %', v_dias;
end;
$$;

-- -----------------------------------------------------------------------------
-- 3. Un solo orden para los bloqueos del mes: grado, sección e id del aula
-- -----------------------------------------------------------------------------
-- El cierre mensual recorre (y bloquea) las aulas en este orden.
create or replace function app.aulas_del_mes(p_alcance text, p_aula_id uuid, p_grado integer, p_mes date)
returns setof app.aula
language sql
stable
set search_path = ''
as $$
  select x.* from app.aula x
  join app.anio_escolar a on a.id = x.anio_id
  where daterange(a.inicio, a.fin + 1) && daterange(date_trunc('month', p_mes)::date,
                                                    (date_trunc('month', p_mes) + interval '1 month')::date)
    and (p_alcance = 'SECUNDARIA'
         or (p_alcance = 'GRADO' and x.grado = p_grado)
         or (p_alcance = 'AULA' and x.id = p_aula_id))
  order by x.grado, x.seccion, x.id;
$$;

create or replace function app.tg_excepcion_en_mes_abierto()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_fila record := case when tg_op = 'DELETE' then old else new end;
  v_aula record;
  v_aulas integer := 0;
begin
  -- Mismo orden que el cierre mensual (app.aulas_del_mes): sin bloqueos cruzados.
  for v_aula in select x.id from app.aula x
                 where x.anio_id = v_fila.anio_id
                   and app.alcance_abarca_aula(v_fila.alcance, v_fila.grado, v_fila.aula_id, x.id)
                 order by x.grado, x.seccion, x.id loop
    perform app.bloquear_mes_compartido(v_aula.id, v_fila.fecha);
    if app.mes_cerrado(v_aula.id, v_fila.fecha) then
      v_aulas := v_aulas + 1;
    end if;
  end loop;
  if v_aulas > 0 then
    perform app.lanzar('periodo_cerrado',
      'El mes de esa fecha ya está cerrado para ' || v_aulas || ' aula(s): un administrador debe reabrirlo para cambiar el calendario.', 409);
  end if;
  return v_fila;
end;
$$;

create or replace function app.tg_asignacion_en_mes_abierto()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_afecta boolean := false;
  v_dias datemultirange;
  v_aula record;
begin
  if tg_op = 'INSERT' then
    v_dias := datemultirange(new.vigencia);
    perform app.bloquear_meses_compartido(new.aula_id, v_dias);
    v_afecta := app.dias_en_mes_cerrado(new.aula_id, v_dias);
  elsif tg_op = 'DELETE' then
    v_dias := datemultirange(old.vigencia);
    perform app.bloquear_meses_compartido(old.aula_id, v_dias);
    v_afecta := app.dias_en_mes_cerrado(old.aula_id, v_dias);
  elsif new.aula_id = old.aula_id then
    v_dias := (datemultirange(old.vigencia) - datemultirange(new.vigencia))
            + (datemultirange(new.vigencia) - datemultirange(old.vigencia));
    perform app.bloquear_meses_compartido(new.aula_id, v_dias);
    v_afecta := app.dias_en_mes_cerrado(new.aula_id, v_dias);
  else
    -- Cambio de aula: las dos aulas en el orden común (grado, sección, id).
    for v_aula in select x.id from app.aula x where x.id in (old.aula_id, new.aula_id)
                   order by x.grado, x.seccion, x.id loop
      if v_aula.id = old.aula_id then
        perform app.bloquear_meses_compartido(old.aula_id, datemultirange(old.vigencia));
      else
        perform app.bloquear_meses_compartido(new.aula_id, datemultirange(new.vigencia));
      end if;
    end loop;
    v_afecta := app.dias_en_mes_cerrado(old.aula_id, datemultirange(old.vigencia))
             or app.dias_en_mes_cerrado(new.aula_id, datemultirange(new.vigencia));
  end if;
  if v_afecta then
    perform app.lanzar('periodo_cerrado',
      'Ese cambio afecta días de un mes ya cerrado del aula: un administrador debe reabrirlo primero.', 409);
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end;
$$;

-- -----------------------------------------------------------------------------
-- Privilegios
-- -----------------------------------------------------------------------------
revoke all on function app.asignacion_lectiva_o_error(uuid, date) from public, anon, authenticated, service_role;
revoke all on function app.anio_abierto_o_error(uuid, date) from public, anon, authenticated, service_role;
revoke all on function app.tg_asignacion_recalcular_dias() from public, anon, authenticated, service_role;
revoke all on function app.aulas_del_mes(text, uuid, integer, date) from public, anon, authenticated, service_role;
revoke all on function app.tg_excepcion_en_mes_abierto() from public, anon, authenticated, service_role;
revoke all on function app.tg_asignacion_en_mes_abierto() from public, anon, authenticated, service_role;
revoke all on function api.anio_activar(uuid, uuid) from public, anon, authenticated, service_role;
grant execute on function api.anio_activar(uuid, uuid) to authenticated;
