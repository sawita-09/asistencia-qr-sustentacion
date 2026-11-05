# ADR-17: Detección de patrones de asistencia dentro de PostgreSQL

- **Estado:** aceptado
- **Fecha:** 2026-11-04
- **Fuente:** Base Maestra §6.16 (RF-ALE-01 a 07), N-166 (idea 3, aprobada por el monitor el
  04-11-2026), N-203 a N-208; F14. Se apoya en [ADR-03](ADR-03-postgresql-autoridad.md) y
  [ADR-09](ADR-09-tareas-con-pg-cron.md)

## Contexto

El proyecto académico (SENATI, Ingeniería de Software con IA) pide incorporar un componente de
inteligencia artificial. De las tres ideas de N-166, el monitor aprobó la tercera: **alertas
tempranas de patrones de asistencia** que comparen a cada estudiante con **su propia línea base
y la de su aula**, para que una persona revise. La condición que pusieron los compañeros fue
que no se tratara de umbrales fijos iguales para todos.

Restricciones que no se negocian:

- **Ningún dato de menores sale del sistema** (regla 3.1 de `AGENTS.md`, Ley 29733): nada de
  servicios externos de IA, ni siquiera con datos «anonimizados».
- **Infraestructura gratuita** (Base §12): Supabase Free, Render Free que se duerme, `pg_cron`
  en lugar de un worker. No hay dónde correr un modelo pesado ni un proceso permanente.
- **Una persona decide** (§6.16): la alerta es un aviso para revisar, nunca un diagnóstico, una
  sanción ni algo que llegue a la familia.
- **Una autoridad por regla** (§9.4) y **explicabilidad** (RNF-12): el auxiliar debe entender
  cada alerta con una frase y unas cifras.

Lo que ya existe y lo hace posible: `app.estado_diario` es la única fuente de la clasificación
de cada día (§7.5); los cierres diarios dicen qué días están completos; justificaciones,
suspensiones, calendario y asignaciones ya resuelven qué días cuentan; `pg_cron` ya ejecuta
tareas diarias con actor SISTEMA; la campana y la auditoría ya existen.

## Decisión

1. **Todo se calcula en PostgreSQL**, en funciones SQL del esquema `app`, sobre `estado_diario`
   y los cierres diarios. No hay servicio externo, no hay modelo en el backend, no sale ningún
   dato. La API solo expone la bandeja y las acciones (ADR-03, ADR-04).
2. **La unidad es el día evaluable** (N-203): lectivo, con cierre vigente, con estado, sin
   suspensión y que no sea un día atípico del aula. Un día sin cerrar o con cierre deshecho no
   existe para el detector; J y U no son falta ni tardanza. Así, el detector hereda sin copiar
   todas las reglas de la Base y no inventa ninguna.
3. **Cuatro patrones** (N-203): aumento de faltas, aumento de tardanzas (sobre los días que
   asistió), racha vigente de faltas y caída del aula frente a su propia línea base.
4. **Línea base aprendida de los datos, con contracción hacia el aula** (N-204). La tasa
   esperada de cada estudiante combina su historia (hasta 40 días evaluables) con la de su aula:
   `p = (x_base + 10 · p_aula) / (n_base + 10)`. Quien tiene poca historia se compara con su
   aula y la explicación lo dice. Es una estimación bayesiana empírica: su historia pesa más
   cuanto más larga es; nadie necesita configurar nada por persona.
5. **Prueba binomial exacta** sobre la ventana reciente (10 días evaluables): se alerta cuando
   esas faltas o más pasarían por azar menos de 1 vez de cada 50 con su ritmo habitual, hay al
   menos 3 eventos y la tasa es al menos el doble de la esperada. La misma prueba se hace frente
   al aula, para captar al estudiante estable pero muy por encima de sus compañeros.
6. **El aula se vigila con un gráfico de control**: media y desviación de su tasa diaria de
   faltas en 30 días cerrados; alerta si los últimos 5 días se desvían 2,5 errores estándar y 5
   puntos. Sus **días atípicos** (40 % o más de faltas) quedan fuera de las ventanas
   individuales: el detector no acusa a nadie de un paro ni de una inundación.
7. **Explicación y cifras en la propia alerta**, generadas en SQL y sin datos personales
   (nombres y aula los agrega la pantalla desde el estudiante): reciente, lo habitual en él, su
   aula, periodos y «cuántas veces pasaría por azar». Nivel ALTA o MEDIA para ordenar.
8. **Ciclo de vida con decisión humana** (N-205, N-206): una sola abierta por tipo y persona;
   cada cálculo la actualiza; una persona la marca revisada o la descarta (auditado,
   idempotente); el sistema la caduca cuando el patrón deja de cumplirse o el estudiante deja el
   aula; silencio mientras el periodo se superponga con una ya revisada.
