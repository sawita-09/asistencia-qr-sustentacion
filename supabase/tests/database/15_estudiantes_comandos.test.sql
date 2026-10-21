-- Estudiantes: comandos (RF-EST-02, 03, 05, 06, 07, 08 · invariantes 1, 2, 4, 10 · E-05, E-06).
begin;
create extension if not exists pgtap with schema extensions;
\ir ../ayudantes/autenticacion.psql
select plan(53);

select pg_temp.crear_personal('admin@prueba.local', array['ADMIN']) as admin \gset
select pg_temp.crear_sesion(:'admin') as s_admin \gset
select pg_temp.crear_personal('aux@prueba.local', array['AUXILIAR']) as aux \gset
select pg_temp.crear_sesion(:'aux') as s_aux \gset
select pg_temp.crear_personal('doc@prueba.local', array['DOCENTE']) as doc \gset
select pg_temp.crear_sesion(:'doc') as s_doc \gset

create function pg_temp.hoy() returns date
language sql security definer set search_path = '' as $$ select app.fecha_escolar(); $$;
create function pg_temp.auditoria(p_accion text) returns setof app.auditoria
language sql security definer set search_path = '' as $$
  select * from app.auditoria where accion = p_accion order by id desc;
$$;
create function pg_temp.aula_en(p_estudiante uuid, p_fecha date) returns uuid
language sql security definer set search_path = '' as $$
  select (app.asignacion_en_fecha(p_estudiante, p_fecha)).aula_id;
$$;

select pg_temp.actuar_como(:'admin', :'s_admin');
select extract(year from pg_temp.hoy())::int as y \gset
select api.anio_crear(gen_random_uuid(), :y, make_date(:y, 1, 2), make_date(:y, 12, 30)) as anio_json \gset
select (:'anio_json'::jsonb) ->> 'id' as anio \gset
select ((:'anio_json'::jsonb) ->> 'inicio')::date as inicio \gset
select ((:'anio_json'::jsonb) ->> 'fin')::date as fin \gset
select api.aula_crear(gen_random_uuid(), :'anio', 1, 'A') ->> 'id' as a1a \gset
select api.aula_crear(gen_random_uuid(), :'anio', 1, 'B') ->> 'id' as a1b \gset
select api.aula_crear(gen_random_uuid(), :'anio', 2, 'A') ->> 'id' as a2a \gset
select api.aula_cambiar_estado(gen_random_uuid(), :'a2a', 'INHABILITADA', 'Aula sin uso') ->> 'estado' as _x \gset
select api.anio_crear(gen_random_uuid(), :y + 1, make_date(:y + 1, 3, 1), make_date(:y + 1, 12, 20)) ->> 'id' as anio2 \gset
select api.aula_crear(gen_random_uuid(), :'anio2', 1, 'A') ->> 'id' as b1a \gset

-- Registrar (RF-EST-02) -------------------------------------------------------------------------------
select pg_temp.actuar_como(:'aux', :'s_aux');
select api.estudiante_registrar('eeeeeeee-0000-0000-0000-000000000001', '  quispe   rojas ', 'Ana Lucía', '2012-05-01',
  'DNI', '01234567', :'a1a', :'inicio') as r1 \gset
select (:'r1'::jsonb) -> 'estudiante' ->> 'id' as e1 \gset
select (:'r1'::jsonb) -> 'estudiante' ->> 'codigo' as c1 \gset
select matches(:'c1'::text, '^EST-[0-9]{6}$', 'el registro asigna un ID visible EST-000001');
select is((:'r1'::jsonb) -> 'estudiante' -> 'aula' ->> 'nombre', '1.º A', 'queda asignado al aula desde la fecha efectiva');
select is((:'r1'::jsonb) -> 'estudiante' ->> 'apellidos', 'quispe rojas', 'los nombres se normalizan (espacios)');
select is((:'r1'::jsonb) -> 'estudiante' -> 'documento' ->> 'numero', '01234567', 'el DNI conserva el cero inicial (E-06)');
select is((:'r1'::jsonb) -> 'advertencias', '[]'::jsonb, 'sin homónimos ni casos, no hay advertencias');
select is(
  api.estudiante_registrar('eeeeeeee-0000-0000-0000-000000000001', '  quispe   rojas ', 'Ana Lucía', '2012-05-01',
    'DNI', '01234567', :'a1a', :'inicio'),
  :'r1'::jsonb, 'reintentar con la misma clave devuelve el mismo resultado sin otro estudiante (invariante 4)');
