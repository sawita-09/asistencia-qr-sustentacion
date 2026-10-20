/**
 * Marcaciones rápidas por fila del registro manual (un botón por estudiante).
 *
 * Cada fila tiene su propio estado. Si la red falla, se consulta si el comando
 * se confirmó; si sigue incierto, el reintento de la misma acción reutiliza el
 * mismo `operation_id` (el servidor no duplica nada, ADR-07). Una acción
 * distinta empieza una operación nueva.
 */
import { useCallback, useRef, useState } from 'react'

import { MENSAJE_NO_CONFIRMADO } from '../../hooks/useComando'
import { ErrorApi, nuevoOperationId } from '../../services/api'
import { servicioOperaciones } from '../../services/operaciones'
import type { ResultadoAsistencia } from '../../types/asistencia'

export type EstadoFila =
  | { fase: 'enviando'; accion: string }
  | { fase: 'error'; accion: string; mensaje: string; codigo: string; incierto: boolean }

export function useMarcacion() {
  const [estados, setEstados] = useState<Record<string, EstadoFila>>({})
  const pendientes = useRef(new Map<string, { accion: string; operationId: string }>())

  const fijar = useCallback((id: string, estado: EstadoFila | null) => {
    setEstados((previo) => {
      const siguiente = { ...previo }
      if (estado) siguiente[id] = estado
      else delete siguiente[id]
      return siguiente
    })
  }, [])

  /** Devuelve el resultado confirmado, o null (el estado de la fila explica por qué). */
  const marcar = useCallback(
    async (
      estudianteId: string,
      accion: string,
      ejecutar: (operationId: string) => Promise<ResultadoAsistencia>,
    ): Promise<ResultadoAsistencia | null> => {
      const previo = pendientes.current.get(estudianteId)
      const operationId =
        previo && previo.accion === accion ? previo.operationId : nuevoOperationId()
      pendientes.current.set(estudianteId, { accion, operationId })
      fijar(estudianteId, { fase: 'enviando', accion })
      try {
        const resultado = await ejecutar(operationId)
        pendientes.current.delete(estudianteId)
        fijar(estudianteId, null)
        return resultado
      } catch (error) {
        const api = error instanceof ErrorApi ? error : null
        if (api && !api.resultadoIncierto) {
          pendientes.current.delete(estudianteId)
          fijar(estudianteId, {
            fase: 'error',
            accion,
            mensaje: api.message,
            codigo: api.codigo,
            incierto: false,
          })
          return null
        }
        try {
          const consulta = await servicioOperaciones.consultar(operationId)
          if (consulta.confirmada) {
            pendientes.current.delete(estudianteId)
            fijar(estudianteId, null)
            return consulta.resultado as unknown as ResultadoAsistencia
          }
        } catch {
          // Tampoco se pudo consultar: sigue incierto.
        }
        fijar(estudianteId, {
          fase: 'error',
          accion,
          mensaje: MENSAJE_NO_CONFIRMADO,
          codigo: api?.codigo ?? 'incierto',
          incierto: true,
        })
        return null
      }
    },
    [fijar],
  )

  const limpiar = useCallback((estudianteId: string) => fijar(estudianteId, null), [fijar])

  return { estados, marcar, limpiar }
}
