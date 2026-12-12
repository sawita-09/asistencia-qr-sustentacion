# F19 — Predicción del riesgo de inasistencia (solo demostración)

- **Rama:** `fase-19/prediccion-riesgo`, desde `fase-18/patrones-asistencia`. **No se fusiona ni
  se publica** (N-237): es para la sustentación del 07-12-2026, con un modelo entrenado con
  **datos simulados**.
- **Decisiones:** N-239 a N-241 (D5 a D9 del plan), ADR-20, Base §6.19 (RF-PRE-01 a 05), v2.72
  de esta rama.
- **Estado:** B0 a B4 hechos el 03-12-2026. Falta: ensayo completo de la demostración, guion e
  informe corto para la sustentación (domingo 06-12, plan §7).

## Qué hace

Cada noche (y con «Recalcular ahora»), para cada estudiante con **40 días evaluables o más**,
estima la probabilidad de que acumule **3 o más faltas sin justificar en sus próximos 20 días
evaluables** y la muestra como riesgo **alto** (≥ 0,4), **medio** (≥ 0,2) o **bajo**, con el
porcentaje y los **tres factores** que más pesan. Es una **lista** («Riesgo estimado», en el
menú) y un bloque en la ficha: no abre alertas, no avisa, no cambia la asistencia y la familia no
la ve. La pantalla dice siempre «modelo entrenado con datos simulados».

Ámbito: el de las alertas (administrador y auxiliar, todo; el tutor, su aula; el docente de curso
y la familia, 403). Interruptor `prediccion_activa` **apagado por defecto**; la semilla de la demo
lo enciende.

## Método

- **Características (8)**, calculadas sobre los días evaluables de F14 (sin atípicos, de lunes a
  viernes), en ventanas de días evaluables del propio estudiante: faltas sin justificar en sus
  últimos 10, 20 y 40 días (`f10`, `f20`, `f40`), racha actual, tardanzas en 20 días, días desde la
  última falta (tope 40), faltas en su día de la semana más faltado (40 días) y faltas del resto
  de su aula en los últimos 20 días por estudiante-día. Se descartó una «tendencia»
  (`2·f20 − f40`) por ser combinación lineal exacta de otras dos: sus pesos salían con signos
  imposibles de explicar.
- **Modelo:** regresión logística (`scikit-learn`, solo al entrenar con `uv run --with`) con
  escalado; los coeficientes se **desescalan** a las características crudas y SQL calcula
  `1 / (1 + e^−(b₀ + Σ bᵢ·xᵢ))`. Factores: los tres de mayor `bᵢ·(xᵢ − mediaᵢ)`, con su signo.
- **Datos de entrenamiento:** población simulada de 24 aulas y 672 estudiantes
  (`simulacion_asistencia.py csv --aulas 24`, semilla 20261208, **distinta** de la de la demo);
  un punto cada 5 días evaluables por estudiante; **separación por tiempo**: 9408 puntos hasta
  el 31-08 para entrenar, 6720 de septiembre a noviembre para evaluar (prevalencia 13,8 %).
- **Regla simple de comparación (D6):** «faltó 2 o más en las últimas 4 semanas» (`f20 ≥ 2`).
- **Misma definición en dos sitios:** `backend/scripts/riesgo_caracteristicas.py` es la
  referencia; `app.riesgo_caracteristicas` la reproduce; `comprobar_riesgo_sql.py` toma los mismos
  días de la base de la demo y exige que coincidan características y probabilidades.

## Resultados (versión 1 del modelo, datos simulados)

**Evaluación separada en el tiempo** (septiembre a noviembre de la población de entrenamiento):

| | AUC | Precisión | Exhaustividad | Marcados (de 6720) |
|---|---|---|---|---|
| Modelo, riesgo alto (≥ 0,4) | 0,80 | 66 % | 20 % | 281 |
| Modelo, riesgo medio o alto (≥ 0,2) | 0,80 | 50 % | 45 % | 825 |
| Regla simple (`f20 ≥ 2`) | 0,72 | 35 % | 62 % | 1668 |
| Ordenar solo por las faltas de 20 días (`f20`) | 0,76 | — | — | — |
| Ordenar solo por las faltas de 40 días (`f40`) | 0,80 | — | — | — |

