import { describe, expect, test } from 'vitest'

import { mesesDelAnio, mesPorDefecto, nombreMes } from './meses'

const ANIO = { inicio: '2026-03-16', fin: '2026-12-18' }

describe('meses del año escolar', () => {
  test('incluye el mes de inicio y el de fin', () => {
    const meses = mesesDelAnio(ANIO)
    expect(meses[0]).toBe('2026-03-01')
    expect(meses.at(-1)).toBe('2026-12-01')
    expect(meses).toHaveLength(10)
  })

  test('por defecto propone el último mes terminado', () => {
    expect(mesPorDefecto(ANIO, '2026-10-20')).toBe('2026-09-01')
    expect(mesPorDefecto(ANIO, '2026-03-20')).toBe('2026-03-01')
  })

  test('nombre legible del mes', () => {
    expect(nombreMes('2026-09-01')).toBe('Setiembre de 2026') // es-PE: «setiembre»
  })
})
