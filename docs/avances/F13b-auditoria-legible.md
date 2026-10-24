# F13b-1 — Auditoría legible

- **Fecha:** 2026-10-24
- **Rama:** `fase-13b/auditoria-legible` (desde `main` en `c577669`, con F13a fusionada)
- **Objetivo:** U4 de la [revisión de la usuaria](../auditoria/2026-10-revision-usuaria.md): que un
  director entienda la auditoría sin conocer los códigos ni el JSON. Es la primera de las dos
  partes de F13b. La segunda (ficha del personal y varias aulas por asignación, U2 y U5 a y b)
  va en otra rama, porque reutiliza la lista de esta. Reglas: **N-175 a N-177** (Base v2.39);
  aquí se implementa N-176.

## Qué se hizo

| Bloque | Contenido |
|---|---|
| B0 · Base | N-175 (ficha del personal: el administrador ve todas; el auxiliar solo la suya y corrige su nombre con motivo; el docente no tiene ficha), N-176 (auditoría legible), N-177 (varias aulas: todas o ninguna). Dos filas nuevas en la matriz §5 |
| B1 · Base de datos (`20261114100000`) | `api.auditoria_consultar` cambia de firma: la lista de **temas** (lo que va antes del punto del código) reemplaza «acción empieza con»; filtros nuevos por **persona** y **procesos automáticos**; cada fila trae `actor_id` y `objeto`. `app.etiqueta_auditoria` arma el «sobre qué»: el estudiante (con el aula del hecho, si la tiene, y también el de un carnet), la cuenta, el aula, la asignación docente (docente · aula) o el año. Nunca el DNI. El auxiliar que pide a otra persona o a los procesos automáticos recibe **403**, no una lista vacía |
| B2 · API | `GET /reportes/auditoria` con `tema` (repetible), `actor_id` y `sistema`, validados antes de llegar a la base |
| B3 · Interfaz | `features/auditoria/`: el diccionario de las **92 acciones** (frases en 8 temas con ícono y color), la lista de cambios «antes → después» con nombres y valores legibles, y `ListaAuditoria` (quién en negrita o «Proceso automático», frase, objeto, hora, motivo, cambios; código, entidad, `request_id` y JSON plegados en «Datos técnicos»). La pantalla Auditoría filtra por fechas y tema, y el administrador también por persona o procesos automáticos. El cliente API envía listas como parámetros repetidos |
| B4 · Playwright | `e2e/auditoria-legible.spec.ts`: el administrador invita y lo ve como frase, filtrado por tema y persona; el auxiliar no tiene el filtro y la API le rechaza lo ajeno |

## Verificación

| Verificación | Resultado |
|---|---|
| SQL (base efímera, desde cero) | lint sin avisos; **60 archivos, 1594 pgTAP** (nueva: 59 con 25; 31 ajustada a la firma nueva); concurrencia **11/11** (sin cambios) |
| Backend | ruff, mypy, **229 pytest** (la prueba de auditoría se reescribió) |
| Frontend | oxlint, Prettier, tipos, **328 Vitest** (+17), build |
| Edge Function | sin cambios |
| Playwright | **43/43** con pila recién creada (+2), y la integración del despacho |
| Pruebas rojas | Las de B1, B2 y B3 fallaron antes de cada implementación |
| Mutaciones | SQL: el auxiliar pide a otra persona, tema como prefijo, sin filtro por persona, sin filtro de sistema, sin validar temas, sin aula en el objeto. Backend: sin `actor_id`. Frontend: falta una frase, un tema sin grupo, identificadores en la lista, sin procesos automáticos, filtro por persona para el auxiliar, datos técnicos abiertos, lista sin repetir en la consulta. Playwright: datos técnicos abiertos. Todas detectadas |

## Hallazgos

- **Eran 92 acciones, no 83.** Seis se arman en el momento (`credencial.emitir/reponer`,
  `movimiento.*` y `vinculo.*` se auditan con el nombre del comando). La prueba del diccionario
  lee las migraciones del repositorio: si una fase nueva agrega una acción sin frase, la CI
  falla. Una acción desconocida igual se muestra, con su código.
- Corregir los datos del personal **exige motivo** desde F2 (invariante 10); N-175 se escribió
  primero «sin motivo» y se corrigió antes del primer commit.
- Las fechas de la lista de cambios usan el mismo formato que el resto del sistema
  («2 mar. 2026»), no uno nuevo (U5-c se descartó).

## Despliegue

Trae **1 migración** (`20261114100000`). Orden: respaldo, `db push --dry-run` (solo esa),
`db push` y **fusionar**. La firma de `api.auditoria_consultar` cambia: entre el `db push` y la
publicación del backend nuevo, la pantalla de Auditoría del sitio da error (unos minutos). El
resto del sistema no se ve afectado.

## Límites

- El «sobre qué» se calcula con los datos de hoy: si un estudiante cambió de nombre, las filas
  antiguas muestran el nombre actual (el anterior sigue en «Datos técnicos»). Un registro
  borrado (por ejemplo, una invitación cancelada) no tiene objeto; su nombre está en los
  cambios.
- El filtro por persona lista hasta 100 cuentas del personal (la institución tiene menos).

## Siguiente fase

**F13b-2 — ficha del personal y varias aulas** (U2, U5 a y b; N-175 y N-177), en
`fase-13b/ficha-personal` desde `main` cuando se fusione esta.
