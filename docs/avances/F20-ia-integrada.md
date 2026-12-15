# F20 — IA integrada: asistente + patrones + predicción del riesgo

**Rama:** `fase-20/ia-integrada` (desde `fase-19/prediccion-riesgo`, con
`fase-17/asistente-modelo-propio` fusionada). **Solo demostración:** no se fusiona con `main`
ni se publica (N-237). Las ramas originales no cambian.

## Qué se hizo (04-12-2026)

1. **Fusión** del asistente con modelo propio (F17, N-242, ADR-21) sobre la rama de F19 (que ya
   trae F18). Conflictos resueltos:
   - Ficha del estudiante: quedan el botón «Preguntar al asistente» y el bloque de riesgo.
   - Base Maestra v2.73: N-231 con su precisión y su pausa, N-234 a N-242; las versiones 2.71 y
     2.72 se numeraron en paralelo en las dos ramas y quedan las dos historias.
   - Tablero de avances: F17, F18, F19 y esta fase.
   - Las pgTAP de F18 y F19 pasan de 85 y 86 a **88** y **89** (chocaban con las del asistente).
2. **El asistente responde sobre la IA de análisis**, con los permisos de cada pantalla:
   - `patrones`: quién falta o llega tarde siempre el mismo día, quiénes faltan juntos (de todos,
     un aula, un grado o un estudiante). «¿Con quién falta?» nombra al compañero solo si la base
     deja ver el detalle (administrador y auxiliar, N-235).
   - `riesgo`: quiénes en riesgo alto o medio, cuántos, o el riesgo de un estudiante con sus tres
     factores. Siempre con el aviso de **datos simulados**; si `prediccion_activa` es falso, lo dice.
   - Arreglo: la bandeja de alertas del asistente fallaba con un tipo de patrón (KeyError).
3. **Reentrenamiento** (44 intenciones) y regla para separar patrones y riesgo de las dudas de uso.

## Medición

Examen independiente de 90 frases (`backend/tests/assistant/frases_examen_ia.json`, escrito por un
agente que no vio el entrenamiento; 25 de patrones, 25 de riesgo y 40 distractores):

| | Intención | Completa |
|---|---|---|
| Primer intento (etiquetas corregidas: `ranking` → `ranking_faltas`, convención `estudiante_mes`) | 81/90 | — |
| Después de las reglas (ya no es examen ciego) | 89/90 | 85/90 |

Los demás bancos quedan igual que en la rama del asistente: usuaria 58/58, prueba 91/91, examen
172/172, final 199/200, sucio 141/150 (antes 142), ayuda sin nombrar pantalla 113/124 (antes 111).

## Verificación

pytest 683, Vitest 684, ruff, mypy, ESLint, Prettier, tipos; 4 de 4 mutaciones detectadas en
el código nuevo. Batería SQL aislada completa: **2466 pgTAP en 90 archivos**, lint y concurrencia, en verde (04-12-2026, 18:00).

## Prueba de la responsable (05-12-2026)

Nueve frases con la cuenta de administradora en la demostración; todas corregidas (commits
`be656f3`, `e14a47a`, `8d3b565`):

| Frase | Antes | Ahora |
|---|---|---|
| «¿Cómo puedo añadir / agregar a mi hijo?», «¿cómo me vinculo con un estudiante?» | Ingresar, Personal o Ficha | «Mi familia» (todo el personal la tiene en el menú, N-117) |
| «¿Cómo veo la asistencia de mi hijo?» | Estadísticas | «Asistencia de mi hijo» |
| «Estadística de 1grado desde el 03-05 hasta el 09-11» | solo el 3 de mayo | del 3 de mayo al 9 de noviembre (rangos nuevos) |
| «¿Qué auxiliar hizo un cambio últimamente?» | explicaba Actividad | cambios de asistencia de los últimos 7 días, con quién y cuándo |
| «¿Alguna docente puso una insicencia?» | explicaba Incidencias | cuántas hay pendientes y en atención |
| «¿Cuándo fue la última conexión del auxiliar?» | lista sin fecha | último ingreso de cada uno, en hora de Lima |
| «¿A qué hora salió X ayer?» (faltó) | «falta» | «falta, no vino, así que no tiene salida» |

