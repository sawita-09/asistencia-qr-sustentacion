# F5 — Importación PDF

- **Fecha:** 2026-10-22
- **Rama:** `fase-05/importacion-pdf` (parte de `fase-04/estudiantes` en `842be5c`)
- **Objetivo (Base Maestra §15):** lector por caracteres con decodificación por fuente, vista previa, conteo contra el Resumen y confirmación. Cierre: **las 4 nóminas reales se procesan bien (de forma local)** (E-07).

## Análisis de las nóminas reales (solo estructura y conteos)

Se hizo con scripts en `/tmp`, ya borrados. No se mostró ni se guardó ningún nombre, documento ni fecha de nacimiento.

- **Archivo:** A4 horizontal, 2 páginas.
- **Fuentes:** dos familias:
  - estándar (`Helvetica`, `WinAnsiEncoding`);
  - subconjuntos incrustados `ABCDEE+Arial` y `ABCDEE+Times New Roman` (`Type0`, `Identity-H`, **sin** `ToUnicode`).
- **Desplazamiento:** con `pdfplumber 0.11.10` el texto sale bien, porque pdfminer usa el `cmap` del TrueType incrustado. Solo quedó un glifo sin mapear, `(cid:158)`, y está en la leyenda del pie, no en los datos. El desplazamiento de 29 lo había visto otro extractor. El lector lo conserva como respaldo.
- **Filas:**
  - columnas por coordenadas fijas;
  - «D N I» y el número en casillas de un dígito;
  - el código de 14 dígitos ocupa también la zona del tipo;
  - filas numeradas vacías al final de cada página.
- **Hallazgo:** la nómina de 34 tiene **36 filas**. Las filas 13/14 y 21/22 son **idénticas** (dos estudiantes listados dos veces). Contadas una vez dan 34, que coincide con el Resumen (H 15 + M 19).

## Qué se hizo

| Commit | Contenido |
|---|---|
| `feat(backend): lector de nóminas SIAGIE…` | `app/modules/imports/lector.py`. Encabezado: año, IE, código modular, nivel, modalidad, grado, sección, periodo. Filas: orden, tipo y documento, apellidos y nombres, nacimiento, sexo, situación. Resumen. Deduplicación de filas idénticas (N-19). Conteo contra el Resumen, también por sexo. Rechazos: otro formato, PDF dañado, protegido, escaneado, incompatible, sin Resumen, más de 20 páginas o 1.000 filas. Todo en memoria |
| `feat(db): vista previa y confirmación de nóminas, todo o nada` | `app.lote_importacion` (huella SHA-256, encabezado institucional, resumen) y `app.lote_fila` (resultado por fila **sin datos personales**). `api.importacion_previsualizar` valida el encabezado contra la institución y el aula, y clasifica cada fila: VALIDA (registrar o incorporar), DUPLICADA, EN_CONFLICTO (otra aula del año, o documento con otro nombre o fecha: N-20) o RECHAZADA. `api.importacion_confirmar` revalida todo con la fecha elegida por fila y aplica completo o nada, de forma idempotente y auditada |
| `feat(backend): rutas de vista previa y confirmación…` | `POST /importaciones/vista-previa` y `POST /importaciones` (multipart, 5 MiB, 30 s). La confirmación **vuelve a leer el PDF**: las filas aplicadas salen del archivo y del navegador solo llega la selección |
| `feat(frontend): importar una nómina PDF…` | Pantalla en tres pasos: elegir aula y archivo; vista previa con motivo por fila, elección explícita (nada viene marcado), fecha efectiva editable por fila o para todas y confirmación de la revisión; resultado con los ID |

## Verificación

| Verificación | Resultado |
|---|---|
| **E-07 con las nóminas reales (local, sin base de datos)** | 34, 1, 1 y 1 estudiantes, que coinciden con su Resumen. Encabezado completo en las 4. Ninguna fila con problemas de lectura. Tipos: 32 DNI + 2 códigos en la de 34 |
| Batería SQL en base efímera | Lint sin advertencias, **407 pgTAP** (18 archivos; F5 aporta 32), concurrencia OK |
| Pruebas que detectan fallos | SQL: aplicar una fila no válida en vez de rechazar todo, o quitar el conflicto por nombre: 9 fallos. Lector: sin desplazamiento ni deduplicación: 3 fallos. Router: huella fija: 1 fallo. Interfaz: confirmar sin la revisión: 1 fallo. Todo revertido |
| Backend | ruff, formato, mypy, **105 pytest** (PDF sintéticos con fpdf2, incluidos el desplazado, el escaneado, el protegido y el de muchas páginas) |
| Frontend | oxlint, Prettier, tipos, **97 Vitest**, build |
| Punta a punta contra Supabase **local** (PDF sintético desplazado con una fila repetida) | Vista previa con 3 válidas y la repetida contada una vez; otra aula 422; confirmación con 3 registradas; reintento con el mismo lote; segunda vista previa con 3 duplicadas; confirmar de nuevo 409 sin aplicar nada |

## Decisiones pendientes de ratificar

- **N-19:** una fila idéntica se cuenta una vez; el mismo documento con otros datos rechaza la nómina.
- **N-20:** un documento ya registrado con otro nombre o fecha queda en conflicto. Se corrige la ficha y se vuelve a importar.

## Límites

1. El plazo de 30 s responde a tiempo, pero no interrumpe el hilo de lectura (Python no puede matar un hilo). El contenido sigue solo en memoria y se descarta.
2. Las coordenadas de las columnas son las de la plantilla actual de SIAGIE. Si cambia la plantilla, el conteo contra el Resumen hará que se rechace la nómina en vez de leerla mal.
3. No incluido (por plan): compensar un lote equivocado (RF-IMP-09, C2) y el historial de lotes en la interfaz.
4. La nómina de prueba en la base local quedó con estudiantes ficticios «PRUEBA SINTETICA / PRUEBA CODIGO» en **5.º A**.

## Para la usuaria

- Ratificar o cambiar N-19 y N-20.
- Nube: `supabase db push` con la migración `20261022100000_importacion_de_nominas` (además de las 3 de F4, si aún no las aplicó) y redesplegar el backend, que ahora necesita `pdfplumber` y `python-multipart` (`uv sync`).
- Probar en el navegador: Estudiantes → **Importar nómina** con una nómina real de su computadora (el PDF no se guarda). Primero la vista previa; confirmar solo si todo cuadra.

## Siguiente fase

**F6 — Carnets:** token de 128 bits alfanumérico en mayúsculas (se guarda solo su huella), emisión individual y por aula, PDF de 54 × 86 mm (9 por hoja) y reposición selectiva (Base §6.5, E-08, E-15).
