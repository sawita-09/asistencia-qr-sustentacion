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
