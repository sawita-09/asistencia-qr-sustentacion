# Tercera revisión de la usuaria — registro fuera de horario y dudas de las pruebas (04-11-2026)

- **Origen:** observaciones de la usuaria al probar el sistema publicado con su cuenta
  (administradora con un estudiante vinculado como apoderada), después de F12 (E4).
- **Estado:** W1 aprobada por la usuaria el 04-11-2026 (opción B, solo el ingreso), registrada
  en la Base v2.48 como **N-202** e **implementada** en **F16a**
  (`fase-16a/registro-en-horario`, `docs/avances/F16a-registro-en-horario.md`). Las dudas D1 a D3 se respondieron sin cambios.
  **W2** en adelante: revisión completa del sistema antes de la demostración al director
  (10-11-2026), en la rama `fase-16/w2-demo`; cada punto indica si se arregla ahora o después.
- **Cómo leerlo:** como en las rondas anteriores, para cada punto: qué pide, qué hace hoy
  (comprobado en el código), opciones con recomendación y decisión.

---

## W1 · Que no se pueda registrar asistencia fuera del horario de clases

**Qué pide.** Registró un ingreso a las 00:00 y le llegó el aviso a las 06:00. Quiere que solo
se pueda tomar asistencia en el horario del colegio (por ejemplo, de 7:00 a 15:30) y que fuera
de eso quede bloqueado, sin tener que elegir día por día. Intentó hacerlo con un bloqueo.

**Qué hace hoy.**

- El **escáner** ya está limitado por el Horario: ingreso en `[apertura, límite_QR)` (RF-ASI-03)
  y salida en `[salida_regular, fin_salida)` (RF-ASI-07). Por eso el ingreso de medianoche
  entró por **Registro manual**.
- El **ingreso manual** no tiene límite de hora (RF-ASI-04): solo rechaza fechas futuras, días
  no lectivos, bloqueos y periodos cerrados (`api.asistencia_ingreso_manual`).
- La **salida manual** sí tiene reglas: antes de la salida regular se rechaza; después del fin
  de la salida se acepta con motivo, que es como se registran las salidas tardías, lo que
  aparece en «Pendientes de salida» (N-69), la salida con permanencia autorizada (N-65) y la
  confirmación de la salida automática (N-73, N-78).
- Un **bloqueo** (RF-ORG-06) es un intervalo continuo `[desde, hasta)`, no una franja que se
  repite cada día: un bloqueo «desde hoy» sin fin bloquearía el ingreso para siempre.

**Opciones.**

- A. Dejarlo como está.
- **B. (Recomendada)** El ingreso manual de **hoy** solo dentro del horario de ese día y de esa
  aula (de la apertura al fin de la salida); los días anteriores se siguen cargando a cualquier
  hora como contingencia (RF-ASI-15); una habilitación amplía la franja.
- C. Una franja fija para todo, también para la contingencia (impide cargar el papel después
  de clases).

**Alcance.** Se propuso aplicarlo también a la salida manual, con excepciones para la
permanencia y la confirmación de la salida automática; la recomendación fue **solo el
ingreso**, que es lo que genera el aviso de «ingresó» de madrugada.

**Decisión (04-11-2026):** opción **B, solo el ingreso** → **N-202**.

---

## W2 · El sitio publicado responde 429 «Just a moment…» y el ping no despierta la API

**Qué se observó (05-11-2026).** El trabajo «Mantener activo» falló el 04-11 y el 05-11 cerca
de las 19:00 de Lima con un **429** de `https://<proyecto>.pages.dev/api/v1/health`. Al
comprobarlo, las tres rutas de la API a través del sitio devolvían la página «Just a moment…»
de Cloudflare (`cf-mitigated: challenge`, también desde un navegador), mientras
`https://<servicio>.onrender.com/api/v1/health` respondía 200. Unos 20 minutos después el sitio
volvió a responder 200 solo.

