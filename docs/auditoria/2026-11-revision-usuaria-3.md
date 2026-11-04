# Tercera revisión de la usuaria — registro fuera de horario y dudas de las pruebas (04-11-2026)

- **Origen:** observaciones de la usuaria al probar el sistema publicado con su cuenta
  (administradora con un estudiante vinculado como apoderada), después de F12 (E4).
- **Estado:** W1 aprobada por la usuaria el 04-11-2026 (opción B, solo el ingreso), registrada
  en la Base v2.48 como **N-202** e **implementada** en **F16a**
  (`fase-16a/registro-en-horario`, `docs/avances/F16a-registro-en-horario.md`). Las dudas D1 a D3 se respondieron sin cambios.
- **Cómo leerlo:** como en las rondas anteriores, para cada punto: qué pide, qué hace hoy
  (comprobado en el código), opciones con recomendación y decisión.

---

## W1 · Que no se pueda registrar asistencia fuera del horario de clases

**Qué pide.** Registró un ingreso a las 00:00 y le llegó el aviso a las 06:00. Quiere que solo
se pueda tomar asistencia en el horario del colegio (por ejemplo, de 7:00 a 15:30) y que fuera
de eso quede bloqueado, sin tener que elegir día por día. Intentó hacerlo con un bloqueo.

**Qué hace hoy.**

- El **escáner** ya está limitado por el Horario: ingreso en `[apertura, límite_QR)` (RF-ASI-03)
  y salida en `[salida_regular, fin_salida)` (RF-ASI-07). Por eso el ingreso de medianoche
  entró por **Registro manual**.
- El **ingreso manual** no tiene límite de hora (RF-ASI-04): solo rechaza fechas futuras, días
  no lectivos, bloqueos y periodos cerrados (`api.asistencia_ingreso_manual`).
- La **salida manual** sí tiene reglas: antes de la salida regular se rechaza; después del fin
  de la salida se acepta con motivo, que es como se registran las salidas tardías, lo que
  aparece en «Pendientes de salida» (N-69), la salida con permanencia autorizada (N-65) y la
  confirmación de la salida automática (N-73, N-78).
- Un **bloqueo** (RF-ORG-06) es un intervalo continuo `[desde, hasta)`, no una franja que se
  repite cada día: un bloqueo «desde hoy» sin fin bloquearía el ingreso para siempre.

**Opciones.**

- A. Dejarlo como está.
- **B. (Recomendada)** El ingreso manual de **hoy** solo dentro del horario de ese día y de esa
  aula (de la apertura al fin de la salida); los días anteriores se siguen cargando a cualquier
  hora como contingencia (RF-ASI-15); una habilitación amplía la franja.
- C. Una franja fija para todo, también para la contingencia (impide cargar el papel después
  de clases).

**Alcance.** Se propuso aplicarlo también a la salida manual, con excepciones para la
permanencia y la confirmación de la salida automática; la recomendación fue **solo el
ingreso**, que es lo que genera el aviso de «ingresó» de madrugada.

**Decisión (04-11-2026):** opción **B, solo el ingreso** → **N-202**.

---

## Dudas respondidas sin cambios

| N.º | Duda | Respuesta (regla vigente) |
|---|---|---|
| D1 | «La sesión del padre de familia siempre se me cierra por inactividad» | Su cuenta es del **personal** con perfil de apoderada: mantiene **una hora** (N-143, N-167). Una cuenta **solo de familia** dura **7 días** sin actividad. Para probar como una familia real, usar una cuenta solo de familia |
| D2 | «El aviso de un ingreso de las 00:00 llegó a las 06:00» | Los avisos se envían de **06:00 a 20:00** (N-160) para no despertar a las familias; lo generado de noche sale a las 06:00 si no venció (12 horas, N-151). Con N-202 ya no habrá ingresos manuales de madrugada |
| D3 | «¿Qué hace el bloqueo?» | Prohíbe una operación (ingreso, salida, retorno), por un medio (QR, manual o ambos), en un alcance (colegio, grado o aula), durante un intervalo continuo. Siempre prevalece sobre las habilitaciones. Sirve para casos puntuales (carnets en reposición, simulacro), no para el horario diario, que lo da el **Horario** |

## Estado de la implementación

| Punto | Estado |
|---|---|
| W1 | **Hecho** en F16a (N-202): migración `20261122100000`, franja en Registro manual, ayuda y pruebas |
| D1 a D3 | Respondidas; la ayuda de Bloqueos y de Registro manual se aclaró en F16a |
