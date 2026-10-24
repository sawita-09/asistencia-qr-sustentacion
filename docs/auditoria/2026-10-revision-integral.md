# Revisión integral del código — 23 de octubre de 2026

- **Alcance:** todo lo fusionado en `main` hasta `296df96` (F0 a F11e, con su configuración en
  la nube): las 60 migraciones, la Edge Function `despacho-avisos`, el backend FastAPI, el
  frontend React, la CI, los scripts de pruebas y las guías de operación. Fuente de verdad:
  Base Maestra **v2.36**, ADR-01 a ADR-14, `docs/guias/migraciones.md`.
- **Rama:** `revision/2026-10-integral`, creada desde `main` actualizado. Solo informe: no se
  corrigió nada (los arreglos esperan la aprobación de la usuaria).
- **Antecedentes:** [auditoría integral](2026-10-20-auditoria-integral.md) y
  [segunda revisión](2026-10-20-segunda-revision.md) del 20-10-2026. Se comprobó que sus
  correcciones (A1 a A6, P1 a P6) siguen vigentes en el código actual; nada de eso se repite
  aquí.
- **Entorno:** solo pilas efímeras con datos ficticios (batería SQL en la 54342 y pila de punta
  a punta recién creada). No se tocó la nube, no se usaron `backend/.env` ni
  `frontend/.env.local`, no se abrió `Documentos Sensibles/`, no se hizo `git push`. Los
  scripts de apoyo quedaron en `/tmp/rev/`.
- **Modelo:** Claude Fable 5.1 (Claude Code).

## 1. Resumen

El sistema está en buen estado: la línea base pasa completa (1534 pgTAP, 10 scripts de
concurrencia, 221 pytest, 303 Vitest, 23 Deno, Playwright 39/39 e integración real del
despacho), los privilegios y el actor por JWT se cumplen en las 60 migraciones, la familia no
ve motivos, notas, autores ni documentos, y ni el outbox ni los registros de la Edge Function
llevan nombres ni destinos.

Se encontraron **4 hallazgos confirmados con pruebas** (1 alto, 3 medios) y **3 bajos**.
Ninguno produce datos incorrectos en el registro oficial ni filtra datos de menores. El más
importante es que la interfaz cierra la sesión de una **cuenta solo de familia tras una hora**
sin actividad aunque la Base (N-143) y el servidor dan **7 días**. Los otros tres medios son:
una corrección «aún sin registro» que llega a familias que nunca recibieron el aviso original
(o en bloque, al retirar a un estudiante), la enumeración de correos sin tope en el registro
público, y que una cuenta de familia no puede consultar el resultado de una operación incierta.

## 2. Línea base (antes de cambiar nada)

| Comprobación | Resultado real |
|---|---|
| `npm run db:test:aislado` (migraciones desde cero, lint, pgTAP, concurrencia) | Lint limpio · **1534 pgTAP** en 58 archivos, `Result: PASS` · **10 scripts** de concurrencia OK |
| Backend: `ruff check`, `ruff format --check`, `mypy app`, `pytest` | OK · 103 archivos formateados · 62 archivos sin errores de tipos · **221 pytest** |
| Frontend: `lint`, `format:check`, `typecheck`, `test`, `build` | oxlint OK · Prettier OK · `tsc` OK · **303 Vitest** (60 archivos) · build OK (aviso de tamaño del paquete principal, 893 kB) |
| Edge Function: `deno fmt --check`, `deno lint`, `deno check *.ts`, `deno test -A` | 11 archivos formateados · 10 sin avisos · tipos OK · **23 pruebas** |
| Playwright con pila e2e recién creada (`entorno_e2e.sh apagar` y luego `DETENER=1 bash …`) | **39/39** en 5,3 min · integración del despacho: «el despacho real envía, descifra el celular, caduca el 410 y deja en reintento el 500» |

Todo pasó a la primera. Por eso cada hallazgo se reprodujo con una prueba o un script propio,
y además se comprobó que la prueba de seguridad base detecta fallos (sección 5).

## 3. Tabla de hallazgos

