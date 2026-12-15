# Base maestra del proyecto: sistema de asistencia estudiantil

**I. E. N.º 88021 «Alfonso Ugarte» — Nuevo Chimbote, Perú**
Versión documental: **2.77 — 15 de diciembre de 2026** (rama de integración `fase-20/ia-integrada`: asistente + patrones + predicción; no se fusiona: N-237).
Versiones anteriores (v1.x): fuera del repositorio, en `historial_documental/` de la carpeta de trabajo. **Esta copia (`docs/BASE_MAESTRA.md`) es la vigente**; los cambios se hacen aquí, mediante commit.

**Contenido**

0. [Cómo usar este documento](#0-cómo-usar-este-documento)
1. [Visión y contexto](#1-visión-y-contexto)
2. [Decisiones fundamentales (ADR)](#2-decisiones-fundamentales-adr)
3. [Alcance, cortes y exclusiones](#3-alcance-cortes-y-exclusiones)
4. [Lenguaje del dominio e invariantes](#4-lenguaje-del-dominio-e-invariantes)
5. [Actores y matriz de autorización](#5-actores-y-matriz-de-autorización)
6. [Requisitos funcionales](#6-requisitos-funcionales)
7. [Reglas temporales, clasificación y estados](#7-reglas-temporales-clasificación-y-estados)
8. [Requisitos no funcionales](#8-requisitos-no-funcionales)
9. [Arquitectura](#9-arquitectura)
10. [Modelo de datos](#10-modelo-de-datos)
11. [Seguridad y privacidad](#11-seguridad-y-privacidad)
12. [Infraestructura 100 % gratuita](#12-infraestructura-100--gratuita)
13. [Pila tecnológica](#13-pila-tecnológica)
14. [Repositorio y convenciones de trabajo](#14-repositorio-y-convenciones-de-trabajo)
15. [Plan por fases](#15-plan-por-fases)
16. [Pruebas y aceptación](#16-pruebas-y-aceptación)
17. [Reutilización del código anterior](#17-reutilización-del-código-anterior)
18. [Pendientes abiertos](#18-pendientes-abiertos)
19. [Riesgos vigentes](#19-riesgos-vigentes)
20. [Registro de cambios](#20-registro-de-cambios)

---

## 0. Cómo usar este documento

- **Esta Base Maestra es la fuente de verdad** del producto, sus reglas, su arquitectura y su plan. Cualquier agente de IA o persona que continúe el trabajo debe leerla antes de escribir código.
- La **Especificación de Requerimientos** (Word) es un documento derivado para el equipo y la institución. Si hay diferencias, prevalece esta Base, y la Especificación se actualiza después.
- El **código anterior** (`Codigo_Anterior/`) es solo material de consulta. No se copia ni se migra (sección 17).
- Etiquetas usadas en el documento:
  - **Decidido:** acordado con la responsable del proyecto. Se implementa tal cual.
  - **Pendiente `N-xx`:** falta un dato o una decisión (sección 18). Mientras falte, se aplica la conducta indicada.
  - **Posterior:** fuera del corte actual; el diseño de datos ya lo contempla.
- Ninguna afirmación de este documento significa que algo **ya está implementado**. El estado real lo dan el repositorio nuevo, sus pruebas y su historial de commits.

## 1. Visión y contexto

Sistema web para registrar y consultar la asistencia de los estudiantes de **secundaria**:
- ingresos y salidas mediante QR o registro manual;
- justificaciones, correcciones, cierres diarios y mensuales;
- reportes oficiales y estadísticas;
- incidencias comunicadas por docentes;
- más adelante, acceso de apoderados con notificaciones.

- **Usuario principal:** el **auxiliar**.
- **Administrador:** gobierna cuentas, configuración institucional, bloqueos y excepciones.
- **Docentes:** consultan y reportan dentro de sus asignaciones.
- **Apoderados:** acceden solo a los estudiantes vinculados y aprobados (etapa posterior).

**Contexto del proyecto (decidido):**

- Es un proyecto académico (SENATI, Ingeniería de Software con IA) para el área CIST de la institución, que cuenta con aprobación institucional en físico.
- Lo desarrolla **Sahori Castro Calixtro con asistencia de IA**. Los compañeros revisan los avances y el **monitor** valida cada avance. La documentación académica del equipo la elabora la responsable por separado; esta Base no la condiciona.
- Es un **proyecto nuevo desde cero**: limpio, ordenado y entendible, avanzado **por fases** y con **commits pequeños por cada paso**.
- No hay fecha rígida: se avanza todo lo posible y se muestran los avances al monitor. Los cortes de la sección 3 ordenan la prioridad, no imponen plazos.
- La infraestructura debe ser **100 % gratuita**, también en el piloto real (sección 12).
- Volumen de referencia: piloto de unas 3 aulas (~90 estudiantes, 3 laptops); alcance general de ~20 aulas y ~600 estudiantes. Una sola institución.

**Objetivos del producto**

1. Reducir el trabajo repetitivo del auxiliar y los errores de registro.
2. Conservar información coherente por estudiante, fecha y asignación efectiva.
3. Distinguir el ingreso, la presencia comprobada y los movimientos de salida.
4. Generar la relación diaria y el reporte mensual oficial.
5. Permitir la colaboración docente sin conceder edición de asistencia.
6. Dar a los apoderados acceso controlado y avisos comprensibles (posterior).
7. Mantener continuidad entre años sin duplicar estudiantes ni rehacer carnets.
8. Que otra persona pueda mantener el sistema gracias al código claro, las pruebas y la documentación.

## 2. Decisiones fundamentales (ADR)

| ADR | Decisión | Motivo |
|---|---|---|
| ADR-01 | **Proyecto nuevo** (repositorio, esquema y base de datos nuevos). El código anterior solo se usa como referencia. Sustituye al ADR-001 de la v1.2 («evolución in situ»). | Las reglas cambiaron mucho; el modelo anterior se enredó por no tener los puntos claros desde el inicio. |
| ADR-02 | **Monolito modular**: SPA React + API FastAPI + PostgreSQL/Supabase. Sin microservicios, Redis, Kafka ni brokers. | Escala de un colegio y un solo desarrollador. |
| ADR-03 | **PostgreSQL es la autoridad de las reglas transaccionales.** Cada comando es una RPC SQL que valida, escribe, audita y confirma en una sola transacción. | Integridad ante concurrencia y una sola autoridad por regla. |
| ADR-04 | **Identidad del actor:** FastAPI reenvía el **JWT del usuario** a las RPC; estas obtienen el actor con `auth.uid()`. El actor **nunca** llega como parámetro. La clave privilegiada de Supabase solo se usa para administrar Auth (invitar personal). | Un error en Python no debe poder suplantar a otro usuario. |
| ADR-05 | **Tablas en un esquema privado `app`**, sin exposición a la API de datos. Solo el esquema `api` (funciones) se expone. `anon` sin privilegios. | La API de datos de Supabase expone `public` por defecto. |
| ADR-06 | **Separar la clasificación diaria de los movimientos** (salidas, retornos, permanencia). | Varios ciclos de salida y retorno sin falsear el reporte. |
| ADR-07 | **Idempotencia durable** mediante `operation_id` en los comandos y unicidad en la base. | Red insegura y escaneos repetidos. |
| ADR-08 | **Cierre mensual con instantánea versionada.** El reporte definitivo se genera desde la versión, no desde datos vivos. | Reproducibilidad y reapertura trazable. |
| ADR-09 | **Tareas programadas con `pg_cron` dentro de PostgreSQL** (cierre automático, salida automática, mantenimiento). No hay un proceso worker permanente. | La infraestructura gratuita no ofrece procesos permanentes en segundo plano. |
| ADR-10 | **Canales de notificación como adaptadores.** Web Push es el primero (E3); Telegram, WhatsApp y SMS quedan como integraciones futuras posibles. | Ampliar sin rediseñar. |
| ADR-11 | **Migraciones con Supabase CLI y pruebas SQL con pgTAP** desde la primera migración. | Base reproducible y reglas verificadas en PostgreSQL real. |
| ADR-12 | **Cuentas separadas** para personal y para familia. Una cuenta de personal puede tener varios roles de personal; un apoderado tiene una cuenta propia. | Ámbitos de acceso sin mezclas. |
| ADR-14 | **Una sola cuenta** para quien es personal y apoderado (sustituye a ADR-12): `APODERADO` es un rol que convive con los de personal; cada RPC exige su propio rol y ámbito; nadie aprueba su propia solicitud. | Evitar un segundo correo y contraseña sin mezclar alcances. |
| ADR-15 | **Cola local del escáner** sin conexión: solo el escáner; cola por cuenta y día en el equipo; hora del dispositivo aceptada solo si es creíble y marcada como diferida; nada se muestra como registrado hasta que el servidor responde. | Que la puerta siga funcionando cuando se cae la red sin falsear la asistencia. |
| ADR-16 | **Arranque sin red:** el service worker guarda solo el armazón de la compilación (nunca la API ni datos); sin red, con la última cuenta conocida de administrador o auxiliar y dentro de la hora de inactividad, abre solo el escáner; al volver la red el servidor confirma la sesión. | Que el escáner abra también tras recargar o reiniciar el navegador durante un corte. |
| ADR-17 | **Detección de patrones de asistencia dentro de PostgreSQL** (F14): alertas tempranas calculadas con la línea base propia de cada estudiante y la de su aula (estimación con contracción hacia el aula y prueba binomial exacta; media y desviación móviles para el aula), explicables, revisadas por una persona y nunca enviadas a la familia. Ningún dato sale del sistema ni se usa un servicio externo de IA. | El proyecto académico exige IA; la Ley 29733 y la regla 3.1 de `AGENTS.md` impiden enviar datos de menores fuera; los umbrales fijos no se adaptan a cada estudiante. |
| ADR-20 | **Predicción del riesgo de inasistencia con un modelo explicable entrenado fuera** (F19, solo demostración): regresión logística entrenada en la PC con datos simulados, coeficientes en la base y puntuación en SQL en la tarea nocturna; comparada siempre con una regla simple; lista y ficha, nunca alerta. | Explicable en tres frases, sin servicios nuevos y honesto sobre sus límites. |
| ADR-19 | **Patrones de asistencia como tipos nuevos de alerta** (F18, solo demostración): faltas o tardanzas concentradas en un día de la semana y estudiantes que faltan juntos, en la misma ejecución que F14, con corrección por comparaciones múltiples. | Muestra lo habitual que F14 no ve, sin otra bandeja y con la misma explicación con cifras. |
| ADR-18 | **Asistente de consultas con un modelo externo que solo recibe la frase** (F17): Cloudflare Workers AI clasifica la pregunta en una intención de una lista cerrada; el backend la valida, consulta con el JWT de la persona y arma la respuesta con una plantilla; las acciones solo se preparan. La frase sale filtrada (sin nombres registrados ni números de documento) y no se guarda. No sustituye a ADR-17. | El personal pregunta de muchas formas; Render Free no puede correr un modelo; Cloudflare no entrena con el contenido ni lo conserva; ningún dato de menores sale del sistema. |

Cada ADR se registra también como archivo en `docs/adr/` del repositorio nuevo.

## 3. Alcance, cortes y exclusiones

### 3.1 Entregas

| Entrega | Contenido |
|---|---|
| **Corte 1 — piloto mínimo** | Cuentas del personal y roles; año, aulas, calendario, horario e información institucional; estudiantes (registro individual e importación PDF si las nóminas validan); asignaciones; carnets en PDF; ingreso QR (cámara o lector USB) y manual; salida regular; cierre diario manual; relación diaria; avisos de cierre pendiente; auditoría; respaldo operativo. |
| **Corte 2 — núcleo completo (E1)** | Justificaciones; regularización y presencia sin hora; suspensiones; bloqueos y habilitaciones; cierre mensual versionado; reporte Excel oficial; estadísticas; actividad de auxiliares; estados de año (en cierre, cerrado, reabierto); estudiantes sin asignación; casos en revisión; deshacer cierre diario. |
| **E2 — movimientos y colaboración** | Salidas anticipadas y temporales, retornos, reingresos, permanencias, salida automática, cierre diario automático (`pg_cron`), incidencias docentes. |
| **E3 — familia** | Cuentas de apoderado, solicitud y aprobación de vínculos, consulta, Web Push. |
| **E4 — continuidad** | Modo sin conexión controlado; limpieza autorizada de años cerrados. |

El **modelo de datos se diseña completo desde el inicio** (incluidos E2 y E3), aunque se implemente por cortes. Así no hay que rehacer tablas.

### 3.2 Fuera de alcance

- Matrícula oficial, sustitución o integración automática con SIAGIE.
- Notas, pagos, cursos, horarios de asignaturas, recursos humanos, gestión disciplinaria o de conducta.
- Cuentas para estudiantes o brigadieres.
- Digitalizar el FUT o expedientes.
- IA que modifique el calendario o infiera presencia o evasión. Las alertas de asistencia (§6.16) no infieren nada: señalan un patrón en datos ya registrados para que una persona lo revise.
- Biometría, fotos de carnet, reconocimiento facial.
- OCR de PDF escaneados.
- **Importación XLS/XLSX** (solo PDF de nómina compatible).
- **Telegram, WhatsApp y SMS** en esta versión (posibles a futuro; WhatsApp y SMS tienen costo y requerirían presupuesto).
- Notificaciones push para el personal.

## 4. Lenguaje del dominio e invariantes

| Concepto | Definición |
|---|---|
| Estudiante | Persona con **UUID interno** estable (nunca visible) y un **ID de estudiante** visible generado por el sistema (formato `EST-000001`, N-01). Ambos son independientes del aula, los documentos y el carnet. |
| Documento | Identificación de la nómina: DNI (8 dígitos) o código de estudiante (14 posiciones), y también CE o pasaporte. Se guarda como texto y conserva su historial. |
| Asignación | Relación del estudiante con un aula durante un rango de fechas, con causa de término. Refleja una matrícula oficial hecha fuera del sistema. |
| Aula | Año escolar + grado + sección. |
| Asignación docente | Docente ↔ aula con tipo `CURSO` o `TUTORIA` y vigencia. La tutoría incluye la asignación. No es un rol. |
| Día escolar | Fecha en `America/Lima` con calendario, horario y asignación efectivos. |
| Ingreso | Primer hecho de llegada del día (QR o manual). Único por estudiante y fecha. |
| Presencia confirmada | Comprobación manual de que el estudiante está, sin hora de llegada conocida. Ocupa el lugar del ingreso. |
| Estado diario | Clasificación vigente del estudiante en una fecha. Hay uno como máximo. |
| Movimiento | Salida, retorno, reingreso o confirmación de salida automática, con origen y evidencia. |
| Cierre diario | Por aula y fecha. Convierte en F o J a quienes no tienen ingreso. No finaliza los movimientos. |
| Cierre mensual | Por aula y mes. Congela una versión del reporte y bloquea los cambios ordinarios. |
| Regularización | Decisión manual y auditada de administrador o auxiliar que establece una clasificación. |
| Caso en revisión | Situación que el sistema no puede resolver sola y que alguien debe atender. |
| Incidencia | Comunicación de un docente a los auxiliares. No modifica la asistencia. |

**Invariantes** (deben cumplirse siempre; cada uno tiene pruebas):

1. El estudiante conserva su UUID y su ID de estudiante al cambiar documento, aula, año o carnet.
2. No existen dos asignaciones superpuestas para un estudiante.
3. Hay como máximo un estado diario y un ingreso por estudiante y fecha.
4. Reintentar una misma operación no crea otro hecho ni otro aviso.
5. La hora observada, la de registro y la programada son conceptos distintos. Nunca se inventa una hora.
6. Ningún registro automático acredita una observación física.
7. Cambiar una configuración no reclasifica el pasado.
8. No se exige asistencia sin asignación efectiva ni en un día no lectivo aplicable.
9. Revocar un rol, una asignación o un vínculo quita el acceso en la siguiente solicitud.
10. Toda modificación sensible guarda autor, motivo y valores anterior y nuevo **en la misma transacción**.
11. Un periodo cerrado no cambia, ni directa ni indirectamente.
12. Un error de red nunca se muestra como éxito.
13. Siempre queda al menos un administrador activo.
14. Una credencial activa como máximo por estudiante.

## 5. Actores y matriz de autorización

La autorización es **operación + ámbito + condiciones** y se comprueba en la RPC. Ocultar botones solo mejora la interfaz.

- Roles de personal: `ADMIN`, `AUXILIAR`, `DOCENTE`. Una cuenta de personal puede tener varios.
- Cuenta de familia: `APODERADO`. Desde ADR-14 (N-117), el rol `APODERADO` también puede estar en una cuenta del personal; cada operación exige su propio rol y ámbito.
- **«Año actual»** significa cualquier año **no cerrado** (activo o en cierre), salvo que se diga otra cosa.

Leyenda: **Sí** = permitido en su ámbito · **Hoy** = solo la fecha actual · **Tutoría** = aulas de tutoría vigentes · **Asignación** = aulas asignadas vigentes · **Vínculo** = estudiantes vinculados y aprobados · **No** = denegado.

| Operación | Admin | Auxiliar | Docente | Apoderado |
|---|---|---|---|---|
| Gestionar cuentas de personal, roles y asignaciones docentes | Sí | No | No | No |
| Ver la ficha del personal (datos, aulas, actividad y auditoría; N-175) | Todas | Solo la propia | No | No |
| Corregir nombres y apellidos de una cuenta del personal (N-175) | Sí | Solo los propios | No | No |
| Crear, activar, cerrar y reabrir años; crear e inhabilitar aulas | Sí | No | No | No |
| Editar la información institucional (encabezado de reportes) | Sí | No | No | No |
| Configurar calendario y horarios | Sí | Sí | No | No |
| Configurar cierre automático y salida automática | Sí | Sí | No | No |
| Bloqueos y habilitaciones excepcionales | Sí | No | No | No |
| Registrar e importar estudiantes; corregir identificación; traslados | Sí | Sí | No | No |
| Ver DNI o código documental y fecha de nacimiento | Sí | Sí | No | No |
| Ver nombre, ID de estudiante y aula | Sí | Sí | Asignación | Vínculo |
| Consultar asistencia operativa | Sí | Sí | **Hoy**, asignación | Vínculo (E3) |
| Consultar historial y estadísticas | Sí, también años cerrados | Año actual | Tutoría, año actual | Vínculo, año actual (E3) |
| Registrar ingreso y salida (QR o manual) | Sí | Sí | No | No |
| Salidas anticipadas, temporales, retornos, reingresos, permanencias | Sí | Sí | No | No |
| Cerrar el ingreso del día (aula, grado, secundaria) | Sí | Sí | No | No |
| Deshacer un cierre diario | Sí, con motivo | No | No | No |
| Justificaciones, regularizaciones y correcciones (periodo abierto) | Sí | Sí | No | No |
| Cerrar un mes | Sí | Sí | No | No |
| Reabrir un mes o un año | Sí, con motivo | No | No | No |
| Registrar suspensión individual | Sí | Sí | No | No |
| Levantar una suspensión o autorizar una excepción | Sí | No | No | No |
| Emitir y reponer carnets; exportar PDF por aula | Sí | Sí | Tutoría | No |
| Recuperar o compensar un lote de importación | Sí | No | No | No |
| Crear incidencias | Solo si también es docente con asignación | No | Asignación | No |
| Consultar incidencias | Todas | Las que recibe | Las propias | No |
| Asumir una incidencia | Si también es auxiliar y destinatario | Si es destinatario | No | No |
| **Resolver una incidencia** | Si también es auxiliar y **responsable actual** | Solo el **responsable actual** | No | No |
| Reasignar una incidencia | Sí, con motivo | Solo el responsable actual, con motivo | No | No |
| Exportar relación diaria y reporte mensual | Sí | Sí | No | No |
| Aprobar, rechazar o revocar vínculos de apoderados | Sí | Sí | Tutoría: solo los de su aula (N-210) | No |
| Ver en «Estudiantes» quién tiene apoderado vinculado y filtrar por eso | Sí | Sí | Tutoría: solo los de su aula (N-218) | No |
| Consultar auditoría | Institucional | Actividad propia | No | No |
| Resumen de actividad de auxiliares | Todos | Propio | No | No |
| Autorizar la limpieza de años cerrados | Sí | No | No | No |
| Ver alertas de asistencia (§6.16) | Sí, también años no cerrados | Año actual | Tutoría, año actual, solo lectura | No |
| Revisar o descartar una alerta; recalcular las alertas | Sí | Sí | No | No |
| Activar o desactivar las alertas de asistencia | Sí, con motivo | No | No | No |

**Reglas adicionales (decidido)**

- Un administrador no puede desactivarse a sí mismo ni quitarse su rol. Las operaciones simultáneas nunca dejan el sistema sin administrador activo.
- El docente común ve **solo el ingreso de hoy** de sus aulas, con nombre e ID de estudiante (sin DNI ni código).
- El tutor ve el historial del año actual de sus tutorías y gestiona sus carnets. No ve auditoría ni documentos.
- La autorización de movimientos por parte del auxiliar no le permite levantar suspensiones ni bloqueos.
- No existen «capacidades» adicionales a los roles. La estructura de datos lo admite, pero no se construye una interfaz para administrarlas.
- **Recuperación sin administradores (decidido):** procedimiento documentado con el profesor del CIST que usa acceso técnico a la base de datos y deja un acta. No hay «puerta trasera» en la aplicación.

## 6. Requisitos funcionales

Los identificadores son estables (los usa la Especificación). La columna **Corte** indica C1, C2, E2, E3 o E4.

### 6.1 Acceso del personal

| ID | Requisito y criterio mínimo | Corte |
|---|---|---|
| RF-ACC-01 | Cuentas individuales, activas o inactivas. Desactivar bloquea la siguiente operación. Sin autodesactivación y siempre con un administrador activo, incluso de forma concurrente. | C1 |
| RF-ACC-02 | Uno o varios roles de personal por cuenta, sin autoasignación. | C1 |
| RF-ACC-03 | Asignaciones docentes (`CURSO` o `TUTORIA`) con vigencia dentro del año. Por defecto, todo el año. | C1 |
| RF-ACC-04 | Inicio de sesión con correo y contraseña. Invitación y recuperación por enlace de un solo uso (correo mediante SMTP propio, Brevo). No revela si una cuenta existe. | C1 |
| RF-ACC-05 | La sesión del personal vence tras **ocho horas de inactividad humana** (una hora hasta el 18-11-2026, N-227; siete días en las cuentas solo de familia, N-143), comprobada en el servidor. Cuentan como actividad: clic, tecla, escaneo y envío de formulario. **No** cuentan el sondeo automático ni la renovación del token. | C1 |
| RF-ACC-06 | Cambio de operador en laptops compartidas: botón visible «Cerrar sesión / cambiar operador» que limpia la caché y los datos locales; la pantalla de ingreso informa que la siguiente persona puede ingresar con su propia cuenta. | C1 |
| RF-ACC-07 | La interfaz muestra solo lo permitido. La API y la base siguen negando aunque se invoque directamente. | C1 |

### 6.2 Organización escolar

| ID | Requisito y criterio mínimo | Corte |
|---|---|---|
| RF-ORG-01 | Años escolares con inicio y fin, en estados `PREPARACION → ACTIVO → EN_CIERRE → CERRADO ⇄ REABIERTO` (sección 7.9). Un solo año `ACTIVO`. Sin bimestres. | C1 (estados completos en C2) |
| RF-ORG-02 | Aulas por año, grado y sección, sin cantidad fija. Inhabilitar un aula exige resolver antes sus asignaciones vigentes. | C1 |
| RF-ORG-03 | Calendario: patrón semanal (lunes a viernes lectivos dentro del año) y excepciones por fecha con alcance de institución, grado o aula (sección 7.2). | C1 |
| RF-ORG-04 | Horario general versionado y excepciones de horario por fecha y alcance (sección 7.3). | C1 |
| RF-ORG-05 | Información institucional (nombre, código modular, DRE, UGEL, gestión, nivel, logo) en una configuración única que edita solo el administrador. | C1 |
| RF-ORG-06 | Bloqueos administrativos: operación (ingreso, salida, retorno) × medio (QR, manual, ambos) × alcance (institución, grado, aula) × vigencia inmediata o programada. También afectan a los procesos automáticos. No bloquean consultas. | C2 |
| RF-ORG-07 | Habilitaciones excepcionales: **solo amplían ventanas horarias en días lectivos**. Indican motivo, operación, medio, aulas e inicio y fin. Nunca anulan un bloqueo. Para operar en un día no lectivo se crea una jornada especial en el calendario. | C2 |
| RF-ORG-08 | Cancelación previa de clases: el día deja de ser exigible. Interrupción posterior al inicio: se registran hora y alcance; se conservan los ingresos y quienes no ingresaron reciben F al cierre, salvo justificación. No se inventan salidas. | C1 |
| RF-ORG-09 | Activar o desactivar por separado el cierre automático y la salida automática. Se muestran el horario efectivo y la última ejecución, con retrasos y fallos. | E2 |

### 6.3 Estudiantes y asignaciones

| ID | Requisito y criterio mínimo | Corte |
|---|---|---|
| RF-EST-01 | UUID interno, ID de estudiante visible (secuencia del sistema, nunca reutilizada), documentos y token QR: cuatro cosas separadas. | C1 |
| RF-EST-02 | Registro individual con los mismos controles que la importación: apellidos, nombres, tipo y número de documento, año, aula y **fecha efectiva de incorporación**. Fecha de nacimiento (N-12). | C1 |
| RF-EST-03 | Documentos con historial: catálogo de tipos (`DNI`, `CODIGO_ESTUDIANTE`, `CE`, `PASAPORTE`) con validación por tipo y unicidad por tipo y número. Un documento vigente por tipo. Cuando un estudiante con código obtiene DNI, se conserva el anterior. | C1 |
| RF-EST-04 | Búsqueda por nombres, apellidos, ID de estudiante, documento (solo administrador y auxiliar) y aula, paginada. Los homónimos se muestran como personas distintas. A quien resuelve las solicitudes de apoderados (matriz §5), la lista le indica por fila cuántos apoderados aprobados y solicitudes pendientes tiene el estudiante, filtra por eso y, con un aula elegida, resume cuántos tienen apoderado (N-218). | C1 |
| RF-EST-05 | Corregir un documento con motivo y control de duplicados. Nunca se fusionan identidades automáticamente. | C1 |
| RF-EST-06 | Asignaciones por fecha: un cambio efectivo en la fecha D asigna la nueva aula desde D y la anterior hasta D-1; un retiro deja de exigir asistencia desde D. Sin cambios dentro del mismo día. **Durante el año solo se cambia de sección dentro del mismo grado**; el administrador corrige un grado registrado por error, marcándolo y con motivo (N-232). | C1 |
| RF-EST-07 | Causas de término (catálogo): `CAMBIO_AULA`, `TRASLADO_OTRA_IE`, `RETIRO`, `FALLECIMIENTO` (solo administrador, con motivo), `FIN_DE_AÑO`. | C1 |
| RF-EST-08 | Incorporación tardía: sin faltas anteriores. Una incorporación retroactiva genera un caso en revisión y no inventa presencias. | C1 |
| RF-EST-09 | Preparar el año nuevo sin promoción automática. Que un estudiante no aparezca en una nómina no lo retira. | C2 |
| RF-EST-10 | Lista de estudiantes sin asignación vigente para un año y fecha, con su última aula o «Sin aula anterior registrada», distinguiendo «aún no asignado» de «asignación terminada» y su causa. | C2 |

### 6.4 Importación PDF

| ID | Requisito y criterio mínimo | Corte |
|---|---|---|
| RF-IMP-01 | Importar una nómina PDF compatible (todas comparten estructura; solo cambian los datos), inicial o adicional, incluso de una sola persona. Nunca quita estudiantes existentes. | C1 si las nóminas validan; si no, C2 |
| RF-IMP-02 | Validar institución, nivel, año, grado y sección contra el aula seleccionada. | C1 |
| RF-IMP-03 | Leer varias páginas y filas variables; reconstruir documentos separados en casillas; excluir encabezados, leyendas, firmas y filas vacías. | C1 |
| RF-IMP-04 | Vista previa por fila: válida, duplicada, en conflicto o rechazada. **Fecha efectiva por fila**: si el PDF no la trae, se propone el inicio del año, visible y editable, con confirmación explícita. | C1 |
| RF-IMP-05 | Confirmar explícitamente las filas válidas. Antes de aplicar, se revalida todo. Se aplica completo o nada. Resultado por fila. | C1 |
| RF-IMP-06 | Duplicados por documento, nunca solo por nombre. Un estudiante que ya está en otra aula del mismo año queda **en conflicto** (el traslado se hace aparte). | C1 |
| RF-IMP-07 | No se conserva el PDF. Los temporales se borran también si hay error. Límites: 5 MiB, 20 páginas, 1.000 filas y 30 s. | C1 |
| RF-IMP-08 | Rechazar con motivo los PDF escaneados, protegidos o incompatibles y cualquier otro formato (XLS, XLSX, etc.). | C1 |
| RF-IMP-09 | Solo el administrador compensa un lote equivocado, con vista previa de dependencias, motivo y auditoría. Sin borrados en cascada. | C2 |
| RF-IMP-11 | **Validar el conteo:** el número de estudiantes leídos debe coincidir con el «Resumen» de la nómina (Hombres + Mujeres = Total). Si no coincide, la importación no se confirma. | C1 |

#### 6.4.1 Estructura observada de las nóminas SIAGIE (4 muestras, 19-10-2026)

- **Archivo:** «Nómina de Matrícula» de SIAGIE generada con PDFsharp, A4 horizontal, 2 páginas, sin cifrado. Hay nóminas completas (una de 34 estudiantes) y **nóminas adicionales de un solo estudiante** (tres muestras).
- **Encabezado:**
  - código de DRE y UGEL;
  - número y nombre de la institución («88021 ALFONSO UGARTE»);
  - código modular;
  - gestión;
  - **periodo lectivo con inicio y fin** (por ejemplo, 16/03/2026–18/12/2026);
  - ubicación (departamento, provincia, distrito, centro poblado);
  - nivel (`SEC`), modalidad (`EBR`), grado, sección y turno.
- **Columnas por estudiante:**
  - número de orden;
  - tipo («DNI» o en blanco si es código de estudiante);
  - número de documento en casillas separadas (DNI de 8 dígitos o código de 14);
  - apellidos y nombres (`APELLIDOS, Nombres`, en orden alfabético);
  - fecha de nacimiento (día, mes, año);
  - sexo (H/M);
  - situación de matrícula (I ingresante, P promovido, PG permanece en el grado, RE reentrante);
  - país;
  - padre vivo y madre viva;
  - lengua materna;
  - si trabaja;
  - escolaridad de la madre;
  - nacimiento registrado;
  - tipo de discapacidad;
  - institución de procedencia (código modular y nombre).
- **Pie de la nómina:** «Resumen» (Hombres, Mujeres, Total), bloque de aprobación con firmas y fecha.
- **Trampa técnica comprobada:** parte del texto usa fuentes **sin tabla Unicode** (`Type0`, `Identity-H`, subconjuntos `ABCDEE+Arial`). Con algunos extractores aparece desplazado 29 posiciones (por ejemplo, `0,1,67(5,2` = `MINISTERIO`), a veces incluidos los nombres, y pegado a los dígitos del documento. Como una «N» codificada se lee como «1», contamina el número de documento. **Precisión (F5, 19-10-2026):** con `pdfplumber 0.11.10` (fijado en `uv.lock`) el texto sale bien porque usa la tabla `cmap` del TrueType incrustado; el lector conserva la decodificación del desplazamiento como respaldo y marca como ilegible un glifo sin mapear.
- **Filas repetidas (F5):** la nómina de 34 estudiantes tiene **36 filas** porque SIAGIE lista a 2 estudiantes dos veces en filas **idénticas** (no es un error de extracción). Contadas una vez, coinciden con el Resumen (H 15 + M 19 = 34). Las nóminas imprimen además filas numeradas vacías.
- **Reglas del lector:**
  - leer **carácter por carácter con su fuente y su posición** (pdfplumber), no expresiones regulares sobre el texto plano;
  - decodificar según la fuente;
  - ubicar las columnas por sus coordenadas;
  - comprobar el conteo contra el Resumen (RF-IMP-11).
- **Se usa del encabezado:** la validación de institución, nivel, grado y sección (RF-IMP-02), y el **inicio del periodo lectivo** como fecha efectiva propuesta (RF-IMP-04) y como referencia de las fechas del año escolar.
- **Se guarda del estudiante:** tipo y número de documento, apellidos y nombres (separados por la coma). Y la **fecha de nacimiento** (N-12). El **resto de columnas no se guarda** (minimización de datos de menores). La situación de matrícula solo se muestra en la vista previa como dato informativo.
- **Privacidad:** las nóminas reales nunca entran al repositorio. Las pruebas automáticas usan PDF sintéticos que imitan la estructura (incluida la fuente desplazada). Las muestras reales se usan solo de forma local para validar, guardadas fuera del repositorio.

### 6.5 Carnets

| ID | Requisito y criterio mínimo | Corte |
|---|---|---|
| RF-QR-01 | Token aleatorio de 128 bits o más, **solo con caracteres alfanuméricos en mayúscula** (compatible con lectores USB y cualquier distribución de teclado). En la base se guarda solo su huella SHA-256. | C1 |
| RF-QR-02 | El carnet muestra **nombre completo, ID de estudiante, QR, identidad institucional (logo y nombre) y fecha de emisión**. No muestra grado, sección, DNI ni foto. Se reutiliza entre años mientras siga vigente. | C1 |
| RF-QR-03 | Emisión individual y por lotes de aula. Exportación PDF individual o por aula (86 × 54 mm horizontal, 10 por hoja A4; N-211). El PDF lo descarga y custodia el personal; el servidor no lo guarda. | C1 |
| RF-QR-04 | Reposición individual o de estudiantes seleccionados de una misma aula, con motivo. Revoca solo esas credenciales. La concurrencia nunca deja dos activas. Reimprimir el PDF descargado no repone ni revoca. | C1 |
| RF-QR-05 | Un escaneo repetido se informa y no revoca ni crea otro hecho. Resolver un token exige una sesión autorizada; no hay consulta pública. | C1 |

### 6.6 Ingreso, salida regular y cierre diario

| ID | Requisito y criterio mínimo | Corte |
|---|---|---|
| RF-ASI-01 | Pantalla de escaneo continuo con **modo Ingreso o Salida explícito**. Entrada por **cámara (integrada o externa) o lector QR USB** (que funciona como teclado). Un escaneo repetido nunca cambia de modo. | C1 |
| RF-ASI-02 | Cada escaneo muestra brevemente el resultado (nombre, ID de estudiante, aula y clasificación) **sin pedir confirmación**, para no frenar la fila. | C1 |
| RF-ASI-03 | Ingreso QR: ventana `[apertura, límite_QR)`. Puntual hasta `entrada + tolerancia` inclusive; después, tardanza. Hora del servidor. | C1 |
| RF-ASI-04 | Ingreso manual: el auxiliar **siempre elige** la clasificación (sin opción preseleccionada). El **motivo es opcional** (catálogo opcional). No lo limita la ventana QR. Guarda la hora real si se conoce, o «desconocida», separada de la hora de registro. **Precisado (N-202):** el de **hoy** solo se acepta dentro del horario del día, de la apertura al fin de la salida, salvo una habilitación; los días anteriores, a cualquier hora (contingencia). | C1 |
| RF-ASI-05 | Resultados posibles: confirmado, duplicado, ya registrado manualmente, rechazado (con motivo) o **incierto** (por fallo de red; nunca se muestra como éxito). El reintento usa el mismo `operation_id`. | C1 |
| RF-ASI-06 | Varios puestos a la vez: un solo ingreso. La base en la nube detecta el duplicado aunque venga de otra laptop. | C1 |
| RF-ASI-07 | Salida regular QR o manual con ingreso o presencia previa, dentro de `[salida_regular, fin_salida)`. Antes de esa ventana: rechazo con «use salida anticipada». En C1, mientras no exista la salida anticipada, se permite una **salida manual fuera de ventana con motivo obligatorio**, convertible después. | C1 |
| RF-ASI-08 | Cierre manual por aula, grado o secundaria con vista previa. Solo cuando la hora actual es **estrictamente posterior** a `entrada + tolerancia`. Resultado por aula. Se permite cerrar días pasados del mes abierto; nunca días futuros. | C1 |
| RF-ASI-09 | El cierre convierte en F (o J si hay justificación aplicable) a quienes no tienen ingreso. Excluye días no lectivos y estudiantes sin asignación. No cancela salidas. | C1 |
| RF-ASI-10 | Un ingreso QR posterior al cierre, dentro de la ventana, reemplaza la F derivada del cierre (sección 7.5). | C1 |
| RF-ASI-11 | Relación diaria por fecha, aula y grado: antes del cierre muestra «sin ingreso registrado»; después, F o J. Exportable con fecha y hora de generación. Columnas: ID de estudiante, documento, apellidos y nombres, grado, sección y estado (N-07). | C1 |
| RF-ASI-12 | Aviso de aulas con cierre pendiente al terminar la ventana de ingreso. El aviso no cierra nada. | C1 |
| RF-ASI-13 | Deshacer un cierre diario (solo administrador, con motivo): solo las F y J **derivadas del cierre** vuelven a pendiente. | C2 |
| RF-ASI-14 | Cierre diario automático programado (`pg_cron`), recuperable e idempotente. | E2 |
| RF-ASI-15 | Contingencia en papel: el auxiliar carga después los registros (fecha, hora observada si se conoce, clasificación o movimiento, motivo «carga de contingencia») **hasta que se cierre el mes de esa aula**. Después, el administrador reabre el mes con motivo, se carga y se vuelve a cerrar (nueva versión). | C1 |

### 6.7 Suspensión individual

| ID | Requisito y criterio mínimo | Corte |
|---|---|---|
| RF-SUS-01 | Registrar una suspensión autorizada por la institución: estudiante, vigencia, referencia y motivo. Es distinta de un día sin clases. | C2 |
| RF-SUS-02 | Bloquea el ingreso QR y manual con el mensaje «Estudiante con suspensión activa». El intento se audita y no crea asistencia. | C2 |
| RF-SUS-03 | En un día exigible sin ingreso: J si hay justificación válida; si no, F al cierre. La J no levanta la suspensión. Una presencia previa o una suspensión retroactiva generan un caso en revisión. | C2 |
| RF-SUS-04 | Solo el administrador levanta una suspensión o autoriza una excepción. | C2 |

### 6.8 Justificaciones, regularizaciones y casos en revisión

| ID | Requisito y criterio mínimo | Corte |
|---|---|---|
| RF-JUS-01 | Registrar una justificación ya aprobada por el procedimiento presencial: estudiante, una o varias fechas, **alcance (`FALTA`, `TARDANZA` o `AMBAS`)**, referencia mínima y responsable. Sin FUT ni adjuntos. | C2 |
| RF-JUS-02 | Efecto automático: F pasa a J y T pasa a U según el alcance, **sea cual sea el origen** de la F o la T. El puntual se mantiene. Anular la justificación revierte el efecto. | C2 |
| RF-JUS-03 | El límite ordinario para justificar es el cierre mensual del aula. Después se requiere reapertura. | C2 |
| RF-COR-01 | Regularización por administrador o auxiliar: elige `.`, T, F, J o U, con motivo y fundamento. J y U exigen una justificación registrada. Se guardan los valores anterior y nuevo. | C2 |
| RF-COR-02 | Confirmar presencia sin hora: queda como ingreso del día con clasificación pendiente. La hora de comprobación se guarda aparte. | C2 |
| RF-COR-03 | Una clasificación pendiente bloquea el cierre mensual. | C2 |
| RF-COR-04 | Las correcciones con movimientos dependientes muestran sus efectos y se aplican de forma completa y atómica, sin cascadas. | C2 |
| RF-REV-01 | Bandeja de **casos en revisión** (incorporación retroactiva, suspensión retroactiva sobre una presencia, cambio de calendario sobre fechas con registros, salida automática incierta, conflicto de cierre) con estado y resolución auditada. | C2 |

### 6.9 Cierre mensual y año escolar

| ID | Requisito y criterio mínimo | Corte |
|---|---|---|
| RF-MES-01 | Cierre mensual manual por aula o lote de aulas (resultado individual), después de terminar el mes. Exige días exigibles cerrados y ninguna clasificación pendiente. Las salidas pendientes se muestran como observaciones y no bloquean. | C2 |
| RF-MES-02 | Instantánea versionada con estudiante, aula efectiva, fecha, resultado, razón de no evaluable, versiones de horario y calendario, y **los nombres, documentos y número de orden tal como se mostraron**. | C2 |
| RF-MES-03 | Un mes cerrado rechaza cambios directos e indirectos (calendario, asignaciones, justificaciones, correcciones). Excepción: una regularización de salida que no altere el ingreso, la clasificación ni el reporte, con motivo. | C2 |
| RF-MES-04 | Reapertura excepcional por el administrador, con motivo. La versión anterior queda marcada como sustituida, nunca se borra. | C2 |
| RF-MES-05 | Al cerrar, aviso interno (bandeja dentro de la aplicación) a los administradores activos, sin duplicados. Aviso de meses pendientes de cierre. Los avisos que la campana o la bandeja muestran quedan leídos al abrirlas (N-222). | C2 |
| RF-ANO-01 | Estados del año y sus reglas (sección 7.9): para cerrar un año, todos sus meses deben estar cerrados. | C2 |

### 6.10 Reportes, estadísticas y actividad

| ID | Requisito y criterio mínimo | Corte |
|---|---|---|
| RF-REP-01 | Reporte mensual Excel según la **plantilla de los auxiliares** (sección 6.10.1). Símbolos `. F T J U`. **Sin columnas de totales.** | C2 |
| RF-REP-02 | Leyenda y sombreados para día no lectivo, sin matrícula, trasladado, retirado y fallecido. No depende solo del color. | C2 |
| RF-REP-03 | Reporte preliminar (mes abierto), exportable con la marca **«PRELIMINAR»** en el encabezado y en el nombre del archivo. El definitivo sale de la versión de cierre e incluye su número. | C2 |
| RF-REP-04 | Las salidas y retornos nunca sustituyen la clasificación del ingreso. | C2 |
| RF-REP-05 | Estadísticas por estudiante, aula, grado y secundaria, calculadas sobre conteos, sin promediar porcentajes ni duplicar por traslados. | C2 |
| RF-REP-06 | `% asistencia = (puntuales + T + U) / (puntuales + T + U + F)`. J queda fuera. Con denominador cero: «sin días evaluables». Un decimal. | C2 |
| RF-REP-07 | Los pendientes se muestran; nada incompleto se presenta como definitivo. | C2 |
| RF-REP-08 | Resumen de actividad por auxiliar (propio) y de todos (administrador): ingresos, salidas, correcciones y cierres confirmados. Los reintentos no suman; los automáticos aparecen aparte; no califica el desempeño. | C2 |
| RF-REP-09 | **Calendario de asistencia del estudiante** en su ficha (N-230): el mes día por día, como lo ve la familia (estado, horas de ingreso y salida, movimientos y justificación; nunca quién registró, motivos ni autorizaciones), con el resumen del mes y del año. Solo el año escolar actual. Administrador y auxiliar, de cualquier estudiante; el tutor, solo los días en que el estudiante estuvo en su aula de tutoría (los demás, «En otra aula», sin detalle ni conteo). El docente de curso no lo ve. | C2 |
| RF-AUD-01 | Auditoría consultable: actor o sistema, acción, entidad, motivo, cambios, instante y `request_id`. | C1 |

#### 6.10.1 Plantilla del reporte mensual (foto recibida el 19-10-2026)

- **Encabezado** (tabla):
  - `C.M./I.E.`: código modular y nombre, por ejemplo «1002096-0 88021 ALFONSO UGARTE»;
  - `DRE/UGEL`: «0200-DRE Ancash / 020018-UGEL Santa»;
  - `Año`;
  - `Mes`, en mayúsculas;
  - `Gestión`: «Pública - Sector Educación»;
  - `Nivel`: «Secundaria»;
  - `Grado Esc.`: **en palabras** (PRIMERO … QUINTO);
  - `Sección`.
- **Título:** «INFORME DE ASISTENCIA MENSUAL (definitivo)» o «(preliminar)».
- **Cuerpo:**
  - columna `#` (orden);
  - columna `NOMBRES` con el formato `APELLIDOS, NOMBRES` en mayúsculas;
  - una columna por **cada día del mes** (1 a 28–31), con la inicial del día de la semana debajo (L M X J V S D);
  - los fines de semana y días no académicos van **sombreados en toda la columna**;
  - un estudiante trasladado o retirado lleva sombreada **su fila** desde la fecha efectiva.
- **Leyenda:** `.` Asistió · `F` Faltó · `T` Tardanza · `J` Falta justificada · `U` Tardanza justificada · tonos de gris para Día no académico, Sin matrícula, Trasladado y Retirado · negro para Fallecido.
- **Pie:** «Generado el: dd/mm/aaaa hh:mm:ss».
- La foto corresponde a una salida del sistema anterior aceptada por los auxiliares: se reproduce su estructura. Antes de declararla oficial, se valida una exportación de prueba impresa con el monitor y el auxiliar.
- La foto contiene datos reales: no entra al repositorio. Para las pruebas se usa una versión con datos ficticios.

### 6.11 Movimientos (E2)

| ID | Requisito y criterio mínimo |
|---|---|
| RF-SAL-01 | Salida anticipada definitiva autorizada: motivo, **persona que autoriza (texto libre)** y usuario que registra. |
| RF-SAL-02 | Salida temporal con hora prevista de retorno. No se permite otra salida mientras el estudiante esté fuera. Puede haber varios ciclos en el día. |
| RF-SAL-03 | El retorno queda vinculado a su salida; se avisa si hay retraso; nunca cambia la tardanza del ingreso. |
| RF-SAL-04 | Una salida temporal puede convertirse en definitiva, con motivo, conservando los registros originales. Un retorno pendiente de un día anterior no bloquea el día nuevo. |
| RF-SAL-05 | Reingreso excepcional después de una salida definitiva: no crea un segundo ingreso y no levanta bloqueos ni suspensiones. |
| RF-SAL-06 | Permanencia posterior autorizada, individual o grupal. **El responsable de la actividad es texto libre**, con referencia opcional a una cuenta. Excluye de la salida automática. Solo administrador y auxiliar confirman la salida. |
| RF-SAL-07 | Salida automática opcional (`pg_cron`): la elegibilidad se evalúa **a la hora programada usando el historial**. Si hay duda, el caso pasa a revisión. Se distingue siempre de una salida observada; una confirmación posterior conserva ambos hechos. |
| RF-SAL-08 | Consulta de pendientes de salida por fecha y aula (incluidas fechas anteriores): sin salida, temporal sin retorno, permanencia vencida y automática sin confirmar. |

Precisiones de F10b (salidas y retornos): **N-47** a **N-60**; de F10c (permanencias y pendientes): **N-62** a **N-71** (sección 18).

### 6.12 Incidencias docentes (E2)

| ID | Requisito y criterio mínimo |
|---|---|
| RF-INC-01 | El docente reporta uno o varios estudiantes de su aula: curso descriptivo, fecha y hora de la situación, observación y destinatarios (uno, varios o todos los auxiliares activos). Es un único caso compartido. |
| RF-INC-02 | Estados: pendiente, en atención, resuelto, cancelado. Leer no cambia el estado. Un destinatario asume el caso y pasa a ser el **único responsable actual**; solo él lo resuelve, registrando el resultado. |
| RF-INC-03 | El docente edita o cancela (con motivo) mientras el caso está pendiente; en atención solo añade información. El administrador o el responsable reasignan con motivo. |
| RF-INC-04 | Se advierte un posible duplicado (mismo estudiante, aula y fecha con un caso abierto), sin impedirlo ni fusionar. |
| RF-INC-05 | Nunca cambia la asistencia, nunca infiere evasión y nunca se envía a los apoderados. El auxiliar no crea incidencias. |

Precisiones de F10e (incidencias docentes): **N-84** a **N-96** (sección 18).

### 6.13 Familia y notificaciones (E3)

| ID | Requisito y criterio mínimo |
|---|---|
| RF-APO-01 | El apoderado **se registra por su cuenta** (correo y contraseña, con confirmación por correo) en una cuenta de tipo familia. El botón «Crear cuenta nueva» de la maqueta de ingreso aparece recién en E3 y solo para apoderados. |
| RF-APO-02 | Solicitud de vínculo con **ID de estudiante + grado + sección** (más los datos del solicitante, N-04; **precisado por N-99**: documento o ID, fecha de nacimiento, grado y sección). Si no coinciden con una asignación vigente, se rechaza con un mensaje genérico que no revela si el estudiante existe. |
| RF-APO-03 | El administrador o el auxiliar **ven el intento y lo aprueban o rechazan**. Saber el ID por sí solo no da acceso. Pendiente sin acceso; orientación de cinco días hábiles; nunca se aprueba solo. |
| RF-APO-04 | Cada vínculo es independiente; revocar uno no afecta a los demás. Un apoderado puede tener varios estudiantes y un estudiante varios apoderados (N-13). |
| RF-APO-05 | Consulta del año actual de sus vinculados: clasificaciones, justificaciones y movimientos permitidos. No edita ni exporta el reporte oficial. |
| RF-NOT-01 | Web Push voluntario por dispositivo. Avisos de ingreso (un solo aviso con su clasificación), F al cierre, salidas y retornos (indicando si la salida es automática) y correcciones posteriores. |
| RF-NOT-02 | Outbox en la misma transacción que el hecho. Reintentos limitados, deduplicación, comprobación del vínculo y la suscripción antes de enviar. Enviado no significa leído. |
| RF-NOT-03 | Las incidencias nunca se notifican. Los recordatorios de corte de justificación quedan desactivados hasta definirlos. |
| RF-NOT-04 | Diseño de canales extensible (adaptador por canal) para incorporar a futuro Telegram, WhatsApp o SMS desde la sesión del apoderado. |

Precisiones de E3: **N-97** a **N-170** (sección 18).

### 6.14 Continuidad (E4)

| ID | Requisito y criterio mínimo |
|---|---|
| RF-OFF-01 | Cola local explícita; lo pendiente nunca se muestra como confirmado. El servidor revalida todo al sincronizar. La hora del dispositivo no es evidencia suficiente. **Precisado (N-194 a N-197, ADR-15):** solo el escáner; la hora del dispositivo se acepta acotada y queda marcada como diferida. **Arranque sin red (N-198 a N-201, ADR-16):** el escáner abre sin red en un equipo donde ya trabajó el administrador o el auxiliar, mientras no pasen ocho horas sin actividad (N-227). |
| RF-DAT-01 | Limpieza de años cerrados según la política de conservación (sección 11.4): vista previa, exportación verificada, autorización del administrador. Nunca automática. Conserva lo necesario de los estudiantes que continúan. |

### 6.15 Ayuda en la aplicación (F15)

| ID | Requisito y criterio mínimo |
|---|---|
| RF-AYU-01 | **Ayuda por capítulos** dentro de la aplicación (`/ayuda`): un capítulo por pantalla o grupo de pantallas afines, con índice agrupado como el menú y filtrado por el rol de quien entra. Cada pantalla tiene un botón «?» que abre su capítulo sin salir de ella. Los capítulos viven en el repositorio (Markdown) y una prueba comprueba que toda ruta tiene capítulo. Texto corto; capturas solo en las pantallas clave, tomadas con datos ficticios. |
| RF-AYU-02 | **Ayuda pública para las familias**, sin sesión, desde `/ingresar` y `/registro`: cómo registrarse, agregar un hijo, qué pasa mientras el colegio revisa y cómo activar los avisos. Coincide con el aviso de privacidad (N-115). |
| RF-AYU-03 | **Recorrido guiado** en dos niveles: uno general por rol al primer ingreso (dónde está cada cosa y por dónde empezar; «ya lo vi» se guarda en el equipo) y uno por pantalla desde el «?» solo en las pantallas clave. Los pasos señalan y explican (Siguiente, Atrás, Cerrar), nunca esperan un clic real ni encadenan pantallas. Se puede volver a ver desde Ayuda. Usable con teclado (RNF-12). |
| RF-AYU-04 | **Manual en PDF** generado desde los mismos capítulos (página de impresión `/ayuda/manual`), general y por rol, con portada tomada de Configuración → Institución. No se guarda en el repositorio. |

### 6.16 Alertas tempranas de asistencia (F14)

Componente de IA del proyecto (idea 3 de N-166, aprobada por el monitor el 04-11-2026): detección de patrones de asistencia frente a **líneas base aprendidas de los propios datos**, explicable y con **decisión humana**. Reglas en **N-203** a **N-208**; decisión de arquitectura en **ADR-17**. Nunca es un diagnóstico, una sanción ni un aviso a la familia.

| ID | Requisito y criterio mínimo |
|---|---|
| RF-ALE-01 | **Detección diaria** de patrones por estudiante y por aula, comparando el periodo reciente con la **línea base del estudiante y la de su aula**, nunca con umbrales fijos iguales para todos. Patrones: aumento de **faltas** sin justificar, aumento de **tardanzas** sin justificar (sobre los días que asistió), **racha vigente** de faltas y **caída del aula** frente a su propia línea base (N-203, N-204). |
| RF-ALE-02 | **Día evaluable:** día lectivo con cierre diario vigente y estado registrado, sin suspensión aplicable y que no sea un día atípico del aula. J y U no cuentan como falta ni tardanza; la presencia sin hora cuenta como asistió y no cuenta para tardanzas; los días sin cerrar o con cierre deshecho no cuentan. Solo se evalúa a quien tiene asignación vigente hoy en un aula activa del año ACTIVO (N-203). |
| RF-ALE-03 | **Explicación** de cada alerta en lenguaje claro con las cifras que la sostienen (reciente, lo habitual en el estudiante, su aula, periodos y cuántas veces pasaría por azar) y un **nivel** (ALTA o MEDIA). Sin diagnóstico, causa ni sanción; sin documentos (N-204). |
| RF-ALE-04 | **Bandeja** «Alertas de asistencia» con filtros y contador en el menú, caja en Inicio, bloque en la ficha del estudiante y un aviso resumen por ejecución en la campana. Una persona la **marca revisada** (nota opcional) o la **descarta** (motivo obligatorio), auditado e idempotente. Una abierta por tipo y persona; las abiertas **caducan solas** cuando el patrón deja de cumplirse o el estudiante deja el aula (N-205, N-206). |
| RF-ALE-05 | **Quién la ve:** administrador y auxiliar; el tutor, solo lectura de sus aulas de tutoría. La **familia nunca**: no entra al outbox, al Web Push ni a las consultas de familia. Todo se calcula en PostgreSQL, sin servicios externos de IA (§3.1 de `AGENTS.md`, Ley 29733) (N-205). |
| RF-ALE-06 | **Cálculo** diario con `pg_cron` (20:30 de Lima) y bajo demanda («Recalcular ahora»), con registro de cada ejecución (origen, evaluados, nuevas, actualizadas, caducadas, error) y aviso a los administradores si falla. El administrador puede **desactivar** las alertas con motivo (N-207). |
| RF-ALE-07 | **Conservación:** las alertas de un año se borran con la limpieza del año (N-191); no se exportan ni entran al reporte oficial ni a las estadísticas. Las revisadas y descartadas quedan como historial mientras el año exista (N-208). |

### 6.17 Asistente de consultas del personal (F17)

> **En pausa desde el 02-12-2026 (N-231):** no se elimina ni se publica; su código está en la rama local `fase-17/asistente-b1-prueba`. La IA de la sustentación pasa a ser el análisis de asistencia (§6.16, §6.18 y F19).

Segundo componente de IA del proyecto (idea 1 de N-166, decidida por la responsable el 01-12-2026; **N-231**, **ADR-18**): el personal pregunta en lenguaje natural y un modelo de lenguaje externo **solo traduce la frase a una intención** de una lista cerrada. Los datos los obtiene el sistema con las consultas de lectura que ya existen y con la sesión de la persona; la respuesta la arma el sistema con una plantilla. El modelo nunca ve datos ni nombres, y el asistente nunca guarda nada. Se implementa **después del piloto** (termina el 04-12-2026).

| ID | Requisito y criterio mínimo |
|---|---|
| RF-ASE-01 | **Pregunta:** pantalla «Asistente» (menú y ficha del estudiante) con un cuadro de texto de hasta 300 caracteres. La persona puede **escribir el nombre del estudiante** («¿Se encuentra Fulano en el colegio?»), como lo hace el personal (frases de la responsable, 01-12-2026), o elegirlo antes con el **buscador**. El backend busca el nombre **dentro del sistema**, entre los estudiantes que esa persona puede ver, tolerando tildes, mayúsculas y errores de tipeo pequeños: si coincide uno, lo usa; si coinciden varios, pide elegir; si no coincide ninguno, lo dice. El identificador del estudiante nunca sale del sistema. |
| RF-ASE-02 | **Lo único que sale del sistema es la frase filtrada:** antes de enviarla, el backend reemplaza por `[ESTUDIANTE]` todo nombre o apellido de estudiantes registrados que aparezca en ella (con la misma tolerancia de RF-ASE-01) y por `[DOCUMENTO]` todo número de 8 o más dígitos, y la envía con unas instrucciones fijas (la lista de intenciones). Las fechas se piden en forma simbólica («hoy», «dia:jueves», «mes:11») y las calcula el backend con la fecha escolar. Nunca se envían resultados, identificadores, el rol, la cuenta ni el estudiante elegido. Proveedor: **Cloudflare Workers AI** (ADR-18), solo con modelos que Cloudflare atiende con su propio nombre (no los que responden como `-external`). |
| RF-ASE-03 | **Intención validada:** el modelo devuelve solo un objeto con la intención y sus parámetros (fecha o periodo, aula o grado, indicador, tema de ayuda). El backend lo valida contra la lista; lo que no valide es «no entendí» con sugerencias. Una fecha fuera del año escolar se rechaza; una ambigua (dos jueves posibles) se pregunta. |
| RF-ASE-04 | **Respuesta del sistema:** se llama a la RPC de lectura que corresponde **con el JWT de la persona** (ADR-04): mismos permisos y ámbitos que en pantalla (matriz §5). La plantilla indica siempre el periodo usado y, si el día no está cerrado, que «sin registro» todavía no es falta. Cada respuesta enlaza a la pantalla donde se puede comprobar. |
| RF-ASE-05 | **Atajos, no acciones:** botones que abren la pantalla con el estudiante, el aula o la fecha ya puestos (Corregir asistencia para justificar o corregir, ficha, relación diaria, reporte mensual, cierres). El asistente **no registra, justifica, corrige, cierra ni aprueba**: lo hace la persona en la pantalla, con su nombre en la auditoría. Solo aparecen los atajos que su rol puede usar. |
| RF-ASE-06 | **Quién lo usa** (no amplía ningún permiso): **administrador y auxiliar**, todas las intenciones; **tutor**, sobre los estudiantes y aulas de su tutoría (calendario, mes, justificaciones, alertas, estadísticas); **docente de curso**, solo la **asistencia del día** de sus aulas asignadas y la ayuda, sin atajos de corrección (matriz §5: «Hoy, asignación»). La **familia no** lo usa (la idea 2 de N-166 sigue aparte). |
| RF-ASE-07 | **Preguntas que se niegan con un texto fijo:** notas, conducta, causas o diagnósticos de las faltas, datos personales (documento, dirección, teléfono) y cualquier pedido de guardar o cambiar algo. El ranking de faltas (intención 6) cuenta solo **faltas sin justificar** y se presenta como lista para revisar, con enlace a las alertas. |
| RF-ASE-08 | **Sin servicio o sin cupo:** si el proveedor no responde o se agota el cupo diario, el asistente muestra **botones de preguntas frecuentes** que se resuelven sin el modelo. Límite de 60 preguntas por persona y hora; la relación frase → intención se guarda un rato en memoria para no repetir llamadas (los datos se consultan siempre de nuevo). |
| RF-ASE-09 | **Medición sin guardar la frase** (*reemplazado en parte por N-242 y RF-ASE-13: la frase filtrada se guarda 90 días*): por cada pregunta se registra la cuenta, la intención, sus parámetros (cuándo, aula, grado, indicador, tema; **nunca el estudiante**), si se validó, el tiempo de respuesta y la valoración «me sirvió / no me sirvió». **La frase no se guarda.** El administrador ve un resumen (preguntas por día, porcentaje entendido, valoración, consumo del cupo). El registro se borra con la limpieza del año (N-191). |
| RF-ASE-11 | **Preguntas frecuentes de cada persona** (pedido por la responsable el 01-12-2026): la pantalla muestra como botones las 5 preguntas que **esa cuenta** hace más (por intención y parámetros, según RF-ASE-09; por ejemplo «¿Cuántos faltaron hoy en 5.º A?»). Las preguntas sobre un estudiante salen sin él («Asistencia de un estudiante hoy»: al tocarla, se elige con el buscador). Una cuenta nueva ve las frecuentes de su rol. Cada persona solo ve las suyas. |
| RF-ASE-12 | **Escritura libre:** se entiende la pregunta sin tildes, sin signos de interrogación (o con uno solo), con faltas de ortografía comunes («oy», «yegaron», «kienes»), con «alumno», «estudiante», «chico» o «niño» y con el aula escrita de cualquier forma («5a», «5A», «5to A», «5.º A», «quinto A»). Se prueba con frases ficticias así escritas (`backend/tests/assistant/frases_variantes.json`). |
| RF-ASE-10 | **Utilidad de las alertas (F14):** la bandeja de alertas muestra, por tipo y por mes, el porcentaje de alertas revisadas frente a descartadas, para medir el detector con el criterio del personal (ADR-17, «Qué se puede medir»). |
| RF-ASE-13 | **Frase guardada dentro del sistema (N-242, ADR-21):** cada pregunta guarda la frase con los nombres de estudiantes tapados y el **perfil** de quien pregunta (ADMIN, AUXILIAR, TUTOR o DOCENTE). Sin números de 8 cifras o más (la pregunta se registra sin la frase). La frase se borra a los **90 días**; la fila queda para las cuentas. La pantalla del asistente lo avisa. |
| RF-ASE-14 | **Apartado «Asistente IA» del administrador:** lista de preguntas de los últimos 90 días con persona, perfil, frase, lo que entendió el asistente y el voto; filtro por perfil y «sin revisar»; el administrador marca la intención correcta (auditado, sin copiar la frase) y descarga las frases corregidas para reentrenar en la PC (auditado; el archivo no va al repositorio). |
| RF-ASE-15 | **Aprendizaje por corrección:** si una pregunta nueva se parece mucho a una frase corregida vigente, el asistente usa la corrección en lugar del modelo, al instante y sin reentrenar. |
| RF-ASE-16 | **Recomendadas por perfil:** botones con las preguntas más comunes del perfil de quien pregunta en los últimos 30 días (sin aula ni grado), después de las suyas propias (RF-ASE-11). No se recomiendan las marcadas «no me sirvió» ni las corregidas. |

**Intenciones (lista inicial).** Agregar una más después es barato: su plantilla, sus frases de prueba y, solo si hace falta, una consulta nueva.

| N.º | Intención | Ejemplos de preguntas | Consulta que usa | Atajo |
|---|---|---|---|---|
| 1 | Faltas: cuántas | «¿Cuántos faltaron hoy?» (con desglose por grado y aula), «¿cuántos faltaron en 5.º A?» | `api.estadisticas` | Relación diaria |
| 2 | Faltas: quiénes | «¿Qué estudiantes faltaron en 4.º B?» | `api.relacion_diaria` | Corregir o justificar |
| 3 | Tardanzas: quiénes | «¿Quiénes llegaron tarde hoy?» | `api.relacion_diaria` | Relación diaria |
| 4 | Sin registro | «¿Quiénes no han marcado en 3.º B?» | `api.relacion_diaria` | Registro manual |
| 5 | Justificaciones | «¿Qué estudiantes tienen justificación?» (hoy si no se dice otro periodo) | `api.justificaciones_listar` | Lista de justificaciones |
| 6 | Ranking de faltas | «¿Qué estudiante tiene más faltas en secundaria?» | **Consulta nueva** (los 5 con más faltas sin justificar en el periodo y ámbito) | Ficha y alertas |
| 7 | Comparar aulas o grados | «¿Qué aula tuvo más faltas esta semana?», «¿qué grado tiene más tardanzas?», «porcentaje de 5.º A en noviembre» | `api.estadisticas` | Estadísticas |
| 8 | Estudiante: mes | «¿Cuántas faltas tiene este mes?», «¿su porcentaje?», «¿tiene justificaciones?» | `api.estudiante_mes` | Calendario de la ficha |
| 9 | Estudiante: día | «¿Vino hoy? ¿A qué hora llegó?», «quiero justificar su falta del jueves» | Día del estudiante (corrección) | Corregir asistencia con estudiante y fecha |
| 10 | Estudiante: situación | «¿Está suspendido?», «¿su carnet está activo?» | Suspensiones vigentes y credenciales | Ficha |
| 11 | Alertas | «¿Hay alertas nuevas?», «¿este estudiante tiene alertas?» | Bandeja de alertas | Alertas |
| 12 | Salidas y fuera | «¿Quiénes salieron antes hoy?», «¿quién está fuera ahora?» | Movimientos (`/movimientos/fuera`) | Movimientos |
| 13 | Cierres pendientes | «¿Falta cerrar algún día?», «¿falta cerrar el mes?» | Cierres diarios y mensuales pendientes | Cierre |
| 14 | Casos en revisión | «¿Hay casos en revisión?» | Casos en revisión | Casos |
| 15 | Solicitudes de familias | «¿Hay solicitudes por aprobar?» | Bandeja de vínculos | Bandeja |
| 16 | Estudiantes sin aula | «¿Hay estudiantes sin aula?» | Estudiantes sin asignación | Sin aula |
| 17 | Calendario | «¿Mañana hay clases?», «¿el lunes es feriado?» | Calendario del año | Calendario |
| 18 | Horario | «¿A qué hora es la entrada? ¿Cuánta tolerancia hay?» | Horario vigente | Horarios |
| 19 | Reporte mensual | «Dame el reporte de noviembre de 5.º A» | — | Reporte mensual con aula y mes |
| 20 | Ayuda | «¿Cómo justifico una falta?», «¿qué hago si no hay internet?», «¿qué significa J, U o sin registro?», «¿cómo registro un ingreso a mano?», «¿cómo imprimo carnets?», «¿cómo apruebo a un apoderado?» | Capítulos de la ayuda | Capítulo y pantalla |
| — | No permitida / no entendida | Notas, conducta, datos personales; frases fuera de la lista | — | Sugerencias |

### 6.18 Patrones de asistencia (F18, solo demostración)

Parte del **análisis de asistencia** con IA (N-234): qué es **lo habitual** (patrones, aquí), qué se sale de lo habitual (alertas de F14, §6.16) y qué podría pasar (predicción, F19). Los patrones son **tipos nuevos de alerta** con todo el ciclo de F14 (ADR-19). **Solo para la sustentación del 07-12-2026, con datos simulados:** esta rama no se fusiona ni se publica (N-237). Nunca es un diagnóstico, una sanción ni un aviso a la familia; siempre decide una persona.

| ID | Requisito y criterio mínimo |
|---|---|
| RF-PAT-01 | **Día de la semana (P1):** faltas sin justificar o tardanzas concentradas en un día de la semana, frente a su propio ritmo de los demás días (contraído hacia el aula) y frente a su aula ese mismo día. Mínimo de 6 días de ese día de la semana y 3 eventos, el doble de lo esperado y una probabilidad de azar ≤ 0,01 ya corregida por los cinco días (N-234, N-236). Tipos `DIA_FALTAS` y `DIA_TARDANZAS`. |
| RF-PAT-02 | **Faltan juntos (P3):** dos estudiantes de la misma aula que faltan sin justificar los mismos días: al menos 4 coincidencias, al menos la mitad de las faltas del que falta menos y una probabilidad de azar ≤ 0,02 ya corregida por todos los pares del aula (N-234, N-236). Tipo `FALTAN_JUNTOS`; lo ven **solo el administrador y el auxiliar** (N-235). |
| RF-PAT-03 | **Datos y explicación:** los días evaluables de F14 (RF-ALE-02) de lunes a viernes, sin los días atípicos del aula, en los últimos 120 días evaluables de cada estudiante. Cada patrón dice las cifras («faltó 12 de 24 lunes; los demás días, 1 de cada 20») y cuántas veces pasaría por azar; las cifras guardadas no llevan nombres. Nivel **MEDIA** (N-236). Revisado o descartado, no vuelve a abrirse en 30 días; abierto, admite el doble del umbral antes de caducar (N-238). |
| RF-PAT-04 | **Dónde se ven:** en la bandeja de alertas (filtro por tipo), su detalle, el bloque de alertas de la ficha y el **calendario de la ficha con los días del patrón marcados** (N-234). |
| RF-PAT-05 | **Medición con datos simulados:** un generador reproducible de perfiles de estudiante (`backend/scripts/simulacion_asistencia.py`, con sus pruebas en `backend/tests/scripts/`) guarda la verdad de cada uno; se informan aciertos, omitidos y falsas alarmas (N-237). La ejecución nocturna tiene un único punto de extensión, `app.analisis_extra`, para que F19 no copie `app.alertas_ejecutar`. |

### 6.19 Predicción del riesgo de inasistencia (F19, solo demostración)

Tercer paso del **análisis de asistencia** (N-234): qué podría pasar. Un modelo **entrenado con datos simulados** (N-240, ADR-20) estima cada noche, para cada estudiante con 40 días evaluables o más, la probabilidad de acumular **3 o más faltas sin justificar en sus próximos 20 días evaluables**. Es una **lista para decidir a quién mirar primero**, no una alerta: no abre nada, no avisa, no cambia la asistencia y la familia no la ve. **Solo para la sustentación del 07-12-2026** (N-237); la pantalla dice siempre que el modelo se entrenó con datos simulados.

| ID | Requisito y criterio mínimo |
|---|---|
| RF-PRE-01 | **Qué se predice:** probabilidad de 3 o más faltas sin justificar en los 20 días evaluables siguientes, mostrada como riesgo **alto** (≥ 0,4), **medio** (≥ 0,2) o **bajo**, con el porcentaje y los **3 factores** que más pesan, cada uno con su valor y si sube o baja el riesgo (N-239). |
| RF-PRE-02 | **Con qué:** regresión logística sobre 8 características de días evaluables del estudiante (faltas en sus últimos 10, 20 y 40 días, racha, tardanzas, días desde la última falta, faltas concentradas en un día de la semana y faltas del resto del aula; sin combinaciones lineales de otras). La misma definición en Python (`backend/scripts/riesgo_caracteristicas.py`) y en SQL (`app.riesgo_caracteristicas`), comprobada con `comprobar_riesgo_sql.py` (N-239). |
| RF-PRE-03 | **Entrenamiento y modelo:** se entrena una vez en la PC con `scikit-learn` sobre la población simulada (`entrenar_riesgo.py`), con separación por tiempo y comparación obligatoria con la regla simple «faltó 2 o más en las últimas 4 semanas»; los coeficientes desescalados, las métricas (AUC, precisión, exhaustividad, calibración) y el origen de los datos (`SIMULADOS`) quedan versionados en `app.prediccion_modelo`; un solo modelo activo (N-240). |
| RF-PRE-04 | **Dónde se ve y quién:** lista «Riesgo estimado» (alto y medio por defecto, filtro por aula, casilla para el bajo, resumen de evaluados y «Cómo se calcula y qué tan bien acierta») y bloque en la ficha. Administrador y auxiliar, todo; el tutor, su aula; el docente de curso y la familia, nada (mismo ámbito que las alertas). Aviso permanente «modelo entrenado con datos simulados». |
| RF-PRE-05 | **Cálculo y apagado:** la puntuación corre en SQL en la tarea nocturna de las 20:30 y con «Recalcular ahora», a través de `app.analisis_extra`; guarda el último riesgo por estudiante (`app.prediccion_estudiante`) con el aula vigente y quita a quien deja el año. Interruptor `prediccion_activa` **apagado por defecto**; solo la demostración lo enciende (N-241). |

## 7. Reglas temporales, clasificación y estados

### 7.1 Tiempo

- Los instantes se guardan en UTC (`timestamptz`) y se muestran en `America/Lima`.
- La **fecha escolar** la calcula la base de datos con la zona configurada. El frontend nunca calcula la fecha oficial.
- La hora del servidor es la autoridad en línea. Una hora histórica solo entra por carga manual o regularización con motivo.
- Rangos internos semiabiertos `[inicio, fin)`. La interfaz muestra fechas inclusivas.

### 7.2 Calendario

- **Patrón base:** lunes a viernes lectivos entre el inicio y el fin del año escolar.
- **Excepciones por fecha** con alcance `INSTITUCION`, `GRADO` o `AULA`:
  - `NO_LECTIVO` (feriado, vacaciones, cancelación previa);
  - `JORNADA_ESPECIAL` (lectiva, también sábado o domingo, con horario propio opcional);
  - `INTERRUPCION` (después del inicio: hora y alcance; informativa).
- **Precedencia:** fecha y aula > fecha y grado > fecha e institución > patrón base. El bloqueo administrativo siempre prevalece. Dos reglas de la misma prioridad que se superponen se rechazan.
- Un cambio que afecta fechas con registros genera un **caso en revisión** y no recalcula en silencio. Si la fecha está en un mes cerrado, se rechaza.

### 7.3 Horarios

- **Horario general versionado** con `vigente_desde` (instante). Campos y validación:

  `apertura ≤ entrada ≤ entrada + tolerancia < límite_QR` · `tolerancia ≥ 0` · `salida_regular < fin_salida`

- Valores de referencia del turno: apertura 07:15, límite QR 07:45, salida regular 14:45. La entrada, la tolerancia y el fin de salida se configuran al instalar.
- **Excepciones de horario por fecha** con el mismo alcance y precedencia que el calendario (por ejemplo, una jornada especial con entrada a las 09:00).
- Un cambio durante el día rige para las operaciones siguientes. Cada estado diario guarda la versión de horario aplicada y nada se reclasifica.

### 7.4 Ventanas

| Operación | Ventana | Fuera de ventana |
|---|---|---|
| Ingreso QR | `[apertura, límite_QR)` | Rechazo, salvo habilitación excepcional vigente |
| Ingreso manual | Cualquier hora de un día lectivo ≤ hoy, en un periodo abierto | — (no lo limita la ventana QR) |
| Cierre diario (hoy) | Hora actual `> entrada + tolerancia` | Rechazo, también en el instante exacto |
| Cierre diario (días pasados) | Siempre, si el mes está abierto | Nunca para días futuros |
| Salida regular QR o manual | `[salida_regular, fin_salida)` | Antes: «use salida anticipada» (en C1, salida manual con motivo). Después: solo manual con motivo |
| Salida anticipada, retorno, permanencia (E2) | Según su autorización | — |

### 7.5 Clasificación y precedencia (decidido)

**Resultado base** del día, según la evidencia, de mayor a menor fuerza:

1. **Regularización manual de presencia** (`.`, T) o **presencia confirmada**. Fija el resultado. Un QR posterior responde «ya registrado manualmente» y no cambia nada.
2. **Ingreso físico** (QR o manual con hora). QR: clasificación según el horario. Manual: la que elige el auxiliar.
3. **Regularización manual «Ausente».** Un ingreso físico posterior la reemplaza: se acepta el hecho, se advierte y se clasifica según el horario.
4. **F derivada del cierre.** Un ingreso físico posterior la reemplaza.
5. **Sin evidencia:** «pendiente de cierre». Nunca es F automática antes del cierre.

**Transformación por justificación** (después del resultado base, con cualquier origen): F → J y T → U según el alcance. El puntual nunca cambia. Anular la justificación revierte la transformación.

| Caso | Resultado |
|---|---|
| «Ausente» manual a las 07:35 y QR a las 07:40 | Se acepta el ingreso con advertencia; clasificación según el horario (T si ya pasó la tolerancia) |
| «Puntual» manual o presencia confirmada, y QR posterior | «Ya registrado manualmente» (hora y autor); sin cambios |
| QR y QR otra vez (misma o distinta laptop) | «Duplicado: ingreso registrado a las HH:MM»; sin cambios |
| F del cierre y QR posterior dentro de la ventana | T o U |
| F del cierre y justificación posterior | J |
| «Ausente» manual y justificación posterior | J |
| «Tarde» manual y justificación de tardanza | U |
| «Puntual» manual y justificación posterior | Se mantiene `.` |
| Se deshace el cierre | Solo las F y J **con origen en el cierre** vuelven a pendiente |
| Presencia confirmada sin hora | Pendiente de puntualidad hasta regularizar; bloquea el cierre mensual |

**Implementación:** el estado diario guarda `resultado_base`, `origen` (`QR`, `MANUAL`, `PRESENCIA`, `REGULARIZACION`, `CIERRE`), `cierre_id`, versión de horario, justificación aplicada y `clasificacion_final`. Una **única función SQL** recalcula el estado de un estudiante y una fecha. Todas las operaciones la invocan, y las estadísticas, el reporte y la relación diaria leen de la misma fuente.

**Concurrencia ingreso y cierre:** bloqueo de fila por estudiante y fecha. El cierre inserta F solo donde no hay estado. El ingreso puede reemplazar una F de origen `CIERRE`. Así, las dos órdenes de ejecución llegan al mismo resultado.

### 7.6 Registro manual

- El auxiliar **elige siempre** la clasificación. No hay opción preseleccionada ni cálculo automático.
- Motivo **opcional** en el registro manual del momento (ingreso o salida). Catálogo: olvidó el carnet, carnet dañado, falla de cámara o lector, carga de contingencia, otro; más una nota libre. Puede volverse obligatorio más adelante si lo piden.
- Siguen siendo **obligatorios** el motivo y el fundamento cuando se **modifica** algo existente: regularizaciones, correcciones, anulaciones, reaperturas, deshacer un cierre y la salida fuera de ventana de C1 (invariante 10).
- Conserva la hora real si se conoce, o «desconocida», separada de la hora de carga.
- Nunca crea un ingreso físico para F o J.
- Respeta asignación, calendario, suspensión, bloqueos y periodos cerrados.

### 7.7 Cierre diario

- Unidad: aula y fecha.
- El cierre de grado o secundaria procesa aula por aula e informa el resultado de cada una.
- Es idempotente: reintentar no duplica ni altera aulas ya cerradas.
- Se registra la modalidad (manual o automática), el responsable o el proceso, y las horas prevista y efectiva.

### 7.8 Cierre mensual

- Por aula, solo después de terminar el mes.
- Requisitos: días exigibles cerrados y ninguna clasificación pendiente.
- La instantánea y el estado de cierre se confirman en la misma transacción.
- La reapertura la hace el administrador con motivo. La versión anterior queda como sustituida y el siguiente cierre genera otra.
- El cierre mensual es el límite ordinario para justificar y para cargar la contingencia en papel.

### 7.9 Año escolar (Q13 y Q26 son compatibles)

| Estado | Marcación ordinaria | Correcciones, justificaciones y cierres | Cómo se llega |
|---|---|---|---|
| `PREPARACION` | No | Se preparan aulas y asignaciones | Creación |
| `ACTIVO` (solo uno) | Sí | Sí | Activación por el administrador |
| `EN_CIERRE` | No | Sí, mientras sus meses estén abiertos | Al activar el año siguiente |
| `CERRADO` | No | No | El administrador lo cierra; **exige todos los meses cerrados** |
| `REABIERTO` | No | Solo en los meses que se reabran explícitamente | El administrador, con motivo |

El auxiliar puede seguir trabajando en un año `EN_CIERRE`. Un año solo se cierra cuando ya no queda nada abierto.

**Año limpiado (N-191):** no es un estado nuevo; un año `CERRADO` que ya pasó por la limpieza (sección 11.4) queda marcado (`limpiado_en`, quién, exportación) y **no se puede reabrir**.

**Activación del año siguiente (N-34):** el año siguiente se activa **desde el día siguiente a la fecha de fin del año activo** (fecha escolar posterior a su fin). Antes de esa fecha se rechaza, porque pasaría a `EN_CIERRE` un año que todavía está en curso; el año nuevo se prepara en `PREPARACION` (aulas, asignaciones, nómina) sin activarlo. La marcación del día solo se admite en el año `ACTIVO`; en `EN_CIERRE` y `REABIERTO` solo se trabaja sobre fechas pasadas, con las reglas del mes cerrado.

### 7.10 Permanencia (separada de la clasificación)

Estados: `SIN_INGRESO`, `DENTRO`, `FUERA_TEMPORAL`, `SALIDA_DEFINITIVA`, `SALIDA_AUTOMATICA_NO_CONFIRMADA`.

| Transición | Condición |
|---|---|
| `SIN_INGRESO → DENTRO` | Ingreso o presencia confirmada |
| `DENTRO → FUERA_TEMPORAL` | Salida temporal autorizada |
| `FUERA_TEMPORAL → DENTRO` | Retorno vinculado |
| `DENTRO → SALIDA_DEFINITIVA` | Salida regular, anticipada o manual con motivo |
| `DENTRO → SALIDA_AUTOMATICA_NO_CONFIRMADA` | Proceso automático elegible |
| `SALIDA_AUTOMATICA_NO_CONFIRMADA → SALIDA_DEFINITIVA` | Confirmación observada (se conservan ambos hechos) |
| `SALIDA_DEFINITIVA → DENTRO` | Reingreso excepcional autorizado |

«Dentro» significa que hay ingreso sin salida registrada, no que se conozca la ubicación física actual.

## 8. Requisitos no funcionales

Son objetivos de aceptación, no mediciones ya obtenidas.

| ID | Objetivo | Verificación |
|---|---|---|
| RNF-01 | Integridad: cero duplicados lógicos y cero asignaciones superpuestas, también bajo concurrencia | pgTAP y pruebas concurrentes en PostgreSQL real |
| RNF-02 | Autorización por operación y ámbito, denegada por defecto | Matriz positiva y negativa, incluida la invocación directa de RPC |
| RNF-03 | La revocación rige en la siguiente solicitud | Sesión abierta en otro navegador |
| RNF-04 | HTTPS; ningún secreto en el repositorio, el cliente ni los logs | Escaneo de secretos en CI |
| RNF-05 | Auditoría en la misma transacción y no editable | Un fallo no deja cambios sin auditoría |
| RNF-06 | Marcación: p95 ≤ 3 s desde la lectura hasta el resultado visible (backend despierto) | Prueba con 3 a 5 puestos |
| RNF-07 | ~~5 comandos por segundo durante 10 min, con 600 identidades sintéticas, sin pérdidas~~ **Retirado el 29-11-2026 (N-228)** | — (trabajo futuro) |
| RNF-08 | Consultas paginadas: p95 ≤ 2 s para 50 filas; conteos completos | Medición desde el cliente |
| RNF-09 | Importar o exportar no frena el escaneo | Ensayo simultáneo |
| RNF-10 | Las tareas programadas se recuperan sin duplicar efectos | Detener e interrumpir y luego reintentar |
| RNF-11 | Respaldo diario y restauración ensayada (sección 12.3) | Restauración cronometrada |
| RNF-12 | Uso con teclado, mensajes claros sin depender del color, WCAG 2.1 AA en los flujos principales | Revisión manual y prueba con el auxiliar |
| RNF-13 | **Compatibilidad: Windows 10 con Chrome y Edge** (prioritarios), más Firefox; las dos últimas versiones mayores. Cámara integrada o externa y lector QR USB. Para apoderados, también Android e iOS (Safari) | Matriz de pruebas |
| RNF-14 | Construcción reproducible: lockfiles y migraciones versionadas | Instalación limpia en CI |
| RNF-15 | Mantenibilidad: módulos sin ciclos, contratos tipados, una autoridad por regla | Revisión y CI |
| RNF-16 | Observabilidad sin datos sensibles: logs JSON con `request_id`, sin tokens ni documentos | Revisión de logs |
| RNF-17 | Límites de archivos y peticiones; las exportaciones no ejecutan fórmulas | Pruebas de rechazo |
| RNF-18 | Dentro de los límites del plan gratuito (sección 12) | Panel de uso mensual |

## 9. Arquitectura

### 9.1 Forma del sistema

```mermaid
flowchart TB
    U[Personal / Apoderado] --> SPA[SPA React + TypeScript<br/>hosting estático gratuito]
    SPA --> AUTH[Supabase Auth]
    SPA -->|/api mismo origen vía rewrite| API[FastAPI]
    API -->|JWT del usuario| RPC[(PostgreSQL / Supabase<br/>esquema api: funciones<br/>esquema app: tablas privadas)]
    API -->|clave privilegiada solo para invitar| AUTH
    CRON[pg_cron] --> RPC
    RPC --> OUTBOX[outbox E3]
    OUTBOX --> PUSH[Despacho Web Push E3]
```

- El navegador usa Supabase **solo para autenticarse**. Todo dato del dominio pasa por FastAPI.
- FastAPI valida la sesión y la inactividad, aplica los contratos HTTP y procesa archivos (PDF) y exportaciones.
- **Las reglas viven en las RPC**, que se ejecutan con el JWT del usuario.
- Las tareas programadas son funciones SQL que ejecuta `pg_cron`, con el actor `SISTEMA`.

### 9.2 Módulos

| Módulo | Responsabilidad |
|---|---|
| `access` | Cuentas de personal, roles, asignaciones docentes, sesiones e inactividad, invitaciones |
| `school` | Años y sus estados, aulas, calendario, horarios, bloqueos, habilitaciones, información institucional |
| `students` | Identidad, ID de estudiante, documentos, asignaciones, causas de término |
| `imports` | Lectura de PDF, vista previa y confirmación (usa `students`) |
| `credentials` | Emisión, lotes, reposición, exportación PDF |
| `attendance` | Ingreso, salida, movimientos, estado diario, justificaciones, regularizaciones, suspensiones, cierres diario y mensual, casos en revisión |
| `reporting` | Relación diaria, reporte mensual (lee versiones), estadísticas, actividad |
| `incidents` | Incidencias docentes (E2) |
| `guardians` | Cuentas de familia y vínculos (E3) |
| `notifications` | Outbox, suscripciones, adaptadores de canal (E3) |
| `audit` | Consulta de auditoría (la escritura ocurre dentro de cada RPC) |
| `alerts` | Alertas tempranas de patrones de asistencia (F14, §6.16): detección en SQL, bandeja, revisión y descarte |

**Regla contra ciclos.** Las reglas transversales (fecha escolar, asignación vigente en una fecha, periodo abierto, autorización, auditoría y recálculo del estado diario) son **funciones SQL del núcleo**, en el esquema `app`, que todas las RPC invocan. Los módulos de Python **no se llaman entre sí para validar reglas**. Solo consumen contratos de lectura, en este orden: `access → school → students → credentials/imports → attendance → reporting/incidents/guardians/notifications/alerts`.

### 9.3 Capas

- **Página o componente:** presentación y accesibilidad. No decide permisos ni recalcula estados oficiales.
- **Hook de funcionalidad:** carga, cancelación y estado de la pantalla.
- **Cliente API:** transporte, plazo máximo (`withRequestDeadline`), traducción de errores. **Nunca reintenta escrituras sin `operation_id`.**
- **Router de FastAPI:** contrato HTTP, validación estructural, sesión, inactividad y `request_id`.
- **Servicio:** coordina una operación. Un cambio atómico es **una sola** RPC.
- **Repositorio o adaptador:** llama a la RPC o al proveedor. No decide permisos.
- **PostgreSQL:** restricciones, RPC transaccionales, RLS como defensa adicional y auditoría.

### 9.4 Una autoridad por regla

| Regla | Autoridad | Réplicas permitidas |
|---|---|---|
| Unicidad, solapes, secuencias, periodos, auditoría | PostgreSQL | Mensajes preventivos en la interfaz |
| Clasificación del día | Función SQL única de recálculo | La interfaz solo la muestra |
| Permisos | RPC con `auth.uid()` | La interfaz solo los usa como guía |
| Extracción del PDF | Adaptador de Python + validación en SQL al confirmar | La vista previa reutiliza el validador |
| Porcentajes | Función SQL de conteos (misma fuente que reportes) | La interfaz solo da formato |
| Reporte definitivo | Versión de cierre mensual | Excel y pantalla usan la misma versión |

### 9.5 Comando de marcación

1. El cliente genera un `operation_id` (UUID) para cada intento y lo reutiliza al reintentar.
2. La API valida la sesión, la inactividad y el formato. El actor sale del JWT.
3. La RPC bloquea la fila estudiante-fecha, comprueba el `operation_id`, revalida credencial, asignación, calendario, horario, bloqueo, suspensión y periodo, crea el hecho, recalcula el estado, audita y (en E3) inserta en el outbox. Todo en **una transacción**.
4. Misma clave y mismo contenido: devuelve el resultado anterior. Misma clave con otro contenido: conflicto. Otra clave para un ingreso ya registrado: «duplicado» o «ya registrado manualmente».
5. Si la red falla, el cliente muestra **«incierto»** y consulta el resultado con el mismo `operation_id`.

### 9.6 Tareas programadas y outbox

- `pg_cron` ejecuta funciones SQL idempotentes (cierre automático y salida automática en E2; mantenimiento) con clave única `tarea + fecha + ámbito`.
- Se guardan la hora prevista, la efectiva, el resultado y el error.
- Si una tarea se recupera atrasada, evalúa la situación a la hora prevista **usando el historial**; si no puede determinarla con certeza, crea un caso en revisión.
- Outbox (E3): se inserta en la transacción del hecho. **Despacho de Web Push (decidido, N-08):**
  - lo hace una **Supabase Edge Function** que invoca `pg_cron` cada minuto durante el horario escolar (aproximadamente de 06:00 a 20:00);
  - la función solo **reclama** los avisos mediante una RPC (con plazo de reclamo), firma con VAPID, envía y registra el resultado;
  - las reglas de elegibilidad (vínculo vigente, suscripción válida) se comprueban en SQL al reclamar;
  - no depende del backend de Render, que puede estar dormido, y su volumen (unas 25 mil invocaciones al mes) está dentro del plan gratuito;
  - entrega al menos una vez, con deduplicación.
- Reglas del outbox (F11d): **N-145** a **N-155**. Web Push (F11e): **N-156** a **N-165**.
- **Alertas de asistencia (F14):** `pg_cron` ejecuta a diario (20:30 de Lima) la detección de patrones con actor SISTEMA, registro de la ejecución y aviso de fallo a los administradores; también se ejecuta bajo demanda desde la bandeja. Dos ejecuciones a la vez se serializan. Reglas: **N-203** a **N-208**.

### 9.7 Contratos HTTP

- Prefijo `/api/v1`.
- Las respuestas de comando incluyen `operation_id`, `result` (código estable), fecha escolar, datos confirmados y advertencias.
- Los errores incluyen código estable, mensaje en español, `request_id` y detalle sanitizado.
- Los listados tienen tamaño máximo, orden estable y conteo real.
- El contrato OpenAPI se exporta a `contracts/openapi.json` y se compara en CI.

## 10. Modelo de datos

Es un modelo lógico. Los nombres físicos se fijan en las migraciones (en español o inglés, de forma consistente; ver la sección 14). Todas las tablas están en el esquema `app`.

| Grupo | Entidades y reglas físicas decididas |
|---|---|
| Configuración | `institucion` (fila única: zona horaria, número y nombre de la IE, código modular, código y nombre de la DRE, código y nombre de la UGEL, gestión, nivel, turno, ubicación, logo) |
| Acceso | `cuenta` (enlazada a `auth.users`, tipo `PERSONAL` o `FAMILIA`, estado), `cuenta_rol` (rol, vigencia), `asignacion_docente` (aula, tipo `CURSO` o `TUTORIA`, rango), `sesion_actividad` (`session_id` del JWT y `ultima_actividad_humana`), fila guardiana para la regla de administrador activo |
| Año y aulas | `anio_escolar` (rango, estado; índice único parcial para `ACTIVO`), `aula` (año, grado, sección; único), `grado` (catálogo 1–5) |
| Calendario y horario | `calendario_excepcion` (fecha, alcance, tipo, horario opcional; sin superposición de igual prioridad), `horario_version` (valores, `vigente_desde`, autor), `horario_excepcion` |
| Bloqueos | `bloqueo` y `habilitacion` (operación, medio, alcance, rango, motivo) |
| Estudiantes | `estudiante` (UUID, `id_estudiante` `EST-000001` de secuencia única y nunca reutilizada, apellidos, nombres, fecha de nacimiento, visible solo para administrador y auxiliar), `documento_estudiante` (tipo, número en texto, vigencia; único por tipo y número), `causa_termino` (catálogo) |
| Asignación | `asignacion_estudiante` (estudiante, aula, `[inicio, fin)`, causa; `EXCLUDE USING gist` contra superposición; rango dentro del año) |
| Importación | `lote_importacion` (contexto, autor, huella del archivo, resumen) y `lote_fila` (resultado por fila, fecha efectiva). Nunca se guarda el PDF |
| Carnets | `credencial` (estudiante, `token_hash` único, estado, motivo, credencial anterior, lote; **índice único parcial: una activa por estudiante**), `lote_credencial` |
| Hechos | `hecho_asistencia` (estudiante, fecha escolar, tipo: `INGRESO`, `PRESENCIA_CONFIRMADA`, `SALIDA_REGULAR`, `SALIDA_MANUAL`, `SALIDA_ANTICIPADA`, `SALIDA_TEMPORAL`, `RETORNO`, `REINGRESO`, `SALIDA_AUTOMATICA`, `CONFIRMACION_SALIDA`; origen `QR`, `MANUAL` o `SISTEMA`; horas observada, registrada y programada; actor; `operation_id` único; autorización y hecho relacionado). **Índice único parcial**: un `INGRESO` o `PRESENCIA_CONFIRMADA` por estudiante y fecha |
| Estado diario | `estado_diario` (único por estudiante y fecha; asignación aplicada, `resultado_base`, `origen`, `cierre_id`, versión de horario, justificación aplicada, `clasificacion_final`, condición pendiente o no evaluable) y `estado_diario_historial` (solo inserciones) |
| Autorizaciones | `autorizacion_movimiento` (tipo, estudiantes, motivo, quién autoriza en texto, responsable, vigencia, hora prevista) — E2 |
| Suspensiones | `suspension` (estudiante, rango, referencia, motivo, levantamiento) y `suspension_excepcion` |
| Justificaciones | `justificacion` (estudiante, fechas, alcance `FALTA`/`TARDANZA`/`AMBAS`, referencia, estado, anulación) |
| Regularización | `regularizacion` (estudiante, fecha, valores anterior y nuevo, motivo, fundamento, hora de comprobación) |
| Cierres | `cierre_diario` (aula, fecha, modalidad, horas prevista y efectiva, responsable, deshecho), `cierre_mensual` (aula, mes, versión, estado, reapertura) y `cierre_mensual_fila` (instantánea con nombres, documento, orden y resultado por día) |
| Revisión | `caso_revision` (tipo, referencias, estado, resolución) |
| Avisos internos | `aviso_interno` (destinatario, tipo, referencia, leído) |
| Alertas (F14) | `alerta_configuracion` (fila única: activa, ventanas, mínimos, umbrales), `alerta_asistencia` (tipo, estudiante o aula, año, estado `ABIERTA`/`REVISADA`/`DESCARTADA`/`CADUCADA`, nivel, periodo, cifras, explicación, revisión y motivos; **índice único parcial: una abierta por tipo y estudiante o aula**) y `alerta_ejecucion` (instante, origen, evaluados, nuevas, actualizadas, caducadas, duración, error) |
| Incidencias (E2) | `incidencia`, `incidencia_estudiante`, `incidencia_destinatario`, `incidencia_evento` |
| Familia (E3) | `vinculo_apoderado` (cuenta, estudiante, datos de la solicitud, estado, verificador), `suscripcion` (apoderado, canal, datos de destino protegidos, estado), `outbox` (estudiante, fecha, tipo, corrección, códigos sin nombres, clave de deduplicación, vencimiento; N-145 a N-153) y `entrega` (aviso, suscripción, estado, intentos, plazo de reclamo; única por aviso y suscripción) |
| Operación | `operacion_idempotente` (clave, actor, huella, resultado), `tarea_ejecucion` (tarea, ámbito, horas prevista y efectiva, intentos, resultado) |
| Auditoría | `auditoria` (tipo de actor `USUARIO` o `SISTEMA`, actor, acción, entidad, motivo, antes y después, instante, `request_id`); sin `UPDATE` ni `DELETE` para la aplicación |

**Estimación de tamaño** (para el plan gratuito de 500 MB): unas 600 personas × 200 días × 3–4 filas ≈ 150 a 250 MB por año, con índices y auditoría. Caben unos 2 años completos. Hay que planificar la exportación y limpieza de años cerrados para el **segundo o tercer año** (sección 11.4).

## 11. Seguridad y privacidad

### 11.1 Base de datos (lecciones del proyecto anterior, migración 032)

- Las tablas viven en el esquema `app`, que **no se expone**. Solo `api` (funciones) está expuesto.
- Supabase concede por defecto privilegios amplios en `public` (incluido `TRUNCATE`, que **RLS no protege**), y PostgreSQL da `EXECUTE` a `PUBLIC` en cada función nueva.
- **Regla de cada migración:** `REVOKE ALL … FROM PUBLIC, anon, authenticated` y luego `GRANT` explícito y mínimo. Una prueba pgTAP falla si alguna función o tabla queda expuesta.
- Funciones `SECURITY DEFINER` con `SET search_path = ''` y nombres cualificados.
- RLS activado en todas las tablas como defensa adicional.
- Rol de migraciones separado del de ejecución.

### 11.2 Sesiones y cuentas

- JWT del usuario en cada RPC.
- Inactividad en el servidor mediante `sesion_actividad`: **ocho horas** para el personal y **siete días** para las cuentas solo de familia (N-227, N-143).
- Limpieza al cerrar sesión.
- CSP estricta, sin HTML arbitrario y sin tokens en URL ni logs.
- Respuestas neutras al recuperar contraseña.
- Creación de cuenta y perfil atómica (trigger sobre `auth.users`) o con conciliación.

### 11.3 QR, archivos y exportaciones

- El QR puede copiarse; no es una garantía biométrica. El auxiliar ve el nombre y el ID en cada escaneo.
- El token en claro existe solo al emitir y dentro del PDF descargado.
- El PDF de nómina se procesa con límites y tiempo máximo, y se borra.
- Las exportaciones escriben texto (nunca fórmulas), se descargan con `Cache-Control: no-store` y llevan filtros, fecha y versión.

### 11.4 Datos personales, conservación y limpieza (respuesta a Q43)

La instantánea mensual guarda nombres y documentos, y eso choca con una futura limpieza. Solución decidida:

1. Las filas de la instantánea guardan el **UUID del estudiante** y los datos de presentación (nombres, documento, orden) en columnas separadas.
2. **Antes de limpiar un año cerrado**, se exportan sus reportes definitivos (Excel) y la institución los archiva fuera del sistema. La exportación se verifica.
3. La limpieza **seudonimiza** (vacía nombres y documentos de las instantáneas) o borra el año completo según la política. Los conteos estadísticos agregados pueden conservarse.
4. Nunca se borran los datos de los estudiantes que continúan, sus carnets vigentes ni sus vínculos familiares.
5. **Conservación propuesta (N-09):**
   - en línea quedan el año actual y los **años cerrados que la institución elija: ninguno, el último o los dos últimos** (N-224). El valor inicial es dos; lo cambia el administrador, con motivo y auditoría;
   - los años más antiguos se exportan (reportes definitivos en Excel y respaldo cifrado custodiado por el CIST) y luego se seudonimizan o eliminan, siempre con autorización del administrador;
   - la decisión final la ratifica la institución antes de la **primera limpieza**, que no ocurrirá antes de 2028. Hasta entonces no se borra nada;
   - el sistema avisa al administrador cuando la base supera el **70 % del límite** del plan.

   El registro oficial de matrícula es SIAGIE: este sistema es una herramienta auxiliar de asistencia.

No se afirma el cumplimiento automático de la Ley N.º 29733. La institución valida la finalidad y la conservación.

### 11.5 Familia (E3)

- La solicitud combina ID de estudiante, grado y sección, más los datos del solicitante.
- La aprobación humana es obligatoria.
- Los mensajes de rechazo son genéricos.
- El texto del aviso push es mínimo en la pantalla bloqueada.
- Los datos de suscripción están protegidos.

## 12. Infraestructura 100 % gratuita

> Los límites de los planes gratuitos cambian. Hay que **verificarlos al configurar cada servicio** y anotarlos en `docs/operacion/`.

### 12.1 Servicios elegidos

| Pieza | Servicio gratuito propuesto | Condición o mitigación |
|---|---|---|
| Base de datos y Auth | **Supabase Free** (PostgreSQL, Auth, `pg_cron`), región São Paulo | Pausa los proyectos inactivos durante unos 7 días: el uso diario lo evita; en vacaciones, un ping semanal programado (GitHub Actions). Unos 500 MB: ver la estimación de la sección 10. Creación y configuración: `docs/operacion/supabase-nube.md`. Migraciones con `supabase db push`; la configuración de Auth y de la API se hace en el panel (no con `config push`, que subiría la configuración local). Verificación de seguridad de solo lectura: `supabase/verificaciones/seguridad.sql`. |
| Frontend | **Cloudflare Pages** (o Netlify o Vercel) | Sitio estático. *Rewrite* `/api/*` hacia el backend para tener un mismo origen y evitar CORS. |
| Backend FastAPI | **Render Free** (o un equivalente con contenedor gratuito) | **Se duerme tras unos 15 minutos sin tráfico** y tarda en despertar (medio minuto o más). Mitigación: ping externo cada 10 minutos **las 24 horas** en cron-job.org (el flujo «Mantener activo» de GitHub solo lo complementa: corre los días lectivos y, en la práctica, 2 o 3 veces al día), **directamente a la dirección de Render**: su propia Cloudflare a veces responde a la función de Pages con un desafío en vez de pasar la petición, y la función lo reintenta (`docs/operacion/despliegue.md`, «Problemas conocidos»). El ping mantiene despierta la API, pero no la despierta: para eso está el botón «Iniciar el sistema» (N-221). Las tareas programadas no dependen de este servicio (las ejecuta `pg_cron`). |
| Correo | **Brevo Free** (unos 300 correos al día) como SMTP de Supabase Auth | Ya se usó antes. Configurar SPF y DKIM si hay dominio. |
| Web Push (E3) | VAPID propio (sin costo) y la Edge Function `despacho-avisos` de Supabase | Sin proveedor de pago. La función solo se invoca si hay avisos pendientes, de 06:00 a 20:00 (N-160). Configuración: `docs/operacion/web-push.md` |
| Monitoreo | UptimeRobot o cron-job.org | Alerta por correo al responsable. |
| Repositorio y CI | GitHub (gratuito) | Ningún dato real en el repositorio ni en los artefactos de CI. |
| Asistente de consultas (F17) | **Cloudflare Workers AI** (10 000 neuronas al día, se reinicia a las 19:00 de Lima), en la misma cuenta del sitio | Solo recibe la frase filtrada (RF-ASE-02, ADR-18); no entrena con ella ni la conserva. Sin cupo o sin servicio, botones de preguntas frecuentes (RF-ASE-08). |

### 12.2 Consecuencias aceptadas

- El primer acceso del día puede tardar si el backend estaba dormido: el ping de **24 horas** reduce el riesgo, pero no lo elimina (el 13-11-2026 la API durmió de noche). El botón «Iniciar el sistema» (N-221) permite despertarla desde el sitio.
- Sin SLA: la contingencia en papel (RF-ASI-15) es obligatoria.
- WhatsApp y SMS tienen costo: quedan fuera mientras no haya presupuesto.

### 12.3 Respaldo (el plan gratuito no garantiza respaldos descargables)

- **Respaldo diario** con `pg_dump`. Lo ejecuta un script programado en una PC del colegio (Programador de tareas de Windows), a cargo del profesor del **CIST**.
- El archivo se cifra y se guarda en un disco local más una copia en el almacenamiento institucional.
- **Restauración de prueba** antes del piloto real y luego una vez por trimestre. Se registran el resultado y el tiempo.
- Objetivos propuestos: pérdida máxima de 24 h; recuperación en 4 h o menos.
- Responsable del respaldo y la restauración: profesor del CIST.

## 13. Pila tecnológica

Se usará la **última versión estable** de cada pieza al crear el repositorio y quedará fijada en los lockfiles. Las versiones del proyecto anterior (React 19.2, Vite 8, TypeScript 6.0, FastAPI 0.141, Python 3.13, Node 24) son la referencia mínima.

| Área | Elección |
|---|---|
| Frontend | React + TypeScript + Vite + Tailwind CSS + react-router + lucide-react (iconos). Lecturas con `useConsulta` y comandos con `useComando` (propios). TanStack Query **pospuesto** hasta que el número de consultas lo justifique |
| Formularios y validación en el cliente | React Hook Form + Zod (solo validación de formato; la autoridad es el servidor) |
| QR | `@zxing/browser` para la cámara; entrada por teclado para el lector USB; `qrcode` para generar |
| PDF de carnets | **Decidido en F6:** generación en el servidor con **ReportLab** (QR integrado), 54 × 86 mm vertical, 9 por hoja A4; **desde N-211** (11-11-2026), 86 × 54 mm horizontal, 10 por hoja A4 |
| Excel | `openpyxl` en el backend (la plantilla oficial vive en el servidor) |
| Backend | Python 3.13 + FastAPI + Pydantic v2 + httpx; **uv** para las dependencias con lockfile |
| Lectura de PDF | pdfplumber |
| Base de datos | Supabase (PostgreSQL 17), Supabase CLI para migraciones y entorno local (Docker), **pgTAP** para pruebas |
| Pruebas | pgTAP (SQL), pytest (backend), Vitest (frontend), Playwright (flujos de punta a punta, desde el corte 2; configurado el 20-10-2026: `docs/guias/pruebas-punta-a-punta.md`) |
| Calidad | ruff + mypy (Python), ESLint u oxlint + Prettier (frontend), gitleaks (secretos) |
| CI | GitHub Actions: lint, pruebas, base de datos local con pgTAP, construcción |

## 14. Repositorio y convenciones de trabajo

```text
asistencia-qr-alfonso-ugarte/
├── README.md                     # cómo instalar, ejecutar y probar
├── docs/
│   ├── BASE_MAESTRA.md           # esta base (copia vigente)
│   ├── adr/                      # ADR-01 … una por archivo
│   ├── operacion/                # respaldo, restauración, contingencia, límites gratuitos
│   └── auditoria/, avances/, guias/   # revisiones, registros de fase y guías técnicas (el manual de uso vive en la aplicación, RF-AYU-01)
├── supabase/
│   ├── config.toml
│   ├── migrations/               # NNNN_descripcion.sql (Supabase CLI)
│   ├── tests/                    # pgTAP por módulo
│   └── seed.sql                  # solo datos ficticios
├── backend/
│   ├── pyproject.toml · uv.lock
│   ├── app/
│   │   ├── main.py · core/ (config, errores, logging, seguridad)
│   │   └── modules/<modulo>/ (router.py, schemas.py, service.py, repository.py)
│   └── tests/
├── frontend/
│   ├── package.json · package-lock.json
│   └── src/
│       ├── app/ (router, providers, layouts)
│       ├── features/<modulo>/ (pages, components, hooks, api.ts, types.ts)
│       └── shared/ (api, ui, time, config)
├── contracts/openapi.json
├── ops/ (backup/, ping/)
└── .github/workflows/
```

**Convenciones (decidido)**

- **Commits pequeños por cada paso**, con el formato *Conventional Commits* en español, por ejemplo: `feat(asistencia): registrar ingreso QR idempotente`.
- Una rama por fase o tarea (`fase-03/calendario`). Se integra a `main` con PR revisado por un compañero. `main` siempre pasa la CI.
- Cada fase termina con una **demostración al monitor** y un registro corto en `docs/avances/`.
- Idioma: interfaz, mensajes y documentación en español. Nombres de tablas y conceptos del dominio en español; código técnico (infraestructura, utilidades) en inglés (N-10).
- Nada de datos reales en el repositorio, en `seed.sql` ni en los fixtures. Los `.env` nunca se versionan; existe un `.env.example`.
- Cada migración incluye: comprobación previa si toca datos, transformación, `REVOKE`/`GRANT`, pruebas pgTAP y una nota de reversión o compensación.
- Desde F15: **todo PR que cambie una pantalla actualiza su capítulo de ayuda** (y su recorrido, si es una pantalla clave). Las capturas se toman de la pila e2e con datos ficticios (N-187).

## 15. Plan por fases

Cada fase se cierra con commits, pruebas en verde y una demostración. Los cortes indican prioridad; se avanza todo lo posible.

| Fase | Contenido | Cierre |
|---|---|---|
| **F0 — Fundaciones** | Repositorio, estructura, ADR, herramientas, CI, Supabase local, plantilla de migración y prueba, `.env.example` | Proyecto vacío que compila y pasa la CI |
| **F1 — Núcleo de datos y seguridad** | Esquemas `app` y `api`, `institucion`, fecha escolar, auditoría, `operacion_idempotente`, privilegios base, pruebas de exposición | pgTAP demuestra que `anon` y `authenticated` no tocan las tablas |
| **F2 — Acceso** | Cuentas, roles, invitación (Brevo), inicio de sesión, inactividad, cambio de operador, regla del último administrador; interfaz de inicio, estructura de la aplicación y administración del personal | Matriz de acceso probada ✅ (`docs/avances/F2-acceso.md`) |
| **F3 — Organización escolar** | Años (preparación y activo), aulas, calendario, horario versionado y excepciones, información institucional, **asignaciones docentes** (movidas desde F2: dependen de las aulas) | Validaciones de horario y precedencia probadas ✅ (`docs/avances/F3-organizacion-escolar.md`) |
| **F4 — Estudiantes** | ID de estudiante, documentos, registro individual, asignaciones por fecha, traslados, retiros, búsqueda | Pruebas de superposición y de D/D-1 ✅ (`docs/avances/F4-estudiantes.md`) |
| **F5 — Importación PDF** | Lector por caracteres con decodificación por fuente, vista previa, conteo contra el Resumen, confirmación | Las 4 nóminas reales se procesan bien (de forma local) ✅ (`docs/avances/F5-importacion-pdf.md`) |
| **F6 — Carnets** | Token, emisión, lotes, PDF por aula, reposición selectiva | Impresión y lectura comprobadas en papel ✅ (`docs/avances/F6-carnets.md`; impresión en papel pendiente de la usuaria) |
| **F7 — Ingreso, salida y cierre diario** | Escáner (cámara y USB), manual, idempotencia, estados de resultado, salida regular, cierre manual, relación diaria, avisos | **Corte 1: piloto mínimo** + respaldo operativo ✅ software (`docs/avances/F7-asistencia.md`); faltan pruebas de campo y respaldo operativo |
| **F8 — Justificaciones y regularización** | Justificaciones, regularización, presencia sin hora, suspensiones, bloqueos y habilitaciones, casos en revisión, deshacer cierre | Tabla de precedencias de la sección 7.5 probada ✅ (`docs/avances/F8-regularizacion.md`) |
| **F9 — Cierre mensual y reportes** | Cierre mensual versionado, reapertura, estados del año, Excel oficial, estadísticas, actividad | **Corte 2: núcleo E1 completo** ✅ software (`docs/avances/F9-cierre-mensual.md`); faltan RF-EST-09/10 y Playwright |
| **F9b — Completar el Corte 2** | Estudiantes sin asignación y preparación del año nuevo sin promoción automática (RF-EST-09, RF-EST-10); **compensar un lote de importación (RF-IMP-09), como bloque separado (N-33)**; flujos Playwright por rol (§16) | **Corte 2 declarado** ✅ software (`docs/avances/F9b-corte-2.md`); Excel impreso validado por el monitor y el auxiliar: **Corte 2 declarado el 18-11-2026** (N-225) |
| **F10 — E2** | Movimientos, permanencias, salida y cierre automáticos (`pg_cron`), incidencias. Se divide en subfases (N-41): **F10b** salidas y retornos (RF-SAL-01 a 05, §7.10); **F10c** permanencias y pendientes de salida (RF-SAL-06, RF-SAL-08); **F10d** cierre diario y salida automáticos (RF-ASI-14, RF-SAL-07, RF-ORG-09); **F10e** incidencias docentes (§6.12). F10a fue el despliegue seguro | Escenarios de movimientos probados ✅ (`docs/avances/F10b-salidas-y-retornos.md` a `F10e-incidencias-docentes.md`) |
| **F11 — E3** | Familia, vínculos, Web Push. Se divide en subfases (N-97): **F11a** cuentas de familia con el primer hijo; **F11b** vínculos (aprobación, más hijos, revocar); **F11c** consulta del apoderado; **F11d** outbox; **F11e** Web Push | Prueba con dispositivos reales |
| **F12 — E4** | Se divide (decisión de la usuaria del 29-10-2026): **F12a** limpieza autorizada de años cerrados (RF-DAT-01, §11.4, N-191) y aviso del 70 % del límite (N-192); **F12b** modo sin conexión controlado (RF-OFF-01, ADR-15), en dos partes: **F12b-1** cola local del escáner con hora diferida (N-194 a N-197) y **F12b-2** arranque de la aplicación sin red (service worker con caché) | F12a: limpieza probada de punta a punta con un año elegible ficticio; ningún dato real se borra antes de 2028. F12b-1: lecturas sin red encoladas, enviadas al volver y marcadas, probadas cortando la red en Playwright. F12b-2: con la red cortada, el escáner abre al recargar, lee y envía al volver; las demás pantallas piden conexión; con la sesión vencida no abre (Playwright) |
| **F13 — Mejoras de la revisión de la usuaria** | Lo aprobado en `docs/auditoria/2026-10-revision-usuaria.md` (N-171 en adelante), en subfases: **F13a** invitaciones y filtros del personal (U1, U3); **F13b** ficha del personal, auditoría legible y asignaciones (U2, U4, U5); luego la ficha del estudiante como centro, las solicitudes de apoderados y la operación diaria. Se hace antes que F12 (decisión de la usuaria del 24-10-2026) | Cada subfase con su rama, PR y registro en `docs/avances/` |
| **F14 — IA** | **Alertas tempranas de patrones de asistencia** (idea 3 de N-166, aprobada por el monitor el 04-11-2026; §6.16, N-203 a N-208, ADR-17): detección diaria en SQL con líneas base propias y del aula, bandeja con revisión humana, Inicio, ficha y campana. Bloques: B0 Base y ADR · B1 migraciones con pgTAP y datos sintéticos · B2 API · B3 interfaz · B4 Playwright · B5 cierre | Patrones sintéticos conocidos detectados y ninguna falsa alarma con justificaciones, suspensiones, cierres deshechos y días atípicos (pgTAP, E-25); el auxiliar recalcula, revisa y descarta (Playwright); la familia no ve nada (E-26) |
| **F15 — Ayuda en la aplicación y manual** | Lo aprobado en `docs/auditoria/2026-10-revision-usuaria-2.md` (N-187 a N-190), en subfases: **F15a** estructura de la ayuda, capítulos en Markdown, botón «?» y ayuda pública de familia; **F15b** redacción de todos los capítulos con capturas de las pantallas clave; **F15c** recorrido general por rol; **F15d** recorridos por pantalla en las clave; **F15e** manual PDF. Solo frontend y contenido. Se hace antes que F12 y F14 (decisión de la usuaria del 28-10-2026) | ✅ F15a–F15d fusionadas (PR #30 a #33); F15e cerrada (`docs/avances/F15e-manual.md`). La segunda revisión queda completa |
| **F16 — Mejoras de la tercera revisión de la usuaria** | Lo aprobado en `docs/auditoria/2026-11-revision-usuaria-3.md` (N-202 en adelante), en subfases: **F16a** ingreso manual dentro del horario (W1, N-202) | F16a: el ingreso manual de hoy fuera de la franja se rechaza y con habilitación se acepta (pgTAP y Playwright); los días anteriores siguen abiertos |
| **F17 — IA: asistente de consultas** | **En pausa desde el 02-12-2026 (N-231).** **Asistente del personal en lenguaje natural** (idea 1 de N-166, decidida por la responsable el 01-12-2026; §6.17, N-231, ADR-18), **después del piloto**: B0 Base y ADR · B1 prueba de concepto con Cloudflare Workers AI y unas 50 frases de prueba ficticias para elegir el modelo · B2 consulta nueva del ranking de faltas (migración y pgTAP) y registro de uso · B3 API (filtro de la frase, validación, plantillas, permisos) · B4 interfaz (pantalla, buscador, atajos, botones sin servicio) y utilidad de las alertas · B5 Playwright y cierre | Al menos 90 % de intenciones acertadas en las frases de prueba; ninguna frase enviada con un nombre registrado ni un número de documento (pytest); el docente de curso y el tutor no obtienen nada fuera de su ámbito (pytest y Playwright); sin servicio, los botones funcionan (Playwright) |
| **F18 — IA: patrones de asistencia** | **Solo demostración** (rama `fase-18/patrones-asistencia`, no se fusiona; N-234 a N-237, ADR-19, §6.18): B0 Base y ADR · B1 generador de asistencia simulada con perfiles y su verdad, usado por la semilla de la demo · B2 P1 (día de la semana) y P3 (faltan juntos) como tipos de alerta, con pgTAP · B3 tipos nuevos en la bandeja, el detalle y la ficha, con el día marcado en el calendario · B4 medición contra la verdad · B5 cierre | Aciertos, omitidos y falsas alarmas frente a la verdad del generador; pgTAP de cada regla y de los casos que no deben alertar; una mutación por bloque |
| **F19 — IA: predicción del riesgo de inasistencia** | **Solo demostración** (rama `fase-19/prediccion-riesgo`, desde F18): probabilidad de 3 o más faltas sin justificar en los próximos 20 días lectivos, con regresión logística entrenada en la PC con datos simulados, coeficientes en la base y puntuación diaria en SQL; riesgo alto, medio o bajo con sus 3 factores y el aviso permanente «modelo entrenado con datos simulados» (decisiones D5 a D8 del plan; su N y su ADR se registran en F19-B0) | Separación por tiempo; AUC, precisión, exhaustividad y calibración, **comparadas con una regla simple**; la puntuación en SQL coincide con la del script |

## 16. Pruebas y aceptación

**Niveles**

- pgTAP: reglas, restricciones, privilegios y concurrencia.
- pytest: contratos HTTP, errores y adaptadores.
- Vitest: lógica pura del frontend (fechas, matriz del reporte, sesión del escáner, plazos de red).
- Playwright: flujos completos por rol.
- Pruebas de campo: cámara, lector USB, impresión y wifi del colegio.

**Escenarios obligatorios** (cada uno se vincula a su RF):

| Caso | Resultado esperado |
|---|---|
| E-01 | Auxiliar desactivado con una sesión abierta: la siguiente acción se rechaza |
| E-02 | Dos administradores se desactivan mutuamente a la vez: queda uno activo |
| E-03 | Ocho horas sin actividad humana (N-227), con sondeo activo: el servidor rechaza |
| E-04 | Un docente modifica el ID de aula en la petición: no obtiene nada; ve solo hoy, sin documentos |
| E-05 | Superposición de asignaciones rechazada; un cambio en D deja la anterior hasta D-1 |
| E-06 | Documento con cero inicial conservado; documento duplicado rechazado |
| E-07 | Las 4 nóminas reales (validación local, fuera del repositorio) coinciden con su Resumen (34, 1, 1, 1). Los PDF sintéticos con fuente desplazada se leen bien. Un PDF cuyo conteo no coincide con el Resumen se rechaza |
| E-08 | Reposición concurrente: una sola credencial activa |
| E-09 | QR exactamente en la apertura: aceptado; exactamente en el límite: rechazado; en `entrada + tolerancia`: puntual |
| E-10 | Dos laptops escanean al mismo alumno: un ingreso y un «duplicado» |
| E-11 | Timeout después de confirmar: el reintento con el mismo `operation_id` devuelve el mismo resultado |
| E-12 | Misma clave con otro contenido: conflicto |
| E-13 | Ingreso y cierre concurrentes en ambas órdenes: resultado coherente |
| E-14 | Cierre en el instante exacto de `entrada + tolerancia`: rechazado |
| E-15 | Lector USB con distribución de teclado español: el token se lee correctamente |
| E-16 | Todos los casos de la tabla de la sección 7.5 |
| E-17 | Cambio de tolerancia durante el día: solo afecta a lo siguiente |
| E-18 | Mes cerrado: se rechazan cambios de calendario, asignación y justificación; la reapertura genera una nueva versión |
| E-19 | Año con un mes abierto: no se puede cerrar |
| E-20 | Porcentaje con P=8, T=1, U=1, F=2, J=3: 83,3 % |
| E-21 | Excel: el texto que empieza con `=` queda como texto; el definitivo se reproduce desde su versión |
| E-22 | Carga de contingencia después del cierre mensual: rechazada; tras la reapertura: aceptada |
| E-23 | Suspensión: J con justificación, F sin ella; ingreso rechazado y auditado |
| E-24 | `anon` y `authenticated` no pueden leer ni escribir ninguna tabla de `app` |
| E-25 | Datos sintéticos de 12 semanas con patrones conocidos: se alertan la subida de faltas, la de tardanzas, la racha vigente, el recién llegado (frente a su aula) y la caída del aula; no se alerta al estable, al justificado ni al suspendido, ni cuentan los días atípicos del aula o con cierre deshecho; una justificación posterior hace caducar la alerta; repetir el cálculo no duplica |
| E-26 | Una ejecución de alertas no escribe en el outbox ni en ninguna tabla de familia; las RPC de familia no exponen alertas; el docente de curso recibe 403 y el tutor solo lee las de sus aulas |

## 17. Reutilización del código anterior

**Ubicación:** `Codigo_Anterior/asistencia_qr_alfonso_ugarte/`, commit `9d15f29` (F38, salida temprana), más cambios sin confirmar (actualización de DNI, migración 034, `scannerSession.ts`, `requestDeadline.ts`). Casi todos los 409 archivos que figuran como modificados solo cambiaron el fin de línea (CRLF); hay 9 archivos con cambios reales.

**Regla:** se copian **patrones o funciones puntuales**, adaptados y con prueba. Nunca migraciones ni archivos completos.

| Tomar | De dónde | Para qué |
|---|---|---|
| Fecha y hora escolar en SQL con zona configurable | `database/001_core_v4.sql` (`institution_config`, `current_school_date`) | Núcleo F1 |
| `EXCLUDE USING gist` y la lección sobre el límite inclusivo | `001_core_v4.sql` (`enrollments`) | Asignaciones F4 |
| Índice parcial «una credencial activa» y bloqueo consultivo en la reposición | `001…`, `002_attendance_v4.sql` (`revoke_and_issue_credential`) | Carnets F6 |
| `INSERT … ON CONFLICT DO NOTHING` + `FOR UPDATE` para un ingreso idempotente | `002…` (`_register_entry_core`) | F7 (con `operation_id` añadido) |
| Cierre por conjuntos en una sola sentencia; vista previa = mismo conjunto que se cerrará | `002…` (`finalize_attendance`), migración 023 | F7 |
| **«Una sola semántica»**: una función de días por estudiante de la que salen estadísticas, ficha, vista previa y reportes | Migraciones 017, 021 y 023 (`_attendance_student_days`) | Recálculo del estado diario y reportes |
| Endurecimiento de privilegios y la lección de `TRUNCATE` y de `EXECUTE` a `PUBLIC` | Migración 032 y `tests_033` | F1 (seguridad base) |
| Método de comprobación previa, comprobación posterior y pruebas de concurrencia con scripts | `database/migrations/precheck_*`, `postcheck_*`, `tests_*_concurrency_*.sh` | Plantilla de migración F0 |
| `ScannerSession` (ciclo de cámara, recursos que llegan tarde) | `frontend/src/lib/scannerSession.ts` y su script de prueba | Escáner F7 |
| `withRequestDeadline` (plazo de red y resultado incierto) | `frontend/src/lib/requestDeadline.ts`, `test-attendance-network.ts` | Cliente API F2 y F7 |
| Carnet de 54 × 86 mm, 9 por hoja A4, validado en papel | `frontend/src/styles/credentialPrint.css`, `CredentialCard.tsx`, `CredentialSheet.tsx` | Diseño del PDF F6 |
| Matriz pura del reporte mensual y escritor separado | `frontend/src/lib/monthlyReport.ts`, `exportMonthlyReport.ts` | Ideas para F9 (ahora en el backend) |
| Aritmética de estadísticas sobre conteos | `backend/app/services/attendance_statistics.py` | F9 (fórmula nueva) |
| Normalización de nombres y documentos, errores por fila | `backend/app/services/student_import.py` | F5 (sin XLSX) |
| Mapeo de `HINT` SQL a códigos de error estables | `backend/app/exceptions.py` | F1 y F2 |
| Componentes visuales base y logo | `frontend/src/components/*`, `public/images/logo-alfonso-ugarte.png` | F2 en adelante (revisar accesibilidad) |
| Lista de hallazgos ya conocidos (H01–H24 y la segunda opinión) | `docs/auditoria_integral/10_recomendaciones_plan.md`, `docs/segunda_opinion_independiente_2026-10-08.md` | Lista de comprobación |

**No se toma:**
- actor como parámetro con la clave privilegiada;
- `profiles.role` con un solo rol;
- estados de asistencia sin U, sin origen y sin versión;
- índice de **una sola salida** por día;
- cierre forzado antes de hora;
- calendario «sin fila = no lectivo»;
- importación XLSX;
- Telegram;
- worker en el proceso de la API;
- `frontend/dist`, `.env`, `egg-info`, cachés.

## 18. Pendientes abiertos

**Resueltos el 19-10-2026**

| ID | Decisión |
|---|---|
| N-01 | ID de estudiante con el formato `EST-000001`: secuencia global, nunca reutilizada |
| N-02 | Del estudiante se guardan el documento (tipo y número), los apellidos y los nombres. La situación de matrícula solo se ve en la vista previa. El resto no se guarda (sección 6.4.1). La fecha de nacimiento se guarda (N-12) |
| N-03 | Catálogo de motivos propuesto, **opcional** en el registro manual (sección 7.6) |
| N-04 | Solicitante: nombres, DNI del apoderado, teléfono y parentesco (desde N-98, los datos del apoderado van en su cuenta y el parentesco en cada vínculo) |
| N-05 | Carnet con nombre, ID de estudiante, QR, logo y nombre de la institución, y **fecha de emisión** |
| N-06 | Plantilla del reporte recibida (sección 6.10.1) |
| N-07 | Relación diaria: ID de estudiante, documento, apellidos y nombres, grado, sección y estado |
| N-08 | Web Push con una Edge Function más `pg_cron` (sección 9.6) |
| N-09 | Propuesta de conservación de la sección 11.4. La institución la ratifica antes de la primera limpieza |
| N-10 | Español en tablas y dominio; inglés en el código técnico |
| N-11 | Se confirman los servicios de la sección 12 al crearlos |

| N-12 | **Se guarda la fecha de nacimiento**, visible solo para administrador y auxiliar. Sirve para reconocer identidades y distinguir homónimos |
| N-13 | **Un estudiante puede tener varios apoderados con cuenta**; cada vínculo se aprueba por separado |
| N-14 | El orden del reporte es **alfabético**, calculado por el sistema y congelado en la versión del cierre |
| N-16 | **RF-EST-08 (decidido el 19-10-2026):** una incorporación con fecha efectiva anterior a hoy abre un **caso en revisión** solo si el aula ya tiene **registros o cierres** entre esa fecha y ayer. Sin registros, no se abre caso (así, cargar el año a mitad de curso no genera cientos de casos). La tabla `caso_revision` existe desde F4; la comprobación de registros la amplía F7 y la bandeja es F8. Nunca se inventan presencias ni faltas |
| N-17 | **Formatos de documento:** DNI de 8 dígitos; código de estudiante de 14 dígitos; CE y pasaporte de 6 a 12 letras o dígitos en mayúsculas. Siempre como texto (conserva ceros iniciales) |
| N-18 | **Código y DNI:** cuando un estudiante con código obtiene DNI, **ambos quedan vigentes** (uno por tipo) y se puede buscar por cualquiera. El documento principal en listados y reportes es DNI > CE > pasaporte > código. Corregir un documento erróneo lo deja **anulado** en el historial y libera el número |
| N-22 | **Justificación por adelantado (decidido el 20-10-2026):** se puede registrar para fechas futuras dentro del año escolar (por ejemplo, un descanso médico ya aprobado). Al cerrar el día, quien no ingresó queda con J en lugar de F (RF-ASI-09) |
| N-23 | **Ingreso registrado por error (decidido el 20-10-2026):** el administrador o el auxiliar **anula** el ingreso con motivo. Su salida dependiente se anula en la misma operación, mostrando antes el efecto (RF-COR-04). El día vuelve a pendiente, o a F si ya estaba cerrado. Nada se borra: el hecho queda marcado como anulado y auditado |
| N-24 | **Excepción a una suspensión (decidido el 20-10-2026, RF-SUS-04):** el administrador autoriza, con motivo, una o varias fechas dentro de la suspensión en las que el estudiante **sí puede ingresar** (por ejemplo, para rendir un examen) |
| N-25 | **Ingreso de un suspendido (decidido el 20-10-2026):** se responde con el resultado **RECHAZADO** («Estudiante con suspensión activa»), no con un error, para que la auditoría del intento no se revierta (RF-ASI-05, RF-SUS-02) |
| N-26 | **Alcance de la suspensión (decidido el 20-10-2026):** también impide la presencia confirmada y la regularización como puntual o tardanza; la regularización como falta sí se permite |
| N-27 | **Levantar una suspensión (decidido el 20-10-2026):** deja de regir desde una fecha indicada; si es la de inicio, queda sin efecto. Nada se borra |
| N-28 | **Categoría de los días no lectivos (decidido el 20-10-2026):** una excepción NO_LECTIVO puede indicar FERIADO, VACACIONES o SIN_CLASES (cancelación u otro motivo) para ver el calendario por colores (verde lectivo, rojo sin clases, amarillo feriado, morado vacaciones, azul jornada especial, naranja interrupción, gris fin de semana). No cambia ninguna regla: los tres son igual de no lectivos |
| N-29 | **Reporte preliminar (decidido el 20-10-2026):** un día todavía sin cierre queda en **blanco** y una presencia pendiente de puntualidad se marca **P**; la leyenda del preliminar lo explica. El definitivo no tiene ninguno de los dos (el cierre mensual lo exige) |
| N-30 | **Cambio de sección dentro del colegio (decidido el 20-10-2026):** en el reporte del aula anterior la fila se sombrea como **Trasladado** desde la fecha del cambio; en la nueva aula, como **Sin matrícula** antes de esa fecha |
| N-31 | **Exportar varias aulas (decidido el 20-10-2026):** un solo archivo Excel con **una hoja por aula** |
| N-32 | **Papel del reporte mensual (decidido el 20-10-2026):** **A4 horizontal**, ajustado al ancho de la hoja |
| N-33 | **Compensar un lote (decidido el 20-10-2026):** RF-IMP-09 se mantiene en el **Corte 2** y se hace en **F9b** como bloque separado. Posponerlo cambiaría el alcance aprobado |
| N-34 | **Activar el año siguiente (decidido el 20-10-2026):** no se activa mientras el año activo siga abarcando la fecha de hoy; se permite **desde el día siguiente a su fecha de fin**. Mientras tanto, el año nuevo se prepara sin activarlo. Un año en `PREPARACION` no admite asistencia, correcciones, justificaciones ni cierres (§7.9) |
| N-36 | **Estudiantes sin asignación (RF-EST-10, decidido el 20-10-2026):** la lista abarca a los estudiantes con alguna asignación en el año consultado o en el **año anterior**, más los que no tienen **ninguna** aula registrada («Sin aula anterior registrada»). Así no se acumulan los egresados de años antiguos. Quien ya tiene una asignación futura en el año consultado no figura (ya está preparado) |
| N-37 | **Preparar el año nuevo (RF-EST-09, decidido el 20-10-2026):** la vía principal es importar las nóminas del año nuevo en sus aulas (en `PREPARACION`). La lista de RF-EST-10 de ese año muestra quién falta y permite **incorporar a cada estudiante** en un aula, con la fecha de inicio del año. No hay asignación en bloque ni promoción automática |
| N-38 | **Compensar un lote (RF-IMP-09, decidido el 20-10-2026):** las asignaciones creadas por el lote quedan **anuladas**: pasan completas al historial de asignaciones anuladas (quién, cuándo, motivo y lote) y dejan de contar en todo el sistema. Los estudiantes que creó el lote conservan su ID y sus documentos, quedan sin aula y pueden importarse de nuevo en el aula correcta. Los carnets no se tocan (son del estudiante) |
| N-39 | **Dependencias al compensar (decidido el 20-10-2026):** si alguna asignación del lote tiene ingresos o salidas, regularizaciones, justificaciones, un mes cerrado o un movimiento posterior (cambio de aula), la compensación **no se aplica** (todo o nada) y la vista previa muestra qué lo impide. Precisión: las F que el sistema derivó del cierre diario no bloquean; se recalculan y desaparecen (invariante 8) |
| N-35 | **Pendientes técnicos D02 y D06 (decidido el 20-10-2026):** D02 se **cumple** como pide §9.7 (contrato `contracts/openapi.json` comparado en la CI y sobre de respuesta de los comandos). D06: **no** se reescriben los formularios solo para incorporar bibliotecas; se redacta un ADR (propuesta) que justifique mantener la validación actual o adoptar React Hook Form + Zod de forma gradual. Hasta que se apruebe, §13 no cambia |
| N-40 | **Excel en pantalla (decidido el 22-10-2026):** solo las filas del encabezado quedan fijas; las columnas N.º y Nombres se desplazan con el resto. En el teléfono, la columna de nombres fija tapaba las casillas de los días. El impreso no cambia |
| N-41 | **División de E2 (decidido el 22-10-2026):** F10 se hace en cuatro subfases, en este orden: F10b salidas y retornos → F10c permanencias y pendientes → F10d automatizaciones (`pg_cron`) → F10e incidencias docentes. Cada una con su rama, PR y registro en `docs/avances/` |
| N-42 | **Referencias de Figma (decidido el 22-10-2026):** guían el orden y el diseño de la interfaz, no su contenido. No se agregan secciones ni cifras que el sistema no tenga (promedios, notas, niveles de logro, noticias, exportar informe, selección múltiple): solo datos reales o un estado vacío explícito |
| N-43 | **Estructura de la interfaz (decidido el 22-10-2026):** avisos (ventana con los últimos 5; «Ver todos» abre la bandeja) y operador en una barra superior; en la computadora el menú se contrae a iconos y se recuerda en el equipo; el escudo lleva a Inicio; pie común con el aviso de la sesión. «Organización escolar» e «Institución» se agrupan en **Configuración**, con submenú propio y sin cambiar las direcciones; el auxiliar ve calendario, horarios y bloqueos |
| N-44 | **Cifras de Inicio y Estudiantes (decidido el 22-10-2026):** *matriculados* = estudiantes con aula vigente o por empezar en el año (suma por grado; al docente, solo sus aulas); *pendientes de aula* = sin asignación vigente (RF-EST-10). Docentes y auxiliares: cuentas activas con ese rol (solo ADMIN). Asistencia de hoy: ADMIN y AUXILIAR. Cada tarjeta lleva a su sección |
| N-45 | **Estadísticas navegables (decidido el 22-10-2026):** toda la secundaria → grado → aula → ficha, con el alcance y el periodo en la dirección (Atrás vuelve al nivel anterior); el filtro queda en año, desde y hasta (el docente elige su aula). La relación de un aula incluye a todos sus estudiantes, en orden alfabético, con «Sin registro» si aún no tienen. La ficha recibe el periodo elegido. Mientras carga otro periodo no se muestran los datos anteriores |
| N-46 | **Estudiantes destacados (decidido el 22-10-2026):** en un aula, *sin faltas* (3; desempate: más puntuales, menos tardanzas) y *con más faltas* (3). En un grado, *mejor asistencia*, *más tardanzas* (T + U) y *más faltas* (F), 2 por sección; en toda la secundaria, 3 por grado. Las J no cuentan como faltas; empates en orden alfabético. Se calculan en la interfaz consultando cada aula (de a 4), sin cambiar el backend; si se vuelve lento, pasar a una RPC |
| N-47 | **Medio de los movimientos (decidido el 22-10-2026, F10b):** la salida anticipada, la temporal, el retorno, la conversión y el reingreso se registran **solo de forma manual**. Un modo «Retorno» en el escáner queda como mejora posterior; mientras no exista, un bloqueo `RETORNO` con medio solo QR no tiene efecto |
| N-48 | **Datos obligatorios (decidido el 22-10-2026):** la salida anticipada, la temporal, la conversión en definitiva y el reingreso exigen **motivo** y **persona que autoriza** (texto libre). La salida temporal exige además la **hora prevista de retorno**, posterior a la salida. El retorno solo admite una nota opcional |
| N-49 | **Horario de las salidas autorizadas (decidido el 22-10-2026):** la salida anticipada y la temporal solo se registran **antes de `salida_regular`**; desde esa hora se responde «use salida regular» |
| N-50 | **Salida manual antes de la ventana (decidido el 22-10-2026, RF-ASI-07):** desde F10b se rechaza con «use salida anticipada». Las salidas manuales anteriores fuera de ventana pueden **convertirse en anticipada**: se crea un hecho nuevo ligado al original, que se conserva |
| N-51 | **Salida regular estando fuera (decidido el 22-10-2026):** si el estudiante tiene una salida temporal sin retorno, la salida regular (QR o manual) se **rechaza** con «registre primero el retorno o conviértala en definitiva» |
| N-52 | **Retraso del retorno (decidido el 22-10-2026, RF-SAL-03):** se calcula al consultar y no se guarda como aviso: la lista «Fuera ahora» lo resalta y la barra superior lo avisa. Tolerancia de **0 minutos**. El retorno guarda los minutos de retraso. Los avisos programados quedan para F10d |
| N-53 | **Bloqueos del retorno y del reingreso (decidido el 22-10-2026):** ambos respetan el bloqueo `RETORNO` (las salidas, el bloqueo `SALIDA`). El reingreso se rechaza además si hay una **suspensión vigente** sin excepción ese día |
| N-54 | **Reingreso (decidido el 22-10-2026, RF-SAL-05):** se admite después de **cualquier** salida definitiva (regular, manual o anticipada). Después del reingreso se permiten nuevos ciclos de salida |
| N-55 | **Hora y fechas de los movimientos (decidido el 22-10-2026):** hora del servidor por defecto u hora real anterior opcional, como en el ingreso manual. Días pasados solo en un mes abierto, como contingencia (RF-ASI-15). Un retorno tardío de un día anterior se puede registrar, pero no bloquea el día nuevo (RF-SAL-04) |
| N-56 | **Movimientos en un mes cerrado (decidido el 22-10-2026):** igual que la salida (RF-MES-03): se admiten con motivo si el año está abierto, porque no cambian el reporte (ADR-06) |
| N-57 | **Anular un movimiento (decidido el 22-10-2026):** administrador o auxiliar anulan, con motivo, **solo el último movimiento vigente de la cadena** del día. Anular el ingreso anula toda la cadena, mostrando antes el efecto (N-23, RF-COR-04). Nada se borra |
| N-58 | **Movimientos y docentes (decidido el 22-10-2026):** en F10b el docente no ve los movimientos (la matriz le da solo el ingreso de hoy). Se revisa en F10e |
| N-59 | **Coherencia de la hora de un movimiento (decidido el 22-10-2026):** no puede ser futura ni anterior al último registro del estudiante ese día con hora conocida. Así no quedan secuencias imposibles (invariante 5) |
| N-60 | **Actividad y anulaciones (decidido el 22-10-2026):** los retornos y reingresos anulados siguen contando en «Actividad», como el resto de esa pantalla, que mide lo que cada persona registró |
| N-61 | **Incorporación en un día ya cerrado (decidido el 22-10-2026, cambiado el mismo día):** el estudiante incorporado con fecha de un día cuyo cierre diario ya se hizo **queda «sin ingreso»** en ese día: no se le pone falta automática, porque no estaba en el aula al cerrar (N-16). Si corresponde, se registra su ingreso o se regulariza a mano. Como resguardo, el **cierre mensual no procede** mientras un estudiante asignado no tenga clasificación en un día cerrado de su aula, y la vista previa dice quién y qué día: el reporte definitivo nunca congela una casilla en blanco |
| N-62 | **Vigencia de la permanencia autorizada (decidido el 22-10-2026, F10c, RF-SAL-06):** uno o varios días (desde–hasta, máximo 31) con la misma **hora límite** cada día. Solo rige los días lectivos en que el estudiante tiene aula e ingresó |
| N-63 | **Fechas de registro de la permanencia (decidido el 22-10-2026):** hoy o fechas futuras dentro del año escolar (se planifica); no hacia atrás |
| N-64 | **Estudiantes de la permanencia (decidido el 22-10-2026):** uno o varios, de una o más aulas. Puede crearse antes de que ingresen; cada uno debe tener aula en esas fechas |
| N-65 | **Salida con permanencia (decidido el 22-10-2026):** desde `salida_regular` y hasta el final del día se registra por **QR o manual sin motivo**, como **salida regular ligada a la permanencia**. Antes de `salida_regular` rigen las reglas normales (anticipada o temporal) |
| N-66 | **Permanencia vencida (decidido el 22-10-2026):** pasada la hora límite sin salida, figura como **permanencia vencida** en Pendientes de salida y en la campana (como N-52); la salida se sigue registrando sin motivo |
| N-67 | **Anular una permanencia (decidido el 22-10-2026):** se anula completa o se **quita a un estudiante**, siempre con motivo. Las salidas ya registradas no se tocan; deja de cubrir lo que sigue. No hay edición: se anula y se crea otra |
| N-68 | **Responsable de la actividad (decidido el 22-10-2026, Q49):** nombre en texto **obligatorio** y cuenta **opcional** elegida de una lista del personal activo que muestra solo nombres y roles (administrador y auxiliar) |
| N-69 | **«Sin salida» en Pendientes de salida (decidido el 22-10-2026, RF-SAL-08):** hoy cuenta solo **después de `fin_salida`**, y quien tiene permanencia vigente no cuenta hasta su hora límite; en días pasados, todo el que no terminó con una salida definitiva. Filtro por fecha y por aula, grado o secundaria |
| N-70 | **Acciones desde Pendientes de salida (decidido el 22-10-2026):** registrar la salida (manual, con la hora real), el retorno o la conversión en definitiva, con los diálogos existentes; en días pasados rigen las reglas de contingencia |
| N-71 | **Docentes y permanencias (decidido el 22-10-2026):** el docente no ve ni crea permanencias aunque figure como responsable (matriz §5); se revisa en F10e |
| N-72 | **Hora del cierre automático (decidido el 22-10-2026, F10d, RF-ASI-14):** X minutos después del **límite QR** del horario efectivo de cada aula ese día (por defecto 15); se adapta a las jornadas especiales |
| N-73 | **Hora de la salida automática (decidido el 22-10-2026, RF-SAL-07):** X minutos después del **fin de la salida** del horario efectivo de cada aula (por defecto 30) |
| N-74 | **Frecuencia (decidido el 22-10-2026, ADR-09):** `pg_cron` revisa **cada 5 minutos, todo el día**; la función termina de inmediato si no hay nada pendiente |
| N-75 | **Recuperación (decidido el 22-10-2026):** una tarea atrasada se recupera **hasta 7 días atrás**, solo en meses abiertos y días lectivos. Más atrás no se hace sola: queda visible en «última ejecución» para hacerla a mano |
| N-76 | **Elegibilidad de la salida automática (decidido el 22-10-2026):** quien a la hora programada estaba **dentro** (ingreso o presencia confirmada y sin salida). Quedan fuera quien está fuera con salida temporal (sigue en Pendientes) y quien tiene **permanencia ese día**, aunque esté vencida (RF-SAL-06) |
| N-77 | **Duda en la salida automática (decidido el 22-10-2026):** si al ejecutarse el estudiante tiene registros hechos **después** de la hora programada, o movimientos con hora desconocida ese día, no se le marca salida: se abre un caso `SALIDA_AUTOMATICA_INCIERTA` por estudiante |
| N-78 | **Confirmación de la salida automática (decidido el 22-10-2026):** es opcional. Una salida posterior (QR o manual) se guarda como **confirmación** ligada a la automática, con su hora real, y se conservan ambos hechos. Sin confirmar no bloquea nada |
| N-79 | **Bloqueos y procesos automáticos (decidido el 22-10-2026, RF-ORG-06):** un bloqueo `SALIDA` vigente del aula **omite** su salida automática (queda anotado). El cierre no tiene bloqueo propio |
| N-80 | **Configuración (decidido el 22-10-2026, RF-ORG-09):** administrador y auxiliar activan cada tarea por separado y cambian los minutos; ambas **desactivadas** por defecto. **«Ejecutar ahora»** (solo administrador) corre la revisión sin esperar |
| N-81 | **Avisos de las tareas (decidido el 22-10-2026):** si una tarea **falla**, aviso interno al administrador; lo normal no avisa y se ve en la página de tareas |
| N-82 | **Cierre deshecho a mano (decidido el 22-10-2026, RF-ASI-13):** el cierre automático no vuelve a cerrar ese día; queda anotado como omitido |
| N-83 | **`pg_cron` en la nube (decidido el 22-10-2026):** lo crea la migración; tras el `db push` se comprueba que quedó programado (si Supabase lo exige, se activa en el panel) |
| N-84 | **Aula de la incidencia (decidido el 22-10-2026, F10e, RF-INC-01):** un caso es de **una sola aula**; sus estudiantes deben estar asignados a ella en la fecha de la situación |
| N-85 | **Fecha de la situación (decidido el 22-10-2026):** entre hoy y **7 días atrás**, nunca futura, dentro de un año no cerrado; el docente debe tener asignación vigente en esa aula en esa fecha. La hora es obligatoria |
| N-86 | **Datos del caso (decidido el 22-10-2026):** curso en texto libre obligatorio (hasta 80 caracteres) y observación obligatoria (hasta 1000), con una nota en el formulario para no escribir datos sensibles innecesarios |
| N-87 | **«Todos los auxiliares» (decidido el 22-10-2026):** se guarda la lista de auxiliares activos **al crear** el caso; un auxiliar dado de alta después no lo recibe |
| N-88 | **Asumir (decidido el 22-10-2026, RF-INC-02):** solo un caso **pendiente**; si dos lo intentan a la vez gana el primero y el otro recibe «ya fue asumido». No hay «devolver a pendiente» (se reasigna). Los demás destinatarios siguen viéndolo, sin acciones |
| N-89 | **Reasignar (decidido el 22-10-2026, RF-INC-03):** el destino es **cualquier auxiliar activo** (si no era destinatario, se añade). El responsable reasigna solo en atención; el administrador también puede reasignar un caso pendiente, que pasa a en atención con ese auxiliar |
| N-90 | **Resolver y cancelar (decidido el 22-10-2026):** el resultado al resolver es obligatorio. Resuelto y cancelado son **finales**, sin reapertura (se crea otro caso). Solo cancela el docente autor, con motivo y estando pendiente |
| N-91 | **Editar y añadir información (decidido el 22-10-2026, RF-INC-03):** en pendiente se cambian curso, fecha y hora, observación, estudiantes y destinatarios, pero **no el aula**; cada cambio queda en el historial. En atención solo se añaden notas. Resuelto o cancelado no admite cambios |
| N-92 | **Posible duplicado (decidido el 22-10-2026, RF-INC-04):** cuenta los casos abiertos (pendientes o en atención) **de cualquier docente** con el mismo estudiante, aula y fecha, pero solo dice «ya hay un caso abierto de este estudiante en esta fecha», sin mostrar el caso ajeno. Se comprueba al llenar el formulario y se repite en la respuesta al crear |
| N-93 | **Cómo se entera el auxiliar (decidido el 22-10-2026, RF-NOT-03):** un **contador en el menú** con los pendientes que puede asumir; no usa `aviso_interno` ni correo |
| N-94 | **Año y mes cerrados (decidido el 22-10-2026):** en un año cerrado los casos solo se consultan. El mes cerrado **no bloquea** las incidencias (no tocan la asistencia) |
| N-95 | **Docentes, movimientos y permanencias (decidido el 22-10-2026, revisa N-58 y N-71):** se mantiene: el docente **no ve** movimientos ni permanencias |
| N-96 | **Administrador e incidencias (decidido el 22-10-2026, matriz §5):** no asume ni resuelve salvo que también sea auxiliar destinatario o responsable, y no cancela casos ajenos |
| N-97 | **División de E3 (decidido el 22-10-2026):** F11 se hace en cinco subfases, en este orden: **F11a** cuentas de familia (registro con el primer hijo) → **F11b** vínculos (bandeja de aprobación, agregar más hijos, revocar) → **F11c** consulta del apoderado → **F11d** outbox → **F11e** Web Push. Cada una con su rama, PR y registro en `docs/avances/` |
| N-98 | **Registro del apoderado (decidido el 22-10-2026, RF-APO-01):** desde «Crear cuenta nueva» en la pantalla de ingreso. Pide correo, nombres, apellidos, DNI del apoderado, teléfono, aceptación del aviso de privacidad (Ley 29733) y **los datos del primer hijo** (N-99). Los datos del apoderado se guardan una vez en su cuenta; el **parentesco** va en cada vínculo. La cuenta se confirma con un enlace enviado al correo. Registrarse no da acceso a ningún dato |
| N-99 | **Identificación del estudiante (decidido el 22-10-2026, precisa RF-APO-02):** un solo campo que acepta el **documento** (DNI, carné de extranjería o código de estudiante) o el **ID del carnet** (`000123` o `EST-000123`), más la **fecha de nacimiento**, el **grado** y la **sección**. Los cuatro deben coincidir con una asignación vigente. Si no, mensaje genérico («No pudimos verificar los datos. Revísalos o acércate a la institución») que no revela si el estudiante existe |
| N-100 | **Sin coincidencia no se crea nada (decidido el 22-10-2026):** si los datos del primer hijo no coinciden, no se crea ni la cuenta ni el usuario de Auth ni se envía correo. Si coinciden, se crea la cuenta y la solicitud de ese hijo queda **pendiente** de aprobación humana (RF-APO-03) |
| N-101 | **Defensas del registro (decidido el 22-10-2026):** CAPTCHA gratuito (Cloudflare Turnstile), límite de intentos fallidos (unos 5 por día por conexión y por cuenta) y límite de correos por hora en Auth, para no agotar el cupo diario de Brevo que usan las invitaciones del personal. Los intentos fallidos **no llegan a la bandeja** del personal; quedan registrados |
| N-102 | **Más hijos (decidido el 22-10-2026, RF-APO-04):** se agregan desde la sesión del apoderado con los mismos datos de N-99 y el parentesco; cada solicitud se aprueba o rechaza por separado (F11b) |
| N-103 | **Limpieza de cuentas de familia (decidido el 22-10-2026, Ley 29733):** `pg_cron` borra las cuentas que no confirmaron el correo en **48 horas** y las que pasan **30 días** sin ningún vínculo aprobado ni pendiente |
| N-104 | **ID de estudiante correlativo (decidido el 22-10-2026, ratifica N-01):** se mantiene `EST-000001` en orden. Es un rótulo público impreso en el carnet, no un secreto: la seguridad del vínculo descansa en la fecha de nacimiento, el grado y la sección, los límites y la aprobación humana. Cambiarlo obligaría a reimprimir los carnets |
| N-105 | **Contraseña del apoderado (decidido el 22-10-2026, F11a):** el formulario no la pide. Llega un enlace al correo y la crea al abrirlo (como el personal en `/activar`); así se confirma el correo |
| N-106 | **Correo de activación (decidido el 22-10-2026):** asunto común «Activa tu cuenta — Sistema de asistencia Alfonso Ugarte»; el cuerpo cambia según sea personal o familia. Se actualiza también en el panel de Supabase |
| N-107 | **Enlace vencido (decidido el 22-10-2026):** quien no confirmó puede volver a registrarse con el mismo correo; la cuenta sin confirmar se reemplaza |
| N-108 | **Correo ya registrado (decidido el 22-10-2026):** si es de una cuenta de familia, «Ya existe una cuenta con ese correo: ingresa o recupera tu contraseña»; si es del personal, «Ya tienes una cuenta: ingresa y agrega a tu hijo desde *Mi familia*» (N-117) |
| N-109 | **Documento del apoderado (decidido el 22-10-2026):** DNI o carné de extranjería |
| N-110 | **Teléfono del apoderado (decidido el 22-10-2026):** celular peruano de 9 dígitos que empieza con 9 |
| N-111 | **Parentesco (decidido el 22-10-2026):** Madre, Padre, Tutor legal, Abuela/o, Tía/o, Hermana/o mayor u Otro (con texto) |
| N-112 | **Límites del registro (decidido el 22-10-2026, concreta N-101):** 5 intentos fallidos por día por conexión (la IP se guarda solo como huella cifrada), 3 registros por día por correo y 20 correos por hora en Auth |
| N-113 | **CAPTCHA y entornos (decidido el 22-10-2026):** en pruebas (`APP_ENV=test`) la verificación de Turnstile se omite; en producción la API no arranca sin la clave secreta (**cambiada por N-119**) |
| N-114 | **Inicio de familia (decidido el 22-10-2026):** muestra sus solicitudes con grado, sección, parentesco, estado y fecha, y la orientación de cinco días hábiles. El **nombre del estudiante no se muestra hasta que se aprueba** |
| N-115 | **Aviso de privacidad (decidido el 22-10-2026, Ley 29733):** texto con responsable, finalidad, datos, plazo de conservación y derechos; se guarda la versión aceptada. El primer texto es un **borrador** hasta que la usuaria y la institución lo aprueben. **Aprobado por la Dirección el 18-11-2026:** rige la versión `2026-11-18` (migración `20261201100000`), que ya no es borrador; se aplica a los registros nuevos y quien aceptó un borrador conserva la versión que aceptó (decisión de la responsable). El contacto para consultas es la Dirección de la institución |
| N-116 | **Sesión de la familia (decidido el 22-10-2026):** por ahora la misma regla de una hora sin actividad que el personal (hoy **ocho horas** para el personal, N-227); se revisa en F11c (**revisada por N-143**) |
| N-117 | **Personal que es apoderado (decidido el 22-10-2026, ADR-14):** una sola cuenta; el rol `APODERADO` convive con los de personal. Quien ya tiene cuenta agrega a su hijo desde «Mi familia» dentro de su sesión (la primera vez completa sus datos de apoderado), nunca desde el registro público |
| N-118 | **Nadie aprueba su propia solicitud (decidido el 22-10-2026, ADR-14):** un auxiliar o administrador que también es apoderado necesita que otra persona apruebe su vínculo (F11b) |
| N-119 | **Sin la clave de Turnstile (decidido el 23-10-2026, cambia N-113):** la API **arranca igual** en producción y lo anota como error en el registro; solo el registro de familias responde «no disponible por ahora» (503) hasta configurar la clave. Así, fusionar antes de configurar Render no deja sin sistema al personal. En pruebas el CAPTCHA se sigue omitiendo |
| N-120 | **Verificación al aprobar (decidido el 23-10-2026, F11b, RF-APO-03):** quien aprueba elige obligatoriamente cómo confirmó al apoderado: presencial, llamada al celular registrado, ficha de matrícula u otro (con texto). Queda en el vínculo y en la auditoría |
| N-121 | **Motivo interno (decidido el 23-10-2026, §11.5):** rechazar y revocar exigen motivo, pero el apoderado no lo ve: «Mi familia» muestra un texto fijo («No se pudo aprobar. Acércate a la institución») |
| N-122 | **El apoderado retira (decidido el 23-10-2026, RF-APO-04):** desde «Mi familia» puede retirar su solicitud pendiente o su vínculo aprobado, sin motivo |
| N-123 | **Volver a solicitar (decidido el 23-10-2026):** tras un rechazo, una revocación o un retiro se puede volver a solicitar, con los mismos límites (N-112); la bandeja muestra el antecedente |
| N-124 | **Solicitudes antiguas (decidido el 23-10-2026):** no vencen solas. La bandeja ordena de la más antigua a la más reciente, muestra los días de espera y marca las que pasan de 5 días hábiles |
| N-125 | **Contador de solicitudes (decidido el 23-10-2026):** el administrador y el auxiliar ven en el menú cuántas solicitudes están pendientes; sin correo |
| N-126 | **Datos para decidir (decidido el 23-10-2026):** del solicitante, nombres, correo, documento, celular, parentesco y fecha; del estudiante, nombre, ID, aula actual, documento, fecha de nacimiento y con qué dato se identificó; además, los otros apoderados del estudiante, las otras solicitudes de esa persona y una orientación para casos dudosos |
| N-127 | **Estudiante que cambió durante la espera (decidido el 23-10-2026):** solo se aprueba si el estudiante tiene aula vigente en un año no cerrado; si cambió de aula se avisa, pero se puede aprobar. Un vínculo aprobado se conserva entre años (§11.4) |
| N-128 | **Resolución simultánea (decidido el 23-10-2026):** si dos personas resuelven la misma solicitud a la vez, gana la primera y la segunda recibe «Esta solicitud ya fue resuelta» |
| N-129 | **Apoderados en la ficha (decidido el 23-10-2026):** la ficha del estudiante muestra al administrador y al auxiliar sus apoderados aprobados y pendientes, con «Revocar»; el docente no la ve |
| N-130 | **Sin correo al aprobar (decidido el 23-10-2026):** la familia ve el resultado en «Mi familia»; el aviso al celular llega con Web Push (F11e) |
| N-131 | **Personal que es apoderado en la bandeja (decidido el 23-10-2026, N-118):** ve sus propias solicitudes sin el botón «Aprobar», con la nota «Debe aprobarla otra persona» |
| N-132 | **Correo sin confirmar (decidido el 23-10-2026, F11b):** no se aprueba la solicitud de quien todavía no confirmó su correo («Podrás aprobarla cuando lo haga»): si se aprobara, la limpieza de 48 horas (N-103) borraría la cuenta con su vínculo aprobado |
| N-133 | **Qué ve la familia de cada día (decidido el 23-10-2026, F11c, RF-APO-05):** la clasificación, la hora de ingreso y de salida, y los movimientos con su tipo y hora (salida anticipada, temporal, retorno, reingreso, salida automática). No ve quién registró, el motivo ni quién autorizó |
| N-134 | **Justificaciones para la familia (decidido el 23-10-2026):** ve que el día está justificado y si cubre la falta o la tardanza, sin la referencia ni el documento |
| N-135 | **Lo que la familia nunca ve (decidido el 23-10-2026, RF-INC-05):** incidencias docentes, casos en revisión, auditoría, nombres del personal y documentos; de una corrección, solo el resultado final |
| N-136 | **Hoy antes del cierre (decidido el 23-10-2026):** «Aún sin registro» en lugar de «Falta» mientras el aula no haya cerrado el ingreso, como en la relación diaria |
| N-137 | **Días sin clases (decidido el 23-10-2026):** fines de semana, feriados y días no lectivos aparecen como «Sin clases» |
| N-138 | **Periodo de la consulta (decidido el 23-10-2026, matriz §5):** el año escolar actual (no cerrado), mes por mes, desde que el estudiante empezó; si cambió de aula se ve todo el año |
| N-139 | **Estado vigente (decidido el 23-10-2026):** se muestra el estado actual de cada día (puede cambiar por una justificación o una corrección), con la nota «El registro oficial es el reporte mensual de la institución». La familia no descarga reportes |
| N-140 | **Estadísticas para la familia (decidido el 23-10-2026):** resumen del mes (puntuales, tardanzas, faltas, justificadas) y porcentaje de asistencia del año |
| N-141 | **Varios hijos (decidido el 23-10-2026):** en «Mi familia», cada hijo aprobado muestra su estado de hoy de un vistazo |
| N-142 | **Estudiante retirado o trasladado (decidido el 23-10-2026, §11.4):** el vínculo se conserva; se muestra su historial del año hasta el retiro, con «Sin aula vigente» |
| N-143 | **Sesión de la familia (decidido el 23-10-2026, revisa N-116):** **7 días** sin actividad para las cuentas **solo de familia**; una cuenta del personal que también es apoderado mantiene el plazo del personal (**ocho horas** desde N-227) |
| N-144 | **Horas para la familia (decidido el 23-10-2026):** siempre en hora de Lima y con el formato del sistema (07:42) |
| N-145 | **Cómo nace un aviso (decidido el 23-10-2026, F11d, RF-NOT-02):** con triggers `AFTER` sobre `hecho_asistencia` (inserción y anulación) y sobre `estado_diario` (cambio de la clasificación final), en la misma transacción que el hecho. Ninguna RPC escribe el outbox directamente, así ninguna ruta se olvida |
| N-146 | **Qué hechos avisan (decidido el 23-10-2026, RF-NOT-01):** ingreso con su clasificación; presencia confirmada («Asistió, puntualidad por confirmar»); todas las salidas, incluida la regular; retorno; reingreso; salida automática (indicada como tal) y la confirmación de una salida automática con la hora real. La F se avisa al cierre. Las incidencias nunca (RF-NOT-03) |
| N-147 | **Solo el resultado final (decidido el 23-10-2026, N-135):** un aviso sobre la clasificación de un día que todavía no se intentó enviar se reemplaza por el nuevo. Si se anula un hecho cuyo aviso aún no salió, se descarta sin mandar corrección |
| N-148 | **Correcciones (decidido el 23-10-2026):** se avisa todo cambio de la clasificación de un día que ya tenía clasificación, venga de donde venga (justificación, regularización, anulación, cierre deshecho, cambio de asignación), y la anulación de un movimiento ya avisado («Se anuló la salida de las 10:15»). Si al deshacer un cierre el día queda sin registro y la F ya había salido, la corrección dice «Aún sin registro». Solo del año escolar actual (N-138) |
| N-149 | **Cuándo se genera (decidido el 23-10-2026):** solo si el estudiante tiene en ese momento un vínculo **aprobado** cuyo apoderado tiene al menos una suscripción **activa**; se vuelve a comprobar al reclamar. Un vínculo aprobado después no recibe avisos anteriores. Hasta F11e no hay suscripciones, así que no se genera nada |
| N-150 | **Suscripción (decidido el 23-10-2026):** F11d crea solo la estructura de `suscripcion` (por apoderado y canal). El alta, la baja y la protección de los datos de destino (Vault u otra) se deciden en F11e |
| N-151 | **Plazos del despacho (decidido el 23-10-2026):** un aviso vence **12 horas** después de crearse; cada entrega admite **5 intentos** con esperas de 1, 2, 4 y 8 minutos entre ellos (**precisado el 23-10-2026**: entre 5 intentos caben 4 esperas; el texto original decía «1, 2, 4, 8 y 16»); el reclamo dura **2 minutos** |
| N-152 | **Conservación de los avisos (decidido el 23-10-2026, §10):** los avisos cerrados se borran a los **30 días** con una tarea diaria. No se audita cada aviso: la entrega es su registro. «Enviado» no significa «leído» |
| N-153 | **Contenido del outbox (decidido el 23-10-2026, §11.5):** solo códigos (tipo, fecha, hora, clasificación, movimiento), **sin nombres**. El texto de la pantalla bloqueada se decide en F11e |
| N-154 | **Hechos de otro día (decidido el 23-10-2026):** un hecho registrado con una fecha distinta de la fecha escolar del momento (por ejemplo, un ingreso manual de ayer) se avisa como **corrección**, no como «ingresó» |
| N-155 | **Quién despacha (decidido el 23-10-2026, ADR-04):** `service_role` (la Edge Function de F11e) ejecuta solo las dos RPC de despacho (reclamar y registrar el resultado), además del registro público de familias |
| N-156 | **Texto en la pantalla bloqueada (decidido el 23-10-2026, F11e, §11.5, completa N-153):** solo el **nombre de pila** del estudiante y el hecho, sin apellidos, ID, motivos ni quién registró. Ejemplos: «Ana ingresó a las 07:42 · Tardanza», «Ana: falta del 23/10», «Corrección: Ana, falta justificada el 20/10», «Ana salió a las 13:05 (salida automática)». El contenido viaja cifrado de extremo a extremo (Web Push) |
| N-157 | **Protección del destino (decidido el 23-10-2026, completa N-150):** por control de acceso: esquema privado, solo lo recibe el despachador, nunca va a registros ni a la auditoría. Sin cifrado adicional. Solo se aceptan destinos de servicios de avisos conocidos (Google, Mozilla, Apple, Microsoft), para que el despachador no envíe a cualquier dirección |
| N-158 | **Celulares por apoderado (decidido el 23-10-2026):** hasta **5** suscripciones activas; activar una sexta da de baja la más antigua |
| N-159 | **Cerrar sesión (decidido el 23-10-2026):** desactiva los avisos de ese celular (equipos compartidos). La expiración por inactividad (N-143) no los desactiva |
| N-160 | **Horario del despacho (decidido el 23-10-2026, precisa N-08):** de **06:00 a 20:00** (hora de Lima), **todos los días**; `pg_cron` revisa cada minuto y solo llama a la Edge Function si hay entregas pendientes. Lo generado de noche sale a las 06:00 si no venció (N-151). El motivo es no despertar a las familias de noche |
| N-161 | **Al tocar el aviso (decidido el 23-10-2026):** abre la asistencia de ese hijo en el día del aviso |
| N-162 | **iPhone (decidido el 23-10-2026):** el sitio tiene manifiesto para instalarse en la pantalla de inicio; la pantalla de avisos explica ese paso, que Apple exige para recibir avisos |
| N-163 | **Quién activa los avisos (decidido el 23-10-2026, ADR-14):** cualquier apoderado (también el personal que es apoderado), aunque sus vínculos sigan pendientes; los avisos llegan cuando se aprueben (N-149) |
| N-164 | **Auditoría de los avisos (decidido el 23-10-2026):** se auditan la activación y la desactivación, sin los datos de destino |
| N-165 | **Contacto VAPID (decidido el 23-10-2026):** el correo de la desarrolladora mientras la institución no tenga uno propio. Se configura como secreto de la Edge Function; nunca va al repositorio |
| N-166 | **IA en el proyecto (idea del 23-10-2026; idea 3 aprobada por el monitor el 04-11-2026, F14):** el proyecto académico pide incorporar IA. Se implementa la idea (3), **alertas tempranas de patrones de asistencia**, comparando a cada estudiante con su propia línea base y la de su aula, para que una persona revise (§6.16, N-203 a N-208, ADR-17). Las ideas (1) asistente de consultas del personal en lenguaje natural, donde el modelo solo traduce la pregunta a una consulta de lectura ya existente y nunca ve los datos, y (2) ayuda para familias que responde solo con el manual y el aviso de privacidad, quedan como posibles, sin fase ni aprobación. Ninguna envía datos de menores a servicios externos (§3.1 de `AGENTS.md`, Ley 29733) |
| N-167 | **Plazo de la sesión en el navegador (decidido el 24-10-2026, precisa N-143, hallazgo R1):** el servidor informa en la sesión el plazo de inactividad de la cuenta (**ocho horas** para el personal o 7 días para una cuenta solo de familia, N-227) y el navegador cierra la sesión con ese plazo. Si el dato no llega, el navegador usa **una hora** (el plazo más corto, por seguridad) |
| N-168 | **Cuándo se avisa «aún sin registro» (decidido el 24-10-2026, precisa N-148 y N-149, hallazgo R2):** solo si un aviso de ese día ya se intentó enviar a la familia. Si el día deja de tener aula (retiro o cambio con fecha pasada, lote compensado) no se avisa: la familia lo ve como «Sin aula vigente» (N-142) |
| N-169 | **Intentos del registro público (decidido el 24-10-2026, precisa N-112, hallazgo R3):** las respuestas «correo del personal» y «correo en uso» cuentan como intento fallido para el límite por conexión; superado el tope, la respuesta es «límite alcanzado» |
| N-170 | **Resultado de operaciones inciertas (decidido el 24-10-2026, §9.5, hallazgo R4):** cualquier cuenta, del personal o de familia, puede consultar el resultado de sus propias operaciones, nunca las de otra |
| N-171 | **Cancelar una invitación del personal (decidido el 24-10-2026, F13a, U1):** solo el administrador y solo mientras la cuenta no se haya activado; con motivo. Borra en una sola transacción la cuenta pendiente, su usuario de inicio de sesión, sus roles y sus asignaciones docentes (queda en la auditoría). Si la persona ya activó la cuenta, corresponde desactivarla |
| N-172 | **Reenviar una invitación (decidido el 24-10-2026, F13a, U1):** solo el administrador y solo mientras la cuenta no se haya activado; sin motivo; queda en la auditoría. El botón se desactiva un minuto después de reenviar. Para corregir un correo mal escrito: cancelar e invitar de nuevo (no se edita el correo) |
| N-173 | **Duración de los enlaces de correo (decidido el 24-10-2026, F13a, U1):** 24 horas. Supabase usa un solo plazo, así que vale también para «olvidé mi contraseña»; cada enlace sigue siendo de un solo uso |
| N-174 | **Personal por rol (decidido el 24-10-2026, F13a, U3):** filtros Todos, Docentes, Auxiliares y Administradores, con insignias de color por rol; una persona con dos roles aparece en ambos filtros; las cajas de Inicio abren la lista ya filtrada |
| N-175 | **Ficha del personal (decidido el 24-10-2026, F13b, U2):** el administrador abre la ficha de cualquier persona del personal (datos y roles, aulas si es docente, actividad, cambios que hizo y cambios en su cuenta). El auxiliar abre **solo la suya** («Mi ficha»): sus datos, su actividad y los cambios que **él** hizo; no ve los cambios que otros hicieron en su cuenta. El auxiliar puede corregir sus propios nombres y apellidos (con motivo, igual que el administrador; invariante 10), pero nunca sus roles, su estado ni sus aulas. El docente no tiene ficha. La pantalla «Asignaciones docentes» se mantiene como vista por aula; no se agrega un menú desplegable de «Personal» |
| N-176 | **Auditoría legible (decidido el 24-10-2026, F13b, U4, precisa RF-AUD-01):** cada acción se muestra como una frase en español agrupada por tema (con ícono y color), con **quién** en primer plano, **sobre qué** (nombre de la persona, del estudiante o del aula, con su aula si corresponde; nunca el DNI) y **cuándo**; «antes → después» como lista de cambios; los datos técnicos (`request_id`, entidad, JSON) plegados bajo «Datos técnicos». Filtros: fechas, tema, persona (solo el administrador) y procesos automáticos. El auxiliar sigue viendo solo su propia actividad: si pide la de otra persona, la consulta se rechaza (no se responde vacía). Un código de acción sin traducir se muestra de forma genérica y una prueba automática impide publicarlo |
| N-177 | **Varias aulas en una asignación docente (decidido el 24-10-2026, F13b, U5):** el administrador elige varias aulas con casillas (agrupadas por grado) con el **mismo tipo y las mismas fechas**, y se guardan **todas o ninguna**: si alguna no se puede (ya asignada en esas fechas, aula inhabilitada), no se guarda nada y el mensaje nombra **todas** las aulas en conflicto. Las aulas que el docente ya tiene de ese tipo aparecen deshabilitadas como «ya asignada». Queda un registro de auditoría por aula |
| N-178 | **La ficha del estudiante como centro (decidido el 24-10-2026, F13c, U11 a U14):** el administrador y el auxiliar registran desde la ficha una **suspensión**, una **justificación** y la **corrección de un día**, y resuelven sus **casos en revisión abiertos**; arriba se ve si está suspendido y hasta cuándo. **Levantar** una suspensión y **autorizar una excepción** siguen siendo solo del administrador (§5). «Corrección del día» pasa a llamarse **«Corregir asistencia»** (mismas reglas) y se abre también desde cada fila de la relación diaria y, como atajo discreto («Más…»), la justificación desde el registro manual, con el estudiante y la fecha ya puestos. El docente no ve estas acciones |
| N-179 | **WhatsApp al apoderado (decidido el 24-10-2026, F13c, U7, precisa §12.2):** botón junto a cada apoderado con vínculo **aprobado**, solo para el administrador y el auxiliar. Abre WhatsApp (`wa.me`) con un texto inicial editable («Buenos días, le escribimos de la I. E. N.º 88021 «Alfonso Ugarte» sobre {nombres del estudiante}.»); escribe una persona, no un bot. El sistema no ve ni guarda el mensaje y **no se audita** (no sabe si se envió). Se recomienda usar un celular institucional. El borrador del aviso de privacidad (N-115) informa que la institución puede escribir por WhatsApp al celular registrado |
| N-180 | **Lo que hay que mirar hoy, en Inicio (decidido el 24-10-2026, F13c, U11 a U13):** cajas **Suspendidos hoy** (suspensiones vigentes hoy, con su lista), **Casos por revisar** (solo si hay alguno) y **Últimas justificaciones** (las cinco vigentes más recientes, con «Ver todas»: lista con filtros por estado, fecha y aula). Un contador de casos abiertos en el menú. Los casos **no** generan avisos en la campana (una incorporación retroactiva puede abrir muchos a la vez). Solo el administrador y el auxiliar |
| N-181 | **Aviso de solicitud nueva (decidido el 27-10-2026, F13d, U6, precisa N-125):** al registrarse una solicitud de apoderado, un aviso interno en la campana del administrador y de cada auxiliar activo («Nueva solicitud de apoderado: *estudiante* (aula)»), que abre la solicitud; cada uno lo marca leído. Uno por solicitud, también si el solicitante es del personal; sin correo; las solicitudes anteriores al cambio no generan avisos. Sin IA |
| N-182 | **Bandeja por aula y con conteos (decidido el 27-10-2026, F13d, U6 y U8):** la bandeja filtra por el aula con la que coincidió la solicitud y muestra cinco cajas con el conteo de toda la institución (pendientes, aprobadas, rechazadas, revocadas y retiradas); tocar una caja filtra por ese estado |
| N-183 | **Relación diaria en Excel (decidido el 24 y 27-10-2026, F13e, U10, precisa RF-ASI-11):** reemplaza al CSV. Hojas en este orden: **Puntual** (al final, marcados, los «asistió, puntualidad por confirmar»), **Falta** (primero todas las F y al final las J), **Tardanza** (primero todas las T y al final las U) y **Sin ingreso registrado**; dentro de cada bloque, grado, sección (1.º A … última aula del 5.º) y apellidos. Mismas columnas que la relación (documento solo para el administrador y el auxiliar; el docente, lo suyo) y la fecha y hora de generación. Sin fórmulas, `no-store` |
| N-184 | **Escáner: cámara y horarios (decidido el 24 y 27-10-2026, F13e, U20):** un botón «Cambiar cámara» (trasera ↔ frontal, trasera por defecto, elección recordada en el equipo) en lugar del selector de dispositivos, que aparece solo si hay más de una cámara; la lista se lee después del permiso. Una franja arriba muestra apertura, entrada, tolerancia, límite del QR y salida del horario efectivo del día y resalta el tramo actual |
| N-185 | **Cierre del día con casillas (decidido el 27-10-2026, F13e, U16, precisa RF-ASI-10):** aulas agrupadas por grado con casillas, «Todas» y «Todo el grado»; se cierran en una operación, **cada aula por separado** (una que falle no impide las demás) y con el mismo informe por aula; las que no se pueden cerrar ese día se muestran con su motivo y no se marcan. El cierre automático sigue por alcance |
| N-186 | **Movimientos reorganizado (decidido el 27-10-2026, F13e, U18):** arriba el buscador (con foco inicial y la fecha al lado); al elegir, una tarjeta con el estado de hoy, su línea de tiempo y solo los botones que aplican; debajo, pestañas «Fuera ahora (N)» y «Permanencias». Solo interfaz: las reglas no cambian |
| N-187 | **Ayuda por capítulos y «?» por pantalla (decidido el 28-10-2026, F15a y F15b, V1, RF-AYU-01 y 02):** `/ayuda` con índice por rol, un capítulo por pantalla en Markdown dentro del repositorio, botón «?» que abre el capítulo en un panel, entrada «Ayuda» al final del menú y ayuda pública de familia en `/ingresar` y `/registro`. Texto corto; captura solo en las **pantallas clave**: Inicio, Escáner, Registro manual, Movimientos, Cierre del día, Estudiantes, Ficha del estudiante, Importar nóminas, Solicitudes de apoderados y Mi familia. Cada PR que cambie una pantalla actualiza su capítulo (§14) |
| N-188 | **Recorrido guiado (decidido el 28-10-2026, F15c y F15d, V2, RF-AYU-03):** general por rol al primer ingreso (auxiliar 7 pasos, administrador 7 como lista de puesta en marcha, docente 4, apoderado 5; quien tiene dos roles ve los dos) y por pantalla solo en las clave, desde el «?». Límites: sin encadenar pantallas, pasos pasivos (señalan y explican), textos de 2–3 líneas, «ya lo vi» en el equipo (`localStorage`, por rol; guardarlo por usuario queda como mejora posible). Cada paso apunta a un elemento con `data-ayuda`, y Playwright comprueba que existen por rol y tamaño de pantalla |
| N-189 | **Manual en PDF (decidido el 28-10-2026, F15e, V3, RF-AYU-04):** se genera desde los capítulos con la página `/ayuda/manual` y el Chromium de Playwright (sin instalar herramientas); uno general y uno por rol; portada con el logo y los datos de Configuración → Institución. El PDF no se versiona. Word solo si lo piden (desde el mismo Markdown con `pandoc`) |
| N-190 | **Entrega a la institución (decidido el 28-10-2026, V4):** instalación limpia **una sola vez** siguiendo `docs/operacion/puesta-en-marcha.md`, cuando la institución o el CIST entreguen el correo institucional; no se transfiere el proyecto de prueba ni se hace una instalación intermedia en otra cuenta personal. El código pasa con *Transfer ownership* de GitHub. Sin cambios en el código |
| N-191 | **Limpieza de años cerrados (decidido el 29-10-2026, F12a, precisa RF-DAT-01 y §11.4):** solo el administrador, nunca automática, con **vista previa**, **exportación verificada** y **motivo**. **Elegible:** un año `CERRADO` (no `REABIERTO`) que no sea uno de los **últimos cerrados que la institución conserva** (dos al inicio; configurable desde N-224); la vista previa explica por qué no lo es. **Un solo modo:** se guarda antes un **resumen agregado** por aula y mes (puntuales, T, U, F, J); se **seudonimizan** las filas de los cierres mensuales (se vacían apellidos, nombres y documento; quedan el UUID, el orden y las celdas); se **borran** los registros operativos del año (hechos de asistencia, estados diarios e historial, cierres diarios, regularizaciones, justificaciones y fechas, suspensiones y excepciones, movimientos y permanencias, incidencias, casos en revisión, lotes de importación y avisos/outbox ya cerrados del año). **Se conservan** los estudiantes, sus documentos, carnets y vínculos, las cuentas, la auditoría y la configuración. **Exportación verificada:** la API genera un ZIP con los Excel definitivos de cada aula y mes del año más `resumen.json` (conteos y huella de cada archivo), registra huella SHA-256, tamaño y fecha; la limpieza exige una exportación **de ese año, posterior a su cierre**, y la declaración del administrador de que la archivó fuera del sistema. El año queda marcado como limpiado (sin estado nuevo) y no se puede reabrir; la limpieza es idempotente y bloquea la fila del año |
| N-192 | **Aviso del 70 % del límite (decidido el 29-10-2026, F12a, §11.4):** una tarea diaria de `pg_cron` mide el tamaño de la base (`pg_database_size`) contra el límite del plan (500 MB) y crea un **aviso interno** a los administradores activos cuando supera el **70 %** (uno por vez que lo supere, sin repetir mientras siga encima). El porcentaje se muestra en Configuración → Institución |
| N-194 | **Sin conexión, solo el escáner (decidido el 30-10-2026, F12b, ADR-15, precisa RF-OFF-01):** el ingreso y la salida por QR (cámara o lector USB) siguen funcionando sin red; registro manual, movimientos, cierres y consultas exigen conexión |
| N-195 | **Cola local del escáner (decidido el 30-10-2026, F12b-1):** cada lectura sin respuesta del servidor se guarda en el equipo (`localStorage`, por cuenta) con su `operation_id`, carnet, modo y hora del dispositivo, y se muestra como **«Pendiente de enviar»**, nunca como registrada. Un carnet ya pendiente con el mismo modo no se vuelve a encolar. Se envía sola al volver la red (evento del navegador e intento cada 30 s), **en orden** y con la misma clave; también con «Enviar ahora». El escáner muestra arriba cuántas hay pendientes. Si la sesión venció, la cola se conserva y se envía al volver a ingresar **con la misma cuenta**; otra cuenta en el equipo ve el aviso y no la envía |
| N-196 | **Hora del dispositivo (decidido el 30-10-2026, F12b-1):** las RPC de ingreso y salida por QR aceptan, solo para lecturas de la cola, la hora del dispositivo. Es **creíble** si cae en el **mismo día escolar** que el servidor, no está más de **2 minutos en el futuro** y no es anterior a la **apertura** del horario de ese día; con ella se evalúan la ventana y la clasificación. El hecho queda **diferido** (columna nueva y hora del dispositivo guardada; la hora de registro sigue siendo la del servidor), se ve como «sin conexión» en la relación diaria y la ficha y queda en la auditoría. Si no es creíble, se **rechaza** (`hora_no_creible`) y el auxiliar lo carga en Registro manual (contingencia, RF-ASI-15). Duplicados, suspensiones, bloqueos y asignación se deciden en el servidor al sincronizar |
| N-197 | **Vencimiento de la cola (decidido el 30-10-2026, F12b-1):** la cola vale solo para el **día escolar** en que se leyó. Al cambiar el día, lo pendiente pasa a **«Vencido»**: no se envía, se lista para cargarlo a mano y se puede descartar |
| N-198 | **Caché del armazón (decidido el 30-10-2026, F12b-2, ADR-16):** el service worker guarda solo los archivos de la compilación (`index.html`, JS y CSS con huella, íconos, escudo y manifiesto), una caché por compilación, y borra las viejas. Nunca guarda la API, Supabase ni datos, ni las capturas de la ayuda. Se registra al iniciar la aplicación para todos y sigue mostrando los avisos |
| N-199 | **Sin red solo abre el escáner (decidido el 30-10-2026, F12b-2):** el equipo guarda la última cuenta de administrador o auxiliar confirmada por el servidor (id, nombres, apellidos, tipo, roles, vencimiento y plazo; nunca contraseñas, tokens ni correo) y la borra al cerrar sesión o si el servidor la rechaza. Si la cuenta no se puede confirmar por falta de red (no por un rechazo), la aplicación entra en modo **«Sin conexión»**: abre el escáner con un aviso visible y cualquier otra pantalla dice **«Necesita conexión»** |
| N-200 | **Límite del modo sin conexión (decidido el 30-10-2026, F12b-2, RF-ACC-05):** vale mientras no pasen **ocho horas sin actividad humana en el equipo** (N-227; una hora hasta el 18-11-2026), con el mismo reloj de la página abierta: el más reciente entre el vencimiento confirmado por el servidor y la última actividad compartida entre pestañas. Después hay que ingresar, y eso exige red |
| N-201 | **Al volver la red (decidido el 30-10-2026, F12b-2):** se confirma la sesión con el servidor (al recuperar la conexión y cada 30 s). Si la rechaza (por ejemplo, porque el corte duró más de ocho horas y no recibió la actividad), se pide ingresar y la cola se conserva para la misma cuenta (N-195); si sigue vigente, todo vuelve a la normalidad y la cola se envía sola. **Cerrar sesión sin red** cierra en el equipo y deja el cierre pendiente: se completa en el servidor al volver la red, antes de abrir ninguna sesión (RF-ACC-06) |
| N-202 | **Ingreso manual dentro del horario (decidido el 04-11-2026, F16a, W1, precisa RF-ASI-04):** el ingreso manual de **hoy** solo se acepta mientras la hora de Lima esté en `[apertura, fin_salida)` del **horario efectivo de esa aula ese día** (con sus jornadas especiales). Fuera de esa franja se rechaza con la franja del día en el mensaje, salvo una **habilitación** vigente de ingreso con medio manual o ambos (RF-ORG-07), que la amplía. Los **días anteriores** se siguen cargando a cualquier hora (contingencia, RF-ASI-15). La salida manual no cambia (N-65, N-69, N-78). Motivo: que no se registren ingresos de madrugada |
| N-203 | **Patrones y día evaluable (decidido el 04-11-2026, F14, RF-ALE-01 y 02):** cuatro patrones: **FALTAS** (faltas sin justificar en los últimos **10 días evaluables** del estudiante; entre 5 y 10 si tiene menos), **TARDANZAS** (tardanzas sin justificar sobre los días que asistió en esa ventana), **RACHA_FALTAS** (**3 o más** días evaluables seguidos con falta sin justificar, incluido su último día evaluable; regla fija, la única que sirve sin historia) y **AULA_FALTAS** (tasa diaria de faltas del aula en sus últimos **5 días cerrados**). **Día evaluable:** lectivo, con cierre diario vigente y fila en el estado diario, sin suspensión aplicable y que no sea un **día atípico del aula** (día cerrado en que faltó el **40 %** o más de un aula de al menos 5 estudiantes: queda fuera de las ventanas individuales y lo reporta la alerta del aula). Se evalúa solo a quien tiene asignación vigente hoy en un aula activa del año ACTIVO y algún día evaluable en los últimos **14 días** calendario; los días anteriores siguen al estudiante aunque cambie de aula. «Día de la semana que se repite» queda como mejora posible |
| N-204 | **Método, ventanas, umbrales y niveles (decidido el 04-11-2026, F14, RF-ALE-01 y 03):** la **línea base propia** son hasta **40** días evaluables anteriores a la ventana reciente (usable con **20** o más); la **del aula**, todos los estudiante-días evaluables del aula en esas mismas fechas (usable con **15** o más días cerrados; sin ella solo hay rachas). La tasa esperada del estudiante se estima con **contracción hacia el aula**: `p = (x_base + 10 · p_aula) / (n_base + 10)`, o `p = p_aula` si no tiene línea base propia (la explicación lo dice), con un piso de `p ≥ 0,02`. Se alerta si la probabilidad binomial exacta de tener **esas faltas o más** con su ritmo habitual es **≤ 0,02**, hay **al menos 3** eventos y la tasa reciente es **al menos el doble** de la esperada; la misma prueba se hace **frente al aula** (`p = p_aula`) y basta con que una de las dos se cumpla. Nivel **ALTA** si la probabilidad es ≤ 0,002 o hay 5 o más eventos; **MEDIA** en el resto. Aula: media y desviación de la tasa diaria de los **30** días cerrados anteriores (desviación mínima 2 puntos); alerta si la media de los últimos 5 días supera la base en **2,5 errores estándar** y en **5 puntos** o más; ALTA si además la duplica. Los parámetros viven en una fila de configuración, en F14 solo cambian por migración y la pantalla los muestra en «Cómo se calcula» |
| N-205 | **Quién ve las alertas, dónde y qué hace (decidido el 04-11-2026, F14, RF-ALE-04 y 05, §5):** administrador y auxiliar ven todas las del año actual (el administrador también de años no cerrados) y actúan: **Marcar revisada** (nota opcional de hasta 500 caracteres) o **Descartar** (motivo obligatorio), auditadas e idempotentes; el **tutor** solo lee las de sus aulas de tutoría vigentes; el docente de curso y la familia, nada (la familia nunca: ni outbox, ni Web Push, ni consultas de familia). Pantallas: bandeja **«Alertas de asistencia»** (`/asistencia/alertas`; filtros por estado, tipo, nivel y aula; contador de abiertas en el menú; detalle con la tabla de cifras y el historial de la alerta; «Recalcular ahora»), caja en **Inicio** (solo si hay abiertas), bloque en la **ficha del estudiante** y un **aviso resumen por ejecución** en la campana de administradores y auxiliares cuando hay alertas nuevas (nunca uno por alerta). La explicación nunca muestra documentos ni diagnósticos |
| N-206 | **Ciclo de vida (decidido el 04-11-2026, F14, RF-ALE-04):** estados `ABIERTA` → `REVISADA` o `DESCARTADA` (persona) o `CADUCADA` (sistema: «ya no se cumple», «sin asignación», «aula inhabilitada», «año no activo»). **Una sola abierta por tipo y estudiante (o aula):** mientras siga abierta, cada cálculo actualiza sus cifras y su periodo en vez de crear otra. **Silencio:** no se abre otra del mismo tipo para la misma persona o aula mientras su periodo se superponga con el de una ya revisada o descartada. Revisar o descartar una alerta que ya no está abierta se rechaza (`alerta_ya_cerrada`) |
| N-207 | **Cuándo se calcula e interruptor (decidido el 04-11-2026, F14, RF-ALE-06, ADR-09):** una tarea diaria de `pg_cron` a las **20:30 de Lima** (todos los días) ejecuta la detección sobre los años ACTIVOS con actor SISTEMA; también se ejecuta **bajo demanda** («Recalcular ahora», administrador y auxiliar, idempotente). Cada ejecución se registra (instante, origen, estudiantes y aulas evaluados, nuevas, actualizadas, caducadas, duración, error); dos ejecuciones a la vez se serializan; un fallo avisa a los administradores por la campana. Las alertas están **activas por defecto**; solo el administrador las desactiva o reactiva, con motivo y auditado; desactivadas, la tarea registra la ejecución como omitida y no cambia nada |
| N-208 | **Conservación (decidido el 04-11-2026, F14, RF-ALE-07, precisa N-191):** las alertas de un año se borran con la limpieza del año (la vista previa las cuenta); las ejecuciones se conservan **90 días**. No se exportan ni entran al reporte oficial ni a las estadísticas. Las revisadas y descartadas quedan como historial mientras el año exista: sirven para medir cuántas alertas fueron útiles |
| N-209 | **Diseño del carnet sin silueta (decidido el 10-11-2026, maqueta de la usuaria, cierra N-21):** como el carnet no lleva foto, tampoco lleva silueta. Vertical de 54 × 86 mm: encabezado azul con el escudo, «Institución Educativa N.º», el nombre de la institución, el lugar y «Carnet estudiantil»; franja roja y amarilla; nombres y apellidos, «Código de estudiante», el QR grande al centro, «Verificación del carnet», la fecha de emisión y el lema. Sigue sin grado, sección, documento ni foto (RF-QR-02). Los carnets ya impresos siguen valiendo: el diseño no cambia el QR |
| N-210 | **La tutora resuelve los vínculos de su aula (decidido el 11-11-2026, pedido de la tutora del aula del piloto):** la tutora o el tutor ve, aprueba, rechaza y revoca las solicitudes de apoderados de los estudiantes de su aula de tutoría vigente, recibe en la campana el aviso de cada solicitud nueva de su aula y ve los apoderados en la ficha de sus estudiantes; las de otras aulas no existen para ella. El administrador y el auxiliar siguen resolviendo todas. Siguen N-118 (nadie resuelve su propia solicitud), N-121, N-127, N-128 y N-132. Razón: la tutora conoce a las familias y verifica mejor quién es el apoderado |
| N-211 | **Carnet horizontal (decidido el 11-11-2026, diseño de la tutora del aula del piloto; precisa N-209):** 86 × 54 mm, 10 por hoja A4 (2 × 5, el tamaño de una tarjeta de crédito). A la izquierda, un panel azul con el escudo, «I.E. N.º», el lugar y «Carnet estudiantil»; a la derecha, «Institución educativa» y el nombre de la institución, nombres y apellidos, «Código de estudiante», la fecha de emisión, el QR (18 mm) con «Verificación del carnet» y el lema al pie; franjas rojas y amarillas arriba y en las esquinas inferiores. Sigue sin grado, sección, documento, foto ni silueta (RF-QR-02, N-209). Los carnets ya impresos siguen valiendo: el diseño no cambia el QR |
| N-212 | **Varios días sin clases de una vez (decidido el 11-11-2026, pedido de la usuaria: «una semana no habrá clases»):** en «Nueva excepción», un día **no lectivo** (feriado, vacaciones o sin clases) puede marcarse para **varios días seguidos** con «Desde» y «Hasta»: se registra una excepción por cada día **de lunes a viernes** (sábados y domingos no se tocan), con el mismo alcance, categoría y motivo, **hasta 31 días seguidos**. **Todo o nada:** si un día no se puede (ya tiene una regla con el mismo alcance, queda fuera del año), no se guarda ninguno y el aviso nombra las fechas en conflicto. Cada día pasa por la misma regla que la excepción de un día (auditoría y caso en revisión por día si ya tenía registros, §7.2) y se elimina por separado. Jornadas especiales e interrupciones siguen siendo de un día |
| N-213 | **Datos del apoderado (decidido el 11-11-2026, idea de un compañero aprobada por la usuaria; precisa N-98 y N-110):** en «Mis datos» el apoderado ve sus datos. **El celular** lo cambia él mismo (N-110). **El correo** lo cambia él mismo con confirmación: Auth envía un enlace al correo actual y otro al nuevo, y el cambio se hace al confirmar ambos; solo en una cuenta de familia (el correo de una cuenta del personal, N-117, lo administra la institución). **Nombres, apellidos y documento** los corrige la institución a pedido del apoderado, porque son lo que se verificó al aprobar el vínculo: el administrador, el auxiliar o la tutora del aula (el mismo ámbito que la solicitud, N-210), desde el detalle de una de sus solicitudes, con motivo y auditoría (dato anterior y nuevo). Nadie corrige los suyos (N-118) y los de una cuenta del personal solo el administrador |
| N-214 | **Carnets antes del primer día (decidido el 11-11-2026, al preparar el piloto; precisa RF-QR-02 y RF-QR-03):** la pantalla de Carnets lista a los estudiantes con asignación al aula **vigente o próxima** (que todavía no empieza), para imprimir los carnets antes del primer día de clases con la nómina ya cargada. La emisión ya lo admitía; faltaba el listado, que solo mostraba a los vigentes del día. Un estudiante retirado o trasladado sigue sin aparecer. El carnet no sirve para registrar asistencia hasta que empiece la asignación |
| N-215 | **Solicitudes de apoderados antes del primer día (decidido el 12-11-2026, al preparar el piloto; precisa N-99, N-127 y N-210):** con la nómina cargada para un año que todavía no empieza, el apoderado ya puede registrarse y solicitar el vínculo: el aula del estudiante es la **vigente o, si no tiene, la próxima** (la asignación que aún no empieza), en un año no cerrado. La solicitud la resuelven el administrador, el auxiliar o la tutora; para la tutora cuentan sus tutorías vigentes hoy o, **si el año del aula todavía no empieza, las que rigen su primer día** (un tutor que recibe el aula después todavía no tiene bandeja). El apoderado aprobado ve a su hijo con el aula que tendrá y sin asistencia hasta que empiece. No cambia la asistencia (migración `20261129100000`) |
| N-216 | **El docente antes del primer día (decidido el 12-11-2026, al preparar el piloto; precisa RF-EST-07, RF-QR-03 y N-214):** con la nómina cargada para un año que todavía no empieza, el docente ya ve en «Estudiantes» y en la ficha a los estudiantes de las aulas que tendrá **el primer día del año** (sin datos sensibles, como siempre), y la tutora lista, emite y repone los carnets de su aula de tutoría. Quien recibe un aula después del primer día todavía no ve nada. Con el año ya empezado el docente ve lo mismo que antes: sus aulas vigentes hoy. La relación diaria, las incidencias, las alertas y las estadísticas no cambian: dependen de la fecha de cada registro y antes del primer día no hay nada que mostrar (migración `20261129100100`) |
| N-217 | **Los correos del sistema no llegan a Hotmail ni a Outlook (observado el 12 y el 13-11-2026, en el piloto; precisa §12 y N-190):** sin un dominio propio verificado, el proveedor de envío firma los mensajes con una dirección compartida, y las casillas de Microsoft no los reciben (el proveedor los marca como enviados y no aparecen ni en la bandeja ni en «no deseado»); a Gmail sí llegan. Afecta a la activación de la cuenta, la recuperación de la contraseña y el cambio de correo, del personal y de las familias. **Decidido por la responsable el 13-11-2026:** no se cambia el envío hasta tener el **correo institucional** (con él: dominio verificado en el proveedor o, como alternativa gratuita, el servidor de correo de esa cuenta); mientras tanto el sistema **avisa** en el registro de apoderados, en «Mis datos» y al invitar personal que se use de preferencia un correo de Gmail, y la pantalla «Revisa tu correo» dice qué hacer si el mensaje no llega. El aviso se retira cuando el envío salga con el correo institucional y se compruebe la entrega a una casilla de Hotmail. |
| N-218 | **Ver por aula qué estudiantes tienen apoderado vinculado (pedido por la responsable el 13-11-2026, primer día del piloto; decidido y hecho el 14-11-2026; amplía RF-EST-04 y RF-APO-03):** hasta ahora solo se veía estudiante por estudiante, en la ficha. En la lista de «Estudiantes», sin crear un apartado nuevo: una columna **«Apoderados»** por fila (cuántos apoderados **aprobados** tiene, o «Sin apoderado», y si la hay la **solicitud pendiente**), un filtro **«Apoderado»** (Todos, Con apoderado, Sin apoderado, Con solicitud pendiente) y, **al elegir un aula**, el número de cada opción: es el resumen del aula y no cambia al filtrar. **«Sin apoderado» es no tener ninguno aprobado**, tenga o no una solicitud pendiente, porque hasta que se aprueba nadie ve la asistencia; las solicitudes rechazadas, los vínculos revocados y los retirados por el apoderado no cuentan. Es el estado de hoy, no depende de la fecha consultada. **Ámbito: el de las solicitudes (N-210):** el administrador y el auxiliar lo ven en todas las aulas; la tutora o el tutor, solo en su aula de tutoría (antes del primer día del año, la que tendrá ese día: N-215); el docente de curso no lo ve. Donde no corresponde, el servidor no entrega el dato y el filtro no deja pasar a esos estudiantes, para no revelar por descarte si tienen apoderado. La tarjeta en Inicio con «familias vinculadas» quedó fuera: se decide si hace falta con el uso. `api.estudiantes_buscar` gana el parámetro `p_apoderado` y los campos `apoderados` y `resumen_apoderados` (migración `20261130100100`). |
| N-222 | **La campana marca los avisos como leídos al abrirla (pedido por la responsable el 13-11-2026; decidido y hecho el 14-11-2026; precisa RF-MES-05):** antes cada aviso se marcaba uno por uno con «Marcar como leído» y el número rojo no bajaba hasta hacerlo. Ahora, **al abrir la campana y al entrar a la bandeja «Avisos», los avisos sin leer que se muestran quedan leídos** en una sola llamada y el número baja; mientras esa vista siga abierta se distinguen con la palabra «Nuevo». El botón por aviso desaparece. La campana muestra los cinco últimos y, además, **todo lo que esté sin leer**: solo se marca lo que se mostró, nunca «todos», para no dar por leído un aviso que llegó después. **Solo se marca tras el gesto de abrir:** un aviso que llega con el refresco automático mientras la campana está abierta espera a la siguiente vez, así el refresco no cuenta como actividad ni alarga la sesión (RF-ACC-05). **No cambian** los avisos que se calculan al consultar y no son mensajes: quien no volvió a la hora de una salida temporal (N-52) y las permanencias vencidas (N-66) siguen contando en la campana hasta que se resuelven; tampoco los contadores del menú (solicitudes, alertas), que cuentan lo pendiente y no lo leído. `api.avisos_marcar_leidos(uuid[])` (migración `20261130100000`) marca solo avisos del propio actor que sigan sin leer, hasta cien por llamada; `api.aviso_marcar_leido` se conserva. |
| N-223 | **Autorización escrita para vincular a quien no es padre, madre ni tutor legal (observado por el asesor de la responsable el 17-11-2026; decidido y hecho el 18-11-2026 con el visto bueno de la Dirección; precisa N-111 y N-120, Ley 29733):** la asistencia de un menor solo se entrega a quien ejerce la patria potestad o la tutela, o a quien ellos autoricen. Para los parentescos **abuela o abuelo, tía o tío, hermana o hermano mayor y «otro»**, aprobar exige dejar constancia de que la institución recibió la **autorización escrita** del padre, la madre o el tutor legal; sin ella la aprobación se rechaza (`autorizacion_escrita_requerida`). La constancia queda en el vínculo y en la auditoría; el documento firmado lo guarda la institución (no se sube al sistema). Para madre, padre y tutor legal no cambia nada. El formulario de la familia avisa del requisito al elegir uno de esos parentescos y el aviso de privacidad aprobado lo dice. Los vínculos aprobados antes de la regla no cambian: la pantalla indica que la autorización «no consta» y la institución decide si la pide o revoca |
| N-224 | **Conservación configurable de los años cerrados (pedido por la responsable el 18-11-2026; decidido y hecho ese día; precisa N-09 y N-191, RF-DAT-01):** el registro oficial es el SIAGIE y este sistema es una herramienta auxiliar, así que no hace falta guardar siempre dos años. **La institución elige** cuántos años cerrados conserva en línea además del año en curso: **ninguno** (un año se puede limpiar apenas se cierra), **el último** o **los dos últimos**. El valor inicial sigue siendo **dos**: nada cambia hasta que el administrador lo decida en «Exportar y limpiar», con **motivo** y auditoría (`institucion.conservacion`). Cambiar la política **no borra nada**: la limpieza sigue siendo manual, con vista previa, exportación archivada y motivo (N-191). Columna `app.institucion.anios_cerrados_conservados` (0 a 2) y `api.conservacion_establecer(integer, text)` (migración `20261202100000`). La institución ratifica el valor que elija (N-09) |
| N-225 | **Corte 2 declarado (18-11-2026):** la responsable informó que el Excel del reporte mensual impreso fue **validado por el monitor y el auxiliar** (§6.10.1, caso de campo C-09), que era lo que faltaba para declararlo (F9b). Del resto de casos de campo informó cumplidos la cámara, los carnets impresos, la red del colegio, dos puestos a la vez, el primer acceso del día y los avisos en celulares; el colegio no tiene lector QR USB (C-02 no aplica). **Siguen pendientes** la contingencia en papel (C-08) y el respaldo con restauración probada (C-10, §12.3) |
| N-226 | **Restauración de prueba hecha (18-11-2026, §12.3, RNF-11, caso de campo C-10):** respaldo de la nube con `supabase db dump` (roles, esquema y datos) restaurado en una pila local vacía: 1195 de 1197 filas (faltaron dos enlaces de un solo uso, por la versión local de Auth), los mismos objetos que una base migrada desde cero y `seguridad.sql` 12 de 12; respaldo en 2 min 26 s y carga en segundos (objetivo: 4 h). **Hallazgo:** el respaldo **no trae** las seis tareas de `pg_cron`, los secretos del despacho de avisos ni el historial de migraciones; el procedimiento para rehacerlos está en `docs/operacion/respaldo-y-restauracion.md`. **Sigue pendiente** el respaldo **diario** a cargo del CIST y probar una restauración en un proyecto nuevo de la nube |
| N-227 | **Inactividad del personal: ocho horas (pedido por la responsable el 18-11-2026; decidido y hecho ese día; cambia RF-ACC-05 y precisa N-143, N-167 y N-200):** el personal ya no usa solo laptops compartidas, también su celular, y volver a ingresar cada hora estorba. La sesión del personal vence tras **ocho horas** sin actividad humana (una jornada); las cuentas solo de familia siguen con siete días. Se sopesaron 12 h, 24 h y 7 días: ocho horas hace que un equipo olvidado abierto se cierre de un día para otro. El modo sin conexión (N-200) usa el mismo plazo, así que también pasa a ocho horas. Sigue en pie el botón «Cerrar sesión / cambiar operador» en equipos compartidos (RF-ACC-06). Migración `20261203100000`; el navegador lee el plazo de `inactividad_segundos` |
| N-220 | **Marca de «posible duplicado» en las solicitudes de apoderados (observado el 12-11-2026 en el piloto; hecho el 18-11-2026; precisa RF-APO-03 y N-107):** una persona puede registrarse dos veces con correos distintos y dejar dos solicitudes del mismo estudiante. La bandeja muestra la etiqueta «Posible duplicado» y el detalle un aviso con enlace a la otra solicitud cuando **otra cuenta con el mismo documento** tiene una solicitud **pendiente o ya aprobada** del mismo estudiante. Solo se marca la solicitud pendiente y solo lo ve el personal que revisa: el registro no se bloquea ni revela si un documento ya tiene cuenta (N-99). Quien revisa aprueba la de la cuenta que confirmó su correo y rechaza la otra. Migración `20261203100100` (`app.vinculo_posible_duplicado`) |
| N-221 | **Botón «Iniciar el sistema» cuando la API está dormida (propuesto el 12-11-2026; hecho el 18-11-2026; precisa §12.1 y §12.2):** las llamadas que pasan por el sitio no despiertan la API dormida, pero una visita directa del navegador sí. Cuando el sitio responde `api_no_disponible`, aparece arriba «El sistema se está iniciando» con el botón **«Iniciar el sistema»**, que abre en otra pestaña `/api/v1/iniciar-sistema`: el sitio responde con una redirección a la comprobación de salud de la API, sin exponer su dirección en el código del navegador. Mientras tanto la página pregunta cada 5 segundos (hasta 3 minutos) si la API ya responde y entonces ofrece «Recargar la página». No recarga sola, para no perder lo que la persona estaba escribiendo. El ping de 24 horas se mantiene |
| N-228 | **Requisitos de rendimiento (decidido por la responsable el 29-11-2026, §8):** **RNF-07 se retira** del alcance: el ensayo de carga (5 comandos por segundo durante 10 minutos, unas 3.000 marcaciones) no se hará antes de la entrega por falta de tiempo; queda como trabajo futuro. Como referencia, el uso real del piloto fue de **27 ingresos en menos de 10 minutos** (≈ 0,05 por segundo) y toda la secundaria con cinco puestos llegaría a ≈ 2,5 por segundo. El identificador no se reutiliza. Comprobaciones de la responsable en producción (el plan gratuito, con el servidor despierto): **RNF-06**, unos **2 s** de la lectura al resultado con el carnet bien enfocado ante la cámara (observación en el piloto, sin muestras cronometradas); **RNF-08**, espera del servidor de **367 ms** en Estudiantes (20 filas) y **754 ms** en la Relación diaria, ninguna medición sobre 2 s (herramientas del navegador, pestaña Red); **RNF-09**, importar o exportar no frenó el escaneo |
| N-229 | **Comprobaciones de campo de la responsable (29-11-2026, §8 y §16):** **RNF-13**, el sistema funcionó en Edge, Firefox y Brave en su laptop, en Android (su celular) y en un iPhone con Safari (otra persona), sin problemas; **RNF-12**, revisado por ella (uso con teclado y mensajes claros), sin una auditoría WCAG formal; **sin conexión** (F12b), el escáner funciona sin red. **RNF-11** queda **parcial**: la restauración está ensayada (N-226), pero el **respaldo diario no se implementó** ni se acordó con el CIST; mientras tanto el respaldo es manual (`docs/operacion/respaldo-y-restauracion.md`). No hay lector QR USB, así que E-15 sigue sin probar |
| N-230 | **Calendario del estudiante para el personal (pedido por el asesor de la responsable; decidido el 29-11-2026; RF-REP-09):** hasta ahora el personal solo veía en la ficha la estadística del periodo, y para saber qué días asistió había que abrir el reporte mensual del aula (el tutor no puede). La ficha muestra el **calendario del mes** con el mismo contenido que ve la familia (app.dia_familia), sin **quién registró** (decisión de la responsable: no hace falta). Lo ven el **administrador y el auxiliar**, de cualquier estudiante, y el **tutor**, solo en sus aulas de tutoría (matriz §5, «Consultar historial»): los días en que el estudiante estuvo en otra aula salen como «En otra aula», sin detalle, y no entran en sus resúmenes. Al **docente de curso** se le niega (403). Solo el **año escolar actual** (como la familia, N-138); los años cerrados siguen en el reporte mensual. RPC `api.estudiante_mes` |
| N-231 | **Asistente de consultas del personal (decidido por la responsable el 01-12-2026; idea 1 de N-166; §6.17, ADR-18, F17):** se aprueba la opción del modelo externo gratuito que **solo recibe la frase** (la del modelo en el navegador queda descartada). Lo usan el administrador y el auxiliar (todo), el tutor (sus aulas de tutoría) y el docente de curso (solo la asistencia del día de sus aulas asignadas y la ayuda), sin ampliar ningún permiso. Lista inicial de 20 intenciones a partir de 30 preguntas de la responsable y del auxiliar, con **ranking de faltas sin justificar** (consulta nueva), **atajos** a las pantallas (la persona confirma y guarda) y la **utilidad de las alertas** de F14. Proveedor: **Cloudflare Workers AI** (no entrena con el contenido); descartados Gemini gratuito (usa lo enviado para mejorar sus productos) y los de pago (§12). Se pueden agregar preguntas después. **Se implementa después del piloto** (04-12-2026). Pendiente: presentarlo al asesor y al monitor. **Precisión (01-12-2026, misma responsable):** el personal escribe los nombres en la pregunta (se reconocen dentro del sistema, RF-ASE-01 y 02), las preguntas vienen sin tildes ni signos y con errores (RF-ASE-12), y cada persona ve sus preguntas frecuentes (RF-ASE-11) · **En pausa (decisión de la responsable, 02-12-2026):** un chat libre falla con las fechas y otras preguntas; no se elimina ni se publica. Su código y lo que falta para retomarlo están en la rama local `fase-17/asistente-b1-prueba` (`docs/avances/F17-asistente-consultas.md`). La IA de la sustentación pasa a ser el análisis de asistencia (N-234) · **Retomado el 04-12-2026 con modelo propio (N-242)** |
| N-232 | **El cambio de aula no cambia de grado (observado por la responsable el 01-12-2026; decidido y hecho ese día; precisa RF-EST-06):** «Cambiar de aula» solo exigía que la nueva aula fuera del mismo año, así que permitía pasar a un estudiante de 5.º a 1.º. Durante el año un estudiante **solo cambia de sección dentro de su grado** (de 5.º A a 5.º B); no sube ni baja. Para un grado **registrado por error** (por ejemplo, a mano en 4.º cuando es de 5.º), **solo el administrador** marca «Corregir un grado registrado por error», con motivo: se audita como `estudiante.corregir_grado`. El paso de un año al siguiente no cambia (RF-EST-09). `api.estudiante_cambiar_aula` gana `p_correccion_grado` (migración `20261205100000`) |
| N-234 | **Patrones de asistencia (decidido por la responsable el 02-12-2026; D1 y D2 del plan; §6.18, ADR-19, F18):** la IA del proyecto pasa a ser el **análisis de asistencia** en tres pasos: lo habitual (patrones, F18), lo que se sale de lo habitual (alertas, F14) y lo que podría pasar (predicción, F19). Patrones: **P1** faltas o tardanzas concentradas en un día de la semana y **P3** estudiantes de la misma aula que faltan juntos, como **tipos nuevos de alerta** con todo el ciclo de F14 (no otra bandeja). Se muestran en la bandeja, el detalle, la ficha y el calendario de la ficha con el día marcado. Si sobra tiempo: **P2** feriados y puentes y **P4** mapa de calor en «Estadísticas» (lo primero que se recorta). N-233 queda reservado para la rama del traspaso a la institución |
| N-235 | **Quién ve los patrones (D3, 02-12-2026):** como las alertas (RF-ALE-05): administrador y auxiliar, todo; el tutor, sus aulas de tutoría; el docente de curso y la familia, nada. **«Faltan juntos» solo el administrador y el auxiliar**, porque relaciona a estudiantes entre sí. Las cifras guardadas no llevan nombres; el detalle muestra a los compañeros al consultar |
| N-236 | **Umbrales de los patrones (D4, 02-12-2026):** como F14 y en `app.alerta_configuracion` (cambian solo por migración): ventana de 120 días evaluables por estudiante; P1 con al menos 6 días de ese día de la semana, 3 eventos, el doble de lo esperado y probabilidad de azar ≤ **0,01** **corregida por los cinco días** (Bonferroni; la responsable eligió 0,01 el 02-12-2026 tras calibrar con 5 simulaciones independientes de la de la demo: con 0,02 detectaba el 94 % de los patrones plantados con una precisión del 75 %, con 0,01 el 86 % con el 91 %); P3 con al menos 4 faltas juntas, la mitad de las faltas del que falta menos y probabilidad ≤ 0,02 **corregida por los pares del aula**. Sin días atípicos del aula. Nivel MEDIA: un patrón es una regularidad para conversar, no una urgencia |
| N-238 | **Silencio con plazo e histéresis de los patrones (decidido por la responsable el 03-12-2026, tras la auditoría):** como el periodo de un patrón abarca toda su ventana, el silencio de N-206 («una revisada o descartada cuyo periodo se superpone») lo callaría el resto del año. Para los tipos de patrón, un patrón **revisado o descartado no vuelve a abrirse durante `patron_silencio_dias` (30)**; pasado el plazo, si se mantiene, vuelve a aparecer. Además, un patrón abierto admite hasta **el doble del umbral** antes de caducar (histéresis), para que un caso en el borde no caduque y se reabra cada noche con un aviso nuevo. Interruptor propio `patrones_activos` (la 69 lo usa para probar solo F14). El patrón lleva siempre el aula de la **asignación vigente**, como las alertas |
| N-241 | **Puntuación nocturna y apagado por defecto (D7 y D9, 03-12-2026):** la puntuación es SQL dentro de la misma tarea de las 20:30, por el punto de extensión `app.analisis_extra` de F18; guarda el último riesgo por estudiante con el aula de su asignación vigente. `prediccion_activa` es falso por defecto; la semilla de la demo lo enciende. La migración `20261209100000` aborta con usuarios reales, como la de F18 |
| N-240 | **Modelo versionado y comparado (D6, D7 y D8, 03-12-2026):** regresión logística entrenada en la PC con `scikit-learn` (solo con `uv run --with`, no entra en la API) sobre la población simulada de 24 aulas (semilla 20261208, distinta de la demo); separación por tiempo (entrena hasta agosto, evalúa de septiembre a noviembre), un punto cada 5 días evaluables por estudiante. Coeficientes desescalados a las características crudas, métricas y origen `SIMULADOS` en `app.prediccion_modelo`; un solo activo. **Versión 1:** AUC 0,80 frente a 0,72 de la regla simple; alto (≥ 0,4) 66 % de precisión y 20 % de exhaustividad; medio (≥ 0,2) 50 % y 45 %; la regla simple 35 % y 62 %. Se dice siempre que son datos simulados |
| N-239 | **Qué se predice y con qué características (D5, 03-12-2026):** 3 o más faltas sin justificar en los 20 días evaluables siguientes; 8 características sobre los días evaluables de F14 (sin atípicos, de lunes a viernes), solo con 40 días o más; la verdad del simulador nunca es una característica. Tres factores: los de mayor `coeficiente × (valor − media)`, con su signo. **Precisión del 15-12-2026 (decisión de la usuaria, hallazgo 43):** «faltas del resto del aula» cuenta solo a los estudiantes con asignación vigente en el aula en la fecha de evaluación (los retirados y trasladados no cuentan en el aula que dejaron), igual en SQL y en Python |
| N-237 | **Solo para la sustentación (D9 y D10, 02-12-2026):** F18 y F19 se hacen con **datos simulados** en la pila de demostración, para la sustentación del 07-12-2026; **no van al sistema oficial**: sin PR, sin `db push`, sin publicar y sin pasar por el monitor. Sus ramas salen de `main` y nunca se fusionan. Se dice siempre que la predicción se probó con datos simulados y que con datos reales se puede mejorar. Nunca es un diagnóstico, una sanción ni un aviso a la familia; siempre decide una persona (como ADR-17). **Condición si algún día se publicara:** «faltan juntos» infiere vínculos entre menores y debe figurar en el aviso de privacidad y en el encargo de tratamiento; la migración `20261208100000` falla a propósito en cualquier base con usuarios reales |
| N-242 | **Asistente con modelo propio y frases guardadas dentro del sistema (decidido por la responsable el 04-12-2026; ADR-21; rama de prueba `fase-17/asistente-modelo-propio`, no publicada):** el asistente deja de depender de una IA externa: un **clasificador entrenado por el proyecto** decide la intención y **reglas** leen fecha, aula y grado (Workers AI queda opcional). La responsable decide además que la **frase filtrada se guarde 90 días** dentro del sistema, que el **administrador** la vea **con el nombre y el perfil** de quien preguntó, la **corrija** y la descargue para reentrenar, que el sistema **aprenda de las correcciones** sin reentrenar y que **recomiende automáticamente** a cada perfil sus preguntas más comunes (RF-ASE-13 a 16). Reemplaza en parte RF-ASE-09 («la frase no se guarda»). Antes de publicar: aviso en la pantalla (hecho) y en el aviso de privacidad del personal |
| N-244 | **Interfaz para personas mayores (decidido por la responsable el 05-12-2026, por la recomendación de su profesor: muchos docentes son mayores y deben entender el sistema sin ayuda; rama `fase-20/ia-integrada`):** nombres más simples de pantallas y botones — Relación diaria → **Asistencia del día**, Movimientos → **Salidas y regresos**, Pendientes de salida → **Sin salida registrada**, Casos en revisión → **Registros por revisar**, Cierre del día / Cierre mensual → **Cerrar el día / Cerrar el mes**, Actividad → **Actividad del personal**, Asignación docente → **Docentes y sus aulas**, grupos «Control diario» → **Registrar asistencia** y «Comunidad educativa» → **Estudiantes y personal**, «Regularizar» → **Corregir el día**, «Revocar vínculo» → **Quitar acceso al apoderado**, «Jornada especial (lectiva)» → **Horario especial (hay clases)**, «Pendientes de aula» → **Sin aula asignada**; las rutas y los identificadores no cambian y el asistente entiende los nombres viejos. Además: tamaño de letra a elegir (normal, grande, muy grande), textos secundarios con contraste 7,8:1, la docente ve **Mi tutoría** separada de las aulas donde solo dicta y solo sus aulas en las listas, menú sin grupos para quien solo es docente, «Asistencia de hoy por aula» en Inicio y la misma barra de filtros (buscar, «Quitar filtros», qué se está viendo) en las listas. Solo interfaz: no cambia permisos ni reglas |
| N-245 | **Más facilidad de uso (decidido por la responsable el 06-12-2026, rama `fase-20/ia-integrada`):** el aula se elige con **botones** (una fila por grado: «Toda la secundaria», «Todo 1.º», «1.º A»…) en vez de listas desplegables en todas las listas que filtran por aula; descripciones sin jerga («ventana», «precedencia», «reclasifica», «compensar lote» → **Deshacer importación**) y sin códigos internos (N-xx) a la vista; botones de al menos 44 px de alto; la lista vacía ofrece **Quitar filtros** ahí mismo; el número del sistema que va en el carnet (EST-000123) se llama **N.º de carnet** en pantallas, ayuda y Excel (antes «ID»; no «código», que en el registro de la familia es el código SIAGIE). Solo interfaz: no cambia permisos ni reglas |
| N-246 | **Decisiones de la revisión de código del 12-12 (decididas por la responsable el 15-12-2026; rama `fase-20/ia-integrada`):** (a) **salida manual:** no se acepta una hora futura (más de 5 minutos después de la hora actual) ni anterior a la hora de ingreso de ese día; fuera de la ventana de salida se sigue aceptando con motivo; (b) **día sin clases con asistencia:** no se declara no lectivo un día en que, en alguna aula afectada, marcó ingreso un tercio o más de sus estudiantes; por debajo se permite y abre el caso; Estadísticas, el ranking de faltas, el resumen de la familia y la ficha no cuentan los días no lectivos; (c) **horario especial con ingresos ya registrados:** no se reclasifica (§7.2); se abre un caso «horario especial con ingresos» con los afectados; (d) **anular una asignación docente** registrada por error (solo administrador, con motivo): si aún no empezó, o si empezó hoy y el docente no actuó en esa aula; queda en la auditoría; las demás se terminan antes |
| N-247 | **Alertas y riesgo tras la revisión (decidido por la responsable el 15-12-2026):** (a) una **racha** revisada vuelve a avisar cada día que crece (3 → 4 → 5…) y termina cuando el estudiante asiste; una descartada sigue callada; (b) el **riesgo** y las alertas abiertas los ve la tutora del aula vigente del estudiante; una alerta cerrada queda con el aula del día en que se cerró (la tutora anterior conserva lo de antes del cambio); (c) la **bandeja** oculta las alertas revisadas o descartadas hace más de 30 días, sin borrarlas: siguen en la ficha del estudiante; (d) en **vacaciones** el calendario de la familia y el de la ficha muestran el último mes del año escolar |
| N-248 | **Asistente tras la revisión (decidido por la responsable el 15-12-2026, precisa N-242):** «Está bien» solo marca la pregunta como bien entendida; el asistente aprende únicamente de «Corregir» (otra intención) con frases de 3 palabras o más. En la frase guardada se tapan también correos, números de 7 cifras o más y los nombres del personal y de los apoderados; el modelo local sigue recibiendo los nombres del personal para las preguntas sobre docentes |

**Abiertos**

| ID | Pendiente | Conducta mientras falte |
|---|---|---|
| N-15 | **Logo institucional** (RF-ORG-05): dónde guardarlo sin Storage en el plan gratuito (archivo estático en el frontend, como el escudo actual, o en la base de datos) | El carnet y los reportes usan el escudo del repositorio (`frontend/public/images`). La configuración institucional edita solo texto |
| N-19 | **Filas repetidas en la nómina** (**ratificado el 20-10-2026**): una fila **idéntica** a otra se cuenta una vez y se informa en la vista previa; el mismo documento con datos distintos **rechaza** la nómina | Decidido: así funciona el lector |
| N-20 | **Documento ya registrado con otro nombre o fecha de nacimiento** (**ratificado el 20-10-2026**): la fila queda **en conflicto** y no se importa; se revisa en la ficha (corrección con motivo) y se vuelve a importar. Nunca se une ni se corrige solo | Decidido: así funciona la importación |
| N-21 | **Silueta por sexo en el carnet:** la Base no guarda el sexo del estudiante (N-02). Para imprimir una silueta de hombre y otra de mujer habría que guardarlo (la nómina lo trae; el registro manual tendría que pedirlo) | **Cerrado por N-209** (10-11-2026): el carnet ya no lleva silueta |
| N-193 | **Datos de los estudiantes que ya no continúan (abierto el 29-10-2026):** la limpieza de un año (N-191) conserva la identidad de todos los estudiantes. Qué hacer con los datos personales de quienes ya no tienen asignación vigente ni la tendrán (retirados, trasladados, egresados) lo decide la institución al ratificar la política de conservación (N-09) | Se conservan |
| N-219 | **Avisos al celular para el personal (pedido por la responsable el 12-11-2026; amplía RF-NOT-01 y N-210):** hoy una solicitud nueva de apoderado avisa al administrador, al auxiliar y a la tutora del aula solo **dentro del sistema** (campana y contador del menú, que se actualizan cada minuto con la pestaña abierta); el aviso al celular con el sistema cerrado existe solo para las familias. Propuesta, **sin implementar**: que el personal pueda activar en su dispositivo los avisos al celular, empezando por «nueva solicitud de apoderado», reutilizando el envío que ya usan las familias. Requiere migración, API, pantalla y pruebas. Límites conocidos: en iPhone solo llegan con el sistema instalado en la pantalla de inicio y algunos navegadores los traen apagados. | Se acuerdan dos momentos al día para revisar la bandeja (por ejemplo, mediodía y 18:00) y se informa a las familias que la aprobación puede tardar hasta cinco días hábiles. |

Los pendientes nuevos se registran aquí con el siguiente número (N-233…).

## 19. Riesgos vigentes

| Riesgo | Medida |
|---|---|
| Plan gratuito: el backend se duerme o el proyecto se pausa | Pings programados; `pg_cron` para las tareas; contingencia en papel |
| Sin respaldos gestionados | Respaldo diario por el CIST y restauración ensayada (sección 12.3) |
| Límite de 500 MB | Estimación en la sección 10; limpieza planificada (sección 11.4) |
| Una sola persona desarrolla | Fases pequeñas, documentación por fase, revisión de compañeros y del monitor |
| Nóminas PDF con fuentes sin tabla Unicode (texto desplazado) | Lector por caracteres y fuente; conteo contra el Resumen; registro individual como alternativa |
| Las alertas de asistencia (§6.16) se leen como diagnóstico o sanción | Texto solo con cifras y «para que una persona lo revise»; nunca llegan a la familia; revisión y descarte auditados; el administrador puede desactivarlas (N-205, N-207) |
| El asistente (§6.17) envía por error un dato personal escrito en la frase | Elegir al estudiante con el buscador; filtro de nombres registrados y números de 8 o más dígitos antes de enviar; proveedor que no entrena con el contenido ni lo conserva; la frase no se guarda (RF-ASE-02, RF-ASE-09) |
| Datos reales de menores en la carpeta de trabajo (`Documentos Sensibles/`) | Mantenerla **fuera del repositorio**; nunca subirla a GitHub ni a la CI; borrarla cuando ya no se necesite |
| Precedencias mal implementadas | Función única de recálculo y escenario E-16 completo |
| Copiar el código anterior por prisa | Regla de la sección 17 |
| Divergencia entre esta Base y la Especificación | Esta Base prevalece; la Especificación se actualiza después (sección 0) |
| Lectores USB con otra distribución de teclado | Token solo alfanumérico en mayúscula; escenario E-15 |
| Cámara de la laptop con mala luz | Cámara externa o lector USB; búsqueda manual rápida |

## 20. Registro de cambios

### v2.77 — 15 de diciembre de 2026 (rama de integración `fase-20/ia-integrada`)

- **N-246, N-247 y N-248:** decisiones de la responsable sobre los hallazgos de la revisión de código del 12-12 (salida manual, día sin clases con asistencia, horario especial con ingresos, anular asignación docente; racha que crece, aula vigente para alertas y riesgo, bandeja de 30 días, calendario en vacaciones; aprendizaje del asistente y frase guardada sin datos personales).

### v2.76 — 15 de diciembre de 2026 (rama de integración `fase-20/ia-integrada`)

- **N-239 precisada:** la característica «faltas del resto del aula» del riesgo cuenta solo a quienes siguen en el aula (decisión de la usuaria; revisión de código del 12-12, hallazgo 43).
- **Asistente (decisión de la usuaria):** en «vinieron N y faltaron M», un día pendiente (vino, sin puntualidad calculada) cuenta como «vino», y se dicen las justificadas y el total del aula; si la base está saturada, el asistente lo avisa («Hay muchas consultas en este momento. Espera unos minutos…»).

### v2.75 — 6 de diciembre de 2026 (rama de integración `fase-20/ia-integrada`)

- **N-245:** botones de aula en todas las listas, textos sin jerga ni códigos internos, botones de 44 px, «Quitar filtros» en la lista vacía e «ID» → **N.º de carnet**. Solo interfaz.

### v2.74 — 5 de diciembre de 2026 (rama de integración `fase-20/ia-integrada`)

- **N-244:** interfaz para personas mayores (nombres más simples, tamaño de letra, contraste, «Mi tutoría», menú sin grupos para la docente, asistencia de hoy por aula y barra de filtros común). Solo interfaz.

### v2.73 — 4 de diciembre de 2026 (rama de integración `fase-20/ia-integrada`)

- **Integración de la IA (decisión de la responsable, 04-12-2026):** el asistente (F17, N-242) y el
  análisis de asistencia (F18 y F19) se juntan en una rama nueva solo para la demostración; las
  ramas originales y `main` no cambian. Las versiones 2.71 y 2.72 se numeraron en paralelo en las
  dos ramas: abajo quedan las dos historias. El asistente aprende a responder sobre los patrones y
  el riesgo con los mismos permisos de las pantallas (fase **F20**). Siguiente pendiente: **N-243**.

### v2.72 — 3 de diciembre de 2026 (rama de demostración `fase-19/prediccion-riesgo`)

- **N-239 a N-241, §6.19 y ADR-20 (decisiones D5 a D9 del plan aprobado):** predicción del riesgo
  de inasistencia con una regresión logística entrenada con datos simulados, puntuada en SQL
  cada noche; lista «Riesgo estimado» y bloque en la ficha, con el aviso permanente; apagada por
  defecto. Fase **F19**.

### v2.72 — 4 de diciembre de 2026 (rama del asistente `fase-17/asistente-modelo-propio`)

- **N-242 (ADR-21):** modelo propio del asistente (clasificador entrenado con frases ficticias y
  reglas de fechas; 166/172 en un examen independiente frente a 167/172 de Mistral, sin fechas
  inventadas), frase filtrada guardada 90 días, apartado «Asistente IA» del administrador,
  aprendizaje por corrección y recomendadas por perfil (RF-ASE-13 a 16; migración
  `20261210100000`).

### v2.71 — 2 de diciembre de 2026 (rama de demostración `fase-18/patrones-asistencia`)

- **N-234 a N-237, §6.18 y ADR-19 (decisión de la responsable):** la IA de la sustentación pasa a
  ser el análisis de asistencia: patrones (F18), alertas (F14) y predicción (F19), con datos
  simulados y solo para la demostración del 07-12-2026 (esta rama no se fusiona). P1 (día de la
  semana) y P3 (faltan juntos) son tipos nuevos de alerta; «faltan juntos» solo para el
  administrador y el auxiliar. Nuevas fases **F18** y **F19**.
- **N-231 en pausa:** el asistente de consultas no se elimina ni se publica (rama local
  `fase-17/asistente-b1-prueba`).
- **N-238 (03-12, tras la auditoría de la rama):** silencio con plazo, histéresis, interruptor
  propio y aula vigente para los patrones; la migración de F18 se protege contra un `db push`
  por descuido y «faltan juntos» queda condicionado al aviso de privacidad si se publicara.

### v2.71 — 1 de diciembre de 2026 (rama del asistente `fase-17/asistente-b1-prueba`)

- **F17 implementada en su rama (N-231, §6.17, ADR-18):** migración `20261206100000` (contexto,
  nombres solo para el backend, registro de uso sin la frase ni el estudiante, preguntas
  frecuentes y ranking de faltas sin justificar), módulo `assistant` del backend con el filtro de
  nombres, el cliente de Cloudflare Workers AI (Mistral Small 3.1, 92 de 92 frases ficticias) y
  las rutas `/asistente/…`, y la pantalla «Asistente» con su entrada en el menú, en la ficha y en
  la ayuda (`docs/avances/F17-asistente-consultas.md`). Queda pendiente RF-ASE-10 (utilidad de
  las alertas). Siguiente pendiente: **N-233**.

### v2.70 — 1 de diciembre de 2026

- **N-232 (observación de la responsable):** «Cambiar de aula» solo permite otra sección del
  mismo grado; el administrador corrige un grado registrado por error, con motivo y auditoría
  propia (RF-EST-06; migración `20261205100000`). Queda abierto **N-219**. Siguiente pendiente:
  **N-233**.

### v2.69 — 1 de diciembre de 2026

- **N-231, §6.17 y ADR-18 (decisión de la responsable):** asistente de consultas del personal en
  lenguaje natural (idea 1 de N-166). Un modelo de Cloudflare Workers AI solo traduce la frase
  filtrada a una de 20 intenciones; el sistema consulta con los permisos de la persona y arma la
  respuesta; los atajos llevan a la pantalla y la persona guarda. Incluye el ranking de faltas sin
  justificar y la utilidad de las alertas de F14. Nueva fase **F17**, después del piloto. Nuevo
  servicio en §12.1 y un riesgo en §19. Queda abierto **N-219**. Siguiente pendiente: **N-232**.

### v2.68 — 29 de noviembre de 2026

- **N-230 y RF-REP-09 (pedido del asesor de la responsable):** calendario de asistencia del
  estudiante en su ficha para el administrador, el auxiliar y el tutor (solo los días en su
  aula de tutoría), con el mismo contenido que ve la familia y sin quién registró. El docente
  de curso no lo ve. Queda abierto **N-219**. Siguiente pendiente: **N-231**.

### v2.67 — 29 de noviembre de 2026

- **N-228 (decisión de la responsable):** se retira **RNF-07** (ensayo de carga) por falta de
  tiempo antes de la entrega; queda como trabajo futuro. Se anotan sus comprobaciones de
  RNF-06 (unos 2 s por lectura), RNF-08 (367 ms y 754 ms de espera del servidor, bajo 2 s) y
  RNF-09 (importar o exportar no frena el escaneo).
- **N-229:** comprobaciones de campo de la responsable: RNF-13 (Edge, Firefox, Brave, Android e
  iPhone), RNF-12 (revisión propia, sin auditoría WCAG formal) y el modo sin conexión. RNF-11
  queda parcial: restauración ensayada, sin respaldo diario. Queda abierto **N-219**. Siguiente
  pendiente: **N-230**.

### v2.66 — 24 de noviembre de 2026

- **Coherencia documental (sin cambios de conducta):** las referencias vigentes al plazo de
  inactividad del personal pasan de «una hora» a **ocho horas** en §11.2, N-116, N-143, N-167,
  N-200 y N-201, según N-227. El navegador conserva **una hora** como respaldo cuando el servidor no
  informa `inactividad_segundos` (N-167). También se alinean §12.1 y §12.2 con el ping de **24
  horas** en cron-job.org (w21; «Mantener activo» solo lo complementa) y el botón «Iniciar el
  sistema» (N-221). No se reescriben las entradas históricas del
  registro de cambios ni de las fases.

### v2.65 — 19 de noviembre de 2026

- **N-223 (precisión, pedida por la responsable):** la advertencia de «no es la madre, el padre ni el tutor legal» pasa a **rojo** en el detalle de la solicitud y aparece también como etiqueta en la **bandeja**, solo en las solicitudes pendientes de otros familiares. Es un aviso: la regla la sigue imponiendo la base (sin la constancia de la autorización no se aprueba).
- Correcciones en celular: la tarjeta «Suspendidos hoy» del inicio ocupa todo el ancho y los «Datos técnicos» de la auditoría ya no se salen de la pantalla.
- Corrección general en celular (reportada por la responsable con capturas de Estadísticas): las casillas de una rejilla ya no se ensanchan por un nombre largo o una tabla, que hacían más ancha la página entera (Estadísticas, Docentes, Calendario). Revisadas 41 pantallas de administrador, auxiliar y docente a 360 px con nombres largos.

### v2.64 — 18 de noviembre de 2026

- **N-227 (hecho):** la sesión del personal vence a las **ocho horas** de inactividad, no a la hora (RF-ACC-05; migración `20261203100000`). Las familias siguen con siete días.
- **N-220 (hecho):** etiqueta «Posible duplicado» en la bandeja y el detalle de las solicitudes de apoderados (migración `20261203100100`).
- **N-221 (hecho):** aviso «El sistema se está iniciando» con el botón «Iniciar el sistema» cuando la API está dormida.
- Queda abierto **N-219** (avisos al celular para el personal), como trabajo futuro. Siguiente pendiente: **N-228**.

### v2.63 — 18 de noviembre de 2026

- **N-226:** restauración de prueba hecha (C-10) y guía `docs/operacion/respaldo-y-restauracion.md`, con lo que el respaldo no trae (tareas de `pg_cron`, secretos e historial de migraciones). Pendiente el respaldo diario del CIST.
- Quedan abiertos **N-219**, **N-220** y **N-221**. Siguiente pendiente: **N-227**.

### v2.62 — 18 de noviembre de 2026

- **N-224 (hecho):** la institución elige cuántos años cerrados conserva en línea (ninguno, uno o dos; empieza en dos) antes de poder limpiar un año; §11.4 y N-191 lo recogen (migración `20261202100000`).
- **N-225:** **Corte 2 declarado**: Excel impreso validado por el monitor y el auxiliar. Quedan pendientes de campo la contingencia en papel y el respaldo con restauración probada.
- Quedan abiertos **N-219**, **N-220** y **N-221**. Siguiente pendiente: **N-226**.

### v2.61 — 18 de noviembre de 2026

- **N-115 (aprobado):** la Dirección aprobó el aviso de privacidad; rige la versión `2026-11-18`, que deja de ser borrador (migración `20261201100000`). Vale para los registros nuevos; quien aceptó un borrador conserva la versión que aceptó.
- **N-223 (hecho):** aprobar a quien no es padre, madre ni tutor legal exige la constancia de la autorización escrita de uno de ellos (migración `20261201100100`; `api.vinculo_aprobar` gana `p_autorizacion_escrita`). Precisa N-111 y N-120.
- Quedan abiertos **N-219**, **N-220** y **N-221**. Siguiente pendiente: **N-224**.

### v2.60 — 14 de noviembre de 2026

- **N-222 (hecho):** la campana y la bandeja «Avisos» marcan como leídos los avisos que muestran, al abrirlas; durante esa vista siguen señalados como «Nuevo» y desaparece el botón por aviso (migración `20261130100000`, RF-MES-05). No cambian los avisos calculados (salida temporal vencida, permanencia vencida) ni los contadores del menú.
- **N-218 (hecho):** la lista de «Estudiantes» indica quién tiene apoderado vinculado, filtra por eso y, con un aula elegida, da el resumen (con apoderado, sin apoderado, con solicitud pendiente), con el ámbito de las solicitudes (matriz §5, RF-EST-04; migración `20261130100100`). La tarjeta de Inicio queda fuera.
- Quedan abiertos **N-219**, **N-220** y **N-221**. Siguiente pendiente: **N-223**.

### v2.59 — 13 de noviembre de 2026

- **N-217:** los correos del sistema no llegan a las casillas de Hotmail ni de Outlook (remitente compartido del proveedor de envío). No se cambia el envío hasta tener el correo institucional; mientras tanto el sistema recomienda Gmail en el registro de apoderados, en «Mis datos» y al invitar personal. Sin migraciones.
- **N-218 (abierto):** ver por aula qué estudiantes tienen apoderado vinculado, con una columna y un filtro en la lista de «Estudiantes». Aceptado por la responsable; se implementa después de los primeros días del piloto.
- **N-219 y N-220 (abiertos):** avisos al celular para el personal y marca de «posible duplicado» cuando dos solicitudes del mismo estudiante traen el mismo documento del apoderado. Anotados por pedido de la responsable; sin fecha.
- **N-221 (abierto):** botón «Iniciar el sistema» para cuando la API esté dormida, porque ni el sitio ni el ping externo la despiertan. Mientras tanto, el ping corre las 24 horas.
- **N-222 (abierto):** que la campana marque los avisos como leídos al abrirla, en vez de uno por uno. Siguiente pendiente: **N-223**.

### v2.58 — 12 de noviembre de 2026

- **N-215:** antes del primer día del año, el apoderado ya puede solicitar el vínculo (cuenta el aula próxima del estudiante) y lo resuelven el administrador, el auxiliar o la tutora que tendrá el aula ese primer día (migración `20261129100000`; el menú de la tutora usa el dato nuevo «vigente_al_empezar»). Lo detectó la responsable al crear la cuenta de la tutora del piloto, con inicio el 13-11.
- **N-216:** antes del primer día del año, el docente ve a los estudiantes de las aulas que tendrá ese día y la tutora gestiona los carnets de su aula (migración `20261129100100`). Siguiente pendiente: **N-217**.

### v2.57 — 11 de noviembre de 2026

- **N-214:** el listado de carnets del aula incluye a los estudiantes cuya asignación todavía no empieza, para imprimirlos antes del primer día (migración `20261128100000`). Lo detectó la responsable al cargar el aula del piloto con inicio el 13-11. Siguiente pendiente: **N-215**.

### v2.56 — 11 de noviembre de 2026

- **N-213:** datos del apoderado: él cambia su celular y su correo (con confirmación); nombres, apellidos y documento los corrige la institución a su pedido (migración `20261127100000`). Precisa N-98 y N-110. Siguiente pendiente: **N-214**.

### v2.55 — 11 de noviembre de 2026

- **N-212:** varios días sin clases de una vez en el calendario (RPC `api.calendario_excepcion_crear_rango`, migración `20261126100000`). Siguiente pendiente: **N-213**.

### v2.54 — 11 de noviembre de 2026

- **N-211:** el carnet pasa al diseño horizontal de la tutora del aula del piloto (86 × 54 mm, 10 por hoja A4); precisa **N-209** y **RF-QR-03**. Siguiente pendiente: **N-212**.

### v2.53 — 11 de noviembre de 2026

- **N-210:** la tutora aprueba, rechaza y revoca los vínculos de apoderados de su aula de tutoría (matriz §5; migración `20261125100000`). Siguiente pendiente: **N-211**.

### v2.52 — 10 de noviembre de 2026

- Ajustes de la usuaria antes de la prueba piloto (W14 a W21 en `docs/auditoria/2026-11-revision-usuaria-3.md`): **N-209**, el carnet sigue su nueva maqueta y deja la silueta (cierra **N-21**). Los demás cambios son de presentación (menú agrupado, listas en Justificaciones, Suspensiones y Corregir asistencia, filtros, actualización automática, fechas tecleadas) y no cambian reglas. La v2.51 queda para la rama de manuales (`fase-16/manual-tecnico`, §14). Siguiente pendiente: **N-210**.

### v2.50 — 5 de noviembre de 2026

- **§12.1 (Render):** el ping de «Mantener activo» llama a Render directamente y la función de Pages reintenta cuando la Cloudflare de Render responde con un desafío (W2 de la tercera revisión, `docs/auditoria/2026-11-revision-usuaria-3.md`). Sin cambios de reglas.

### v2.49 — 4 de noviembre de 2026

- **F14 aprobada:** el monitor aprobó la idea 3 de **N-166** (alertas tempranas de patrones de asistencia), que pasa a resueltos; las ideas 1 y 2 quedan como posibles. Nueva sección **§6.16** (**RF-ALE-01** a **07**), filas en la matriz §5, aclaración en §3.2, módulo `alerts` (§9.2), tarea diaria (§9.6), tablas (§10), fila F14 en §15, escenarios **E-25** y **E-26** (§16), riesgo en §19. Decisiones **N-203** a **N-208** y **ADR-17**. Siguiente pendiente: **N-209**.

### v2.48 — 4 de noviembre de 2026

- Tercera revisión de la usuaria (`docs/auditoria/2026-11-revision-usuaria-3.md`): el ingreso manual de hoy solo dentro del horario del día, salvo habilitación (**N-202**, W1, precisa RF-ASI-04); dudas sobre la sesión de una cuenta del personal que es apoderada (N-143), el horario de los avisos (N-160) y los bloqueos, respondidas sin cambios. Fase **F16** en §15. Siguiente pendiente: **N-203**.

### v2.47 — 30 de octubre de 2026

- Reglas del arranque sin red (**F12b-2**, RF-OFF-01 precisado, **ADR-16**, amplía ADR-15): caché solo del armazón (**N-198**), última cuenta conocida y solo el escáner sin red (**N-199**), límite de una hora sin actividad en el equipo (**N-200**, opción elegida por la usuaria) y confirmación con el servidor al volver la red, con el cierre de sesión sin red completado entonces (**N-201**). Siguiente pendiente: **N-202**.

### v2.46 — 30 de octubre de 2026

- Reglas del modo sin conexión (**F12b**, RF-OFF-01 precisado, **ADR-15**): solo el escáner (**N-194**), cola local por cuenta (**N-195**), hora del dispositivo acotada y marcada como diferida (**N-196**) y vencimiento al cambiar el día (**N-197**). F12b se divide en F12b-1 (cola) y F12b-2 (arranque sin red). Siguiente pendiente: **N-198**.

### v2.45 — 29 de octubre de 2026

- Plan de **F12** dividido en F12a (limpieza de años cerrados y aviso del 70 %) y F12b (sin conexión). Reglas de la limpieza (**N-191**: elegibilidad N-09, un solo modo de seudonimización y depuración con resumen agregado, exportación verificada con huella, año limpiado sin estado nuevo y sin reabrir) y del aviso del límite (**N-192**); nota en §7.9. Pendiente abierto **N-193** (estudiantes que no continúan). Siguiente pendiente: **N-194**.

### v2.44 — 28 de octubre de 2026

- **F15 terminada** (§15): ayuda por capítulos con capturas (F15a, F15b), recorridos guiados general y por pantalla (F15c, F15d) y manual en PDF (F15e). Las decisiones N-187 a N-190 quedan implementadas; sin reglas nuevas. Siguiente pendiente: **N-191**.

### v2.43 — 28 de octubre de 2026

- Segunda revisión de la usuaria (`docs/auditoria/2026-10-revision-usuaria-2.md`, V1 a V4): **ayuda en la aplicación** por capítulos y «?» por pantalla, recorrido guiado por rol, manual en PDF desde los mismos capítulos y la forma de entrega a la institución. Nueva sección §6.15 (**RF-AYU-01** a **04**), convención de mantenimiento en §14, fase **F15** en §15 (antes que F12 y F14). Decisiones **N-187** a **N-190**. Siguiente pendiente: **N-191**.

### v2.42 — 27 de octubre de 2026

- Reglas de **F13e — operación diaria** (U10, U16, U18, U20): relación diaria en Excel por hojas, cámara y horarios en el escáner, cierre del día con casillas y Movimientos reorganizado. F13e se entrega en dos PR: Excel y escáner; cierre y Movimientos. Decisiones **N-183** a **N-186**. Siguiente pendiente: **N-187**.

### v2.41 — 27 de octubre de 2026

- Reglas de **F13d — solicitudes de apoderados** (U6, U8): aviso en la campana al llegar una solicitud y bandeja con filtro por aula y cajas de conteo. Decisiones **N-181** y **N-182**. Siguiente pendiente: **N-183**.

### v2.40 — 24 de octubre de 2026

- Reglas de **F13c — la ficha del estudiante como centro** (U7, U11 a U14): acciones desde la ficha (suspender, justificar, corregir un día, resolver casos), «Corregir asistencia», WhatsApp al apoderado aprobado y las cajas de Inicio. F13c se entrega en dos PR: la ficha y las cajas de Inicio. Decisiones **N-178** a **N-180**. Siguiente pendiente: **N-181**.

### v2.39 — 24 de octubre de 2026

- Reglas de **F13b — ficha del personal, auditoría legible y asignaciones** (U2, U4, U5 a y b): quién ve la ficha del personal y quién corrige el nombre propio (matriz §5), auditoría en lenguaje claro con filtros por tema y persona, y varias aulas en una asignación (todas o ninguna). F13b se entrega en dos PR: auditoría legible y ficha del personal. Decisiones **N-175** a **N-177**. Siguiente pendiente: **N-178**.

### v2.38 — 24 de octubre de 2026

- Plan (§15): **F13** reúne las mejoras de la revisión de la usuaria (antes que F12, a pedido de ella) y **F14** la IA (si se aprueba N-166). Reglas de **F13a — invitaciones y filtros del personal**: cancelar y reenviar invitaciones, duración de los enlaces y filtros por rol. Decisiones **N-171** a **N-174**. Siguiente pendiente: **N-175**.

### v2.37 — 24 de octubre de 2026

- Precisiones de la **revisión integral** (`docs/auditoria/2026-10-revision-integral.md`) aprobadas por la usuaria para la fase **F11f**: plazo de la sesión en el navegador (precisa N-143), cuándo se avisa «aún sin registro» (precisa N-148 y N-149), intentos del registro público (precisa N-112) y resultado de operaciones inciertas para cualquier cuenta. Decisiones **N-167** a **N-170**. Siguiente pendiente: **N-171**.

### v2.36 — 23 de octubre de 2026

- Reglas de **F11e — Web Push** que no estaban en la Base: texto en la pantalla bloqueada, protección del destino, celulares por apoderado, cerrar sesión, horario del despacho, al tocar el aviso, iPhone, quién activa, auditoría y contacto VAPID. Decisiones **N-156** a **N-165**. Nuevo pendiente abierto **N-166** (ideas de IA, no aprobadas). Siguiente pendiente: **N-167**.
- §12.1: la fila de Web Push nombra la Edge Function `despacho-avisos` y su guía `docs/operacion/web-push.md`.

### v2.35 — 23 de octubre de 2026

- **N-151** precisado: entre 5 intentos hay 4 esperas (1, 2, 4 y 8 minutos), como quedó implementado en F11d. Siguiente pendiente: **N-156**.

### v2.34 — 23 de octubre de 2026

- Reglas de **F11d — outbox** que no estaban en la Base: cómo nace un aviso (triggers), qué hechos avisan, solo el resultado final, correcciones, cuándo se genera, suscripción, plazos, conservación, contenido sin nombres, hechos de otro día y quién despacha. Decisiones **N-145** a **N-155**. La sección 10 detalla las tablas del outbox. Siguiente pendiente: **N-156**.

### v2.33 — 23 de octubre de 2026

- Reglas de **F11c — consulta del apoderado** que no estaban en la Base: qué ve de cada día, justificaciones, lo que nunca ve, hoy antes del cierre, días sin clases, periodo, estado vigente, estadísticas, varios hijos, estudiante retirado, sesión de 7 días para las familias (revisa N-116) y horas. Decisiones **N-133** a **N-144**. Siguiente pendiente: **N-145**.

### v2.32 — 23 de octubre de 2026

- Reglas de **F11b — vínculos** que no estaban en la Base: verificación al aprobar, motivo interno, retiro por el apoderado, volver a solicitar, solicitudes antiguas, contador, datos para decidir, cambios del estudiante, resolución simultánea, apoderados en la ficha, sin correo y personal apoderado en la bandeja. Decisiones **N-120** a **N-132** (N-132 surgió durante la implementación y la usuaria la confirmó). Siguiente pendiente: **N-133**.

### v2.31 — 23 de octubre de 2026

- **N-119** cambia N-113: sin la clave de Turnstile la API arranca igual y solo el registro de familias queda no disponible. Siguiente pendiente: **N-120**.

### v2.30 — 22 de octubre de 2026

- Reglas de **F11a — cuentas de familia** que no estaban en la Base: contraseña por enlace, correo de activación, enlace vencido, correo ya registrado, documento y teléfono del apoderado, parentesco, límites, CAPTCHA por entorno, inicio de familia, aviso de privacidad y sesión. Decisiones **N-105** a **N-116**.
- **ADR-14** sustituye a ADR-12: una sola cuenta para quien es personal y apoderado (N-117), y nadie aprueba su propia solicitud (N-118). Siguiente pendiente: **N-119**.

### v2.29 — 22 de octubre de 2026

- Reglas de **E3** decididas antes de F11a: división en cinco subfases, registro del apoderado con el primer hijo, identificación del estudiante (documento o ID, fecha de nacimiento, grado y sección), defensas del registro, más hijos, limpieza de cuentas y ratificación del ID correlativo. Decisiones **N-97** a **N-104**; precisan RF-APO-02 y N-04. Siguiente pendiente: **N-105**.

### v2.28 — 22 de octubre de 2026

- Reglas de **F10e — incidencias docentes** que no estaban en la Base: aula, fecha de la situación, datos del caso, «todos los auxiliares», asumir, reasignar, resolver y cancelar, edición, posible duplicado, contador, años y meses cerrados, docentes con movimientos y permanencias, y administrador. Decisiones **N-84** a **N-96**. Siguiente pendiente: **N-97**.
- F10e terminada (`docs/avances/F10e-incidencias-docentes.md`): E2 completa.

### v2.27 — 22 de octubre de 2026

- Reglas de **F10d — cierre diario y salida automáticos** que no estaban en la Base: horas, frecuencia, recuperación, elegibilidad, dudas, confirmación, bloqueos, configuración, avisos, cierre deshecho y `pg_cron` en la nube. Decisiones **N-72** a **N-83**. Siguiente pendiente: **N-84**.

### v2.26 — 22 de octubre de 2026

- Reglas de **F10c — permanencias y pendientes de salida** que no estaban en la Base: vigencia y fechas, estudiantes, salida con permanencia, vencida, anulación, responsable, «sin salida», acciones y docentes. Decisiones **N-62** a **N-71**. Siguiente pendiente: **N-72**.

### v2.25 — 22 de octubre de 2026

- **N-61 cambiada** por la usuaria: el estudiante incorporado en un día ya cerrado queda «sin ingreso» (sin falta automática) y se regulariza a mano; el cierre mensual no procede con casillas sin clasificar en días cerrados (F10b2). Siguiente pendiente: **N-62**.

### v2.24 — 22 de octubre de 2026

- **F10b — salidas y retornos** cerrada (`docs/avances/F10b-salidas-y-retornos.md`). Decisiones **N-59** (coherencia de la hora de un movimiento), **N-60** (anulados en «Actividad») y **N-61** (incorporación en un día ya cerrado, para una fase pequeña posterior). Siguiente pendiente: **N-62**.

### v2.23 — 22 de octubre de 2026

- Reglas de **F10b — salidas y retornos** que no estaban en la Base: medio manual, datos obligatorios, horario, salida manual de C1, salida regular estando fuera, retraso, bloqueos, reingreso, fechas, mes cerrado, anulación y docentes. Decisiones **N-47** a **N-58**. Siguiente pendiente: **N-59**.

### v2.22 — 22 de octubre de 2026

- **Interfaz** (`docs/avances/F10i-interfaz.md`), con las referencias de Figma solo como guía: barra superior con avisos y operador, menú contraíble, Configuración con submenú, Inicio con cifras reales y el calendario del mes, Estudiantes con resumen del año, Estadísticas con gráficos, navegación por niveles y estudiantes destacados, y la asistencia en la ficha. Decisiones **N-42** a **N-46**. Siguiente pendiente: **N-47**.

### v2.21 — 22 de octubre de 2026

- Decisiones **N-40** (en pantalla, el Excel deja fijo solo el encabezado) y **N-41** (E2 se divide en F10b–F10e). Siguiente pendiente: **N-42**.

### v2.20 — 21 de octubre de 2026

- **Despliegue seguro** (`docs/avances/F10a-despliegue-seguro.md`, guía `docs/operacion/despliegue.md`): D03 y D04 cumplidos. Precisiones de implementación de §11.2 y §12.1: los correos de invitación y recuperación llevan un código de un solo uso (no la sesión) que la página canjea y borra de la URL; la CSP y las demás cabeceras salen de `frontend/despliegue/cabeceras.ts`; el reenvío de `/api` es una función de Cloudflare Pages; los logs de producción son JSON con `request_id` y sin la consulta de las URL (RNF-16).

### v2.19 — 20 de octubre de 2026

- **F9b terminada en software** (`docs/avances/F9b-corte-2.md`): lista de estudiantes sin aula (RF-EST-10) con incorporación para preparar el año nuevo (RF-EST-09) y compensación de lotes de importación (RF-IMP-09). Con esto el software del Corte 2 está completo; para declararlo falta validar el Excel impreso (§6.10.1).
- Precisión de implementación (N-38): una asignación anulada se guarda completa en un historial propio y deja de contar en todo el sistema; la ficha la muestra.

### v2.18 — 20 de octubre de 2026

- Decisiones para F9b: **N-36** (alcance de la lista de estudiantes sin asignación), **N-37** (preparación del año nuevo: importar e incorporar uno a uno), **N-38** (compensar un lote anula sus asignaciones) y **N-39** (las dependencias bloquean la compensación). Siguiente pendiente: **N-40**.

### v2.17 — 20 de octubre de 2026

- Decisiones de la usuaria tras la segunda revisión de la auditoría: **N-33** (RF-IMP-09 en F9b, bloque separado), **N-34** (activar el año siguiente solo después del fin del activo; marcación del día solo en el año `ACTIVO`; §7.9) y **N-35** (cumplir D02; propuesta de ADR para D06). Plan (§15): F9b incluye RF-IMP-09. Siguiente pendiente: **N-36**.

### v2.16 — 20 de octubre de 2026

- **Auditoría integral y estabilización** (`docs/auditoria/2026-10-20-auditoria-integral.md`, rama `fase-09/auditoria-integral`). Sin reglas nuevas; precisiones de implementación:
  - cerrar el año pone la causa `FIN_DE_AÑO` a las asignaciones que llegaban abiertas hasta el fin del año (RF-EST-07, previsto en F4 para C2);
  - un día sin asignación efectiva ni ingreso físico (por ejemplo, tras un retiro retroactivo) no produce estado diario (invariante 8), aunque tenga una regularización o una justificación;
  - toda modificación de un mes toma un bloqueo compartido del mes y el cierre mensual uno exclusivo: la instantánea del cierre coincide siempre con el estado vivo (invariante 11, ADR-08); reabrir un mes bloquea la fila del año igual que cerrar el año (E-19 bajo concurrencia).
- Playwright queda configurado (§13): pila efímera completa con datos ficticios, 14 flujos por rol y trabajo de CI. Siguiente pendiente: **N-33**.

### v2.15 — 20 de octubre de 2026

- Plan (§15): se agrega **F9b** para lo que falta del Corte 2 (RF-EST-09/10 y Playwright), que no tenía fase. El tablero `docs/avances/README.md` reúne todo lo pendiente («Lo que falta») para retomar en otra sesión.

### v2.14 — 20 de octubre de 2026

- **F9 terminada en software** (`docs/avances/F9-cierre-mensual.md`): cierre mensual versionado con reapertura y mes cerrado protegido (E-18, E-22), cerrar y reabrir el año (E-19), reporte mensual preliminar y definitivo en pantalla y en Excel con la plantilla de los auxiliares (E-21), estadísticas (E-20), resumen de actividad, consulta de auditoría (RF-AUD-01) y bandeja de avisos internos.
- Precisión: un mes se considera terminado en su último día o en el fin del año escolar, lo que ocurra antes.
- Para declarar el Corte 2 faltan RF-EST-09/10 (estudiantes sin asignación y preparación del año nuevo), que no tenían fase, y los flujos Playwright.

### v2.13 — 20 de octubre de 2026

- Decisiones para F9 (reporte mensual): **N-29** (preliminar: blanco sin cierre, P pendiente), **N-30** (cambio de sección = Trasladado / Sin matrícula), **N-31** (una hoja por aula) y **N-32** (A4 horizontal).

### v2.12 — 20 de octubre de 2026

- Ajustes de interfaz pedidos por la usuaria (rama `fase-08b/ajustes-interfaz`): documento mostrado solo con su número; botones visibles en Carnets; registro manual con la lista del aula en orden alfabético, filtros y un botón por estudiante («Más…» para motivo, nota u hora anotada); filtro por grado y sección en Estudiantes; calendario mensual por colores con **N-28** (categoría de los días no lectivos).

### v2.11 — 20 de octubre de 2026

- **F8 terminada en software** (`docs/avances/F8-regularizacion.md`): justificaciones (también por adelantado), regularización, presencia confirmada, anulación de ingresos, suspensiones con excepciones y levantamiento, deshacer cierre, bloqueos y habilitaciones, y bandeja de casos en revisión. La función única de recálculo aplica toda la §7.5 (E-16) y la suspensión cumple E-23.
- Precisiones de implementación: un cambio de calendario (no lectivo o jornada especial) sobre una fecha con registros abre un caso `CAMBIO_CALENDARIO`; la interrupción no. Bloqueos y habilitaciones no son retroactivos. Hasta F9, «periodo abierto» = año no cerrado.

### v2.10 — 20 de octubre de 2026

- Decisiones del bloque B de F8 ratificadas por la usuaria: **N-25** (RECHAZADO para el ingreso de un suspendido), **N-26** (la suspensión también impide la presencia confirmada y la regularización de presencia) y **N-27** (levantar desde una fecha).

### v2.9 — 20 de octubre de 2026

- Decisiones para F8: **N-22** (justificación por adelantado), **N-23** (anular un ingreso registrado por error) y **N-24** (excepción a una suspensión = fechas con ingreso permitido).
- Precisión de implementación: mientras no exista el cierre mensual (F9), «periodo abierto» en F8 significa **año escolar no cerrado**; la comprobación vive en una sola función que F9 amplía con el cierre mensual.

### v2.8 — 20 de octubre de 2026

- **F7 terminada en software** (`docs/avances/F7-asistencia.md`): hechos de asistencia, estado diario con función única de recálculo (§7.5), ingreso QR y manual, salida regular y manual con motivo, cierre diario con vista previa, relación diaria (CSV) y avisos de cierre pendiente. **N-16 completado** (`app.aula_tiene_registros_entre` mira hechos y cierres).
- Precisiones de implementación de C1: una salida por día; la relación diaria se exporta como CSV de texto desde el navegador; el escáner ignora el mismo carnet durante 4 segundos.
- El Corte 1 se declara completo cuando la usuaria haga las pruebas de campo (cámara, lector USB, 3–5 puestos) y exista el respaldo operativo (§12.3).

### v2.7 — 20 de octubre de 2026

- **F6 terminada** (`docs/avances/F6-carnets.md`): credenciales con huella SHA-256 y una sola activa por estudiante, PDF en el servidor con ReportLab (§13 decidido), reposición con motivo, `credencial_resolver` solo con sesión de ADMIN o AUXILIAR. El carnet sigue la maqueta de la usuaria con **silueta neutra**.
- **N-19 y N-20 ratificados** por la usuaria (filas repetidas de la nómina; documento ya registrado con otros datos).
- Nuevo pendiente **N-21** (silueta por sexo requeriría guardar el sexo).

### v2.6 — 19 de octubre de 2026

- **F5 terminada** (`docs/avances/F5-importacion-pdf.md`). E-07 comprobado de forma local: las 4 nóminas reales coinciden con su Resumen (34, 1, 1, 1).
- §6.4.1 precisada: la nómina de 34 tiene 36 filas porque repite 2 estudiantes en filas idénticas; con la versión fijada de `pdfplumber` no aparece el desplazamiento, que se conserva como respaldo.
- Nuevos pendientes **N-19** (filas repetidas) y **N-20** (documento con otros datos), con la conducta aplicada mientras se ratifican.
- Precisiones de implementación: la confirmación vuelve a leer el PDF (las filas aplicadas salen del archivo y no del navegador); el lote guarda la huella SHA-256 y el resultado por fila sin copiar datos personales; un estudiante ya registrado sin aula en el periodo se **incorpora** con su mismo ID.

### v2.5 — 19 de octubre de 2026

- **F4 terminada** (`docs/avances/F4-estudiantes.md`). Se resolvieron **N-16** (casos en revisión por incorporación retroactiva solo si hay registros), **N-17** (formatos de documento) y **N-18** (código y DNI vigentes a la vez; anulación de documentos erróneos).
- Precisiones de implementación: la causa `FIN_DE_AÑO` no se elige a mano (la pondrá el cierre del año, C2) y `CAMBIO_AULA` la pone el cambio de aula; el término exige motivo para todas las causas (invariante 10); el docente consulta estudiantes solo del día de hoy y de sus aulas; corregir las fechas de un año mueve las asignaciones abiertas al nuevo fin y rechaza dejar alguna fuera.
- Invitaciones (F2): un rechazo de Auth y una clave secreta mal configurada ya no se muestran como resultado incierto (`invitacion_rechazada`, `configuracion_incompleta`).

### v2.4 — 20 de octubre de 2026

- **F2 estabilizada** tras la auditoría del 19-10-2026 (`docs/avances/F2-acceso.md`, «Estabilización»): invitación con estado durable y conciliación con Auth (§9.5, §11.2), prohibición de autoasignación de roles (RF-ACC-02), motivo al corregir datos (invariante 10), resultado incierto conservado en la interfaz (RF-ASI-05), recuperación que distingue fallos técnicos (invariante 12), inactividad compartida entre pestañas (RF-ACC-05) y `reloj_escolar` con autorización.
- **F3 terminada** (`docs/avances/F3-organizacion-escolar.md`). Precisiones de implementación: al activar un año, el ACTIVO anterior pasa a `EN_CIERRE` (§7.9); la jornada especial con horario propio se registra como excepción del calendario más excepción de horario de la misma fecha; la zona horaria no se edita desde la aplicación; el horario general no se siembra (se configura al instalar).
- Nuevo pendiente **N-15** (logo institucional).
- Pruebas SQL: la batería completa se ejecuta en una base efímera (`npm run db:test:aislado`); una prueba omitida no cuenta como aprobada.

### v2.3 — 19 de octubre de 2026

- F2 terminada (`docs/avances/F2-acceso.md`). Las asignaciones docentes pasan a F3.
- **Diseño de ingreso aprobado** (maqueta de Figma de la usuaria): foto de fondo (`frontend/public/images/fondo-acceso.jpg`; con autorización si aparecen menores reconocibles), tarjeta con franjas roja y amarilla, colores del escudo en *tokens* (`frontend/src/index.css`). La identidad del resto de la aplicación se ajusta progresivamente.
- «Crear cuenta nueva» solo en E3, para apoderados.
- Cambio de operador: aviso explícito en la pantalla de ingreso (RF-ACC-06).
- Frontend sin TanStack Query por ahora (`useConsulta` y `useComando` propios).
- Supabase en la nube: configuración en el panel y verificación de solo lectura (§12.1). Se descarta `supabase config push` para la nube.

### v2.2 — 19 de octubre de 2026

- Se resolvieron N-12 (se guarda la fecha de nacimiento), N-13 (varios apoderados por estudiante) y N-14 (orden alfabético).
- Repositorio del proyecto nuevo: `Registro_de_Asistencia_QR/` (remoto privado `sawita-09/asistencia-qr-alfonso-ugarte`). Desde esta versión, la copia vigente de la Base vive en `docs/BASE_MAESTRA.md` dentro del repositorio.

### v2.1 — 19 de octubre de 2026

- Se resolvieron N-01 a N-11.
- Se analizaron las 4 nóminas SIAGIE (sección 6.4.1): estructura, fuente desplazada y validación contra el Resumen (nuevo RF-IMP-11; el identificador RF-IMP-10 de XLSX no se recicla).
- Se describió la plantilla del reporte mensual (sección 6.10.1).
- Carnet con fecha de emisión.
- Motivo opcional en el registro manual.
- Web Push con Edge Function y `pg_cron`.
- Propuesta de conservación de datos.
- Nuevos pendientes: N-12 (fecha de nacimiento), N-13 (varios apoderados por estudiante) y N-14 (orden del reporte).

### v2.0 — 19 de octubre de 2026

Incorpora las respuestas de la responsable a las preguntas Q01–Q58, R01–R27 y V01–V18 (documento `PREGUNTAS_RIESGOS_Y_REUTILIZACION_2026-10-19.md`).

**Cambios principales**

- **Proyecto nuevo** desde cero, en lugar de evolucionar el anterior (ADR-01). Se eliminaron el inventario y la ruta de refactorización del código existente (secciones 10, 11 y 15 de la v1.2), las versiones de bibliotecas como compromiso y los escenarios ligados al código anterior.
- **Infraestructura 100 % gratuita** (sección 12): `pg_cron` en lugar de un worker permanente (ADR-09) y respaldo a cargo del CIST.
- **Identidad del actor** por el JWT del usuario y **esquema privado** (ADR-04 y ADR-05).
- **ID de estudiante** visible para el docente y en el carnet; el DNI y el código solo para administrador y auxiliar.
- Reglas cerradas:
  - precedencia de clasificaciones (sección 7.5);
  - registro manual siempre elegido por el auxiliar;
  - presencia confirmada;
  - estados del año, incluido `EN_CIERRE`;
  - calendario con patrón semanal;
  - horarios con excepciones;
  - ventana de salida;
  - salida manual con motivo en C1;
  - bloqueos y habilitaciones;
  - alcance de la justificación;
  - contingencia en papel hasta el cierre mensual;
  - limpieza y seudonimización.
- **Cuentas separadas** para personal y familia; el apoderado se registra por su cuenta y solicita el vínculo con ID, grado y sección, con aprobación del personal.
- Compatibilidad con Windows 10, Chrome y Edge, cámara externa y **lector QR USB**.
- Se retiraron los pendientes P-01 a P-22 de la v1.2 (resueltos o reemplazados por N-01 a N-11). Se retiró RF-IMP-10 (XLSX). Telegram, WhatsApp y SMS pasan a ser integraciones futuras.

La v1.2 completa se conserva en `historial_documental/`.
