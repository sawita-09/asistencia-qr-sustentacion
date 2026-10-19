# Guía de migraciones y pruebas SQL

Aplica la Base Maestra §11.1 y los ADR-03, 04, 05 y 11.

## Crear una migración

```bash
npx supabase migration new <descripcion_en_snake_case>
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
  perform app.exigir_rol(array['ADMIN']);   -- autorización dentro de la RPC
  return query select * from app.ejemplo;
end;
$$;

-- 3. Privilegios: primero se quita todo, luego se concede lo mínimo.
revoke all on table app.ejemplo from public, anon, authenticated;
revoke all on function api.ejemplo_listar() from public, anon, authenticated;
grant execute on function api.ejemplo_listar() to authenticated;
```

## Reglas que verifica la CI

1. `anon` no tiene ningún privilegio sobre tablas, secuencias ni funciones de la aplicación.
2. `authenticated` no tiene privilegios directos sobre tablas del esquema `app`.
3. Toda función de `api` es `security definer` con `search_path` fijado.
4. Toda tabla de `app` tiene RLS activado.
5. Toda modificación sensible escribe auditoría en la misma transacción.

## Ejecutar las pruebas

```bash
npx supabase start        # primera vez: descarga imágenes Docker
npx supabase db reset     # aplica todas las migraciones desde cero
npx supabase test db      # ejecuta supabase/tests/**/*.sql (pgTAP)
```
