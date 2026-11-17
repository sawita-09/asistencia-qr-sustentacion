import type {
  AlcanceMensual,
  AulaMensual,
  Avisos,
  CierreMensual,
  MesPendiente,
  ResultadoMensual,
} from '../types/mensual'
import { solicitar } from './api'

export type DatosMensual = {
  mes: string
  alcance: AlcanceMensual
  aula_id?: string
  grado?: number
}

const conOperacion = (operationId: string, datos: object) => ({
  cuerpo: { operation_id: operationId, ...datos },
})

/** Contratos: backend/app/modules/monthly/router.py. */
export const servicioMensual = {
  vistaPrevia: (datos: DatosMensual, senal?: AbortSignal) =>
    solicitar<ResultadoMensual>('GET', '/cierres-mensuales/vista-previa', {
      consulta: datos,
      senal,
    }),
  cerrar: (operationId: string, datos: DatosMensual) =>
    solicitar<ResultadoMensual>('POST', '/cierres-mensuales', conOperacion(operationId, datos)),
  /** Solo el administrador, con motivo (RF-MES-04). */
  reabrir: (operationId: string, datos: { aula_id: string; mes: string; motivo: string }) =>
    solicitar<AulaMensual>('POST', '/cierres-mensuales/reabrir', conOperacion(operationId, datos)),
  historial: (anioId: string, mes: string, senal?: AbortSignal) =>
    solicitar<CierreMensual[]>('GET', '/cierres-mensuales', {
      consulta: { anio_id: anioId, mes },
      senal,
    }),
  pendientes: (senal?: AbortSignal) =>
    solicitar<MesPendiente[]>('GET', '/cierres-mensuales/pendientes', { senal }),
  avisos: (soloNoLeidos: boolean, senal?: AbortSignal) =>
    solicitar<Avisos>('GET', '/avisos', {
      consulta: { solo_no_leidos: String(soloNoLeidos) },
      senal,
    }),
  /** N-222: lo que la pantalla acaba de mostrar queda leído en una sola llamada. */
  marcarLeidos: (avisoIds: string[]) =>
    solicitar<{ marcados: number; no_leidos: number }>('POST', '/avisos/leidos', {
      cuerpo: { aviso_ids: avisoIds },
    }),
}
