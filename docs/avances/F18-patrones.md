# F18 — Patrones de asistencia (solo demostración)

- **Rama:** `fase-18/patrones-asistencia`, desde `main` (`d622ad2`). **No se fusiona ni se
  publica** (N-237): es para la sustentación del 07-12-2026, con datos simulados.
- **Decisiones:** N-234 a N-237 (D1 a D4, D9 y D10 del plan `PLAN_F18_F19_ANALISIS.md`),
  ADR-19, Base §6.18 (RF-PAT-01 a 05), v2.71 de esta rama.
- **Estado:** B0, B1, B2, B3 (backend e interfaz) y la medición de B4 hechos el 02-12-2026.
  Falta: capítulo de ayuda, texto de la cabecera de la bandeja y cierre (ver «Pendiente»).

## Qué hace

Dos patrones nuevos, como **tipos de alerta** de F14, con todo su ciclo (revisar, descartar,
silencio, caducar, auditoría, campana):

| Tipo | Patrón | Quién lo ve |
|---|---|---|
| `DIA_FALTAS` | Faltas sin justificar concentradas en un día de la semana (P1) | Administrador, auxiliar y tutor de su aula |
| `DIA_TARDANZAS` | Tardanzas concentradas en un día de la semana (P1) | Administrador, auxiliar y tutor de su aula |
| `FALTAN_JUNTOS` | Dos estudiantes de la misma aula que faltan los mismos días (P3) | Solo administrador y auxiliar |

Se calculan en la misma ejecución de las 20:30 (y en «Recalcular ahora»), antes del paso de
caducar. Se ven en la bandeja, en el detalle (con tabla de cifras y fechas; en «faltan juntos»,
el compañero con enlace a su ficha) y en el **calendario de la ficha con los días del patrón
marcados** con un punto.

## Método (RF-PAT-01 a 03, N-236)

- **Datos:** días evaluables de F14 sin los días atípicos del aula; últimos 120 días evaluables
  de cada estudiante. Las justificadas, suspensiones, feriados y días sin cerrar no cuentan.
- **P1:** para cada día de la semana, `x` de `n` frente a la mayor de dos referencias: su propio
  ritmo en los demás días (contraído hacia el aula, como F14) y su aula ese mismo día sin
  contarlo a él. Cola binomial exacta **× 5** (Bonferroni: se miran cinco días) ≤ **0,01**;
  además `n ≥ 6`, `x ≥ 3` y al menos el doble de lo esperado.
- **P3:** coincidencias `c` frente a una binomial con `min(f1, f2)` intentos y probabilidad
  `max(f1, f2) / n`; cola **× pares del aula** ≤ 0,02; `c ≥ 4` y `c ≥` la mitad de las faltas
  del que falta menos.
- **Nivel MEDIA** siempre: una regularidad para conversar, no una urgencia.

## Datos simulados (B1)

`backend/scripts/simulacion_asistencia.py` (solo biblioteca estándar, semilla fija): calendario
de la demo, 137 estudiantes en 5 aulas con perfiles (estable, faltón, tardón, falta o llega
tarde un día fijo —fuerte o débil—, puente, pareja —fuerte o débil—, empeora, mejora, abandono,
enfermedad y terapia justificadas, y los tres patrones de F14 de 3.º A) y la historia día por
día con efectos comunes (viernes, invierno, días difíciles del aula, dos paros de transporte).
Guarda la **verdad** de cada estudiante en `simulacion.verdad` (base de la demo) y en
`$TRABAJO/verdad_simulada.json` (se borra al apagar la pila). `entorno_demo.sh` pone su fragmento SQL delante de
`semilla_demo.sql`. Tasas resultantes: 5,0 % de faltas y 6,4 % de tardanzas.

## Medición contra la verdad (B4)

Reproducible: `supabase/demo/colas_patrones.sql` (todas las colas, sin umbral) y
`backend/scripts/medir_patrones.py` (aciertos, omitidos y falsas alarmas por umbral).

**Calibración del umbral de P1** con 5 simulaciones de semillas **distintas** a la de la demo
(101 a 105, `SEMILLA_SIMULACION=…`), sin mirar la de la demo:

| Umbral P1 | Aciertos | Omitidos | Falsas alarmas | Exhaustividad | Precisión |
|---|---|---|---|---|---|
| 0,02 (D4) | 33 | 2 | 11 | 94 % | 75 % |
| **0,01 (elegido)** | 30 | 5 | 3 | 86 % | 91 % |
| 0,005 | 29 | 6 | 2 | 83 % | 94 % |

