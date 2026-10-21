import { describe, expect, test } from 'vitest'

import { esCorreoValido } from './validaciones'

describe('esCorreoValido', () => {
  test.each(['nombre@dominio.com', 'auxiliar.ana@colegio.edu.pe', '  con.espacios@prueba.pe  '])(
    'acepta %s',
    (correo) => {
      expect(esCorreoValido(correo)).toBe(true)
    },
  )

  test.each([
    'akjkdsd',
    'sin-arroba.com',
    'nombre@',
    '@dominio.com',
    'nombre@dominio',
    'dos @espacios.com',
  ])('rechaza %s', (correo) => {
    expect(esCorreoValido(correo)).toBe(false)
  })

  test('rechaza correos demasiado largos', () => {
    expect(esCorreoValido(`${'a'.repeat(250)}@b.pe`)).toBe(false)
  })
})
