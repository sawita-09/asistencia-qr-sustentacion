/**
 * Único punto de acceso a la API del sistema (FastAPI).
 *
 * - Envía el token de la sesión de Supabase como `Authorization: Bearer`.
 * - Normaliza todos los errores en `ErrorApi` con el mensaje público del backend.
 * - Si el backend indica que la sesión ya no es válida, avisa una sola vez para
 *   cerrar la sesión local.
 * - NUNCA reintenta solo una escritura: los comandos llevan `operation_id` y la
 *   pantalla decide (ver `consultarOperacion`).
 */
import { avisarApiDormida } from '../lib/arranque'
import { config } from '../lib/config'
import { CanceladoError, conPlazo, PlazoVencidoError } from '../lib/plazo'

export type TipoErrorApi = 'http' | 'red' | 'plazo' | 'cancelado'

export class ErrorApi extends Error {
  readonly tipo: TipoErrorApi
  readonly estado: number | null
  readonly codigo: string
  readonly requestId: string | null
  readonly detalles: { campo: string; mensaje: string }[]

  constructor(opciones: {
    tipo: TipoErrorApi
    estado?: number | null
    codigo: string
    mensaje: string
    requestId?: string | null
    detalles?: { campo: string; mensaje: string }[]
  }) {
    super(opciones.mensaje)
    this.name = 'ErrorApi'
    this.tipo = opciones.tipo
    this.estado = opciones.estado ?? null
    this.codigo = opciones.codigo
    this.requestId = opciones.requestId ?? null
    this.detalles = opciones.detalles ?? []
  }

  /** Un comando con este error pudo haberse confirmado: hay que consultar su resultado. */
  get resultadoIncierto(): boolean {
    if (CODIGOS_RECHAZO_DEFINITIVO.has(this.codigo)) {
      return false
    }
    return this.tipo === 'red' || this.tipo === 'plazo' || (this.estado ?? 0) >= 500
  }
}

/**
 * Códigos 5xx con los que el backend garantiza que no se guardó nada: Auth
 * rechazó la invitación antes de crear el usuario, o el servidor no tiene una
 * clave válida para administrar cuentas y ni siquiera lo intentó.
 */
export const CODIGOS_RECHAZO_DEFINITIVO = new Set([
  'invitacion_rechazada',
  'configuracion_incompleta',
])

/** Códigos con los que el backend indica que la sesión local debe cerrarse. */
export const CODIGOS_SESION_TERMINADA = new Set([
  'sesion_requerida',
  'sesion_invalida',
  'sesion_cerrada',
  'sesion_inactiva',
  'cuenta_inactiva',
  'cuenta_no_registrada',
])

type Dependencias = {
  obtenerToken: () => Promise<string | null>
  alTerminarSesion: (error: ErrorApi) => void
  fetch: typeof fetch
}

const dependencias: Dependencias = {
  obtenerToken: async () => null,
  alTerminarSesion: () => {},
  fetch: (...argumentos) => globalThis.fetch(...argumentos),
}

export function configurarApi(cambios: Partial<Dependencias>) {
  Object.assign(dependencias, cambios)
}

type Metodo = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'

type Opciones = {
  cuerpo?: unknown
  /** Formulario multipart (archivos). El navegador pone el Content-Type con su límite. */
  formulario?: FormData
  /** Una lista se envía como parámetro repetido (`?tema=a&tema=b`); `false` no se envía. */
  consulta?: Record<string, string | number | boolean | readonly string[] | undefined | null>
  senal?: AbortSignal
  /** Token explícito (justo después de ingresar, antes de que la sesión quede guardada). */
  token?: string
  plazoMs?: number
}

function construirUrl(ruta: string, consulta?: Opciones['consulta']): string {
  const parametros = new URLSearchParams()
  for (const [clave, valor] of Object.entries(consulta ?? {})) {
    if (Array.isArray(valor)) {
      for (const elemento of valor) {
        if (elemento !== '') parametros.append(clave, elemento)
      }
    } else if (valor !== undefined && valor !== null && valor !== '' && valor !== false) {
      parametros.set(clave, String(valor))
    }
  }
  const texto = parametros.toString()
  return `${config.apiUrl}${ruta}${texto ? `?${texto}` : ''}`
}

async function errorDesdeRespuesta(respuesta: Response): Promise<ErrorApi> {
  let cuerpo: unknown = null
  try {
    cuerpo = await respuesta.json()
  } catch {
    cuerpo = null
  }
  const error =
    cuerpo && typeof cuerpo === 'object' && 'error' in cuerpo
      ? (cuerpo as { error: Record<string, unknown> }).error
      : null

  // N-221: la API dormida no despierta desde el sitio; se avisa para ofrecer «Iniciar el sistema».
  if (error?.codigo === 'api_no_disponible') avisarApiDormida()

  return new ErrorApi({
    tipo: 'http',
    estado: respuesta.status,
    codigo: typeof error?.codigo === 'string' ? error.codigo : 'error_desconocido',
    mensaje:
      typeof error?.mensaje === 'string'
        ? error.mensaje
        : 'No se pudo completar la operación. Intenta nuevamente.',
    requestId:
      typeof error?.request_id === 'string'
        ? error.request_id
        : respuesta.headers.get('X-Request-ID'),
    detalles: Array.isArray(error?.detalles)
      ? (error.detalles as { campo: string; mensaje: string }[])
      : [],
  })
}

