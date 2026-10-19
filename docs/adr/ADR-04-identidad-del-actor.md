# ADR-04: Identidad del actor por el JWT del usuario

- **Estado:** aceptado
- **Fecha:** 2026-10-19
- **Fuente:** Base Maestra §2

## Contexto

El sistema anterior llamaba a las RPC con la clave privilegiada y pasaba el actor como parámetro (`p_actor`): un error del backend podía suplantar a otro usuario.

## Decisión

FastAPI reenvía el JWT del usuario y las RPC obtienen el actor con `auth.uid()`. El actor nunca llega como parámetro. La clave privilegiada solo se usa para administrar Auth (invitar personal). Las tareas de `pg_cron` usan el actor `SISTEMA`.

## Consecuencias

Las RPC deben poder ejecutarse con el rol `authenticated`; los permisos se comprueban dentro de cada función.
