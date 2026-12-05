import { useConsulta } from '../../hooks/useConsulta'
import { useMisAulas } from '../../hooks/useMisAulas'
import { servicioOrganizacion } from '../../services/organizacion'
import type { Aula } from '../../types/organizacion'

/**
 * Aulas de un año (vacío mientras no haya año). Para la docente, solo las suyas: antes veía en
 * las listas aulas que no le corresponden (1.º B, 3.º A…) y al elegirlas no aparecía nada
 * (prueba de la responsable, 05-12-2026). Con `soloTutoria`, solo sus aulas de tutoría
 * (alertas, riesgo, solicitudes: lo que el docente de curso no ve). Mientras no se sabe cuáles
 * son, se muestran todas: el servidor aplica el ámbito igual.
 */
export function useAulas(
  anioId: string | null,
  { soloTutoria = false }: { soloTutoria?: boolean } = {},
): Aula[] {
  const misAulas = useMisAulas()
  const consulta = useConsulta(`aulas-${anioId ?? ''}`, (senal) =>
    anioId ? servicioOrganizacion.listarAulas(anioId, senal) : Promise.resolve([]),
  )
  // Mientras carga otro año, la consulta conserva las aulas anteriores: se descartan.
  const delAnio = (consulta.datos ?? []).filter((aula) => aula.anio_id === anioId)
  if (!misAulas) return delAnio
  const suyas = new Set(
    [...misAulas.tutoria, ...(soloTutoria ? [] : misAulas.curso)].map((a) => a.id),
  )
  return delAnio.filter((aula) => suyas.has(aula.id))
}

/** Fecha efectiva propuesta: hoy si está dentro del año; si no, su inicio (visible y editable). */
export function fechaEfectivaPropuesta(anio: { inicio: string; fin: string }, hoy: string): string {
  return hoy >= anio.inicio && hoy <= anio.fin ? hoy : anio.inicio
}
