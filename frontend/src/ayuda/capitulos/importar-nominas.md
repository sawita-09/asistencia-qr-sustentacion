# Importar nóminas

![Vista previa de una nómina importada, con el estado de cada fila](/capturas/importar-nominas.png)

Pantalla de ejemplo con datos ficticios.

## Para qué sirve

Carga un aula completa desde la **Nómina de Matrícula en PDF descargada de SIAGIE**. El sistema
lee cada fila, valida la institución, el grado y la sección contra el aula elegida y compara el
conteo con el **Resumen** de la nómina. Nunca quita estudiantes existentes.

## Quién puede usarla

Administrador y auxiliar. **Deshacer** una importación equivocada: solo el administrador.

## Paso a paso

1. Elige el **Aula** y el **Archivo PDF** (solo el PDF original de SIAGIE: no escaneado, sin
   contraseña, máximo 5 MiB y 20 páginas). Toca **Leer nómina**.
2. Revisa la **Vista previa**: cada fila sale como válida, duplicada, en conflicto o rechazada,
   con su **Fecha efectiva** (se propone el inicio del periodo; puedes cambiarla por fila o
   **Aplicar a todas las válidas**).
3. Marca **«Revisé las filas elegidas y su fecha efectiva»** y toca **Importar**. Se aplican
   todas las filas válidas o ninguna; el **Resultado** se muestra por fila.
4. **Lotes importados** guarda cada importación: quién, cuándo, aula y filas. Si una nómina se
   importó por error (por ejemplo, en otra aula), el administrador abre **Revisar** y usa
   **Deshacer importación** con motivo. Los estudiantes salen de esa aula, pero no se borran;
   si alguno ya tiene asistencia o justificaciones, primero hay que resolver eso.

## Qué significa cada situación

- **Válida**: se creará o se asignará al aula.
- **Duplicada**: ya está en esa aula (por documento, nunca solo por nombre).
- **En conflicto**: ya está en **otra aula** del mismo año; el traslado se hace desde su ficha.
- **Rechazada**: datos inválidos; se muestra el motivo.
- **El conteo no coincide con el Resumen**: la importación no se confirma; revisa el PDF.

## Preguntas frecuentes

- **¿Se guarda el PDF?** No: se lee y se descarta, también si hay error.
- **¿Se puede importar una nómina adicional con un solo estudiante?** Sí.
