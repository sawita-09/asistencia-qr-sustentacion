# ADR-11: Migraciones con Supabase CLI y pruebas pgTAP

- **Estado:** aceptado
- **Fecha:** 2026-10-19
- **Fuente:** Base Maestra §2

## Contexto

El proyecto anterior tenía migraciones y pruebas SQL manuales, difíciles de reproducir.

## Decisión

Las migraciones viven en `supabase/migrations/` y las pruebas pgTAP en `supabase/tests/`, ejecutadas localmente y en CI con `supabase test db`.

## Consecuencias

Cada migración incluye sus pruebas y sus `REVOKE`/`GRANT`.
