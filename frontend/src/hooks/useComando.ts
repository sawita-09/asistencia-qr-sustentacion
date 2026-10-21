/**
 * Ejecuta un comando (escritura) con `operation_id` y resultado incierto.
 *
 * - El mismo `operation_id` se reutiliza en cada reintento del mismo intento:
 *   el servidor no duplica nada (ADR-07).
 * - Si la red falla o el servidor no responde, no se asume éxito ni fracaso: se
 *   consulta si la operación se confirmó (RF-ASI-05). Que todavía no haya un
 *   resultado confirmado NO demuestra que no se guardó (un comando de varios
 *   pasos, como la invitación, puede seguir en curso): el intento queda
 *   «incierto» y reintentar con la misma clave es seguro.
 * - Un envío mientras otro está en curso se ignora (un solo intento a la vez).
 * - `reiniciar()` empieza un intento nuevo (por ejemplo, al abrir otro formulario).
 */
import { useCallback, useRef, useState } from 'react'

import { ErrorApi, nuevoOperationId } from '../services/api'
import { servicioOperaciones } from '../services/operaciones'

export type EstadoComando =
  | { fase: 'inactivo' }
  | { fase: 'enviando' }
  | { fase: 'verificando' }
  | {
      fase: 'error'
      mensaje: string
      /** true: no se sabe si se guardó; reintentar con la misma clave es seguro. */
      incierto: boolean
      detalles: { campo: string; mensaje: string }[]
    }

export const MENSAJE_NO_CONFIRMADO =
  'No se pudo confirmar si se guardó. Revisa tu conexión y vuelve a intentar: si ya se guardó, no se duplicará. Si cierras, comprueba el resultado en la lista.'

/** El servidor respondió con un fallo (5xx): la conexión no es el problema. */
export function mensajeFalloDelServidor(error: ErrorApi): string {
  const seguimiento = error.requestId ? ` (código de seguimiento: ${error.requestId})` : ''
  return `${error.message} No se pudo confirmar si se guardó: si vuelves a intentar y ya se guardó, no se duplicará. Si cierras, comprueba el resultado en la lista.${seguimiento}`
}

export function useComando<TEntrada, TResultado>(
  ejecutar: (operationId: string, entrada: TEntrada) => Promise<TResultado>,
) {
  const operationId = useRef(nuevoOperationId())
  const enCurso = useRef(false)
  const [estado, setEstado] = useState<EstadoComando>({ fase: 'inactivo' })

  const reiniciar = useCallback(() => {
    if (enCurso.current) {
      return
    }
    operationId.current = nuevoOperationId()
    setEstado({ fase: 'inactivo' })
  }, [])

  /** Devuelve el resultado confirmado, o null si no se confirmó (el estado explica por qué). */
  const enviar = useCallback(
    async (entrada: TEntrada): Promise<TResultado | null> => {
      if (enCurso.current) {
        return null
      }
      enCurso.current = true
      let mensajeIncierto = MENSAJE_NO_CONFIRMADO
      try {
        setEstado({ fase: 'enviando' })
        try {
          const resultado = await ejecutar(operationId.current, entrada)
          setEstado({ fase: 'inactivo' })
          return resultado
        } catch (error) {
          if (!(error instanceof ErrorApi)) {
            setEstado({
              fase: 'error',
              mensaje: MENSAJE_NO_CONFIRMADO,
              incierto: true,
              detalles: [],
            })
            return null
          }
          if (!error.resultadoIncierto) {
            setEstado({
              fase: 'error',
              mensaje: error.message,
              incierto: false,
              detalles: error.detalles,
            })
            return null
          }
          if (error.tipo === 'http') {
            mensajeIncierto = mensajeFalloDelServidor(error)
          }
        }

        setEstado({ fase: 'verificando' })
        try {
          const consulta = await servicioOperaciones.consultar(operationId.current)
          if (consulta.confirmada) {
            setEstado({ fase: 'inactivo' })
            return consulta.resultado as TResultado
          }
        } catch {
          // Tampoco se pudo consultar: sigue siendo incierto.
        }
        setEstado({ fase: 'error', mensaje: mensajeIncierto, incierto: true, detalles: [] })
        return null
      } finally {
        enCurso.current = false
      }
    },
    [ejecutar],
  )

  return {
    estado,
    enviar,
    reiniciar,
    ocupado: estado.fase === 'enviando' || estado.fase === 'verificando',
    /** Hay un intento sin resultado confirmado: conviene avisar antes de descartarlo. */
    pendiente: estado.fase === 'error' && estado.incierto,
  }
}
