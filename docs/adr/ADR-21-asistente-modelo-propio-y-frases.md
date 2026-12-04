# ADR-21: Asistente con modelo propio, frases guardadas dentro del sistema y aprendizaje por corrección

- **Estado:** aceptado en la rama de prueba `fase-17/asistente-modelo-propio` (decidido por la
  responsable el 04-12-2026); no publicado
- **Fecha:** 2026-12-04
- **Fuente:** Base Maestra §6.17 (RF-ASE-13 a 16), N-242; F17. **Reemplaza en parte a
  [ADR-18](ADR-18-asistente-de-consultas.md)**: el proveedor externo pasa a ser opcional y la
  frase deja de ser algo que nunca se guarda. Lo demás de ADR-18 sigue (permisos, atajos,
  filtro de nombres, el asistente no guarda ni cambia nada)

## Contexto

Con Cloudflare Workers AI (ADR-18) la frase, ya sin nombres, salía a un servicio externo; el
modelo se equivocaba sobre todo con las fechas, tenía un cupo de ~217 preguntas al día y no se
podía entrenar. La responsable pidió un asistente que se pueda **entrenar** y que **no dependa de
una IA externa**, y después un apartado donde el administrador vea qué pregunta cada persona,
corrija lo que el asistente entendió mal y que el sistema **recomiende** a cada perfil las
preguntas más comunes de ese perfil.

## Decisión

1. **Modelo propio.** La intención la decide un clasificador entrenado por el proyecto
   (regresión logística sobre TF-IDF de fragmentos de palabras), entrenado en la PC con
   scikit-learn sobre frases ficticias; el servidor aplica los coeficientes en Python puro. La
   fecha, el aula, el grado, el indicador y el tema los leen **reglas**. `ASISTENTE_INTERPRETE`
   = `local` (por defecto) o `workers_ai` (ADR-18, opcional).
2. **La frase se guarda dentro del sistema, 90 días.** Con los nombres de estudiantes tapados por
   el filtro; sin números de 8 cifras o más (documentos, teléfonos: la pregunta se registra sin la
   frase y la tabla rechaza una frase así). A los 90 días la frase se borra y la fila queda para
   las cuentas. Nunca sale a un servicio externo ni al repositorio.
3. **Solo el administrador** ve las preguntas, **con el nombre y el perfil** de quien preguntó
   (decisión de la responsable), y marca la intención correcta. La corrección se audita sin
   copiar la frase.
4. **Aprendizaje dentro del sistema, sin reentrenar.** Las frases corregidas (solo las vigentes,
   < 90 días) las lee el backend con la clave secreta (`api.asistente_ejemplos`, solo
   `service_role`, como los nombres del filtro). Si una pregunta nueva se parece mucho a una
   corregida, se usa la corrección en lugar de lo que diga el modelo. Comparar frases es liviano:
   cabe en Render Free.
5. **Reentrenamiento completo, en la PC.** El administrador descarga las frases corregidas
   (auditado); el archivo **no va al repositorio** (regla 3.1): se usa en la PC junto con las
   frases ficticias para generar un modelo nuevo.
6. **Recomendadas por perfil** (ADMIN, AUXILIAR, TUTOR, DOCENTE): las preguntas más comunes del
   perfil en 30 días, por intención y fecha simbólica, **sin aula ni grado** (para que sirvan a
   cualquiera del perfil) y sin las que alguien marcó «no me sirvió» o el administrador corrigió.

## Alternativas descartadas

- **Entrenar en el servidor publicado:** Render Free (512 MB, CPU compartida) no soporta
  scikit-learn con 12 000 frases de forma confiable.
- **Hugging Face, Google Colab u otro servicio para entrenar:** las frases saldrían a un tercero.
- **GitHub Actions:** las frases irían a la CI (regla 3.1).
- **Solo el rol, sin el nombre:** más privado, pero la responsable quiere ver lo que hace cada uno.

## Consecuencias

- La pantalla del asistente **debe avisar** que la pregunta se guarda 90 días y que la ve el
  administrador; el aviso de privacidad del personal debe decirlo antes de publicar.
- Lo que alguien escriba sobre un estudiante sin nombrarlo (o con un nombre que el filtro no
  reconozca) queda guardado hasta 90 días: por eso el plazo corto y el acceso solo del
  administrador.
- El aprendizaje por corrección dura lo que dura la frase (90 días); lo que deba quedar para
  siempre entra en el siguiente reentrenamiento.
