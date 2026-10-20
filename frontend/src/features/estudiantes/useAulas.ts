import { useConsulta } from '../../hooks/useConsulta'
import { servicioOrganizacion } from '../../services/organizacion'
import type { Aula } from '../../types/organizacion'

/** Aulas de un año (vacío mientras no haya año). */
export function useAulas(anioId: string | null): Aula[] {
  const consulta = useConsulta(`aulas-${anioId ?? ''}`, (senal) =>
    anioId ? servicioOrganizacion.listarAulas(anioId, senal) : Promise.resolve([]),
  )
  // Mientras carga otro año, la consulta conserva las aulas anteriores: se descartan.
  return (consulta.datos ?? []).filter((aula) => aula.anio_id === anioId)
}

/** Fecha efectiva propuesta: hoy si está dentro del año; si no, su inicio (visible y editable). */
export function fechaEfectivaPropuesta(anio: { inicio: string; fin: string }, hoy: string): string {
  return hoy >= anio.inicio && hoy <= anio.fin ? hoy : anio.inicio
}