Arreglos de paso: el generador copiaba «a|b» literal en 495 frases de entrenamiento; la auditoría
del asistente traía las 100 filas más recientes de todo (en la demo, cierres del día) y no las
correcciones; el último ingreso del personal se mostraba en UTC.

Medición con todos los bancos: intención 1357/1379 (antes 1347/1370), completa 1334/1379 (antes
1325/1370); las 9 frases salían bien **antes** de sumarlas al entrenamiento. Exámenes reservados:
mismo total (4 frases mejoran y 4 empeoran). pytest 716, ruff, mypy; 7 de 7 mutaciones
detectadas; comprobado en la demo con administrador, auxiliar y docente. Batería SQL y Playwright
no se corrieron (no hay cambios de SQL ni de interfaz).

### Segunda prueba (05-12-2026, tarde)

Commits `d344ff1` y `5c5986c`. Incidencias con quién la reportó y quién la atiende (y por aula, que
nunca encontraba nada: el aula llega como objeto); «¿qué auxiliar hizo un cambio?» con el resumen
por persona; con la ficha abierta, «de secundaria» ya no es sobre ese estudiante; porcentaje de
faltas, ausencias o tardanzas; «¿qué días no habrá clases?» de hoy al fin del año y «feriados en
diciembre» con el mes entero; justificaciones «activas» de hoy en adelante y «para el lunes» = el
próximo; «¿algún padre canceló su vínculo?» con revocadas y retiradas; «más de 4 faltas
seguidas» con las alertas de racha abiertas (solo rachas actuales). Bancos 1379/1401, usuaria
89/89; exámenes reservados, mismo total. pytest 731; 12/12 mutaciones; probado en la demo.

### Tercera prueba (05-12-2026, tarde)

Commits `3ead426`, `df22430` y `9f41714`. El botón de las rachas llevaba a `/alertas` (no existe →
Inicio): ahora a `/asistencia/alertas?tipo=RACHA_FALTAS` (la bandeja acepta `?tipo=`) y una prueba
compara las 34 rutas del asistente con `App.tsx`. «¿A qué estudiante reportó Rosa María?» (tomaba
«María» por una estudiante) responde las incidencias de esa persona con los estudiantes; porcentaje
sin periodo = el año; «quiero registrar manualmente a X» explica la pantalla; «¿algún estudiante
necesita corregir su asistencia?» = casos en revisión. Usuaria 97/97, bancos 1388/1409 sin
empeorar ninguna; pytest 743, Vitest 685 (una de cinco corridas tuvo un fallo intermitente que no
se guardó; las otras cuatro, en verde), lint, tipos y build; 8/8 mutaciones.

## Facilidad de uso (06-12-2026, N-245)

Pedido de la responsable: el sistema debe ser intuitivo para docentes mayores. El aula se elige
con botones (una fila por grado) en las 11 listas que filtran por aula; descripciones sin jerga
y sin códigos internos («Compensar lote» → «Deshacer importación»); botones de al menos 44 px;
la lista vacía ofrece «Quitar filtros»; «ID» → «N.º de carnet» en pantallas, ayuda y Excel.
Verificado: Vitest 712, pytest 744, bancos del asistente 1388/1409 sin cambio, lint, tipos,
build, mutaciones detectadas (3/3) y **Playwright 89/89** con pila recién creada.

## El asistente aprende la configuración (07-12-2026)