| N.º | Sev. | Estado | Dónde | Qué pasa | Regla afectada |
|---|---|---|---|---|---|
| R1 | **Alta** | CONFIRMADO | `frontend/src/auth/actividad.ts:18,37-52`; `ProveedorSesion.tsx:169-177` | La interfaz cierra la sesión de una cuenta solo de familia tras **1 hora** sin actividad local, aunque el servidor le da 7 días | N-143, §11.2 |
| R2 | **Media** | CONFIRMADO | `supabase/migrations/20261110100100_outbox_generacion.sql:179-188` | Al borrarse el estado de un día se encola la corrección «aún sin registro» aunque la familia **nunca recibió el aviso** de ese día; un retiro retroactivo genera **una corrección por día** | N-148, N-149, N-135 |
| R3 | **Media** | CONFIRMADO | `supabase/migrations/20261107100100_familia_registro.sql:301-324` | El registro público distingue correos del personal y de familias ya registradas **sin tope de intentos**: esas respuestas no cuentan para el límite de 5 por conexión | N-101, N-112, §11.5 |
| R4 | **Media** | CONFIRMADO | `supabase/migrations/20261019203150_consultar_resultado_de_operacion.sql:21`; `frontend/src/hooks/useComando.ts:93-101` | Una cuenta de familia recibe 403 al consultar el resultado de su propia operación incierta: tras un fallo de red, «Agregar estudiante», «Dejar de ser apoderado» y «Activar avisos» quedan «sin confirmar» aunque se hayan guardado | §9.5 paso 5, RF-ASI-05 (análogo), invariante 12 |
| R5 | Baja | CONFIRMADO (lectura) | `20261026100200_bloqueos_y_habilitaciones.sql:443`; `20261025100000_asistencia_hechos_y_estado.sql:563` | El `contenido` idempotente del ingreso y la salida por QR no incluye la fecha: la misma clave otro día devolvería el resultado viejo | ADR-07, guía de migraciones («todo lo que define la operación») |
| R6 | Baja | SOSPECHA | `20261104100100_permanencias_comandos.sql:105-111` | Una permanencia exige **una sola** asignación que cubra todo el rango: un estudiante que cambia de aula dentro del rango se rechaza aunque tenga aula todos los días | N-64 |
| R7 | Baja | CONFIRMADO (lectura) | `docs/operacion/web-push.md` §2.1 | `umask 077` queda activo en la terminal después del paso: todo archivo que se cree luego en esa sesión nace solo legible por la usuaria | Calidad de la guía |

## 4. Detalle de cada hallazgo

### R1 · La sesión de familia se cierra a la hora en el navegador (Alta, CONFIRMADO)

- **Archivo y línea:** `frontend/src/auth/actividad.ts:18` (`INACTIVIDAD_MAXIMA_MS = 60 * 60_000`),
  `:37-52` (`inicioDeActividad` resta siempre una hora a `sesion_vence_en`),
  `:28-30` (`vencidaPorInactividad`); `frontend/src/auth/ProveedorSesion.tsx:169-177` aplica
  el gancho a toda cuenta autenticada.
- **Escenario:** una madre con cuenta solo de familia entra a «Mi familia», deja el celular con la
  página abierta y vuelve 65 minutos después. El servidor (`app.inactividad_maxima(cuenta)`,
  migración `20261109100000`) todavía acepta la sesión (vence a los 7 días y así lo informa en
  `sesion_vence_en`), pero el navegador llama a `alVencer` y muestra «La sesión venció por
  inactividad. Inicia sesión nuevamente». Obtenido: cierre local a la hora. Esperado (N-143):
  7 días.
- **Evidencia:** prueba temporal de Vitest (`renderHook(useActividadHumana)` con
  `venceEn = ahora + 7 días`, avance de 61 minutos): `alVencer` fue llamado → `1 passed`. La
  prueba se borró después (no queda en el árbol). La causa es que el cliente no recibe ni usa el
  plazo del servidor: `inicioDeActividad` convierte `sesion_vence_en − 1 h` en un instante
  futuro, lo recorta a «ahora» y arranca un reloj fijo de una hora.
- **Regla:** N-143 («7 días sin actividad para las cuentas solo de familia; una cuenta del
  personal que también es apoderado mantiene una hora»). Para el personal el comportamiento es
  correcto.
- **Corrección propuesta:** que el servidor informe el plazo (por ejemplo, un campo
  `inactividad_segundos` en `app.resumen_cuenta`, 3600 o 604800, con una migración nueva) y que
  `useActividadHumana` lo reciba como opción en lugar de la constante; `inicioDeActividad` debe
  restar ese plazo. Pruebas: Vitest del gancho con plazo de 7 días (no vence a los 61 minutos y
  sí a los 7 días + 1), pgTAP del campo nuevo, y la existente de una hora para el personal.

