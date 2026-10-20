/** Formato de fechas y horas para la organización escolar (solo presentación). */

const FECHA = new Intl.DateTimeFormat('es-PE', { dateStyle: 'medium', timeZone: 'America/Lima' })
const FECHA_HORA = new Intl.DateTimeFormat('es-PE', {
  dateStyle: 'medium',
  timeStyle: 'short',
  timeZone: 'America/Lima',
})

/** Una fecha de calendario (aaaa-mm-dd) sin desplazamiento de zona horaria. */
export function fechaLegible(valor: string): string {
  const [anio, mes, dia] = valor.split('-').map(Number)
  if (!anio || !mes || !dia) return valor
  return FECHA.format(new Date(Date.UTC(anio, mes - 1, dia, 12)))
}

export function instanteLegible(valor: string): string {
  return FECHA_HORA.format(new Date(valor))
}

/** «07:30:00» → «07:30». */
export function horaCorta(valor: string | null | undefined): string {
  return valor ? valor.slice(0, 5) : '—'
}

// en-CA da aaaa-mm-dd.
const FECHA_ISO_LIMA = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Lima' })

/**
 * Fecha de hoy (aaaa-mm-dd) en America/Lima según el reloj del equipo; solo para
 * valores iniciales de formularios (la fecha oficial la decide la base de datos).
 * No usa UTC: desde las 19:00 de Lima, UTC ya es el día siguiente.
 */
export function hoyIso(ahora: Date = new Date()): string {
  return FECHA_ISO_LIMA.format(ahora)
}