Pedido de la responsable: que el asistente explique el calendario, los horarios, las excepciones,
los bloqueos y habilitaciones, los años y aulas y el resto de la configuración.
- Ayuda: 30 preguntas frecuentes nuevas en 9 capítulos (feriado, vacaciones, sábado de
  recuperación, interrupción por lluvia, simulacro, sección nueva, tolerancia, cierre
  automático…). El asistente responde con la que corresponde a la duda (`pregunta_frecuente`).
- Corregido de paso: el recuadro «Quién modifica qué» y la ayuda decían que el auxiliar crea
  bloqueos; la base solo lo permite al administrador (`api.bloqueo_crear`).
- Bancos de configuración escritos por agentes que no vieron la ayuda: 87 + 120 de práctica
  (`frases_config_desarrollo*.json`, entran al entrenamiento) y 43 reservadas
  (`frases_config_examen.json`, solo para medir). En las reservadas: duda de uso 32 → 40/43,
  pantalla correcta 15 → 29/43. El segundo lote, antes de entrenar con él, ya daba 74 % de
  pantalla correcta (el primero, 48 %).
- Modelo de pantallas con `class_weight="balanced"` (las 200 frases de configuración lo inclinaban
  hacia esas pantallas). Bancos anteriores: intención 1388/1409 sin cambio; pantalla correcta en
  el examen de ayuda 88 → 86/124 y en la escritura sucia 62 → 65/75. pytest 750.

## Fallos hallados al preparar el informe de la IA (10-12-2026)

Al escribir el informe para estudiar la IA se probaron 33 preguntas en la demo de la nube y
aparecieron cinco fallos, todos corregidos:
- «¿Cómo justifico una falta?» (botón frecuente) llevaba a «Asistencia de mi hijo»: los
  capítulos de la familia solo se eligen si la frase habla de su hijo, su familia o sus avisos.
- «¿y en 2B?» no continuaba la pregunta anterior (el «¿» inicial lo impedía).
- «en 1A el 4 de diciembre» perdía el aula (la «a» seguida de un artículo se leía como
  preposición; ahora solo si no está pegada al número ni lleva ordinal).
- «faltas de Kevin Ramírez» sin nadie parecido respondía por toda la secundaria: ahora dice que
  no lo encontró y ofrece buscar en «Estudiantes». La docente que pregunta quiénes faltan juntos
  sabe que eso solo lo ven la dirección y el auxiliar (antes, «Sin patrones»).
- **F14, también en producción:** la frase de la alerta decía «Con su ritmo habitual» aunque la
  cifra fuera la del ritmo del aula. Migración `20261211100000` (solo en esta rama): la frase
  nombra la comparación de la cifra y la otra va entre paréntesis. Para producción hace falta un
  PR propio desde `main`.

Verificado: pytest 785, ruff, mypy, bancos del asistente sin cambio (1635/1659 en todos los
bancos), 2474 pgTAP en 91 archivos + lint SQL + concurrencia; mutaciones 7/7 (asistente) y 1/1
(SQL). Tras publicar: `db push` de la migración **solo** en la demo y «Recalcular ahora» para que
las alertas abiertas tomen la frase nueva.

## Revisión completa del código (11 y 12-12-2026)

Revisión de solo lectura de toda la rama (`5581ad0`), por áreas. Sin fugas graves entre roles ni
entre familias; los defectos hallados son de corrección. Primeras cuatro correcciones:

- **Relación diaria, también en producción:** el docente recibía la salida del estudiante (hora,
  tipo y motivo escrito). Migración `20261212100000` (solo en esta rama): «salida» va en null para
  quien no es administrador ni auxiliar (Base §5, N-58, N-95). Para producción hace falta un PR
  propio desde `main`.
- **Escáner sin conexión:** la cola solo se enviaba con «Escáner» abierto; ahora la envía el marco
  desde cualquier pantalla, avisa de lo pendiente y pregunta antes de cerrar sesión. Una lectura
  rechazada al enviarla ya no se borra: queda anotada con su motivo hasta reintentarla o descartarla.
