/**
 * RPC de despacho con la clave secreta (service_role, N-155), como el backend: una clave
 * nueva (`sb_secret_…`) va solo en `apikey`; una antigua (JWT) también como portador.
 */
import type { Entrega } from './despacho.ts'
import type { Resultado } from './resultado.ts'

export class ErrorRpc extends Error {
  constructor(readonly estado: number, readonly codigo: string | null) {
    super(`RPC respondió ${estado}${codigo ? ` (${codigo})` : ''}`)
    this.name = 'ErrorRpc'
  }
}

export function crearRpc(url: string, clave: string, hacerFetch: typeof fetch = fetch) {
  const cabeceras: Record<string, string> = {
    apikey: clave,
    'Content-Type': 'application/json',
    'Content-Profile': 'api',
    'Accept-Profile': 'api',
  }
  if (!clave.startsWith('sb_')) cabeceras.Authorization = `Bearer ${clave}`

  async function llamar(nombre: string, parametros: Record<string, unknown>): Promise<unknown> {
    const respuesta = await hacerFetch(`${url.replace(/\/$/, '')}/rest/v1/rpc/${nombre}`, {
      method: 'POST',
      headers: cabeceras,
      body: JSON.stringify(parametros),
      signal: AbortSignal.timeout(15_000),
    })
    const cuerpo = await respuesta.json().catch(() => null)
    if (!respuesta.ok) throw new ErrorRpc(respuesta.status, cuerpo?.hint ?? null)
    return cuerpo
  }

  return {
    async reclamar(limite: number): Promise<Entrega[]> {
      const r = (await llamar('outbox_reclamar', { p_limite: limite })) as { entregas: Entrega[] }
      return r.entregas
    },
    async registrar(entregaId: string, intento: number, resultado: Resultado, error: string | null): Promise<void> {
      await llamar('entrega_registrar', {
        p_entrega_id: entregaId,
        p_intento: intento,
        p_resultado: resultado,
        p_error: error,
      })
    },
  }
}