**Causa (comprobada).** La página del desafío lleva `cZone: <servicio>.onrender.com` y
`cType: managed`: la emite la **Cloudflare de Render** (no la de Pages) contra la llamada que
hace la función de Pages, que la reenviaba tal cual al navegador. Un `fetch` no puede resolver
un desafío, así que, mientras dura, el sistema publicado no carga datos. Además, GitHub ejecuta
los trabajos programados con horas de retraso y omite la mayoría (2 o 3 al día de los 60).

**Opciones.**

- A. No tocar nada y confiar en que es esporádico.
- **B. (Recomendada)** El trabajo llama a Render **directamente** (variable `URL_API`, con
  `URL_SITIO` de respaldo) y la función de Pages **reintenta** hasta tres veces ante el desafío
  y, si persiste, responde con el error de la API (`api_no_disponible`) en vez del HTML; se
  documenta un ping fiable (cron-job.org o UptimeRobot) hacia Render.
- C. Que el navegador llame a Render directamente con CORS (cambia la decisión de mismo origen
  de la Base §12.1) o un dominio propio (no cambia la Cloudflare de Render).

**Decisión (05-11-2026):** opción **B**. Hecho en esta rama (`proxy.ts` con prueba en Vitest,
`mantener-activo.yml`, `despliegue.md` «Problemas conocidos», `puesta-en-marcha.md`). Pendiente
de la usuaria: crear `URL_API` en GitHub y el ping externo. La opción C queda como alternativa
si el desafío se repite con frecuencia.

## W3 a W11 · Recorrido completo por rol antes de la demostración (05-11-2026)

Se recorrieron **todas** las pantallas de los cinco perfiles (administradora, auxiliar, docente y
tutora, apoderada y la ayuda pública de familias) en la pila e2e recién creada, con capturas y
el texto de cada pantalla (fuera del repositorio, `/tmp/demo-revision/`). Sin errores de consola
ni violaciones de la CSP. Lo que el director notaría se arregló en esta rama; el resto queda
anotado para después.

**Arreglado ahora**

| N.º | Qué se vio | Qué se hizo |
|---|---|---|
| W3 | «emitido el 6 nov. 2026» en Carnets, «Última medición: 6 nov.» en Institución y «anulada el» en la ficha mostraban la **fecha UTC** del instante: desde las 19:00 de Lima salía el día siguiente | `fechaDeInstanteLegible` (fecha en Lima de un instante) en los tres lugares, con prueba |
| W4 | Inicio decía **«Hoy no hay clases que evaluar»** en un día lectivo mientras nadie había ingresado (porcentaje nulo) | «Aún sin registros · N sin registrar» cuando hay estudiantes por evaluar; «no hay clases» solo cuando no hay nadie que evaluar. Capítulo de ayuda de Inicio actualizado |
| W5 | Plurales perezosos en toda la interfaz: «21 día(s) lectivo(s)», «8 abierta(s)», «Cerrar 3 aula(s)», «0 día(s) hábil(es)», «1 excepción(es)», «3 falta(s)»… (54 textos en 28 archivos) | Ayudante `plural(n, singular, plural)` en `src/lib/plural.ts` y plurales correctos en todos los textos, con concordancia del verbo («Se cerrarán 3 aulas»); pruebas de Vitest y e2e ajustadas; dos capítulos de ayuda que citaban «Cerrar N aula(s)» |
| W6 | El pie de la cuenta de familia decía «la sesión se cierra tras **una hora** sin actividad»; una cuenta solo de familia dura **7 días** (N-143, N-167) | El pie muestra el plazo real que informa el servidor (`plazoSesionLegible`), con prueba |
| W7 | Historial de la alerta: «Detectada el 5 nov. 2026, 7:34 p. m.**.**» (punto doble tras la hora) | Sin punto final tras un instante, en las tres frases del historial |
| W8 | «**Quién** no terminó el día…» en Pendientes de salida (relativo sin tilde); «cerrar después de entrada + tolerancia» en Cierre del día (jerga) | «Quien…»; «cuando ya pasó la hora de entrada más la tolerancia» |
| W9 | Pantallas públicas con «I.E. 88021 ALFONSO UGARTE» y «**Nvo.** Chimbote», distintas del resto del sistema («I. E. N.º 88021 «Alfonso Ugarte»», «Nuevo Chimbote») | Unificado |
| W10 | En la leyenda del gráfico de dona (Estadísticas y ficha) la cifra se partía en dos líneas («0» / «0 %») | `whitespace-nowrap` en la cifra |
| W11 | Observado, sin cambio: el escáner ignora en silencio una lectura repetida del **mismo carnet dentro de 4 segundos** (`PAUSA_REPETICION_MS`), por diseño (lectores USB que repiten); pasados 4 s responde «duplicado» | Solo se anota para el guion de la demo: esperar unos segundos antes de mostrar el duplicado |

