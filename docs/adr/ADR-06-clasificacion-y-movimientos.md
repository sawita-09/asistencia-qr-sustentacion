# ADR-06: Clasificación diaria separada de los movimientos

- **Estado:** aceptado
- **Fecha:** 2026-10-19
- **Fuente:** Base Maestra §2

## Contexto

Se necesitan varios ciclos de salida y retorno sin falsear el reporte de ingreso.

## Decisión

El estado diario (clasificación) y los hechos o movimientos (salidas, retornos, permanencia) son modelos distintos. Solo el ingreso o la presencia confirmada son únicos por estudiante y fecha.

## Consecuencias

El reporte mensual nunca se ve afectado por los movimientos.
