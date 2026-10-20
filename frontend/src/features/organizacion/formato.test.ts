import { describe, expect, test } from 'vitest'

import { fechaLegible, horaCorta } from './formato'

describe('formato', () => {
  test('una fecha de calendario no cambia de día por la zona horaria', () => {
    expect(fechaLegible('2026-03-16')).toMatch(/16/)
    expect(fechaLegible('2026-12-18')).toMatch(/18/)
    expect(fechaLegible('texto')).toBe('texto')
  })

  test('la hora se muestra sin segundos', () => {
    expect(horaCorta('07:30:00')).toBe('07:30')
    expect(horaCorta(null)).toBe('—')
  })
})
