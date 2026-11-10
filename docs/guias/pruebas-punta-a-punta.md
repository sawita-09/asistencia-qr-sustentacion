# Pruebas de punta a punta (Playwright)

Flujos completos por rol (Base Maestra §13 y §16) contra una **pila efímera completa**:
Supabase (PostgreSQL + Auth + API de datos + correo capturado con Mailpit), la API FastAPI y
el frontend compilado para producción. Todo con **datos ficticios**; nunca toca la base
local de demostración (`npm run db:start`), la base de la batería SQL ni la nube.

## Ejecutar

```bash
# Una sola vez: navegador de Playwright (se guarda en la caché del usuario, no es global)
cd frontend && npx playwright install chromium && cd ..

# Levanta la pila (Docker), siembra los datos y deja todo encendido
bash supabase/e2e/entorno_e2e.sh
cd frontend && npm run test:e2e          # repetible mientras la pila siga arriba

# Todo en uno (lo mismo que hace la CI): levanta, prueba y apaga
DETENER=1 bash supabase/e2e/entorno_e2e.sh

bash supabase/e2e/entorno_e2e.sh apagar   # solo apagar
```

- Directorio de trabajo: `/tmp/asistencia-qr-e2e` (configuración, `entorno.env` con las
  direcciones y claves de demostración, registros de la API y del frontend, informe y trazas
  de Playwright). Puertos: API de datos 54361, base 54362, correo 54364, API 8010,
  frontend 5174.
- Al repetir el script, la base se reinicia (`db reset`) y se vuelve a sembrar: cada
  ejecución parte del mismo estado.
- Las cuentas de prueba están en `frontend/e2e/apoyo.ts` (`admin@e2e.local`,
  `auxiliar@e2e.local`, `docente@e2e.local`). La semilla vive en
  `supabase/e2e/semilla.sql`; la nómina PDF sintética la genera
  `supabase/e2e/nomina.py`. Para las alertas (F14), la semilla deja en **3.º A** ocho
  estudiantes («Alerta Prueba») y los últimos 30 días lectivos cerrados con patrones conocidos;
  si el año recién empezó (menos de 15 días lectivos), no los genera y `alertas` se omite. Viven fuera de `supabase/tests/` a propósito: `supabase test db`
  ejecuta como pgTAP **todo** `.sql` de esa carpeta (y sus subcarpetas).

## Qué cubren (`frontend/e2e/*.spec.ts`)

