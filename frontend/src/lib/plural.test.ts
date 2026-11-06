import { describe, expect, test } from 'vitest'

import { plural } from './plural'

describe('plural', () => {
  test('usa el singular solo con 1', () => {
    expect(plural(1, 'día lectivo', 'días lectivos')).toBe('1 día lectivo')
    expect(plural(1, 'aula', 'aulas')).toBe('1 aula')
  })

  test('usa el plural con 0 y con más de 1', () => {
    expect(plural(0, 'día lectivo', 'días lectivos')).toBe('0 días lectivos')
    expect(plural(21, 'día lectivo', 'días lectivos')).toBe('21 días lectivos')
    expect(plural(2, 'excepción próxima', 'excepciones próximas')).toBe('2 excepciones próximas')
  })

  test('escribe la cifra con el formato es-PE, como el resto del sistema', () => {
    expect(plural(1250, 'registro', 'registros')).toBe('1,250 registros')
  })
})
