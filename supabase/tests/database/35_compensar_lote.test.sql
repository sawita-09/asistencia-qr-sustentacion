-- Compensar un lote de importación equivocado (RF-IMP-09, N-38, N-39).
-- Años lejanos (2041 y 2042) y lotes creados con la importación real.
begin;
create extension if not exists pgtap with schema extensions;
\ir ../ayudantes/autenticacion.psql
select plan(34);

select pg_temp.crear_personal('admin@prueba.local', array['ADMIN']) as admin \gset
select pg_temp.crear_sesion(:'admin') as s_admin \gset
select pg_temp.crear_personal('aux@prueba.local', array['AUXILIAR']) as aux \gset
select pg_temp.crear_sesion(:'aux') as s_aux \gset

create function pg_temp.lote_por_operacion(p uuid) returns uuid language sql security definer set search_path = '' as $$
  select id from app.lote_importacion where operation_id = p; $$;
-- Importa filas nuevas (DNI, apellidos, nombres) en 5.º <sección> con fecha 16-03-2042; devuelve el lote.
create function pg_temp.importar(p_aula uuid, p_seccion text, p_filas jsonb) returns uuid language plpgsql as $$
declare
  v_op uuid := gen_random_uuid();
  v_filas jsonb;
  v_sel jsonb;
begin
  select jsonb_agg(jsonb_build_object('orden', n, 'tipo_documento', 'DNI', 'numero_documento', f ->> 0,
                   'apellidos', f ->> 1, 'nombres', f ->> 2, 'fecha_nacimiento', '2012-05-01', 'problemas', '[]'::jsonb)),
         jsonb_agg(jsonb_build_object('orden', n, 'fecha_efectiva', '2042-03-16'))
    into v_filas, v_sel
    from jsonb_array_elements(p_filas) with ordinality t(f, n);
  perform api.importacion_confirmar(v_op, p_aula, repeat('c', 64),
    jsonb_build_object('anio', 2042, 'numero_ie', '88021', 'nombre_ie', 'ALFONSO UGARTE', 'codigo_modular', '1002096',
      'nivel', 'SEC', 'modalidad', 'EBR', 'grado', '5', 'seccion', p_seccion, 'inicio', '2042-03-16', 'fin', '2042-12-18'),
    jsonb_build_object('total', jsonb_array_length(p_filas)), v_filas, v_sel);
  return pg_temp.lote_por_operacion(v_op);
end; $$;
create function pg_temp.estudiante(p_dni text) returns uuid language sql security definer set search_path = '' as $$
  select estudiante_id from app.documento_estudiante where numero = p_dni and estado = 'VIGENTE'; $$;
create function pg_temp.fila(p jsonb, p_orden int) returns jsonb language sql as $$
  select f from jsonb_array_elements(p -> 'filas') f where (f ->> 'orden')::int = p_orden; $$;

select pg_temp.actuar_como(:'admin', :'s_admin');
select api.anio_crear(gen_random_uuid(), 2041, '2041-03-01', '2041-12-17') ->> 'id' as a41 \gset
select api.anio_crear(gen_random_uuid(), 2042, '2042-03-16', '2042-12-18') ->> 'id' as a42 \gset
select api.anio_activar(gen_random_uuid(), :'a42') ->> 'estado';
select api.aula_crear(gen_random_uuid(), :'a41', 4, 'A') ->> 'id' as x41 \gset
select api.aula_crear(gen_random_uuid(), :'a42', 5, 'A') ->> 'id' as x5a \gset
select api.aula_crear(gen_random_uuid(), :'a42', 5, 'B') ->> 'id' as x5b \gset
select api.aula_crear(gen_random_uuid(), :'a42', 5, 'C') ->> 'id' as x5c \gset

