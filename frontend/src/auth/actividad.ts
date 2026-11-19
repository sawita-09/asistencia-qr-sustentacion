/**
 * Actividad humana e inactividad (RF-ACC-05).
 *
 * El servidor es la autoridad: rechaza la sesión tras su plazo sin actividad
 * humana (8 horas para el personal, 7 días para una cuenta solo de familia; lo
 * informa en `inactividad_segundos`, N-143 y N-167). Aquí solo se avisa al servidor de la actividad (como máximo una vez
 * por minuto) y se cierra la sesión local cuando ya venció, para no esperar a
 * la siguiente petición. Las consultas automáticas no cuentan como actividad.
 *
 * La última actividad se comparte entre pestañas del mismo navegador
 * (localStorage): la sesión de Auth es una sola, así que una pestaña sin uso no
 * debe cerrar la que otra persona sigue usando en otra pestaña. Al iniciar, se
 * parte del vencimiento confirmado por el servidor (`sesion_vence_en`), no de
 * cero: al recargar, la interfaz no sobrevive al plazo del servidor.
 */
import { useEffect, useRef } from 'react'

export const INTERVALO_ENVIO_MS = 60_000
export const INACTIVIDAD_MAXIMA_MS = 60 * 60_000
export const CLAVE_ACTIVIDAD_COMPARTIDA = 'asistencia.ultima_actividad'
const INTERVALO_REVISION_MS = 30_000
const INTERVALO_ESCRITURA_MS = 1_000
const EVENTOS_HUMANOS = ['pointerdown', 'keydown'] as const

export function debeEnviarActividad(ultimoEnvio: number | null, ahora: number): boolean {
  return ultimoEnvio === null || ahora - ultimoEnvio >= INTERVALO_ENVIO_MS
}

export function vencidaPorInactividad(
  ultimaActividad: number,
  ahora: number,
  plazoMs: number = INACTIVIDAD_MAXIMA_MS,
): boolean {
  return ahora - ultimaActividad > plazoMs
}

/**
 * Última actividad con la que arranca el reloj local: la más reciente entre la
 * confirmada por el servidor (vencimiento − plazo) y la compartida por otras
 * pestañas, sin superar el momento actual. Sin ninguna de las dos, ahora.
 */
export function inicioDeActividad(
  venceEn: string | null | undefined,
  compartida: number | null,
  ahora: number,
  plazoMs: number = INACTIVIDAD_MAXIMA_MS,
): number {
  const candidatos: number[] = []
  if (venceEn) {
    const servidor = Date.parse(venceEn) - plazoMs
    if (Number.isFinite(servidor)) candidatos.push(servidor)
  }
  if (compartida !== null && Number.isFinite(compartida)) candidatos.push(compartida)
  if (candidatos.length === 0) return ahora
  return Math.min(Math.max(...candidatos), ahora)
}

/** Última actividad humana registrada por cualquier pestaña de este navegador. */
export function leerActividadCompartida(): number | null {
  try {
    const valor = window.localStorage.getItem(CLAVE_ACTIVIDAD_COMPARTIDA)
    const numero = valor === null ? NaN : Number(valor)
    return Number.isFinite(numero) ? numero : null
  } catch {
    return null
  }
}

function escribirCompartida(momento: number) {
  try {
    window.localStorage.setItem(CLAVE_ACTIVIDAD_COMPARTIDA, String(momento))
  } catch {
    // Sin almacenamiento compartido (modo privado estricto): cada pestaña va sola.
  }
}

/** Al cerrar la sesión: la siguiente persona empieza de cero. */
export function limpiarActividadCompartida() {
  try {
    window.localStorage.removeItem(CLAVE_ACTIVIDAD_COMPARTIDA)
  } catch {
    // Nada que limpiar.
  }
}

type Opciones = {
  activo: boolean
  /** Vencimiento confirmado por el servidor (ISO 8601) al cargar la sesión. */
  venceEn?: string | null
  /** Plazo de inactividad que informa el servidor; sin él, una hora (N-167). */
  plazoMs?: number
  enviarActividad: () => Promise<unknown>
  alVencer: () => void
  ahora?: () => number
}

export function useActividadHumana({
  activo,
  venceEn = null,
  plazoMs = INACTIVIDAD_MAXIMA_MS,
  enviarActividad,
  alVencer,
  ahora = Date.now,
}: Opciones) {
  const referencias = useRef({ enviarActividad, alVencer, ahora, venceEn, plazoMs })
  useEffect(() => {
    referencias.current = { enviarActividad, alVencer, ahora, venceEn, plazoMs }
  })

  useEffect(() => {
    if (!activo) {
      return
    }
    const inicio = referencias.current.ahora()
    let ultimaActividad = inicioDeActividad(
      referencias.current.venceEn,
      leerActividadCompartida(),
      inicio,
      referencias.current.plazoMs,
    )
    // Ingresar ya cuenta como actividad en el servidor: el primer aviso puede esperar un minuto.
    let ultimoEnvio: number | null = inicio
    let ultimaEscritura: number | null = null

    const alActuar = () => {
      const momento = referencias.current.ahora()
      ultimaActividad = momento
      if (ultimaEscritura === null || momento - ultimaEscritura >= INTERVALO_ESCRITURA_MS) {
        ultimaEscritura = momento
        escribirCompartida(momento)
      }
      if (debeEnviarActividad(ultimoEnvio, momento)) {
        ultimoEnvio = momento
        // Los errores de sesión los gestiona el cliente de la API; los de red se ignoran.
        referencias.current.enviarActividad().catch(() => {})
      }
    }

    const alCambiarOtraPestana = (evento: StorageEvent) => {
      if (evento.key !== CLAVE_ACTIVIDAD_COMPARTIDA || evento.newValue === null) return
      const momento = Number(evento.newValue)
      if (Number.isFinite(momento) && momento > ultimaActividad) {
        ultimaActividad = Math.min(momento, referencias.current.ahora())
      }
    }

    const revisar = () => {
      const { ahora: reloj, plazoMs: plazo } = referencias.current
      if (vencidaPorInactividad(ultimaActividad, reloj(), plazo)) {
        referencias.current.alVencer()
      }
    }

    // Al volver a una pestaña (o despertar el equipo) se revisa de inmediato.
    const alCambiarVisibilidad = () => {
      if (document.visibilityState === 'visible') revisar()
    }

    for (const evento of EVENTOS_HUMANOS) {
      window.addEventListener(evento, alActuar, { capture: true, passive: true })
    }
    window.addEventListener('storage', alCambiarOtraPestana)
    document.addEventListener('visibilitychange', alCambiarVisibilidad)
    const intervalo = window.setInterval(revisar, INTERVALO_REVISION_MS)
    revisar()

    return () => {
      for (const evento of EVENTOS_HUMANOS) {
        window.removeEventListener(evento, alActuar, { capture: true })
      }
      window.removeEventListener('storage', alCambiarOtraPestana)
      document.removeEventListener('visibilitychange', alCambiarVisibilidad)
      window.clearInterval(intervalo)
    }
  }, [activo])
}

/** Plazo de inactividad para mostrarlo: «una hora», «7 días» (N-143, N-167). */
export function plazoSesionLegible(segundos?: number): string {
  if (!segundos || segundos <= 0) return 'una hora'
  if (segundos % 86_400 === 0) {
    const dias = segundos / 86_400
    return dias === 1 ? 'un día' : `${dias} días`
  }
  if (segundos % 3_600 === 0) {
    const horas = segundos / 3_600
    return horas === 1 ? 'una hora' : `${horas} horas`
  }
  return `${Math.round(segundos / 60)} minutos`
}
