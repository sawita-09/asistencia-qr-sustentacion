import { describe, expect, test } from 'vitest'

import { aulasPorNombre, leerValorAula, valorAula } from './filtroAula'

describe('valor de los botones de aula', () => {
  test('el aula manda sobre el grado; vacío = todas', () => {
    expect(valorAula('', '')).toBe('')
    expect(valorAula('2', '')).toBe('g:2')
    expect(valorAula('2', 'x')).toBe('a:x')
  })
  test('ida y vuelta', () => {
    expect(leerValorAula('')).toEqual({ grado: '', aulaId: '' })
    expect(leerValorAula('g:3')).toEqual({ grado: '3', aulaId: '' })
    expect(leerValorAula('a:abc')).toEqual({ grado: '', aulaId: 'abc' })
  })
})

describe('aulas por su nombre', () => {
  test('el grado sale del número del nombre', () => {
    expect(aulasPorNombre(['2.º B', '1.º A'])).toEqual([
      { id: '2.º B', nombre: '2.º B', grado: 2 },
      { id: '1.º A', nombre: '1.º A', grado: 1 },
    ])
  })
})
