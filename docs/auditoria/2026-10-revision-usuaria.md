# Revisión de la usuaria — cambios, ideas y dudas (24-10-2026)

- **Origen:** observaciones de la usuaria al usar el sistema (21 puntos y el caso de la IA).
- **Estado:** decisiones de la usuaria registradas el 24-10-2026 (sección «Decisiones», al
  final). **Nada está implementado.** Cada decisión se registrará en la Base (N-xx) al empezar
  la fase que la implemente.
- **Relación:** se decide junto con la [revisión integral](2026-10-revision-integral.md)
  (R1 a R7), porque varios puntos tocan las mismas piezas.
- **Cómo leerlo:** para cada punto, *qué pides*, *qué hace hoy* (comprobado en el código),
  *opinión y recomendación* (sincera, con dificultades), *dificultad* (baja, media, alta),
  *impacto* (capas que toca) y *preguntas*. Al final, una tabla resumen y un orden sugerido.

Dificultad: **baja** = solo interfaz o un ajuste pequeño; **media** = interfaz + API o una
migración; **alta** = varias capas, reglas nuevas en la Base o riesgo de romper algo usado.

---

## U1 · Invitaciones del personal: correo equivocado, cancelar y reenviar

**Qué pides.** Poder corregir un correo mal escrito, cancelar una invitación enviada a la
persona equivocada y volver a enviar el enlace si venció.

**Qué hace hoy.** Invitar crea la cuenta y envía el enlace; la lista muestra «Invitación
pendiente». **No hay** cancelar, reenviar ni cambiar el correo. Sí se puede **desactivar** la
cuenta (Personal → estado). En local el enlace vence a la **hora** (`otp_expiry = 3600`); en la
nube depende de *Authentication → Email → Email OTP Expiration* (hay que mirarlo).

**Opinión.** Tienes razón: es un hueco real. Si el enlace llega a otra persona y lo activa,
esa persona entra **con los roles que asignaste**. Hoy la defensa es desactivarla a tiempo.
Recomiendo dos acciones, **solo mientras la invitación está pendiente** (nadie activó la
cuenta):

1. **Reenviar invitación:** manda un enlace nuevo al mismo correo.
2. **Cancelar invitación:** borra la cuenta pendiente (y su usuario de Auth), con motivo y
   auditoría. Si el correo estaba mal, se cancela y se invita de nuevo con el correcto.

**No recomiendo «editar el correo»** de una invitación: implica cambiar el correo en Auth, con
sus propias confirmaciones, y es fácil dejar cosas a medias. «Cancelar y volver a invitar» da
el mismo resultado de forma segura. «Olvidé mi contraseña» puede servir como reenvío, pero hay
que comprobar cómo se comporta con una cuenta nunca activada; no lo daría por hecho.

Además, conviene que el enlace dure **24 horas** en la nube (el personal no siempre revisa el
correo enseguida).

- **Dificultad:** media (RPC nuevas, la API usa la clave secreta para Auth, botones).
- **Impacto:** migración, backend (Auth: crear y eliminar usuario), interfaz de Personal.
- **Preguntas:** ¿cancelar y reenviar solo para el administrador (como invitar)? ¿24 horas te
  parece bien?

## U2 · Ficha del personal con su actividad y su auditoría

**Qué pides.** Al tocar a una persona del personal, ver su información, su actividad y los
cambios que hizo, sin ir a menús separados. Y, opcional, «Personal» desplegable en el menú
con «Actividad» para comparar.

**Qué hace hoy.** Personal es una lista con diálogos (datos, roles, estado). Actividad y
Auditoría son pantallas aparte; la auditoría **no** se puede filtrar por persona (la RPC no
tiene ese filtro).

**Opinión.** Muy buena idea: así se usa en sistemas reales («ficha del usuario»). Propongo
una **ficha del personal** con pestañas: *Datos y roles*, *Aulas* (si es docente, ver U5),
*Actividad* (sesiones e ingresos) y *Cambios que hizo* (su auditoría, en lenguaje claro, ver
U4). El menú desplegable es posible, pero lo dejaría para cuando definamos el menú completo
(ver U3); no lo veo necesario si la ficha existe.

- **Dificultad:** media (página nueva; la auditoría necesita un filtro por persona: migración
  con una función nueva).
- **Impacto:** migración, API, interfaz. Depende de U4 para que la auditoría se entienda.

## U3 · Personal separado por docentes, auxiliares y administradores