select throws_ok(format($$ select api.estudiante_registrar('eeeeeeee-0000-0000-0000-000000000001', 'Otro', 'Nombre',
    '2012-05-01', 'DNI', '01234567', %L, %L) $$, :'a1a', :'inicio'),
  'PT409', null, 'la misma clave con otro contenido es un conflicto (E-12)');
select throws_ok(format($$ select api.estudiante_registrar(gen_random_uuid(), 'Mamani', 'Luis', '2012-05-01',
    'DNI', '01234567', %L, %L) $$, :'a1a', :'inicio'),
  'PT409', format('Ese documento ya pertenece al estudiante %s. Revisa si es la misma persona: el sistema no une registros.', :'c1'),
  'un documento duplicado se rechaza y no se crea otra identidad (E-06)');
select api.estudiante_registrar(gen_random_uuid(), 'QUISPE ROJAS', 'ana lucia', '2013-02-11',
  'CODIGO_ESTUDIANTE', '00000000000777', :'a1a', :'inicio') as r2 \gset
select (:'r2'::jsonb) -> 'estudiante' ->> 'id' as e2 \gset
select is((:'r2'::jsonb) -> 'advertencias' -> 0 ->> 'codigo', 'homonimos',
  'un homónimo (sin distinguir tildes ni mayúsculas) se advierte, no se rechaza');
select isnt((:'r2'::jsonb) -> 'estudiante' ->> 'codigo', :'c1', 'el homónimo es otra persona con otro ID');
select throws_ok(format($$ select api.estudiante_registrar(gen_random_uuid(), 'Rojas', 'Eva', '2012-05-01',
    'DNI', '22223333', %L, %L) $$, :'a1a', (:'inicio'::date - 1)),
  'PT422', 'La fecha efectiva debe estar dentro del año escolar del aula.', 'la fecha efectiva está dentro del año');
select throws_ok(format($$ select api.estudiante_registrar(gen_random_uuid(), 'Rojas', 'Eva', '2012-05-01',
    'DNI', '22223333', %L, %L) $$, :'a2a', :'inicio'),
  'PT409', 'El aula está inhabilitada.', 'no se asigna a un aula inhabilitada');
select throws_ok(format($$ select api.estudiante_registrar(gen_random_uuid(), 'Rojas', 'Eva', %L,
    'DNI', '22223333', %L, %L) $$, pg_temp.hoy(), :'a1a', :'inicio'),
  'PT422', 'Indica una fecha de nacimiento válida (anterior a hoy).', 'la fecha de nacimiento es anterior a hoy');
select throws_ok(format($$ select api.estudiante_registrar(gen_random_uuid(), 'Rojas', 'Eva', '2012-05-01',
    'DNI', '22223333', %L, null) $$, :'a1a'),
  'PT422', 'Indica la fecha efectiva.', 'la fecha efectiva es obligatoria');
select pg_temp.actuar_como(:'doc', :'s_doc');
select throws_ok(format($$ select api.estudiante_registrar(gen_random_uuid(), 'Rojas', 'Eva', '2012-05-01',
    'DNI', '22223333', %L, %L) $$, :'a1a', :'inicio'),
  'PT403', 'No tienes permiso para realizar esta operación.', 'un docente no registra estudiantes');
select pg_temp.actuar_como_postgres();
select is((select actor_id from pg_temp.auditoria('estudiante.registrar') where entidad_id = :'e1'), :'aux'::uuid,
  'el registro queda auditado con su autor');