- **Cambio de contraseña:** `/restablecer` y `/activar` solo muestran el formulario si en esa
  pestaña se canjeó un enlace; antes bastaba una sesión abierta.

Verificado: 2476 pgTAP en 91 archivos + lint SQL + concurrencia, Vitest 727, lint, formato, tipos
y build; mutaciones 4/4 (frontend) y 1/1 (SQL). pytest sin cambios (785 antes de estas
correcciones; el backend no se tocó). Playwright no se corrió. Tras publicar: `db push` de la
migración **solo** en la demo. La ayuda del escáner y el mapa del código no se actualizaron.

### Segundo grupo: el asistente (12-12-2026)

Cuatro correcciones, solo en el backend (sin migraciones ni cambios de frontend):

- **Cifras de un estudiante por semana o rango:** «¿cuántas faltas tiene Ana esta semana?» daba el
  total del mes con el rótulo de la semana. Ahora, si el periodo no es un mes entero ni el año, se
  cuentan los días del periodo; sin fecha responde por el mes y lo dice. De paso, «¿qué días faltó
  este año?» y «última falta» ya no piden meses anteriores al inicio del año escolar, y comparar
  dos semanas del mismo mes ya no da «igual».
- **«¿Quién corrigió?»:** revisaba solo las 100 filas más recientes de la auditoría. Ahora pide
  las páginas siguientes (tope de 1000) y avisa si quedan cambios sin revisar. Al auxiliar, que
  solo ve sus propios cambios, ya no se le dice «nadie corrigió».
- **Docente en un aula que no es su tutoría:** al preguntar por alertas, patrones, riesgo o
  apoderados de un aula donde solo dicta, se le explica que de esa aula ve solo la asistencia de
  hoy (antes: «no hay alertas»).
- **Preguntas por grado:** alertas, patrones, rachas y justificaciones se consultan aula por aula
  del grado (las consultas de la base no aceptan el grado y la lista llegaba cortada o con cifras
  de toda la secundaria); los estudiantes fuera se filtran por grado.

Verificado: ruff, formato, mypy y pytest 797 (785 antes); mutaciones 12/12. Los modelos y los
bancos de frases no cambian (no se tocó el intérprete). No se probó en la demo en el navegador.
Queda sin corregir del asistente: fechas con guiones («03-12-2026») tapadas como documento y
frases confirmadas con «Está bien» guardadas sin su contexto (hallazgos 19 y 20).

### Tercer grupo: la importación (12-12-2026)

- **Sesión antes del PDF:** `POST /importaciones/vista-previa` y `POST /importaciones` consultan
  primero `mi_cuenta` (sesión válida y rol de administrador o auxiliar) y solo después abren el
  archivo. Antes bastaba un texto con forma de token para hacer leer el PDF.
- **Tope de lo descomprimido:** el lector no deja que un PDF ocupe más de 32 MiB al abrirlo
  (`MAX_DESCOMPRIMIDO`); un PDF de 255 KiB preparado a propósito llegaba a más de 600 MiB (el
  servidor gratuito tiene 512 MB). Se hace cambiando el `zlib` que usa pdfminer por uno con tope;
  los filtros LZW, RunLength y CCITT se rechazan (las nóminas reales solo usan Flate y DCT y
  ocupan menos de 5 MiB). Si se actualiza pdfminer, las pruebas «bomba» avisan si deja de pasar
  por ahí.

Verificado: ruff, formato, mypy, pytest 806; mutaciones 9/9; las cinco nóminas reales se leen
igual que antes (solo se contó cuántas). Sin migraciones. No probado en el navegador.

### Cuarto grupo: operaciones que daban error interno (12-12-2026)

Migración **`20261213100000_operaciones_que_fallaban.sql`** (solo en esta rama):

- **Limpiar año** (`api.anio_limpiar`) fallaba siempre con un año real. Ahora marca el año
  primero y borra en el orden de las referencias (estados → regularizaciones; hechos →
  autorizaciones de movimiento). El disparador del historial de incidencias deja borrar solo
  cuando el año de la incidencia ya está marcado como limpiado; a mano sigue prohibido.
