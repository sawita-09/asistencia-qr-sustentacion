-- Alertas tempranas de asistencia: bandeja, detalle, estado y comandos (F14, §5, §6.16, N-205 a N-207).
-- Quién ve qué (administrador, auxiliar, tutor solo lectura, docente de curso y familia nada),
-- filtros y contador, revisar con nota, descartar con motivo, recalcular y el interruptor; todo
-- idempotente y auditado. Las alertas se insertan directamente: la detección ya se probó en la 69.
begin;
create extension if not exists pgtap with schema extensions;
\ir ../ayudantes/autenticacion.psql
select plan(78);

select pg_temp.crear_personal('admin@prueba.local', array['ADMIN']) as admin \gset
select pg_temp.crear_sesion(:'admin') as s_admin \gset
select pg_temp.crear_personal('aux@prueba.local', array['AUXILIAR']) as aux \gset
select pg_temp.crear_sesion(:'aux') as s_aux \gset
select pg_temp.crear_personal('tutor@prueba.local', array['DOCENTE']) as tutor \gset
select pg_temp.crear_sesion(:'tutor') as s_tutor \gset
select pg_temp.crear_personal('curso@prueba.local', array['DOCENTE']) as curso \gset
select pg_temp.crear_sesion(:'curso') as s_curso \gset
select pg_temp.crear_usuario('familia@prueba.local') as fam \gset
insert into app.cuenta (id, tipo, nombres, apellidos) values (:'fam', 'FAMILIA', 'Rosa', 'Prueba');
select pg_temp.crear_sesion(:'fam') as s_fam \gset

create function pg_temp.hoy() returns date language sql security definer set search_path = '' as $$ select app.fecha_escolar(); $$;
create function pg_temp.n(p_sql text) returns int language plpgsql security definer set search_path = '' as $$
declare r int; begin execute p_sql into r; return r; end; $$;

-- Año activo con dos aulas de 3.º; el tutor lo es de 3.º A; el de curso solo dicta en 3.º A.
select pg_temp.actuar_como(:'admin', :'s_admin');
select extract(year from pg_temp.hoy())::int as y \gset
select api.anio_crear(gen_random_uuid(), :y, make_date(:y, 1, 1), make_date(:y, 12, 31)) ->> 'id' as anio \gset
select api.anio_activar(gen_random_uuid(), :'anio');
select api.aula_crear(gen_random_uuid(), :'anio', 3, 'A') ->> 'id' as a3a \gset
select api.aula_crear(gen_random_uuid(), :'anio', 3, 'B') ->> 'id' as a3b \gset
select api.asignacion_docente_crear(gen_random_uuid(), :'tutor', :'a3a', 'TUTORIA');
select api.asignacion_docente_crear(gen_random_uuid(), :'curso', :'a3a', 'CURSO');
select pg_temp.actuar_como(:'aux', :'s_aux');
select (api.estudiante_registrar(gen_random_uuid(), 'Aguilar', 'Ana', '2011-05-01', 'DNI', '78000001', :'a3a', make_date(:y, 1, 1))
        -> 'estudiante' ->> 'id') as e1 \gset
select (api.estudiante_registrar(gen_random_uuid(), 'Benites', 'Luis', '2011-06-01', 'DNI', '78000002', :'a3a', make_date(:y, 1, 1))
        -> 'estudiante' ->> 'id') as e2 \gset
select (api.estudiante_registrar(gen_random_uuid(), 'Cruz', 'Mía', '2011-07-01', 'DNI', '78000003', :'a3b', make_date(:y, 1, 1))
        -> 'estudiante' ->> 'id') as e3 \gset

