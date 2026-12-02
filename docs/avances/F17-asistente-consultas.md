# F17 — IA: asistente de consultas del personal

- **Fecha:** 2026-12-01
- **Rama:** `fase-17/asistente-b1-prueba` (desde `main` en `d622ad2`, con la propuesta del PR #64)
- **Objetivo:** que el personal pregunte por la asistencia en lenguaje natural («q alumnos
  faltaron en el 4B ayer», «¿Ana Quispe vino hoy?») y reciba los datos del sistema con atajos a
  la pantalla donde se actúa. Idea 1 de N-166, decidida por la responsable el 01-12-2026
  (**N-231**). Reglas en la Base **§6.17** (RF-ASE-01 a 12) y **ADR-18**. Un modelo de lenguaje
  externo **solo clasifica** la frase, ya filtrada; nunca ve datos ni nombres.

## Qué se hizo

| Bloque | Contenido |
|---|---|
| B0 · Propuesta | §6.17, N-231, fila F17 del plan, servicio en §12.1, riesgo en §19, ADR-18 (PR #64). Precisiones del 01-12: los nombres escritos se reconocen dentro del sistema (RF-ASE-01 y 02), preguntas frecuentes por cuenta (RF-ASE-11) y escritura libre (RF-ASE-12) |
| B1 · Prueba de concepto | `backend/app/modules/assistant/intenciones.py`: 22 intenciones, `Interpretacion` (lo único que el modelo puede devolver; parámetros que no corresponden se descartan; «cuando» simbólico; aula y grado en cualquier forma). 92 frases ficticias (`frases_prueba.json`, 3 de la responsable; `frases_variantes.json`, con errores de escritura). `backend/scripts/probar_modelos_asistente.py` comparó seis modelos de Workers AI |
| B2 · Base de datos | Migración `20261206100000`: `api.asistente_contexto` (fecha escolar, roles, aulas y, al docente, sus estudiantes), `api.asistente_nombres` (todos los nombres, **solo service_role**; la prueba 00 la agrega a su lista cerrada), `app.asistente_uso` (intención y parámetros; la base rechaza la frase y el estudiante; un año por cuenta), `asistente_registrar`, `asistente_valorar`, `asistente_frecuentes` y `api.ranking_faltas` (faltas sin justificar; tutor, sus tutorías; docente de curso, 403) |
| B3 · Backend | `filtro.py` (nombres de toda la institución con tolerancia a tildes y errores de tipeo; candidatos solo visibles y, si el nombre completo es de otro, ninguno; palabras comunes nunca), `fechas.py`, `modelo.py` (cliente de Workers AI; sin servicio o modelo `-external` → botones), `servicio.py` (filtro → modelo → estudiante, periodo y aula → RPC existentes con el JWT → plantilla y atajos), `fuentes.py`, `frecuentes.py` y `router.py`: `POST /asistente/preguntar` (límite 60 por hora), `GET /asistente/frecuentes`, `POST /asistente/usos/{id}/valoracion`. Configuración: `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_AI_TOKEN`, `ASISTENTE_MODELO` |
| B4 · Interfaz | Pantalla «Asistente» (`/asistente`): pregunta, preguntas frecuentes, conversación, elección entre varios estudiantes, atajos, «¿Te sirvió?», sugerencias sin servicio y aviso de no escribir datos personales. Entrada en el menú, «Preguntar al asistente» en la ficha (abre con el estudiante elegido) y capítulo de ayuda `asistente` |
| B5 · Playwright | `e2e/asistente.spec.ts`: sin clave de Cloudflare (como en la CI), recorre la cadena real (contexto, nombres con la clave secreta, registro de uso) y la pantalla responde con botones; la ficha abre el asistente con el estudiante; el docente pregunta con su sesión |

## Modelo y proveedor (prueba de concepto, frases ficticias)

| Modelo (Workers AI) | Entendidas | Tiempo típico | Nota |
|---|---|---|---|
| **Mistral Small 3.1 24B** | **92/92** tras ajustar las instrucciones (antes 54/55) | ~1,1 s | Elegido; ~30 neuronas por pregunta (~330 al día gratis) |
| Llama 4 Scout 17B | 87 % | 1,3 s | |
| GPT-OSS 20B | 84 % | 2,0 s (una respuesta de 60 s) | |
| Granite 4.0 Micro | 15 % | 2,0 s | No respeta el formato |
| Qwen3 30B | — | — | Retirado por Cloudflare el 20-11-2026 |
| Gemma 4 26B | — | — | Responde como `-external`: descartado por precaución |

Gemini gratuito se descartó porque sus condiciones dicen que usa lo enviado para mejorar sus
productos; Groq, por cupo (~50 preguntas al día); los de pago, por la regla de §12.

## Prueba con el modelo real (pila de demostración, datos ficticios)

Backend aparte con la clave de Cloudflare. Respondió con datos, tapó los nombres, pidió elegir
entre cuatro estudiantes con el mismo apellido y limitó al docente a hoy y a sus aulas. Encontró
tres errores, corregidos con su prueba: «qué aula falta más» iba al ranking de estudiantes; el
modelo devolvió una vez `fecha:5-viernes`; a un docente se le ofrecían otros estudiantes cuando
escribió el nombre completo de uno de otra aula.

## Verificación

| Verificación | Resultado |
|---|---|
| SQL (base aislada, desde cero) | lint sin avisos; **2284 pgTAP** en 85 archivos (nueva: 85 con 30) y concurrencia en verde |
| Backend | ruff, formato, mypy, **395 pytest** |
| Frontend | oxlint, Prettier, tipos, **652 Vitest** (+8 de la pantalla, menú y ayuda), build |
| Playwright | **88/88** con pila recién creada (01-12-2026; +3 de `asistente.spec.ts`) |
| Mutaciones | SQL: nombres para `authenticated`, ranking sin límite de tutorías. Backend: candidatos sin limitar a los visibles, atajos de corrección para todos, 403 sin explicar, sin memoria de frases, sin tolerancia a errores de tipeo, candidatos por palabra suelta. Frontend: elegir estudiante sin reenviarlo. Todas detectadas |

## Pendiente

- **RF-ASE-10** (utilidad de las alertas en la bandeja de F14): no se hizo en esta fase.
- Intenciones que por ahora llevan a su pantalla sin datos: alertas, salidas, cierres, casos,
  solicitudes, sin aula, calendario, horario y reporte mensual.
- **Publicación:** `db push` de `20261206100000`; en Render (`docs/operacion/despliegue.md` §1.1), `CLOUDFLARE_ACCOUNT_ID` y un
  `CLOUDFLARE_AI_TOKEN` **propio de producción** (no el de pruebas); regla 3.1 de `AGENTS.md`
  (permitir solo el envío de la frase filtrada); mencionar el asistente en el aviso de privacidad.
- Presentarlo al asesor y al monitor; probarlo con el auxiliar y un docente.
