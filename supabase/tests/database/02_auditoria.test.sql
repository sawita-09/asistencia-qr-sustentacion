-- Auditoría (RF-AUD-01, RNF-05, invariante 10).
begin;
create extension if not exists pgtap with schema extensions;
select plan(13);

-- Sin usuario ni proceso del sistema: se rechaza.
select throws_ok(
  $$ select app.auditar('prueba.accion', 'prueba', '1') $$,
  'PT401',
  'No se pudo identificar al responsable de la operación.',
  'sin actor identificado no se puede auditar'
);

-- Usuario autenticado (simulando el JWT y la cabecera que reenvía la API).
select set_config('request.jwt.claims',
  '{"sub": "11111111-1111-1111-1111-111111111111", "role": "authenticated"}', true);
select set_config('request.headers', '{"x-request-id": "abc12345-prueba"}', true);

select lives_ok(
  $$ select app.auditar('prueba.crear', 'prueba', '42', null, '{"valor": 1}', '  motivo de prueba  ') $$,
  'un usuario autenticado puede auditar'
);
select results_eq(
  $$ select tipo_actor, actor_id, actor_sistema, entidad_id, motivo, request_id
       from app.auditoria where accion = 'prueba.crear' $$,
  $$ values ('USUARIO'::text, '11111111-1111-1111-1111-111111111111'::uuid, null::text,
             '42'::text, 'motivo de prueba'::text, 'abc12345-prueba'::text) $$,
  'se registran el usuario, la entidad, el motivo recortado y el request_id'
);

select set_config('request.headers', '{"x-request-id": "<script>"}', true);
select app.auditar('prueba.cabecera', 'prueba', '43', null, null, '   ');
select results_eq(
  $$ select request_id, motivo from app.auditoria where accion = 'prueba.cabecera' $$,
  $$ values (null::text, null::text) $$,
  'un request_id inválido y un motivo vacío se guardan como nulos'
);

-- Proceso del sistema (por ejemplo, una tarea de pg_cron).
select set_config('request.jwt.claims', '', true);
select set_config('request.headers', '', true);
select app.iniciar_proceso_sistema('pg_cron:prueba');
select app.auditar('prueba.sistema', 'prueba', '44');
select results_eq(
  $$ select tipo_actor, actor_id, actor_sistema from app.auditoria where accion = 'prueba.sistema' $$,
  $$ values ('SISTEMA'::text, null::uuid, 'pg_cron:prueba'::text) $$,
  'un proceso del sistema queda identificado por su nombre'
);
select throws_ok(
  $$ select app.iniciar_proceso_sistema('nombre con espacios') $$,
  'P0001',
  null,
  'se rechaza un nombre de proceso inválido'
);

-- Validaciones de formato.
select throws_ok(
  $$ select app.auditar('Acción Inválida', 'prueba', '1') $$,
  '23514',
  null,
  'se rechaza una acción con formato inválido'
);

-- Inmutabilidad.
select throws_ok(
  $$ update app.auditoria set motivo = 'alterado' $$,
  'PT403',
  'La auditoría no se puede modificar ni eliminar.',
  'no se puede modificar la auditoría'
);
select throws_ok(
  $$ delete from app.auditoria $$,
  'PT403',
  'La auditoría no se puede modificar ni eliminar.',
  'no se puede eliminar la auditoría'
);
select throws_ok(
  $$ truncate app.auditoria $$,
  'PT403',
  'La auditoría no se puede modificar ni eliminar.',
  'no se puede vaciar la auditoría'
);

-- Los roles de la aplicación no ven la tabla ni invocan estas funciones.
select ok(not has_table_privilege('authenticated', 'app.auditoria', 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE'),
  'authenticated no tiene privilegios sobre app.auditoria');
select ok(not has_function_privilege('authenticated', 'app.iniciar_proceso_sistema(text)', 'EXECUTE'),
  'authenticated no puede hacerse pasar por un proceso del sistema');
select ok(not has_function_privilege('authenticated',
  'app.auditar(text, text, text, jsonb, jsonb, text)', 'EXECUTE'),
  'authenticated no puede escribir auditoría directamente');

select * from finish();
rollback;
