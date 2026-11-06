# Tercera revisión de la usuaria — registro fuera de horario y dudas de las pruebas (04-11-2026)

- **Origen:** observaciones de la usuaria al probar el sistema publicado con su cuenta
  (administradora con un estudiante vinculado como apoderada), después de F12 (E4).
- **Estado:** W1 aprobada por la usuaria el 04-11-2026 (opción B, solo el ingreso), registrada
  en la Base v2.48 como **N-202** e **implementada** en **F16a**
  (`fase-16a/registro-en-horario`, `docs/avances/F16a-registro-en-horario.md`). Las dudas D1 a D3 se respondieron sin cambios.
  **W2** en adelante: revisión completa del sistema antes de la demostración al director
  (10-11-2026), en la rama `fase-16/w2-demo`; cada punto indica si se arregla ahora o después.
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

## W2 · El sitio publicado responde 429 «Just a moment…» y el ping no despierta la API

**Qué se observó (05-11-2026).** El trabajo «Mantener activo» falló el 04-11 y el 05-11 cerca
de las 19:00 de Lima con un **429** de `https://<proyecto>.pages.dev/api/v1/health`. Al
comprobarlo, las tres rutas de la API a través del sitio devolvían la página «Just a moment…»
de Cloudflare (`cf-mitigated: challenge`, también desde un navegador), mientras
`https://<servicio>.onrender.com/api/v1/health` respondía 200. Unos 20 minutos después el sitio
volvió a responder 200 solo.

**Causa (comprobada).** La página del desafío lleva `cZone: <servicio>.onrender.com` y
`cType: managed`: la emite la **Cloudflare de Render** (no la de Pages) contra la llamada que
hace la función de Pages, que la reenviaba tal cual al navegador. Un `fetch` no puede resolver
un desafío, así que, mientras dura, el sistema publicado no carga datos. Además, GitHub ejecuta
los trabajos programados con horas de retraso y omite la mayoría (2 o 3 al día de los 60).

**Opciones.**

- A. No tocar nada y confiar en que es esporádico.
- **B. (Recomendada)** El trabajo llama a Render **directamente** (variable `URL_API`, con
  `URL_SITIO` de respaldo) y la función de Pages **reintenta** hasta tres veces ante el desafío
  y, si persiste, responde con el error de la API (`api_no_disponible`) en vez del HTML; se
  documenta un ping fiable (cron-job.org o UptimeRobot) hacia Render.
- C. Que el navegador llame a Render directamente con CORS (cambia la decisión de mismo origen
  de la Base §12.1) o un dominio propio (no cambia la Cloudflare de Render).

**Decisión (05-11-2026):** opción **B**. Hecho en esta rama (`proxy.ts` con prueba en Vitest,
`mantener-activo.yml`, `despliegue.md` «Problemas conocidos», `puesta-en-marcha.md`). Pendiente
de la usuaria: crear `URL_API` en GitHub y el ping externo. La opción C queda como alternativa
si el desafío se repite con frecuencia.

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
| W2 | **Hecho** en `fase-16/w2-demo`: reintento del proxy ante el desafío de Cloudflare, ping directo a Render, guía de despliegue |
| D1 a D3 | Respondidas; la ayuda de Bloqueos y de Registro manual se aclaró en F16a |
