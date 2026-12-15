-- Anular una asignación docente registrada por error (hallazgo 9 de la revisión del
-- 11/12-12-2026): solo el administrador, con motivo; solo si no empezó, o si empezó hoy y el
-- docente no registró nada hoy en esa aula. La fila se borra y queda completa en la auditoría.
begin;
create extension if not exists pgtap with schema extensions;
\ir ../ayudantes/autenticacion.psql
select plan(18);

select pg_temp.crear_personal('admin@prueba.local', array['ADMIN']) as admin \gset
select pg_temp.crear_sesion(:'admin') as s_admin \gset
select pg_temp.crear_personal('aux@prueba.local', array['AUXILIAR']) as aux \gset
select pg_temp.crear_sesion(:'aux') as s_aux \gset
select pg_temp.crear_personal('doc@prueba.local', array['DOCENTE']) as doc \gset
select pg_temp.crear_sesion(:'doc') as s_doc \gset

create function pg_temp.existe(p uuid) returns boolean language sql security definer set search_path = '' as $$
  select exists (select 1 from app.asignacion_docente where id = p); $$;
create function pg_temp.asignadas(p_cuenta uuid, p_fecha date) returns int language sql security definer set search_path = '' as $$
  select count(*)::int from app.aulas_asignadas(p_cuenta, p_fecha); $$;
create function pg_temp.anular(p_id uuid, p_motivo text default 'Se registró en el aula equivocada') returns jsonb language sql as $$
  select api.asignacion_docente_anular(gen_random_uuid(), p_id, p_motivo); $$;

select app.fecha_escolar() as hoy \gset
select extract(year from :'hoy'::date)::int as y \gset

select pg_temp.actuar_como(:'admin', :'s_admin');
select api.anio_crear(gen_random_uuid(), :y, make_date(:y, 1, 1), make_date(:y, 12, 31)) ->> 'id' as anio \gset
select api.anio_activar(gen_random_uuid(), :'anio');
select api.aula_crear(gen_random_uuid(), :'anio', 1, 'A') ->> 'id' as a1a \gset
select api.aula_crear(gen_random_uuid(), :'anio', 1, 'B') ->> 'id' as a1b \gset
select api.aula_crear(gen_random_uuid(), :'anio', 2, 'A') ->> 'id' as a2a \gset
-- El año siguiente (en preparación): sus asignaciones todavía no empiezan, sea cual sea hoy.
select api.anio_crear(gen_random_uuid(), :y + 1, make_date(:y + 1, 1, 1), make_date(:y + 1, 12, 31)) ->> 'id' as anio2 \gset
select api.aula_crear(gen_random_uuid(), :'anio2', 3, 'A') ->> 'id' as a3a \gset

select api.asignacion_docente_crear(gen_random_uuid(), :'doc', :'a3a', 'TUTORIA') ->> 'id' as futura \gset
select api.asignacion_docente_crear(gen_random_uuid(), :'doc', :'a1a', 'CURSO', :'hoy') ->> 'id' as hoy_sin \gset
select api.asignacion_docente_crear(gen_random_uuid(), :'doc', :'a1b', 'CURSO', :'hoy') ->> 'id' as hoy_con \gset
select api.asignacion_docente_crear(gen_random_uuid(), :'doc', :'a2a', 'CURSO', :'hoy') ->> 'id' as empezada \gset
select pg_temp.actuar_como_postgres();
-- Empezó ayer (se ajusta a mano: así vale también el 1 de enero).
update app.asignacion_docente set vigencia = daterange((:'hoy'::date - 1), upper(vigencia)) where id = :'empezada';
insert into app.horario_version (apertura, entrada, tolerancia_minutos, limite_qr, salida_regular, fin_salida, motivo)
values (time '00:00', time '07:30', 0, time '23:57', time '23:58', time '23:59', 'Prueba');

-- El docente registra hoy una incidencia en 1.º B (y nada en 1.º A).
select pg_temp.actuar_como(:'aux', :'s_aux');
select (api.estudiante_registrar(gen_random_uuid(), 'Aguilar', 'Ana', '2012-05-01', 'DNI', '79600001', :'a1b', make_date(:y, 1, 1))
        -> 'estudiante' ->> 'id') as e1 \gset