### R2 · Correcciones «aún sin registro» que nadie esperaba (Media, CONFIRMADO)

- **Archivo y línea:** `supabase/migrations/20261110100100_outbox_generacion.sql:179-188`
  (`app.tg_outbox_estado`, rama `DELETE`): si no hay un aviso del día por retirar
  (`reemplazados = 0`), encola siempre `CLASIFICACION` con `SIN_REGISTRO` y `correccion = true`.
- **Escenarios reproducidos** (script `/tmp/rev/t_outbox.sql` sobre la pila 54342, en una
  transacción deshecha):
  - **B.** Ana tiene familia aprobada **sin** suscripción. El auxiliar cierra ayer (Ana queda F;
    no se genera aviso porque no hay destinatarios, N-149). La familia activa los avisos. El
    administrador deshace el cierre de ayer. Obtenido: se encola
    `CLASIFICACION(C):2026-10-22:SIN_REGISTRO` con una entrega → en el celular llegaría
    «Corrección: Ana, aún sin registro el 22/10», sobre una falta de la que la familia nunca supo.
    Esperado: nada (N-149: «un vínculo aprobado después no recibe avisos anteriores»; N-148
    condiciona la corrección a que «la F ya había salido»).
  - **C.** Luis tiene familia con suscripción; los cierres de antier y ayer ya salieron
    (`ENVIADA`). El auxiliar registra su retiro con fecha efectiva antier. Obtenido: dos
    correcciones `SIN_REGISTRO` (21/10 y 22/10), una por cada día que la asignación dejó de
    cubrir; su familia recibiría «Corrección: Luis, aún sin registro el 21/10» y «…el 22/10», que
    sugieren que la asistencia se perdió, cuando lo que pasó es un retiro. Lo mismo ocurre al
    compensar un lote (`api.lote_compensar` borra los estados en bloque) y, en general, con
    `app.tg_asignacion_recalcular_dias`.
- **Regla:** N-148 (la corrección «aún sin registro» es para el cierre deshecho **con F ya
  enviada**), N-149, N-135 (la familia solo ve el resultado final).
- **Corrección propuesta:** en la rama `DELETE`, encolar la corrección solo si existe un aviso
  del día ya intentado (`app.outbox` del estudiante y la fecha con alguna `app.entrega`
  con `intentos > 0`); y no generar corrección cuando el día deja de tener asignación (la
  familia lo verá como «Sin aula», N-142). Pruebas: dos casos nuevos en pgTAP 54 (suscripción
  posterior + cierre deshecho → sin aviso; retiro retroactivo → sin correcciones) y uno que
  conserve el caso ya cubierto («si la F salió, deshacer el cierre avisa “aún sin registro”»).

### R3 · Enumeración de correos sin límite en el registro público (Media, CONFIRMADO)

- **Archivo y línea:** `supabase/migrations/20261107100100_familia_registro.sql:301-324`:
  el límite por conexión se comprueba sobre `app.fallidos_recientes` (solo `FALLIDO`), pero las
  salidas `CORREO_PERSONAL` y `CORREO_EN_USO` (líneas 311-317) se responden **antes** de
  identificar al estudiante y **no registran intento**. El backend traduce cada una a un
  mensaje distinto (`family/service.py:34-45`).
- **Escenario:** desde la ruta pública `POST /api/v1/familia/registro` (resolviendo el CAPTCHA
  en cada intento), se envían correos de prueba con datos de estudiante inventados. Obtenido
  (script `/tmp/rev/t_registro.sql`, como `service_role`): 12 intentos seguidos desde la misma
  huella de conexión con un correo del personal y uno de familia devolvieron 12 veces
  `CORREO_PERSONAL` / `CORREO_EN_USO`; en `app.registro_intento` solo quedó **1 FALLIDO** (el
  del correo inexistente). Esperado: que esos intentos cuenten para el tope de 5 por día
  (N-112) o que, superado el tope, la respuesta sea `LIMITADO`.
- **Regla:** N-101 y N-112 (límite de intentos fallidos por conexión), §11.5 («los mensajes de
  rechazo son genéricos»). Los textos de N-108 son una decisión de la Base y no se cuestionan;
  el problema es que se puedan obtener sin tope para saber qué correos pertenecen al personal
  del colegio o a familias ya registradas. El CAPTCHA frena la automatización, no la consulta
  manual repetida.
