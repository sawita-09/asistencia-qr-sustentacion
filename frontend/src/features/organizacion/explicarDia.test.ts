import { describe, expect, test } from 'vitest'

import { explicarDia } from './explicarDia'

describe('«¿Cómo queda un día?» en palabras simples (06-12-2026)', () => {
  test('un día normal y un fin de semana', () => {
    expect(explicarDia({ fecha: '2026-12-07', lectivo: true, origen: 'PATRON' })).toMatch(
      /: hay clases \(día normal, de lunes a viernes\)\.$/,
    )
    expect(explicarDia({ fecha: '2026-12-06', lectivo: false, origen: 'PATRON' })).toMatch(
      /: no hay clases \(fin de semana\)\.$/,
    )
  })
  test('un cambio registrado dice de quién es', () => {
    expect(
      explicarDia({
        fecha: '2026-12-08',
        lectivo: false,
        origen: 'EXCEPCION_INSTITUCION',
        tipo: 'NO_LECTIVO',
      }),
    ).toMatch(/: no hay clases \(día no lectivo, un cambio registrado para todo el colegio\)\.$/)
  })
})
