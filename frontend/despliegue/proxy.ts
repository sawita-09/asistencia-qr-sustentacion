/**
 * Reenvío de `/api/*` del sitio al backend (Base §12.1: mismo origen, sin CORS).
 * Lo usa la función de Cloudflare Pages `functions/api/[[ruta]].ts`; aquí está la
 * lógica pura para probarla sin Cloudflare.
 */

type Enviar = (destino: string, opciones: RequestInit) => Promise<Response>
type Esperar = (ms: number) => Promise<void>

const esperarDeVerdad: Esperar = (ms) => new Promise((resolver) => setTimeout(resolver, ms))
/** Intentos ante un desafío de Cloudflare (ver `esDesafio`) y espera base entre ellos. */
const INTENTOS = 3
const ESPERA_MS = 400

/**
 * Render protege su dominio con Cloudflare y, a veces, responde a la llamada de la función
 * de Pages con un desafío («Just a moment…», estado 429 o 403 y `cf-mitigated: challenge`)
 * en lugar de pasarla a la API (visto el 04 y el 05-11-2026). Un `fetch` del navegador no
 * puede resolverlo, así que se reintenta; la petición nunca llegó a la API, de modo que
 * repetirla no duplica nada (y los comandos llevan `operation_id`, ADR-07).
 */
function esDesafio(respuesta: Response): boolean {
  return respuesta.headers.get('cf-mitigated') === 'challenge'
}

/**
 * Render Free responde «429 Too Many Requests» (`x-render-routing: hibernate-rate-limited`) a
 * las primeras llamadas que despiertan un servicio dormido cuando vienen de una IP compartida,
 * como las de la función de Pages (visto el 06-11-2026). Tampoco llegó a la API: se reintenta
 * y, si sigue así, se responde en el formato de la API diciendo que está despertando.
 */
function esApiHibernada(respuesta: Response): boolean {
  return (
    respuesta.status === 429 &&
    (respuesta.headers.get('x-render-routing') ?? '').includes('hibernate')
  )
}

/** Dirección del sitio que lleva el navegador a la API para despertarla (N-221). */
export const RUTA_INICIAR_SISTEMA = '/api/v1/iniciar-sistema'

function errorJson(estado: number, codigo: string, mensaje: string): Response {
  // Mismo formato que la API (backend/app/core/errors.py).
  return new Response(
    JSON.stringify({ error: { codigo, mensaje, request_id: '', detalles: [] } }),
    {
      status: estado,
      headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
    },
  )
}

export async function reenviarAlBackend(
  solicitud: Request,
  backendUrl: string | undefined,
  enviar: Enviar = fetch,
  esperar: Esperar = esperarDeVerdad,
  secretoProxy?: string,
): Promise<Response> {
  if (!backendUrl) {
    return errorJson(
      503,
      'configuracion_incompleta',
      'El sitio no tiene configurada la dirección de la API.',
    )
  }
  const origen = new URL(solicitud.url)
  // N-221: una llamada que pasa por el sitio no despierta la API dormida, pero el navegador
  // de la persona sí. Esta dirección solo redirige a la comprobación de salud de la API.
  if (solicitud.method === 'GET' && origen.pathname === RUTA_INICIAR_SISTEMA) {
    return new Response(null, {
      status: 302,
      headers: {
        Location: new URL('/api/v1/health', backendUrl).toString(),
        'Cache-Control': 'no-store',
      },
    })
  }
  const destino = new URL(origen.pathname + origen.search, backendUrl)
  const cabeceras = new Headers(solicitud.headers)
  // La API no usa cookies: no se reenvían.
  cabeceras.delete('cookie')
  cabeceras.set('X-Forwarded-Host', origen.host)
  // IP del visitante para los límites del registro de familias (N-112). La pone
  // Cloudflare (CF-Connecting-IP); la que mande el navegador se descarta.
  cabeceras.delete('X-Cliente-IP')
  const ip = solicitud.headers.get('CF-Connecting-IP')
  if (ip) cabeceras.set('X-Cliente-IP', ip)
  // P1: el secreto compartido (variable PROXY_SECRETO de Pages y de Render) prueba a la API
  // que la IP la puso el sitio. El que mande el navegador se descarta siempre.
  cabeceras.delete('X-Proxy-Secreto')
  if (secretoProxy) cabeceras.set('X-Proxy-Secreto', secretoProxy)
  const conCuerpo = solicitud.method !== 'GET' && solicitud.method !== 'HEAD'
  const cuerpo = conCuerpo ? await solicitud.arrayBuffer() : undefined
  let hibernada = false
  try {
    for (let intento = 1; ; intento++) {
      const respuesta = await enviar(destino.toString(), {
        method: solicitud.method,
        headers: cabeceras,
        body: cuerpo,
        redirect: 'manual',
      })
      hibernada = esApiHibernada(respuesta)
      if (!hibernada && !esDesafio(respuesta)) return respuesta
      if (intento >= INTENTOS) break
      await esperar(ESPERA_MS * intento)
    }
  } catch {
    // La API no respondió (por ejemplo, dormida y sin despertar a tiempo). Un comando
    // pudo haberse confirmado: la interfaz lo trata como resultado incierto.
    return errorJson(
      502,
      'api_no_disponible',
      'La API no respondió. Intenta nuevamente en un momento.',
    )
  }
  // Solo desafíos o hibernación: nunca se devuelve la página de Cloudflare ni el texto de Render.
  return errorJson(
    502,
    'api_no_disponible',
    hibernada
      ? 'La API está despertando (plan gratuito): vuelve a intentar en medio minuto.'
      : 'La API no respondió (protección del proveedor). Intenta nuevamente en un momento.',
  )
}
