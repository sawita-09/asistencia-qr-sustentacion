import { describe, expect, test } from 'vitest'

import { repartir } from './repartir'

const columnas = (n: number) =>
  repartir(Array.from({ length: n }, (_, i) => ({ clave: String(i), nodo: null }))).map(
    (t) => t.columnas,
  )

describe('repartir las tarjetas de Inicio en filas completas (05-12-2026)', () => {
  test('cada fila suma las 12 columnas y sus tarjetas tienen el mismo ancho', () => {
    expect(columnas(6)).toEqual([4, 4, 4, 4, 4, 4]) // administrador: 3 + 3
    expect(columnas(5)).toEqual([4, 4, 4, 6, 6]) // 3 + 2
    expect(columnas(7)).toEqual([3, 3, 3, 3, 4, 4, 4]) // 4 + 3
    expect(columnas(4)).toEqual([3, 3, 3, 3]) // auxiliar: una fila
    expect(columnas(3)).toEqual([4, 4, 4])
  })

  test('una sola tarjeta (el docente) ocupa un tercio, como el primer acceso rápido', () => {
    expect(columnas(1)).toEqual([4])
  })
})