- **Eliminar un horario especial ya usado** (`api.horario_excepcion_eliminar`): responde 409
  `excepcion_en_uso` con un mensaje claro (antes, 502). No cambia qué se puede eliminar.
- **Deshacer importación** con un ingreso anulado: `app.dependencias_asignacion` informa
  `ingresos_anulados` y bloquea el lote (antes pasaba la revisión y fallaba al borrar). La
  pantalla lo muestra como «registro de asistencia anulado».

Verificado: batería SQL completa (2489 pgTAP en 91 archivos, lint, concurrencia), pytest 806,
Vitest 729, lint, formato, tipos y build; mutaciones SQL 4/4 (cada una reproduce el fallo
original). Tras publicar: `db push` **solo** en la demo (junto con la `20261212100000`).
Playwright no se corrió.

### Quinto grupo: datos del filtro anterior (12-12-2026)

`useConsulta` entregaba los datos de la clave anterior mientras cargaba la nueva y los dejaba
puestos si esa carga fallaba. En «Cerrar el mes» se podía confirmar la lista de un alcance y
enviar el cierre de otro. El hook tiene ahora la opción `soloDeEstaClave` (no entrega datos de
otra clave; recargar la misma sí conserva lo que había) y la usan Cerrar el mes, Cerrar el día,
Registro manual, Sin salida registrada, Corregir el día, Reporte mensual y las fichas del
estudiante y del personal. Las listas con páginas no cambian. «Salidas y regresos» queda igual:
su clave incluye un contador de recarga y la opción la dejaría en blanco tras cada acción.

Verificado: lint, formato, tipos, build y Vitest 734 (729 antes); mutaciones 4/4. Solo frontend.
Playwright no se corrió ni se probó en el navegador.

### Sexto grupo: días sin cerrar y casos de salida automática (12-12-2026)

Las faltas nacen al cerrar el día. Antes del cierre, el porcentaje de asistencia solo cuenta a
quienes llegaron: Inicio mostraba «Asistencia de hoy 100,0 %» con gente sin registrar y
Estadísticas daba periodos inflados cuando quedaban días sin cerrar. La fórmula no cambia:
`api.estadisticas` informa ahora `dias_sin_cerrar` (migración `20261214100000`: días del
periodo, hasta hoy, con ingresos en un aula sin cierre vigente) y las pantallas lo dicen. Inicio
muestra «llegaron N de M» mientras el día no esté cerrado; Estadísticas y el asistente avisan
de que el porcentaje puede bajar.

Los casos «Salida automática incierta» aparecían solo con el título y el estudiante. Ahora
dicen el día y el motivo que la base ya guardaba.

Verificado: batería SQL completa (lint, 2494 pgTAP en 91 archivos, concurrencia), pytest 807,
ruff, mypy, Vitest 737, lint, tipos y build; mutaciones SQL 4/4, backend 1/1, frontend 4/4.
Playwright no se corrió ni se probó en el navegador. Pendiente: `db push` de `20261214100000`
solo en la demo (102 de 102).

### Séptimo grupo: la IA para la defensa (12-12-2026)

- **El cálculo cortado por tiempo deja registro** (migración `20261215100000`):
  `app.alertas_ejecutar` atrapaba los fallos con `when others`, que no incluye el corte por
  tiempo; con muchos estudiantes el cálculo se perdía sin ejecución fallida ni aviso. Ahora
  queda como FALLO («El cálculo se cortó porque superó el tiempo permitido.») y avisa al
  administrador. La tarea nocturna tiene su propio plazo de 20 minutos (`set statement_timeout`
  dentro de la orden de `pg_cron`; comprobado en la base de pruebas que `pg_cron` lo respeta).
  «Recalcular ahora» conserva el plazo de la API (8 s): en la demo grande sigue sin alcanzar,
  pero ahora lo dice.
