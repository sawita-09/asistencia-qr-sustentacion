-- Incidencias docentes: consultas, acciones y contador (RF-INC-01 a 04, §5, N-92, N-93, N-94, N-96).
begin;
create extension if not exists pgtap with schema extensions;
\ir ../ayudantes/autenticacion.psql
select plan(31);

select pg_temp.crear_personal('admin@prueba.local', array['ADMIN']) as admin \gset
select pg_temp.crear_sesion(:'admin') as s_admin \gset
select pg_temp.crear_personal('aux@prueba.local', array['AUXILIAR']) as aux \gset
select pg_temp.crear_sesion(:'aux') as s_aux \gset
select pg_temp.crear_personal('aux2@prueba.local', array['AUXILIAR']) as aux2 \gset
select pg_temp.crear_sesion(:'aux2') as s_aux2 \gset
select pg_temp.crear_personal('doc@prueba.local', array['DOCENTE']) as doc \gset
select pg_temp.crear_sesion(:'doc') as s_doc \gset
select pg_temp.crear_personal('doc2@prueba.local', array['DOCENTE']) as doc2 \gset
select pg_temp.crear_sesion(:'doc2') as s_doc2 \gset

create function pg_temp.hoy() returns date language sql security definer set search_path = '' as $$ select app.fecha_escolar(); $$;
create function pg_temp.ayer() returns date language sql security definer set search_path = '' as $$ select app.fecha_escolar() - 1; $$;

select pg_temp.actuar_como(:'admin', :'s_admin');
select extract(year from pg_temp.hoy())::int as y \gset
select api.anio_crear(gen_random_uuid(), :y, make_date(:y, 1, 2), make_date(:y, 12, 30)) as anio_json \gset
select (:'anio_json'::jsonb) ->> 'id' as anio \gset
select ((:'anio_json'::jsonb) ->> 'inicio')::date as inicio \gset
select api.anio_activar(gen_random_uuid(), :'anio');
select api.aula_crear(gen_random_uuid(), :'anio', 1, 'A') ->> 'id' as a1a \gset
select api.aula_crear(gen_random_uuid(), :'anio', 1, 'B') ->> 'id' as a1b \gset
select api.asignacion_docente_crear(gen_random_uuid(), :'doc', :'a1a', 'CURSO');
select api.asignacion_docente_crear(gen_random_uuid(), :'doc2', :'a1a', 'CURSO');
select pg_temp.actuar_como(:'aux', :'s_aux');
select api.estudiante_registrar(gen_random_uuid(), 'Quispe', 'Ana', '2012-05-01', 'DNI', '70000001', :'a1a', :'inicio') -> 'estudiante' ->> 'id' as e1 \gset
select api.estudiante_registrar(gen_random_uuid(), 'Rojas', 'Luis', '2012-06-01', 'DNI', '70000002', :'a1a', :'inicio') -> 'estudiante' ->> 'id' as e2 \gset
select api.estudiante_registrar(gen_random_uuid(), 'Salas', 'Eva', '2012-07-01', 'DNI', '70000003', :'a1b', :'inicio') -> 'estudiante' ->> 'id' as e3 \gset

-- Casos: i1 de doc solo para aux (pendiente); i2 de doc para todos (asumido por aux2); i3 de doc2 para aux.
select pg_temp.actuar_como(:'doc', :'s_doc');
select api.incidencia_crear(gen_random_uuid(), :'a1a', array[:'e1']::uuid[], 'Arte', pg_temp.ayer(), '09:00', 'Primera', false,
  array[:'aux']::uuid[]) -> 'incidencia' ->> 'id' as i1 \gset
select api.incidencia_crear(gen_random_uuid(), :'a1a', array[:'e2']::uuid[], 'Arte', pg_temp.ayer(), '10:00', 'Segunda', true)
  -> 'incidencia' ->> 'id' as i2 \gset
select pg_temp.actuar_como(:'doc2', :'s_doc2');
select api.incidencia_crear(gen_random_uuid(), :'a1a', array[:'e2']::uuid[], 'Música', pg_temp.ayer(), '11:00', 'Tercera', false,
  array[:'aux']::uuid[]) -> 'incidencia' ->> 'id' as i3 \gset
select pg_temp.actuar_como(:'aux2', :'s_aux2');
select api.incidencia_asumir(gen_random_uuid(), :'i2');

-- Lista según el rol (matriz §5) -------------------------------------------------------------------------------
create function pg_temp.ids(p jsonb) returns text language sql as $$
  select coalesce(string_agg(x ->> 'curso' || ':' || (x ->> 'observacion'), ',' order by x ->> 'observacion'), '')
    from jsonb_array_elements(p -> 'incidencias') x; $$;
