-- Vínculos: bandeja, aprobar, rechazar, revocar y retirar (RF-APO-03, RF-APO-04, invariante 9, N-118, N-120 a N-131).
begin;
create extension if not exists pgtap with schema extensions;
\ir ../ayudantes/autenticacion.psql
select plan(43);

select pg_temp.crear_personal('admin@prueba.local', array['ADMIN']) as admin \gset
select pg_temp.crear_sesion(:'admin') as s_admin \gset
select pg_temp.crear_personal('aux@prueba.local', array['AUXILIAR']) as aux \gset
select pg_temp.crear_sesion(:'aux') as s_aux \gset
select pg_temp.crear_personal('auxpadre@prueba.local', array['AUXILIAR']) as aux2 \gset
select pg_temp.crear_sesion(:'aux2') as s_aux2 \gset
select pg_temp.crear_personal('doc@prueba.local', array['DOCENTE']) as doc \gset
select pg_temp.crear_sesion(:'doc') as s_doc \gset

create function pg_temp.hoy() returns date language sql security definer set search_path = '' as $$ select app.fecha_escolar(); $$;
create function pg_temp.habiles(p_dias int) returns int language sql security definer set search_path = '' as $$
  select app.dias_habiles(app.fecha_escolar() - p_dias, app.fecha_escolar()); $$;
select pg_temp.actuar_como(:'admin', :'s_admin');
select extract(year from pg_temp.hoy())::int as y \gset
select api.anio_crear(gen_random_uuid(), :y, make_date(:y, 1, 2), make_date(:y, 12, 30)) as anio_json \gset
select (:'anio_json'::jsonb) ->> 'id' as anio \gset
select ((:'anio_json'::jsonb) ->> 'inicio')::date as inicio \gset
select api.anio_activar(gen_random_uuid(), :'anio');
select api.aula_crear(gen_random_uuid(), :'anio', 1, 'A') ->> 'id' as a1a \gset
select pg_temp.actuar_como(:'aux', :'s_aux');
select api.estudiante_registrar(gen_random_uuid(), 'Quispe', 'Ana', '2012-05-01', 'DNI', '70000001', :'a1a', :'inicio') -> 'estudiante' ->> 'id' as e1 \gset
select api.estudiante_registrar(gen_random_uuid(), 'Rojas', 'Luis', '2012-06-01', 'DNI', '70000002', :'a1a', :'inicio') -> 'estudiante' ->> 'id' as e2 \gset
select api.estudiante_registrar(gen_random_uuid(), 'Salas', 'Eva', '2012-07-01', 'DNI', '70000003', :'a1a', :'inicio') -> 'estudiante' ->> 'id' as e3 \gset
select pg_temp.actuar_como_postgres();

-- Familias con perfil; p_confirmada = correo confirmado.
create function pg_temp.familia(p_correo text, p_confirmada boolean default true) returns uuid language plpgsql as $$
declare v uuid := pg_temp.crear_usuario(p_correo);
begin
  if not p_confirmada then update auth.users set email_confirmed_at = null where id = v; end if;
  insert into app.cuenta (id, tipo, nombres, apellidos) values (v, 'FAMILIA', 'Rosa', 'Prueba');
  insert into app.apoderado values (v, 'DNI', '41234567', '987654321', (app.aviso_privacidad_vigente()).version, now());
  return v;
end; $$;
create function pg_temp.solicitud(p_apoderado uuid, p_estudiante uuid, p_seccion text default 'A', p_dias int default 0) returns uuid language sql as $$
  insert into app.vinculo_apoderado (apoderado_id, estudiante_id, parentesco, identificado_con, grado, seccion, aula_id, solicitado_en)
  values (p_apoderado, p_estudiante, 'MADRE', 'DNI', 1, p_seccion, (select id from app.aula limit 1), now() - make_interval(days => p_dias))
  returning id; $$;

select pg_temp.familia('rosa@familia.pe') as f1 \gset
select pg_temp.crear_sesion(:'f1') as s_f1 \gset
select pg_temp.familia('juan@familia.pe') as f2 \gset
select pg_temp.familia('sinconfirmar@familia.pe', false) as f3 \gset
insert into app.apoderado values (:'aux2', 'DNI', '41112222', '912345678', (app.aviso_privacidad_vigente()).version, now());
select pg_temp.solicitud(:'f1', :'e1', 'A', 10) as v1 \gset
select pg_temp.solicitud(:'f2', :'e1', 'B', 1) as v2 \gset
select pg_temp.solicitud(:'f3', :'e2', 'A', 2) as v3 \gset
select pg_temp.solicitud(:'aux2', :'e3', 'A', 3) as v4 \gset

-- Quién usa la bandeja (matriz §5) -------------------------------------------------------------------------
select pg_temp.actuar_como(:'doc', :'s_doc');
select throws_ok($$ select api.vinculos_listar() $$, 'PT403', null, 'el docente no ve la bandeja');
select pg_temp.actuar_como(:'f1', :'s_f1');
select throws_ok($$ select api.vinculos_listar() $$, 'PT403', null, 'la familia tampoco');
select throws_ok(format($$ select api.vinculo_aprobar(gen_random_uuid(), %L, 'PRESENCIAL') $$, :'v1'), 'PT403', null,
  'la familia no aprueba');