- **Un recálculo fallido se mostraba en verde** en la bandeja de alertas: ahora es un error.
- **AUC del modelo de riesgo:** el script informa también el AUC de ordenar solo por el número
  de faltas (`f40` 0,797 frente a 0,799 del modelo). Detalle en `F19-prediccion.md`. Los
  umbrales por defecto del script pasan a 0,4 y 0,2, los del modelo guardado; repetir el
  entrenamiento reproduce el archivo.

Sin cambio de código, para saber responder (la regla de las alertas es una decisión del
producto y no se tocó):

- La alerta por tasas (F14) pide que la subida sea difícil de explicar por azar (umbral 0,02).
  En la práctica eso se cumple casi siempre con **3 faltas en los últimos 10 días** cuando el
  ritmo de referencia es de hasta un 6 % de faltas, y basta cumplirlo frente al aula. Es
  correcto decir que es una regla estadística; no conviene presentarla como más fina que eso.
- «Pasaría por azar 1 vez de cada N» vale para una ventana. Como el cálculo corre cada día,
  a lo largo de un año un estudiante sin ningún cambio real tiene alrededor de un 9 % de
  probabilidad de recibir alguna alerta (con p = 0,03).

Verificado: batería SQL completa (lint, 2502 pgTAP en 91 archivos, concurrencia), pytest 807,
ruff, mypy, Vitest 738, lint, tipos y build; mutaciones: SQL 1/1 (con la función anterior la
prueba nueva falla), frontend 1/1. Playwright no se corrió. Pendiente: `db push` solo en la demo
de `20261214100000` y `20261215100000` (103 de 103). **La tesis cita «0,80 frente a 0,72»:
revisarlo en la sesión de tesis.**

### Octavo grupo: el escáner, segunda parte (12-12-2026)

Tres caminos por los que todavía se podía perder o retener una lectura (solo frontend):

- **Guardar antes de enviar.** Con conexión, la lectura vivía solo en memoria hasta casi un
  minuto con «wifi sin internet»; recargar la pestaña la perdía. Ahora se guarda en el equipo
  antes del primer envío y sale al confirmarse o al rechazarla la API (`useEscaneo.ts`;
  `enVuelo` en `envioCola.ts` evita contarla como pendiente o enviarla dos veces).
- **Un rechazo solo es rechazo si lo dice la API.** Un 403 o 429 sin código (HTML de Cloudflare
  o Render) sacaba la lectura de la cola; ahora se conserva y se reintenta.
- **Una lectura con fallo no detiene a las demás.** Si la API responde 5xx con su código a una
  lectura, esa se queda y siguen las otras; las del mismo carnet esperan y al tercer fallo
  seguido se deja para el próximo intento. Sin red, con la API dormida o con la sesión vencida
  se detiene como antes.

De paso: leer otra vez un carnet que ya espera muestra su tarjeta en vez de dejar otra colgada;
una lectura vencida no impide guardar la de hoy; sin almacenamiento en el equipo, la tarjeta lo
dice (`encolar` devuelve `guardada`, `repetida` o `sin_guardar`).

Verificado: lint, formato, tipos, build y Vitest 747 (738 antes); mutaciones 11/11. Playwright
no se corrió ni se probó en un celular: **probar el escáner en la demo antes del 21-12** (leer
con red, leer sin red y volver, recargar a mitad de una lectura).

### Noveno grupo: cambio de aula con fecha pasada (12-12-2026)

El hallazgo salió de leer el código; primero se reprodujo en la base de pruebas. Un estudiante
de 1.º A con ingresos los días 5 y 6 pasa a 1.º B «desde el día 5», informado tarde:

- los dos días seguían con el aula anterior: en el reporte de 1.º A salían «Trasladado» (sin la
  marca) y en el de 1.º B en blanco; las estadísticas los contaban en 1.º A;
