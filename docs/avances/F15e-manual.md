# F15e — Ayuda en la aplicación: manual para imprimir o guardar como PDF

- **Fecha:** 2026-10-28
- **Rama:** `fase-15e/manual` (desde `main` en `02099a2`, con F15d fusionada)
- **Objetivo:** V3 de la [segunda revisión de la usuaria](../auditoria/2026-10-revision-usuaria-2.md):
  el manual en PDF que pide el monitor, generado desde los mismos capítulos de la ayuda. Reglas:
  **N-189** (RF-AYU-04). Con esta parte termina **F15** y la segunda revisión (Base v2.44).

## Qué se hizo

| Bloque | Contenido |
|---|---|
| B0 · Base | v2.44: F15 marcada como terminada en §15; sin reglas nuevas |
| B1 · Pruebas | `manual.test.ts`: perfil por cuenta (solo el administrador elige otro con `?rol=`; familia y público, el suyo) y capítulos por perfil en el orden del índice (el completo incluye Familia; auxiliar, docente y administrador, no). `ManualPage.test.tsx`: portada con institución (o nombre fijo si falla), índice con anclas, secciones por capítulo con sus capturas, selector solo del administrador, familia sin consultar la institución, público solo con lo público, botón de impresión. `AyudaPage.test.tsx`: enlace al manual |
| B2 · Página | `/ayuda/manual` (personal), `/familia/ayuda/manual` (familia) y `/ayuda/familias/manual` (público): portada (escudo, «Manual de uso», perfil, institución desde Configuración → Institución, fecha), índice numerado por grupo con anclas, capítulos como secciones (h2) con sus capturas; barra en pantalla con «Volver», selector de perfil (administrador) e **Imprimir o guardar como PDF**. Estilos `@media print` (A4, sin menú ni barra, salto por grupo, capturas sin cortar). Enlaces desde `/ayuda`, `/familia/ayuda` y la guía de familias |
| B3 · Script | `e2e/capturas/manual.ts` (misma configuración aparte de las capturas): con el administrador genera `manual-completo`, `-administrador`, `-auxiliar`, `-docente` y, sin sesión, `manual-familias`, con `page.pdf()` (A4, fondo, «Página N de M») en `/tmp/asistencia-qr-e2e/manual/`. Documentado en la guía de pruebas y en el LEEME de capturas. Los PDF no se versionan |
| B4 · Playwright | `ayuda.spec.ts`: el auxiliar abre el manual desde Ayuda (institución, capítulo Escáner con su captura cargada, sin Personal ni Familia); el administrador cambia el perfil a docente; sin sesión el manual de familias trae solo lo público |

## Verificación

| Verificación | Resultado |
|---|---|
| SQL, backend, Edge Function | sin cambios |
| Frontend | oxlint, Prettier, tipos, **439 Vitest** (+13), build |
| Playwright | **69/69** con pila recién creada (+2) |
| PDF generados | Los cinco, en la pila: completo (44 páginas, 1,4 MB), administrador, auxiliar, docente y familias; revisados la portada, el índice y el capítulo Escáner con su captura |
| Pruebas rojas | B1 falló con los esbozos (12 de 18) hasta implementar B2 |
| Mutaciones | Vitest: auxiliar con capítulos de Familia, cualquier rol eligiendo perfil, manual sin capturas, portada sin nombre fijo. Playwright: manual sin capturas (recompilando el `dist`): falla. Todas detectadas |

## Hallazgos

- Cualquier persona del personal puede leer Institución por la API (`exigir_personal(null,
  false)`); las familias no. Por eso el manual de familias (público o con sesión) lleva el
  nombre fijo de la aplicación y no abre ningún dato nuevo.
- Las capturas del Markdown son perezosas (`loading="lazy"`): en el manual salían en blanco al
  imprimir y el script esperaba sin fin. En el manual se cargan de inmediato (con prueba).
- Al revisar el PDF: cada capítulo evitaba partirse y el rótulo del grupo quedaba solo en una
  página en blanco; ahora el capítulo puede partirse y no se cortan capturas ni títulos. La
  portada repetía «UGEL UGEL…» porque los nombres guardados ya traen el prefijo. Lección:
  **mirar el PDF generado**, no solo que el script termine.
- La primera versión del commit de la página se hizo con una prueba todavía en rojo (el
  ayudante de títulos no se había actualizado por el formateo); se corrigió y se enmendó antes de
  seguir. Lección: no confirmar con la batería en rojo aunque «se sepa» la causa.

## Despliegue

Sin migraciones ni cambios en la API: fusionar y publicar.

## Límites

- La numeración de páginas solo la pone el script (Chromium); «Imprimir o guardar como PDF»
  desde el navegador no la controla.
- Los PDF llevan los datos de la institución **de la pila de pruebas**; los definitivos se
  generan desde el sistema instalado en la institución (botón de impresión).

## Siguiente

Con F15 cerrada, quedan **F12 (E4)** y **F14 (IA, N-166)**, a decisión de la usuaria.