**Qué pides.** Distinguir fácilmente cada grupo; hoy las cajas de Inicio llevan a una lista
mezclada.

**Qué hace hoy.** `personal_listar` filtra por texto y estado, **no por rol**. Las cajas de
Inicio «Docentes registrados» y «Auxiliares registrados» abren la lista completa.

**Opinión.** Sí, y es sencillo. Recomiendo **filtros por rol** arriba de la lista (Todos,
Docentes, Auxiliares, Administradores) y que las cajas de Inicio abran la lista ya filtrada.
Una persona con dos roles aparece en ambos filtros (por eso son filtros y no pestañas
separadas «duras»). Mostraría el rol con una insignia de color en cada fila.

- **Dificultad:** baja-media (un parámetro nuevo en la RPC + interfaz).
- **Impacto:** migración pequeña, API, interfaz.

## U4 · Auditoría y actividad comprensibles

**Qué pides.** Que un director entienda la auditoría: hoy dice `sesion.inicio`, el detalle
muestra código, `request_id`, «antes/después» en JSON; las cuentas aparecen mezcladas y quién
lo hizo se ve en gris.

**Qué hace hoy.** Muestra el código de la acción (hay **83** distintos), el actor en gris, y
el detalle técnico en bruto. Filtros: fechas y «acción empieza con».

**Opinión.** Totalmente de acuerdo; hoy es una pantalla para técnicos. Recomiendo:

- **Traducir cada acción** a una frase («Inició sesión», «Registró el ingreso de…»,
  «Aprobó la solicitud de…»), agrupadas por tema con un ícono y color.
- **Quién lo hizo** en primer plano (nombre en negrita), luego **qué** y **cuándo**.
- El detalle como **lista de cambios** («Clasificación: Falta → Justificada») y los datos
  técnicos (`request_id`, JSON) **plegados** bajo «Datos técnicos», para el CIST.
- Filtros por **persona**, por **tema** (asistencia, personal, familias…) y por fechas.
- Separar *Actividad* (cuándo entró cada uno) de *Auditoría* (qué cambió), o unirlas en la
  ficha de U2.

Lo laborioso es el diccionario de 83 acciones y dar forma al «antes/después» de cada una; no
es difícil, pero es trabajo minucioso.

- **Dificultad:** media (sobre todo interfaz; el filtro por persona es el mismo de U2).
- **Impacto:** migración (filtro), API, interfaz.

## U5 · Asignaciones docentes dentro del docente, varias aulas y fechas dd/mm/aaaa

**Qué pides.** (a) Desde la ficha del docente, «Nueva asignación». (b) Elegir varias aulas de
una vez. (c) Las fechas aparecen como mm/dd/aaaa.

**Qué hace hoy.** (a) Asignaciones es una pantalla aparte. (b) Una asignación = un aula; hay
que repetir. (c) Hay **44 campos de fecha** que usan el selector nativo del navegador, que
muestra el formato **según el idioma del navegador o del sistema**: en un navegador en inglés
sale mm/dd/aaaa; en uno en español, dd/mm/aaaa. Por eso a ti te sale así y a otros quizá no.

**Opinión.**
- (a) Sí, encaja con U2 (pestaña *Aulas* de la ficha del docente).
- (b) Sí: elegir varias aulas con casillas, agrupadas por grado, y crear una asignación por
  aula en una sola operación (todas o ninguna).
- (c) Importante y **recomiendo hacerlo para todo el sistema**: un **campo de fecha propio**
  que siempre muestre dd/mm/aaaa, con calendario en español y semana desde el lunes. No se
  puede forzar el formato del selector nativo. Son 44 lugares, pero el cambio es mecánico
  (un componente reutilizable).

- **Dificultad:** (a) baja con U2; (b) media (RPC que acepte varias aulas); (c) media (un
  componente y reemplazarlo en 44 sitios, con sus pruebas).
- **Impacto:** migración (b), API (b), interfaz.

## U6 · Solicitudes de apoderados: avisar y filtrar por grado y sección

**Qué pides.** Que se avise cuando hay solicitudes pendientes («¿con IA?») y filtrar por grado
y sección para repartirse el trabajo.

**Qué hace hoy.** Ya hay un **contador en el menú** con las pendientes (N-125). Filtros:
estado y búsqueda; **no** por grado ni sección.

