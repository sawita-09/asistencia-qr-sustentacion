-- Datos del apoderado (N-213): él ve los suyos y cambia su celular; nombres, apellidos y documento
-- los corrige la institución desde una de sus solicitudes (administrador, auxiliar o la tutora del
-- aula, N-210), con motivo y auditoría. Nadie corrige los suyos (N-118); los de una cuenta del
-- personal, solo el administrador.
begin;
create extension if not exists pgtap with schema extensions;
\ir ../ayudantes/autenticacion.psql
select plan(22);

select pg_temp.crear_personal('admin@prueba.local', array['ADMIN']) as admin \gset
select pg_temp.crear_sesion(:'admin') as s_admin \gset
select pg_temp.crear_personal('aux@prueba.local', array['AUXILIAR']) as aux \gset
select pg_temp.crear_sesion(:'aux') as s_aux \gset
select pg_temp.crear_personal('tutora@prueba.local', array['DOCENTE']) as tutora \gset
select pg_temp.crear_sesion(:'tutora') as s_tutora \gset
select pg_temp.crear_personal('curso@prueba.local', array['DOCENTE']) as curso \gset
select pg_temp.crear_sesion(:'curso') as s_curso \gset

create function pg_temp.hoy() returns date language sql security definer set search_path = '' as $$ select app.fecha_escolar(); $$;
select pg_temp.actuar_como(:'admin', :'s_admin');
select extract(year from pg_temp.hoy())::int as y \gset
select api.anio_crear(gen_random_uuid(), :y, make_date(:y, 1, 2), make_date(:y, 12, 30)) as anio_json \gset
select (:'anio_json'::jsonb) ->> 'id' as anio \gset
select ((:'anio_json'::jsonb) ->> 'inicio')::date as inicio \gset
select api.anio_activar(gen_random_uuid(), :'anio');
select api.aula_crear(gen_random_uuid(), :'anio', 1, 'A') ->> 'id' as a1a \gset
select api.aula_crear(gen_random_uuid(), :'anio', 1, 'B') ->> 'id' as a1b \gset
select api.asignacion_docente_crear(gen_random_uuid(), :'tutora', :'a1a', 'TUTORIA');
select api.asignacion_docente_crear(gen_random_uuid(), :'curso', :'a1a', 'CURSO');
select pg_temp.actuar_como(:'aux', :'s_aux');
select api.estudiante_registrar(gen_random_uuid(), 'Quispe', 'Ana', '2012-05-01', 'DNI', '70100001', :'a1a', :'inicio') -> 'estudiante' ->> 'id' as e1 \gset
select api.estudiante_registrar(gen_random_uuid(), 'Rojas', 'Luis', '2012-06-01', 'DNI', '70100002', :'a1b', :'inicio') -> 'estudiante' ->> 'id' as e2 \gset
select pg_temp.actuar_como_postgres();

create function pg_temp.familia(p_correo text) returns uuid language plpgsql as $$
declare v uuid := pg_temp.crear_usuario(p_correo);
begin
  insert into app.cuenta (id, tipo, nombres, apellidos) values (v, 'FAMILIA', 'Rosa', 'Prueba');
  insert into app.apoderado values (v, 'DNI', '41234567', '987654321', (app.aviso_privacidad_vigente()).version, now());
  return v;
end; $$;
create function pg_temp.solicitud(p_apoderado uuid, p_estudiante uuid) returns uuid language sql as $$
  insert into app.vinculo_apoderado (apoderado_id, estudiante_id, parentesco, identificado_con, grado, seccion, aula_id, solicitado_en)
  select p_apoderado, p_estudiante, 'MADRE', 'DNI', x.grado, x.seccion, x.id, now()
    from app.asignacion_estudiante s join app.aula x on x.id = s.aula_id
   where s.estudiante_id = p_estudiante limit 1
  returning id; $$;

select pg_temp.familia('rosa@familia.pe') as f1 \gset
select pg_temp.crear_sesion(:'f1') as s_f1 \gset
select pg_temp.familia('juan@familia.pe') as f2 \gset
-- La tutora también es apoderada de un estudiante de su aula (cuenta del personal, N-117).
insert into app.apoderado values (:'tutora', 'DNI', '41112222', '912345678', (app.aviso_privacidad_vigente()).version, now());
select pg_temp.solicitud(:'f1', :'e1') as v1 \gset
select pg_temp.solicitud(:'f2', :'e2') as v2 \gset
select pg_temp.solicitud(:'tutora', :'e1') as v3 \gset

-- El apoderado ve y cambia su celular ------------------------------------------------------------------------
select pg_temp.actuar_como(:'f1', :'s_f1');
select is(api.familia_mis_datos() ->> 'numero_documento', '41234567', 'el apoderado ve sus datos');
select is((api.familia_mis_datos() ->> 'correo_editable')::boolean, true, 'una cuenta de familia puede cambiar su correo');
select gen_random_uuid() as op_tel \gset
select is(api.familia_telefono_cambiar(:'op_tel', '+51 923 456 789') ->> 'telefono', '923456789',
  'cambia su celular (se normaliza)');
