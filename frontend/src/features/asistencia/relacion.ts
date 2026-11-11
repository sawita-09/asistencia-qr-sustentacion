/** Textos de ingreso y salida de la relación diaria (RF-ASI-11). El Excel lo arma el servidor (N-183). */
import { horaCorta } from '../organizacion/formato'

export function textoIngreso(
  ingreso: { hora: string | null; origen: string; diferido?: boolean } | null,
): string {
  if (!ingreso) return ''
  const hora = ingreso.hora ? horaCorta(ingreso.hora) : 'sin hora'
  const origen = ingreso.origen === 'QR' ? 'QR' : 'manual'
  // N-196: leído por el escáner sin conexión, con la hora del equipo.
  return `${hora} (${origen}${ingreso.diferido ? ', sin conexión' : ''})`
}

export function textoSalida(
  salida: { hora: string | null; tipo: string; hora_programada?: string | null } | null,
): string {
  if (!salida) return ''
  // F10d: la salida automática no tiene hora observada; se distingue siempre (RF-SAL-07).
  if (salida.tipo === 'SALIDA_AUTOMATICA') {
    return `automática ${horaCorta(salida.hora_programada)} (sin confirmar)`
  }
  return `${salida.hora ? horaCorta(salida.hora) : 'sin hora'}${salida.tipo === 'SALIDA_MANUAL' ? ' (manual)' : ''}`
}

/** Estados que conviene revisar en un día: lo que se corrige o se justifica (W16). */
export const ESTADOS_POR_REVISAR: readonly string[] = [
  'FALTA',
  'TARDANZA',
  'SIN_INGRESO',
  'PENDIENTE',
]

const GRUPOS_DE_ESTADO: readonly { valor: string; texto: string; estados: readonly string[] }[] = [
  { valor: 'FALTA', texto: 'Falta', estados: ['FALTA'] },
  { valor: 'TARDANZA', texto: 'Tardanza', estados: ['TARDANZA'] },
  { valor: 'SIN_INGRESO', texto: 'Sin ingreso', estados: ['SIN_INGRESO'] },
  { valor: 'PENDIENTE', texto: 'Pendiente', estados: ['PENDIENTE'] },
  { valor: 'PUNTUAL', texto: 'Puntual', estados: ['PUNTUAL'] },
  { valor: 'JUSTIFICADA', texto: 'Justificada', estados: ['JUSTIFICADA', 'TARDANZA_JUSTIFICADA'] },
  { valor: 'NO_LECTIVO', texto: 'No lectivo', estados: ['NO_LECTIVO'] },
]

/**
 * Botones del filtro por estado de una lista del día (W16, W17), con cuántos hay de cada uno.
 * «Todos» siempre; «Por revisar» si se pide; los demás solo si hay alguno (o si es el elegido).
 */
export function opcionesPorEstado(
  filas: readonly { estado: string }[],
  { porRevisar = false, elegido = '' }: { porRevisar?: boolean; elegido?: string } = {},
): { valor: string; texto: string; cantidad: number }[] {
  const cuantos = (estados: readonly string[]) =>
    filas.filter((f) => estados.includes(f.estado)).length
  return [
    ...(porRevisar
      ? [{ valor: 'POR_REVISAR', texto: 'Por revisar', cantidad: cuantos(ESTADOS_POR_REVISAR) }]
      : []),
    { valor: 'TODOS', texto: 'Todos', cantidad: filas.length },
    ...GRUPOS_DE_ESTADO.map((g) => ({
      valor: g.valor,
      texto: g.texto,
      cantidad: cuantos(g.estados),
    })).filter((o) => o.cantidad > 0 || o.valor === elegido),
  ]
}

export function filtrarPorEstado<T extends { estado: string }>(
  filas: readonly T[],
  valor: string,
): T[] {
  if (valor === 'TODOS') return [...filas]
  const estados =
    valor === 'POR_REVISAR'
      ? ESTADOS_POR_REVISAR
      : (GRUPOS_DE_ESTADO.find((g) => g.valor === valor)?.estados ?? [valor])
  return filas.filter((f) => estados.includes(f.estado))
}

const sinTildes = (texto: string) =>
  texto
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim()

/** ¿La fila coincide con lo buscado (apellidos, nombres, ID o documento)? Vacío: sí. */
export function coincide(
  fila: Pick<FilaRelacionBuscable, 'apellidos' | 'nombres' | 'codigo' | 'documento'>,
  texto: string,
): boolean {
  const buscado = sinTildes(texto)
  if (!buscado) return true
  return sinTildes(
    `${fila.apellidos} ${fila.nombres} ${fila.codigo} ${fila.documento?.numero ?? ''}`,
  ).includes(buscado)
}

type FilaRelacionBuscable = {
  apellidos: string
  nombres: string
  codigo: string
  documento: { numero: string } | null
}
