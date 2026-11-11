/**
 * Validación previa de la contraseña (la autoridad es Supabase Auth: mínimo 8
 * caracteres con letras y números, según supabase/config.toml).
 */
export function validarContrasenaNueva(contrasena: string, confirmacion: string): string | null {
  if (contrasena.length < 8) {
    return 'La contraseña debe tener al menos 8 caracteres.'
  }
  if (!/[A-Za-zÁÉÍÓÚÜÑáéíóúüñ]/.test(contrasena) || !/\d/.test(contrasena)) {
    return 'La contraseña debe incluir letras y números.'
  }
  if (contrasena !== confirmacion) {
    return 'Las contraseñas no coinciden.'
  }
  return null
}

/** Error que Supabase deja en el fragmento de la URL cuando el enlace venció o ya se usó. */
export function errorDelEnlace(fragmento: string): string | null {
  const parametros = new URLSearchParams(fragmento.replace(/^#/, ''))
  const codigo = parametros.get('error_code')
  if (!parametros.get('error') && !codigo) {
    return null
  }
  if (codigo === 'otp_expired') {
    return 'El enlace venció o ya se usó. Solicita uno nuevo.'
  }
  return 'El enlace no es válido. Solicita uno nuevo.'
}

export type TipoEnlace = 'invite' | 'recovery' | 'email_change'

/**
 * Código de un solo uso que traen los enlaces de invitación y recuperación
 * (`?token_hash=…&type=…`, plantillas de supabase/templates). No es una sesión:
 * la página lo canjea con Auth y lo borra de la URL (Base §11.2, D03).
 */
export function datosDelEnlace(
  busqueda: string,
  esperado: TipoEnlace,
): { tokenHash: string; tipo: TipoEnlace } | null {
  const parametros = new URLSearchParams(busqueda)
  const tokenHash = parametros.get('token_hash') ?? ''
  const tipo = parametros.get('type')
  if (tipo !== esperado || !/^[A-Za-z0-9_-]{16,200}$/.test(tokenHash)) {
    return null
  }
  return { tokenHash, tipo }
}

/** Mensaje para un código que Auth no aceptó. */
export function errorDeVerificacion(error: { code?: string } | null): string {
  return error?.code === 'otp_expired'
    ? 'El enlace venció o ya se usó. Solicita uno nuevo.'
    : 'El enlace no es válido. Solicita uno nuevo.'
}