- **Corrección propuesta:** registrar `CORREO_PERSONAL` y `CORREO_EN_USO` como intento (nuevo
  resultado, por ejemplo `RECHAZADO`, o como `FALLIDO`) y contarlos en el límite por conexión;
  opcionalmente responder `LIMITADO` también en estas ramas cuando ya se alcanzó el tope. Prueba:
  caso nuevo en pgTAP 49 (seis intentos con un correo existente → el sexto es `LIMITADO`).

### R4 · La familia no puede verificar una operación incierta (Media, CONFIRMADO)

- **Archivo y línea:** `supabase/migrations/20261019203150_consultar_resultado_de_operacion.sql:21`
  (`api.operacion_resultado` llama a `app.exigir_personal(null, false)`);
  `frontend/src/hooks/useComando.ts:93-101` consulta ese resultado tras un fallo de red o un
  5xx y, si la consulta falla, deja el intento «incierto».
- **Escenario:** una apoderada pulsa «Agregar estudiante» (o «Dejar de ser apoderado», o
  «Activar avisos») y la red se corta después de que la base confirmó. `useComando` consulta
  `GET /operaciones/{id}` y recibe **403 `permiso_denegado`**; muestra «No se pudo confirmar si
  se guardó…» aunque la solicitud existe. Obtenido (script `/tmp/rev/t_registro.sql`): con una
  cuenta `FAMILIA` y sesión iniciada, `api.operacion_resultado(...)` lanza
  `permiso_denegado`. Esperado: `null` o el resultado propio, como para el personal.
- **Regla:** §9.5 paso 5 («si la red falla, el cliente muestra “incierto” y consulta el
  resultado con el mismo operation_id»), invariante 12. El registro de F11a lo esquivó
  reintentando con la misma clave; las operaciones de F11b, F11c y F11e desde la sesión de
  familia pasan por `useComando` y sí consultan.
- **Corrección propuesta:** migración nueva que reemplace `api.operacion_resultado` usando
  `app.exigir_cuenta(false)` (mantiene el filtro por `actor_id`, así que una cuenta sigue viendo
  solo lo suyo). Pruebas: pgTAP 07 (cuenta de familia consulta su operación y no la ajena) y
  una prueba de Vitest/Playwright del flujo «Agregar estudiante» con respuesta perdida.

### R5 · El contenido idempotente del QR no lleva la fecha (Baja, CONFIRMADO por lectura)

- **Archivo y línea:** `20261026100200_bloqueos_y_habilitaciones.sql:443` (ingreso QR:
  `jsonb_build_object('credencial_id', …, 'operacion', 'ingreso_qr')`) y
  `20261025100000_asistencia_hechos_y_estado.sql:563` (salida QR).
- **Escenario:** si un cliente reutilizara un `operation_id` de ayer para el mismo carnet hoy,
  recibiría el resultado de ayer como si fuera de hoy. El frontend genera un UUID por intento
  (`nuevoOperationId`), así que hoy no ocurre; es una desviación de la guía, no un fallo
  observable.
- **Regla:** ADR-07 y `docs/guias/migraciones.md` («el contenido debe incluir todo lo que
  define la operación»).
- **Corrección propuesta:** agregar `'fecha', v_fecha` al contenido de ambos comandos (misma
  firma, migración nueva). Prueba: pgTAP 20, caso «la misma clave con otra fecha es conflicto».

### R6 · Permanencia con cambio de aula dentro del rango (Baja, SOSPECHA)

- **Archivo y línea:** `20261104100100_permanencias_comandos.sql:105-111`: busca **una**
  asignación con `vigencia @> daterange(desde, hasta, '[]')`.
- **Escenario (no reproducido):** una permanencia de 10 días para un estudiante que cambia de
  sección el día 5. Tiene aula todos los días, pero ninguna asignación cubre el rango completo:
  se rechaza con «no tiene aula en todas las fechas». N-64 pide «cada uno debe tener aula en esas
  fechas», no «la misma aula». Es un caso raro (las permanencias suelen durar pocos días); se
  anota para decidir.
- **Corrección propuesta (si se decide):** comprobar que cada día lectivo del rango tenga
  alguna asignación (unión de vigencias) y validar la hora límite contra el horario de cada aula.

