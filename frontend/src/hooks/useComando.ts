/**
 * Ejecuta un comando (escritura) con `operation_id` y resultado incierto.
 *
 * - El mismo `operation_id` se reutiliza en cada reintento del mismo intento:
 *   el servidor no duplica nada (ADR-07).
 * - Si la red falla o el servidor no responde, no se asume éxito ni fracaso: se
 *   consulta si la operación se confirmó (RF-ASI-05).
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
      /** true: no se sabe si se guardó; reintentar es seguro. */
      incierto: boolean
      detalles: { campo: string; mensaje: string }[]
    }

export const MENSAJE_NO_CONFIRMADO =
  'No se pudo confirmar si se guardó. Revisa tu conexión y vuelve a intentar: si ya se guardó, no se duplicará.'
export const MENSAJE_NO_GUARDADO = 'La operación no llegó a guardarse. Intenta nuevamente.'

export function useComando<TEntrada, TResultado>(
  ejecutar: (operationId: string, entrada: TEntrada) => Promise<TResultado>,
) {
  const operationId = useRef(nuevoOperationId())
  const [estado, setEstado] = useState<EstadoComando>({ fase: 'inactivo' })

  const reiniciar = useCallback(() => {
    operationId.current = nuevoOperationId()
    setEstado({ fase: 'inactivo' })
  }, [])

  /** Devuelve el resultado confirmado, o null si no se confirmó (el estado explica por qué). */
  const enviar = useCallback(
    async (entrada: TEntrada): Promise<TResultado | null> => {
      setEstado({ fase: 'enviando' })
      try {
        const resultado = await ejecutar(operationId.current, entrada)
        setEstado({ fase: 'inactivo' })
        return resultado
      } catch (error) {
        if (!(error instanceof ErrorApi)) {
          setEstado({ fase: 'error', mensaje: MENSAJE_NO_CONFIRMADO, incierto: true, detalles: [] })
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
      }

      setEstado({ fase: 'verificando' })
      try {
        const consulta = await servicioOperaciones.consultar(operationId.current)
        if (consulta.confirmada) {
          setEstado({ fase: 'inactivo' })
          return consulta.resultado as TResultado
        }
        setEstado({ fase: 'error', mensaje: MENSAJE_NO_GUARDADO, incierto: false, detalles: [] })
      } catch {
        setEstado({ fase: 'error', mensaje: MENSAJE_NO_CONFIRMADO, incierto: true, detalles: [] })
      }
      return null
    },
    [ejecutar],
  )

  return {
    estado,
    enviar,
    reiniciar,
    ocupado: estado.fase === 'enviando' || estado.fase === 'verificando',
  }
}