**Opinión.**
- **Aviso:** el contador ya existe. Se puede **además** mostrar en la campana de Avisos
  («Hay 4 solicitudes de apoderados pendientes»), una vez al día o al llegar una nueva. **No
  hace falta IA** para esto: es un conteo. Usar IA aquí sería forzarla y no sumaría al
  proyecto; mejor guardarla para donde aporta (ver el caso IA).
- **Filtro por grado y sección:** sí, útil y sencillo. Se filtra por el aula **con la que
  coincidió la solicitud**.

- **Dificultad:** baja-media (parámetros nuevos en la RPC + interfaz; el aviso en la campana,
  media).
- **Impacto:** migración, API, interfaz. Revisa N-125 si se agrega la campana.

## U7 · Botón de WhatsApp para escribir al apoderado

**Qué pides.** En la ficha del estudiante, junto a cada apoderado, un botón que abra WhatsApp
con el chat de ese padre; escribe una persona, no un bot.

**Qué hace hoy.** La ficha ya muestra los apoderados con su **celular** al administrador y al
auxiliar.

**Opinión.** Buena idea, **barata y factible**: es un enlace `https://wa.me/51<celular>`, sin
API de pago ni bot (no contradice la Base §12.2, que excluía WhatsApp **automático** por
costo). Cuidados que recomiendo:

- Se escribe **desde el WhatsApp de quien toca el botón**: si es un celular personal, el
  apoderado verá ese número. Lo ideal es un **celular institucional** para auxiliares.
- El **aviso de privacidad** (todavía borrador, N-115) debe decir que la institución puede
  contactar por WhatsApp al celular registrado.
- Solo para quienes ya ven el celular (administrador y auxiliar), y solo con vínculo
  **aprobado**.
- El sistema no ve ni guarda el mensaje. Puede registrar en la auditoría «abrió WhatsApp con
  el apoderado de…», si lo quieres.
- Opcional: un texto inicial («Buenos días, le escribimos de la I. E. Alfonso Ugarte sobre
  {nombre}…») que la persona edita antes de enviar.

- **Dificultad:** baja.
- **Impacto:** interfaz; texto del aviso de privacidad; decisión nueva en la Base.
- **Preguntas:** ¿también los docentes (por ejemplo, el tutor)? ¿Con texto inicial?

## U8 · Solicitudes de apoderados con cajas de conteo

**Qué pides.** Cajas con aprobados, pendientes y revocados que, al tocarlas, filtren.

**Opinión.** Sí, coherente con Inicio y sencillo. Sumaría también «Rechazados» (y quizá
«Retirados» dentro de «Otros»). La RPC ya devuelve el total de pendientes; hay que agregar los
demás conteos.

- **Dificultad:** baja.
- **Impacto:** migración pequeña (conteos), API, interfaz.

## U9 · ¿Cuánto vale una tardanza?

**Qué preguntas.** Si 3 tardanzas equivalen a una falta, cuánto vale una tardanza y una
tardanza justificada.

**Qué hace hoy (RF-REP-06, decidido en la Base).** `% asistencia = (puntuales + T + U) /
(puntuales + T + U + F)`; J queda fuera. Es decir: **una tardanza cuenta como asistencia
completa** (la persona vino), igual la tardanza justificada (U). La F resta. La J no cuenta
ni a favor ni en contra.

**Opinión.** El cálculo actual es el correcto para **asistencia**: llegar tarde es estar
presente, y así funciona el registro oficial (SIAGIE tampoco convierte tardanzas en faltas).
La regla «3 tardanzas = 1 falta» existe en algunos **reglamentos internos** como medida de
**disciplina o puntualidad**, no de asistencia.

**Recomiendo no cambiar el porcentaje de asistencia** (afectaría reportes ya cerrados y lo
que ve la familia) y, si la institución lo usa, **agregar un indicador aparte de
puntualidad** (por ejemplo, «% puntualidad = puntuales / días asistidos» o «faltas
equivalentes por tardanzas» según su reglamento). **Primero hay que preguntar a la
institución** si su reglamento interno tiene esa regla; no la inventaría.

- **Dificultad:** baja (indicador nuevo) si se decide; **alta** si se quisiera cambiar el
  porcentaje oficial (no lo recomiendo).
- **Preguntas:** ¿el reglamento interno de la I. E. convierte tardanzas en faltas?

## U10 · Relación diaria en Excel con hojas por clasificación

**Qué pides.** Exportar a Excel con hojas en este orden: Puntual, Falta, Tardanza, Sin
ingreso registrado; ordenado por grado, sección (1.º A… 5.º C) y apellidos.

