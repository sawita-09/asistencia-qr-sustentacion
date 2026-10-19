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
    // Los enlaces de invitación y recuperación traen la sesión en la URL.
    detectSessionInUrl: true,
    flowType: 'implicit',
  },
})
