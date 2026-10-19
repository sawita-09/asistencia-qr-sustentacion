/**
 * Carga datos de la API para una «clave» (filtros, página…). Cancela la
 * petición anterior al cambiar la clave. `cargando` se deriva de la clave, sin
 * actualizar el estado de forma síncrona dentro del efecto.
 */
import { useCallback, useEffect, useState } from 'react'

import { ErrorApi } from '../services/api'

type Resultado<T> = { clave: string; datos: T | null; error: string | null }

export function useConsulta<T>(clave: string, cargar: (senal: AbortSignal) => Promise<T>) {
  const [version, setVersion] = useState(0)
  const claveCompleta = `${clave}#${version}`
  const [resultado, setResultado] = useState<Resultado<T>>({
    clave: '',
    datos: null,
    error: null,
  })

  useEffect(() => {
    const controlador = new AbortController()
    cargar(controlador.signal).then(
      (datos) => setResultado({ clave: claveCompleta, datos, error: null }),
      (error: unknown) => {
        if (error instanceof ErrorApi && error.tipo === 'cancelado') {
          return
        }
        setResultado((previo) => ({
          clave: claveCompleta,
          datos: previo.datos,
          error: error instanceof ErrorApi ? error.message : 'No se pudo cargar la información.',
        }))
      },
    )
    return () => controlador.abort()
    // `cargar` cambia en cada render; la clave describe todo lo que la consulta usa.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [claveCompleta])

  const recargar = useCallback(() => setVersion((v) => v + 1), [])

  return {
    datos: resultado.datos,
    error: resultado.clave === claveCompleta ? resultado.error : null,
    cargando: resultado.clave !== claveCompleta,
    recargar,
  }
}