**Qué hace hoy.** Exporta un **CSV** de una sola hoja.

**Opinión.** Sí, factible: el backend ya genera Excel para el reporte mensual (texto, sin
fórmulas, `no-store`). El orden por grado, sección y apellidos es directo.

Un detalle a decidir: además de esas cuatro, un día puede tener **Justificada (J)**,
**Tardanza justificada (U)** y **pendiente de puntualidad**. Para no perder a nadie,
recomiendo: Puntual · Falta · Tardanza · Sin ingreso registrado · **Otros** (J, U,
pendiente), o meter U con Tardanza y J con Falta, marcadas.

- **Dificultad:** baja-media (endpoint de Excel nuevo + botón).
- **Impacto:** API, interfaz.
- **Preguntas:** ¿cómo quieres J, U y «pendiente»? ¿Conservamos también el CSV?

## U11 · ¿Qué son los «Casos en revisión»?

**Explicación.** No registra olvidos. Es una **bandeja de situaciones que el sistema no debe
decidir solo** y deja para que una persona las revise:

- **Incorporación retroactiva:** se agregó un estudiante con fecha pasada a un aula que ya
  tenía registros o cierres en esos días.
- **Suspensión retroactiva:** se registró una suspensión que cubre un día en que el estudiante
  sí asistió.
- **Cambio de calendario:** se volvió no lectivo (o lectivo) un día que ya tenía registros.
- **Salida automática incierta:** la tarea automática no pudo saber con certeza si el
  estudiante seguía dentro.
- **Conflicto de cierre.**

**Opinión.** Es importante que exista, pero hoy está «escondida». Recomiendo **mostrarla donde
se nota**: una caja en Inicio «Casos por revisar (N)» solo si hay alguno, un aviso en la
campana, y dentro de la ficha del estudiante sus casos abiertos. La pantalla puede quedarse
dentro de un grupo «Correcciones» del menú.

- **Dificultad:** baja-media.
- **Impacto:** interfaz (y quizá avisos internos).

## U12 · Suspensiones desde la ficha del estudiante

**Qué pides.** Botón «Suspender» en la ficha; si ya está suspendido, «Levantar suspensión»; y
una caja «Suspendidos» en Inicio que lleve a la lista y de ahí a cada ficha.

**Opinión.** De acuerdo: la acción nace del estudiante. Recomiendo: botón en la ficha (y
estado visible arriba: «Suspendido del 20/10 al 24/10»), la caja en Inicio con los vigentes, y
**conservar la lista** como destino de esa caja (sin entrada propia en el menú, si quieres
aligerarlo). Ojo con el término: hoy se **levanta** una suspensión (con motivo); no se borra,
para que quede la historia.

- **Dificultad:** baja-media (reutiliza los diálogos actuales).
- **Impacto:** interfaz (y un conteo en Inicio).

## U13 · Justificaciones desde el registro manual, la ficha e Inicio

**Qué pides.** Botón celeste «Justificación» en el registro manual; «Registrar justificación»
en la ficha; caja en Inicio «Justificaciones activas» con las 3-5 últimas y «Ver todas» con
filtros.

**Opinión.**
- **Ficha:** sí, claramente.
- **Registro manual:** posible como **atajo** que abre el mismo diálogo con el estudiante y la
  fecha ya puestos. Una advertencia: el registro manual es para **marcar la llegada de hoy**,
  y la justificación suele ser de días pasados y con documento. Lo pondría como acción
  secundaria («Más…»), no como un tercer botón grande al lado de Puntual y Tarde, para que nadie
  la toque por error al pasar lista.
- **Inicio:** sí, pero hay que precisar «activa». Hoy una justificación está **vigente** o
  **anulada**. Propongo «Últimas justificaciones registradas» y la lista con filtros por
  estado, fecha y aula.

- **Dificultad:** baja-media.
- **Impacto:** interfaz.

## U14 · ¿Qué es la «Corrección del día»?

**Explicación.** Es donde el administrador o el auxiliar **arreglan la asistencia de un día
concreto** de un estudiante, con motivo y fundamento (RF-COR-01 y 02):

- **Regularizar:** cambiar la clasificación (puntual, tarde, falta, justificada…), por
  ejemplo si se marcó falta y el estudiante sí vino.
