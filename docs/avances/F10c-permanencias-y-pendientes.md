# F10c — Permanencias autorizadas y pendientes de salida (E2)

- **Fecha:** 2026-10-22
- **Rama:** `fase-10c/permanencias-y-pendientes` (desde `main` en `4ff3d2a`, con F10b y F10b2 fusionadas)
- **Objetivo:** RF-SAL-06 (permanencia posterior autorizada, individual o grupal) y RF-SAL-08
  (pendientes de salida por fecha y aula). Reglas que faltaban en la Base: **N-62 a N-71**.

## Qué se hizo

| Bloque | Contenido |
|---|---|
| B0 · Base | N-62 a N-71 (v2.26) |
| B1 · Modelo (`20261104100000`) | `autorizacion_movimiento` admite `PERMANENCIA`: de 1 a 31 días con hora límite, responsable en texto y cuenta opcional, anulación; quitar a un estudiante sin borrar nada. `app.permanencia_vigente` y `app.resumen_autorizacion` |
| B2 · Comandos (`20261104100100`) | `api.permanencia_crear` (uno o varios estudiantes de una o más aulas, hoy en adelante, hora límite posterior a la salida, aula en todas las fechas), `_anular`, `_quitar_estudiante`, `api.permanencias_listar` (situación de cada estudiante: dentro, salió, vencida) y `api.personal_referencia_listar` (solo nombres y roles). `app.registrar_salida`: con permanencia, desde la salida regular, salida regular sin motivo, por QR o manual, ligada a ella (N-65) |
| B3 · Pendientes (`20261104100200`) | `api.pendientes_salida` por fecha y aula, grado o secundaria: temporal sin retorno, permanencia vencida, sin salida (hoy solo después del fin de la salida) y automática sin confirmar (vacía hasta F10d), con conteos |
| B4 · API | `/movimientos/permanencias` (crear, anular, quitar, listar), `/movimientos/responsables`, `/movimientos/pendientes` |
| B5 · Interfaz | En Movimientos, «Permanencias autorizadas» (lista del día, nueva con «Todo el aula» y cuenta opcional, anular, quitar). Pantalla **Pendientes de salida** (filtros, grupos con conteos y la acción que corresponde). La campana avisa las permanencias vencidas |
| B6 · Playwright | `e2e/permanencias.spec.ts`: salida sin motivo con permanencia (y con motivo sin ella), permanencia vencida en pendientes y campana, pendientes de un día pasado |

## Verificación

| Verificación | Resultado |
|---|---|
| SQL (base efímera) | lint; **43 archivos, 1068 pgTAP** (nuevas: 40 con 14, 41 con 32, 42 con 17); concurrencia OK |
| Backend | ruff, mypy, **180 pytest** (5 nuevas) |
| Frontend | oxlint, Prettier, tipos, **242 Vitest** (3 nuevas), build |
| Playwright | **24/24** en una pila recién creada, con la CSP |
| Mutaciones | vigencia de un solo día, ignorar la permanencia en la salida, presumirla sin hora, «sin salida» antes del fin de la salida, la ruta sin la lista de estudiantes, «Todo el aula» incompleto, la vencida no marcada (Playwright): todas se detectan |
| Prueba manual | La usuaria la probó en la pila local: correcta |

## Hallazgos

- La primera regla de coherencia permitía que una salida de F10b llevara «responsable»; la
  prueba lo detectó y se corrigió.
- Si a una permanencia le quitaban a todos, su situación salía nula en vez de una lista vacía.
- «Quién autoriza» también se pide en la permanencia (como en las salidas, N-48); el
  responsable de la actividad es un dato aparte.
- **Reinicio del equipo:** Docker volvió a levantar la pila de pruebas y creó
  `/tmp/asistencia-qr-e2e` como root; el script no podía escribir («permiso denegado»). Se
  arregla con `sudo rm -rf /tmp/asistencia-qr-e2e`; para evitarlo, apagar la pila al terminar
  (`bash supabase/e2e/entorno_e2e.sh apagar`).

## Despliegue

Trae **3 migraciones**. Orden: respaldo, **`db push` y después fusionar**. Las migraciones solo
agregan funciones y columnas, y `app.registrar_salida` conserva su firma, así que la API
publicada actual funciona con la base migrada. Al revés, las pantallas nuevas fallarían hasta
aplicarlas.

## Límites

- La campana revisa las permanencias al cambiar de pantalla y al abrirse; no avisa sola
  (los avisos programados son de F10d).
- El recorrido de la permanencia vencida espera hasta dos minutos de reloj real.
- La salida automática (que excluirá a quien tenga permanencia) es de F10d.

## Siguiente fase

**F10d — cierre diario y salida automáticos con `pg_cron`** (RF-ASI-14, RF-SAL-07, RF-ORG-09).
