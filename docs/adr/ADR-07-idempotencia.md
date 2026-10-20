# ADR-07: Idempotencia durable

- **Estado:** aceptado
- **Fecha:** 2026-10-19
- **Fuente:** Base Maestra §2

## Contexto

La red de la puerta puede fallar después de que la base confirme.

## Decisión

Cada comando lleva un `operation_id` generado por el cliente. Misma clave y mismo contenido: devuelve el resultado anterior. Misma clave con otro contenido: conflicto. Además, unicidad de negocio en la base.

## Consecuencias

El cliente puede mostrar «incierto» y consultar el resultado sin duplicar.