-- Bandeja y contador (N-124, N-125, N-131) --------------------------------------------------------------------
select pg_temp.actuar_como(:'aux2', :'s_aux2');
select is((api.vinculos_contador() ->> 'pendientes')::int, 4, 'el contador cuenta las pendientes');
select api.vinculos_listar() as lista \gset
select is((select string_agg(f ->> 'id', ',') from jsonb_array_elements((:'lista'::jsonb) -> 'filas') f),
  :'v1' || ',' || :'v4' || ',' || :'v3' || ',' || :'v2', 'las pendientes van de la más antigua a la más reciente');
select is(((:'lista'::jsonb) -> 'filas' -> 0 ->> 'dias_habiles_espera')::int, pg_temp.habiles(10),
  'muestra los días hábiles de espera');
select ok((select (f ->> 'propia')::boolean from jsonb_array_elements((:'lista'::jsonb) -> 'filas') f where f ->> 'id' = :'v4'),
  'el auxiliar que es apoderado reconoce su propia solicitud');
select is((api.vinculo_detalle(:'v4') -> 'acciones' ->> 'aprobar')::boolean, false, '…y no se le ofrece aprobarla (N-131)');
select throws_ok(format($$ select api.vinculo_aprobar(gen_random_uuid(), %L, 'PRESENCIAL') $$, :'v4'), 'PT403', null,
  '…ni puede aprobarla (N-118)');
select throws_ok(format($$ select api.vinculo_rechazar(gen_random_uuid(), %L, 'Me equivoqué') $$, :'v4'), 'PT403', null,
  '…ni rechazarla: para eso la retira');

-- Datos para decidir (N-126, N-127) --------------------------------------------------------------------------
select pg_temp.actuar_como(:'aux', :'s_aux');
select api.vinculo_detalle(:'v1') as d1 \gset
select is((:'d1'::jsonb) -> 'solicitante' ->> 'telefono', '987654321', 'muestra el celular del solicitante');
select is((:'d1'::jsonb) -> 'estudiante_detalle' -> 'documento' ->> 'numero', '70000001', 'y el documento del estudiante');
select is((:'d1'::jsonb) -> 'estudiante_detalle' ->> 'fecha_nacimiento', '2012-05-01', 'y su fecha de nacimiento');
select is(jsonb_array_length((:'d1'::jsonb) -> 'otros_apoderados'), 1, 'muestra a los otros apoderados del estudiante');
select is((:'d1'::jsonb) -> 'estudiante_detalle' ->> 'cambio_de_aula', 'false', 'sin cambio de aula');
select is(api.vinculo_detalle(:'v2') -> 'estudiante_detalle' ->> 'cambio_de_aula', 'true',
  'avisa si el estudiante está en otra aula que la indicada (N-127)');

-- Aprobar (N-120, N-127, N-128) -------------------------------------------------------------------------------
select throws_ok(format($$ select api.vinculo_aprobar(gen_random_uuid(), %L, null) $$, :'v1'), 'PT422', null,
  'aprobar exige decir cómo se verificó');
select throws_ok(format($$ select api.vinculo_aprobar(gen_random_uuid(), %L, 'OTRO') $$, :'v1'), 'PT422', null,
  '«Otro» exige describirlo');
select throws_ok(format($$ select api.vinculo_aprobar(gen_random_uuid(), %L, 'PRESENCIAL') $$, :'v3'), 'PT409', null,
  'no se aprueba a quien no confirmó su correo');
select is(api.vinculo_aprobar(gen_random_uuid(), :'v1', 'LLAMADA') ->> 'estado', 'APROBADO', 'el auxiliar aprueba');
select pg_temp.actuar_como_postgres();
select is((select verificacion || '/' || (aprobado_por = :'aux')::text from app.vinculo_apoderado where id = :'v1'), 'LLAMADA/true',
  'queda quién aprobó y cómo verificó');
select pg_temp.actuar_como(:'aux', :'s_aux');
select throws_like(format($$ select api.vinculo_aprobar(gen_random_uuid(), %L, 'PRESENCIAL') $$, :'v1'),
  '%ya fue resuelta%', 'aprobar de nuevo responde «ya fue resuelta» (N-128)');
select throws_ok(format($$ select api.vinculo_rechazar(gen_random_uuid(), %L, 'Otro motivo') $$, :'v1'), 'PT409', null,
  'una aprobada no se rechaza: se revoca');
select is(api.vinculo_aprobar(gen_random_uuid(), :'v4', 'PRESENCIAL') ->> 'estado', 'APROBADO',
  'otra persona aprueba la del auxiliar que es apoderado');

