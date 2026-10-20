import type { ReporteMensual } from '../types/reportes'
import { descargar, solicitar } from './api'

export type FiltrosReporte = {
  mes: string
  alcance: 'AULA' | 'GRADO' | 'SECUNDARIA'
  aula_id?: string
  grado?: number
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
}
