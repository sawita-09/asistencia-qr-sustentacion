-- Auditoría legible: filtros por tema, persona y procesos automáticos, y «sobre qué» (F13b; N-176, RF-AUD-01).
begin;
create extension if not exists pgtap with schema extensions;
\ir ../ayudantes/autenticacion.psql
select plan(25);

select pg_temp.crear_personal('admin@prueba.local', array['ADMIN']) as admin \gset
select pg_temp.crear_sesion(:'admin') as s_admin \gset
select pg_temp.crear_personal('aux@prueba.local', array['AUXILIAR']) as aux \gset
select pg_temp.crear_sesion(:'aux') as s_aux \gset
select pg_temp.crear_personal('tutor@prueba.local', array['DOCENTE']) as tutor \gset
select pg_temp.crear_sesion(:'tutor') as s_tutor \gset
update app.cuenta set nombres = 'Rosa', apellidos = 'García Paz' where id = :'tutor';

create function pg_temp.hoy() returns date language sql security definer set search_path = '' as $$ select app.fecha_escolar(); $$;
-- La primera fila con esa acción (y la entidad, si se indica) en la consulta del administrador.
create function pg_temp.fila(p jsonb, p_accion text) returns jsonb language sql as $$
  select f from jsonb_array_elements(p -> 'filas') f where f ->> 'accion' = p_accion limit 1; $$;

select pg_temp.actuar_como(:'admin', :'s_admin');
select extract(year from pg_temp.hoy())::int as y \gset
select api.anio_crear(gen_random_uuid(), :y, make_date(:y, 1, 2), make_date(:y, 12, 30)) ->> 'id' as anio \gset
select api.anio_activar(gen_random_uuid(), :'anio') is not null;
select api.aula_crear(gen_random_uuid(), :'anio', 1, 'A') ->> 'id' as a1a \gset
select api.asignacion_docente_crear(gen_random_uuid(), :'tutor', :'a1a', 'TUTORIA') is not null;
select api.personal_actualizar_datos(gen_random_uuid(), :'aux'::uuid, 'Luis', 'Benites Soto', 'Nombre mal escrito') is not null;
select pg_temp.actuar_como(:'aux', :'s_aux');
select (api.estudiante_registrar(gen_random_uuid(), 'Aguilar', 'Ana', '2012-05-01', 'DNI', '79100001', :'a1a', pg_temp.hoy())
        -> 'estudiante' ->> 'id') as e1 \gset
select api.credenciales_emitir(gen_random_uuid(), jsonb_build_array(
  jsonb_build_object('estudiante_id', :'e1', 'token_hash', encode(sha256(convert_to('TOKENAUDL1QQQQQQQQQQQQQQQ', 'UTF8')), 'hex'))),
  false, null, repeat('0', 64)) is not null;
select pg_temp.actuar_como_postgres();
insert into app.horario_version (apertura, entrada, tolerancia_minutos, limite_qr, salida_regular, fin_salida, motivo)
values (time '00:00', time '00:00', 0, time '23:58', time '23:58', time '23:59', 'Prueba');
select pg_temp.actuar_como(:'admin', :'s_admin');
select api.calendario_excepcion_crear(gen_random_uuid(), :'anio', pg_temp.hoy(), 'INSTITUCION', null, null, 'JORNADA_ESPECIAL', null, 'Prueba');
select pg_temp.actuar_como(:'aux', :'s_aux');
select api.asistencia_ingreso_manual(gen_random_uuid(), :'e1', pg_temp.hoy(), 'PUNTUAL') is not null;
-- Un proceso automático (pg_cron) también deja su rastro.
select pg_temp.actuar_como_postgres();
select app.iniciar_proceso_sistema('pg_cron:prueba');
select app.auditar('tarea.ejecutar_ahora', 'tarea_configuracion', null);
select set_config('app.proceso_sistema', '', true);

select count(*)::int as propias_aux from app.auditoria
 where actor_id = :'aux' and ocurrido_en >= (pg_temp.hoy()::timestamp at time zone 'America/Lima') \gset
select count(*)::int as sistema from app.auditoria
 where tipo_actor = 'SISTEMA' and ocurrido_en >= (pg_temp.hoy()::timestamp at time zone 'America/Lima') \gset

-- Privilegios: la firma anterior desaparece --------------------------------------------------------------------------
select hasnt_function('api', 'auditoria_consultar', array['date', 'date', 'text', 'text', 'text', 'integer', 'integer'],
  'la firma con «acción empieza con» ya no existe');
select ok(has_function_privilege('authenticated',
            'api.auditoria_consultar(date, date, text[], uuid, boolean, text, text, integer, integer)', 'EXECUTE')
          and not has_function_privilege('anon',
            'api.auditoria_consultar(date, date, text[], uuid, boolean, text, text, integer, integer)', 'EXECUTE'),
  'solo authenticated ejecuta la consulta nueva');

