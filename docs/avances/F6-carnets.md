# F6 — Carnets QR

- **Fecha:** 2026-10-20
- **Rama:** `fase-06/carnets` (parte de `fase-05b/interfaz` en `3b0a0e2`)
- **Objetivo (Base Maestra §15):** token, emisión individual y por lotes, PDF por aula (54 × 86 mm, 9 por hoja) y reposición selectiva. Cierre previsto: impresión y lectura comprobadas en papel (**pendiente de la usuaria**; aquí se comprobó la lectura del QR desde el PDF).

## Qué se hizo

| Commit | Contenido |
|---|---|
| `feat(db): credenciales QR con una sola activa por estudiante` | `app.credencial` guarda solo la **huella SHA-256** del token; índice único parcial: una ACTIVA por estudiante (invariante 14). `app.lote_credencial` con la huella del lote. `api.credenciales_emitir` emite o repone (revoca solo esas credenciales, con motivo), **bloquea las filas de los estudiantes** (E-08) y es idempotente sobre el contenido de negocio. `api.credenciales_listar`, `api.credencial_historial` y `api.credencial_resolver` (solo ADMIN y AUXILIAR, RF-QR-05). Tutor/a solo en sus aulas de tutoría (§5) |
| `feat(backend): emitir carnets QR en PDF…` | Módulo `credentials`: token de 25 caracteres A–Z/0–9 (≈129 bits) generado con `secrets`; el PDF se responde y **no se guarda**; si un reintento devuelve un lote anterior → 409 `emision_sin_pdf` (hay que reponer). ReportLab con QR integrado: escudo, nombre de la institución, lema, **silueta neutra**, nombre, ID, QR y fecha; nunca grado, sección ni documento (RF-QR-02) |
| `feat(frontend): pantalla de carnets QR` | `/carnets`: aula, selección, **Emitir** (solo sin carnet) y **Reponer** (con motivo); descarga del PDF con aviso de que el servidor no lo conserva; si la emisión quedó registrada sin PDF, indica reponer. `descargar()` en el cliente API |

## Verificación

| Verificación | Resultado |
|---|---|
| Batería SQL en base efímera | Lint limpio, **447 pgTAP** (20 archivos; F6 aporta 34), concurrencia OK: **E-08** (dos emisiones → una y 409; dos reposiciones → ambas aplicadas y una sola activa), estudiantes y último administrador |
| Pruebas que detectan fallos | Sin índice único y sin revocar la anterior: 2 fallos en 19 (revertido con `db reset`) |
| Backend | ruff, formato, mypy, **114 pytest** (tokens, huellas, PDF con pdfplumber: 9 por hoja, sin DNI ni token en texto; contrato HTTP) |
| Frontend | oxlint, Prettier, tipos, **105 Vitest**, build |
| Punta a punta contra Supabase **local** | Emisión de 2 carnets (PDF renderizado), reintento → 409 `emision_sin_pdf`, nueva emisión → 409 `credencial_ya_activa`, reposición sin motivo 422 y con motivo PDF, listado con una activa y 2 emisiones, token desconocido 404 y **QR leído del PDF real (`zbarimg`) resuelto al estudiante** |

## Decisiones técnicas

1. **PDF en el servidor con ReportLab** (Base §13 lo dejaba abierto): sin dependencia de JavaScript para QR ni fuentes; el escudo vive en `backend/app/modules/credentials/recursos/escudo.png` (copia del público del frontend).
2. **El token nunca llega a la base en claro** ni se puede regenerar: un reintento tras perder la respuesta no puede reconstruir el PDF (409 `emision_sin_pdf`); la salida es la reposición. Es el costo de RF-QR-01/§11.3 y queda explícito en la interfaz.
3. **Silueta neutra**: la Base no guarda el sexo (N-02, minimización). Una silueta por sexo requiere decidir **N-21**.
4. El lema («Por la Senda del Saber y la Justicia, Ugartino Soy») es una constante del generador; no está en `app.institucion`.
5. Un estudiante retirado (sin asignación vigente ni próxima) no recibe carnet; uno con asignación futura sí.

## Límites

- No incluido (por plan o Base): revocar sin reponer, historial de carnets en la ficha del estudiante (la API existe: `GET /estudiantes/{id}/credenciales`), lector USB/cámara (F7).
- La prueba de **impresión en papel y lectura con lector USB** (E-15) la hace la usuaria: imprimir una hoja al 100 % (sin «ajustar a la página») y leer con el lector; el token es solo A–Z y 0–9.

## Para la usuaria

- Nube: `supabase db push` con `20261024100000_credenciales`; backend con `uv sync` (reportlab) y redespliegue.
- Decidir **N-21** (silueta por sexo: guardar el sexo que trae la nómina y pedirlo en el registro manual).
- Imprimir una hoja de prueba y leer el QR con el lector USB y con la cámara.

## Siguiente fase

**F7 — Ingreso, salida y cierre diario (Corte 1):** escáner (cámara y lector USB) con `credencial_resolver`, ingreso QR/manual, idempotencia por `operation_id`, salida regular, cierre manual, relación diaria y avisos (Base §6.6, §7.4, §7.5; E-09 a E-14).
