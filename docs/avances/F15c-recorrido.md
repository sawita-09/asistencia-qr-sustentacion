# F15c — Ayuda en la aplicación: recorrido guiado por rol al primer ingreso

- **Fecha:** 2026-10-28
- **Rama:** `fase-15c/recorrido` (desde `main` en `090a0fd`, con F15b fusionada)
- **Objetivo:** V2, nivel 1, de la [segunda revisión de la usuaria](../auditoria/2026-10-revision-usuaria-2.md):
  al primer ingreso, unas cajitas señalan dónde está cada cosa y por dónde empezar, según el rol.
  Reglas: **N-188** (RF-AYU-03). Sin cambios en la Base.

## Qué se hizo

| Bloque | Contenido |
|---|---|
| B1 · Pruebas | `recorridos.test.tsx`: pasos acordados por rol (7/7/4/5), textos de 40 a 230 caracteres, el último paso siempre señala la ayuda, y **cada ancla existe** en el marco de ese rol (se monta `LayoutAutenticado` por rol y `LayoutFamilia` + `MiFamiliaPage`). `RecorridoGuiado.test.tsx`: contador, Siguiente/Atrás/Terminar, Cerrar y Esc, foco y `aria-live`, elemento señalado (`data-ayuda-actual`) y aviso para abrir o cerrar el menú. `RecorridosDeCuenta.test.tsx`: empieza solo en Inicio, «visto» al terminar o cerrar, no fuera de Inicio, administrador antes que auxiliar, relanzado por evento. `AyudaPage.test.tsx`: «Ver el recorrido otra vez» |
| B2 · Componente | `RecorridoGuiado.tsx` (propio, sin dependencia): capa oscura con un «agujero» sobre el elemento (`box-shadow` de 100vmax alrededor del marco), cajita debajo o encima según el espacio, centrada si no hay elemento; vuelve a medir tras la transición del menú y al redimensionar; `motion-reduce` |
| B3 · Pasos y anclas | `recorridos.ts`: auxiliar (Inicio, Escáner, Registro manual, Movimientos y pendientes, Cierre, Relación y solicitudes, Ayuda), administrador (Institución, Personal, año/calendario/horarios, Asignación docente, Estudiantes e importación, Carnets, Ayuda), docente (Inicio, Relación y estudiantes, Estadísticas e incidencias, Ayuda), familia (Mi familia, Agregar estudiante, mientras revisan, Avisos, Ayuda). Anclas `data-ayuda`: `menu:<ruta>` en cada entrada del menú, `campana`, `ayuda`, `familia:titulo`, `familia:agregar`, `familia:avisos`. `RecorridosDeCuenta` en los dos layouts; en el celular abre el menú para señalarlo y lo cierra al salir. «Ver el recorrido otra vez» en `/ayuda` y `/familia/ayuda` |
| B4 · Playwright | `ayuda.spec.ts`: el auxiliar lo ve al entrar, lo termina, no vuelve al recargar y lo relanza desde Ayuda; en el celular el paso del menú lo abre y al cerrar lo cierra; el administrador ve el suyo y la familia el suyo con sus anclas. El resto de la batería **no** ve el recorrido: `apoyo.ts` marca los cuatro como vistos con `addInitScript` (opción `conRecorrido` para las pruebas que sí lo quieren) |
| B5 · Capítulo | Pregunta frecuente en «Inicio»: qué era la cajita y cómo volver a verla |

## Verificación

| Verificación | Resultado |
|---|---|
| SQL, backend, Edge Function | sin cambios |
| Frontend | oxlint, Prettier, tipos, **420 Vitest** (+20), build |
| Playwright | **65/65** con pila recién creada (+3; la primera corrida tuvo 4 fallos por `browser.newPage`, ver hallazgos) |
| Pruebas rojas | B1 falló con los esbozos (14 de 55) hasta implementar B2 y B3 |
| Mutaciones | Vitest: anclas del menú inexistentes, sin marcar «visto», auxiliar antes que administrador. Playwright: el recorrido no empieza solo al ingresar (recompilando el `dist`): fallan las 3 del recorrido. Todas detectadas |

## Hallazgos

- `oxlint` rechaza `setState` dentro de un efecto: la cola de recorridos se calcula al montar y se
  ajusta durante el render al llegar a Inicio (el mismo patrón que el menú del celular).
- El título del primer paso de la familia («Mi familia») duplicaba el `h1` de la pantalla y
  rompía `activarFamilia` en `apoyo.ts` (modo estricto): el ayudante exige ahora el nivel 1.
- En la primera batería completa fallaron cuatro pruebas con dos personas (incidencias,
  solicitudes-aviso, vínculos): abren páginas con `browser.newPage()`, que no heredan el
  `addInitScript` de la página principal, y el recorrido tapaba los botones. El apoyo envuelve
  `newPage` durante cada prueba. Lección: cualquier capa que aparezca sola al ingresar debe
  neutralizarse en **todas** las páginas que abre una prueba.
- El aviso al marco para abrir el menú se emite solo cuando cambia la necesidad (abrir o
  cerrar), no en cada paso: así el celular no parpadea entre pasos del menú.

## Despliegue

Sin migraciones ni cambios en la API: fusionar y publicar.

## Límites

- «Ya lo vi» vive en el navegador (`localStorage`, por rol): en otro equipo se ve otra vez;
  guardarlo por usuario queda como mejora posible (N-188).
- Un solo recorrido general por rol; los recorridos por pantalla (nivel 2) son F15d.

## Siguiente fase

**F15d** — recorridos por pantalla en las 10 clave, dentro del «?».