| Archivo | Flujos |
|---|---|
| `alertas` | Alertas de asistencia (F14): el auxiliar recalcula, ve las alertas de 3.º A con su explicación, abre el detalle con la tabla de cifras, marca una revisada con nota y descarta otra con motivo, la encuentra en Descartadas, ve el bloque en la ficha, la caja de Inicio y el contador del menú; el tutor de 1.º A no ve las de 3.º A ni puede actuar. Los de 1.º de la semilla también tienen rachas (mes anterior cerrado sin ingresos) |
| `acceso` | Ingreso por rol y menú según rol; contraseña incorrecta; cierre de sesión / cambio de operador; la API niega por rol aunque se invoque directamente (docente sin documentos, auxiliar sin reabrir meses); sin token, 401; un usuario de Auth **sin cuenta** del personal no obtiene nada (401/403) |
| `personal` | Invitación durable: el correo se captura en Mailpit, la persona activa su cuenta desde el enlace e ingresa; el mismo correo no se invita dos veces |
| `estudiantes` | Alta individual con DNI con cero inicial y rechazo del documento duplicado; importación de la nómina sintética (vista previa, fila duplicada, confirmación todo o nada, segunda importación sin válidas) |
| `carnets` | Emisión con descarga del PDF; con carnet activo solo cabe reponer |
| `asistencia` | Escáner con lector (teclado): fallo de red **antes** de llegar al servidor (incierto y reintento con la misma clave) y **después** de que el servidor confirme un ingreso nuevo (no se reenvía con otra clave: se consulta la operación con la misma, se muestra «Registrado» y una nueva lectura responde «ya estaba registrado»); token desconocido rechazado; registro manual; cierre del día y relación diaria (F para quien no ingresó; el docente solo hoy y sin documentos) |
| `correcciones` | Justificación que convierte la F en J y anulación que la revierte |
| `lotes` | Compensar un lote (RF-IMP-09): el auxiliar recibe 403; el administrador revisa el lote importado en `estudiantes`, lo compensa con motivo y la ficha muestra la asignación anulada |
| `sin-aula` | Lista de estudiantes sin aula (RF-EST-10): un estudiante sin aula registrada figura como «aún no asignado» y «Sin aula anterior registrada»; incorporarlo (RF-EST-09) lo saca de la lista |
| `mensual` | Cierre mensual del mes anterior, reporte definitivo con versión, descarga del Excel; en el mes cerrado el servidor rechaza la contingencia y la fila conserva su F (E-22); reapertura solo del administrador con motivo y vuelta a preliminar |
| `movimientos` | Crea sus propios estudiantes en 2.º A (DNI y apellido aleatorios). Salida temporal vencida: «Fuera ahora» y la campana la avisan y el retorno guarda el retraso; «No volverá» la convierte en definitiva y conserva la temporal; salida anticipada (exige quién autoriza) y reingreso sin segundo ingreso ni cambio de clasificación; un bloqueo `RETORNO` del aula rechaza el retorno con su motivo (se termina al final). Se salta entre las 23:50 y las 00:05 de Lima |
| `permanencias` | Crea un aula de 5.º con sección aleatoria y, solo para ella, excepciones de horario (hoy con la salida ya pasada; el día lectivo anterior con su ventana). Permanencia grupal desde Movimientos: con ella la salida del registro manual va sin motivo y sin ella lo pide (N-65); permanencia con hora límite en el minuto siguiente: tras esperar, figura vencida en Pendientes de salida y en la campana, y se registra su salida (N-66, **tarda unos 2 minutos**); pendientes de un día pasado con salida registrada con la hora real. Se salta entre las 23:50 y las 00:10 de Lima |
| `tareas` | Crea un aula de 4.º con sección aleatoria y, solo para ella y hoy, un horario cuyo límite QR y fin de salida son dos minutos después de registrar los ingresos. El administrador activa ambas tareas con 0 minutos, espera a la hora prevista y usa «Ejecutar ahora»: cierre automático (F a quien no ingresó), salida automática (no a quien tiene permanencia), relación diaria que la distingue y confirmación desde Pendientes que conserva ambos hechos. El auxiliar configura pero no ejecuta (403). Las tareas se desactivan al final aunque la prueba falle. **Tarda unos 2 minutos**; se salta cerca de la medianoche |
| `ayuda` | Ayuda en la aplicación (F15): el «?» del escáner y la página de ayuda; Ayuda desde el menú sin capítulos ajenos (docente); guía de familias sin sesión; «?» y página propia de la familia; grupos del administrador; las capturas de los capítulos clave cargan |

Lo que estas pruebas **no** acreditan: cámara real, lector USB físico, impresión, varios
puestos a la vez ni la red del colegio (pruebas de campo, Base §16). Un token tecleado
no equivale a un lector USB real (E-15).

Límites conocidos: los archivos dependen del orden en que corren (por ejemplo,
`correcciones` usa la F que deja el cierre de `asistencia`), así que se ejecutan
completos y en serie (`workers: 1`). `mensual` se omite en enero, porque el mes anterior
no pertenece al año escolar de la semilla.

## Pila de demostración (no son pruebas)

La misma pila efímera, sembrada con **datos ficticios realistas** para enseñar el sistema
(`supabase/demo/semilla_demo.sql`, cuentas `*@demo.local`):

