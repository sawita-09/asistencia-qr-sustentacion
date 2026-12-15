-- Asistente: solo aprende de las correcciones (no de «Está bien») y la frase guardada no lleva
-- correos, números de 7 cifras ni nombres de cuentas (Base §6.17, RF-ASE-02/13/15, N-242,
-- ADR-21; hallazgos 20 y 22 de la revisión del 12-12-2026). Datos ficticios.
begin;
create extension if not exists pgtap with schema extensions;
\ir ../ayudantes/autenticacion.psql
select plan(27);

select pg_temp.crear_personal('admin@prueba.local', array['ADMIN']) as admin \gset
select pg_temp.crear_sesion(:'admin') as s_admin \gset
select pg_temp.crear_personal('aux1@prueba.local', array['AUXILIAR']) as aux1 \gset
select pg_temp.crear_sesion(:'aux1') as s_aux1 \gset
update app.cuenta set nombres = 'Pedrito', apellidos = 'Gutierrez Ficticio' where id = :'aux1';
select pg_temp.crear_usuario('mama@prueba.local') as fam \gset
insert into app.cuenta (id, tipo, nombres, apellidos) values (:'fam', 'FAMILIA', 'Carmela', 'Salazar Ficticia');

-- Permisos -------------------------------------------------------------------------------------------------
select ok(has_function_privilege('service_role', 'api.asistente_nombres_personas()', 'EXECUTE')
          and not has_function_privilege('authenticated', 'api.asistente_nombres_personas()', 'EXECUTE')
          and not has_function_privilege('anon', 'api.asistente_nombres_personas()', 'EXECUTE'),
  'los nombres de las cuentas solo los pide el backend (service_role)');
select ok(not has_function_privilege('authenticated', 'app.asistente_frase_ensena(text, text, text)', 'EXECUTE')
          and not has_function_privilege('service_role', 'app.asistente_frase_ensena(text, text, text)', 'EXECUTE'),
  'el criterio de aprendizaje no se expone');
select ok(has_function_privilege('authenticated', 'api.asistente_corregir(uuid, text)', 'EXECUTE')
          and has_function_privilege('authenticated', 'api.asistente_registrar(text, jsonb, boolean, integer, text)', 'EXECUTE')
          and not has_function_privilege('anon', 'api.asistente_registrar(text, jsonb, boolean, integer, text)', 'EXECUTE'),
  'corregir y registrar conservan sus permisos');

-- Nombres de las cuentas ---------------------------------------------------------------------------------------
select pg_temp.actuar_como_postgres();
select api.asistente_nombres_personas() as personas \gset
select ok(:'personas'::jsonb @> '[{"nombres": "Pedrito", "apellidos": "Gutierrez Ficticio"}]',
  'trae los nombres del personal');
select ok(:'personas'::jsonb @> '[{"nombres": "Carmela", "apellidos": "Salazar Ficticia"}]',
  'y los de los apoderados (cuentas de familia)');
select ok(not exists (select 1 from jsonb_array_elements(:'personas'::jsonb) p
                       where (select array_agg(k order by k) from jsonb_object_keys(p) k)
                             <> array['apellidos', 'nombres']),
  'solo nombre y apellidos: ni id, ni correo, ni rol');

-- Criterio de aprendizaje -------------------------------------------------------------------------------------
select is(app.asistente_frase_ensena('quienes faltaron hoy', 'faltas_cuantas', 'faltas_quienes'), true,
  'una corrección de 3 palabras enseña');
select is(app.asistente_frase_ensena('quienes faltaron hoy', 'faltas_quienes', 'faltas_quienes'), false,
  '«Está bien» (la misma intención) no enseña');
select is(app.asistente_frase_ensena('en 2B?', 'faltas_cuantas', 'faltas_quienes'), false,
  'una frase de menos de 3 palabras no enseña aunque se corrija');
select is(app.asistente_frase_ensena('  y   en  ', 'faltas_cuantas', 'faltas_quienes'), false,
  'los espacios de sobra no cuentan como palabras');
select is(app.asistente_frase_ensena('quienes faltaron hoy', 'faltas_cuantas', null), false,
  'una pregunta sin revisar no enseña');

