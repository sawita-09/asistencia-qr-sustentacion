# ADR-05: Tablas en un esquema privado

- **Estado:** aceptado
- **Fecha:** 2026-10-19
- **Fuente:** Base Maestra §2

## Contexto

Supabase expone `public` por la API de datos y concede privilegios amplios por defecto (incluido `TRUNCATE`, que RLS no protege); PostgreSQL concede `EXECUTE` a `PUBLIC` en cada función nueva (lección de la migración 032 anterior).

## Decisión

Las tablas viven en el esquema `app`, que no se expone. Solo se expone el esquema `api`, con funciones. Cada migración hace `REVOKE` y `GRANT` explícitos; una prueba pgTAP falla si algo queda expuesto.

## Consecuencias

No se usa la API de datos de Supabase desde el navegador para datos del dominio.