-- Cambio de aula en D (RF-EST-06, E-05) ------------------------------------------------------------
select pg_temp.actuar_como(:'aux', :'s_aux');
select throws_ok(format($$ select api.estudiante_cambiar_aula(gen_random_uuid(), %L, %L, %L, 'Reubicación') $$,
    :'e1', :'a1b', :'inicio'),
  'PT409', 'El estudiante empieza en su aula actual ese mismo día y no puede tener dos aulas el mismo día. Elige una fecha posterior.',
  'sin cambios de aula dentro del mismo día');
select throws_ok(format($$ select api.estudiante_cambiar_aula(gen_random_uuid(), %L, %L, %L, '') $$,
    :'e1', :'a1b', (:'inicio'::date + 30)),
  'PT422', 'Indica el motivo del cambio (entre 3 y 500 caracteres).', 'el cambio de aula exige motivo');
select throws_ok(format($$ select api.estudiante_cambiar_aula(gen_random_uuid(), %L, %L, %L, 'Reubicación') $$,
    :'e1', :'a1a', (:'inicio'::date + 30)),
  'PT422', 'El estudiante ya está en esa aula en esa fecha.', 'no se cambia a la misma aula');
select throws_ok(format($$ select api.estudiante_cambiar_aula(gen_random_uuid(), %L, %L, %L, 'Reubicación') $$,
    :'e1', :'b1a', (:'inicio'::date + 30)),
  'PT422', 'El aula nueva debe ser del mismo año escolar.', 'el cambio de aula es dentro del mismo año');
select api.estudiante_cambiar_aula(gen_random_uuid(), :'e1', :'a1b', (:'inicio'::date + 30), 'Reubicación por pedido') as cambio \gset
select is(jsonb_array_length((:'cambio'::jsonb) -> 'estudiante' -> 'asignaciones'), 2, 'quedan dos asignaciones');
select is((:'cambio'::jsonb) -> 'estudiante' -> 'asignaciones' -> 0 ->> 'fin', (:'inicio'::date + 29)::text,
  'el aula anterior llega hasta D-1');
select is((:'cambio'::jsonb) -> 'estudiante' -> 'asignaciones' -> 0 ->> 'causa_termino', 'CAMBIO_AULA',
  'la anterior termina por CAMBIO_AULA');
select is((:'cambio'::jsonb) -> 'estudiante' -> 'asignaciones' -> 1 ->> 'inicio', (:'inicio'::date + 30)::text,
  'la nueva aula rige desde D');
select is(pg_temp.aula_en(:'e1', (:'inicio'::date + 29)), :'a1a'::uuid, 'el día D-1 el estudiante está en el aula anterior');
select is(pg_temp.aula_en(:'e1', (:'inicio'::date + 30)), :'a1b'::uuid, 'el día D está en la nueva');
select is((:'cambio'::jsonb) -> 'estudiante' ->> 'codigo', :'c1', 'el ID visible no cambia con el aula (invariante 1)');
select pg_temp.actuar_como_postgres();
select is((select motivo from pg_temp.auditoria('estudiante.cambiar_aula') limit 1), 'Reubicación por pedido',
  'el cambio de aula se audita con su motivo');
select is((select antes ->> 'aula' is not null and despues -> 'nueva' ->> 'inicio' is not null
             from pg_temp.auditoria('estudiante.cambiar_aula') limit 1), true,
  'la auditoría guarda los valores anterior y nuevo (invariante 10)');

-- Incorporar y superposición -------------------------------------------------------------------------
select pg_temp.actuar_como(:'aux', :'s_aux');
select throws_ok(format($$ select api.estudiante_incorporar(gen_random_uuid(), %L, %L, %L) $$,
    :'e1', :'a1a', (:'inicio'::date + 40)),
  'PT409', 'El estudiante ya tiene un aula asignada en esas fechas. Para cambiarlo de aula usa «Cambiar de aula».',
  'una incorporación que se superpone se rechaza (E-05)');

-- Traslados, retiros y causas (RF-EST-07) ---------------------------------------------------------
select throws_ok(format($$ select api.estudiante_terminar_asignacion(gen_random_uuid(), %L, %L, 'FALLECIMIENTO', 'Comunicado') $$,
    :'e2', (:'inicio'::date + 10)),
  'PT403', 'No tienes permiso para realizar esta operación.', 'FALLECIMIENTO es solo del administrador');
