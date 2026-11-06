/**
 * Conteo con su sustantivo concordado: «1 día lectivo», «21 días lectivos»,
 * «0 días lectivos» (el cero va en plural, como en español). La cifra lleva el
 * formato es-PE («1,250»), el mismo que usan las tarjetas de Inicio y de
 * Estadísticas. Los adjetivos y las partículas van dentro de cada forma
 * («día hábil» / «días hábiles»; «aula cerrada» / «aulas cerradas»).
 */
export function plural(n: number, singular: string, plural: string): string {
  return `${n.toLocaleString('es-PE')} ${n === 1 ? singular : plural}`
}
