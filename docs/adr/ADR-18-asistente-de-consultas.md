# ADR-18: Asistente de consultas del personal con un modelo externo que solo recibe la frase

- **Estado:** aceptado (decidido por la responsable el 01-12-2026; la implementación empieza
  después del piloto, que termina el 04-12-2026)
- **Fecha:** 2026-12-01
- **Fuente:** Base Maestra §6.17 (RF-ASE-01 a 10), N-231 (idea 1 de N-166); F17. Se apoya en
  [ADR-03](ADR-03-postgresql-autoridad.md), [ADR-04](ADR-04-identidad-del-actor.md) y
  [ADR-17](ADR-17-deteccion-de-patrones-de-asistencia.md), que **no se sustituye**: el detector
  de patrones sigue sin servicios externos

## Contexto

El personal consulta la asistencia en varias pantallas (relación diaria, estadísticas, ficha,
alertas, justificaciones) y tiene que saber cuál abrir y con qué filtros. La idea 1 de N-166
proponía un **asistente en lenguaje natural** en el que el modelo solo traduce la pregunta a una
consulta de lectura que ya existe y **nunca ve los datos**. La responsable la aprobó el
01-12-2026, con 30 preguntas de ejemplo propias y del auxiliar.

Restricciones que no se negocian:

- **Ningún dato de menores sale del sistema** (regla 3.1 de `AGENTS.md`, Ley 29733).
- **Infraestructura gratuita** (§12): Render Free (512 MB, se duerme) no puede correr un modelo
  de lenguaje; la base tampoco.
- **Una persona decide** y queda en la auditoría: el asistente no puede registrar, corregir,
  justificar, cerrar ni aprobar nada.
- **Los permisos no cambian**: lo que alguien no puede ver en pantalla tampoco lo obtiene por el
  asistente (matriz §5, ADR-04).

## Decisión

1. **El modelo clasifica, no responde.** Recibe la frase y una lista cerrada de intenciones
   (unas 20) y devuelve solo un objeto con la intención y sus parámetros (fecha o periodo, aula o
   grado, indicador, tema de ayuda). No recibe resultados, nombres, identificadores, el rol ni el
   estudiante elegido.
2. **Lo único que sale es la frase**, y sale **filtrada**: antes de enviarla, el backend reemplaza
   por marcadores los nombres y apellidos de estudiantes registrados que aparezcan en ella y
   cualquier número de 8 o más dígitos. El personal escribe los nombres en la pregunta (lo
   mostraron las frases de la responsable del 01-12-2026): el backend los reconoce **dentro del
   sistema**, entre los estudiantes que la persona puede ver y con tolerancia a tildes y errores
   de tipeo, y así sabe de quién se habla sin enviarlo. También se puede elegir al estudiante con
   el buscador. Su identificador se queda en el sistema.
3. **Proveedor: Cloudflare Workers AI**, en la cuenta de Cloudflare que ya publica el sitio. Sus
   condiciones declaran que **no usa el contenido para entrenar modelos** y que, en una
   inferencia normal, **no lo conserva** después de responder. Plan gratuito: 10 000 neuronas al
   día (se reinicia a las 19:00 de Lima). Modelo a elegir en la prueba de concepto entre
   **Qwen3 30B A3B** y **Gemma 4 26B A4B** (los de menor costo en neuronas con calidad
   suficiente); se elige el que más acierte con las frases de prueba. **Precisión del
   01-12-2026:** Qwen3 30B fue retirado por Cloudflare el 20-11-2026, y Gemma 4 responde como
   `…-external`, un identificador que Cloudflare no ha explicado (podría atenderlo otro
   proveedor); se descarta mientras no lo aclare. Solo se usan modelos que Cloudflare atiende con
   su propio nombre.
   **Modelo elegido (prueba de concepto del 01-12-2026, 55 frases ficticias):** **Mistral Small
   3.1 24B** (`@cf/mistralai/mistral-small-3.1-24b-instruct`): 98 % de intenciones y parámetros
   correctos, 1,1 s de mediana, unas 28 neuronas por pregunta (≈ 360 preguntas al día con el
   cupo gratuito). Comparados: Llama 4 Scout 87 %, GPT-OSS 20B 84 % (con una respuesta de 60 s),
   Granite 4.0 Micro 15 % (no respeta el formato). El script es
   `backend/scripts/probar_modelos_asistente.py`.
4. **El backend valida y consulta.** La intención se valida contra la lista (Pydantic); lo que no
   valide se trata como «no entendí». Con una intención válida, el backend llama a la **RPC de
   lectura que ya existe**, con el JWT de la persona: los permisos y ámbitos los sigue imponiendo
   PostgreSQL (ADR-03, ADR-04).