select throws_ok(format($$ select api.estudiante_terminar_asignacion(gen_random_uuid(), %L, %L, 'CAMBIO_AULA', 'Prueba') $$,
    :'e1', (:'inicio'::date + 60)),
  'PT422', 'La causa debe ser TRASLADO_OTRA_IE, RETIRO o FALLECIMIENTO.', 'CAMBIO_AULA no se elige a mano');
select throws_ok(format($$ select api.estudiante_terminar_asignacion(gen_random_uuid(), %L, %L, 'RETIRO', 'Prueba') $$,
    :'e1', (:'inicio'::date + 30)),
  'PT409', 'La asignación empieza ese mismo día: la fecha efectiva del término debe ser posterior a su inicio.',
  'el término no deja una asignación vacía');
select api.estudiante_terminar_asignacion(gen_random_uuid(), :'e1', (:'inicio'::date + 60), 'RETIRO',
  'Retiro comunicado por la familia') as retiro \gset
select is((:'retiro'::jsonb) -> 'estudiante' -> 'asignaciones' -> 1 ->> 'fin', (:'inicio'::date + 59)::text,
  'con un retiro en D, el último día en el aula es D-1');
select is(pg_temp.aula_en(:'e1', (:'inicio'::date + 60)), null, 'desde D ya no tiene aula (no se exige asistencia)');
select throws_ok(format($$ select api.estudiante_terminar_asignacion(gen_random_uuid(), %L, %L, 'RETIRO', 'Prueba') $$,
    :'e1', (:'inicio'::date + 70)),
  'PT409', 'El estudiante no tiene aula asignada en esa fecha.', 'no se termina lo que no existe en esa fecha');
select api.estudiante_incorporar(gen_random_uuid(), :'e1', :'a1a', (:'inicio'::date + 80)) as reingreso \gset
select is((:'reingreso'::jsonb) -> 'estudiante' -> 'asignaciones' -> 2 ->> 'origen', 'INCORPORACION',
  'un estudiante retirado se puede reincorporar con su misma identidad');
select throws_ok(format($$ select api.estudiante_incorporar(gen_random_uuid(), %L, %L, %L) $$,
    :'e1', :'a1b', (:'inicio'::date + 70)),
  'PT409', 'El estudiante ya tiene un aula asignada en esas fechas. Para cambiarlo de aula usa «Cambiar de aula».',
  'una incorporación que alcanzaría a la siguiente se rechaza');
select pg_temp.actuar_como(:'admin', :'s_admin');
select lives_ok(format($$ select api.estudiante_terminar_asignacion(gen_random_uuid(), %L, %L, 'FALLECIMIENTO', 'Comunicado oficial') $$,
    :'e2', (:'inicio'::date + 10)), 'el administrador registra un fallecimiento con motivo');

-- Corregir datos (invariante 10) -------------------------------------------------------------------
select pg_temp.actuar_como(:'aux', :'s_aux');
select throws_ok(format($$ select api.estudiante_corregir_datos(gen_random_uuid(), %L, 'quispe rojas', 'Ana Lucía', '2012-05-01', 'Sin cambios') $$, :'e1'),
  'PT422', 'Los datos indicados son los mismos que ya están registrados.', 'corregir sin cambios se rechaza');
select api.estudiante_corregir_datos(gen_random_uuid(), :'e1', 'QUISPE ROJAS', 'Ana Lucía', '2012-05-02',
  'Error de digitación') as corregido \gset
select is((:'corregido'::jsonb) ->> 'fecha_nacimiento', '2012-05-02', 'la fecha de nacimiento se corrige');
select pg_temp.actuar_como_postgres();
select is((select antes ->> 'fecha_nacimiento' from pg_temp.auditoria('estudiante.corregir_datos') limit 1), '2012-05-01',
  'la auditoría conserva el valor anterior');