- **Confirmar presencia** cuando vino pero no se registró la hora.
- **Anular un ingreso** registrado por error (por ejemplo, otro carnet).

**Opinión.** El nombre no ayuda. Recomiendo llamarla **«Corregir asistencia»** y abrirla
también **desde la ficha del estudiante** («Corregir un día») y desde la relación diaria (en
cada fila), con el estudiante y la fecha ya elegidos. Así casi nadie necesitará entrar por el
menú.

- **Dificultad:** baja-media.
- **Impacto:** interfaz.

## U15 · Cierre mensual

Sin cambios por ahora (decisión de la usuaria).

## U16 · Cierre del día: elegir aulas con casillas

**Qué pides.** En lugar del selector de alcance (secundaria, un grado, un aula), una lista de
aulas agrupada por grado con casillas: una por aula, «todas» y «todo el grado».

**Qué hace hoy.** Alcance: toda la secundaria, un grado o un aula, con vista previa.

**Opinión.** Mejora clara de uso. Hay que cambiar también el servidor: hoy cierra un alcance
a la vez; con casillas debe aceptar **una lista de aulas** y cerrarlas en una operación,
manteniendo la vista previa y la regla de no cerrar antes de la hora (cada aula se informa:
cerrada, ya cerrada o todavía no).

- **Dificultad:** media (RPC que acepte varias aulas + interfaz + pruebas de concurrencia).
- **Impacto:** migración, API, interfaz.

## U17 · Pendientes de salida

Sin cambios.

## U18 · Movimientos: reorganizar la pantalla (libertad para proponer)

**Qué hace hoy.** De arriba abajo: «Fuera ahora» (estudiantes con salida temporal), el panel
de **permanencias**, y recién después el **buscador** de estudiante con sus acciones.

**Propuesta.**
1. Arriba, lo más usado: **buscar estudiante** (grande, con foco inicial). Al elegirlo, su
   estado de hoy en una tarjeta («Dentro desde las 07:42», «Fuera temporalmente desde las
   10:15») y **solo los botones que aplican** a ese estado (salida anticipada, salida
   temporal, retorno, convertir en definitiva, reingreso, anular el último).
2. Debajo, dos pestañas: **Fuera ahora (N)**, con su contador y acceso directo a «Registrar
   retorno», y **Permanencias**.
3. La línea de tiempo del día del estudiante (ingreso, salidas, retornos) en la tarjeta.

Se diseñaría con la guía visual del proyecto y se probaría primero en el celular.

- **Dificultad:** media (solo interfaz, pero es una pantalla con muchas reglas: hay que
  conservar todas sus pruebas).

## U19 · Registro manual

Sin cambios (salvo el atajo opcional de U13).

## U20 · Escáner: cámara frontal o trasera y horarios a la vista

**Qué preguntas.** Si se puede elegir la cámara; a tu compañero se le abrió algo inesperado.

**Qué hace hoy.** Por defecto usa la **trasera** (`facingMode: environment`). Si el equipo
tiene más de una cámara, aparece un selector «Dispositivo» con los nombres técnicos que da el
navegador (en Android suelen ser «camera2 0, facing back»), que confunden.

**Causa probable de lo que vio el compañero (por lectura del código, 24-10-2026).**
`useCamarasDisponibles` (`frontend/src/features/asistencia/useCamara.ts`) arma la lista de
cámaras **una sola vez, al abrir la pantalla, antes de que el navegador conceda el permiso**,
y no la vuelve a leer después. Antes del permiso, los navegadores de celular no dan los
nombres: la lista muestra «Cámara 1», «Cámara 2», «Cámara 3» sin decir cuál es frontal o
trasera, y muchos celulares tienen **varias cámaras traseras** (gran angular, macro) que abren
una imagen extraña o sin foco. En iPhone, antes del permiso, las opciones pueden quedar con
identificadores vacíos. No se pudo reproducir sin un celular real, pero el código lo permite.

**Opinión.** Recomiendo cambiar el selector por un botón simple **«Cambiar cámara»** (trasera ↔
frontal, por `facingMode`, sin elegir lentes), con la trasera por defecto, volver a leer la
lista después del permiso si se conserva algún selector, y recordar la elección en ese equipo. **Mostrar los horarios** (apertura, entrada, tolerancia, límite del QR y salida) en
una franja arriba del escáner: sí, sencillo y útil, y puede resaltar en qué tramo estamos
(«Puntual hasta las 07:45»).

- **Dificultad:** baja.
- **Impacto:** interfaz.

