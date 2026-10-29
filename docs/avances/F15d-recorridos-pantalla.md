# F15d — Ayuda en la aplicación: recorridos por pantalla en las clave

- **Fecha:** 2026-10-28
- **Rama:** `fase-15d/recorridos-pantalla` (desde `main` en `8ea0de5`, con F15c fusionada)
- **Objetivo:** V2, nivel 2, de la [segunda revisión de la usuaria](../auditoria/2026-10-revision-usuaria-2.md):
  desde el «?» de cada pantalla clave, «Recorrer esta pantalla» señala y explica cada zona.
  Reglas: **N-188** (RF-AYU-03). Sin cambios en la Base. Con esta parte, V2 queda completa.

## Qué se hizo

| Bloque | Contenido |
|---|---|
| B1 · Pruebas | `recorridosPantalla.test.ts` (node): un recorrido por cada capítulo clave y ninguno más; 4–6 pasos de 40–230 caracteres con anclas `pantalla:<capítulo>:<zona>`; **cada ancla está escrita exactamente una vez** en el código de las pantallas (se leen los `.tsx` de `features/`) y ninguna queda huérfana; resolución por dirección. `BotonAyuda.test.tsx`: en una pantalla clave el «?» ofrece «Recorrer esta pantalla», que lanza el recorrido (sin capítulo ni marca de «visto»); en Horarios no |
| B2 · Pasos y anclas | `recorridosPantalla.ts`: Inicio (5), Escáner (4), Registro manual (4), Movimientos (4), Cierre del día (4), Estudiantes (4), Ficha (4), Importar nóminas (4), Solicitudes (4), Mi familia (4). Anclas sobre regiones y botones existentes (solo atributos; `Seccion` de la ficha recibe `ancla`). Las de Mi familia pasan de `familia:*` a `pantalla:mi-familia:*` y el recorrido general de la familia las reutiliza |
| B3 · «?» | El diálogo de ayuda muestra arriba «¿Prefieres que te la muestre?» con **Recorrer esta pantalla** cuando la pantalla tiene recorrido; reutiliza `RecorridoGuiado` (sin componente nuevo). El capítulo sigue debajo y el enlace a la página se conserva |
| B4 · Playwright | `ayuda.spec.ts`: el auxiliar recorre el escáner paso a paso (cada ancla marcada), puede repetirlo y en Horarios no hay «Recorrer»; la familia recorre Mi familia (con la solicitud pendiente señalada) |

## Verificación

| Verificación | Resultado |
|---|---|
| SQL, backend, Edge Function | sin cambios |
| Frontend | oxlint, Prettier, tipos, **426 Vitest** (+6), build |
| Playwright | **67/67** con pila recién creada (+2) |
| Pruebas rojas | B1 falló con el esbozo (2 de 10) hasta implementar B2 y B3 |
| Mutaciones | Vitest: ancla inexistente, recorrido en una pantalla no clave, «Recorrer» que deja abierto el capítulo. Playwright: «?» sin «Recorrer esta pantalla» (recompilando el `dist`): fallan las 2. Todas detectadas |

## Hallazgos

- La comprobación de anclas en Vitest es **estática** (lee el código de las pantallas) en vez
  de montar las diez páginas con sus servicios simulados: más barata y suficiente junto con las
  e2e, que verifican en pantalla las del escáner y Mi familia. Lo contrario habría duplicado la
  preparación de diez pruebas de página.
- Varias zonas solo existen con datos (lista de solicitudes de la familia, apoderados): el
  componente ya muestra el paso centrado si el ancla no está, así que ningún recorrido se rompe.
- En la e2e del escáner, la página terminaba de montarse **después** de que el recorrido
  buscara el elemento (página perezosa tras cerrar el diálogo): quedaba sin marca. Ahora un
  `MutationObserver` vuelve a encontrarlo y marcarlo. La prueba unitaria de ese caso tuvo dos
  versiones **equivalentes** (una la alcanzaba el temporizador de 250 ms; la otra volvía a montar
  el recorrido al cambiar su posición en el árbol): se detectó al mutar y se corrigió antes de
  cerrar. Lección: tras «detectada», mirar por qué falla y no solo que falla.
- Un elemento solo admite un `data-ayuda`: por eso las anclas de familia se unificaron con el
  prefijo de pantalla en vez de duplicarlas.

## Despliegue

Sin migraciones ni cambios en la API: fusionar y publicar.

## Límites

- Recorridos por pantalla solo en las 10 clave; el resto abre el capítulo. Agregar uno nuevo es
  sumar sus pasos y sus anclas (la prueba exige que coincidan).

## Siguiente fase

**F15e** — manual en PDF desde `/ayuda/manual` con el Chromium de Playwright (N-189).
