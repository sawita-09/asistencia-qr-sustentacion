/**
 * Carga datos de la API para una «clave» (filtros, página…). Cancela la
 * petición anterior al cambiar la clave. `cargando` se deriva de la clave, sin
 * actualizar el estado de forma síncrona dentro del efecto.
 *
 * Con `refrescarCadaMs` (W21) vuelve a pedir los datos cada cierto tiempo **en silencio**: sin
 * pasar por «cargando», sin mostrar errores y solo con la pestaña a la vista y con red. Sirve
 * para bandejas y contadores que cambian por lo que hacen otras personas. Son consultas: el
 * servidor no las cuenta como actividad humana, así que no alargan la sesión (RF-ACC-05).
 */
import { useCallback, useEffect, useRef, useState } from 'react'

import { guardarCifra, leerCifra } from '../lib/cifrasRecordadas'
import { ErrorApi } from '../services/api'

/** Cada cuánto se actualizan solas las bandejas, Inicio y los contadores del menú. */
export const REFRESCO_AUTOMATICO_MS = 60_000

/** `de`: la clave (sin la versión de recarga) para la que se cargaron los datos. */
type Resultado<T> = { clave: string; de: string; datos: T | null; error: string | null }
type Opciones = {
  refrescarCadaMs?: number
  /**
   * Llave (con la cuenta) para recordar el último resultado en esta pestaña y mostrarlo al
   * recargar mientras llega el nuevo. Solo para cifras sin datos personales (Inicio).
   */
  recordar?: string
  /**
   * No entregar los datos de OTRA clave mientras llegan los de la actual ni si su carga falla.
   * Para pantallas donde se actúa sobre lo que se ve (cerrar el mes o el día, registrar a mano,
   * la ficha de otra persona): con los datos del filtro anterior a la vista se podía confirmar
   * una lista y enviar otro alcance (revisión del 12-12-2026). Recargar la misma clave sí
   * conserva lo que había.
   */
  soloDeEstaClave?: boolean
}

export function useConsulta<T>(
  clave: string,
  cargar: (senal: AbortSignal) => Promise<T>,
  opciones: Opciones = {},
) {
  const { refrescarCadaMs, recordar, soloDeEstaClave } = opciones
  const llave = recordar ? `${recordar}|${clave}` : null
  const [version, setVersion] = useState(0)
  const claveCompleta = `${clave}#${version}`
  const [resultado, setResultado] = useState<Resultado<T>>({
    clave: '',
    de: '',
    datos: null,
    error: null,
  })
  // `cargar` cambia en cada render; el refresco usa siempre la última.
  const cargarActual = useRef(cargar)
  useEffect(() => {
    cargarActual.current = cargar
  })

  useEffect(() => {
    const controlador = new AbortController()
    cargar(controlador.signal).then(
      (datos) => {
        if (llave) guardarCifra(llave, datos)
        setResultado({ clave: claveCompleta, de: clave, datos, error: null })
      },
      (error: unknown) => {
        if (error instanceof ErrorApi && error.tipo === 'cancelado') {
          return
        }
        setResultado((previo) => ({
          clave: claveCompleta,
          de: previo.de,
          datos: previo.datos,
          error: error instanceof ErrorApi ? error.message : 'No se pudo cargar la información.',
        }))
      },
    )
    return () => controlador.abort()
    // `cargar` cambia en cada render; la clave describe todo lo que la consulta usa.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [claveCompleta])

  useEffect(() => {
    if (!refrescarCadaMs) return
    let controlador: AbortController | null = null
    let ultimo = Date.now()
    const refrescar = () => {
      if (document.visibilityState !== 'visible' || navigator.onLine === false) return
      ultimo = Date.now()
      controlador?.abort()
      controlador = new AbortController()
      cargarActual.current(controlador.signal).then(
        // Solo si la primera carga de esta clave ya terminó: nunca se adelanta a ella.
        (datos) =>
          setResultado((previo) => {
            if (previo.clave !== claveCompleta) return previo
            if (llave) guardarCifra(llave, datos)
            return { clave: claveCompleta, de: clave, datos, error: null }
          }),
        // Un fallo del refresco no se muestra: quedan los datos que ya había.
        () => undefined,
      )
    }
    const intervalo = window.setInterval(refrescar, refrescarCadaMs)
    // Al volver a la pestaña después de un rato, no se espera al siguiente turno.
    const alVolver = () => {
      if (document.visibilityState === 'visible' && Date.now() - ultimo >= refrescarCadaMs) {
        refrescar()
      }
    }
    document.addEventListener('visibilitychange', alVolver)
    return () => {
      window.clearInterval(intervalo)
      document.removeEventListener('visibilitychange', alVolver)
      controlador?.abort()
    }
    // `llave` sale de la clave y de `recordar`, fijo para una cuenta.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [claveCompleta, refrescarCadaMs])

  const recargar = useCallback(() => setVersion((v) => v + 1), [])

  const deOtraClave = resultado.datos !== null && resultado.de !== clave
  return {
    // Mientras carga, lo último que hubo (de esta clave en esta pestaña, si se pidió recordar).
    datos:
      soloDeEstaClave && deOtraClave
        ? null
        : (resultado.datos ?? (llave ? leerCifra<T>(llave) : null)),
    error: resultado.clave === claveCompleta ? resultado.error : null,
    cargando: resultado.clave !== claveCompleta,
    recargar,
  }
}