## U21 · Incidencias en la campana de avisos

**Qué hace hoy.** Contador en el menú (N-93 decidió **no** usar la campana ni el correo).

**Opinión.** Dejarlo así hasta que las pruebes, como dices. Si luego se quiere en la campana,
hay que revisar N-93.

---

## IA · Detector de anomalías de asistencia

### Lo que te dijeron, con sinceridad

Tus compañeros **tienen razón en parte**: «3 tardanzas seguidas» o «2 faltas seguidas» son
**reglas fijas**, y eso no es IA. Si el detector solo hiciera eso, no se podría defender como
IA. **Pero eso no es lo que proponemos.** La diferencia está en **comparar a cada estudiante
consigo mismo y con su aula**, sin umbrales fijos:

- «Rosa faltaba 1 vez al mes; en las últimas dos semanas faltó 4»: es anómalo **para ella**.
- «Juan siempre llega puntual; esta semana llegó tarde 3 de 5 días»: un cambio de patrón.
- «Los lunes, 3.º B tiene el triple de faltas que el resto de la semana»: un patrón del aula.
- «Este estudiante falta casi siempre el día después de un feriado».

Para eso se usan técnicas estadísticas de **detección de anomalías y de cambio de patrón**
(promedios móviles con pesos, puntuación z frente a su propia historia y a su aula, y, si se
quiere un modelo de aprendizaje automático reconocible, **Isolation Forest**). Son técnicas
que se enseñan y usan como IA/aprendizaje automático, y se pueden **explicar** («apareció
porque su tasa de faltas pasó de 5 % a 30 % en 15 días»).

### ¿Hacen falta datos para entrenar?

- **No necesita datos etiquetados** («este estudiante desertó»): es **no supervisado**.
  Aprende qué es lo normal a partir de los mismos registros diarios.
- **Sí necesita historia:** con 3-4 semanas de clases ya hay base para cada estudiante; antes
  de eso, solo se comparan aulas. Al empezar el año habrá un periodo de «aprendizaje», y hay
  que decirlo en la pantalla.
- **Borrar años viejos no lo afecta:** trabaja con el año actual; no guarda un modelo de años
  anteriores. Lo que se guarde (las alertas) se borra con la misma política de conservación.

### ¿Avisar también a los padres?

Aquí soy más prudente, y te recomiendo **dos niveles**:

1. **Patrones (la parte de IA): solo al personal** (tutor y auxiliar), para que una persona
   decida qué hacer: llamar, escribir por WhatsApp (U7) o citar a la familia. Un algoritmo
   que le dice a un padre «su hijo tiene un comportamiento anómalo» puede asustar,
   equivocarse y, con menores de edad, conviene que **siempre decida una persona**.
2. **Hechos objetivos, a la familia (no es IA, es una regla):** por ejemplo, «Juan tiene 3
   faltas sin justificar este mes; acuda a la institución para justificarlas antes del fin de
   mes». Eso es útil y factible con los avisos al celular que ya tenemos, pero es una regla
   nueva (la Base dejó desactivados los «recordatorios de corte de justificación» hasta
   definirlos, RF-NOT-03). Habría que decidir el texto con la institución.

### Privacidad (cómo aprovechar los datos con cuidado)

- Todo se calcula **dentro del sistema** (en la base de datos o el backend), **sin servicios
  externos**: ningún dato de menores sale.
- Las alertas por estudiante solo las ven quienes ya pueden ver a ese estudiante (tutor,
  auxiliar, administrador).
- Para la dirección, **resúmenes agregados por aula y grado**, sin nombres.
- Nunca etiquetas como «en riesgo» o «desertor»: se muestra el patrón y por qué apareció, y
  la persona puede marcarlo «revisado» o «no relevante» (eso además mejora el detector).

### ¿Qué tan caótico es? ¿Es posible?

**Es posible y no es caótico**, si se hace como fase propia y en dos pasos:

| Paso | Qué incluye | Dificultad |
|---|---|---|
| **IA-1 · Detector en la base** | Indicadores por estudiante y aula, puntuación de anomalía explicable, tarea nocturna con `pg_cron`, bandeja «Patrones por revisar» para tutor y auxiliar, marcar revisado | Media-alta |
| **IA-2 · Modelo de aprendizaje automático (opcional)** | Isolation Forest en el backend para comparar con el método estadístico y documentarlo en el informe académico | Media |
| **Aviso a la familia (regla, no IA)** | Recordatorio de faltas sin justificar con texto aprobado | Media (decisión en la Base) |