**Después de la demo**

- La ficha del estudiante para el docente muestra solo nombre, ID y aula (la matriz §5 le da el
  ingreso de hoy de sus aulas: podría verlo ahí).
- Una ruta prohibida (por ejemplo, el docente en `/asistencia/escaner`) vuelve a Inicio sin
  mensaje; bastaría un aviso breve.
- «Nuevo Chimbote» en el encabezado del menú frente a «I. E. 88021 · Nuevo Chimbote»: revisar la
  identidad en todas las cabeceras cuando la institución entregue el nombre oficial que quiere ver.

## W12 · Datos de demostración creíbles (05-11-2026)

**Qué se vio.** La única pila local con todas las migraciones es la e2e, y su semilla está hecha
para las pruebas: nombres como «Alerta Prueba, Racha» y «Sinred Prueba», un horario de prueba
(entrada 00:00: todo ingreso por QR sale Tardanza y la salida por QR solo a las 23:58), el año
desde el 1 de enero con todos los meses sin cerrar y rachas de 22 faltas en todo 1.º. La pila de
demostración antigua (`asistencia-qr-au`) quedó en la migración `20261028100300`, sin F12, F14 ni
F16a.

**Opciones.** A. Usar la semilla e2e y explicar que son datos de prueba. **B. (Recomendada)**
Una semilla de demostración en el repositorio, ficticia pero realista. C. Lo mismo fuera del
repositorio (sin CI).

**Decisión (05-11-2026):** opción **B** → `supabase/demo/semilla_demo.sql`,
`supabase/demo/entorno_demo.sh` (reutiliza la pila e2e con `SEMILLA`, `DOMINIO_CORREO`,
`NOMINA_PY`, `FECHA_DEMO` y `HORA_DEMO`) y `supabase/demo/nomina_demo.py`; documentado en
`docs/guias/pruebas-punta-a-punta.md`. Deja 5 aulas con ~100 estudiantes, el año activo con
feriados y vacaciones, el horario del turno mañana más una excepción para el día de la demo,
todos los días lectivos cerrados hasta la víspera con asistencia creíble (ingresos por QR del
auxiliar), los meses anteriores cerrados salvo el último en 1.º A y 1.º B, justificaciones, una
regularización, una suspensión vigente, una salida temporal con retorno, una permanencia, una
incidencia pendiente de la tutora, una familia aprobada y las alertas calculadas (patrones
conocidos en 3.º A). Lección: las RPC toman un bloqueo consultivo por estudiante y día que dura
hasta el commit, así que la historia se confirma día por día (una sola transacción agota la
tabla de bloqueos de la pila local).

## W13 · El 429 propio de Render al despertar (06-11-2026)

**Qué se vio.** Con la API dormida, la primera llamada del sitio recibe de Render «429 Too Many
Requests» en texto plano (`x-render-routing: hibernate-rate-limited`), que la interfaz mostraba
como error genérico; las siguientes reciben el desafío de Cloudflare (ya convertido por W2) y, en
cuanto el servicio despierta (~20 s), 200. Render limita las peticiones que despiertan un servicio
Free cuando vienen de IP compartidas (las de la función de Pages); desde un navegador o desde
GitHub la misma llamada lo despierta sin 429.