-- Alertas de partida (como postgres): cuatro abiertas de estudiantes, una del aula 3.º B y una caducada.
select pg_temp.actuar_como_postgres();
insert into app.alerta_ejecucion (id, fecha, origen, estado, estudiantes, aulas, nuevas)
values ('aaaaaaaa-0000-0000-0000-000000000001', pg_temp.hoy(), 'PG_CRON', 'HECHA', 3, 2, 5);
create function pg_temp.alerta(p_tipo text, p_aula uuid, p_estudiante uuid, p_nivel text, p_estado text default 'ABIERTA') returns uuid language sql as $$
  insert into app.alerta_asistencia (tipo, anio_id, aula_id, estudiante_id, estado, nivel, desde, hasta, cifras, explicacion, ejecucion_id,
                                     cerrada_en, motivo_caducidad)
  select p_tipo, x.anio_id, p_aula, p_estudiante, p_estado, p_nivel, pg_temp.hoy() - 14, pg_temp.hoy() - 1,
         jsonb_build_object('reciente', jsonb_build_object('n', 10, 'x', 4)), 'Explicación de prueba de ' || p_tipo,
         'aaaaaaaa-0000-0000-0000-000000000001',
         case when p_estado = 'CADUCADA' then clock_timestamp() end, case when p_estado = 'CADUCADA' then 'YA_NO_SE_CUMPLE' end
    from app.aula x where x.id = p_aula
  returning id; $$;
select pg_temp.alerta('FALTAS', :'a3a', :'e1', 'ALTA') as al_e1 \gset
select pg_temp.alerta('RACHA_FALTAS', :'a3a', :'e1', 'MEDIA') as al_e1r \gset
select pg_temp.alerta('TARDANZAS', :'a3a', :'e2', 'MEDIA') as al_e2 \gset
select pg_temp.alerta('FALTAS', :'a3b', :'e3', 'ALTA') as al_e3 \gset
select pg_temp.alerta('AULA_FALTAS', :'a3b', null, 'ALTA') as al_3b \gset
select pg_temp.alerta('FALTAS', :'a3a', :'e1', 'MEDIA', 'CADUCADA') as al_vieja \gset

-- Bandeja del auxiliar ---------------------------------------------------------------------------------
select pg_temp.actuar_como(:'aux', :'s_aux');
select api.alertas_listar() as l1 \gset
select is((:'l1'::jsonb) ->> 'total', '5', 'el auxiliar ve las cinco abiertas');
select is((:'l1'::jsonb) ->> 'abiertas', '5', 'el contador de abiertas');
select is((:'l1'::jsonb) -> 'filas' -> 0 ->> 'nivel', 'ALTA', 'las ALTA van primero');
select is((select f -> 'estudiante' ->> 'apellidos' from jsonb_array_elements((:'l1'::jsonb) -> 'filas') f where f ->> 'id' = :'al_e1'), 'Aguilar',
  'con el nombre del estudiante');
select is((select f -> 'aula' ->> 'nombre' from jsonb_array_elements((:'l1'::jsonb) -> 'filas') f where f ->> 'id' = :'al_e1'), '3.º A', 'y su aula');
select is(((:'l1'::jsonb) -> 'filas' -> 0 -> 'cifras')::text, 'null', 'la lista no trae las cifras completas');
select is((select count(*)::int from jsonb_array_elements((:'l1'::jsonb) -> 'filas') f where f -> 'estudiante' = 'null'::jsonb), 1,
  'la alerta del aula va sin estudiante');