**Cómo leer el AUC (revisión del 12-12-2026).** La regla simple es un sí/no, y un sí/no siempre
saca menos AUC que un puntaje graduado: «0,80 frente a 0,72» no mide cuánto aporta el modelo.
La comparación justa es con el mismo dato usado como lista ordenada: por las faltas de 40 días
el AUC es 0,797 y el del modelo, 0,799. Es decir, **para ordenar a los estudiantes el modelo
rinde igual que contar sus faltas de los últimos 40 días**. Lo que el modelo sí agrega es una
probabilidad (con su calibración), umbrales con precisión conocida (66 % en riesgo alto frente
a 35 % de la regla) y los tres factores que explican cada caso. `entrenar_riesgo.py` informa
ahora estas cifras (`auc_por_conteo` en `riesgo_modelo.json`).

Calibración (probabilidad prevista → observada): 0,06 → 0,09; 0,28 → 0,42; 0,48 → 0,60;
0,69 → 0,70; 0,92 → 0,87. El modelo **subestima** entre 0,2 y 0,6: un «riesgo medio» ocurre más
de lo que dice el porcentaje.

Coeficientes (sobre las características crudas): `f40` +0,32, `racha` +0,13, `f20` +0,07,
`f10` +0,06, `max_dia` +0,03, `dias_ultima` −0,016, `t20` −0,05, `tasa_aula` −4,9. El signo
negativo de la tasa del aula se lee así: cuando el resto del aula también faltó, las faltas
propias distinguen menos.

**Mirando atrás en la semilla de la demo** (no usada para entrenar): `supabase/demo/riesgo_mirar_atras.sql`
con `hasta = 2026-10-30` (qué habría dicho el modelo ese día frente a lo que pasó en los 20
días evaluables siguientes):

| | Estudiantes | Con 3 o más faltas después | Precisión |
|---|---|---|---|
| Riesgo alto | 7 | 5 | 71 % |
| Riesgo medio | 9 | 3 | 33 % |
| Riesgo bajo | 121 | 5 | 4 % |
| Regla simple (`f20 ≥ 2`) | 29 | 9 | 31 % |
| Todos (prevalencia) | 137 | 13 | 9 % |

De los 13 que sí acumularon 3 o más faltas, 5 estaban en alto y 8 en alto o medio; la regla
simple encontraba 9, pero marcando 29 (el doble de estudiantes para revisar). Los siete de
riesgo alto eran dos «abandono», dos «falta un día fijo», dos «faltón ocasional» y un
«empeora». Hoy (al 02-12) la demo tiene 6 en alto, 7 en medio y 124 en bajo.

**SQL = Python:** `comprobar_riesgo_sql.py` sobre la demo al 02-12-2026: 137 estudiantes
comparados, **0 diferencias** en características y probabilidades. (Durante la sesión, el mismo
script detectó una demo levantada con la migración mutada a propósito: racha −1 en todos.)

## Límites que hay que decir en la sustentación

- Los datos son **simulados** con perfiles que definimos nosotros; la prevalencia (14 %) y
  todas las cifras cambiarán con datos reales. El piloto real (16 días lectivos) no alcanza para
  entrenar ni para evaluar.
- El modelo solo ve asistencia; no conoce causas (salud, familia, transporte). No es un
  diagnóstico ni una sanción, y nunca llega a la familia.
- Subestima el riesgo medio (calibración) y encuentra solo 1 de cada 5 casos en riesgo alto: la
  lista sirve para **priorizar a quién mirar**, no para decidir por sí sola.
- Con datos reales habría que volver a entrenar (una fila nueva en `app.prediccion_modelo`),
  revisar los umbrales con la institución y medir con el criterio del personal.
- Si algún día se publicara: aviso de privacidad y encargo de tratamiento (como «faltan
  juntos»), y la limpieza del año debería borrar `prediccion_estudiante`.

## Pruebas

- pytest: 7 del módulo de características + 5 de la API (307 en total); mypy cubre `scripts/`.
- pgTAP 86 (44 casos; en la rama `fase-20/ia-integrada` es la 89): modelo (uno activo, coeficientes completos), características a mano
  (incluida una mirada atrás a D40), probabilidades iguales a Python, puntuación apagada y
  encendida, repetición sin duplicar, baja de asignación, quién ve. Batería: 2387 pgTAP y lint
  (solo 52 y 83, previas, por la fecha). El lint SQL atrapó un error real (`app.aula_vigente_estudiante`
  devuelve una fila).
- Vitest: 6 nuevas (657 en total), lint, tipos y build.
- Mutaciones detectadas: SQL (racha «− 2»: 5 pruebas), frontend (sin el aviso de datos
  simulados: 3 pruebas), más la detección por el script de igualdad.

## Pendiente

- Ensayo completo de la demostración, guion e informe corto (domingo 06-12).
- Playwright de F18 y F19 (recortable según el plan §7).
