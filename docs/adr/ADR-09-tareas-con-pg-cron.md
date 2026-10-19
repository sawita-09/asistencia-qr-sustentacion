# ADR-09: Tareas programadas con pg_cron

- **Estado:** aceptado
- **Fecha:** 2026-10-19
- **Fuente:** Base Maestra §2

## Contexto

La infraestructura debe ser 100 % gratuita y los planes gratuitos no ofrecen procesos permanentes en segundo plano; el backend gratuito se duerme.

## Decisión

Cierre automático, salida automática y mantenimiento son funciones SQL idempotentes que ejecuta `pg_cron`. El despacho de Web Push (E3) lo hace una Edge Function invocada por `pg_cron`.

## Consecuencias

No hay proceso worker. Cada tarea registra su hora prevista, la efectiva y el resultado.