select pg_temp.actuar_como(:'doc', :'s_doc');
select api.incidencia_crear(gen_random_uuid(), :'a1b', array[:'e1']::uuid[], 'Arte', :'hoy', '00:00', 'Conversaba en clase', true);

-- Permisos y validaciones ----------------------------------------------------------------------------------
select throws_ok(format($$ select pg_temp.anular(%L) $$, :'futura'), 'PT403', null, 'el docente no anula asignaciones');
select pg_temp.actuar_como(:'aux', :'s_aux');
select throws_ok(format($$ select pg_temp.anular(%L) $$, :'futura'), 'PT403', null, 'el auxiliar tampoco');
select pg_temp.actuar_como(:'admin', :'s_admin');
select throws_ok(format($$ select pg_temp.anular(%L, ' ') $$, :'futura'), 'PT422', null, 'anular exige motivo');
select throws_ok($$ select pg_temp.anular(gen_random_uuid()) $$, 'PT404', 'No existe esa asignación docente.', 'una asignación que no existe');

-- Ya empezada o con actividad hoy: no ---------------------------------------------------------------------
select throws_ok(format($$ select pg_temp.anular(%L) $$, :'empezada'), 'PT409',
  'Esta asignación empezó el ' || to_char(:'hoy'::date - 1, 'DD/MM/YYYY') || ': ya no se puede anular. Usa «Terminar antes».',
  'una asignación que empezó antes de hoy no se anula');
select throws_ok(format($$ select pg_temp.anular(%L) $$, :'hoy_con'), 'PT409',
  'El docente ya registró algo hoy en esta aula: no se puede anular. Usa «Terminar antes».',
  'una que empezó hoy, si el docente ya registró algo en esa aula, tampoco');
select ok(pg_temp.existe(:'empezada') and pg_temp.existe(:'hoy_con'), 'y las dos siguen');

-- No empezó, o empezó hoy sin actividad en esa aula: se anula ---------------------------------------------
select api.asignacion_docente_anular('eeeeeeee-0000-0000-0000-000000000961', :'futura', 'Era para otro docente') as r1 \gset
select is((:'r1'::jsonb) -> 'aula' ->> 'nombre', '3.º A', 'una asignación que no empezó se anula y se devuelve cómo era');
select ok(not pg_temp.existe(:'futura'), 'la fila se elimina');
select is(api.asignacion_docente_anular('eeeeeeee-0000-0000-0000-000000000961', :'futura', 'Era para otro docente'), :'r1'::jsonb,
  'el reintento devuelve lo mismo');
select is((pg_temp.anular(:'hoy_sin')) ->> 'id', :'hoy_sin', 'una que empezó hoy sin nada registrado en esa aula se anula');
select is(pg_temp.asignadas(:'doc', :'hoy'), 2, 'el docente ya no tiene esa aula');
select throws_ok(format($$ select pg_temp.anular(%L) $$, :'hoy_sin'), 'PT404', null, 'anulada, ya no existe');

-- Auditoría --------------------------------------------------------------------------------------------------
select pg_temp.actuar_como_postgres();
select is((select count(*)::int from app.auditoria where accion = 'asignacion_docente.anular'), 2, 'cada anulación queda auditada');
select is((select motivo from app.auditoria where accion = 'asignacion_docente.anular' and entidad_id = :'futura'),
  'Era para otro docente', '…con su motivo');
select is((select antes -> 'fila' ->> 'creada_por' from app.auditoria where accion = 'asignacion_docente.anular' and entidad_id = :'futura'),
  :'admin', '…y la fila completa (quién la creó)');
select is((select despues from app.auditoria where accion = 'asignacion_docente.anular' and entidad_id = :'futura'), null,
  '…sin «después»: ya no existe');

-- Otra asignación del mismo docente y aula ya se puede crear (no hay solape) -----------------------------
select pg_temp.actuar_como(:'admin', :'s_admin');
select ok(api.asignacion_docente_crear(gen_random_uuid(), :'doc', :'a1a', 'CURSO', :'hoy') ->> 'id' is not null,
  'después de anularla se crea la correcta');

select * from finish();
rollback;