Con 0,02, casi todas las falsas alarmas eran «tardanzas en un día» de estudiantes tardones. La
responsable eligió 0,01 (02-12-2026). P3, con cualquier umbral de la tabla: 7 de 10 parejas, sin
falsas alarmas (las omitidas son parejas débiles con menos de 4 faltas juntas en la ventana).

**Medición final en la semilla de la demo** (20261207, no usada para calibrar), umbral 0,01:

| Patrón | Plantados | Aciertos | Omitidos | Falsas alarmas |
|---|---|---|---|---|
| P1 (día de la semana) | 7 (5 fuertes, 2 débiles) | 7 | 0 | 2 (dos faltones ocasionales de 1.º A con un día cargado por azar) |
| P3 (faltan juntos) | 2 parejas | 1 (la fuerte) | 1 (la débil: 3 faltas juntas en la ventana) | 0 |

Controles que **no** alertaron: terapia de los lunes **justificada** (2), enfermedad justificada
(3), faltones, tardones, puentes, empeora, mejora y abandono (el abandono sí lo detecta F14: faltas y racha).

**Límites que hay que decir:** son datos simulados con perfiles que nosotros definimos; la
precisión con datos reales puede ser otra. Un patrón débil (1 de cada 4 lunes) puede no
detectarse en 120 días. «Faltan juntos» no dice por qué (hermanos, vecinos, viaje).

## Pruebas

- pgTAP 85 (53 casos; en la rama `fase-20/ia-integrada` es la 88): patrones conocidos y casos que no deben alertar (justificadas, día
  atípico, 3 faltas que podrían ser azar —solo la corrección por cinco días las frena—, faltas
  repartidas, una sola coincidencia), segunda ejecución sin caducar, quién ve. La 69 (F14) apaga
  los patrones con un umbral mínimo porque sus datos también los tienen.
- Batería SQL: 2323 pgTAP y lint limpios, salvo **52 y 83 («con todos sus días»), que fallan
  igual en `main` en diciembre** (fallo previo, de fecha; arreglarlo aparte).
- pytest: 17 del generador + 1 de la API (295 en total); Vitest: 5 nuevas (649 en total); lint,
  tipos y build.
- Mutaciones detectadas: generador (perfil «falta un día fijo»); SQL (sin Bonferroni, contando
  el día atípico, el tutor viendo «faltan juntos»); frontend (filtro del tutor, marca del día).

## Auditoría de la rama (03-12-2026)

Tres revisiones en paralelo (seguridad, bugs, mantenibilidad) sobre los 8 commits. Corregido:
la migración falla a propósito en una base con usuarios reales (protección contra un `db push`
por descuido); el patrón lleva el aula de la asignación vigente; silencio con plazo de 30 días
e histéresis del doble del umbral (N-238); interruptor `patrones_activos`; solo lunes a
viernes; explicación con `coalesce`; `colas_patrones.sql` sin tocar la configuración; archivos
del simulador dentro de `$TRABAJO` y borrados al apagar; la ficha hace una sola petición de
alertas y las marcas se refrescan al revisar; textos de pantalla, «Cómo se calcula», ayuda y
parámetros en `alertas_estado`. Tanda 4 (mantenibilidad para F19): el paso de patrones vive en
`app.patrones_ejecutar` y `app.alertas_ejecutar` llama a un único punto de extensión,
**`app.analisis_extra`**, que F19 reemplaza con `create or replace` sin copiar la ejecución;
parámetros del generador tipados (`Parametros`, `Extra`, sin `type: ignore`) y `scripts/` por
mypy en la CI; ayudantes pgTAP compartidos (`supabase/tests/ayudantes/alertas_datos.psql`) y
aserciones por fragmentos; prueba de paridad de los tipos de alerta (check de la tabla frente al
filtro de la bandeja); `CifrasPatron.tsx` aparte; RLS en las tablas de `simulacion`. Sin hacer:
materializar `alerta_dias_evaluables` (se calcula 4 veces por ejecución; 4 s en la demo,
tolerable de noche). Para después del 07-12: `react-router` 8.5.1, `sqlerrm` solo al
administrador en `alertas_estado`, acciones de GitHub por SHA.

**Ojo para la sustentación:** la semilla calcula las alertas con el reloj real, no con
`FECHA_DEMO`: generar la demo **el mismo día o la víspera**, no antes.

## Pendiente

- F19 reemplaza solo `app.analisis_extra` para sumar la puntuación del riesgo a la ejecución nocturna.
- Recortables si falta tiempo (plan §7): P2 feriados y puentes, P4 mapa de calor, Playwright.
- F19 (predicción) en `fase-19/prediccion-riesgo`, desde esta rama.
