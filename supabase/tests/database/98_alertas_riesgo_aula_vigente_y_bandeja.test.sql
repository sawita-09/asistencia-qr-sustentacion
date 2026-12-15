-- Quién ve las alertas y el riesgo de un estudiante que cambió de aula, y bandeja sin las revisadas
-- viejas (revisión del 12-12-2026, hallazgos 45 y 45b; decisiones de la responsable).
--   · Alerta abierta: la ve la tutora del aula vigente hoy, aunque guarde el aula anterior.
--   · Alerta cerrada: la ve la tutora del aula en la que estaba el estudiante el día en que se cerró.
--   · Riesgo: lo ve la tutora del aula vigente.
--   · La bandeja oculta las revisadas o descartadas hace más de 30 días, salvo al pedir las de un
--     estudiante (ficha → «Ver todas sus alertas»). Las abiertas y las caducadas no se ocultan.
-- Año en curso: Movido estuvo en 3.º A desde el 1 de enero y pasa a 3.º B hoy. El 1 de enero no hay un
-- «ayer» en el mismo año escolar (api.anio_crear exige un solo año calendario): ese día se salta.
begin;
create extension if not exists pgtap with schema extensions;
\ir ../ayudantes/autenticacion.psql
select plan(33);

select pg_temp.crear_personal('admin@prueba.local', array['ADMIN']) as admin \gset
select pg_temp.crear_sesion(:'admin') as s_admin \gset
select pg_temp.crear_personal('tutora.a@prueba.local', array['DOCENTE']) as tut_a \gset
select pg_temp.crear_sesion(:'tut_a') as s_tut_a \gset
select pg_temp.crear_personal('tutora.b@prueba.local', array['DOCENTE']) as tut_b \gset
select pg_temp.crear_sesion(:'tut_b') as s_tut_b \gset

create function pg_temp.hoy() returns date language sql security definer set search_path = '' as $$ select app.fecha_escolar(); $$;

select to_char(pg_temp.hoy(), 'MM-DD') = '01-01' as primero_de_enero \gset
\if :primero_de_enero
select skip('El 1 de enero no hay un día anterior dentro del mismo año escolar', 33);
\else
select pg_temp.actuar_como(:'admin', :'s_admin');
select pg_temp.hoy() as hoy \gset
select extract(year from pg_temp.hoy())::int as y \gset
select api.anio_crear(gen_random_uuid(), :y, make_date(:y, 1, 1), make_date(:y, 12, 31)) ->> 'id' as anio \gset
select api.anio_activar(gen_random_uuid(), :'anio');
select api.aula_crear(gen_random_uuid(), :'anio', 3, 'A') ->> 'id' as a3a \gset
select api.aula_crear(gen_random_uuid(), :'anio', 3, 'B') ->> 'id' as a3b \gset
select api.asignacion_docente_crear(gen_random_uuid(), :'tut_a', :'a3a', 'TUTORIA');
select api.asignacion_docente_crear(gen_random_uuid(), :'tut_b', :'a3b', 'TUTORIA');
select (api.estudiante_registrar(gen_random_uuid(), 'Movido', 'Ana', '2011-05-01', 'DNI', '78000011', :'a3a', make_date(:y, 1, 1))
        -> 'estudiante' ->> 'id') as mov \gset
select (api.estudiante_registrar(gen_random_uuid(), 'Fijo', 'Luis', '2011-06-01', 'DNI', '78000012', :'a3a', make_date(:y, 1, 1))
        -> 'estudiante' ->> 'id') as fijo \gset

-- Cambio de aula desde hoy (directo en la tabla, como el ayudante de las alertas).
select pg_temp.actuar_como_postgres();
select upper(vigencia) as fin_asig from app.asignacion_estudiante where estudiante_id = :'mov' \gset
update app.asignacion_estudiante set vigencia = daterange(lower(vigencia), :'hoy'::date) where estudiante_id = :'mov';
insert into app.asignacion_estudiante (estudiante_id, aula_id, anio_id, vigencia, origen, asignacion_anterior_id, registrada_por)
select :'mov', :'a3b', :'anio', daterange(:'hoy'::date, :'fin_asig'::date), 'CAMBIO_AULA', s.id, :'admin'
  from app.asignacion_estudiante s where s.estudiante_id = :'mov';

