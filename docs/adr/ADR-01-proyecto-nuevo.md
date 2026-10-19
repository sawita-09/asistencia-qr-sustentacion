# ADR-01: Proyecto nuevo con reutilización selectiva

- **Estado:** aceptado
- **Fecha:** 2026-10-19
- **Fuente:** Base Maestra §2

## Contexto

El sistema anterior (`Codigo_Anterior/`) creció sin reglas claras desde el inicio; las reglas institucionales cambiaron (solo PDF, U, varios roles, movimientos múltiples, cierres versionados) y su modelo de datos no las representa.

## Decisión

Se construye un repositorio, un esquema y un proyecto Supabase nuevos. Del código anterior solo se toman patrones o funciones puntuales, adaptados y con prueba (Base Maestra §17). Sustituye al ADR-001 de la Base v1.2 («evolución in situ»).

## Consecuencias

Más trabajo inicial, pero código y base limpios. Ninguna migración antigua se aplica al proyecto nuevo.
