/**
 * Manejador de la Edge Function «despacho-avisos» (E3, F11e; Base §9.6, N-08, N-160).
 *
 * La despierta `pg_cron` (app.despacho_avisos_cron) con un token compartido guardado en
 * Vault y en el secreto DESPACHO_TOKEN. No usa el JWT de Supabase (verify_jwt = false):
 * solo acepta ese token. Secretos (docs/operacion/web-push.md):
 *   DESPACHO_TOKEN, VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT (mailto:, N-165) y,
 *   si el proyecto ya no tiene la clave antigua de service_role, CLAVE_SECRETA (sb_secret_…).
 */
import { type Dependencias, despachar } from './despacho.ts'
import { crearRpc } from './rpc.ts'
import { crearEnvio } from './webpush.ts'

export interface Configuracion {
  token: string
  supabaseUrl: string
  clave: string
  vapidPublica: string
  vapidPrivada: string
  vapidContacto: string
}

export function leerConfiguracion(env: (nombre: string) => string | undefined): Configuracion | null {
  const config = {
    token: env('DESPACHO_TOKEN') ?? '',
    supabaseUrl: env('SUPABASE_URL') ?? '',
    clave: env('CLAVE_SECRETA') || env('SUPABASE_SERVICE_ROLE_KEY') || '',
    vapidPublica: env('VAPID_PUBLIC_KEY') ?? '',
    vapidPrivada: env('VAPID_PRIVATE_KEY') ?? '',
    vapidContacto: env('VAPID_SUBJECT') ?? '',
  }
  const completa = Object.values(config).every((v) => v.trim() !== '') && config.vapidContacto.startsWith('mailto:')
  return completa ? config : null
}

/** Comparación en tiempo constante (no revela cuántos caracteres coinciden). */
export function mismoToken(recibido: string, esperado: string): boolean {
  const a = new TextEncoder().encode(recibido)
  const b = new TextEncoder().encode(esperado)
  let diferencia = a.length ^ b.length
  for (let i = 0; i < b.length; i++) diferencia |= (a[i] ?? 0) ^ b[i]
  return diferencia === 0
}

function json(estado: number, cuerpo: unknown): Response {
  return new Response(JSON.stringify(cuerpo), { status: estado, headers: { 'Content-Type': 'application/json' } })
}

export function crearManejador(
  config: Configuracion | null,
  dependencias: (config: Configuracion) => Dependencias,
): (pedido: Request) => Promise<Response> {
  return async (pedido) => {
    if (pedido.method !== 'POST') return json(405, { error: 'metodo_no_permitido' })
    if (!config) {
      // Sin configuración no se reclama nada: las entregas esperan intactas.
      console.error('despacho-avisos: configuración incompleta')
      return json(503, { error: 'configuracion_incompleta' })
    }
    const portador = pedido.headers.get('Authorization')?.replace(/^Bearer /, '') ?? ''
    if (!mismoToken(portador, config.token)) return json(401, { error: 'no_autorizado' })
    try {
      const resumen = await despachar(dependencias(config))
      // Solo conteos: ni destinos ni nombres en los registros.
      console.log(`despacho-avisos: ${JSON.stringify(resumen)}`)
      return json(200, resumen)
    } catch (error) {
      console.error(`despacho-avisos: falló el reclamo (${error instanceof Error ? error.message : 'error'})`)
      return json(502, { error: 'reclamo_fallido' })
    }
  }
}

export function dependenciasReales(config: Configuracion): Dependencias {
  const rpc = crearRpc(config.supabaseUrl, config.clave)
  return {
    reclamar: rpc.reclamar,
    registrar: rpc.registrar,
    enviar: crearEnvio({ publica: config.vapidPublica, privada: config.vapidPrivada, contacto: config.vapidContacto }),
    ahora: () => Date.now(),
  }
}
