import type { Actividad, Estadisticas, PaginaAuditoria, ReporteMensual } from '../types/reportes'
import { descargar, solicitar } from './api'

export type FiltrosReporte = {
  mes: string
  alcance: 'AULA' | 'GRADO' | 'SECUNDARIA'
  aula_id?: string
  grado?: number
}

export type FiltrosAuditoria = {
  desde: string
  hasta: string
  temas?: readonly string[]
  actor_id?: string
  sistema?: boolean
  entidad?: string
  entidad_id?: string
  limite: number
  desplazamiento: number
}

/** Contratos: backend/app/modules/reports/router.py. Pantalla y Excel salen de la misma consulta. */
export const servicioReportes = {
  mensual: (filtros: FiltrosReporte, senal?: AbortSignal) =>
    solicitar<ReporteMensual>('GET', '/reportes/mensual', { consulta: filtros, senal }),
  mensualExcel: async (filtros: FiltrosReporte) => {
    const { blob, nombre } = await descargar('GET', '/reportes/mensual/excel', {
      consulta: filtros,
    })
    return { blob, nombre: nombre ?? 'informe-asistencia.xlsx' }
  },
  estadisticas: (
    filtros: {
      desde: string
      hasta: string
      alcance: FiltrosReporte['alcance']
      aula_id?: string
      grado?: number
    },
    senal?: AbortSignal,
  ) => solicitar<Estadisticas>('GET', '/reportes/estadisticas', { consulta: filtros, senal }),
  actividad: (desde: string, hasta: string, senal?: AbortSignal) =>
    solicitar<Actividad>('GET', '/reportes/actividad', { consulta: { desde, hasta }, senal }),
  /** N-176: temas, persona o procesos automáticos (el auxiliar solo recibe lo suyo). */
  auditoria: (filtros: FiltrosAuditoria, senal?: AbortSignal) => {
    const { temas, ...resto } = filtros
    return solicitar<PaginaAuditoria>('GET', '/reportes/auditoria', {
      consulta: { ...resto, tema: temas },
      senal,
    })
  },
}
