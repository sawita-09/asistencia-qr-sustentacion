# F15a — Ayuda en la aplicación: índice, capítulos, «?» por pantalla y guía de familias

- **Fecha:** 2026-10-28
- **Rama:** `fase-15a/ayuda` (desde `main` en `5e42092`, con F13 completa)
- **Objetivo:** V1 de la [segunda revisión de la usuaria](../auditoria/2026-10-revision-usuaria-2.md):
  el manual de uso **dentro del sistema**, por capítulos, con un botón «?» en cada pantalla y una
  guía pública para las familias. Reglas: **N-187** (Base v2.43, RF-AYU-01 y RF-AYU-02). Esta
  subfase deja la **estructura** y capítulos cortos de todas las pantallas; F15b los amplía con
  paso a paso y capturas.

## Qué se hizo

| Bloque | Contenido |
|---|---|
| B0 · Base | v2.43: §6.15 (RF-AYU-01 a 04), convención en §14 («todo PR que cambie una pantalla actualiza su capítulo»), fase F15 en §15, N-187 a N-190 |
| B1 · Índice y capítulos (`frontend/src/ayuda/`) | `indice.ts`: 39 capítulos tipados (grupo como el menú, roles, familia, público, rutas que cubre, pantalla clave), `capituloDeRuta` (con parámetros, `matchPath`) y `capitulosVisibles` (por rol, por familia o sin sesión). `capitulos/*.md`: un Markdown corto por capítulo (para qué sirve, quién puede usarla, lo esencial), redactado desde la Base y la interfaz real. `contenido.ts` los incluye en la compilación con `import.meta.glob` |
| B2 · Markdown (`Markdown.tsx`) | Conversor propio a elementos React: títulos, párrafos, listas (con líneas sangradas que continúan el elemento), citas, imágenes, negrita, código y enlaces (internos con el enrutador; externos aparte). Sin HTML embebido ni dependencia nueva |
| B3 · Páginas | `/ayuda` y `/ayuda/:id` (personal, dentro del layout) y `/familia/ayuda…` (familia): índice agrupado y filtrado, lectura de un capítulo, aviso si no existe. `/ayuda/familias…` **sin sesión** con solo los capítulos públicos, enlazada desde Ingresar y Crear cuenta («¿Cómo funciona para las familias?»). «Ayuda» al final del menú |
| B4 · Botón «?» (`BotonAyuda.tsx`) | En la barra superior de los dos layouts (un solo sitio, sin tocar las pantallas): abre el capítulo de la pantalla actual en un `Dialogo` (nuevo `amplio`) con «Ver en la página de ayuda»; en la propia ayuda enlaza al índice |
| B5 · Playwright | `e2e/ayuda.spec.ts` (nueva, 5 pruebas): «?» del escáner y página de ayuda (auxiliar), Ayuda desde el menú sin capítulos ajenos (docente), guía de familias sin sesión y ayuda del personal que pide ingresar, «?» y página propia de la familia (que no entra a la del personal), grupos del administrador |

## Verificación

| Verificación | Resultado |
|---|---|
| SQL, backend, Edge Function | sin cambios |
| Frontend | oxlint, Prettier, tipos, **398 Vitest** (+35), build |
| Playwright | **61/61** con pila recién creada (+5) |
| Pruebas rojas | Las de B1 (índice vacío: 6 de 12), B2 (componente provisional: 5 de 6) y B3–B4 (provisionales: 18) fallaron antes de cada implementación |
| Mutaciones | Índice: ruta quitada, título distinto del archivo, escáner visible al docente. Markdown: enlace externo sin `target`, línea sangrada que no continúa el elemento. Páginas: sin «?» en la barra, sin sesión viendo todos los capítulos. Playwright: sin el enlace «Ver en la página de ayuda» (recompilando el `dist` de la pila): fallan 3 de 5. Todas detectadas |

## Hallazgos

- `App.tsx` declara Inicio como `<Route index>`, no con `path="/"`: la prueba que lee las rutas
  lo contempla.
- Dos capítulos se corrigieron al cotejarlos con la interfaz: la sesión de siete días es de las
  cuentas **solo** de familia (N-143), no una opción; la ficha del estudiante no repone carnets
  (eso está en «Carnets QR») y el enlace de registro se llama «Crear cuenta nueva».
- El aviso de tamaño del paquete principal de Vite (> 500 kB) ya existía; los 39 Markdown suman
  unos 30 kB sin comprimir.
- La CI del PR #30 falló en «el docente llega a Ayuda»: `getByRole('link', { name: 'Relación
  diaria' })` coincidía con el enlace del menú **y** el del índice (violación del modo estricto).
  Localmente pasaba por una carrera (la primera comprobación ocurría antes de pintarse el índice).
  Corregido acotando las comprobaciones a `main`; después pasó 3 veces seguidas en una pila nueva.
  Lección: en las e2e, los enlaces de la ayuda se buscan dentro del contenido, nunca en toda la página.
- `/ayuda/familias` convive con `/ayuda/:id` porque el enrutador prefiere la ruta fija; y queda
  fuera de `RutaSoloPublica` para que también se pueda leer con sesión.

## Despliegue

Sin migraciones ni cambios en la API: fusionar y publicar.

## Límites

- Los capítulos son cortos (3–6 líneas): el paso a paso, los estados y las capturas llegan en
  F15b. No hay buscador en la ayuda (se valora si F15b lo pide).
- «Avisos en el celular» no tiene ruta propia (se llega desde el índice), porque la activación
  vive dentro de «Mi familia».

## Siguiente fase

**F15b** — redacción completa de los capítulos con capturas de las 10 pantallas clave desde la
pila e2e; después F15c (recorrido general), F15d (recorridos por pantalla) y F15e (PDF).