- el cierre mensual de 1.º B quedaba en «sin clasificar» por esos días **sin forma de
  resolverlo**: regularizar el día tampoco lo movía, porque el estado copiaba el aula del ingreso.

Causas: `app.recalcular_estado_diario` prefería el aula del ingreso a la de la asignación, y el
disparador de asignaciones recalculaba al acortar la anterior (antes de existir la nueva) y no
al crearla. Migración **`20261216100000`**:

- el día lleva el aula de la asignación vigente en esa fecha (N-30: en el aula nueva desde la
  fecha del cambio); el aula del ingreso solo se usa si ya no hay asignación (retiro con fecha
  pasada, invariante 8);
- el disparador también recalcula, al **crear** una asignación, los días que ya tienen estado
  (cambio de aula e incorporación). No se inventan presencias ni faltas (RF-EST-08, N-16): los
  días sin registros siguen «sin clasificar» y los resuelve el auxiliar (N-61);
- el ingreso conserva el aula y el horario con que se registró;
- los días que ya estaban mal se recalculan en la migración, solo en meses abiertos, y queda
  en la auditoría (`estado_diario.recalcular_aula_vigente`, con su frase en la interfaz).

Verificado: pgTAP 91 nueva (21; 11 fallaban antes de la migración), batería completa **2523
pgTAP en 92 archivos**, lint SQL y concurrencia; lint, formato, tipos, build y Vitest 747;
mutaciones SQL 4/4; el recálculo de días ya guardados se comprobó a mano en la base de pruebas
(2 días). No se probó en el navegador. También pasa en producción: va con los arreglos de base
de los grupos 1, 4, 6 y 7 en un PR a `main` después del 21-12.

### Décimo grupo: escáner, asistente, riesgo e intentos de las familias (15-12-2026)

Hallazgos sin decisión pendiente de la usuaria, más los posibles fallos que vieron los agentes al
poner al día el mapa del código (P1 a P4), todos comprobados antes en el código:

- **Escáner (P2, P3):** una lectura rechazada guarda el código de la API; las rechazadas por la
  hora del equipo (`hora_no_creible`) ya no ofrecen «Reintentar» (reintentaban con la misma hora
  y podían dejar una tardanza que no fue): se descartan y se remiten a Registro manual. Un rechazo
  en el primer envío con red también queda en «Lecturas rechazadas». La ayuda del escáner lo explica.
- **Nueva contraseña (P4):** si la contraseña se guardó pero falla el ingreso, la página lo dice
  («Tu contraseña ya se guardó. Ingresa con ella.»), también al recargar.
- **Asistente (19, 12, 23, 24):** fechas con año en cualquier forma (`08-11-2026`, `08.11.2026`,
  `2026-11-08`) y aviso si caen fuera del año escolar; el docente recibe el mismo texto exista o
  no el nombre en otra aula; «vinieron y faltaron» cuadra con el total (la pendiente cuenta como
  vino); como máximo 4 consultas a la base a la vez por pregunta y aviso si la base está saturada.
- **Riesgo (43), migración `20261217100000`:** «faltas del resto del aula» solo con quienes siguen
  en el aula (también en Python; el modelo no cambia porque el simulador no tiene retiros).
- **Familias (10), migración `20261217100100`:** candado por conexión (registro) y por cuenta
  (vínculo) antes de contar los fallidos; prueba de concurrencia nueva.
- **pgTAP 91 (P1)** ya no falla en enero ni febrero (comprobado simulando la fecha). Las pgTAP 29
  y 32 tienen el mismo problema en enero (sin corregir).

Verificado: batería SQL **2531 pgTAP en 93 archivos**, lint y concurrencia 17/17; pytest 855,
ruff, mypy; Vitest 755, lint, formato, tipos y build; bancos del asistente sin cambio (1635/1659);
mutaciones 9/9 frontend, 14/14 asistente, SQL 2/2 y Python 1/1. Playwright no se corrió; no se
probó en el navegador. Las dos migraciones pasan también en producción (PR a `main` después del
21-12).

