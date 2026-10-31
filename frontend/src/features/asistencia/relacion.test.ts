import { describe, expect, test } from 'vitest'

import { textoIngreso } from './relacion'

describe('textos de la relación diaria', () => {
  test('el ingreso dice su origen y si se registró sin conexión (N-196)', () => {
    expect(textoIngreso({ hora: '07:20:00', origen: 'QR' })).toBe('07:20 (QR)')
    expect(textoIngreso({ hora: '07:20:00', origen: 'QR', diferido: true })).toBe(
      '07:20 (QR, sin conexión)',
    )
    expect(textoIngreso({ hora: null, origen: 'MANUAL' })).toBe('sin hora (manual)')
  })
})
