import { expect, test } from 'vitest'

import { porcentajeLegible, rangoDelMes } from './formato'

test('porcentaje con un decimal y coma; sin denominador, sin días evaluables', () => {
  expect(porcentajeLegible(83.3)).toBe('83,3 %')
  expect(porcentajeLegible(50)).toBe('50,0 %')
  expect(porcentajeLegible(null)).toBe('Sin días evaluables')
})

test('rango del mes, también en febrero bisiesto', () => {
  expect(rangoDelMes('2026-09-15')).toEqual({ desde: '2026-09-01', hasta: '2026-09-30' })
  expect(rangoDelMes('2028-02-03')).toEqual({ desde: '2028-02-01', hasta: '2028-02-29' })
})
