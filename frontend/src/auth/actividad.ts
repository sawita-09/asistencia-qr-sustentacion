/**
 * Actividad humana e inactividad (RF-ACC-05).
 *
 * El servidor es la autoridad: rechaza la sesión tras 1 hora sin actividad
 * humana. Aquí solo se avisa al servidor de la actividad (como máximo una vez
 * por minuto) y se cierra la sesión local cuando ya venció, para no esperar a
 * la siguiente petición. Las consultas automáticas no cuentan como actividad.
 */
import { useEffect, useRef } from 'react'

export const INTERVALO_ENVIO_MS = 60_000
export const INACTIVIDAD_MAXIMA_MS = 60 * 60_000
const INTERVALO_REVISION_MS = 30_000
const EVENTOS_HUMANOS = ['pointerdown', 'keydown'] as const

export function debeEnviarActividad(ultimoEnvio: number | null, ahora: number): boolean {
  return ultimoEnvio === null || ahora - ultimoEnvio >= INTERVALO_ENVIO_MS
}

export function vencidaPorInactividad(ultimaActividad: number, ahora: number): boolean {
  return ahora - ultimaActividad > INACTIVIDAD_MAXIMA_MS
}

type Opciones = {
  activo: boolean
  enviarActividad: () => Promise<unknown>
  alVencer: () => void
  ahora?: () => number
}

export function useActividadHumana({
  activo,
  enviarActividad,
  alVencer,
  ahora = Date.now,
}: Opciones) {
  const referencias = useRef({ enviarActividad, alVencer, ahora })
  useEffect(() => {
    referencias.current = { enviarActividad, alVencer, ahora }
  })

  useEffect(() => {
    if (!activo) {
      return
    }
    // Ingresar ya cuenta como actividad: el primer aviso puede esperar un minuto.
    let ultimaActividad = referencias.current.ahora()
    let ultimoEnvio: number | null = ultimaActividad

    const alActuar = () => {
      const momento = referencias.current.ahora()
      ultimaActividad = momento
      if (debeEnviarActividad(ultimoEnvio, momento)) {
        ultimoEnvio = momento
        // Los errores de sesión los gestiona el cliente de la API; los de red se ignoran.
        referencias.current.enviarActividad().catch(() => {})
      }
    }

    const revisar = () => {
      if (vencidaPorInactividad(ultimaActividad, referencias.current.ahora())) {
        referencias.current.alVencer()
      }
    }

    for (const evento of EVENTOS_HUMANOS) {
      window.addEventListener(evento, alActuar, { capture: true, passive: true })
    }
    const intervalo = window.setInterval(revisar, INTERVALO_REVISION_MS)

    return () => {
      for (const evento of EVENTOS_HUMANOS) {
        window.removeEventListener(evento, alActuar, { capture: true })
      }
      window.clearInterval(intervalo)
    }
  }, [activo])
}