-- Administrador: filtros por tema, persona y procesos automáticos ----------------------------------------------------
select pg_temp.actuar_como(:'admin', :'s_admin');
select api.auditoria_consultar(pg_temp.hoy(), pg_temp.hoy(), p_limite => 100) as todo \gset
select api.auditoria_consultar(pg_temp.hoy(), pg_temp.hoy(), array['asistencia'], p_limite => 100) as asis \gset
select ok((:'asis'::jsonb ->> 'total')::int > 0
          and not exists (select 1 from jsonb_array_elements(:'asis'::jsonb -> 'filas') f
                           where split_part(f ->> 'accion', '.', 1) <> 'asistencia'),
  'por tema: solo las acciones de ese tema');
select is((api.auditoria_consultar(pg_temp.hoy(), pg_temp.hoy(), array['aula', 'anio']) ->> 'total')::int,
          (select count(*)::int from jsonb_array_elements(:'todo'::jsonb -> 'filas') f
            where split_part(f ->> 'accion', '.', 1) in ('aula', 'anio')),
  'varios temas a la vez');
select is((api.auditoria_consultar(pg_temp.hoy(), pg_temp.hoy(), array['asistenci']) ->> 'total')::int, 0,
  'el tema es el nombre completo, no un prefijo');
select is((api.auditoria_consultar(pg_temp.hoy(), pg_temp.hoy(), p_actor_id => :'aux') ->> 'total')::int, :propias_aux,
  'por persona: solo lo que hizo esa persona');
select is((api.auditoria_consultar(pg_temp.hoy(), pg_temp.hoy(), p_solo_sistema => true) ->> 'total')::int, :sistema,
  'procesos automáticos: solo lo que hizo el sistema');
select ok(:sistema > 0, 'la prueba incluye al menos un proceso automático');
select is((api.auditoria_consultar(pg_temp.hoy(), pg_temp.hoy(), p_entidad => 'cuenta', p_entidad_id => :'aux') ->> 'total')::int, 1,
  'el filtro por entidad se conserva (cambios en una cuenta)');
select throws_ok(format($$ select api.auditoria_consultar(%L, %L, p_actor_id => %L, p_solo_sistema => true) $$,
                        pg_temp.hoy(), pg_temp.hoy(), :'aux'), 'PT422', null,
  'persona y procesos automáticos a la vez no tienen sentido');
select throws_ok(format($$ select api.auditoria_consultar(%L, %L, array['asistencia; drop']) $$, pg_temp.hoy(), pg_temp.hoy()),
  'PT422', null, 'un tema con caracteres extraños se rechaza');

-- Cada fila: quién (con su id), y sobre qué ----------------------------------------------------------------------------
select is(pg_temp.fila(:'todo', 'asistencia.ingreso_manual') ->> 'actor_id', :'aux', 'la fila trae el id de quien lo hizo');
select is(pg_temp.fila(:'todo', 'asistencia.ingreso_manual') ->> 'objeto', 'Aguilar, Ana (1.º A)',
  'un ingreso dice de qué estudiante y en qué aula');
select is(pg_temp.fila(:'todo', 'estudiante.registrar') ->> 'objeto', 'Aguilar, Ana', 'un estudiante, por su nombre');
select is(pg_temp.fila(:'todo', 'aula.crear') ->> 'objeto', '1.º A', 'un aula, por su nombre');
select is(pg_temp.fila(:'todo', 'credencial.emitir') ->> 'objeto', 'Aguilar, Ana', 'un carnet, por su estudiante');
select is(pg_temp.fila(:'todo', 'asignacion_docente.crear') ->> 'objeto', 'Rosa García Paz · 1.º A',
  'una asignación docente: docente y aula');
select is(pg_temp.fila(:'todo', 'personal.actualizar_datos') ->> 'objeto', 'Luis Benites Soto', 'una cuenta, por su nombre');
select is(pg_temp.fila(:'todo', 'anio.crear') ->> 'objeto', 'Año ' || :y, 'un año escolar');
select is(pg_temp.fila(:'todo', 'tarea.ejecutar_ahora') -> 'objeto', 'null'::jsonb, 'sin entidad reconocible, sin objeto');
select ok(not exists (select 1 from jsonb_array_elements(:'todo'::jsonb -> 'filas') f where f ->> 'objeto' like '%79100001%'),
  'el objeto nunca muestra el DNI');

-- Auxiliar: solo su propia actividad (§5, N-176) -----------------------------------------------------------------------
select pg_temp.actuar_como(:'aux', :'s_aux');
select is((api.auditoria_consultar(pg_temp.hoy(), pg_temp.hoy(), p_actor_id => :'aux') ->> 'total')::int, :propias_aux,
  'el auxiliar puede pedir su propia actividad');
select is((api.auditoria_consultar(pg_temp.hoy(), pg_temp.hoy(), array['personal']) ->> 'total')::int, 0,
  'con un tema, sigue viendo solo lo suyo (el cambio de su nombre lo hizo el administrador)');
select throws_ok(format($$ select api.auditoria_consultar(%L, %L, p_actor_id => %L) $$, pg_temp.hoy(), pg_temp.hoy(), :'admin'),
  'PT403', null, 'pedir la actividad de otra persona se rechaza (no se responde vacío)');
select throws_ok(format($$ select api.auditoria_consultar(%L, %L, p_solo_sistema => true) $$, pg_temp.hoy(), pg_temp.hoy()),
  'PT403', null, 'y los procesos automáticos tampoco');

select * from finish();
rollback;