### R7 · `umask 077` persiste en la terminal (Baja, lectura)

- **Dónde:** `docs/operacion/web-push.md`, paso 2.1.
- **Qué pasa:** el comando `umask 077` cambia la máscara de la sesión de la terminal y no se
  revierte; cualquier archivo creado después en esa misma terminal (por ejemplo, un `dist` o un
  respaldo) nace sin permisos para otros usuarios. No es un riesgo de seguridad (es más
  restrictivo), pero sí un efecto no explicado.
- **Corrección propuesta:** ejecutar el paso en un subshell `( umask 077; … )` o cerrar con
  `umask 022`, y decirlo en la guía.

## 5. Mutaciones controladas y pruebas de reproducción

| Qué se hizo | Resultado |
|---|---|
| Vitest temporal `src/auth/__revision_tmp.test.ts` (R1) | Pasa, es decir, demuestra el cierre a la hora; archivo borrado, árbol limpio |
| `/tmp/rev/t_outbox.sql` (R2, escenarios B y C) | Correcciones `SIN_REGISTRO` encoladas con entregas pendientes en ambos escenarios |
| `/tmp/rev/t_registro.sql` (R3 y R4) | 12 respuestas `CORREO_*` sin `LIMITADO` y solo 1 `FALLIDO` registrado; `permiso_denegado` para la cuenta de familia |
| Mutación: `grant execute on function api.reloj_escolar() to service_role` sobre la pila 54342 y `00_seguridad_base.test.sql` | **Falla la prueba 13** («service_role solo ejecuta el registro público… y el despacho») con el detalle `have … reloj_escolar`; revertido el grant, vuelve a 0 fallos |

Todas las pruebas corrieron dentro de transacciones deshechas o se revirtieron; la pila 54342
quedó como la dejó la batería.

## 6. Lo que se revisó y no presentó problemas

Por capa, con lo que pedía el encargo. «Vigente» = la última definición de cada función
(se construyó un índice de las 356 funciones de `app` y `api` con su migración vigente).

**Base de datos.**
- **Reglas de negocio:** un ingreso vigente por estudiante y día (índice parcial que ignora
  anulados; `ingreso_vigente`; «duplicado» y «ya registrado manualmente»); precedencia completa
  de §7.5 en `app.recalcular_estado_diario` (regularización de presencia > ingreso >
  «ausente» > F del cierre > sin fila; J/U por justificación de cualquier origen; sin
  asignación ni ingreso no hay estado); cierre diario solo después de `entrada + tolerancia`
  estricto, días pasados sí, futuros no; deshacer revierte solo los estados con `cierre_id`;
  mes cerrado con bloqueo compartido/exclusivo y disparadores sobre calendario, horario y
  asignaciones; año `PREPARACION`/`EN_CIERRE`/`REABIERTO`/`CERRADO` según §7.9 y N-34;
  justificación superpuesta rechazada por alcance; regularización J/U exige justificación; F
  manual con ingreso rechazada; suspensión como `RECHAZADO` auditado y bloqueando presencia y
  regularización de presencia (N-26); movimientos y permanencias según N-47 a N-71 (hora
  coherente, retorno ligado, conversión solo de la última salida, reingreso solo tras salida
  definitiva, mes cerrado con motivo); salida con permanencia desde `salida_regular` sin
  motivo; salida automática con `hora_programada` y nunca `hora_observada`, casos
  `SALIDA_AUTOMATICA_INCIERTA` según N-77, bloqueo `SALIDA` omite (N-79), cierre deshecho no se
  vuelve a cerrar solo (N-82), recuperación hasta 7 días (N-75), fallo por aula aislado en
  subtransacción con aviso al administrador (N-81); rangos `[inicio, fin)` en vigencias y
  bloqueos; **ninguna** función usa `current_date` ni `now()::date`: todas pasan por
  `app.fecha_escolar()`.