9. **Cálculo diario con `pg_cron`** a las 20:30 de Lima y bajo demanda (N-207), con registro de
   cada ejecución; el administrador puede desactivarlo. Las alertas se borran con la limpieza
   del año (N-208).
10. **Los parámetros viven en una fila de configuración** con los valores de N-204 y en F14 solo
    cambian por migración: la pantalla los muestra en «Cómo se calcula». Cambiarlos desde la
    interfaz queda como mejora posible, con auditoría.

## Opciones descartadas

- **Servicio externo de IA (modelo de lenguaje o de anomalías en la nube):** enviaría datos de
  asistencia de menores fuera del sistema; aunque fueran solo conteos, el vínculo con la persona
  está en nuestra base y no hay base legal ni presupuesto. Contradice la regla 3.1 y §12.
- **Modelo entrenado en el backend (regresión logística, bosque de aislamiento) sobre datos
  agregados:** no hay etiquetas con qué entrenarlo, Render Free no es un lugar para correr
  entrenamientos (poca memoria, se duerme), y no ganaría explicabilidad frente a la binomial.
  Las revisiones humanas de F14 son justamente las etiquetas que harían posible una segunda
  etapa (ver «Consecuencias»).
- **Umbrales fijos** («3 faltas al mes para todos»): es lo que los compañeros pidieron evitar;
  trata igual a quien nunca falta y a quien falta uno de cada cinco días, y no aprende.
- **Media ± desviación por estudiante (puntuación z):** con 10 días y tasas pequeñas la
  aproximación normal es mala y la desviación es cero para quien nunca faltó; la binomial exacta
  no tiene ese problema y se calcula en SQL con un bucle corto.
- **EWMA o CUSUM (gráficos de control de cambios por persona):** detectan bien un cambio
  sostenido, pero sus parámetros no se explican con una frase al auxiliar. Se reservan para el
  aula en su forma más simple (media y desviación móviles), donde sí se entienden.
- **Calcular en cada cierre diario (trigger):** acoplaría el detector al comando de cierre
  (§9.4) y repetiría el cálculo cada vez; una evaluación diaria es suficiente para «temprano».
- **Un aviso por alerta en la campana:** llegan en lote cada noche; un resumen por ejecución
  basta (precedente de N-180 con los casos en revisión).
- **Patrón «día de la semana que se repite»:** necesita unas 16 semanas para ser significativo
  y rara vez lo es; queda como mejora posible.

## Consecuencias

- Las primeras alertas de tasa aparecen hacia la quinta semana del año (15 días de aula más 5 a
  10 recientes); las rachas, desde el tercer día. Un recién llegado se compara con su aula.
- Una justificación registrada después hace caducar la alerta sola; una suspensión o un cierre
  deshecho sacan esos días del cálculo. El detector nunca escribe en el estado diario, en los
  hechos ni en el outbox: no puede generar avisos a la familia ni alterar el reporte.
- Costo cero en el plan gratuito: una consulta diaria sobre unas 30 000 filas indexadas; sin
  Edge Function ni servicio externo; no depende de Render.
- La limpieza de años cerrados (N-191) incorpora la tabla de alertas (migración nueva con
  `create or replace`); el diccionario de la auditoría legible y la ayuda incorporan las acciones
  y la pantalla nuevas.
- Las decisiones humanas (revisada o descartada) son datos medibles: alertas por mes, porcentaje
  revisado frente a descartado, tiempo hasta la revisión. Sirven para evaluar el módulo en la
  tesis y, más adelante, para una segunda etapa supervisada que ordene las alertas por utilidad
  (posible F14b; fuera de este ADR).

## Qué es y qué no es (resumen para el monitor)

**Qué es.** Un módulo de **detección de anomalías** (aprendizaje no supervisado) que aprende de
los propios datos una **línea base por estudiante y por aula**, contrasta cada periodo reciente
con una **prueba estadística exacta** (binomial) y con un **gráfico de control** para el aula, y
entrega **alertas explicables** con una **persona en el circuito** que decide. Se adapta a cada
estudiante sin configurar umbrales por persona, se autocorrige cuando llega una justificación y
registra las decisiones humanas, que permiten evaluarlo y, después, entrenar una etapa
supervisada. En los programas de IA cae en «detección de anomalías y sistemas de apoyo a la
decisión».

**Qué no es.** No es aprendizaje profundo ni un modelo entrenado con etiquetas; no usa ningún
servicio externo; no predice deserción ni infiere causas; no decide nada por sí solo ni envía
nada a las familias. Decirlo así en la tesis es más defendible ante el jurado que una palabra de
moda: el método se explica en una página y cada alerta en una frase.

**Qué se puede medir.** Alertas por mes y por tipo; porcentaje de alertas revisadas frente a
descartadas (precisión según el criterio del auxiliar); tiempo entre la alerta y la revisión;
alertas que caducaron solas por una justificación posterior (falsas alarmas evitadas).
