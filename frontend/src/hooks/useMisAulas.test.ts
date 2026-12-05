import { describe, expect, test } from 'vitest'

import { asignacion } from '../features/organizacion/pruebas'
import { marcaAula, separarAulas } from './useMisAulas'

describe('Aulas de la docente: tutoría o solo curso (05-12-2026)', () => {
  test('la tutoría manda si también dicta ahí; las terminadas no cuentan', () => {
    const aulas = separarAulas([
      asignacion('2.º B', 'CURSO'),
      asignacion('1.º A', 'TUTORIA'),
      asignacion('1.º A', 'CURSO'),
      asignacion('3.º C', 'CURSO', false),
      asignacion('2.º A', 'CURSO'),
    ])
    expect(aulas.tutoria).toEqual([{ id: 'a-1.º A', nombre: '1.º A' }])
    expect(aulas.curso.map((a) => a.nombre)).toEqual(['2.º A', '2.º B'])
  })

  test('la marca en las listas de aulas', () => {
    const aulas = separarAulas([asignacion('1.º A', 'TUTORIA'), asignacion('2.º B', 'CURSO')])
    expect(marcaAula('a-1.º A', aulas)).toBe(' · tu tutoría')
    expect(marcaAula('a-2.º B', aulas)).toBe(' · solo hoy')
    expect(marcaAula('a-5.º A', aulas)).toBe('')
    expect(marcaAula('a-1.º A', null)).toBe('') // administrador y auxiliar
  })
})