export async function solicitar<T>(
  metodo: Metodo,
  ruta: string,
  opciones: Opciones = {},
): Promise<T> {
  const token = opciones.token ?? (await dependencias.obtenerToken())
  const cabeceras: Record<string, string> = { Accept: 'application/json' }
  if (token) {
    cabeceras.Authorization = `Bearer ${token}`
  }
  if (opciones.cuerpo !== undefined && opciones.formulario === undefined) {
    cabeceras['Content-Type'] = 'application/json'
  }

  let respuesta: Response
  try {
    respuesta = await conPlazo(
      async (senal) => {
        const r = await dependencias.fetch(construirUrl(ruta, opciones.consulta), {
          method: metodo,
          headers: cabeceras,
          body:
            opciones.formulario ??
            (opciones.cuerpo === undefined ? undefined : JSON.stringify(opciones.cuerpo)),
          signal: senal,
          credentials: 'omit',
          cache: 'no-store',
        })
        // El cuerpo se lee dentro del plazo.
        const texto = await r.text()
        return new Response(texto || null, { status: r.status, headers: r.headers })
      },
      opciones.senal,
      opciones.plazoMs,
    )
  } catch (error) {
    if (error instanceof PlazoVencidoError) {
      throw new ErrorApi({
        tipo: 'plazo',
        codigo: 'plazo_vencido',
        mensaje: 'El servidor tardó demasiado en responder.',
      })
    }
    if (error instanceof CanceladoError) {
      throw new ErrorApi({
        tipo: 'cancelado',
        codigo: 'cancelado',
        mensaje: 'Solicitud cancelada.',
      })
    }
    throw new ErrorApi({
      tipo: 'red',
      codigo: 'sin_conexion',
      mensaje: 'No hay conexión con el servidor. Revisa la red e intenta nuevamente.',
    })
  }

  if (!respuesta.ok) {
    const error = await errorDesdeRespuesta(respuesta)
    if (respuesta.status === 401 || CODIGOS_SESION_TERMINADA.has(error.codigo)) {
      dependencias.alTerminarSesion(error)
    }
    throw error
  }

  if (respuesta.status === 204) {
    return undefined as T
  }
  return (await respuesta.json()) as T
}

/**
 * Igual que `solicitar`, pero la respuesta es un archivo (PDF). Los errores llegan
 * en JSON y se traducen igual; el nombre sale de Content-Disposition.
 */
export async function descargar(
  metodo: Metodo,
  ruta: string,
  opciones: Opciones = {},
): Promise<{ blob: Blob; nombre: string | null; cabeceras: Headers }> {
  const token = opciones.token ?? (await dependencias.obtenerToken())
  const cabeceras: Record<string, string> = { Accept: 'application/pdf, application/json' }
  if (token) {
    cabeceras.Authorization = `Bearer ${token}`
  }
  if (opciones.cuerpo !== undefined) {
    cabeceras['Content-Type'] = 'application/json'
  }
  let respuesta: Response
  let blob: Blob
  try {
    ;[respuesta, blob] = await conPlazo(
      async (senal) => {
        const r = await dependencias.fetch(construirUrl(ruta, opciones.consulta), {
          method: metodo,
          headers: cabeceras,
          body: opciones.cuerpo === undefined ? undefined : JSON.stringify(opciones.cuerpo),
          signal: senal,
          credentials: 'omit',
          cache: 'no-store',
        })
        return [r, await r.blob()] as const
      },
      opciones.senal,
      opciones.plazoMs ?? 60_000,
    )
  } catch (error) {
    if (error instanceof PlazoVencidoError) {
      throw new ErrorApi({
        tipo: 'plazo',
        codigo: 'plazo_vencido',
        mensaje: 'El servidor tardó demasiado en responder.',
      })
    }
    if (error instanceof CanceladoError) {
      throw new ErrorApi({
        tipo: 'cancelado',
        codigo: 'cancelado',
        mensaje: 'Solicitud cancelada.',
      })
    }
    throw new ErrorApi({
      tipo: 'red',
      codigo: 'sin_conexion',
      mensaje: 'No hay conexión con el servidor. Revisa la red e intenta nuevamente.',
    })
  }
  if (!respuesta.ok) {
    const error = await errorDesdeRespuesta(
      new Response(await blob.text(), { status: respuesta.status, headers: respuesta.headers }),
    )
    if (respuesta.status === 401 || CODIGOS_SESION_TERMINADA.has(error.codigo)) {
      dependencias.alTerminarSesion(error)
    }
    throw error
  }
  const disposicion = respuesta.headers.get('Content-Disposition') ?? ''
  const nombre = /filename="?([^";]+)"?/.exec(disposicion)?.[1] ?? null
  return { blob, nombre, cabeceras: respuesta.headers }
}

/** Identificador único para un intento de comando (se reutiliza al reintentar). */
export function nuevoOperationId(): string {
  return crypto.randomUUID()
}
