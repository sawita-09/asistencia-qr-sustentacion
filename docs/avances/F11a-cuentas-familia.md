# F11a — Cuentas de familia con el primer hijo (E3)

- **Fecha:** 2026-10-22 y 23
- **Rama:** `fase-11a/cuentas-familia` (desde `main` en `7ce8b42`, con F10e fusionada)
- **Objetivo:** primera subfase de E3 (N-97). RF-APO-01 (registro del apoderado), RF-APO-02
  (identificación del estudiante) y RF-APO-04 (varios hijos), con la seguridad de §11.5.
  Reglas que faltaban en la Base: **N-97 a N-119**. **ADR-14** sustituye a ADR-12: una sola
  cuenta para quien es personal y apoderado.

## Qué se hizo

| Bloque | Contenido |
|---|---|
| B0 · Base | N-97 a N-118 (v2.29 y v2.30), ADR-14; después N-119 (v2.31) |
| B1 · Modelo (`20261107100000`) | Aviso de privacidad versionado (nace borrador), perfil de apoderado unido a la cuenta (el «rol APODERADO» es tenerlo), vínculos con parentesco y cómo se identificó al estudiante, registro durable e intentos con huellas. Nadie aprueba su propia solicitud (restricción) |
| B2 · Registro (`20261107100100`) | Identificación por documento o ID del carnet + fecha de nacimiento + grado + sección (N-99). Registro en dos pasos que solo la API ejecuta con su clave secreta: reservar (límites, correo existente, primer hijo) y confirmar (cuenta, perfil y solicitud pendiente). Agregar estudiante desde la sesión, también para el personal (N-102, N-117). Las RPC de sesión aceptan cuentas de familia |
| B3 · Limpieza (`20261107100200`) | `pg_cron` diario a las 03:00 de Lima: cuentas sin confirmar en 48 horas o sin vínculos en 30 días, usuarios huérfanos, registros e intentos viejos (N-103) |
| B4 · API | Módulo `family`: `POST /familia/registro` y `GET /familia/aviso-privacidad` (públicos, CAPTCHA verificado en el servidor), `GET /familia/resumen`, `POST /familia/vinculos`. La IP llega como huella HMAC; el proxy de Pages envía la que pone Cloudflare. Sin la clave de Turnstile solo el registro responde 503 (N-119) |
| B5 · Interfaz | «Crear cuenta nueva» en el ingreso → `/registro` (con Turnstile, cargado solo ahí), «Mi familia» para la cuenta de familia (`/familia`, sin el menú del personal) y para el personal (`/mi-familia`). Rutas por tipo de cuenta. CSP con el script y el marco de Turnstile |
| B6 · Correo y Playwright | Plantilla de invitación con asunto común y cuerpo según el tipo (N-106). `e2e/familia.spec.ts`: registro, activación y otro hijo; datos que no coinciden; personal que es padre |

## Verificación

| Verificación | Resultado |
|---|---|
| SQL (base efímera, desde cero) | lint; **51 archivos, 1315 pgTAP** (nuevas: 48 con 22, 49 con 40, 50 con 14; `00_seguridad_base` vigila que `service_role` solo ejecute el registro y el aviso); concurrencia OK |
| Backend | ruff, mypy, **205 pytest** (14 nuevas) |
| Frontend | oxlint, Prettier, tipos, **270 Vitest** (12 nuevas), build |
| Playwright | **32/32** en una pila recién creada, con la CSP |
| Mutaciones | quitar la regla de autoaprobación, el vínculo abierto único o la validación del celular; ignorar la fecha de nacimiento; ampliar los límites; mostrar el nombre antes de aprobar; confirmar con otro correo; no pedir el perfil al personal; reducir el plazo de limpieza; no proteger la solicitud pendiente; saltarse el CAPTCHA; enviar la IP; no marcar la invitación como familia; no descartar la IP del navegador en el proxy; impedir el arranque sin clave; reutilizar la operación tras un rechazo; rutas sin tipo de cuenta: todas se detectan. Una mutación del frontend fue equivalente (el servidor nunca envía el nombre pendiente; lo prueba pgTAP) |

## Hallazgos

- **Errores que deshacen el intento:** si el registro lanzara un error cuando los datos no
  coinciden, la transacción se desharía y el intento fallido no contaría para el límite. Las
  funciones devuelven un estado y la API lo traduce a HTTP.
- **`service_role` sin esquema `api`:** la base se lo había quitado desde F1. Se le concede el
  uso del esquema, pero solo ejecuta tres funciones, y la prueba de seguridad base lo vigila.
- **Consulta de operaciones sin sesión:** `useComando` consulta el resultado de una operación
  incierta, lo que exige sesión; un 401 habría mostrado «sesión cerrada» a quien aún no tiene
  cuenta. El registro reintenta con la misma clave, que el servidor resuelve sin duplicar.
- **Plantillas de Auth:** `db reset` no reinicia Auth; para probar una plantilla nueva en la pila
  e2e hay que apagarla y levantarla. Y en Go, `eq` con un dato ausente falla: la condición va
  protegida con `and`.
- **Pruebas e2e repetidas:** varias pruebas antiguas suponen una pila recién creada (como la
  CI). Repetidas sobre la misma pila fallan por datos ya usados; con la pila limpia, 32/32.
- **N-113 → N-119:** impedir el arranque sin la clave de Turnstile habría dejado sin sistema al
  personal si se fusionaba antes de configurar Render.

## Despliegue

Trae **3 migraciones**. Orden y pasos de panel en `docs/operacion/registro-familias.md`:
respaldo, `db push`, comprobar el trabajo `asistencia-qr-limpieza-familias`, plantilla del
correo y límite de envíos en Supabase, widget de Turnstile y su clave pública en Pages.
**La clave secreta en Render se pone cuando F11b esté publicada**: sin la bandeja de
aprobación, nadie podría aprobar las solicitudes.

## Límites

- Sin bandeja de aprobación todavía (F11b): las solicitudes quedan pendientes.
- El aviso de privacidad es un **borrador** hasta que la institución lo apruebe (N-115).
- La IP que llega directamente a Render (sin pasar por Pages) puede falsificarse; cada intento
  igual exige resolver el CAPTCHA.
- Turnstile no se prueba de punta a punta (necesita internet y la clave real): se prueba en el
  servidor con un transporte simulado y a mano tras configurarlo.

## Siguiente fase

**F11b — vínculos**: bandeja de aprobación para el administrador y el auxiliar (con la regla de
N-118), rechazar y revocar con motivo, y orientación para casos dudosos.
