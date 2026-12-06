import { describe, expect, test } from 'vitest'

import { fechaEnPalabras } from './fechaEnPalabras'

describe('fecha en palabras (bloque B, 05-12-2026)', () => {
  test('escribe el día completo, sin correrse por la zona horaria', () => {
    expect(fechaEnPalabras('2026-12-05')).toBe('Sábado, 5 de diciembre de 2026')
    expect(fechaEnPalabras('2026-03-01')).toBe('Domingo, 1 de marzo de 2026')
  })

  test('nada si la fecha está incompleta o no existe', () => {
    expect(fechaEnPalabras('')).toBeNull()
    expect(fechaEnPalabras('2026-12')).toBeNull()
    expect(fechaEnPalabras('2026-02-31')).toBeNull()
    expect(fechaEnPalabras(undefined)).toBeNull()
  })
})
