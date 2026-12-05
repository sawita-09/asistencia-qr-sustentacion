import { describe, expect, test } from 'vitest'

import { coincideTexto, sinTildes } from './buscar'

describe('buscar sin tildes', () => {
  test('ignora tildes, mayúsculas y espacios de los bordes', () => {
    expect(sinTildes('  Gálvez ÑAÑEZ ')).toBe('galvez nanez')
    expect(coincideTexto('galvez', 'Delgado Gálvez', 'Ian')).toBe(true)
    expect(coincideTexto('est-00005', 'Rojas', 'Ana', 'EST-000050')).toBe(true)
    expect(coincideTexto('rojas', 'Quispe', null, undefined)).toBe(false)
    expect(coincideTexto('   ', 'cualquiera')).toBe(true)
  })
})
