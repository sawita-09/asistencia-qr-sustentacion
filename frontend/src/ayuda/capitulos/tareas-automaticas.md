# Tareas automáticas

## Para qué sirve

Dos tareas que el sistema hace solo a la hora programada: el **cierre automático** del día (pone
falta a quien no ingresó, como el cierre manual) y la **salida automática** (da por salidos, al
fin de la salida, a quienes ingresaron y no tienen otro movimiento). Se activan por separado.

## Quién puede usarla

Administrador y auxiliar.

## Paso a paso

1. Revisa cada tarea: si está **Activa**, su horario efectivo (**Límite QR**, **Fin de la
   salida**) y **Sin clases** cuando hoy no toca.
2. **Cambiar** → activa o desactiva y **Guardar**. Actívalas cuando el personal ya registre con
   normalidad.
3. **Últimas ejecuciones**: cuándo corrió cada una, por aula, con retrasos y fallos.
4. **Ejecutar ahora**: fuerza la tarea de hoy (por ejemplo, si el sistema estuvo apagado a la
   hora programada). No duplica efectos.

## Qué significa cada resultado

- El sistema revisa cada **5 minutos**; cada tarea corre **una sola vez por aula y día** y se
  recupera sola si hubo un retraso.
- Una salida automática **dudosa** (por ejemplo, un estudiante con salida temporal sin retorno)
  no se da por hecha: pasa a **Registros por revisar** o queda **sin confirmar** en **Sin salida
  registrada**.
- Quien está en una **permanencia** queda excluido de la salida automática.

## Preguntas frecuentes

- **¿Se pueden poner por grado o por aula?** No hace falta: cada tarea corre **por aula, según el
  horario de esa aula**. Si un día 1.º sale antes, crea en **Horarios** una excepción de horario
  para **Un grado** → 1.º: su cierre y su salida automática correrán a esa hora, y las demás aulas
  a la suya.
- **¿La salida automática cambia la asistencia?** No: una salida nunca cambia la clasificación
  del ingreso.
- **¿Cómo activo el cierre automático?** En **Cierre automático del día**, **Cambiar** →
  **Activa** y **Guardar**. Desde ese día cierra cada aula sola, a su hora.
- **¿A qué hora corre el cierre automático (a qué hora se cierra el día solo)?** Unos minutos después del **límite del QR** de cada aula
  (15 por defecto). Esos minutos se cambian en **Cambiar** (de 0 a 240).
- **El cierre automático no se hizo**: revisa que esté **Activa**, que el día tenga clases y en
  **Últimas ejecuciones** si falló. **Ejecutar ahora** hace lo que ya está vencido, sin repetir
  lo hecho.
- **¿Cómo desactivo la salida automática?** **Cambiar** → desmarca **Activa** → **Guardar**.