**Decisión (06-11-2026):** el proxy trata ese 429 como «API despertando»: reintenta igual que el
desafío y, si persiste, responde `api_no_disponible` con «La API está despertando (plan gratuito):
vuelve a intentar en medio minuto». Regla operativa: mantener la API despierta (ping directo a
Render + ping externo) y abrir `…onrender.com/api/v1/health` antes de usar el sistema.

## W14 · Demostración en la laptop con Windows y portal de la familia (09 y 10-11-2026)

La demostración al director (10-11-2026) se hizo en una laptop con Windows. Para eso:

- La pila de pruebas y de demostración ya no necesita `psql` ni `python3` en el equipo (usa el
  `psql` del contenedor y Node), y la semilla de demostración da tokens fijos a los cinco carnets
  impresos del guion.
- Windows reveló dos fallos que Linux no muestra: archivos cuyo nombre solo difiere en mayúsculas
  (`destacados.ts` y `Destacados.tsx`, `calendarioMensual.ts` y `CalendarioMensual.tsx`) rompían la
  compilación, y `ZoneInfo("America/Lima")` necesita el paquete `tzdata`. **Regla:** en una misma
  carpeta no puede haber dos archivos que solo difieran en mayúsculas.
- La usuaria pidió, con dos maquetas, que el portal de la familia dejara de verse «básico»: «Mi
  familia» y la asistencia del estudiante se rediseñaron sin cambiar rutas ni datos de la API. El
  rediseño completo (barra lateral, rutas) queda para después del piloto.

## W15 a W21 · Observaciones de la usuaria antes del piloto (10-11-2026)

Tras la demostración, la dirección pidió empezar la **prueba piloto** la semana del 16-11-2026.
La usuaria pidió estos ajustes; se hacen en `fase-16/w15-ajustes-piloto`.

| N.º | Observación | Solución |
|---|---|---|
| W15 | «Justificaciones» y «Suspensiones» sobran en el menú: ya se llega desde la ficha del estudiante y desde Inicio («Ver todas») | Quitarlas del menú; las pantallas y sus rutas se mantienen |
| W16 | «Corregir asistencia» abre vacía (solo el buscador de estudiante) | Mostrar una lista de estudiantes filtrable por estado antes de buscar (por definir con la usuaria) |
| W17 | En «Relación diaria» falta filtrar por estado en pantalla (ausentes, tardanzas…) sin descargar el Excel | Filtro por estado sobre la tabla |
| W18 | «Auditoría» sobra en el menú; «Actividad» se queda | Quitarla del menú y enlazarla desde «Actividad» |
| W19 | No se puede emitir de una vez los carnets de toda un aula si algunos estudiantes ya tienen carnet | Un solo paso: los que no tienen se emiten y los demás se reponen con el motivo (RF-QR-04) |
| W20 | Al teclear una fecha, la pantalla «se buguea» | Mientras se teclea el año, el navegador entrega años intermedios (0002, 0020, 0202) y cada uno disparaba la consulta. El campo de fecha solo entrega fechas completas |
| W21 | Hay que recargar para ver una incidencia nueva de un docente o una solicitud de un apoderado | Las bandejas, Inicio y los contadores del menú se actualizan solos cada minuto, sin contar como actividad de la sesión |
| W22 | El recorrido guiado «a veces se buguea» (11-11) | Auditoría con Playwright de los 292 pasos de todos los recorridos, por rol y en cuatro tamaños de pantalla. Cuatro fallos: (1) la cajita quedaba fuera de la pantalla cuando el elemento señalado era alto (la lista de Estudiantes, el calendario de Inicio) y no se podía pulsar «Siguiente»; (2) al desplazar la página, el marco amarillo no seguía al elemento; (3) el «?» de Importar nóminas abría el capítulo y el recorrido de la ficha del estudiante (`/estudiantes/importar` coincidía con `/estudiantes/:id`); (4) a un docente se le mostraba el paso «Para revisar hoy», que su Inicio no tiene |

## Dudas respondidas sin cambios