select pg_temp.actuar_como(:'aux', :'s_aux');
-- Estudiante del año anterior: el lote lo incorpora.
select api.estudiante_registrar(gen_random_uuid(), 'PREVIO', 'Pablo', '2012-05-01', 'DNI', '83000001', :'x41', '2041-03-01') is not null;
-- L1 en 5.º A (equivocado: era 5.º B): dos nuevos y el del año anterior.
select pg_temp.importar(:'x5a', 'A', '[["83000002", "NUEVO", "Uno"], ["83000003", "NUEVO", "Dos"], ["83000001", "PREVIO", "Pablo"]]') as l1 \gset
-- L2 en 5.º B, con una justificación registrada después.
select pg_temp.importar(:'x5b', 'B', '[["83000004", "JUSTIFICADO", "Tres"]]') as l2 \gset
select api.justificacion_registrar(gen_random_uuid(), pg_temp.estudiante('83000004'), array['2042-03-17'::date], 'FALTA', 'Certificado') is not null;
-- L3 en 5.º C (con un mes cerrado); L4 y L5 en 5.º A: un ingreso y un cambio de aula posterior.
select pg_temp.importar(:'x5c', 'C', '[["83000005", "CERRADO", "Cuatro"]]') as l3 \gset
select pg_temp.importar(:'x5a', 'A', '[["83000006", "INGRESO", "Cinco"]]') as l4 \gset
select pg_temp.importar(:'x5a', 'A', '[["83000007", "MOVIDO", "Seis"]]') as l5 \gset
select api.estudiante_cambiar_aula(gen_random_uuid(), pg_temp.estudiante('83000007'), :'x5b', '2042-05-04', 'Pedido del apoderado') is not null;
-- L6 en 5.º A: un ingreso registrado por error y después anulado.
select pg_temp.importar(:'x5a', 'A', '[["83000008", "ANULADO", "Siete"]]') as l6 \gset

select pg_temp.actuar_como_postgres();
-- F derivada del cierre para «NUEVO Uno» (no bloquea).
insert into app.cierre_diario (aula_id, fecha, modalidad, responsable_id) values (:'x5a', '2042-03-17', 'MANUAL', :'admin');
select app.recalcular_estado_diario(pg_temp.estudiante('83000002'), '2042-03-17') is not null;
-- Ingreso de «INGRESO Cinco» (simula un ingreso registrado).
insert into app.hecho_asistencia (estudiante_id, fecha, tipo, origen, clasificacion, actor_id, operation_id, asignacion_id, aula_id)
select s.estudiante_id, '2042-03-18', 'INGRESO', 'MANUAL', 'PUNTUAL', :'aux', gen_random_uuid(), s.id, s.aula_id
  from app.asignacion_estudiante s where s.estudiante_id = pg_temp.estudiante('83000006');
-- Ingreso anulado de «ANULADO Siete»: ya no cuenta como asistencia, pero el registro queda.
insert into app.hecho_asistencia (estudiante_id, fecha, tipo, origen, clasificacion, actor_id, operation_id, asignacion_id, aula_id,
  anulado_en, anulado_por, motivo_anulacion)
select s.estudiante_id, '2042-03-18', 'INGRESO', 'MANUAL', 'PUNTUAL', :'aux', gen_random_uuid(), s.id, s.aula_id,
  now(), :'aux', 'Se marcó al estudiante equivocado'
  from app.asignacion_estudiante s where s.estudiante_id = pg_temp.estudiante('83000008');
-- Mes de abril cerrado para 5.º C después de L3 (instantánea mínima).
insert into app.cierre_mensual (aula_id, mes, version, dias, resumen, cerrado_por)
values (:'x5c', '2042-04-01', 1, '[]', '{}', :'admin');

-- Autorización --------------------------------------------------------------------------------------
select pg_temp.actuar_como(:'aux', :'s_aux');
select throws_ok($$ select api.lotes_importacion_listar() $$, 'PT403', null, 'el auxiliar no lista lotes para compensar');
select throws_ok(format($$ select api.lote_compensacion_vista_previa(%L) $$, :'l1'), 'PT403', null, 'ni ve la vista previa');
select throws_ok(format($$ select api.lote_compensar(gen_random_uuid(), %L, 'Aula equivocada') $$, :'l1'), 'PT403', null,
  'ni compensa (solo el administrador, §5)');

