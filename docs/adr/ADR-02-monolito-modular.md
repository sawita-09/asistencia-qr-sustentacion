# ADR-02: Monolito modular

- **Estado:** aceptado
- **Fecha:** 2026-10-19
- **Fuente:** Base Maestra §2

## Contexto

Un solo desarrollador, una institución y alrededor de 600 estudiantes.

## Decisión

SPA React + API FastAPI + PostgreSQL/Supabase. Sin microservicios, Redis, Kafka ni brokers.

## Consecuencias

Despliegue y transacciones sencillos. Los módulos se separan por carpetas y contratos, no por servicios.
