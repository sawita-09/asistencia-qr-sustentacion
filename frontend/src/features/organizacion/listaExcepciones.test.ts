import { describe, expect, test } from 'vitest'

import type { ExcepcionCalendario } from '../../types/organizacion'
import { filtrarExcepciones } from './listaExcepciones'

function ex(id: string, fecha: string, creada_en: string): ExcepcionCalendario {
  return {
    id,
    anio_id: 'a',
    fecha,
    alcance: 'INSTITUCION',
    grado: null,
    aula_id: null,
    aula: null,
    tipo: 'NO_LECTIVO',
    hora_interrupcion: null,
    motivo: id,
    creada_en,
  }
}

const HOY = '2026-10-20'
// Se creó primero la de la próxima semana y después la de mañana.
const LISTA = [
  ex('semana', '2026-10-27', '2026-10-01T10:00:00Z'),
  ex('manana', '2026-10-21', '2026-10-05T10:00:00Z'),
  ex('hoy', '2026-10-20', '2026-10-06T10:00:00Z'),
  ex('ayer', '2026-10-19', '2026-09-01T10:00:00Z'),
  ex('marzo', '2026-03-20', '2026-03-01T10:00:00Z'),
]
const ids = (l: ExcepcionCalendario[]) => l.map((e) => e.id)

describe('lista de excepciones', () => {
  test('próximas: desde hoy, la más cercana primero aunque se haya creado después', () => {
    expect(ids(filtrarExcepciones(LISTA, { tipo: 'PROXIMAS' }, HOY))).toEqual([
      'hoy',
      'manana',
      'semana',
    ])
  })

  test('pasadas: solo las anteriores a hoy, la más reciente primero', () => {
    expect(ids(filtrarExcepciones(LISTA, { tipo: 'PASADAS' }, HOY))).toEqual(['ayer', 'marzo'])
  })

  test('rango inclusivo (un solo día con desde = hasta) y extremos opcionales', () => {
    const rango = (desde: string, hasta: string) =>
      ids(filtrarExcepciones(LISTA, { tipo: 'RANGO', desde, hasta }, HOY))
    expect(rango('2026-10-19', '2026-10-21')).toEqual(['ayer', 'hoy', 'manana'])
    expect(rango('2026-10-27', '2026-10-27')).toEqual(['semana'])
    expect(rango('', '2026-03-31')).toEqual(['marzo'])
  })

  test('todas: el año completo por fecha, sin modificar la lista original', () => {
    const copia = [...LISTA]
    expect(ids(filtrarExcepciones(LISTA, { tipo: 'TODAS' }, HOY))).toEqual([
      'marzo',
      'ayer',
      'hoy',
      'manana',
      'semana',
    ])
    expect(LISTA).toEqual(copia)
  })
})