-- Listado y vista previa -----------------------------------------------------------------------------
select pg_temp.actuar_como(:'admin', :'s_admin');
select api.lotes_importacion_listar(:'a42') as lista \gset
select is((:'lista'::jsonb) ->> 'total', '6', 'el administrador ve los lotes del año');
select is((select f ->> 'registradas' || '/' || (f ->> 'incorporadas') from jsonb_array_elements((:'lista'::jsonb) -> 'filas') f
            where f ->> 'id' = :'l1'), '2/1', 'con sus conteos por resultado');

select api.lote_compensacion_vista_previa(:'l1') as v1 \gset
select is((:'v1'::jsonb) ->> 'compensable', 'true', 'L1 es compensable');
select is(jsonb_array_length((:'v1'::jsonb) -> 'filas'), 3, 'con sus tres filas aplicadas');
select is(pg_temp.fila(:'v1', 1) -> 'dependencias' ->> 'dias_derivados', '1', 'la F derivada del cierre se informa…');
select is(pg_temp.fila(:'v1', 1) -> 'dependencias' ->> 'bloqueada', 'false', '…pero no bloquea (N-39)');

select api.lote_compensacion_vista_previa(:'l2') as v2 \gset
select is((:'v2'::jsonb) ->> 'compensable', 'false', 'una justificación bloquea el lote');
select is(pg_temp.fila(:'v2', 1) -> 'dependencias' ->> 'justificaciones', '1', 'y se informa');
select is(pg_temp.fila(api.lote_compensacion_vista_previa(:'l3'), 1) -> 'dependencias' -> 'meses_cerrados', '["2042-04"]'::jsonb,
  'un mes cerrado bloquea y se informa');
select is(pg_temp.fila(api.lote_compensacion_vista_previa(:'l4'), 1) -> 'dependencias' ->> 'ingresos', '1', 'un ingreso bloquea');
select is(pg_temp.fila(api.lote_compensacion_vista_previa(:'l5'), 1) -> 'dependencias' ->> 'movimiento_posterior', 'true',
  'un cambio de aula posterior bloquea');
-- Un ingreso anulado sigue guardado y apunta a la asignación: también bloquea (antes, 502).
select is(pg_temp.fila(api.lote_compensacion_vista_previa(:'l6'), 1) -> 'dependencias' ->> 'ingresos', '0', 'un ingreso anulado no cuenta como ingreso…');
select is(pg_temp.fila(api.lote_compensacion_vista_previa(:'l6'), 1) -> 'dependencias' ->> 'ingresos_anulados', '1', '…pero se informa aparte');
select is(api.lote_compensacion_vista_previa(:'l6') ->> 'compensable', 'false', 'y bloquea el lote');
select throws_ok(format($$ select api.lote_compensar(gen_random_uuid(), %L, 'Aula equivocada') $$, :'l6'), 'PT409', null,
  'deshacer ese lote da un error de negocio, no un fallo');
select throws_like(format($$ select api.lote_compensar(gen_random_uuid(), %L, 'Aula equivocada') $$, :'l2'),
  'No se puede compensar: 1 fila(s)%', 'con dependencias no se compensa nada (todo o nada)');
select throws_ok(format($$ select api.lote_compensar(gen_random_uuid(), %L, '') $$, :'l1'), 'PT422', null, 'exige motivo');

-- Compensar L1 ---------------------------------------------------------------------------------------
select pg_temp.actuar_como_postgres();
select count(*)::int as est_antes from app.estudiante \gset
select pg_temp.actuar_como(:'admin', :'s_admin');
select api.lote_compensar('aaaaaaaa-0000-0000-0000-0000000c0001', :'l1', 'Nómina importada en el aula equivocada') as r1 \gset
select is((:'r1'::jsonb) -> 'resultado', '{"asignaciones_anuladas": 3, "dias_recalculados": 1, "casos_descartados": 0}'::jsonb,
  'anula las tres asignaciones y quita la F derivada');