select is(api.familia_telefono_cambiar(:'op_tel', '+51 923 456 789') ->> 'telefono', '923456789',
  'repetir la operación devuelve lo mismo');
select throws_ok($$ select api.familia_telefono_cambiar(gen_random_uuid(), '812345678') $$,
  'PT422', 'El celular debe tener 9 dígitos y empezar con 9.', 'el celular se valida (N-110)');
select throws_ok(format($$ select api.apoderado_datos_corregir(gen_random_uuid(), %L, 'Rosa', 'Otra', 'DNI', '41234567', 'Me equivoqué') $$, :'v1'),
  'PT403', null, 'el apoderado no corrige solo su nombre ni su documento');
select pg_temp.actuar_como_postgres();
select is((select count(*)::int from app.auditoria where accion = 'apoderado.telefono_cambiar' and entidad_id = :'f1'
            and antes ->> 'telefono' = '987654321' and despues ->> 'telefono' = '923456789'), 1,
  'el cambio de celular queda en la auditoría una sola vez');

select pg_temp.actuar_como(:'aux', :'s_aux');
select throws_ok($$ select api.familia_mis_datos() $$, 'PT403', 'Esta sección es para los apoderados.',
  'una cuenta sin perfil de apoderado no tiene «Mis datos»');

-- La institución corrige nombres, apellidos y documento --------------------------------------------------------
select is(api.apoderado_datos_corregir(gen_random_uuid(), :'v1', '  Rosa  María ', 'Prueba Díaz', 'DNI', '4123 4568',
  'Corrige el DNI a pedido de la madre') ->> 'numero_documento', '41234568', 'el auxiliar corrige el documento');
select pg_temp.actuar_como_postgres();
select is((select nombres || '|' || apellidos from app.cuenta where id = :'f1'), 'Rosa María|Prueba Díaz',
  'y los nombres y apellidos, normalizados');
select is((select motivo from app.auditoria where accion = 'apoderado.datos_corregir' and entidad_id = :'f1'),
  'Corrige el DNI a pedido de la madre', 'con su motivo en la auditoría');
select is((select antes ->> 'numero_documento' from app.auditoria where accion = 'apoderado.datos_corregir' and entidad_id = :'f1'),
  '41234567', 'y el dato anterior');

select pg_temp.actuar_como(:'aux', :'s_aux');
select throws_ok(format($$ select api.apoderado_datos_corregir(gen_random_uuid(), %L, 'Rosa', 'Prueba', 'DNI', '4123', 'Motivo') $$, :'v1'),
  'PT422', 'El DNI debe tener 8 dígitos.', 'el documento se valida');
select throws_ok(format($$ select api.apoderado_datos_corregir(gen_random_uuid(), %L, 'Rosa', 'Prueba', 'DNI', '41234567', '') $$, :'v1'),
  'PT422', null, 'sin motivo no se corrige');
select throws_ok(format($$ select api.apoderado_datos_corregir(gen_random_uuid(), %L, 'Pedro', 'Prueba', 'DNI', '41112222', 'Motivo') $$, :'v3'),
  'PT403', 'Los datos de una cuenta del personal los corrige el administrador.',
  'el auxiliar no corrige a alguien del personal');

select pg_temp.actuar_como(:'tutora', :'s_tutora');
select is(api.apoderado_datos_corregir(gen_random_uuid(), :'v1', 'Rosa María', 'Prueba Díaz', 'DNI', '41234569',
  'La tutora lo verificó con el DNI') ->> 'numero_documento', '41234569', 'la tutora corrige a un apoderado de su aula');
select throws_ok(format($$ select api.apoderado_datos_corregir(gen_random_uuid(), %L, 'Juan', 'Prueba', 'DNI', '41234567', 'Motivo') $$, :'v2'),
  'PT404', 'La solicitud no existe.', 'pero no a uno de otra aula');
select throws_ok(format($$ select api.apoderado_datos_corregir(gen_random_uuid(), %L, 'Ana', 'Tutora', 'DNI', '41112222', 'Motivo') $$, :'v3'),
  'PT403', 'Tus propios datos los corrige otra persona de la institución.', 'ni los suyos (N-118)');
select is((api.familia_mis_datos() ->> 'correo_editable')::boolean, false,
  'el correo de una cuenta del personal no lo cambia desde «Mis datos»');

select pg_temp.actuar_como(:'curso', :'s_curso');
select throws_ok(format($$ select api.apoderado_datos_corregir(gen_random_uuid(), %L, 'Rosa', 'Prueba', 'DNI', '41234567', 'Motivo') $$, :'v1'),
  'PT403', null, 'un docente sin tutoría no corrige');

select pg_temp.actuar_como(:'admin', :'s_admin');
select is(api.apoderado_datos_corregir(gen_random_uuid(), :'v3', 'Ana Lucía', 'Tutora', 'DNI', '41112223',
  'Corrige el DNI de la tutora') ->> 'nombres', 'Ana Lucía', 'el administrador sí corrige a alguien del personal');
select pg_temp.actuar_como_postgres();
select is((select telefono from app.apoderado where cuenta_id = :'f1'), '923456789',
  'corregir los datos no toca el celular');

select * from finish();
rollback;
