import { describe, expect, test } from 'vitest'

import type { CasoIncidencia } from '../../types/incidencias'
import { coincide, describirEvento, horaActual, restarDias, validarCaso } from './reglas'

const CASO: CasoIncidencia = {
  estudiantes: ['e-1'],
  curso: 'Arte',
  fecha: '2026-10-21',
  hora: '09:00',
  observacion: 'Situación',
  para_todos: true,
  destinatarios: null,
}

describe('reglas de incidencias', () => {
  test('restarDias cruza meses y años sin desfase de zona horaria', () => {
    expect(restarDias('2026-10-22', 7)).toBe('2026-10-15')
    expect(restarDias('2026-03-02', 7)).toBe('2026-02-23')
    expect(restarDias('2026-01-03', 7)).toBe('2025-12-27')
  })

  test('horaActual usa la hora de Lima', () => {
    expect(horaActual(new Date('2026-10-22T03:05:00Z'))).toBe('22:05')
  })

  test('validarCaso explica el primer problema (N-84 a N-86)', () => {
    const hoy = '2026-10-22'
    expect(validarCaso('a-1', CASO, hoy)).toBeNull()
    expect(validarCaso('', CASO, hoy)).toBe('Elige el aula.')
    expect(validarCaso('a-1', { ...CASO, fecha: '2026-10-23' }, hoy)).toMatch(/futura/)
    expect(validarCaso('a-1', { ...CASO, fecha: '2026-10-14' }, hoy)).toMatch(/7 días/)
    expect(validarCaso('a-1', { ...CASO, fecha: '2026-10-15' }, hoy)).toBeNull()
    expect(validarCaso('a-1', { ...CASO, estudiantes: [] }, hoy)).toMatch(/estudiante/)
    expect(validarCaso('a-1', { ...CASO, para_todos: false, destinatarios: [] }, hoy)).toMatch(
      /auxiliar/,
    )
  })

  test('el historial nombra a quien recibe una reasignación', () => {
    expect(
      describirEvento({
        tipo: 'REASIGNADA',
        actor: 'Auxiliar Uno',
        texto: 'Cambio de turno',
        datos: { de: { id: 'x', nombre: 'Auxiliar Uno' }, a: { id: 'y', nombre: 'Auxiliar Dos' } },
        creado_en: '2026-10-22T15:00:00Z',
      }),
    ).toBe('Auxiliar Uno la reasignó a Auxiliar Dos.')
  })
})

describe('buscar incidencias (maqueta del 10-11-2026)', () => {
  const incidencia = {
    estudiantes: [{ id: 'e', codigo: 'EST-1', apellidos: 'Peña Ríos', nombres: 'José' }],
    curso: 'Matemática',
    observacion: 'No se encuentra en el aula.',
  }
  test('busca en estudiantes, curso y observación, sin importar tildes ni mayúsculas', () => {
    expect(coincide(incidencia, 'pena')).toBe(true)
    expect(coincide(incidencia, 'JOSE')).toBe(true)
    expect(coincide(incidencia, 'matematica')).toBe(true)
    expect(coincide(incidencia, 'en el aula')).toBe(true)
    expect(coincide(incidencia, 'tardanza')).toBe(false)
    expect(coincide(incidencia, '  ')).toBe(true)
  })
})
