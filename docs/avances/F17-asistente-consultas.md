# F17 — IA: asistente de consultas del personal

- **Fecha:** 2026-12-01
- **Rama:** `fase-17/asistente-b1-prueba` (desde `main` en `d622ad2`, con la propuesta del PR #64)
- **Objetivo:** que el personal pregunte por la asistencia en lenguaje natural («q alumnos
  faltaron en el 4B ayer», «¿Ana Quispe vino hoy?») y reciba los datos del sistema con atajos a
  la pantalla donde se actúa. Idea 1 de N-166, decidida por la responsable el 01-12-2026
  (**N-231**). Reglas en la Base **§6.17** (RF-ASE-01 a 12) y **ADR-18**. Un modelo de lenguaje
  externo **solo clasifica** la frase, ya filtrada; nunca ve datos ni nombres.

## Estado: en pausa (02-12-2026)

Decisión de la responsable: el asistente **no se elimina ni se publica por ahora**. La rama
`fase-17/asistente-b1-prueba` queda **solo en la PC** (28 commits sobre `main`, sin subir) y el
trabajo de IA sigue con las fases nuevas de análisis de asistencia (patrones y predicción). Motivo:
en la prueba con la demostración, un chat libre falla en preguntas que el modelo no clasifica
bien, sobre todo las fechas («el jueves de la semana pasada»). Si se retoma, lo primero es
leer las fechas, el aula y el grado dentro del sistema, con reglas, y dejar al modelo solo
la intención.

Lo agregado después de la primera versión (01-12 noche y 02-12), todo probado con la
responsable en la demostración:

- **Con datos (antes solo llevaban a su pantalla):**
  - calendario: «¿mañana hay clases?», con la migración **`20261207100000`**,
    `api.asistente_calendario`, y la pgTAP 86;
  - solicitudes de apoderados e incidencias (solo se cuenta su estado);
  - alertas y seguimiento;
  - suspendidos y situación del estudiante (suspensión, carnet, apoderado);
  - «mis aulas», carnets pendientes, cuántos estudiantes hay en un aula y personal por rol.
- **Explicación de alertas:** el texto de una alerta pegado se explica cifra por cifra, dentro
  del sistema y sin el modelo (`explicar.py`).
- **Ficha y estudiante:** con la ficha abierta, las preguntas son sobre ese estudiante.
- **Fechas:**
  - el modelo no inventa el mes;
  - «el martes de la semana pasada» es ese martes, y una pregunta corta que sigue a otra
    conserva su aula o grado.
- **Pantallas y ayuda:**
  - «lista de estudiantes de 1A» abre «Estudiantes» filtrado;
  - la ayuda ofrece el botón a la pantalla solo si el rol puede abrirla.

Verificación al 02-12:

- **pytest 447** y **Vitest 662**;
- SQL: **2314 pgTAP en 87 archivos**, lint y concurrencia;
- modelo real: todas las frases nuevas bien entendidas;
- mutaciones detectadas en SQL, backend y frontend.

**Playwright no se volvió a correr** después del 01-12. Si se retoma: correr Playwright y las
frases completas, rebasar sobre `main` y actualizar la Base (la versión que toque y la
migración `20261207100000`).

## Modelo propio (04-12-2026, rama `fase-17/asistente-modelo-propio`)

La responsable retomó el asistente para probar, sin tocar `main`, si un **modelo entrenado por el
proyecto** reemplaza a la IA externa. Rama nueva desde `fase-17/asistente-b1-prueba`, en una
carpeta aparte (`git worktree`); no se fusiona ni se sube.

- **Reglas** (`extraer.py`): fecha simbólica, aula, grado, indicador y tema de ayuda. El
  modelo ya no toca las fechas.
- **Clasificador** (`clasificador.py`): regresión logística multiclase sobre TF-IDF de
  fragmentos de 2 a 5 letras, palabras y pares de palabras; 30 intenciones. Se entrena en la
  PC con scikit-learn (`scripts/entrenar_asistente.py`) y el servidor aplica los coeficientes
  exportados (`clasificador_modelo.json`, 4,9 MB) en Python puro; la diferencia con
  scikit-learn es < 1e-5.
- **Datos de entrenamiento:** 12 000 frases **ficticias** de `scripts/generar_frases_asistente.py`
  (plantillas, sinónimos, aulas en muchas formas, errores de tipeo, estudiante implícito con la
  ficha abierta). Ninguna frase de `tests/assistant` se usa para entrenar.
- **`InterpreteLocal`** cumple el contrato de `InterpreteWorkersAI`: el servicio no cambia.
  `ASISTENTE_INTERPRETE=local` (por defecto) o `workers_ai`.

**Medición** (`scripts/evaluar_asistente.py`; Mistral con `probar_modelos_asistente.py`):

| Conjunto | Modelo propio | Mistral Small 3.1 |
|---|---|---|
| 150 frases de prueba (intención / completa) | 149 / 149 | 150 / 147 |
| Examen independiente, 172 frases, **primer intento** (intención / completa*) | 166 / 163 | 167 / 162 (5 fechas inventadas) |
| Tiempo por pregunta | 0,2 ms | 1,2 s |
| Cupo | sin límite | ~217 preguntas al día |

\* Sin contar los parámetros que la intención no usa (por ejemplo, el aula en «incidencias»),
igual para los dos. Las 150 frases de prueba ya no son un examen independiente: el modelo se
ajustó mirando sus fallas (y las instrucciones de Mistral también). El examen
(`frases_examen.json`) lo escribió aparte un agente sin ver las plantillas; después del primer
intento solo se corrigieron dos reglas generales («buenas tardes» no es tardanza; «en todo el
colegio» no es «todo el año»). **Falta un examen con frases de la responsable y del personal.**

Verificado: ruff, formato, mypy, **524 pytest** (+77); tres mutaciones (fecha leída con el aula,
pregunta nueva tomada como continuación, ficha abierta ignorada) detectadas. Playwright no se
corrió: `e2e/asistente.spec.ts` suponía que sin clave de Cloudflare solo hay botones; con el
intérprete local por defecto, ahora responde.

## Entrenamiento con frases con errores (04-12-2026, tarde)

Pedido de la responsable: que responda casi todas las preguntas de ayuda y de registros, aunque
vengan mal escritas. Se trabajó con bancos de frases **ficticias escritas aparte por agentes que no
vieron el entrenamiento**, y cada examen se midió **en su primer intento** antes de ajustar nada.

| Conjunto (frases) | Primer intento | Tras ajustar con él |
|---|---|---|
| Desarrollo de ayuda (206) | 75 % entiende · pantalla 58 % | 93 % · pantalla 88 % |
| Desarrollo de registros (220) | 92 % completas | 98 % |
| Examen final mezclado (200): datos 95 | **99 % entiende · 95 % completas** | — |
| Examen final mezclado: ayuda 90 | **88 % entiende · pantalla 74 %** | 82/90 |
| Examen de ayuda sin nombrar la pantalla (124) | **70 % ayuda · pantalla 52 %**; ~13 más reciben datos útiles (≈ 80 % útil) | no se ajustó |

Conclusión: **los registros están resueltos**; la ayuda funciona cuando se nombra la pantalla o la
tarea con palabras conocidas, pero falla en ~1 de 5 problemas contados con palabras propias («el QR
sale borroso», «un papá vino a recoger a su hijo»). Es el límite de buscar por palabras. Caminos:
las correcciones del administrador (el sistema aprende al instante, RF-ASE-15) y, si hace falta, un
segundo clasificador entrenado frase → pantalla con frases generadas.

Cambios generales (no frase por frase): «q/xq» escritos completos; dudas de uso («no me deja», «me
sale», «se puede», «no prende», «me equivoqué»…); el buscador lee los pasos de cada capítulo;
umbral menor cuando ya es ayuda; «marcó» ya no se corrige a marzo (ni «junto» a junio); «¿qué
aula falta más?» compara aulas; «¿y quiénes son?» da la lista. Bancos en `tests/assistant/`
(`frases_desarrollo_*.json`, `frases_examen_final.json`, `frases_examen_ayuda_2.json`); una prueba
exige mínimos en los de desarrollo. 604 pytest.

## Modelo de pantallas y escritura muy sucia (04-12-2026, tarde)

- **Modelo «frase → pantalla»** (`pantallas_modelo.json`, `scripts/entrenar_pantallas.py`):
  regresión logística entrenada con el contenido de los capítulos y las preguntas de ayuda
  ficticias ya etiquetadas. Elige la pantalla aunque la frase no la nombre y ayuda a reconocer
  dudas de uso.
- El modelo de intenciones aprende también de las 825 frases de práctica etiquetadas
  (`--con-etiquetadas`) y con escritura más sucia (x, d, kienes, kiero, xfa, porque, 1 a 3 errores,
  palabras pegadas).
- Salidas, casos en revisión, cierres del día y horario responden **con datos** (respetando el
  rol: al docente se le dice quién lo ve, sin consultar).

| Examen reservado (primer intento) | Antes | Ahora |
|---|---|---|
| Ayuda sin nombrar la pantalla (124) | 68 % ayuda · 52 % pantalla | **91 % · 72 %** |
| Escritura muy sucia, ayuda (75) | — | **97 % · 83 %** |
| Escritura muy sucia, registros (75) | — | **92 %** |

Los bancos de práctica ahora salen casi al 100 %, pero el modelo aprendió de ellos: no cuentan.

## Apartado «Asistente IA» y aprendizaje por corrección (04-12-2026, misma rama)

Decisión de la responsable (**N-242, ADR-21**): la frase filtrada se guarda **90 días** dentro del
sistema; el **administrador** la ve con el **nombre y el perfil** de quien preguntó; las
recomendadas por perfil son **automáticas**.

- **Base de datos** (migración `20261210100000`, pgTAP 87 con 35): frase y perfil en
  `asistente_uso` (sin números de 8 cifras; se olvida a los 90 días), `asistente_preguntas`,
  `asistente_corregir` (auditado sin la frase), `asistente_entrenamiento` (descarga auditada),
  `asistente_ejemplos` (solo `service_role`) y `asistente_recomendadas` (perfil, 30 días, sin
  aula ni grado, sin las corregidas ni las «no me sirvió»).
- **Backend:** registra la frase filtrada; el intérprete local usa al instante las frases
  corregidas (parecido ≥ 0,8), refrescadas cada minuto: **aprende dentro del sistema sin
  reentrenar**, algo que Render Free sí soporta. Rutas `/asistente/recomendadas` y
  `/asistente/admin/…`. `entrenar_asistente.py --extra` reentrena con las frases descargadas
  (el archivo no va al repositorio).
- **Interfaz:** «Reportes → Asistente IA» (solo administrador): cifras, lo que más pregunta cada
  perfil, lista con filtros, «Debió entender» + Corregir/Está bien y la descarga. La pantalla del
  asistente y la ayuda avisan que la pregunta se guarda 90 días y solo la ve la administración.
  Las frecuentes suman las recomendadas del perfil.

Verificado: batería SQL aislada **2349 pgTAP**, lint y concurrencia; **541 pytest**; **668
Vitest**, formato, tipos, lint y build; mutaciones detectadas en SQL (2), backend (2) y frontend
(1). Playwright sigue sin correrse en esta rama.

**Antes de publicar** (si algún día se decide): aviso de privacidad del personal, revisión legal
de los documentos y presentar al asesor y al monitor.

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