**No interfiere** con lo demás: solo **lee** la asistencia ya registrada y guarda sus propias
alertas. Lo único que comparte es el sistema de avisos, si se decide avisar a las familias.

Lo realmente difícil no es programarlo, sino **calibrarlo** para que no llene la bandeja de
falsas alarmas. Para eso se prueba con datos ficticios que imiten patrones reales, y en el
piloto se ajusta.

---

## Resumen

| N.º | Tema | Recomendación | Dificultad | Se cruza con |
|---|---|---|---|---|
| U1 | Reenviar y cancelar invitaciones | **Sí** (no editar el correo) | Media | — |
| U2 | Ficha del personal | **Sí** | Media | U3, U4, U5 |
| U3 | Filtros por rol | **Sí** | Baja-media | U2 |
| U4 | Auditoría comprensible | **Sí** | Media | U2 |
| U5 | Asignaciones en el docente, varias aulas, fechas dd/mm/aaaa | **Sí** (fecha: en todo el sistema) | Media | U2 |
| U6 | Solicitudes: campana y filtro por grado y sección | **Sí** (sin IA) | Baja-media | U8, N-125 |
| U7 | Botón de WhatsApp | **Sí**, con celular institucional y aviso de privacidad | Baja | Aviso de privacidad, IA |
| U8 | Cajas de conteo en Solicitudes | **Sí** | Baja | U6 |
| U9 | Valor de la tardanza | **No cambiar el %**; indicador aparte si el reglamento lo pide | Baja | RF-REP-06 |
| U10 | Excel de la relación diaria por hojas | **Sí** | Baja-media | — |
| U11 | Casos en revisión visibles | **Sí** | Baja-media | U12, U14 |
| U12 | Suspensiones desde la ficha + caja en Inicio | **Sí** | Baja-media | — |
| U13 | Justificaciones desde la ficha, atajo y caja | **Sí** (atajo discreto) | Baja-media | — |
| U14 | «Corregir asistencia» desde la ficha | **Sí** | Baja-media | U11 |
| U15, U17, U19, U21 | Sin cambios | — | — | — |
| U16 | Cierre del día con casillas | **Sí** | Media | — |
| U18 | Reorganizar Movimientos | Propuesta lista | Media | — |
| U20 | Cambiar cámara y horarios en el escáner | **Sí** | Baja | — |
| IA | Detector de anomalías | **Sí**, en dos pasos y solo al personal; aviso a familias como regla aparte | Media-alta | U7, avisos |

### Cruces con la revisión integral

- **R1 (sesión de familia):** independiente de estos puntos; conviene hacerlo primero porque
  afecta a las familias ya registradas.
- **R2 (correcciones indebidas):** se cruza con el aviso a familias del caso IA (mismo sistema
  de avisos).
- **R3 y R4 (registro y operaciones de familia):** independientes.

### Orden sugerido (por fases pequeñas, a confirmar)

1. **Arreglos de la revisión integral** aprobados (R1 primero).
2. ~~Campo de fecha dd/mm/aaaa (U5-c)~~: descartado el 24-10-2026 (se queda el selector del
   navegador).
3. **Personal:** U1, U3, U2, U4 y U5 (a, b).
4. **Ficha del estudiante como centro:** U12, U13, U14, U11, U7.
5. **Solicitudes:** U8 y U6.
6. **Operación diaria:** U16, U10, U20, U18.
7. **IA:** IA-1 (y luego IA-2), con su ADR y N-xx.

Cada fase, con su rama, sus decisiones registradas en la Base, sus pruebas y su PR.

## Decisiones de la usuaria (24-10-2026)

