/**
 * Vista mensual del calendario (solo presentación). Reproduce la precedencia de
 * la Base §7.2 (aula > grado > institución > patrón) para pintar cada día; la
 * autoridad sigue siendo app.dia_escolar en el servidor. (Se llama `diasDelMes` y no
 * `calendarioMensual` porque Windows no distingue mayúsculas en los nombres de archivo y confundía
 * este módulo con `CalendarioMensual.tsx`.)
 */
import type { ExcepcionCalendario } from '../../types/organizacion'

export type EstadoDia =
  | 'LECTIVO'
  | 'FIN_DE_SEMANA'
  | 'FERIADO'
  | 'VACACIONES'
  | 'SIN_CLASES'
  | 'JORNADA_ESPECIAL'
  | 'INTERRUPCION'
  | 'FUERA_DEL_ANIO'

export const ETIQUETA_ESTADO_DIA: Record<EstadoDia, string> = {
  LECTIVO: 'Lectivo',
  FIN_DE_SEMANA: 'Fin de semana',
  FERIADO: 'Feriado',
  VACACIONES: 'Vacaciones',
  SIN_CLASES: 'Sin clases',
  JORNADA_ESPECIAL: 'Horario especial (hay clases)',
  INTERRUPCION: 'Clases interrumpidas',
  FUERA_DEL_ANIO: 'Fuera del año escolar',
}

/** Clases de color de cada estado (tokens --color-dia-*). */
export const CLASE_ESTADO_DIA: Record<EstadoDia, string> = {
  LECTIVO: 'bg-dia-lectivo text-dia-lectivo-texto',
  FIN_DE_SEMANA: 'bg-dia-fin-semana text-dia-fin-semana-texto',
  FERIADO: 'bg-dia-feriado text-dia-feriado-texto',
  VACACIONES: 'bg-dia-vacaciones text-dia-vacaciones-texto',
  SIN_CLASES: 'bg-dia-sin-clases text-dia-sin-clases-texto',
  JORNADA_ESPECIAL: 'bg-dia-especial text-dia-especial-texto',
  INTERRUPCION: 'bg-dia-interrupcion text-dia-interrupcion-texto',
  FUERA_DEL_ANIO: 'bg-superficie text-texto-suave',
}

export type DiaDelMes = {
  fecha: string
  dia: number
  estado: EstadoDia
  /** Excepción que decidió el día (null = patrón semanal). */
  excepcion: ExcepcionCalendario | null
  /** En la vista de institución: reglas de grado o aula de ese día (no cambian el color). */
  otras: ExcepcionCalendario[]
}

export type Vista = { tipo: 'INSTITUCION' } | { tipo: 'AULA'; aula_id: string; grado: number }

function estadoDeExcepcion(e: ExcepcionCalendario): EstadoDia {
  if (e.tipo === 'JORNADA_ESPECIAL') return 'JORNADA_ESPECIAL'
  if (e.tipo === 'INTERRUPCION') return 'INTERRUPCION'
  if (e.categoria === 'FERIADO') return 'FERIADO'
  if (e.categoria === 'VACACIONES') return 'VACACIONES'
  return 'SIN_CLASES'
}

function prioridad(e: ExcepcionCalendario, vista: Vista): number | null {
  if (e.alcance === 'INSTITUCION') return 3
  if (vista.tipo !== 'AULA') return null
  if (e.alcance === 'GRADO' && e.grado === vista.grado) return 2
  if (e.alcance === 'AULA' && e.aula_id === vista.aula_id) return 1
  return null
}

/** Día de la semana ISO (1 = lunes … 7 = domingo) de una fecha aaaa-mm-dd. */
function diaSemana(fecha: string): number {
  const d = new Date(`${fecha}T12:00:00Z`).getUTCDay()
  return d === 0 ? 7 : d
}

export function estadoDelDia(
  fecha: string,
  anio: { inicio: string; fin: string },
  excepciones: ExcepcionCalendario[],
  vista: Vista,
): Omit<DiaDelMes, 'dia'> {
  const delDia = excepciones.filter((e) => e.fecha === fecha)
  const aplicables = delDia
    .map((e) => ({ e, p: prioridad(e, vista) }))
    .filter((x): x is { e: ExcepcionCalendario; p: number } => x.p !== null)
    .sort((a, b) => a.p - b.p)
  const otras =
    vista.tipo === 'INSTITUCION' ? delDia.filter((e) => e.alcance !== 'INSTITUCION') : []
  if (fecha < anio.inicio || fecha > anio.fin) {
    return { fecha, estado: 'FUERA_DEL_ANIO', excepcion: null, otras }
  }
  const decide = aplicables[0]?.e ?? null
  if (decide) return { fecha, estado: estadoDeExcepcion(decide), excepcion: decide, otras }
  return {
    fecha,
    estado: diaSemana(fecha) <= 5 ? 'LECTIVO' : 'FIN_DE_SEMANA',
    excepcion: null,
    otras,
  }
}

/** Semanas (lunes a domingo) de un mes; null = casilla vacía antes del día 1 o después del último. */
export function semanasDelMes(
  anioCalendario: number,
  mes: number,
  anio: { inicio: string; fin: string },
  excepciones: ExcepcionCalendario[],
  vista: Vista,
): (DiaDelMes | null)[][] {
  const dias = new Date(Date.UTC(anioCalendario, mes, 0)).getUTCDate()
  const celdas: (DiaDelMes | null)[] = []
  const primero = `${anioCalendario}-${String(mes).padStart(2, '0')}-01`
  for (let i = 1; i < diaSemana(primero); i++) celdas.push(null)
  for (let d = 1; d <= dias; d++) {
    const fecha = `${anioCalendario}-${String(mes).padStart(2, '0')}-${String(d).padStart(2, '0')}`
    celdas.push({ dia: d, ...estadoDelDia(fecha, anio, excepciones, vista) })
  }
  while (celdas.length % 7 !== 0) celdas.push(null)
  const semanas: (DiaDelMes | null)[][] = []
  for (let i = 0; i < celdas.length; i += 7) semanas.push(celdas.slice(i, i + 7))
  return semanas
}

/** Conteo de días lectivos del mes (para el resumen bajo el calendario). */
export function lectivosDelMes(semanas: (DiaDelMes | null)[][]): number {
  return semanas
    .flat()
    .filter((d) => d && ['LECTIVO', 'JORNADA_ESPECIAL', 'INTERRUPCION'].includes(d.estado)).length
}
