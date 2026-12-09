import { useConsulta } from '../../hooks/useConsulta'
import { servicioEstudiantes } from '../../services/estudiantes'

const GRADOS = [1, 2, 3, 4, 5]

/**
 * Matriculados de un año por grado: aula vigente o por empezar (la misma regla
 * del filtro por grado). Al docente, el servidor solo le cuenta sus aulas.
 */
export function useMatriculados(anioId: string | null, recordar?: string) {
  const consulta = useConsulta(
    `matriculados:${anioId ?? ''}`,
    async (senal) => {
      if (!anioId) return null
      const conteos = await Promise.all(
        GRADOS.map((grado) =>
          servicioEstudiantes.buscar({ anio_id: anioId, grado, limite: 1 }, senal),
        ),
      )
      return conteos.map((c) => c.total)
    },
    { recordar },
  )
  const porGrado = consulta.datos ?? null
  return {
    porGrado,
    total: porGrado ? porGrado.reduce((a, b) => a + b, 0) : null,
    /** «1.º 120 · 2.º 118 · …», sin los grados vacíos («4.º 0 · 5.º 0» confundía, 05-12-2026). */
    detalle: porGrado
      ? porGrado
          .map((n, i) => (n > 0 ? `${i + 1}.º ${n}` : null))
          .filter(Boolean)
          .join(' · ')
      : null,
    error: consulta.error,
  }
}
