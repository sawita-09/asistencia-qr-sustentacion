import { describe, expect, test } from 'vitest'

import { fechaLegible, horaCorta, hoyIso } from './formato'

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

  test('hoy se calcula en Lima: a las 20:00 de Lima (01:00 UTC del día siguiente) sigue siendo hoy', () => {
    expect(hoyIso(new Date('2026-10-21T01:00:00Z'))).toBe('2026-10-20')
    expect(hoyIso(new Date('2026-10-21T05:00:00Z'))).toBe('2026-10-21')
  })
})
