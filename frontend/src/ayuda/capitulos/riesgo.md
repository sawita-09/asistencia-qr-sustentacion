# Riesgo estimado de inasistencia

## Para qué sirve

Cada noche el sistema estima, para cada estudiante con al menos 40 días evaluables, la
**probabilidad de que acumule 3 o más faltas sin justificar en sus próximos 20 días**, a partir
de su asistencia reciente y de la de su aula. La lista ordena a los estudiantes por esa
probabilidad para decidir **a quién mirar primero**. Es una estimación: no es un diagnóstico ni
una sanción, no cambia la asistencia y la familia **no** la ve. Siempre decide una persona.

> **Modelo entrenado con datos simulados.** Esta versión muestra el método con una población
> inventada; con los datos reales de la institución se puede volver a entrenar y mejorar.

## Quién puede usarla

Administrador y auxiliar ven a todos; el tutor, solo a los estudiantes de sus aulas de tutoría.
El docente de curso y la familia no la ven.

## Paso a paso

1. Abre **Riesgo estimado** en el menú. La lista muestra el **riesgo alto, medio o bajo** y la
   probabilidad en porcentaje, de mayor a menor. Por defecto trae solo alto y medio; la casilla
   **Mostrar también el riesgo bajo** trae a todos los evaluados, y **Aula** filtra una sección.
2. Lee los **tres factores que más pesan** en cada caso: por ejemplo, «6 faltas sin justificar en
   sus últimos 40 días (sube el riesgo)». Cuando el resto del aula también faltó mucho, el peso
   de las faltas propias baja: lo que le pasa a toda el aula no distingue a nadie.
3. Abre la **ficha del estudiante** (su nombre es un enlace): ahí está el mismo riesgo con sus
   factores, junto a sus alertas y su calendario, para revisar antes de decidir algo.
4. Despliega **Cómo se calcula y qué tan bien acierta** para ver el método (una regresión
   logística con nueve características), los umbrales y las cifras de la evaluación comparadas
   con la regla simple «faltó 2 o más en las últimas 4 semanas».

## Preguntas frecuentes

- **¿Por qué un estudiante que faltó mucho sale en riesgo bajo?** Si sus faltas son antiguas (hace
  más de 40 días evaluables) o coinciden con días en que faltó media aula, el modelo las pesa poco.
- **¿Por qué no aparece un estudiante?** Todavía no tiene 40 días evaluables (días lectivos
  cerrados sin suspensión ni día atípico), o la predicción está desactivada.
- **¿Se puede confiar?** Con datos simulados, al marcar riesgo alto acierta unas dos de cada tres
  veces y encuentra uno de cada cinco casos; el resto se encuentra con el riesgo medio. Con datos
  reales esas cifras cambiarán: por eso siempre revisa antes de actuar.