- **Seguridad:** las 60 migraciones revocan a `public, anon, authenticated, service_role` y
  conceden lo mínimo; `00_seguridad_base` recorre todos los objetos (y detecta mutaciones,
  sección 5); todas las funciones de `api` son `SECURITY DEFINER` con `search_path = ''`;
  el actor sale siempre de `auth.uid()` o del proceso del sistema (ninguna RPC recibe el actor
  como parámetro); `service_role` ejecuta exactamente 5 funciones (registro público, aviso,
  reclamar y registrar); la tabla de roles por RPC (148 funciones de `api`) coincide con la
  matriz §5: solo ADMIN en cuentas, años, aulas, bloqueos, habilitaciones, deshacer cierre,
  reabrir mes o año, levantar suspensión, compensar lote y «Ejecutar ahora»; DOCENTE solo en
  incidencias propias, hoy de sus aulas (`relacion_diaria`, `estudiante_obtener`,
  `estudiantes_buscar` sin documento), estadísticas de tutoría y carnets de tutoría
  (`exigir_carnets_en_aula`); APODERADO solo con vínculo aprobado comprobado en cada consulta
  (`estudiante_de_familia_o_error`) y sin que un rol sume el ámbito del otro (ADR-14).
- **Idempotencia y auditoría:** todos los comandos siguen el patrón `iniciar/registrar` con
  el motivo dentro del contenido (salvo R5); la auditoría va en la misma transacción; los
  errores de negocio salen solo por `app.lanzar`; los resultados `RECHAZADO` (suspensión) y
  los estados del registro de familias no revierten el intento.
- **Concurrencia:** bloqueos por estudiante y fecha en todos los comandos de asistencia y
  movimientos; orden único grado, sección e id para los meses; año `FOR UPDATE` al cerrar y
  reabrir; `SKIP LOCKED` en el reclamo y `FOR UPDATE` de las entregas al reemplazar o
  descartar (el despachador y el reemplazo no se pisan: `outbox.sh`); bloqueo por endpoint al
  activar avisos (`avisos.sh`); gana el primero en incidencias y vínculos.
- **Privacidad:** `app.dia_familia` y `api.familia_*` devuelven clasificación, horas, tipo de
  movimiento y alcance de la justificación; nunca motivo, nota, autor, autorización,
  referencia, documento, incidencias ni casos; el nombre del estudiante solo con vínculo
  aprobado (N-114); el motivo del rechazo no llega a la familia (N-121); el outbox guarda solo
  códigos y el reclamo agrega únicamente el nombre de pila (N-156); la auditoría de
  suscripciones no guarda destino ni claves (N-164); los destinos deben ser de un servicio
  aceptado (N-157), con prueba de subdominios y de hosts que solo «empiezan como» el servicio.

**Edge Function.** Token comparado en tiempo constante; sin configuración responde 503 y no
reclama; `verify_jwt = false` solo acepta el token compartido; registros con conteos únicamente
(ni destinos, ni nombres, ni cuerpo del servicio); errores del servicio clasificados por código
(2xx enviada; 404/410 caducada; 408/429/5xx temporal; resto permanente), tiempo máximo de 10 s
por envío y 15 s por RPC; el cuerpo de la respuesta del servicio se descarta; reintentos y
vencimiento decididos en SQL (5 intentos, esperas 1-2-4-8 min, 12 h); la integración real
sobre la pila e2e envía, descifra en el «celular», caduca el 410 y reintenta el 500.

**Backend.** Todas las rutas salvo `GET /health`, `GET /familia/aviso-privacidad` y
`POST /familia/registro` exigen `Authorization: Bearer <JWT>` con forma de JWT y lo reenvían
a la RPC con la clave publicable; la clave secreta solo se usa para Auth (invitar, eliminar) y
para las dos RPC del registro público; `extra="forbid"` en las entradas; errores con código
estable, mensaje en español y `request_id`, sin valores recibidos; registros sin consulta de
URL, sin cabeceras ni cuerpos; el endpoint del celular viaja en el cuerpo, nunca en la URL; la
IP se convierte en huella HMAC y el proxy de Pages descarta la que mande el navegador; el PDF
se lee en memoria con tope de 5 MiB y 30 s; el Excel escribe texto y se descarga con
`Cache-Control: no-store`; CAPTCHA verificado en el servidor y omitido solo con `APP_ENV=test`.

