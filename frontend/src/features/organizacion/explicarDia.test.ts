import { describe, expect, test } from 'vitest'

import { explicarDia } from './explicarDia'

const BASE = { tipo: null, hora_interrupcion: null }

describe('«¿Hay clases ese día?» en palabras simples (07-12-2026)', () => {
  test('un día normal y un fin de semana', () => {
    expect(explicarDia({ ...BASE, fecha: '2026-12-07', lectivo: true, origen: 'PATRON' })).toEqual({
      hay: true,
      titular: 'Lunes, 7 de diciembre de 2026: SÍ hay clases.',
      detalle: 'Es un día normal de clases: no tiene feriados ni cambios registrados.',
    })
    expect(
      explicarDia({ ...BASE, fecha: '2026-12-06', lectivo: false, origen: 'PATRON' }).detalle,
    ).toBe('Es fin de semana.')
  })

  test('un feriado dice qué es, por qué y para quién', () => {
    const dia = explicarDia(
      {
        ...BASE,
        fecha: '2026-12-08',
        lectivo: false,
        origen: 'EXCEPCION_INSTITUCION',
        tipo: 'NO_LECTIVO',
      },
      { categoria: 'FERIADO', motivo: 'Inmaculada Concepción' },
    )
    expect(dia.titular).toBe('Martes, 8 de diciembre de 2026: NO hay clases.')
    expect(dia.detalle).toBe('Feriado («Inmaculada Concepción»), para todo el colegio.')
  })

  test('sin la excepción a mano, el tipo; la interrupción con su hora', () => {
    expect(
      explicarDia({
        fecha: '2026-12-10',
        lectivo: true,
        origen: 'EXCEPCION_GRADO',
        tipo: 'INTERRUPCION',
        hora_interrupcion: '11:00:00',
      }).detalle,
    ).toBe('Interrupción de clases desde las 11:00, para todo su grado.')
  })
})
