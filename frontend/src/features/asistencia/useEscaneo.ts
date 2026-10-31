/**
 * Envía cada escaneo como un comando con su propio operation_id (RF-ASI-05):
 * confirmado, duplicado, ya registrado manualmente, rechazado o incierto. Tras
 * un fallo de red consulta el resultado con la misma clave; si sigue incierto,
 * el reintento reutiliza la clave y nunca se muestra como éxito.
 */
import { useCallback, useRef, useState } from 'react'

import { ErrorApi, nuevoOperationId } from '../../services/api'
import { servicioAsistencia } from '../../services/asistencia'
import { servicioOperaciones } from '../../services/operaciones'
import type { ModoEscaner, ResultadoAsistencia } from '../../types/asistencia'
import { esRepeticion } from './escaneo'

export type Escaneo = {
  id: string
  token: string
  modo: ModoEscaner
  momento: number
  estado:
    | { fase: 'enviando' }
    | { fase: 'ok'; resultado: ResultadoAsistencia }
    | { fase: 'rechazado'; mensaje: string }
    | { fase: 'incierto'; mensaje: string }
    | { fase: 'pendiente'; mensaje: string }
}

export const MENSAJE_PENDIENTE =
  'Guardada en este equipo: se enviará al volver la conexión. Todavía no está registrada.'

export const MENSAJE_INCIERTO =
  'Sin confirmación por la red. No se muestra como registrado: pulsa «Reintentar» (no se duplicará).'

export function useEscaneo(modo: ModoEscaner | null, _cuentaId?: string) {
  const [escaneos, setEscaneos] = useState<Escaneo[]>([])
  const ultimos = useRef(new Map<string, number>())

  const actualizar = useCallback((id: string, estado: Escaneo['estado']) => {
    setEscaneos((lista) => lista.map((e) => (e.id === id ? { ...e, estado } : e)))
  }, [])

  const ejecutar = useCallback(
    async (escaneo: Escaneo) => {
      const enviar =
        escaneo.modo === 'INGRESO' ? servicioAsistencia.ingresoQr : servicioAsistencia.salidaQr
      try {
        const resultado = await enviar(escaneo.id, escaneo.token)
        actualizar(escaneo.id, { fase: 'ok', resultado })
        return
      } catch (error) {
        // Solo un rechazo del servidor (negocio o validación) es definitivo. Un
        // fallo no previsto del cliente (por ejemplo, al leer la respuesta) no
        // demuestra nada: el escaneo pudo confirmarse (invariante 12).
        if (error instanceof ErrorApi && !error.resultadoIncierto) {
          actualizar(escaneo.id, { fase: 'rechazado', mensaje: error.message })
          return
        }
      }
      try {
        const consulta = await servicioOperaciones.consultar(escaneo.id)
        if (consulta.confirmada) {
          actualizar(escaneo.id, {
            fase: 'ok',
            resultado: consulta.resultado as unknown as ResultadoAsistencia,
          })
          return
        }
      } catch {
        // sigue incierto
      }
      actualizar(escaneo.id, { fase: 'incierto', mensaje: MENSAJE_INCIERTO })
    },
    [actualizar],
  )

  /** Nuevo escaneo (de cámara o lector). Ignora repeticiones inmediatas del mismo carnet. */
  const escanear = useCallback(
    (token: string, ahora = Date.now()) => {
      if (!modo) return false
      if (esRepeticion(token, ahora, ultimos.current)) return false
      ultimos.current.set(token, ahora)
      const escaneo: Escaneo = {
        id: nuevoOperationId(),
        token,
        modo,
        momento: ahora,
        estado: { fase: 'enviando' },
      }
      setEscaneos((lista) => [escaneo, ...lista].slice(0, 12))
      void ejecutar(escaneo)
      return true
    },
    [modo, ejecutar],
  )

  /** Reintento de un escaneo incierto con la MISMA clave. */
  const reintentar = useCallback(
    (id: string) => {
      const escaneo = escaneos.find((e) => e.id === id)
      if (!escaneo || escaneo.estado.fase !== 'incierto') return
      actualizar(id, { fase: 'enviando' })
      void ejecutar(escaneo)
    },
    [escaneos, actualizar, ejecutar],
  )

  return {
    escaneos,
    escanear,
    reintentar,
    limpiar: () => setEscaneos([]),
    pendientes: 0,
    vencidos: [] as { id: string }[],
    otrasCuentas: 0,
    enviarAhora: async () => {},
    descartarVencido: (_id: string) => {},
  }
}