**Frontend.** Sesión del personal: una hora con actividad compartida entre pestañas y
vencimiento confirmado por el servidor (correcto; R1 es el caso de familia); `useComando`
nunca reintenta sin `operation_id` y trata red, plazo y 5xx como «incierto»; rutas por rol y
tipo de cuenta con redirección de `/familia/estudiantes/…` a `/mi-familia/…` para el personal
apoderado; CSP sin `unsafe-inline`, `connect-src` solo propio y Supabase, `frame-ancestors
'none'`, `Referrer-Policy: no-referrer`, cámara solo para el sitio; PKCE y sin sesión en la
URL; el escáner no escribe en `console` ni en almacenamiento (solo el estado del menú y la
última actividad van a `localStorage`); el service worker no guarda nada en caché, solo abre
direcciones del propio origen y se sirve con `Cache-Control: no-cache`; al cerrar sesión se
desactiva la suscripción del celular con tiempo máximo y sin tocar la de otra persona (403).

**CI, scripts y guías.** Los cinco trabajos de la CI ejecutan lo mismo que la línea base; la
batería SQL y los scripts de concurrencia exigen `DB_URL` y salen con 2 si se omiten; cada
script de concurrencia comprueba el estado final (no solo que «no falle»); `supabase/tests/`
solo contiene pruebas pgTAP y el ayudante `.psql`; la pila e2e se apaga con `trap` también si
Playwright falla; las guías `web-push.md` y `puesta-en-marcha.md` tienen comandos correctos,
copian secretos al portapapeles sin mostrarlos, usan Vault desde el panel (no desde SQL) y
piden claves nuevas para el proyecto definitivo (salvo R7).

## 7. Qué sigue

1. La usuaria aprueba o descarta cada hallazgo (R6 y R7 son decisiones menores).
2. Cada arreglo aprobado va en su propio commit: primero la prueba que falla, después la
   corrección (las de SQL, en migraciones nuevas: `20261110100100`, `20261107100100`,
   `20261019203150`, `20261026100200` y `20261025100000` ya están en la nube y no se editan),
   luego las verificaciones de AGENTS.md §4 con sus resultados reales, y al final
   `ESTADO_ACTUAL.md`.
3. R1 toca contrato (campo nuevo en la sesión): conviene registrarlo en la Base como precisión
   de N-143.

## 8. Decisiones de la usuaria (24-10-2026)

| N.º | Decisión |
|---|---|
| R1 | **Arreglar** (primero). Precisar N-143 en la Base: el servidor informa el plazo de inactividad |
| R2 | **Arreglar** |
| R3 | **Arreglar** |
| R4 | **Arreglar** |
| R5 | **Descartar**: la fecha la pone el servidor; incluirla convertiría en conflicto un reintento legítimo que cruce la medianoche, y hoy no hay un fallo observable |
| R6 | **Posponer** hasta que ocurra un caso real |
| R7 | **Arreglar** (solo la guía) |

## 9. Estado de los arreglos (fase F11f, 24-10-2026)

Rama `fase-11f/correcciones-revision`; cada arreglo con la prueba roja primero y la
corrección después. Registro de la fase: [`F11f`](../avances/F11f-correcciones-revision.md).

| N.º | Estado | Migración o archivos | Prueba que lo cubre |
|---|---|---|---|
| R1 | **Corregido** | `20261112100300` + `CuentaActual` + `actividad.ts` y `ProveedorSesion.tsx` | pgTAP 52, pytest de `/sesion/yo`, Vitest del gancho y del proveedor |
| R2 | **Corregido** | `20261112100100` | pgTAP 54 (suscripción posterior y retiro con fecha pasada) |
| R3 | **Corregido** | `20261112100200` | pgTAP 49 (seis intentos con correo existente) |
| R4 | **Corregido** | `20261112100000` | pgTAP 07 (la familia ve lo suyo; nadie ve lo ajeno) |
| R5 | Descartado | — | — |
| R6 | Pospuesto | — | — |
| R7 | **Corregido** | `docs/operacion/web-push.md` | Bloque probado con un archivo temporal |

Hallazgos nuevos durante los arreglos:

- **R8 · Prueba Playwright dependiente de la hora (corregido).** `e2e/familia-consulta.spec.ts`
  registraba un ingreso a las 07:30 y una salida a las 09:00 de hoy: entre las 00:00 y las 09:00
  de Lima fallaba con «hora_futura» (también en la CI). Ahora usa la hora actual.
- **R9 · La API descartaba `apoderado` de la cuenta (corregido con R1).** La base lo enviaba y el
  tipo del frontend lo prometía, pero `CuentaActual` no lo declaraba. No tenía efecto visible
  (el menú muestra «Mi familia» a todo el personal), pero el contrato mentía.
