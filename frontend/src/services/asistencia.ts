import type {
  AlcanceCierre,
  CierresPendientes,
  Clasificacion,
  MotivoManual,
  RelacionDiaria,
  ResultadoAsistencia,
  ResultadoCierre,
  ResultadoCierreAulas,
  ResultadoDeshacerCierre,
} from '../types/asistencia'
import { descargar, solicitar } from './api'

export type DatosIngresoManual = {
  estudiante_id: string
  fecha?: string | null
  clasificacion: Clasificacion
  hora_observada?: string | null
  motivo_codigo?: string | null
  nota?: string | null
}
export type DatosSalidaManual = {
  estudiante_id: string
  fecha?: string | null
  hora_observada?: string | null
  motivo?: string | null
}
export type DatosCierre = {
  alcance: AlcanceCierre
  fecha: string
  aula_id?: string
  grado?: number
}

const conOperacion = (operationId: string, datos: object) => ({
  cuerpo: { operation_id: operationId, ...datos },
})

/** Contratos: backend/app/modules/attendance/router.py. Los escaneos usan un plazo corto (RNF-06). */
export const servicioAsistencia = {
  /** `horaDispositivo` solo para lecturas de la cola sin conexión (N-196). */
  ingresoQr: (operationId: string, token: string, horaDispositivo?: string) =>
    solicitar<ResultadoAsistencia>('POST', '/asistencia/ingresos/qr', {
      ...conOperacion(
        operationId,
        horaDispositivo === undefined ? { token } : { token, hora_dispositivo: horaDispositivo },
      ),
      plazoMs: 8_000,
    }),
  /** `horaDispositivo` solo para lecturas de la cola sin conexión (N-196). */
  salidaQr: (operationId: string, token: string, horaDispositivo?: string) =>
    solicitar<ResultadoAsistencia>('POST', '/asistencia/salidas/qr', {
      ...conOperacion(
        operationId,
        horaDispositivo === undefined ? { token } : { token, hora_dispositivo: horaDispositivo },
      ),
      plazoMs: 8_000,
    }),
  ingresoManual: (operationId: string, datos: DatosIngresoManual) =>
    solicitar<ResultadoAsistencia>(
      'POST',
      '/asistencia/ingresos/manual',
      conOperacion(operationId, datos),
    ),
  salidaManual: (operationId: string, datos: DatosSalidaManual) =>
    solicitar<ResultadoAsistencia>(
      'POST',
      '/asistencia/salidas/manual',
      conOperacion(operationId, datos),
    ),
  motivos: (senal?: AbortSignal) =>
    solicitar<MotivoManual[]>('GET', '/asistencia/motivos', { senal }),
  vistaPreviaCierre: (datos: DatosCierre, senal?: AbortSignal) =>
    solicitar<ResultadoCierre>('GET', '/asistencia/cierres/vista-previa', {
      consulta: datos,
      senal,
    }),
  cerrar: (operationId: string, datos: DatosCierre) =>
    solicitar<ResultadoCierre>('POST', '/asistencia/cierres', conOperacion(operationId, datos)),
  /** N-185: las aulas marcadas con casillas, cada una por separado. */
  cerrarAulas: (operationId: string, datos: { fecha: string; aula_ids: string[] }) =>
    solicitar<ResultadoCierreAulas>(
      'POST',
      '/asistencia/cierres/aulas',
      conOperacion(operationId, datos),
    ),
  /** Solo el administrador, con motivo (RF-ASI-13). */
  deshacerCierre: (
    operationId: string,
    datos: { aula_id: string; fecha: string; motivo: string },
  ) =>
    solicitar<ResultadoDeshacerCierre>(
      'POST',
      '/asistencia/cierres/deshacer',
      conOperacion(operationId, datos),
    ),
  pendientes: (fecha?: string, senal?: AbortSignal) =>
    solicitar<CierresPendientes>('GET', '/asistencia/cierres/pendientes', {
      consulta: { fecha },
      senal,
    }),
  relacion: (filtros: { fecha: string; aula_id?: string; grado?: number }, senal?: AbortSignal) =>
    solicitar<RelacionDiaria>('GET', '/asistencia/relacion', { consulta: filtros, senal }),
  /** N-183: la misma relación en Excel por hojas (reemplaza al CSV). */
  relacionExcel: async (filtros: { fecha: string; aula_id?: string; grado?: number }) => {
    const { blob, nombre } = await descargar('GET', '/asistencia/relacion/excel', {
      consulta: filtros,
    })
    return { blob, nombre: nombre ?? `relacion-diaria-${filtros.fecha}.xlsx` }
  },
}