-- Alertas guardadas con el aula de antes (3.º A), como quedan hasta que el cálculo las actualiza.
insert into app.alerta_ejecucion (id, fecha, origen, estado, estudiantes, aulas, nuevas)
values ('aaaaaaaa-0000-0000-0000-000000000098', :'hoy', 'PG_CRON', 'HECHA', 2, 2, 5);
create function pg_temp.alerta(p_tipo text, p_estudiante uuid, p_estado text, p_hasta date, p_cerrada_hace int default 0)
returns uuid language sql as $$
  insert into app.alerta_asistencia (tipo, anio_id, aula_id, estudiante_id, estado, nivel, desde, hasta, cifras, explicacion,
                                     ejecucion_id, cerrada_en, cerrada_por, motivo, motivo_caducidad)
  select p_tipo, x.anio_id, x.id, p_estudiante, p_estado, 'MEDIA', p_hasta - 10, p_hasta,
         jsonb_build_object('racha', 3), 'Explicación de prueba', 'aaaaaaaa-0000-0000-0000-000000000098',
         case when p_estado <> 'ABIERTA' then now() - make_interval(days => p_cerrada_hace) end,
         case when p_estado in ('REVISADA', 'DESCARTADA') then (select id from app.cuenta where tipo = 'PERSONAL' limit 1) end,
         case when p_estado = 'DESCARTADA' then 'Falsa alarma' end,
         case when p_estado = 'CADUCADA' then 'YA_NO_SE_CUMPLE' end
    from app.aula x where x.grado = 3 and x.seccion = 'A' and x.anio_id = (select id from app.anio_escolar where estado = 'ACTIVO')
  returning id; $$;
-- Revisada ayer (antes del cambio); abierta; y revisada hoy sobre días de antes del cambio (la tutora
-- nueva ya la veía abierta: no se le va al marcarla revisada).
select pg_temp.alerta('RACHA_FALTAS', :'mov', 'REVISADA', :'hoy'::date - 1, 1) as al_antes \gset
select pg_temp.alerta('FALTAS', :'mov', 'ABIERTA', :'hoy'::date - 1) as al_abierta \gset
select pg_temp.alerta('TARDANZAS', :'mov', 'REVISADA', :'hoy'::date - 1, 0) as al_despues \gset
-- Fijo (siempre en 3.º A): revisadas y descartadas viejas y recientes, una caducada vieja y una abierta.
select pg_temp.alerta('FALTAS', :'fijo', 'REVISADA', :'hoy'::date - 1, 31) as al_rev_vieja \gset
select pg_temp.alerta('TARDANZAS', :'fijo', 'DESCARTADA', :'hoy'::date - 1, 31) as al_des_vieja \gset
select pg_temp.alerta('RACHA_FALTAS', :'fijo', 'REVISADA', :'hoy'::date - 1, 29) as al_rev_reciente \gset
select pg_temp.alerta('DIA_FALTAS', :'fijo', 'CADUCADA', :'hoy'::date - 1, 40) as al_cad_vieja \gset
select pg_temp.alerta('RACHA_FALTAS', :'fijo', 'ABIERTA', :'hoy'::date - 1) as al_fijo_abierta \gset

create function pg_temp.ids(p jsonb) returns text[] language sql as $$
  select coalesce(array_agg(f ->> 'id' order by f ->> 'id'), '{}') from jsonb_array_elements(p -> 'filas') f; $$;
create function pg_temp.tiene(p jsonb, p_id text) returns boolean language sql as $$
  select p_id = any (pg_temp.ids(p)); $$;

-- Funciones de apoyo ------------------------------------------------------------------------------------
select is(app.aula_estudiante_en(:'mov', :'anio', :'hoy'::date - 1)::text, :'a3a', 'ayer Movido estaba en 3.º A');
select is(app.aula_estudiante_en(:'mov', :'anio', :'hoy'::date)::text, :'a3b', 'hoy está en 3.º B');

-- Tutora de 3.º B (aula nueva) ------------------------------------------------------------------------------
select pg_temp.actuar_como(:'tut_b', :'s_tut_b');
select api.alertas_listar(null) as lb \gset
select ok(pg_temp.tiene(:'lb', :'al_abierta'), 'la tutora nueva ve la alerta abierta aunque guarde el aula anterior');
select ok(pg_temp.tiene(:'lb', :'al_despues'), 've la que se revisó desde el cambio, aunque hable de días anteriores');
select ok(not pg_temp.tiene(:'lb', :'al_antes'), 'no ve la revisada de antes del cambio');
select ok(not pg_temp.tiene(:'lb', :'al_fijo_abierta'), 'no ve las de un estudiante de otra aula');
select is((select f -> 'aula' ->> 'id' from jsonb_array_elements((:'lb'::jsonb) -> 'filas') f where f ->> 'id' = :'al_abierta'),
  :'a3b', 'la abierta se muestra con el aula vigente');
select is((api.alertas_listar() ->> 'abiertas')::int, 1, 'su contador de abiertas cuenta la del estudiante que llegó');
select is(api.alerta_detalle(:'al_abierta') ->> 'id', :'al_abierta', 'abre el detalle de la abierta');
select throws_ok(format($$ select api.alerta_detalle(%L) $$, :'al_antes'), 'PT404', null,
  'el detalle de la revisada de antes del cambio no existe para ella');
