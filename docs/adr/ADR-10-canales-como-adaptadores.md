# ADR-10: Canales de notificación como adaptadores

- **Estado:** aceptado
- **Fecha:** 2026-10-19
- **Fuente:** Base Maestra §2

## Contexto

Hoy solo se usará Web Push, pero se quiere poder sumar Telegram, WhatsApp o SMS más adelante.

## Decisión

Las notificaciones pasan por un outbox y un adaptador por canal. La suscripción guarda el canal.

## Consecuencias

Agregar un canal no cambia el modelo de asistencia.