-- Estudiante sin aula (N-127) -----------------------------------------------------------------------------------
select pg_temp.actuar_como_postgres();
select pg_temp.solicitud(:'f2', :'e2', 'A', 0) as v5 \gset
update app.asignacion_estudiante set vigencia = daterange(lower(vigencia), pg_temp.hoy()) where estudiante_id = :'e2';
select pg_temp.actuar_como(:'aux', :'s_aux');
select is((api.vinculo_detalle(:'v5') -> 'acciones' ->> 'aprobar')::boolean, false, 'sin aula vigente no se ofrece aprobar');
select throws_ok(format($$ select api.vinculo_aprobar(gen_random_uuid(), %L, 'PRESENCIAL') $$, :'v5'), 'PT409', null,
  '…ni se aprueba');

-- Rechazar y revocar, con motivo interno (N-121) -----------------------------------------------------------------
select throws_ok(format($$ select api.vinculo_rechazar(gen_random_uuid(), %L, ' ') $$, :'v2'), 'PT422', null, 'rechazar exige motivo');
select is(api.vinculo_rechazar(gen_random_uuid(), :'v2', 'No coincide con la ficha de matrícula') ->> 'estado', 'RECHAZADO',
  'el auxiliar rechaza');
select throws_ok(format($$ select api.vinculo_revocar(gen_random_uuid(), %L, ' ') $$, :'v1'), 'PT422', null, 'revocar exige motivo');
select pg_temp.actuar_como(:'f1', :'s_f1');
select is((select s -> 'estudiante' ->> 'apellidos' from jsonb_array_elements(api.familia_resumen() -> 'solicitudes') s), 'Quispe',
  'con el vínculo aprobado la familia ve a su hija');
select pg_temp.actuar_como(:'admin', :'s_admin');
select is(api.vinculo_revocar(gen_random_uuid(), :'v1', 'La madre informó que ya no es apoderada') ->> 'estado', 'REVOCADO',
  'el administrador revoca');
select pg_temp.actuar_como(:'f1', :'s_f1');
select is((select s -> 'estudiante' from jsonb_array_elements(api.familia_resumen() -> 'solicitudes') s), 'null'::jsonb,
  'al revocar deja de ver al estudiante en la siguiente consulta (invariante 9)');
select ok(not exists (select 1 from jsonb_array_elements(api.familia_resumen() -> 'solicitudes') s where s ? 'motivo'),
  'la familia no ve el motivo interno (N-121)');
select pg_temp.actuar_como_postgres();
select is((select verificacion from app.vinculo_apoderado where id = :'v1'), 'LLAMADA', 'la revocación conserva cómo se había verificado');

-- El apoderado retira (N-122) y vuelve a solicitar (N-123) ---------------------------------------------------------
select pg_temp.solicitud(:'f1', :'e3', 'A', 0) as v6 \gset
select pg_temp.solicitud(:'f2', :'e3', 'A', 0) as v7 \gset
select pg_temp.actuar_como(:'f1', :'s_f1');
select throws_ok(format($$ select api.familia_retirar_vinculo(gen_random_uuid(), %L) $$, :'v7'), 'PT404', null,
  'no puede retirar la solicitud de otra persona');
select is(api.familia_retirar_vinculo(gen_random_uuid(), :'v6') ->> 'estado', 'RETIRADO', 'retira su propia solicitud, sin motivo');
select throws_ok(format($$ select api.familia_retirar_vinculo(gen_random_uuid(), %L) $$, :'v6'), 'PT409', null,
  'retirarla dos veces responde «ya fue resuelta»');
select pg_temp.actuar_como_postgres();
select lives_ok(format($$ select pg_temp.solicitud(%L, %L) $$, :'f1', :'e1'), 'tras una revocación puede volver a solicitar');
select id as v8 from app.vinculo_apoderado where apoderado_id = :'f1' and estudiante_id = :'e1' and estado = 'PENDIENTE' \gset
select pg_temp.actuar_como(:'aux', :'s_aux');
select is(jsonb_array_length(api.vinculo_detalle(:'v8') -> 'antecedentes'), 1,
  'la bandeja muestra el antecedente de la revocación');

-- Apoderados en la ficha (N-129) ------------------------------------------------------------------------------------
select is((select string_agg(a ->> 'estado', ',') from jsonb_array_elements(api.estudiante_apoderados(:'e3')) a),
  'APROBADO,PENDIENTE', 'la ficha muestra apoderados aprobados y pendientes');
select pg_temp.actuar_como(:'doc', :'s_doc');
select throws_ok(format($$ select api.estudiante_apoderados(%L) $$, :'e3'), 'PT403', null, 'el docente no los ve');

-- Auditoría y días hábiles ------------------------------------------------------------------------------------------
select pg_temp.actuar_como_postgres();
select is((select despues ->> 'verificacion' from app.auditoria where accion = 'vinculo.aprobar' and entidad_id = :'v1'), 'LLAMADA',
  'la aprobación se audita con la verificación');
select is(app.dias_habiles('2026-10-23', '2026-10-26'), 1, 'de viernes a lunes pasa un día hábil');

select * from finish();
rollback;
