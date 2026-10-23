/**
 * Configuración pública del frontend. Todo lo que está aquí es visible en el
 * navegador: solo la URL de Supabase y su clave PUBLICABLE (nunca la secreta).
 */
function obligatoria(nombre: string, valor: string | undefined): string {
  if (!valor) {
    throw new Error(`Falta la variable de entorno ${nombre} (ver frontend/.env.example).`)
  }
  return valor
}

export const config = {
  supabaseUrl: obligatoria('VITE_SUPABASE_URL', import.meta.env.VITE_SUPABASE_URL),
  supabaseClavePublica: obligatoria(
    'VITE_SUPABASE_PUBLISHABLE_KEY',
    import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY,
  ),
  // Mismo origen: en desarrollo, Vite reenvía /api al backend; en producción, el hosting.
  apiUrl: import.meta.env.VITE_API_URL || '/api/v1',
  // Clave PÚBLICA del widget de Turnstile (registro de familias, N-101). Sin ella no se
  // muestra el CAPTCHA y el servidor, salvo en pruebas, rechaza el registro.
  turnstileSiteKey: import.meta.env.VITE_TURNSTILE_SITE_KEY || '',
} as const