-- Registro: correos y números de 7 cifras ---------------------------------------------------------------------
select pg_temp.actuar_como(:'aux1', :'s_aux1');
select api.asistente_registrar('faltas_cuantas', '{}', true, 5, 'el dni 4123456 vino?') as r1 \gset
select api.asistente_registrar('faltas_cuantas', '{}', true, 5, 'escribe a ana.lopez@correo.pe hoy') as r2 \gset
select api.asistente_registrar('faltas_cuantas', '{}', true, 5, 'cuantos faltaron el 08-11-2026') as r3 \gset
select api.asistente_registrar('faltas_cuantas', '{}', true, 5, 'faltas del 123456 x') as r4 \gset
select pg_temp.actuar_como_postgres();
select ok((select frase is null from app.asistente_uso where id = :'r1'),
  'con un número de 7 cifras la pregunta se registra sin la frase');
select ok((select frase is null from app.asistente_uso where id = :'r2'),
  'con un correo, también sin la frase');
select is((select frase from app.asistente_uso where id = :'r3'), 'cuantos faltaron el 08-11-2026',
  'una fecha con guiones se guarda (no es un documento)');
select is((select frase from app.asistente_uso where id = :'r4'), 'faltas del 123456 x',
  'un número de 6 cifras sí se guarda');

-- Corregir y «Está bien» ----------------------------------------------------------------------------------------
select pg_temp.actuar_como(:'aux1', :'s_aux1');
select api.asistente_registrar('faltas_cuantas', '{"aula": "2B"}', true, 5, '¿y en 2B?') as c_contexto \gset
select api.asistente_registrar('faltas_cuantas', '{}', true, 5, 'lista de los que no vinieron') as c_mal \gset
select api.asistente_registrar('faltas_cuantas', '{}', true, 5, 'en 2B?') as c_corta \gset
select api.asistente_registrar('faltas_quienes', '{}', true, 5, 'quienes faltaron en el aula') as c_vieja \gset

select pg_temp.actuar_como(:'admin', :'s_admin');
select api.asistente_corregir(:'c_contexto', 'faltas_cuantas') as res_bien \gset
select is(:'res_bien'::jsonb ->> 'ensena', 'false', '«Está bien» responde que no enseña');
select is(api.asistente_corregir(:'c_mal', 'faltas_quienes') ->> 'ensena', 'true',
  'una corrección de 3 palabras o más responde que enseña');
select is(api.asistente_corregir(:'c_corta', 'faltas_quienes') ->> 'ensena', 'false',
  'una corrección de 2 palabras no enseña');

select pg_temp.actuar_como_postgres();
select ok((select intencion_correcta = 'faltas_cuantas' and revisado_por = :'admin' and revisado_en is not null
             from app.asistente_uso where id = :'c_contexto'),
  '«Está bien» la deja marcada como revisada y bien entendida');
select is((select despues ->> 'ensena' from app.auditoria
            where accion = 'asistente.corregir' and entidad_id = :'c_contexto'), 'false',
  'la auditoría registra que no enseña');
-- Una pregunta confirmada con «Está bien» antes de esta migración (dato ya existente).
update app.asistente_uso
   set intencion_correcta = intencion, revisado_por = :'admin', revisado_en = clock_timestamp()
 where id = :'c_vieja';

select is(api.asistente_ejemplos(),
  jsonb_build_array(jsonb_build_object('frase', 'lista de los que no vinieron', 'intencion', 'faltas_quienes')),
  'el backend solo aprende de la corrección de 3 palabras o más');
select ok(not api.asistente_ejemplos()::text like '%2B%',
  'ni «¿y en 2B?» confirmada ni «en 2B?» corregida se usan como ejemplo');
select ok(not api.asistente_ejemplos()::text like '%quienes faltaron en el aula%',
  'una confirmación ya guardada antes tampoco se usa (sin borrar el dato)');
select ok((select intencion_correcta is not null from app.asistente_uso where id = :'c_vieja'),
  'el dato de la confirmación vieja sigue ahí');
select pg_temp.actuar_como(:'admin', :'s_admin');
select is(api.asistente_entrenamiento(),
  jsonb_build_array(jsonb_build_object('frase', 'lista de los que no vinieron', 'intencion', 'faltas_quienes')),
  'la descarga para reentrenar usa el mismo criterio');
select api.asistente_preguntas() as lista \gset
select is((:'lista'::jsonb -> 'resumen' ->> 'corregidas')::int, 2,
  'el resumen sigue contando como corregidas las de intención distinta');
select ok((:'lista'::jsonb -> 'preguntas') @> jsonb_build_array(jsonb_build_object(
             'id', :'c_contexto', 'intencion_correcta', 'faltas_cuantas')),
  'el apartado muestra la confirmada como revisada');

select * from finish();
rollback;
