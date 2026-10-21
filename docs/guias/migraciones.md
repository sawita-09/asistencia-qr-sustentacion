# Guía de migraciones y pruebas SQL

Aplica la Base Maestra §11.1 y los ADR-03, 04, 05 y 11.

## Crear una migración

```bash
npm run db:nueva -- <descripcion_en_snake_case>
# crea supabase/migrations/<timestamp>_<descripcion>.sql
```

- **Una migración aplicada nunca se edita.** Los cambios se hacen con una migración nueva.
- Cada migración va acompañada de su prueba pgTAP en `supabase/tests/database/`.
- Una migración que transforma datos existentes incluye una comprobación previa
  (aborta con `RAISE EXCEPTION` si no se cumplen las precondiciones) y una
  comprobación posterior dentro de la misma transacción.

## Plantilla

```sql
-- =============================================================================
-- <Título corto>
-- Requisitos: RF-xxx, RF-yyy · Base Maestra §n
-- Qué hace:   <una o dos líneas>
-- Reversión:  <cómo compensar si hiciera falta; nunca borrar datos válidos>
-- =============================================================================

-- 1. Estructura (siempre en el esquema privado `app`).
create table app.ejemplo (
  id uuid primary key default gen_random_uuid(),
  creado_en timestamptz not null default now()
);
alter table app.ejemplo enable row level security;

-- 2. Funciones. Las expuestas viven en `api`; las internas, en `app`.
--    Nunca STABLE ni IMMUTABLE si la función puede llamar a app.lanzar() o a
--    app.exigir_personal() (esta última puede escribir actividad): `db lint` lo detecta.
create function api.ejemplo_listar()
returns jsonb
language plpgsql
security definer
set search_path = ''               -- obligatorio: nombres siempre cualificados
as $$
begin
  -- Autorización dentro de la RPC (F2). Roles admitidos (NULL = cualquier personal);
  -- el segundo argumento es true solo en comandos y acciones humanas (RF-ACC-05).
  perform app.exigir_personal(array['ADMIN'], false);
  return coalesce((select jsonb_agg(to_jsonb(e)) from app.ejemplo e), '[]'::jsonb);
end;
$$;

-- 3. Privilegios: primero se quita todo (también a service_role), luego se
--    concede lo mínimo. Las funciones internas de `app` no se conceden a nadie.
revoke all on table app.ejemplo from public, anon, authenticated, service_role;
revoke all on function api.ejemplo_listar() from public, anon, authenticated, service_role;
grant execute on function api.ejemplo_listar() to authenticated;
```

- Para **cambiar una función ya aplicada** se usa `create or replace` en una migración
  nueva (misma firma y mismo tipo de retorno). Si cambia la firma, se hace `drop function`
  de la anterior y se crea la nueva, y se actualizan los `revoke`/`grant`. Comprobar que la
  API y las pruebas ya no usen la firma antigua (`hasnt_function` en pgTAP).

## Piezas del núcleo (F1) que toda RPC usa

| Pieza | Uso |
|---|---|
| `app.lanzar(codigo, mensaje, estado_http)` | Único modo de rechazar por una regla de negocio. SQLSTATE `PTnnn` → estado HTTP; `HINT` = código estable; mensaje en español sin identificadores internos ni datos personales. |
| `app.fecha_escolar(instante)` / `app.hora_escolar(instante)` | Fecha y hora oficiales en la zona institucional. Nunca usar `current_date` ni `now()::date`. |
| `app.auditar(accion, entidad, entidad_id, antes, despues, motivo)` | En la misma transacción que el cambio. El actor (usuario del JWT o proceso del sistema) y el `request_id` se obtienen solos. |
| `app.idempotencia_iniciar(operation_id, comando, contenido)` / `app.idempotencia_registrar(...)` | Al inicio y al final de cada comando que el cliente puede reintentar. El `contenido` debe incluir **todo** lo que define la operación (también el motivo). |
| `app.exigir_personal(roles, registrar_actividad)` (F2) | Punto único de autorización: sesión vigente, cuenta activa, tipo personal y rol. Toda RPC del personal empieza aquí. |
| `app.exigir_motivo(motivo)` (F2) | Valida el motivo (3–500 caracteres) de toda modificación sensible (invariante 10). |
| `app.iniciar_proceso_sistema('pg_cron:tarea')` | Solo en tareas internas, antes de cualquier cambio. |

Patrón de una RPC de comando:

```sql
v_previo := app.idempotencia_iniciar(p_operation_id, 'asistencia.ingreso_qr', v_contenido);
if v_previo is not null then
  return v_previo;                      -- reintento: mismo resultado, sin efectos nuevos
end if;
-- validar → escribir → app.auditar(...) → armar v_resultado
perform app.idempotencia_registrar(p_operation_id, 'asistencia.ingreso_qr', v_contenido, v_resultado);
return v_resultado;
```

## Docker en este equipo

El usuario debe pertenecer al grupo `docker`. Si se acaba de agregar y la sesión
aún no lo refleja, los comandos se ejecutan con `newgrp docker`:

```bash
newgrp docker <<'FIN'
npm run db:start
FIN
```

## Reglas que verifica la CI

1. `anon` no tiene ningún privilegio sobre tablas, secuencias ni funciones de la aplicación.
2. `authenticated` no tiene privilegios directos sobre tablas del esquema `app`.
3. Toda función de `api` es `security definer` con `search_path` fijado.
4. Toda tabla de `app` tiene RLS activado.

Se revisa en cada PR (no es automático): toda modificación sensible llama a
`app.auditar()` en la misma transacción y tiene una prueba pgTAP que lo comprueba.

## Ejecutar las pruebas

```bash
npm run db:start          # primera vez: descarga imágenes Docker
npm run db:reset          # aplica todas las migraciones desde cero
npm run db:lint           # análisis de PL/pgSQL (falla con advertencias)
npm run db:test           # ejecuta supabase/tests/**/*.sql (pgTAP): ahí solo van pruebas pgTAP
npm run db:test:aislado   # TODA la batería (lint, pgTAP, concurrencia) en una base efímera
```

**Batería completa sin borrar la base local.** El archivo 06 y la prueba de
concurrencia necesitan una base **sin administradores**; sobre la base de uso manual
(con datos de demostración) abortan o se omiten, y una prueba omitida **no cuenta como
aprobada** (el script de concurrencia sale con código 2). `npm run db:test:aislado`
(`supabase/tests/entorno_aislado.sh`) levanta una pila Supabase efímera con otros
puertos, aplica las migraciones desde cero y ejecuta todo; con `DETENER=1` la apaga al
terminar. Es lo mismo que hace la CI. Los scripts de concurrencia exigen `DB_URL` (no
tienen valor predeterminado, para no escribir nunca en la base de demostración):
`DB_URL=postgresql://postgres:postgres@127.0.0.1:54342/postgres bash supabase/tests/concurrencia/<script>.sh`.

Cuando todo pasa a la primera, comprueba que las pruebas detectan fallos: introduce un
error a propósito (por ejemplo, con `create or replace` directo sobre la base efímera),
vuelve a ejecutar y revierte con `db reset`.
