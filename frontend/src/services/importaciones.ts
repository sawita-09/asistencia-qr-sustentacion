import type {
  FilaElegida,
  PaginaLotes,
  ResultadoImportacion,
  VistaCompensacion,
  VistaPrevia,
} from '../types/importaciones'
import { solicitar } from './api'

/** La lectura del PDF puede tardar hasta 30 s en el servidor. */
const PLAZO_LECTURA_MS = 45_000

/** Contratos: backend/app/modules/imports/router.py. El PDF se envía, no se guarda. */
export const servicioImportaciones = {
  previsualizar: (aulaId: string, archivo: File) => {
    const formulario = new FormData()
    formulario.append('aula_id', aulaId)
    formulario.append('archivo', archivo)
    return solicitar<VistaPrevia>('POST', '/importaciones/vista-previa', {
      formulario,
      plazoMs: PLAZO_LECTURA_MS,
    })
  },
  confirmar: (operationId: string, aulaId: string, archivo: File, seleccion: FilaElegida[]) => {
    const formulario = new FormData()
    formulario.append('operation_id', operationId)
    formulario.append('aula_id', aulaId)
    formulario.append('seleccion', JSON.stringify(seleccion))
    formulario.append('archivo', archivo)
    return solicitar<ResultadoImportacion>('POST', '/importaciones', {
      formulario,
      plazoMs: PLAZO_LECTURA_MS,
    })
  },
  /** RF-IMP-09: solo el administrador (lo decide la base). */
  listarLotes: (
    filtros: { anio_id?: string; limite?: number; desplazamiento?: number },
    senal?: AbortSignal,
  ) => solicitar<PaginaLotes>('GET', '/importaciones/lotes', { consulta: filtros, senal }),
  vistaCompensacion: (loteId: string, senal?: AbortSignal) =>
    solicitar<VistaCompensacion>('GET', `/importaciones/lotes/${loteId}/compensacion`, { senal }),
  compensar: (operationId: string, loteId: string, motivo: string) =>
    solicitar<VistaCompensacion>('POST', `/importaciones/lotes/${loteId}/compensacion`, {
      cuerpo: { operation_id: operationId, motivo },
    }),
}
