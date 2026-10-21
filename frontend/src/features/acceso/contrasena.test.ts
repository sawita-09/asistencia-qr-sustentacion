import { describe, expect, test } from 'vitest'

import {
  datosDelEnlace,
  errorDeVerificacion,
  errorDelEnlace,
  validarContrasenaNueva,
} from './contrasena'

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

describe('datosDelEnlace (D03: sin sesión en la URL)', () => {
  const CODIGO = 'pkce_0123456789abcdef0123456789abcdef'

  test('lee el código de un solo uso del tipo esperado', () => {
    expect(datosDelEnlace(`?token_hash=${CODIGO}&type=invite`, 'invite')).toEqual({
      tokenHash: CODIGO,
      tipo: 'invite',
    })
  })

  test('rechaza otro tipo, un código con forma rara o la falta de código', () => {
    expect(datosDelEnlace(`?token_hash=${CODIGO}&type=recovery`, 'invite')).toBeNull()
    expect(datosDelEnlace('?token_hash=<script>&type=invite', 'invite')).toBeNull()
    expect(datosDelEnlace('?token_hash=corto&type=invite', 'invite')).toBeNull()
    expect(datosDelEnlace('', 'recovery')).toBeNull()
  })

  test('el código vencido o usado tiene su propio mensaje', () => {
    expect(errorDeVerificacion({ code: 'otp_expired' })).toBe(
      'El enlace venció o ya se usó. Solicita uno nuevo.',
    )
    expect(errorDeVerificacion(null)).toBe('El enlace no es válido. Solicita uno nuevo.')
  })
})
