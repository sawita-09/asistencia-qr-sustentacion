-- Operaciones idempotentes (ADR-07, RF-ASI-05).
begin;
create extension if not exists pgtap with schema extensions;
select plan(9);

select set_config('request.jwt.claims',
  '{"sub": "11111111-1111-1111-1111-111111111111", "role": "authenticated"}', true);

select is(
  app.huella_contenido('{"b": 2, "a": 1}'),
  app.huella_contenido('{"a": 1, "b": 2}'),
  'la huella no depende del orden de las claves'
);

select is(
  app.idempotencia_iniciar('aaaaaaaa-0000-0000-0000-000000000001', 'prueba.marcar', '{"x": 1}'),
  null,
  'una clave nueva no tiene resultado previo'
);

select lives_ok(
  $$ select app.idempotencia_registrar('aaaaaaaa-0000-0000-0000-000000000001', 'prueba.marcar',
       '{"x": 1}', '{"resultado": "confirmado"}') $$,
  'se registra el resultado confirmado'
);

select is(
  app.idempotencia_iniciar('aaaaaaaa-0000-0000-0000-000000000001', 'prueba.marcar', '{"x": 1}'),
  '{"resultado": "confirmado"}'::jsonb,
  'el reintento con el mismo contenido devuelve el resultado anterior'
);

select throws_ok(
  $$ select app.idempotencia_iniciar('aaaaaaaa-0000-0000-0000-000000000001', 'prueba.marcar', '{"x": 2}') $$,
  'PT409',
  'El identificador de la operación ya se usó con otros datos.',
  'la misma clave con otro contenido es un conflicto'
);

select throws_ok(
  $$ select app.idempotencia_iniciar('aaaaaaaa-0000-0000-0000-000000000001', 'prueba.otro', '{"x": 1}') $$,
  'PT409',
  'El identificador de la operación ya se usó con otros datos.',
  'la misma clave para otro comando es un conflicto'
);

select set_config('request.jwt.claims',
  '{"sub": "22222222-2222-2222-2222-222222222222", "role": "authenticated"}', true);
select throws_ok(
  $$ select app.idempotencia_iniciar('aaaaaaaa-0000-0000-0000-000000000001', 'prueba.marcar', '{"x": 1}') $$,
  'PT409',
  'El identificador de la operación ya se usó con otros datos.',
  'otro usuario no puede leer el resultado de una clave ajena'
);

select throws_ok(
  $$ select app.idempotencia_iniciar(null, 'prueba.marcar', '{}') $$,
  'PT422',
  'La operación no tiene identificador.',
  'una operación sin identificador se rechaza'
);

select ok(not has_table_privilege('authenticated', 'app.operacion_idempotente', 'SELECT'),
  'authenticated no lee la tabla de operaciones');

select * from finish();
rollback;