select pg_temp.actuar_como(:'doc', :'s_doc');
select is(api.incidencias_listar() ->> 'vista', 'PROPIAS', 'el docente ve por defecto las suyas');
select is(pg_temp.ids(api.incidencias_listar()), 'Arte:Primera,Arte:Segunda', '…y solo las suyas');
select throws_ok($$ select api.incidencias_listar('TODAS') $$, 'PT403', null, 'el docente no pide todas');
select throws_ok($$ select api.incidencias_listar('RECIBIDAS') $$, 'PT403', null, '…ni las recibidas');
select pg_temp.actuar_como(:'aux', :'s_aux');
select is(api.incidencias_listar() ->> 'vista', 'RECIBIDAS', 'el auxiliar ve por defecto las que recibe');
select is(pg_temp.ids(api.incidencias_listar()), 'Arte:Primera,Arte:Segunda,Música:Tercera', '…incluida la que asumió otro (N-88)');
select is(pg_temp.ids(api.incidencias_listar(null, 'PENDIENTE')), 'Arte:Primera,Música:Tercera', 'filtra por estado');
select throws_ok($$ select api.incidencias_listar(null, 'LEIDA') $$, 'PT422', null, 'un estado inexistente se rechaza');
select pg_temp.actuar_como(:'aux2', :'s_aux2');
select is(pg_temp.ids(api.incidencias_listar()), 'Arte:Segunda', 'otro auxiliar ve solo lo que recibe');
select pg_temp.actuar_como(:'admin', :'s_admin');
select is(api.incidencias_listar() ->> 'vista', 'TODAS', 'el administrador ve por defecto todas');
select is(jsonb_array_length(api.incidencias_listar() -> 'incidencias'), 3, '…las tres');
select is(api.incidencias_listar() -> 'incidencias' -> 0 ->> 'estado', 'PENDIENTE', 'las pendientes van primero');

-- Acciones (cada comando las vuelve a comprobar) ----------------------------------------------------------------
create function pg_temp.acciones(p jsonb) returns text language sql as $$
  select coalesce(string_agg(k, ',' order by k), '') from jsonb_each(p -> 'acciones') a(k, v) where v = 'true'; $$;
select is(pg_temp.acciones(api.incidencia_detalle(:'i2')), 'reasignar', 'el administrador solo reasigna (N-96)');
select pg_temp.actuar_como(:'doc', :'s_doc');
select is(pg_temp.acciones(api.incidencia_detalle(:'i1')), 'cancelar,editar', 'el autor edita y cancela una pendiente');
select is(pg_temp.acciones(api.incidencia_detalle(:'i2')), 'anadir_nota', '…y en atención solo añade información');
select pg_temp.actuar_como(:'aux', :'s_aux');
select is(pg_temp.acciones(api.incidencia_detalle(:'i1')), 'asumir', 'un destinatario puede asumir una pendiente');
select is(pg_temp.acciones(api.incidencia_detalle(:'i2')), '', '…pero nada en la que asumió otro');
select pg_temp.actuar_como(:'aux2', :'s_aux2');
select is(pg_temp.acciones(api.incidencia_detalle(:'i2')), 'reasignar,resolver', 'el responsable resuelve y reasigna');
select ok(jsonb_array_length(api.incidencia_detalle(:'i2') -> 'auxiliares') = 2, '…con los auxiliares activos para reasignar');
select pg_temp.actuar_como(:'aux', :'s_aux');
select is(api.incidencia_detalle(:'i2') -> 'auxiliares', 'null'::jsonb, 'sin permiso de reasignar no recibe la lista');

-- Detalle e historial --------------------------------------------------------------------------------------------
select is((select string_agg(x ->> 'tipo', ',') from jsonb_array_elements(api.incidencia_detalle(:'i2') -> 'historial') x),
  'CREADA,ASUMIDA', 'el detalle trae el historial');
select pg_temp.actuar_como(:'doc2', :'s_doc2');
select throws_ok(format($$ select api.incidencia_detalle(%L) $$, :'i1'), 'PT404', null, 'otro docente no ve el detalle ajeno');

-- Contador del menú (N-93) ---------------------------------------------------------------------------------------
select pg_temp.actuar_como(:'aux', :'s_aux');
select is((api.incidencias_contador() ->> 'por_asumir')::int, 2, 'el auxiliar ve cuántas puede asumir');
select pg_temp.actuar_como(:'doc', :'s_doc');
select is((api.incidencias_contador() ->> 'por_asumir')::int, 0, 'el docente no tiene nada por asumir');

-- Aviso previo de duplicado (N-92) -------------------------------------------------------------------------------
select is(jsonb_array_length(api.incidencia_duplicados(:'a1a', pg_temp.ayer(), array[:'e1', :'e2']::uuid[]) -> 'advertencias'), 2,
  'avisa de cada estudiante con un caso abierto');
select is(jsonb_array_length(api.incidencia_duplicados(:'a1a', pg_temp.ayer(), array[:'e1']::uuid[], :'i1') -> 'advertencias'), 0,
  'al editar no se cuenta el propio caso');
select throws_ok(format($$ select api.incidencia_duplicados(%L, pg_temp.ayer(), array[%L]::uuid[]) $$, :'a1b', :'e3'),
  'PT403', null, 'no consulta aulas que no tiene asignadas');

-- Opciones del formulario ----------------------------------------------------------------------------------------
select is((select string_agg(x ->> 'nombre', ',') from jsonb_array_elements(api.incidencia_opciones() -> 'aulas') x), '1.º A',
  'las aulas asignadas del docente');
select is((select string_agg(x ->> 'apellidos', ',') from jsonb_array_elements(api.incidencia_opciones() -> 'aulas' -> 0 -> 'estudiantes') x),
  'Quispe,Rojas', 'con sus estudiantes');
select is((select count(*)::int from jsonb_array_elements(api.incidencia_opciones() -> 'aulas' -> 0 -> 'estudiantes') x
            where x ? 'documento' or x ? 'fecha_nacimiento'), 0, 'sin documento ni fecha de nacimiento');

-- Año cerrado: solo consulta (N-94) ------------------------------------------------------------------------------
select pg_temp.actuar_como_postgres();
update app.anio_escolar set estado = 'CERRADO' where id = :'anio';
select pg_temp.actuar_como(:'aux', :'s_aux');
select is(pg_temp.acciones(api.incidencia_detalle(:'i1')), '', 'en un año cerrado no se ofrece ninguna acción');

select * from finish();
rollback;
