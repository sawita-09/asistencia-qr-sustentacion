/**
 * «2026-12-05» → «Sábado, 5 de diciembre de 2026». Va debajo de cada campo de fecha: el
 * navegador muestra la fecha según su idioma (en uno en inglés, mes/día/año) y a las personas
 * mayores les costaba saber qué día eligieron (bloque B de diseño, 05-12-2026). Null si no es
 * una fecha completa y válida.
 */
export function fechaEnPalabras(valor: unknown): string | null {
  if (typeof valor !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(valor)) return null
  const [anio, mes, dia] = valor.split('-').map(Number) as [number, number, number]
  const fecha = new Date(Date.UTC(anio, mes - 1, dia))
  // Una fecha inexistente («2026-02-31») pasa al mes siguiente: no se muestra.
  if (fecha.getUTCMonth() !== mes - 1 || fecha.getUTCDate() !== dia) return null
  const texto = new Intl.DateTimeFormat('es-PE', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(fecha)
  return texto.charAt(0).toUpperCase() + texto.slice(1)
}
