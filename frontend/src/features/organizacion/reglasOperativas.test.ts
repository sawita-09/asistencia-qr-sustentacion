import { describe, expect, test } from 'vitest'

import { estadoRegla, instanteLima } from './reglasOperativas'

describe('reglas operativas', () => {
  const r = { desde: '2026-10-20T13:00:00Z', hasta: '2026-10-20T15:00:00Z', terminado_en: null }

  test('programada, vigente y terminada según el instante', () => {
    expect(estadoRegla(r, '2026-10-20T12:59:00Z')).toBe('PROGRAMADA')
    expect(estadoRegla(r, '2026-10-20T13:00:00Z')).toBe('VIGENTE')
    expect(estadoRegla(r, '2026-10-20T15:00:00Z')).toBe('TERMINADA')
    expect(estadoRegla({ ...r, hasta: null }, '2030-01-01T00:00:00Z')).toBe('VIGENTE')
    expect(
      estadoRegla({ ...r, terminado_en: '2026-10-20T14:00:00Z' }, '2026-10-20T14:30:00Z'),
    ).toBe('TERMINADA')
  })

  test('la hora del formulario se interpreta en Lima', () => {
    expect(instanteLima('2026-10-20T08:30')).toBe('2026-10-20T08:30:00-05:00')
    expect(instanteLima('')).toBeNull()
  })
})
