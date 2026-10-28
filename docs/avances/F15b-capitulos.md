# F15b — Ayuda en la aplicación: capítulos completos y capturas de las pantallas clave

- **Fecha:** 2026-10-28
- **Rama:** `fase-15b/capitulos` (desde `main` en `027a38a`, con F15a fusionada)
- **Objetivo:** completar V1 de la [segunda revisión de la usuaria](../auditoria/2026-10-revision-usuaria-2.md):
  los 39 capítulos cortos de F15a pasan a **manual** (para qué sirve, quién puede usarla, paso a
  paso, estados y preguntas frecuentes) y las 10 pantallas clave llevan **captura** con datos
  ficticios. Reglas: **N-187** (RF-AYU-01 y 02). Sin cambios en la Base.

## Qué se hizo

| Bloque | Contenido |
|---|---|
| B1 · Pruebas | `indice.test.ts`: todo capítulo tiene «Para qué sirve», «Quién puede usarla» y «Paso a paso» en ese orden y al menos 120 palabras; los capítulos clave llevan captura `/capturas/<id>[-x].png` con texto alternativo y archivo existente en `public/capturas/`; los demás, ninguna |
| B2 · Redacción | 39 capítulos (~9 200 palabras) en tres commits por grupos: Primeros pasos + Asistencia; Reportes + Comunidad educativa; Configuración + Familia. Nombres exactos de botones, campos, pestañas y estados tomados del código de cada pantalla; el capítulo Configuración incluye el orden de puesta en marcha dentro del sistema |
| B3 · Capturas | `e2e/capturas/tomar.ts` + `playwright.config.ts` propio (fuera de la batería, `testIgnore`): auxiliar (ingreso de Ana por lector, Inicio completo, registro manual, Movimientos con estado de hoy, cierre con casillas, lista y ficha de estudiante, bandeja con una solicitud pendiente), administrador (vista previa de una nómina) y familia (Mi familia a 1280×800 y 390×844). 11 PNG, 808 kB, en `public/capturas/` con `LEEME.md`. Nota «Pantalla de ejemplo con datos ficticios» bajo cada captura |
| B4 · Playwright | `ayuda.spec.ts`: las capturas de dos capítulos cargan con sesión y una sin sesión (`naturalWidth > 0`, sin violación de CSP) |
| Extra | En el celular, «Cerrar sesión» de la familia se partía en dos líneas junto al «?» (visto en la captura): `whitespace-nowrap` |

## Verificación

| Verificación | Resultado |
|---|---|
| SQL, backend, Edge Function | sin cambios |
| Frontend | oxlint, Prettier, tipos, **400 Vitest** (+2), build |
| Playwright | **62/62** con pila recién creada (+1) |
| Pruebas rojas | B1 falló con los capítulos cortos (2 pruebas) hasta terminar la redacción y las capturas |
| Mutaciones | Captura borrada (Vitest), imagen apuntando a un archivo inexistente (Playwright, recompilando el `dist`). Las dos detectadas |

## Hallazgos

- Al cotejar con la interfaz aparecieron detalles que no estaban en los capítulos cortos:
  «Retirar solicitud» en Mi familia, «Ejecutar ahora» en Tareas automáticas, «Marcar todas las
  válidas» en la importación. Conviene escribir los capítulos **mirando la pantalla**, no solo la
  Base.
- Tres pruebas de componentes buscaban textos (`tolerancia`, `Agregar estudiante`) que con los
  capítulos largos se repiten o cambian: se usan `getAllByText` o el texto exacto.
- El script de capturas **cambia el estado** de la pila (registra el ingreso de Ana): repetido
  sobre la misma pila, el escáner captura un «duplicado». Siempre con pila recién creada.
- Los nombres de enlace sin `exact: true` también coinciden con «Ver ficha de …» (misma lección
  de modo estricto que en F15a).

## Despliegue

Sin migraciones ni cambios en la API: fusionar y publicar. Las capturas se sirven como
archivos estáticos (`img-src 'self'`).

## Límites

- Capturas solo de las 10 pantallas clave y solo en Chromium; se regeneran a mano cuando cambia
  una pantalla (convención §14, comando en `docs/guias/pruebas-punta-a-punta.md`).
- Sin buscador en la ayuda (índice agrupado por rol).
- El Markdown propio no tiene tablas ni cursivas; los capítulos no las necesitaron.

## Siguiente fase

**F15c** — recorrido general por rol al primer ingreso (N-188), con «Ver el recorrido otra vez»
en Ayuda y «ya lo vi» en el equipo.