| N.º | Duda | Respuesta (regla vigente) |
|---|---|---|
| D1 | «La sesión del padre de familia siempre se me cierra por inactividad» | Su cuenta es del **personal** con perfil de apoderada: mantiene **una hora** (N-143, N-167). Una cuenta **solo de familia** dura **7 días** sin actividad. Para probar como una familia real, usar una cuenta solo de familia |
| D2 | «El aviso de un ingreso de las 00:00 llegó a las 06:00» | Los avisos se envían de **06:00 a 20:00** (N-160) para no despertar a las familias; lo generado de noche sale a las 06:00 si no venció (12 horas, N-151). Con N-202 ya no habrá ingresos manuales de madrugada |
| D3 | «¿Qué hace el bloqueo?» | Prohíbe una operación (ingreso, salida, retorno), por un medio (QR, manual o ambos), en un alcance (colegio, grado o aula), durante un intervalo continuo. Siempre prevalece sobre las habilitaciones. Sirve para casos puntuales (carnets en reposición, simulacro), no para el horario diario, que lo da el **Horario** |

## Estado de la implementación

| Punto | Estado |
|---|---|
| W1 | **Hecho** en F16a (N-202): migración `20261122100000`, franja en Registro manual, ayuda y pruebas |
| W2 | **Hecho** en `fase-16/w2-demo`: reintento del proxy ante el desafío de Cloudflare, ping directo a Render, guía de despliegue |
| W3 a W10 | **Hecho** en `fase-16/w2-demo` (frontend, con pruebas) |
| W11 | Sin cambio (por diseño); anotado en el guion |
| W12 | **Hecho** en `fase-16/w2-demo`: `supabase/demo/` (semilla, script y nómina de demostración) |
| W13 | **Hecho** en `fase-16/w13-api-despertando` (proxy, con prueba) |
| W14 | **Hecho** en `fase-16/w14-demo-laptop` y `fase-16/w14-familia-portal` |
| W15 | **Hecho** (cambiado por la usuaria el 10-11): el menú se agrupa en submenús según sus maquetas y Justificaciones y Suspensiones quedan dentro de «Seguimiento»; al entrar abren su **lista** (con filtro por aula) y se registra eligiendo al estudiante por aula. Las pantallas con solo buscador se retiraron |
| W16 | **Hecho**: Corregir asistencia abre con la lista del día (fecha, aula o grado), filtro por estado que empieza en «Por revisar», y «Corregir» o «Justificar» en cada fila |
| W17 | **Hecho**: filtro por estado en pantalla en la Relación diaria |
| W18 | **Hecho**: Auditoría fuera del menú, «Ver auditoría» en Actividad |
| W19 | **Hecho**: «Seleccionar toda el aula» y «Reponer y emitir» con selección mixta (el servidor ya lo admitía) |
| Maquetas | Escáner, Incidencias y Alertas rediseñados según las maquetas de la usuaria (10-11) |
| W20 | **Hecho** en `fase-16/w15-ajustes-piloto`: `fechaTecleada.ts` en `Campo` y `EntradaFecha`, con pruebas de Vitest y una e2e en Chromium |
| W21 | **Hecho** en `fase-16/w15-ajustes-piloto`: refresco silencioso cada minuto en `useConsulta` (menú, campana, Inicio, Incidencias, Solicitudes, Mi familia) |
| W22 | **Hecho** en `fase-16/w17-capturas-manual`: `posicionRecorrido.ts` (debajo, encima, al costado o pegada abajo, siempre dentro de la pantalla), el marco sigue al desplazamiento y la página solo se reubica al empezar el paso, `capituloDeRuta` prefiere la dirección fija, pasos `opcional`. Pruebas de Vitest y dos e2e que fallan con el código anterior. Quedan centrados, a propósito, los pasos de zonas que aparecen después de una acción (Movimientos sin estudiante elegido, vista previa de la nómina, deshacer un cierre) |
| D1 a D3 | Respondidas; la ayuda de Bloqueos y de Registro manual se aclaró en F16a |