select ok(pg_temp.tiene(api.alertas_listar(null, null, null, :'a3b'), :'al_abierta'), 'el filtro por aula usa el aula vigente');

-- Tutora de 3.º A (aula anterior) ----------------------------------------------------------------------------
select pg_temp.actuar_como(:'tut_a', :'s_tut_a');
select api.alertas_listar(null) as la \gset
select ok(pg_temp.tiene(:'la', :'al_antes'), 'la tutora anterior conserva la revisada de antes del cambio');
select is((select f -> 'aula' ->> 'id' from jsonb_array_elements((:'la'::jsonb) -> 'filas') f where f ->> 'id' = :'al_antes'),
  :'a3a', 'la de antes del cambio se muestra con el aula de entonces');
select ok(not pg_temp.tiene(:'la', :'al_abierta'), 'ya no ve la abierta del estudiante que se fue');
select ok(not pg_temp.tiene(:'la', :'al_despues'), 'ni la que se revisó después del cambio');
select ok(pg_temp.tiene(:'la', :'al_fijo_abierta'), 'sigue viendo las de su estudiante');
select throws_ok(format($$ select api.alerta_detalle(%L) $$, :'al_abierta'), 'PT404', null,
  'el detalle de la abierta ya no existe para ella');

-- Administrador: ve todo; bandeja sin revisadas ni descartadas viejas (45b) ---------------------------------
select pg_temp.actuar_como(:'admin', :'s_admin');
select api.alertas_listar(null) as lt \gset
select ok(pg_temp.tiene(:'lt', :'al_antes') and pg_temp.tiene(:'lt', :'al_abierta') and pg_temp.tiene(:'lt', :'al_despues'),
  'el administrador ve las tres del estudiante que cambió de aula');
select ok(not pg_temp.tiene(:'lt', :'al_rev_vieja'), 'la bandeja oculta la revisada hace 31 días');
select ok(not pg_temp.tiene(:'lt', :'al_des_vieja'), 'la bandeja oculta la descartada hace 31 días');
select ok(pg_temp.tiene(:'lt', :'al_rev_reciente'), 'muestra la revisada hace 29 días');
select ok(pg_temp.tiene(:'lt', :'al_cad_vieja'), 'las caducadas no se ocultan');
select ok(pg_temp.tiene(:'lt', :'al_fijo_abierta'), 'las abiertas nunca se ocultan');
select ok(not pg_temp.tiene(api.alertas_listar('REVISADA'), :'al_rev_vieja'), 'tampoco aparece filtrando por revisadas');
select ok(pg_temp.tiene(api.alertas_listar(null, null, null, null, :'fijo'), :'al_rev_vieja')
          and pg_temp.tiene(api.alertas_listar(null, null, null, null, :'fijo'), :'al_des_vieja'),
  'con las alertas de un estudiante (ficha) se ven todas, también las viejas');
select is(api.alerta_detalle(:'al_rev_vieja') ->> 'estado', 'REVISADA', 'su detalle sigue disponible');

-- Riesgo: lo ve la tutora del aula vigente ------------------------------------------------------------------
select pg_temp.actuar_como_postgres();
select is((select count(*)::int from app.alerta_asistencia), 8, 'no se borró ninguna alerta');
insert into app.prediccion_estudiante (estudiante_id, anio_id, aula_id, modelo_id, fecha, dias, probabilidad, nivel,
                                       caracteristicas, factores, calculada_en)
select :'mov', :'anio', :'a3a', m.id, :'hoy'::date - 1, 40, 0.55, 'ALTO', '{}', '[]', now()
  from app.prediccion_modelo m where m.activo;

select pg_temp.actuar_como(:'tut_b', :'s_tut_b');
select api.riesgo_listar() as rb \gset
select is((:'rb'::jsonb) -> 'filas' -> 0 -> 'estudiante' ->> 'id', :'mov', 'la tutora nueva ve el riesgo del estudiante que llegó');
select is((:'rb'::jsonb) -> 'filas' -> 0 -> 'aula' ->> 'id', :'a3b', 'con su aula vigente');
select is(api.riesgo_estudiante(:'mov') -> 'prediccion' ->> 'nivel', 'ALTO', 'y lo ve en su ficha');
select is((api.riesgo_listar(false, :'a3b') ->> 'total')::int, 1, 'el filtro por aula usa el aula vigente');

select pg_temp.actuar_como(:'tut_a', :'s_tut_a');
select is((api.riesgo_listar() ->> 'total')::int, 0, 'la tutora anterior ya no lo ve en la lista');
select throws_ok(format($$ select api.riesgo_estudiante(%L) $$, :'mov'), 'PT404', null, 'ni en la ficha');
\endif

select * from finish();
rollback;
