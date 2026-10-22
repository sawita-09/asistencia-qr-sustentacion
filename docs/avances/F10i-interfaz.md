# F10i — Interfaz con las referencias de Figma

- **Fecha:** 2026-10-22
- **Rama:** `fase-10/interfaz` (desde `main` en `edf6363`, con el PR #8 fusionado)
- **Objetivo:** pedido de la usuaria antes de E2: una interfaz menos simple, tomando de sus
  referencias de Figma el **orden y el diseño**, no el contenido (N-42). Sin cambios de
  backend ni de base de datos.

## Qué se hizo

| Bloque | Contenido |
|---|---|
| Estructura (N-43) | Barra superior con la campana (ventana con los últimos 5 avisos, marcar como leído, «Ver todos») y el operador. Menú contraíble a iconos en la computadora (se recuerda en el equipo; en el celular sigue el ☰). El escudo lleva a Inicio. Pie común con el aviso de la sesión, siempre al fondo |
| Inicio (N-44) | Saludo según la hora de Lima y fecha. Tarjetas que llevan a su sección: matriculados (por grado), docentes y auxiliares activos (ADMIN), asistencia de hoy (ADMIN y AUXILIAR). El mes en pequeño con los colores del calendario. Últimos avisos. `TarjetaDato` como componente común |
| Estudiantes (N-44) | Tarjetas del año: matriculados, pendientes de aula (lleva a «Sin aula») y aulas. Listado en una tarjeta con sus filtros, iniciales, ID bajo el nombre, aula como etiqueta y «Ver ficha». `useMatriculados` compartido con Inicio |
| Estadísticas (N-45, N-46) | Tarjetas del periodo, barras del % (por grado o por aula) y anillo de distribución en SVG propio (sin librerías ni estilos en línea, por la CSP; siempre con cifras, no solo color). Navegación secundaria → grado (una tarjeta con anillo por aula) → aula → ficha, con el alcance y el periodo en la dirección. Destacados: en un aula, sin faltas y con más faltas; en un grado y en toda la secundaria, mejor asistencia, más tardanzas y más faltas. La relación del aula incluye a todos, con «Sin registro». Filtro: año, desde y hasta |
| Ficha del estudiante | Recuadro «Asistencia» con el periodo elegido en Estadísticas, el mes o el año escolar, en su aula vigente |
| Configuración (N-43) | Una sola entrada con submenú (Institución, Años y aulas, Calendario, Horarios, Bloqueos) y la nota de quién modifica qué; mismas direcciones y permisos. Institución ordenada en secciones con el motivo y «Guardar» al pie |

## Verificación

| Verificación | Resultado |
|---|---|
| Frontend | oxlint, Prettier, tipos, **230 Vitest** (antes 209), build |
| Playwright | **17/17** en la pila efímera con la CSP activa (saludo según la hora y selectores exactos donde la interfaz agregó enlaces con el mismo texto) |
| Mutaciones | Cada bloque nuevo se probó rompiéndolo a propósito: suma de matriculados, tarjetas por rol, Esc y memoria del menú, orden alfabético, desempates de los destacados, cantidad por sección, datos de otro periodo, periodo de la ficha, campos de la institución. Dos pruebas no detectaban su mutación al principio (desempates que coincidían con el orden alfabético) y se corrigieron sus datos |
| Backend y SQL | Sin cambios |

## Hallazgos

- **Datos de otro periodo:** al cambiar las fechas, la pantalla seguía mostrando los datos
  anteriores con el título nuevo mientras llegaba la respuesta (Render puede tardar en
  despertar) o si fallaba. Ahora solo se muestran los del periodo pedido. La ficha, además,
  ignoraba el filtro: ahora lo recibe.
- Las estadísticas por estudiante solo traen a quien tiene registros: la relación del aula se
  une con el padrón.
- `es-PE` usa punto decimal: el % se muestra siempre con `porcentajeLegible` («94,5 %»).

## Límites

- Los destacados de toda la secundaria hacen una consulta por aula (≈ 15, de a 4). Si se
  vuelve lento, pasar el cálculo a una RPC (N-46).
- El gráfico de evolución semanal del Figma no se hizo: necesitaría varias consultas o una RPC.
- La usuaria consultará la interfaz con sus compañeros; los ajustes irán en una fase aparte.
- No se probó en un teléfono real (solo el modo dispositivo del navegador).

## Siguiente fase

**F10b — salidas y retornos** (N-41).
