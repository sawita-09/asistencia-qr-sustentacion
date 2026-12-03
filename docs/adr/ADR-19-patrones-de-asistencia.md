# ADR-19: Patrones de asistencia como tipos nuevos de alerta (F18)

- **Estado:** aceptado **solo para la demostración** de la sustentación (07-12-2026). Esta rama
  no se fusiona ni se publica (N-237).
- **Fecha:** 2026-12-02
- **Fuente:** Base Maestra §6.18 (RF-PAT-01 a 04), N-234 a N-237; plan
  `PLAN_F18_F19_ANALISIS.md` (decisiones D1 a D4, D9 y D10, aprobadas por la responsable el
  02-12-2026). Amplía [ADR-17](ADR-17-deteccion-de-patrones-de-asistencia.md)

## Contexto

Las alertas de F14 responden a «¿algo **cambió**?»: comparan lo reciente con lo habitual. No ven
las **regularidades** que se repiten todo el año, que son justo lo que el auxiliar conoce de
memoria («este falta los lunes», «estos dos se van juntos») y lo que el documento de F14 dejó
anunciado como «F14b» (el patrón del día de la semana, que N-203 dejó fuera).

El asistente de consultas (F17, ADR-18) queda **en pausa** (N-231): la parte de IA de la
sustentación pasa a ser el **análisis de asistencia** en tres pasos: qué es lo habitual
(F18, patrones), qué se sale de lo habitual (F14, alertas) y qué podría pasar (F19, predicción).

Siguen valiendo las restricciones de ADR-17: ningún dato sale del sistema, infraestructura
gratuita, una autoridad por regla, explicabilidad y **siempre decide una persona**.

## Decisión

1. **Tres tipos nuevos de alerta**, no una bandeja nueva: `DIA_FALTAS` y `DIA_TARDANZAS` (P1,
   concentradas en un día de la semana) y `FALTAN_JUNTOS` (P3, dos estudiantes de la misma aula
   que faltan los mismos días). Heredan todo el ciclo de F14: abrir, actualizar, caducar,
   revisar, descartar, silencio, auditoría, campana y «Recalcular ahora».
2. **Se calculan dentro de la misma ejecución** de `app.alertas_ejecutar`, antes del paso de
   caducar. Ese paso cierra cualquier alerta abierta del estudiante evaluado que la ejecución no
   tocó; si los patrones se calcularan aparte, se caducarían y se reabrirían cada noche.
3. **Mismos datos que F14:** los días evaluables (N-203) sin los días atípicos del aula, y de
   cada estudiante solo los últimos `patron_ventana_dias` (120). Las justificadas, las
   suspensiones, los feriados y los días sin cerrar no cuentan.
4. **Misma estadística que F14, con corrección por comparaciones múltiples** (N-236):
   - P1 compara la tasa de ese día con la mayor de dos referencias: su propio ritmo en los demás
     días (contraído hacia el aula, como F14) y lo que pasa en su aula **ese mismo día** sin
     contarlo a él, para que un viernes flojo de todos no sea patrón de nadie. Como se miran los
     cinco días, la cola binomial se multiplica por 5 (Bonferroni) y debe ser ≤ 0,01: el umbral
     se calibró con simulaciones de otras semillas, nunca con la de la demo.
   - P3 trata las coincidencias como una binomial con `min(f1, f2)` intentos y probabilidad
     `max(f1, f2) / n`, exige que coincida al menos la mitad de las faltas del que falta menos y
     multiplica la cola por la cantidad de pares del aula (con 28 estudiantes, 378).
5. **Nivel MEDIA siempre:** un patrón es una regularidad para conversar, no una urgencia.
   Revisado o descartado, no vuelve a abrirse en 30 días (N-238): el silencio de N-206 por
   periodo lo callaría el resto del año, porque el periodo de un patrón es toda su ventana.
   Abierto, admite el doble del umbral antes de caducar (histéresis), para que un caso en el
   borde no caduque y se reabra cada noche.
6. **«Faltan juntos» solo para el administrador y el auxiliar** (D3, N-235): relaciona a
   estudiantes entre sí. El tutor ve los patrones de día de su aula, pero no este. Las cifras
   guardadas no llevan nombres; el detalle muestra a los compañeros al consultar.

## Alternativas descartadas

- **Una tabla y una bandeja propias para los patrones:** duplicaba el ciclo de vida, la
  auditoría y las pantallas de F14 sin ganar nada.
- **Agrupamiento (k-means u otro) de los estudiantes por su perfil de asistencia:** produce
  grupos difíciles de explicar en una frase («está en el grupo 3») y no dice qué hacer. Un
  patrón con cifras («faltó 12 de 24 lunes; los demás días, 1 de cada 20») sí.
- **Reglas fijas («3 lunes seguidos»):** no se adaptan al ritmo de cada estudiante ni de su
  aula, la misma objeción que se le hizo a F14.
- **Sin corrección por comparaciones múltiples:** al mirar 5 días por estudiante, un faltón
  ocasional termina con algún día «cargado» por azar. Con los datos simulados se ve en las
  falsas alarmas (`docs/avances/F18-patrones.md`).

## Consecuencias

- Se reutiliza todo lo de F14: tablas, ciclo, auditoría, bandeja, detalle, ficha, campana y
  ayuda. La migración reemplaza `app.alertas_ejecutar`, `app.resumen_alerta`,
  `app.alerta_visible` y `api.alertas_listar`.
- Los datos de prueba de F14 (pgTAP 69) también tienen patrones: esa prueba los apaga con un
  umbral mínimo y los patrones se prueban en la 85.
- **Qué se puede medir:** con los datos simulados se conoce la verdad de cada estudiante
  (F18-B1), así que se cuentan los aciertos, los omitidos y las falsas alarmas. Con datos
  reales, como en F14, solo el criterio del personal (revisadas frente a descartadas).
- **Límites:** un patrón débil (p. ej. 1 de cada 4 lunes) puede no detectarse en 120 días;
  P3 no distingue hermanos o vecinos que viajan juntos de dos que se ponen de acuerdo, y no
  debe interpretarse como ninguna de las dos cosas.
