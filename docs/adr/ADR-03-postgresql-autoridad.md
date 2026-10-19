# ADR-03: PostgreSQL como autoridad de las reglas transaccionales

- **Estado:** aceptado
- **Fecha:** 2026-10-19
- **Fuente:** Base Maestra §2

## Contexto

Hay escaneos concurrentes desde varias laptops y la auditoría debe confirmarse junto con el cambio.

## Decisión

Cada comando es una RPC SQL que valida, escribe, audita y confirma en una sola transacción. Python coordina y no reparte un cambio atómico en varias llamadas.

## Consecuencias

Las pruebas de reglas se hacen con pgTAP sobre PostgreSQL real.
