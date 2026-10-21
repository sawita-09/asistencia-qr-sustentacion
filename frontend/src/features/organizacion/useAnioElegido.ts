import { useState } from 'react'

import { useConsulta } from '../../hooks/useConsulta'
import { servicioOrganizacion } from '../../services/organizacion'
import type { Anio } from '../../types/organizacion'

/** Preferencia: el año ACTIVO; si no hay, el más reciente. */
export function anioPorDefecto(anios: Anio[]): Anio | null {
  return anios.find((a) => a.estado === 'ACTIVO') ?? anios[0] ?? null
}

/** Carga los años y mantiene el elegido (por defecto, el activo). */
/** `inicial`: año preelegido (por ejemplo, el de la lista desde la que se abre un diálogo). */
export function useAnioElegido(inicial?: string) {
  const consulta = useConsulta('anios', (senal) => servicioOrganizacion.listarAnios(senal))
  const [elegidoId, setElegidoId] = useState<string | null>(inicial ?? null)
  const anios = consulta.datos ?? []
  const elegido = anios.find((a) => a.id === elegidoId) ?? anioPorDefecto(anios)

  return {
    anios,
    cargando: consulta.cargando && !consulta.datos,
    error: consulta.error,
    recargar: consulta.recargar,
    elegido,
    elegir: setElegidoId,
  }
}
