import type { EstadoTareas, ResultadoEjecucion, Tarea, TareaConfiguracion } from '../types/tareas'
import { solicitar } from './api'

/** Contratos: backend/app/modules/tasks/router.py (F10d). */
export const servicioTareas = {
  estado: (senal?: AbortSignal) => solicitar<EstadoTareas>('GET', '/tareas-automaticas', { senal }),
  configurar: (
    operationId: string,
    tarea: Tarea,
    datos: { activa: boolean; minutos: number; motivo: string },
  ) =>
    solicitar<TareaConfiguracion>('POST', `/tareas-automaticas/${tarea}/configuracion`, {
      cuerpo: { operation_id: operationId, ...datos },
    }),
  ejecutarAhora: (operationId: string) =>
    solicitar<ResultadoEjecucion>('POST', '/tareas-automaticas/ejecutar', {
      cuerpo: { operation_id: operationId },
    }),
}