| Punto | Decisión |
|---|---|
| U1 | Cancelar y reenviar invitaciones: **solo el administrador** (es quien crea las cuentas del personal). Enlace de **24 horas** en la nube |
| U2 | Ficha del personal: **el administrador** ve la de todos; **el auxiliar, solo la suya** (sus datos, su actividad y lo que él hizo) y puede corregir su nombre y apellidos, nunca sus roles. **El docente no tiene ficha** (N-175) |
| U4 | Auditoría en lenguaje claro, filtros por tema y persona; el auxiliar sigue viendo solo lo suyo (N-176) |
| U5 a y b | Asignar desde la ficha del docente; **varias aulas a la vez, todas o ninguna**, con el mismo tipo y fechas (N-177) |
| U5-c | **Las fechas se quedan como están** (24-10-2026): el formato del selector depende del idioma del navegador; en uno en español ya sale dd/mm/aaaa. No se crea un campo propio |
| U7 | WhatsApp **solo administrador y auxiliar** por ahora (los docentes, quizá más adelante) |
| U11 a U14 | Todo nace del estudiante: suspender, justificar, corregir un día y resolver casos desde la ficha; «Corregir asistencia»; cajas en Inicio; los casos sin avisos en la campana (N-178, N-180) |
| U7 (detalle) | Texto inicial editable, sin auditoría, solo con vínculo aprobado; el aviso de privacidad lo menciona (N-179) |
| U6, U8 | Aviso por solicitud al llegar (sin resumen diario, sin avisos hacia atrás); filtro por el aula con la que coincidió; cinco cajas de conteo (N-181, N-182) |
| U10, U16, U18, U20 | Excel reemplaza al CSV (docente, lo suyo); «Cambiar cámara» solo con más de una; casillas con aulas no cerrables deshabilitadas, cada aula por separado; Movimientos con la fecha junto al buscador (N-183 a N-186) |
| U9 | **Se deja como está** (la tardanza cuenta como asistencia, RF-REP-06). Pendiente consultar el reglamento interno; sin cambios hasta entonces |
| U10 | **Excel en lugar del CSV** (el CSV es texto de una sola tabla; solo el Excel admite varias hojas). Hojas en este orden: **Puntual**, **Falta** (primero todas las F y al final las J), **Tardanza** (primero todas las T y al final las U), **Sin ingreso registrado**. Dentro de cada bloque: grado, sección (1.º A … último aula del 5.º) y apellidos. Los días «asistió, puntualidad por confirmar» van **al final de la hoja Puntual**, marcados |
| U20 | Corregir la causa probable (lista de cámaras antes del permiso) con el botón «Cambiar cámara»; horarios a la vista |
| IA | De acuerdo: **patrones solo al personal**, con decisión humana; **aviso a la familia como regla aparte** (no IA), con texto aprobado por la institución. Se registrará en la Base (ADR y N-xx) al empezar la fase |
| Orden | De acuerdo con el orden sugerido |

No quedan preguntas abiertas de esta revisión.

## Estado de la implementación

| Punto | Estado |
|---|---|
| U1 | **Hecho** en F13a (N-171 a N-173): reenviar y cancelar invitaciones pendientes; enlaces de 24 horas |
| U3 | **Hecho** en F13a (N-174): filtros por rol con conteo y cajas de Inicio filtradas |
| U5-c | Descartado (fechas con el selector del navegador) |
| U4 | **Hecho** en F13b-1 (N-176): frases por acción en 8 temas, «sobre qué», lista de cambios, datos técnicos plegados y filtros por tema, persona y procesos automáticos |
| U2 | **Hecho** en F13b-2 (N-175): ficha del personal con datos y roles, aulas, actividad y auditoría; «Mi ficha» para el auxiliar |
| U5 a y b | **Hecho** en F13b-2 (N-177): «Nueva asignación» desde la ficha del docente, con varias aulas a la vez (todas o ninguna) |
| U7 | **Hecho** en F13c-1 (N-179): WhatsApp junto a cada apoderado aprobado, con texto inicial; el aviso de privacidad (borrador) lo menciona |
| U11 a U14 (ficha) | **Hecho** en F13c-1 (N-178): suspender, justificar, corregir un día y cerrar casos desde la ficha; «Corregir asistencia» desde la ficha y la relación diaria; atajo de justificación en el registro manual |
| U11 a U13 (Inicio) | **Hecho** en F13c-2 (N-180): cajas «Suspendidos hoy», «Casos por revisar» y «Últimas justificaciones» con sus listas; contador de casos en el menú |
| U6, U8 | **Hecho** en F13d (N-181, N-182): aviso en la campana por cada solicitud nueva, que la abre; cinco cajas de conteo y filtro por aula en la bandeja |
| U10, U20 | **Hecho** en F13e-1 (N-183, N-184): Excel por hojas en lugar del CSV; «Cambiar cámara» y franja de horarios en el escáner |
| U16, U18 | **Hecho** en F13e-2 (N-185, N-186): cierre con casillas por grado, cada aula por separado; Movimientos con el buscador arriba, tarjeta de estado y pestañas |
