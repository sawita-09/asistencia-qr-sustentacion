# ADR-12: Cuentas separadas para personal y familia

- **Estado:** sustituido por [ADR-14](ADR-14-una-cuenta-con-perfil-familiar.md) (2026-10-22)
- **Fecha:** 2026-10-19
- **Fuente:** Base Maestra §2

## Contexto

Un docente puede ser también apoderado; mezclar ámbitos en una cuenta complica la seguridad.

## Decisión

Una cuenta es de tipo `PERSONAL` (con uno o varios roles de personal) o `FAMILIA` (apoderado). Una persona que cumple ambos papeles usa dos cuentas.

## Consecuencias

Las políticas y los permisos nunca combinan el ámbito familiar con el del personal.
