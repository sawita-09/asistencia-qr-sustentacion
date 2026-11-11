import { describe, expect, it } from 'vitest'

import { diasHabilesEntre, validarRango } from './rangoDias'

describe('rango de días sin clases (N-212)', () => {
  it('cuenta solo de lunes a viernes, ambas fechas incluidas', () => {
    // Lunes 16 a domingo 22 de noviembre de 2026.
    expect(diasHabilesEntre('2026-11-16', '2026-11-22')).toEqual([
      '2026-11-16',
      '2026-11-17',
      '2026-11-18',
      '2026-11-19',
      '2026-11-20',
    ])
    expect(diasHabilesEntre('2026-11-20', '2026-11-23')).toEqual(['2026-11-20', '2026-11-23'])
    expect(diasHabilesEntre('2026-11-18', '2026-11-18')).toEqual(['2026-11-18'])
  })

  it('valida como el servidor', () => {
    expect(validarRango('2026-11-16', '2026-11-20')).toBeNull()
    expect(validarRango('2026-11-16', '')).toBe('Indica las fechas «Desde» y «Hasta».')
    expect(validarRango('2026-11-20', '2026-11-16')).toBe(
      'La fecha «Hasta» no puede ser anterior a «Desde».',
    )
    expect(validarRango('2026-10-01', '2026-10-31')).toBeNull()
    expect(validarRango('2026-10-01', '2026-11-01')).toBe(
      'Se pueden marcar hasta 31 días seguidos de una vez.',
    )
    expect(validarRango('2026-11-21', '2026-11-22')).toBe(
      'Entre esas fechas no hay ningún día de lunes a viernes.',
    )
  })
})