select is(api.alertas_listar('ABIERTA', 'FALTAS') ->> 'total', '2', 'filtro por tipo');
select is(api.alertas_listar('ABIERTA', null, 'ALTA') ->> 'total', '3', 'filtro por nivel');
select is(api.alertas_listar('ABIERTA', null, null, :'a3b') ->> 'total', '2', 'filtro por aula');
select is(api.alertas_listar('ABIERTA', null, null, null, :'e1') ->> 'total', '2', 'filtro por estudiante (abiertas)');
select is(api.alertas_listar(null, null, null, null, :'e1') ->> 'total', '3', 'sin estado, también la caducada');
select is(api.alertas_listar('CADUCADA') ->> 'total', '1', 'filtro por estado');
select is(api.alertas_listar('CADUCADA') ->> 'abiertas', '5', 'el contador no depende de los filtros');
select is(api.alertas_listar('ABIERTA', null, null, null, null, 2, 0) ->> 'limite', '2', 'límite');
select is(jsonb_array_length(api.alertas_listar('ABIERTA', null, null, null, null, 2, 4) -> 'filas'), 1, 'desplazamiento');
select is(api.alertas_listar('ABIERTA', null, null, null, null, 500, 0) ->> 'limite', '100', 'el límite no pasa de 100');
select throws_ok($$ select api.alertas_listar('OTRO') $$, 'PT422', null, 'estado inválido');
select throws_ok($$ select api.alertas_listar('ABIERTA', 'OTRO') $$, 'PT422', null, 'tipo inválido');
select throws_ok($$ select api.alertas_listar('ABIERTA', null, 'BAJA') $$, 'PT422', null, 'nivel inválido');

-- Detalle -----------------------------------------------------------------------------------------------
select api.alerta_detalle(:'al_e1') as d1 \gset
select is((:'d1'::jsonb) -> 'cifras' -> 'reciente' ->> 'x', '4', 'el detalle trae las cifras');
select is((:'d1'::jsonb) -> 'acciones' ->> 'revisar', 'true', 'el auxiliar puede revisar');
select is((:'d1'::jsonb) -> 'acciones' ->> 'descartar', 'true', 'y descartar');
select is(api.alerta_detalle(:'al_vieja') -> 'acciones' ->> 'revisar', 'false', 'una caducada no admite acciones');
select throws_ok($$ select api.alerta_detalle(gen_random_uuid()) $$, 'PT404', null, 'una alerta inexistente da 404');

-- Tutor: solo lectura de sus aulas de tutoría ---------------------------------------------------------------
select pg_temp.actuar_como(:'tutor', :'s_tutor');
select is(api.alertas_listar() ->> 'total', '3', 'el tutor ve las tres de 3.º A');
select is(api.alertas_listar() ->> 'abiertas', '3', 'y su contador cuenta solo esas');
select is(api.alertas_listar('ABIERTA', null, null, :'a3b') ->> 'total', '0', 'filtrar por otra aula no le muestra nada');
select is(api.alerta_detalle(:'al_e1') -> 'acciones' ->> 'revisar', 'false', 'el tutor no revisa');
select throws_ok(format($$ select api.alerta_detalle(%L) $$, :'al_e3'), 'PT404', null, 'una alerta de otra aula no existe para él');
select throws_ok(format($$ select api.alerta_revisar(gen_random_uuid(), %L, 'Nota') $$, :'al_e1'), 'PT403', null, 'el tutor no puede revisar');
select throws_ok(format($$ select api.alerta_descartar(gen_random_uuid(), %L, 'Motivo válido') $$, :'al_e1'), 'PT403', null, 'ni descartar');
select throws_ok($$ select api.alertas_recalcular(gen_random_uuid()) $$, 'PT403', null, 'ni recalcular');
select lives_ok($$ select api.alertas_estado() $$, 'pero sí ve el estado del cálculo');

-- Docente de curso y familia: nada ---------------------------------------------------------------------------
select pg_temp.actuar_como(:'curso', :'s_curso');
select throws_ok($$ select api.alertas_listar() $$, 'PT403', 'Solo los tutores consultan las alertas de sus aulas de tutoría.', 'el docente de curso no entra');
select throws_ok(format($$ select api.alerta_detalle(%L) $$, :'al_e1'), 'PT403', null, 'ni al detalle');
select throws_ok($$ select api.alertas_estado() $$, 'PT403', null, 'ni al estado');
select pg_temp.actuar_como(:'fam', :'s_fam');
select throws_ok($$ select api.alertas_listar() $$, 'PT403', null, 'la familia no ve alertas (E-26)');
select throws_ok(format($$ select api.alerta_detalle(%L) $$, :'al_e1'), 'PT403', null, 'ni su detalle');
select throws_ok(format($$ select api.alerta_revisar(gen_random_uuid(), %L, null) $$, :'al_e1'), 'PT403', null, 'ni las revisa');

