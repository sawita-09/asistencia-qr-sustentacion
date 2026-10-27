-- La ficha del estudiante como centro: sus casos en revisión y el aviso de WhatsApp (F13c; N-178, N-179).
begin;
create extension if not exists pgtap with schema extensions;
\ir ../ayudantes/autenticacion.psql
select plan(9);

select pg_temp.crear_personal('admin@prueba.local', array['ADMIN']) as admin \gset
select pg_temp.crear_personal('aux@prueba.local', array['AUXILIAR']) as aux \gset
select pg_temp.crear_sesion(:'aux') as s_aux \gset
select pg_temp.crear_personal('doc@prueba.local', array['DOCENTE']) as doc \gset
select pg_temp.crear_sesion(:'doc') as s_doc \gset

-- Dos estudiantes ficticios con casos propios y un caso de aula (sin estudiante).
insert into app.estudiante (apellidos, nombres, fecha_nacimiento, creado_por)
values ('Aguilar', 'Ana', '2012-05-01', :'admin'), ('Benites', 'Luis', '2012-05-01', :'admin');
select id as e1 from app.estudiante where apellidos = 'Aguilar' \gset
select id as e2 from app.estudiante where apellidos = 'Benites' \gset
insert into app.caso_revision (tipo, estado, estudiante_id, desde)
values ('SUSPENSION_RETROACTIVA', 'ABIERTO', :'e1', current_date),
       ('INCORPORACION_RETROACTIVA', 'ABIERTO', :'e1', current_date),
       ('SUSPENSION_RETROACTIVA', 'RESUELTO', :'e1', current_date),
       ('SUSPENSION_RETROACTIVA', 'ABIERTO', :'e2', current_date),
       ('CAMBIO_CALENDARIO', 'ABIERTO', null, current_date);

-- Bandeja de casos por estudiante (N-178) -----------------------------------------------------------------------
select hasnt_function('api', 'casos_revision_listar', array['text', 'text', 'integer', 'integer'],
  'la firma sin estudiante ya no existe');
select ok(has_function_privilege('authenticated', 'api.casos_revision_listar(text, text, integer, integer, uuid)', 'EXECUTE')
          and not has_function_privilege('anon', 'api.casos_revision_listar(text, text, integer, integer, uuid)', 'EXECUTE'),
  'solo authenticated consulta la bandeja');
select pg_temp.actuar_como(:'aux', :'s_aux');
select is((api.casos_revision_listar('ABIERTO', null, 50, 0, :'e1') ->> 'total')::int, 2,
  'los casos abiertos de un estudiante (no los de otro ni los de aula)');
select is((select string_agg(f ->> 'tipo', ',' order by f ->> 'tipo')
             from jsonb_array_elements(api.casos_revision_listar('ABIERTO', null, 50, 0, :'e1') -> 'filas') f),
          'INCORPORACION_RETROACTIVA,SUSPENSION_RETROACTIVA', 'y sus filas');
select is((api.casos_revision_listar(null, null, 50, 0, :'e1') ->> 'total')::int, 3, 'con todos los estados, también el resuelto');
select is((api.casos_revision_listar('ABIERTO', null, 50, 0, :'e1') ->> 'abiertos')::int, 4,
  '«abiertos» sigue contando toda la institución (para el menú)');
select is((api.casos_revision_listar() ->> 'total')::int, 4, 'sin estudiante, la bandeja completa como antes');
select pg_temp.actuar_como(:'doc', :'s_doc');
select throws_ok(format($$ select api.casos_revision_listar('ABIERTO', null, 50, 0, %L) $$, :'e1'), 'PT403', null,
  'el docente no ve los casos ni de un estudiante');

-- El aviso de privacidad menciona WhatsApp y sigue siendo borrador (N-179, N-115) --------------------------------
select pg_temp.actuar_como_postgres();
select ok((app.aviso_privacidad_vigente()).borrador and (app.aviso_privacidad_vigente()).texto like '%WhatsApp%celular registrado%',
  'el aviso vigente informa del contacto por WhatsApp y sigue siendo borrador');

select * from finish();
rollback;
