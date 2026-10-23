/**
 * Reenvío de `/api/*` del sitio al backend (Base §12.1: mismo origen, sin CORS).
 * Lo usa la función de Cloudflare Pages `functions/api/[[ruta]].ts`; aquí está la
 * lógica pura para probarla sin Cloudflare.
 */

type Enviar = (destino: string, opciones: RequestInit) => Promise<Response>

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
): Promise<Response> {
  if (!backendUrl) {
    return errorJson(
      503,
      'configuracion_incompleta',
      'El sitio no tiene configurada la dirección de la API.',
    )
  }
  const origen = new URL(solicitud.url)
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
  const conCuerpo = solicitud.method !== 'GET' && solicitud.method !== 'HEAD'
  try {
    return await enviar(destino.toString(), {
      method: solicitud.method,
      headers: cabeceras,
      body: conCuerpo ? await solicitud.arrayBuffer() : undefined,
      redirect: 'manual',
    })
  } catch {
    // La API no respondió (por ejemplo, dormida y sin despertar a tiempo). Un comando
    // pudo haberse confirmado: la interfaz lo trata como resultado incierto.
    return errorJson(
      502,
      'api_no_disponible',
      'La API no respondió. Intenta nuevamente en un momento.',
    )
  }
}
