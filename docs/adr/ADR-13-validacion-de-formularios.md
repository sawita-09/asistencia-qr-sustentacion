# ADR-13: Validación de formularios en el cliente

- **Estado:** propuesto (pendiente de aprobación de la usuaria; hasta entonces rige la Base §13)
- **Fecha:** 2026-10-20
- **Fuente:** Base Maestra §13 y N-35; pendiente técnico D06

## Contexto

La Base §13 eligió React Hook Form + Zod para los formularios, «solo validación de formato;
la autoridad es el servidor». El frontend se construyó sin esas bibliotecas: unos 15
formularios validan a mano (campos obligatorios, longitudes, fechas) con componentes
propios y pruebas de Vitest, y cada regla de negocio se comprueba en SQL (ADR-03), que es
la única autoridad. La usuaria decidió (N-35) no reescribir formularios solo para
incorporar bibliotecas y pidió esta propuesta.

## Opciones

1. **Mantener la validación actual** y cambiar §13: los formularios siguen con su
   validación ligera; el servidor responde con códigos y mensajes estables que la interfaz
   muestra. Sin dependencias nuevas ni dos estilos en el código.
2. **Adoptar React Hook Form + Zod de forma gradual**: solo en formularios nuevos o en los
   que se reescriban por otra razón. Cumple §13 a largo plazo, pero durante años convivirían
   dos maneras de escribir un formulario.
3. **Migrar todo ahora**: descartada por N-35 (costo sin beneficio funcional).

## Recomendación

**Opción 1**, con una condición de revisión: si aparece un formulario con listas dinámicas
o muchas dependencias entre campos (por ejemplo, en E3 para apoderados), se evalúa adoptar
las bibliotecas **para ese formulario y los nuevos**, y se registra en un ADR que sustituya a
este. Razones: el servidor ya es la autoridad (las bibliotecas no añaden seguridad), los
formularios actuales son cortos y están probados, y un solo estilo es más fácil de mantener
para una persona (RNF-15).

## Consecuencias

- Al aprobarse: la Base §13 dice «validación ligera propia; la autoridad es el servidor» y
  D06 queda cerrado.
- Los formularios nuevos siguen el patrón actual (`useComando`, mensajes del servidor,
  validación de formato mínima antes de enviar).