-- Revisar (nota opcional) -------------------------------------------------------------------------------------
select pg_temp.actuar_como(:'aux', :'s_aux');
select throws_ok(format($$ select api.alerta_revisar(gen_random_uuid(), %L, repeat('a', 501)) $$, :'al_e1'), 'PT422', null,
  'la nota tiene un máximo de 500');
select api.alerta_revisar('bbbbbbbb-0000-0000-0000-000000000001', :'al_e1', '  Hablé con la familia  ') as rv \gset
select is((:'rv'::jsonb) ->> 'estado', 'REVISADA', 'queda revisada');
select is((:'rv'::jsonb) ->> 'nota', 'Hablé con la familia', 'con la nota recortada');
select is((:'rv'::jsonb) ->> 'cerrada_por', 'Nombre Apellido Prueba', 'y quién la revisó');
select is((:'rv'::jsonb) -> 'acciones' ->> 'revisar', 'false', 'ya no admite acciones');
select is(api.alerta_revisar('bbbbbbbb-0000-0000-0000-000000000001', :'al_e1', '  Hablé con la familia  '), :'rv'::jsonb,
  'el reintento devuelve lo mismo');
select throws_ok(format($$ select api.alerta_revisar('bbbbbbbb-0000-0000-0000-000000000001', %L, 'Otra nota') $$, :'al_e1'), 'PT409', null,
  'la misma operación con otro contenido es un conflicto');
select throws_ok(format($$ select api.alerta_revisar(gen_random_uuid(), %L, null) $$, :'al_e1'), 'PT409',
  'La alerta ya fue marcada como revisada por Nombre Apellido Prueba.', 'revisar una revisada se rechaza con quién lo hizo');
select throws_ok(format($$ select api.alerta_descartar(gen_random_uuid(), %L, 'Motivo válido') $$, :'al_e1'), 'PT409', null,
  'descartar una revisada también');
select is(api.alerta_revisar(gen_random_uuid(), :'al_e1r', null) ->> 'nota', null, 'la nota es opcional');
select is(api.alertas_listar() ->> 'abiertas', '3', 'quedan tres abiertas');
select is(api.alertas_listar('REVISADA') ->> 'total', '2', 'y dos revisadas');

-- Descartar (motivo obligatorio) ----------------------------------------------------------------------------------
select throws_ok(format($$ select api.alerta_descartar(gen_random_uuid(), %L, '') $$, :'al_e2'), 'PT422', null, 'descartar exige motivo');
select api.alerta_descartar('bbbbbbbb-0000-0000-0000-000000000002', :'al_e2', 'Ya tiene justificación en camino') as ds \gset
select is((:'ds'::jsonb) ->> 'estado', 'DESCARTADA', 'queda descartada');
select is((:'ds'::jsonb) ->> 'motivo', 'Ya tiene justificación en camino', 'con su motivo');
select throws_ok(format($$ select api.alerta_revisar(gen_random_uuid(), %L, null) $$, :'al_e2'), 'PT409',
  'La alerta ya fue descartada por Nombre Apellido Prueba.', 'revisar una descartada se rechaza');
select throws_ok(format($$ select api.alerta_revisar(gen_random_uuid(), %L, null) $$, :'al_vieja'), 'PT409',
  'La alerta ya caducó: el patrón dejó de cumplirse o el estudiante dejó el aula.', 'revisar una caducada se rechaza');
select throws_ok($$ select api.alerta_revisar(gen_random_uuid(), gen_random_uuid(), null) $$, 'PT404', null, 'una inexistente da 404');