-- Documentos (RF-EST-03, RF-EST-05, N-18) ----------------------------------------------------------
select pg_temp.actuar_como(:'aux', :'s_aux');
select throws_ok(format($$ select api.estudiante_documento_agregar(gen_random_uuid(), %L, 'DNI', '99998888', 'Nuevo DNI') $$, :'e1'),
  'PT409', 'El estudiante ya tiene un documento vigente de ese tipo. Si está mal, corrígelo.', 'un solo vigente por tipo');
select api.estudiante_registrar(gen_random_uuid(), 'Torres', 'Iván', '2012-07-07', 'CODIGO_ESTUDIANTE',
  '12345678901234', :'a1b', :'inicio') -> 'estudiante' ->> 'id' as e3 \gset
select api.estudiante_documento_agregar(gen_random_uuid(), :'e3', 'DNI', '70707070', 'Obtuvo su DNI') as con_dni \gset
select is(jsonb_array_length(jsonb_path_query_array((:'con_dni'::jsonb) -> 'documentos', '$[*] ? (@.estado == "VIGENTE")')), 2,
  'al obtener DNI, el código se conserva vigente (N-18)');
select is((:'con_dni'::jsonb) -> 'documento' ->> 'tipo', 'DNI', 'el documento principal pasa a ser el DNI');
select jsonb_path_query_first((:'con_dni'::jsonb) -> 'documentos', '$[*] ? (@.tipo == "DNI")') ->> 'id' as doc_dni \gset
select throws_ok(format($$ select api.estudiante_documento_corregir(gen_random_uuid(), %L, 'DNI', '01234567', 'Corrección') $$, :'doc_dni'),
  'PT409', format('Ese documento ya pertenece al estudiante %s. Revisa si es la misma persona: el sistema no une registros.', :'c1'),
  'corregir hacia un documento de otro estudiante se rechaza sin unir registros (RF-EST-05)');
select api.estudiante_documento_corregir(gen_random_uuid(), :'doc_dni', 'DNI', '70707071', 'Error de digitación') as corr \gset
select is((select count(*)::int from jsonb_array_elements((:'corr'::jsonb) -> 'documentos') d
            where d ->> 'estado' = 'ANULADO' and d ->> 'numero' = '70707070'), 1,
  'el documento erróneo queda en el historial como ANULADO');
select is((:'corr'::jsonb) -> 'documento' ->> 'numero', '70707071', 'el documento corregido queda vigente');
select throws_ok(format($$ select api.estudiante_documento_corregir(gen_random_uuid(), %L, 'DNI', '70707072', 'Otra vez') $$, :'doc_dni'),
  'PT409', 'Solo se corrige un documento vigente.', 'un documento anulado no se vuelve a corregir');
select lives_ok(format($$ select api.estudiante_registrar(gen_random_uuid(), 'Vega', 'Rosa', '2012-01-01', 'DNI', '70707070', %L, %L) $$,
    :'a1b', :'inicio'), 'el número anulado por error puede usarlo su verdadero titular');

-- Incorporación retroactiva (RF-EST-08, N-16) --------------------------------------------------------
select is(
  api.estudiante_registrar(gen_random_uuid(), 'Ramos', 'Ada', '2012-01-01', 'DNI', '30303030', :'a1b', :'inicio') -> 'advertencias',
  '[]'::jsonb, 'una fecha efectiva pasada sin registros en el aula no abre un caso');
select pg_temp.actuar_como_postgres();
create or replace function app.aula_tiene_registros_entre(p_aula_id uuid, p_desde date, p_hasta date)
returns boolean language sql stable set search_path = '' as $$ select p_aula_id is not null and p_desde <= p_hasta $$;
select pg_temp.actuar_como(:'aux', :'s_aux');
select api.estudiante_registrar(gen_random_uuid(), 'Ramos', 'Ema', '2012-01-01', 'DNI', '40404040', :'a1b', :'inicio') as retro \gset
select is((:'retro'::jsonb) -> 'advertencias' -> 0 ->> 'codigo', 'caso_revision',
  'con registros en el aula, la incorporación retroactiva abre un caso en revisión');
select is((:'retro'::jsonb) -> 'estudiante' ->> 'casos_abiertos', '1', 'la ficha muestra el caso abierto');

select * from finish();
rollback;
