# ADR-20: Predicción del riesgo de inasistencia con un modelo explicable entrenado fuera

- **Estado:** aceptado **solo para la demostración** de la sustentación (07-12-2026), con un
  modelo entrenado con **datos simulados**. Esta rama no se fusiona ni se publica (N-237).
- **Fecha:** 2026-12-03
- **Fuente:** Base Maestra §6.19 (RF-PRE-01 a 05), N-239 a N-241; plan
  `PLAN_F18_F19_ANALISIS.md` (decisiones D5 a D10, aprobadas por la responsable el 02-12-2026).
  Amplía [ADR-17](ADR-17-deteccion-de-patrones-de-asistencia.md) y
  [ADR-19](ADR-19-patrones-de-asistencia.md)

## Contexto

El análisis de asistencia tiene tres preguntas: qué es lo habitual (F18, patrones), qué se sale
de lo habitual (F14, alertas) y **qué podría pasar** (esta fase). Las dos primeras describen el
pasado; la tercera estima el futuro cercano para decidir a quién mirar primero.

Lo que no se negocia sigue siendo lo de ADR-17: ningún dato sale del sistema, infraestructura
gratuita (nada de servicios de predicción ni procesos permanentes), explicabilidad en una frase
con cifras y **siempre decide una persona**. Además, el piloto real solo tiene 16 días lectivos:
no hay datos reales con los que entrenar nada, y el jurado lo sabe.

## Decisión

1. **Qué se predice (D5):** la probabilidad de que un estudiante acumule **3 o más faltas sin
   justificar en sus próximos 20 días evaluables**. Se muestra como riesgo **alto** (≥ 0,4),
   **medio** (≥ 0,2) o **bajo**, con el porcentaje y los **3 factores** que más pesan.
2. **Con qué (D6): regresión logística** sobre ocho características calculadas en días
   evaluables del propio estudiante (faltas en sus últimos 10, 20 y 40 días, racha, tardanzas,
   días desde la última falta, faltas concentradas en un día de la semana y faltas del resto de
   su aula). Se descartó una «tendencia» (faltas de los últimos 20 días menos las de los 20
   anteriores) porque es exactamente `2·f20 − f40`, una combinación lineal de otras dos: el
   modelo la aceptaba, pero sus pesos salían con signos imposibles de explicar. Cada característica tiene un peso que se puede mostrar; la suma da la
   probabilidad. Se compara **siempre** con la regla simple «faltó 2 o más en las últimas 4
   semanas»: si no la superara, se diría.
3. **Dónde se entrena y dónde corre (D7):** se entrena **una vez en la PC** con
   `scikit-learn` (`uv run --with`, no entra en la API) sobre la población simulada de
   `simulacion_asistencia.py`; los coeficientes, ya **desescalados** a las características
   crudas, se guardan en `app.prediccion_modelo` con su versión, sus métricas y la etiqueta
   `SIMULADOS`. La **puntuación es SQL puro** (`app.riesgo_caracteristicas`,
   `app.riesgo_evaluar`, `app.riesgo_puntuar`) dentro de la misma tarea nocturna de las 20:30,
   a través del punto de extensión `app.analisis_extra` de F18. Sin servicio nuevo.
4. **Cómo se mide (D8):** separación **por tiempo** (entrena con los puntos de marzo a agosto,
   evalúa con los de septiembre a noviembre), un punto cada 5 días evaluables por estudiante;
   AUC, precisión y exhaustividad en los umbrales, calibración por tramos, y las mismas cifras
   para la regla simple. Las cifras quedan en el modelo y las muestra la pantalla.
5. **Misma definición en dos sitios, comprobada:** `riesgo_caracteristicas.py` es la referencia
   y SQL la reproduce; `comprobar_riesgo_sql.py` toma los mismos días de la base de la demo y
   exige que coincidan las características y las probabilidades.
6. **No es una alerta:** no abre nada, no avisa a nadie, no va a la campana. Es una **lista**
   («Riesgo estimado») y un bloque en la ficha, con el aviso permanente «modelo entrenado con
   datos simulados». El ámbito es el de las alertas: administrador y auxiliar, todo; el tutor, su
   aula; el docente de curso y la familia, nada (RF-PRE-04).
7. **Apagada por defecto (D9):** `prediccion_activa` es falso; solo la semilla de la
   demostración lo enciende. Y la migración aborta en una base con usuarios reales.

## Alternativas descartadas

- **Árboles o *gradient boosting*:** mejor AUC en teoría, pero no se puede mostrar «por qué» con
  tres frases ni puntuar en SQL con una suma. La explicabilidad pesa más que unas centésimas.
- **Entrenar dentro de PostgreSQL** (o con una extensión): no está disponible en Supabase Free
  y haría del cálculo nocturno algo opaco. Entrenar fuera y guardar coeficientes es más simple y
  auditable (cada versión del modelo queda en una fila).
- **Puntuar desde la API en Python:** obligaría a copiar la lógica de días evaluables fuera de
  la base y a tener un proceso que corra de noche (ADR-09 lo descarta).
- **Usar la verdad del simulador como característica** (si el estudiante es «faltón» o
  «abandona»): sería hacer trampa; el modelo solo ve lo que vería con datos reales.

## Consecuencias

- Reutiliza todo: días evaluables (N-203), tarea nocturna, `alerta_ambito`, el punto de
  extensión de F18 y la ficha.
- **Resultado con datos simulados (versión 1):** AUC 0,80 frente a 0,72 de la regla simple; en
  riesgo alto, precisión 66 % y exhaustividad 20 %; en medio, 50 % y 45 %; la regla simple marca
  cuatro veces más estudiantes con 35 % de precisión. Calibración: subestima entre 0,2 y 0,6.
- **Límites que hay que decir:** los datos son inventados con perfiles que definimos nosotros;
  la prevalencia (14 %) y las cifras cambiarán con datos reales; el modelo no conoce causas
  (salud, familia, transporte) y no debe usarse para sancionar ni para avisar a la familia. Con
  datos reales habría que volver a entrenar (una fila nueva en `prediccion_modelo`) y medir con
  el criterio del personal.
- **Pendiente si algún día se publicara:** aviso de privacidad y encargo de tratamiento (como
  «faltan juntos», N-237), la limpieza del año debería borrar `prediccion_estudiante` (hoy solo
  cae en cascada con el estudiante), y revisar los umbrales con la institución.
