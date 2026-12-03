import type { ListaRiesgo, RiesgoEstudiante } from '../types/riesgo'
import { solicitar } from './api'

/** Contratos: backend/app/modules/risk/router.py (F19). */
export const servicioRiesgo = {
  listar: (filtros: { incluir_bajo?: boolean; aula_id?: string }, senal?: AbortSignal) =>
    solicitar<ListaRiesgo>('GET', '/asistencia/riesgo', { consulta: filtros, senal }),
  deEstudiante: (estudianteId: string, senal?: AbortSignal) =>
    solicitar<RiesgoEstudiante>('GET', `/asistencia/riesgo/${encodeURIComponent(estudianteId)}`, {
      senal,
    }),
}