### Undécimo grupo: decisiones de la responsable sobre la revisión (15-12-2026)

Con las decisiones N-246 a N-248 (Base v2.77). Migraciones `20261218100000` a `20261218100300`,
`20261218200000`, `20261218300000` y `20261218300100`:

- **Salida manual (33):** sin horas futuras ni anteriores a la llegada (pgTAP 93).
- **Día sin clases (34):** no se declara si marcó un tercio del aula o más; las estadísticas, el
  ranking, la familia y la ficha no cuentan días no lectivos (pgTAP 94).
- **Horario especial con ingresos (36):** caso «horario especial con ingresos» con los afectados, sin
  reclasificar (pgTAP 95).
- **Anular asignación docente (9):** botón «Anular» en «Docentes y sus aulas» (pgTAP 96).
- **Alertas (42, 45):** la racha revisada vuelve a avisar cada día que crece; riesgo y alertas abiertas
  con el aula vigente; la bandeja oculta las revisadas de más de 30 días (siguen en la ficha) (pgTAP 97
  y 98).
- **Calendario en vacaciones (37):** muestra el último mes del año escolar.
- **Asistente (20, 22):** solo «Corregir» enseña (3 palabras o más); la frase guardada tapa correos,
  números de 7 cifras y nombres del personal y apoderados (pgTAP 99).
- Las pgTAP 29 y 32 ya no fallan en enero.

Verificado: batería SQL **2669 pgTAP en 100 archivos**, lint y concurrencia 17/17; pytest 878, ruff,
mypy; Vitest 760, lint, formato, tipos y build; bancos del asistente sin cambio (1635/1659);
mutaciones SQL 23/23, frontend 5/5, Python 5/5. No se probó en el navegador. Quedan sin corregir: las
pgTAP 25 y 31 fallan del 01-01 al 28-02 (año del 02-01), la 98 el 01-01; con el año ya cerrado la
familia no ve su calendario; la ayuda de alertas no menciona la racha que crece ni los 30 días.

### Duodécimo grupo: hallazgos menores (15-12-2026)

- **Marco:** límite de error con «Algo salió mal al mostrar esta pantalla.», «Volver a intentar» e
  «Ir a Inicio» (antes, página en blanco).
- **Pantallas:** reintentar «Emitir» carnets tras una emisión incierta; tarjeta del carnet que ya
  espera en la cola; «Registros por revisar» al cerrar el último caso de una página; releer el mismo
  PDF en Importar nómina; incidencias con los marcados de la fecha elegida; textos y claves.
- **Ayuda de alertas:** la racha que crece y las revisadas de más de 30 días (reexportada al asistente).
- **Importación:** un PDF raro da 422 y no 500; tope de 5 MiB antes de recibir el archivo (413) y sin
  temporal en disco.
- **Asistente:** los rangos de fechas leen el año escrito.
- **Base:** el aviso de almacenamiento solo llega a administradores vigentes (migración
  `20261219100000`, pgTAP 100); las pgTAP 25, 31 y 98 ya no fallan en enero.
- `react-router` 8.5.1 (`npm audit` sin vulnerabilidades).

Verificado: batería SQL **2676 pgTAP en 101 archivos**, lint y concurrencia 17/17; pytest 902; Vitest
778, lint, formato, tipos y build; bancos sin cambio; **Playwright 89/89**; mutaciones 11/11 frontend,
14/14 backend y 2/2 SQL. Quedan de la revisión, por decidir: lo que no borra «Limpiar año»
(avisos internos, operaciones idempotentes, predicciones), la exportación verificada que atestigua
el cliente, la protección de `nube_vaciar.sh`/`nube_sembrar.sh` cuando exista el proyecto del
colegio, el reintento de la exportación del año (409), y los cortes de 8 s de la demo grande.