select is(api.lote_compensar('aaaaaaaa-0000-0000-0000-0000000c0001', :'l1', 'Nómina importada en el aula equivocada'), :'r1'::jsonb,
  'el reintento con la misma clave devuelve el mismo resultado');
select throws_ok(format($$ select api.lote_compensar(gen_random_uuid(), %L, 'Otra vez') $$, :'l1'), 'PT409',
  'Ese lote ya fue compensado.', 'no se compensa dos veces');

select pg_temp.actuar_como_postgres();
select is((select count(*)::int from app.asignacion_estudiante s join app.lote_fila f on f.asignacion_id = s.id where f.lote_id = :'l1'), 0,
  'las asignaciones del lote ya no cuentan');
select is((select count(*)::int from app.asignacion_anulada n join app.compensacion_lote c on c.id = n.compensacion_id
            where c.lote_id = :'l1' and n.motivo_anulacion = 'Nómina importada en el aula equivocada'), 3,
  'quedan completas en el historial de anuladas, con su motivo');
select is((select count(*)::int from app.estudiante), :est_antes, 'ningún estudiante se borra (N-38)');
select is((select count(*)::int from app.asignacion_estudiante where estudiante_id = pg_temp.estudiante('83000001') and anio_id = :'a41'), 1,
  'la asignación del año anterior del estudiante incorporado se conserva');
select is((select count(*)::int from app.estado_diario where estudiante_id = pg_temp.estudiante('83000002')), 0,
  'sin asignación, el día ya no tiene estado (invariante 8)');
select is((select clasificacion_final from app.estado_diario_historial where estudiante_id = pg_temp.estudiante('83000002')
            order by id desc limit 1), 'PENDIENTE', 'y el historial lo registra');
select ok(exists (select 1 from app.auditoria where accion = 'importacion.compensar' and entidad_id = :'l1'
                   and motivo = 'Nómina importada en el aula equivocada'), 'la compensación queda auditada con su motivo');

select pg_temp.actuar_como(:'admin', :'s_admin');
select api.estudiante_obtener(pg_temp.estudiante('83000002')) as ficha \gset
select is(jsonb_array_length((:'ficha'::jsonb) -> 'asignaciones') || '/' || jsonb_array_length((:'ficha'::jsonb) -> 'asignaciones_anuladas'),
  '0/1', 'la ficha muestra la asignación como anulada');
select is((select f ->> 'situacion' || '/' || coalesce(f -> 'ultima_aula' ->> 'nombre', 'SIN_AULA')
             from jsonb_array_elements(api.estudiantes_sin_asignacion(:'a42', '2042-06-01') -> 'filas') f
            where f ->> 'codigo' = (:'ficha'::jsonb) ->> 'codigo'), 'AUN_NO_ASIGNADO/SIN_AULA',
  'queda «sin aula anterior registrada» en la lista de RF-EST-10');
-- Se vuelve a importar en el aula correcta: el mismo estudiante se incorpora (no se duplica).
select is((select f ->> 'clasificacion' || '/' || (f ->> 'accion') from jsonb_array_elements(
             api.importacion_previsualizar(:'x5b',
               jsonb_build_object('anio', 2042, 'numero_ie', '88021', 'nombre_ie', 'ALFONSO UGARTE', 'codigo_modular', '1002096',
                 'nivel', 'SEC', 'modalidad', 'EBR', 'grado', '5', 'seccion', 'B', 'inicio', '2042-03-16', 'fin', '2042-12-18'),
               '[{"orden": 1, "tipo_documento": "DNI", "numero_documento": "83000002", "apellidos": "NUEVO", "nombres": "Uno", "fecha_nacimiento": "2012-05-01", "problemas": []}]'::jsonb)
             -> 'filas') f), 'VALIDA/INCORPORAR', 'reimportado en el aula correcta, se incorpora con su mismo ID');
select is((select f -> 'compensacion' ->> 'motivo' from jsonb_array_elements(api.lotes_importacion_listar(:'a42') -> 'filas') f
            where f ->> 'id' = :'l1'), 'Nómina importada en el aula equivocada', 'el listado muestra la compensación');

select * from finish();
rollback;
