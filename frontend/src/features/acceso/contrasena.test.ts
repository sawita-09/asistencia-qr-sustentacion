import { describe, expect, test } from 'vitest'

import { errorDelEnlace, validarContrasenaNueva } from './contrasena'

describe('validarContrasenaNueva', () => {
  test('exige al menos 8 caracteres', () => {
    expect(validarContrasenaNueva('abc123', 'abc123')).toMatch(/8 caracteres/)
  })

  test('exige letras y números', () => {
    expect(validarContrasenaNueva('solamenteletras', 'solamenteletras')).toMatch(/letras y números/)
    expect(validarContrasenaNueva('12345678', '12345678')).toMatch(/letras y números/)
  })

  test('exige que coincidan', () => {
    expect(validarContrasenaNueva('clave1234', 'clave1235')).toMatch(/no coinciden/)
  })

  test('acepta una contraseña válida', () => {
    expect(validarContrasenaNueva('Añoescolar2026', 'Añoescolar2026')).toBeNull()
  })
})

describe('errorDelEnlace', () => {
  test('sin error en el enlace', () => {
    expect(errorDelEnlace('#access_token=x&type=invite')).toBeNull()
  })

  test('enlace vencido', () => {
    expect(errorDelEnlace('#error=access_denied&error_code=otp_expired')).toMatch(/venció/)
  })

  test('otro error del enlace', () => {
    expect(errorDelEnlace('#error=server_error')).toMatch(/no es válido/)
  })
})
