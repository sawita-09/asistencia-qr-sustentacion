/** Reglas puras de la pantalla de bloqueos y habilitaciones (solo presentación). */
import type { ReglaOperativa } from '../../types/reglasOperativas'

export type EstadoRegla = 'VIGENTE' | 'PROGRAMADA' | 'TERMINADA'

/** Estado de un bloqueo o habilitación en un instante (normalmente `generado_en` del servidor). */
export function estadoRegla(
  r: Pick<ReglaOperativa, 'desde' | 'hasta' | 'terminado_en'>,
  ahora: string,
): EstadoRegla {
  const t = Date.parse(ahora)
  const fin = Math.min(
    r.hasta ? Date.parse(r.hasta) : Infinity,
    r.terminado_en ? Date.parse(r.terminado_en) : Infinity,
  )
  if (t >= fin) return 'TERMINADA'
  return t < Date.parse(r.desde) ? 'PROGRAMADA' : 'VIGENTE'
}

/**
 * «2026-10-20T08:30» de un campo datetime-local → instante ISO en hora de Lima
 * (UTC-5, sin horario de verano), sin depender de la zona del equipo.
 */
export function instanteLima(valor: string): string | null {
  return /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(valor) ? `${valor}:00-05:00` : null
}
