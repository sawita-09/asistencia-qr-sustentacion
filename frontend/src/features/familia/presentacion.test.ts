import { describe, expect, test } from 'vitest'

import { moverMes, nombreMes, resumenDia } from './presentacion'

describe('presentación de la consulta de la familia', () => {
  test('resumenDia distingue «Aún sin registro» antes del cierre (N-136)', () => {
    expect(
      resumenDia({ fecha: '2026-10-23', estado: 'SIN_REGISTRO', cierre_pendiente: true }),
    ).toBe('Aún sin registro')
    expect(
      resumenDia({ fecha: '2026-10-22', estado: 'SIN_REGISTRO', cierre_pendiente: false }),
    ).toBe('Sin registro')
    expect(resumenDia({ fecha: '2026-10-22', estado: 'PUNTUAL', hora_ingreso: '07:42' })).toBe(
      'Llegó 07:42 · Puntual',
    )
    expect(resumenDia({ fecha: '2026-10-21', estado: 'JUSTIFICADA' })).toBe('Falta justificada')
    expect(resumenDia({ fecha: '2026-10-24', estado: 'SIN_CLASES' })).toBe('Sin clases')
  })

  test('moverMes cruza años y nombreMes va en español', () => {
    expect(moverMes('2026-01-01', -1)).toBe('2025-12-01')
    expect(moverMes('2026-12-01', 1)).toBe('2027-01-01')
    expect(nombreMes('2026-10-01')).toBe('Octubre de 2026')
  })
})
