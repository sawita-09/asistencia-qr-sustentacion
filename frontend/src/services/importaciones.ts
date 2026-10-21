import type { FilaElegida, ResultadoImportacion, VistaPrevia } from '../types/importaciones'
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
}
