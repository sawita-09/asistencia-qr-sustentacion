import { createClient } from '@supabase/supabase-js'

import { config } from './config'

/**
 * Supabase se usa SOLO para autenticación (ingresar, invitación, recuperación).
 * Los datos del sistema se piden a la API (FastAPI) con el token de la sesión.
 */
export const supabase = createClient(config.supabaseUrl, config.supabaseClavePublica, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    // Sin sesión en la URL (Base §11.2, D03): los enlaces de invitación y
    // recuperación traen un código de un solo uso que NuevaContrasenaPage canjea
    // con verifyOtp. PKCE para cualquier otro flujo iniciado en el navegador.
    detectSessionInUrl: false,
    flowType: 'pkce',
  },
})