```bash
bash supabase/demo/entorno_demo.sh                              # hoy, demo a las 09:00 de Lima
FECHA_DEMO=2026-11-10 HORA_DEMO=09:30 bash supabase/demo/entorno_demo.sh
bash supabase/demo/entorno_demo.sh apagar
```

- Deja 5 aulas (1.º A, 1.º B, 2.º A, 2.º B y 3.º A) con unos 100 estudiantes y carnets, el año
  activo con feriados y vacaciones, el horario del turno mañana y una **excepción de horario para
  el día de la demo** (puntual hasta `HORA_DEMO` + 10 min, QR hasta 4 h después), todos los días
  lectivos cerrados hasta la víspera con asistencia creíble, los meses anteriores cerrados (el
  último queda abierto en 1.º A y 1.º B para cerrarlo en vivo), justificaciones, una
  regularización, una suspensión vigente, una salida temporal con retorno, una permanencia, una
  incidencia pendiente de la tutora, una familia aprobada y las alertas ya calculadas (patrones
  conocidos en 3.º A: n.º 1 más faltas, n.º 2 racha, n.º 3 más tardanzas).
- Carnets con token conocido (en `/tmp/asistencia-qr-demo/entorno.env`): `E2E_TOKEN_QR`
  (1.º A n.º 1), `E2E_TOKEN_QR_2` (1.º B n.º 1) y `E2E_TOKEN_QR_3` (2.º A n.º 1) se teclean como
  un lector USB; `E2E_TOKEN_QR_4` y `_5` son de 1.º A n.º 3 y n.º 6, los dos carnets impresos del
  guion de la demostración: como el token es fijo, la hoja impresa sigue valiendo aunque la pila se
  vuelva a crear.
- Comparte los contenedores con la pila e2e (`project_id` `asistencia-qr-e2e`): al levantar una,
  la base de la otra se reinicia. Tarda unos minutos (la historia recalcula cada día de cada
  estudiante). Nunca apunta a la nube.

## Capturas de la ayuda (no son pruebas)

Las imágenes de los capítulos clave de la ayuda (`frontend/public/capturas/`, N-187) se
regeneran con la misma pila, cuando cambia una de esas pantallas:

```bash
cd frontend && npx playwright test --config e2e/capturas/playwright.config.ts
```

`e2e/capturas/tomar.ts` prepara el estado (un ingreso, una solicitud de apoderado pendiente,
una nómina leída) y captura a 1280 × 800 (Mi familia también a 390 × 844). La batería normal
las ignora (`testIgnore`). Usa una pila **recién creada**: el script cambia el estado (registra
un ingreso) y repetirlo sobre la misma pila captura un «duplicado». Revisa el `git diff` de
los PNG antes de confirmarlos.

## Manual en PDF (no son pruebas)

Los PDF del manual de uso (RF-AYU-04, N-189) salen de la página `/ayuda/manual` de la misma
pila, con el Chromium de Playwright:

```bash
cd frontend && npx playwright test --config e2e/capturas/playwright.config.ts manual.ts
```

Deja en `/tmp/asistencia-qr-e2e/manual/` cinco archivos: `manual-completo.pdf`,
`manual-administrador.pdf`, `manual-auxiliar.pdf`, `manual-docente.pdf` y
`manual-familias.pdf`, con portada (datos de la institución de la pila, ficticios), índice,
capítulos, capturas y «Página N de M». **No se versionan.** Para la entrega con los datos
reales del colegio basta abrir `/ayuda/manual` en el sistema instalado y usar «Imprimir o
guardar como PDF» (sin numeración de páginas).

## Escribir pruebas nuevas

- Selectores por rol y etiqueta (`getByRole`, `getByLabel`), nunca por clases.
- Un comando que puede fallar por la red se prueba con `page.route` (abortar antes, o
  `route.fetch()` + `route.abort()` para «después de confirmar»).
- Los artefactos van fuera del repositorio (`/tmp/asistencia-qr-e2e`): el servidor de
  desarrollo de Vite recarga la página si se escriben archivos dentro del proyecto.
