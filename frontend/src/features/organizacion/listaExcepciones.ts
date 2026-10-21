/** Filtro y orden de la lista de excepciones del calendario (solo presentación). */
import type { ExcepcionCalendario } from '../../types/organizacion'

export type FiltroExcepciones =
  | { tipo: 'PROXIMAS' }
  | { tipo: 'PASADAS' }
  | { tipo: 'RANGO'; desde: string; hasta: string }
  | { tipo: 'TODAS' }

/** Cuántas se muestran de una vez (el resto, con «Mostrar más»). */
export const POR_TANDA = 10

function porFecha(a: ExcepcionCalendario, b: ExcepcionCalendario): number {
  return a.fecha.localeCompare(b.fecha) || a.creada_en.localeCompare(b.creada_en)
}

/**
 * Próximas: de hoy en adelante, la más cercana primero (no importa cuándo se
 * creó). Pasadas: la más reciente primero. Rango: [desde, hasta] inclusivo, por
 * fecha (un extremo vacío no limita). Todas: el año por fecha.
 */
export function filtrarExcepciones(
  lista: ExcepcionCalendario[],
  filtro: FiltroExcepciones,
  hoy: string,
): ExcepcionCalendario[] {
  switch (filtro.tipo) {
    case 'PROXIMAS':
      return lista.filter((e) => e.fecha >= hoy).sort(porFecha)
    case 'PASADAS':
      return lista.filter((e) => e.fecha < hoy).sort((a, b) => porFecha(b, a))
    case 'RANGO':
      return lista
        .filter(
          (e) =>
            (!filtro.desde || e.fecha >= filtro.desde) &&
            (!filtro.hasta || e.fecha <= filtro.hasta),
        )
        .sort(porFecha)
    default:
      return [...lista].sort(porFecha)
  }
}
