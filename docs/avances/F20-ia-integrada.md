# F20 — IA integrada: asistente + patrones + predicción del riesgo

**Rama:** `fase-20/ia-integrada` (desde `fase-19/prediccion-riesgo`, con
`fase-17/asistente-modelo-propio` fusionada). **Solo demostración:** no se fusiona con `main`
ni se publica (N-237). Las ramas originales no cambian.

## Qué se hizo (04-12-2026)

1. **Fusión** del asistente con modelo propio (F17, N-242, ADR-21) sobre la rama de F19 (que ya
   trae F18). Conflictos resueltos:
   - Ficha del estudiante: quedan el botón «Preguntar al asistente» y el bloque de riesgo.
   - Base Maestra v2.73: N-231 con su precisión y su pausa, N-234 a N-242; las versiones 2.71 y
     2.72 se numeraron en paralelo en las dos ramas y quedan las dos historias.
   - Tablero de avances: F17, F18, F19 y esta fase.
   - Las pgTAP de F18 y F19 pasan de 85 y 86 a **88** y **89** (chocaban con las del asistente).
2. **El asistente responde sobre la IA de análisis**, con los permisos de cada pantalla:
   - `patrones`: quién falta o llega tarde siempre el mismo día, quiénes faltan juntos (de todos,
     un aula, un grado o un estudiante). «¿Con quién falta?» nombra al compañero solo si la base
     deja ver el detalle (administrador y auxiliar, N-235).
   - `riesgo`: quiénes en riesgo alto o medio, cuántos, o el riesgo de un estudiante con sus tres
     factores. Siempre con el aviso de **datos simulados**; si `prediccion_activa` es falso, lo dice.
   - Arreglo: la bandeja de alertas del asistente fallaba con un tipo de patrón (KeyError).
3. **Reentrenamiento** (44 intenciones) y regla para separar patrones y riesgo de las dudas de uso.

## Medición

Examen independiente de 90 frases (`backend/tests/assistant/frases_examen_ia.json`, escrito por un
agente que no vio el entrenamiento; 25 de patrones, 25 de riesgo y 40 distractores):

| | Intención | Completa |
|---|---|---|
| Primer intento (etiquetas corregidas: `ranking` → `ranking_faltas`, convención `estudiante_mes`) | 81/90 | — |
| Después de las reglas (ya no es examen ciego) | 89/90 | 85/90 |

Los demás bancos quedan igual que en la rama del asistente: usuaria 58/58, prueba 91/91, examen
172/172, final 199/200, sucio 141/150 (antes 142), ayuda sin nombrar pantalla 113/124 (antes 111).

## Verificación

pytest 683, Vitest 684, ruff, mypy, ESLint, Prettier, tipos; 4 de 4 mutaciones detectadas en
el código nuevo. Batería SQL aislada completa: **2466 pgTAP en 90 archivos**, lint y concurrencia, en verde (04-12-2026, 18:00).