5. **La respuesta la escribe el sistema**, con una plantilla por intención: cifras, periodo usado,
   advertencias (por ejemplo, «el día aún no está cerrado: sin registro no es falta») y un enlace
   a la pantalla de origen. El modelo no redacta el texto: no puede inventar cifras.
6. **Las acciones solo se preparan.** Un atajo abre la pantalla con el estudiante y la fecha ya
   puestos (por ejemplo, Corregir asistencia para justificar); guardar lo hace la persona, con su
   nombre en la auditoría. Solo se ofrecen los atajos que su rol puede usar.
7. **Sin servicio, el asistente sigue útil:** si Cloudflare no responde o se agota el cupo, se
   muestran botones con las preguntas frecuentes, que se resuelven sin el modelo.
8. **No se guarda la frase.** Se registra la intención, si se validó, el tiempo y la valoración
   «me sirvió / no me sirvió» de la persona, para medir el módulo sin conservar texto libre que
   pudiera traer datos personales.

## Opciones descartadas

- **Gemini API gratuita:** sus condiciones para el uso sin pago dicen que Google usa lo enviado
  para mejorar sus productos, que personas pueden leerlo y que no se envíe información personal.
  Aunque solo viaje la frase, no se puede garantizar que nunca traiga un nombre.
- **Groq gratuito:** no conserva los datos por defecto, pero su límite real son los tokens
  (≈ 50 preguntas al día con su modelo grande, unas 3 por minuto con el pequeño). Queda como
  posible respaldo, no como principal.
- **Modelo en el navegador** (idea original, opción 1): descarga de cientos de megabytes en cada
  equipo, lento en las laptops del colegio y en celulares, y menos preciso. Sí sería totalmente
  local.
- **Modelo de pago (por ejemplo, Claude Haiku 5.5):** menos de US$ 1 al mes con este uso, pero
  rompe la regla de infraestructura 100 % gratuita (§12).
- **Que el modelo vea los datos y redacte la respuesta:** enviaría datos de menores fuera y
  podría inventar cifras. Contradice la regla 3.1 y el principio de una autoridad por regla.
- **Que el asistente ejecute acciones** (justificar, cerrar): un error de interpretación
  cambiaría la asistencia oficial sin revisión humana.
- **Reglas con palabras clave en lugar de un modelo:** sirven para los botones de preguntas
  frecuentes (punto 7), pero no entienden las muchas formas de preguntar lo mismo; no sería IA.

## Consecuencias

- Una regla nueva en `AGENTS.md` §3.1 y en §11: **se permite** enviar a Cloudflare Workers AI la
  frase filtrada del asistente, y **nada más**. Cualquier otro uso de un servicio externo de IA
  sigue prohibido.
- Consumo estimado: unos 2 000 tokens de entrada (las instrucciones fijas y la frase) y 60 de
  salida por pregunta, unas 10 a 20 neuronas según el modelo: el cupo diario alcanza para
  500 a 900 preguntas. Lo que más gasta son las instrucciones: se mantienen cortas, la relación
  frase → intención se guarda un rato en memoria para no repetir llamadas y hay un límite por
  persona (60 preguntas por hora). Las cifras se confirman midiendo en la prueba de concepto.
- Una clave nueva (`CLOUDFLARE_AI_TOKEN`, solo con permiso de Workers AI) en Render; el backend
  avisa al arrancar si falta, como con las demás claves, y el asistente queda en modo de botones.
- Latencia esperada: 1 a 2 s por pregunta, además de la consulta.
- Agregar una pregunta después es barato: una intención más en la lista, su plantilla, sus
  frases de prueba y, solo si hace falta, una consulta nueva (como el ranking de faltas).
- El aviso de privacidad se revisa para mencionar el asistente (solo personal; la frase filtrada
  sale a Cloudflare).

## Qué es y qué no es (resumen para el monitor)

**Qué es.** Un componente de **procesamiento de lenguaje natural**: clasificación de intención y
extracción de entidades (fechas, aula, grado, indicador) a partir de frases libres en español,
con un modelo de lenguaje usado como **traductor de la pregunta a una consulta**. Junto con el
detector de patrones (ADR-17), forma la parte de IA del proyecto: uno encuentra patrones en los
datos y el otro entiende las preguntas del personal.

**Qué no es.** No es un chat que conversa ni que opina; no ve los datos, no redacta las cifras,
no decide ni guarda nada, y no está disponible para las familias.

**Qué se puede medir.** Aciertos de intención sobre un conjunto de frases de prueba escritas por
el equipo; porcentaje de preguntas validadas frente a «no entendí»; tiempo de respuesta;
valoración del personal; consumo diario del cupo.
