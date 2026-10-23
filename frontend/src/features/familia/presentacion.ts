/**
 * Textos y colores de lo que ve una familia (N-133 a N-137). Solo presentación: qué
 * se puede ver lo decide el servidor.
 */
import type { DiaFamilia, EstadoDia, TipoMovimientoFamilia } from '../../types/familia'

type Tono = 'exito' | 'aviso' | 'peligro' | 'primario' | 'neutro'

export const ESTADO_DIA: Record<EstadoDia, { texto: string; letra: string; tono: Tono }> = {
  PUNTUAL: { texto: 'Puntual', letra: 'P', tono: 'exito' },
  TARDANZA: { texto: 'Tardanza', letra: 'T', tono: 'aviso' },
  FALTA: { texto: 'Falta', letra: 'F', tono: 'peligro' },
  JUSTIFICADA: { texto: 'Falta justificada', letra: 'J', tono: 'primario' },
  TARDANZA_JUSTIFICADA: { texto: 'Tardanza justificada', letra: 'U', tono: 'primario' },
  ASISTIO: { texto: 'Asistió', letra: 'A', tono: 'exito' },
  SIN_REGISTRO: { texto: 'Sin registro', letra: '·', tono: 'neutro' },
  SIN_CLASES: { texto: 'Sin clases', letra: '', tono: 'neutro' },
  SIN_AULA: { texto: 'Sin aula', letra: '', tono: 'neutro' },
  FUTURO: { texto: '', letra: '', tono: 'neutro' },
}

export const CLASES_TONO: Record<Tono, string> = {
  exito: 'bg-exito-suave text-exito',
  aviso: 'bg-aviso-suave text-aviso',
  peligro: 'bg-peligro-suave text-peligro',
  primario: 'bg-primario-suave text-primario',
  neutro: 'bg-fondo text-texto-suave',
}

export const MOVIMIENTO: Record<TipoMovimientoFamilia, string> = {
  SALIDA_ANTICIPADA: 'Salida anticipada',
  SALIDA_TEMPORAL: 'Salida temporal',
  RETORNO: 'Retorno',
  REINGRESO: 'Reingreso',
  SALIDA_AUTOMATICA: 'Salida automática',
}

/** Texto corto del estado de un día, como en «Mi familia» (N-136, N-141). */
export function resumenDia(dia: DiaFamilia): string {
  if (dia.estado === 'SIN_REGISTRO')
    return dia.cierre_pendiente ? 'Aún sin registro' : 'Sin registro'
  if (dia.estado === 'SIN_CLASES') return 'Sin clases'
  if (dia.estado === 'SIN_AULA') return 'Sin aula vigente'
  const estado = ESTADO_DIA[dia.estado].texto
  return dia.hora_ingreso ? `Llegó ${dia.hora_ingreso} · ${estado}` : estado
}

/** «2026-10-01» ± n meses, como «aaaa-mm-01». */
export function moverMes(mes: string, n: number): string {
  const [a, m] = mes.split('-').map(Number)
  const fecha = new Date(Date.UTC(a ?? 0, (m ?? 1) - 1 + n, 1))
  return fecha.toISOString().slice(0, 10)
}

const NOMBRE_MES = new Intl.DateTimeFormat('es-PE', {
  month: 'long',
  year: 'numeric',
  timeZone: 'UTC',
})

export function nombreMes(mes: string): string {
  const [a, m] = mes.split('-').map(Number)
  const texto = NOMBRE_MES.format(new Date(Date.UTC(a ?? 0, (m ?? 1) - 1, 1)))
  return texto.charAt(0).toUpperCase() + texto.slice(1)
}
