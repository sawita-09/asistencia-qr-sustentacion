import { tieneAlgunRol, useCuenta } from '../auth/contexto'
import { servicioOrganizacion } from '../services/organizacion'
import { useConsulta } from './useConsulta'

/**
 * Aulas de tutoría vigentes de un docente (N-210: la tutora resuelve las solicitudes de
 * apoderados de su aula). Antes del primer día del año cuentan las que regirán ese día
 * (N-215). `null` para el administrador y el auxiliar, que no tienen ese límite, y mientras
 * carga. Es una guía de la interfaz: el servidor aplica el ámbito.
 */
export function useMisTutorias(): string[] | null {
  const cuenta = useCuenta()
  const soloDocente = !tieneAlgunRol(cuenta.roles, ['ADMIN', 'AUXILIAR'])
  const consulta = useConsulta(`mis-tutorias:${cuenta.id}:${soloDocente}`, async (senal) =>
    soloDocente
      ? (await servicioOrganizacion.misAsignacionesDocentes(senal))
          .filter((a) => a.tipo === 'TUTORIA' && (a.vigente || a.vigente_al_empezar))
          .map((a) => a.aula.id)
      : null,
  )
  if (!soloDocente) return null
  return consulta.datos ?? []
}