-- Auditoría (invariante 10, N-176) -----------------------------------------------------------------------------
select pg_temp.actuar_como_postgres();
select is(pg_temp.n(format('select count(*) from app.auditoria where accion = ''alerta.revisar'' and entidad_id = %L and motivo = ''Hablé con la familia''', :'al_e1')), 1,
  'revisar queda en la auditoría con la nota como motivo');
select is(pg_temp.n(format('select count(*) from app.auditoria where accion = ''alerta.descartar'' and entidad_id = %L and motivo = ''Ya tiene justificación en camino''', :'al_e2')), 1,
  'descartar queda en la auditoría con su motivo');
select is(app.etiqueta_auditoria('alerta_asistencia', :'al_e1'), 'Aguilar, Ana (3.º A)', 'la auditoría legible nombra al estudiante y su aula');
select is(app.etiqueta_auditoria('alerta_asistencia', :'al_3b'), '3.º B', 'y el aula cuando la alerta es del aula');
select is(app.etiqueta_auditoria('alerta_configuracion', 'unico'), 'Alertas de asistencia', 'y la configuración');

-- Recalcular ahora (N-207) ------------------------------------------------------------------------------------------
select pg_temp.actuar_como(:'aux', :'s_aux');
select api.alertas_recalcular('bbbbbbbb-0000-0000-0000-000000000003') as rc \gset
select is((:'rc'::jsonb) ->> 'estado', 'HECHA', 'el auxiliar recalcula');
select is((:'rc'::jsonb) ->> 'estudiantes', '3', 'evaluó a los tres estudiantes');
select is(api.alertas_recalcular('bbbbbbbb-0000-0000-0000-000000000003'), :'rc'::jsonb, 'el reintento devuelve la misma ejecución');
select is(api.alertas_estado() -> 'ultima' ->> 'origen', 'MANUAL', 'el estado muestra la última ejecución, manual');
select is(api.alertas_estado() -> 'ultima' ->> 'actor', 'Nombre Apellido Prueba', 'con quién la pidió');
select is(api.alertas_estado() -> 'configuracion' ->> 'ventana_reciente', '10', 'y los parámetros (N-204)');
select pg_temp.actuar_como_postgres();
select is(pg_temp.n(format('select count(*) from app.auditoria where accion = ''alerta.recalcular'' and entidad_id = %L', (:'rc'::jsonb) ->> 'ejecucion_id')), 1,
  'recalcular queda en la auditoría');
select is(app.etiqueta_auditoria('alerta_ejecucion', (:'rc'::jsonb) ->> 'ejecucion_id'), 'Cálculo de alertas · ' || to_char(pg_temp.hoy(), 'DD/MM/YYYY'),
  'la auditoría legible nombra el cálculo');

-- Interruptor (N-207): solo el administrador, con motivo --------------------------------------------------------------
select pg_temp.actuar_como(:'aux', :'s_aux');
select throws_ok($$ select api.alertas_configurar(gen_random_uuid(), false, 'Motivo válido') $$, 'PT403', null, 'el auxiliar no apaga las alertas');
select pg_temp.actuar_como(:'admin', :'s_admin');
select throws_ok($$ select api.alertas_configurar(gen_random_uuid(), false, '') $$, 'PT422', null, 'apagarlas exige motivo');
select is(api.alertas_configurar(gen_random_uuid(), false, 'Pedido de la dirección') ->> 'activa', 'false', 'el administrador las apaga');
select is(api.alertas_estado() ->> 'activa', 'false', 'el estado lo refleja');
select is(api.alertas_recalcular(gen_random_uuid()) ->> 'estado', 'OMITIDA', 'apagadas, recalcular se omite');
select is(api.alertas_configurar(gen_random_uuid(), true, 'Se retoma') ->> 'activa', 'true', 'y las vuelve a encender');
select pg_temp.actuar_como_postgres();
select is(pg_temp.n('select count(*) from app.auditoria where accion = ''alerta.configurar'''), 2, 'cada cambio del interruptor queda en la auditoría');

select * from finish();
rollback;
