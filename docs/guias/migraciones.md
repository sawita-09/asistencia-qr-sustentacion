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
create or replace function api.ejemplo_listar()
returns setof app.ejemplo
language plpgsql
stable
security definer
set search_path = ''               -- obligatorio: nombres siempre cualificados
as $$
begin
  perform app.exigir_rol(array['ADMIN']);   -- autorización dentro de la RPC (disponible desde F2)
  return query select * from app.ejemplo;
end;
$$;

-- 3. Privilegios: primero se quita todo, luego se concede lo mínimo.
revoke all on table app.ejemplo from public, anon, authenticated;
revoke all on function api.ejemplo_listar() from public, anon, authenticated;
grant execute on function api.ejemplo_listar() to authenticated;
```

## Piezas del núcleo (F1) que toda RPC usa

| Pieza | Uso |
|---|---|
| `app.lanzar(codigo, mensaje, estado_http)` | Único modo de rechazar por una regla de negocio. SQLSTATE `PTnnn` → estado HTTP; `HINT` = código estable; mensaje en español sin identificadores internos ni datos personales. |
| `app.fecha_escolar(instante)` / `app.hora_escolar(instante)` | Fecha y hora oficiales en la zona institucional. Nunca usar `current_date` ni `now()::date`. |
| `app.auditar(accion, entidad, entidad_id, antes, despues, motivo)` | En la misma transacción que el cambio. El actor (usuario del JWT o proceso del sistema) y el `request_id` se obtienen solos. |
| `app.idempotencia_iniciar(operation_id, comando, contenido)` / `app.idempotencia_registrar(...)` | Al inicio y al final de cada comando que el cliente puede reintentar. |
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
npm run db:test           # ejecuta supabase/tests/**/*.sql (pgTAP)
```
