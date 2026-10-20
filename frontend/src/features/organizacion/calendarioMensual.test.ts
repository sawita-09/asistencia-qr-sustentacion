import { describe, expect, test } from 'vitest'

import type { ExcepcionCalendario } from '../../types/organizacion'
import { estadoDelDia, lectivosDelMes, semanasDelMes } from './calendarioMensual'

const ANIO = { inicio: '2026-03-16', fin: '2026-12-18' }
const INSTITUCION = { tipo: 'INSTITUCION' } as const

function ex(cambios: Partial<ExcepcionCalendario>): ExcepcionCalendario {
  return {
    id: 'x',
    anio_id: 'a',
    fecha: '2026-07-28',
    alcance: 'INSTITUCION',
    grado: null,
    aula_id: null,
    aula: null,
    tipo: 'NO_LECTIVO',
    categoria: null,
    hora_interrupcion: null,
    motivo: 'Prueba',
    creada_en: '2026-10-20T00:00:00Z',
    ...cambios,
  }
}

describe('calendario mensual', () => {
  test('patrón: lunes a viernes lectivo, fin de semana y fuera del año', () => {
    expect(estadoDelDia('2026-10-20', ANIO, [], INSTITUCION).estado).toBe('LECTIVO') // martes
    expect(estadoDelDia('2026-10-24', ANIO, [], INSTITUCION).estado).toBe('FIN_DE_SEMANA') // sábado
    expect(estadoDelDia('2026-03-13', ANIO, [], INSTITUCION).estado).toBe('FUERA_DEL_ANIO')
  })

  test('cada categoría de no lectivo tiene su estado (para su color)', () => {
    const e = (categoria: ExcepcionCalendario['categoria']) =>
      estadoDelDia('2026-07-28', ANIO, [ex({ categoria })], INSTITUCION).estado
    expect(e('FERIADO')).toBe('FERIADO')
    expect(e('VACACIONES')).toBe('VACACIONES')
    expect(e('SIN_CLASES')).toBe('SIN_CLASES')
    expect(e(null)).toBe('SIN_CLASES')
    const sabado = ex({ fecha: '2026-10-24', tipo: 'JORNADA_ESPECIAL' })
    expect(estadoDelDia('2026-10-24', ANIO, [sabado], INSTITUCION).estado).toBe('JORNADA_ESPECIAL')
  })

  test('precedencia en la vista de un aula: aula > grado > institución (§7.2)', () => {
    const lista = [
      ex({ fecha: '2026-10-20', alcance: 'INSTITUCION', categoria: 'FERIADO' }),
      ex({ fecha: '2026-10-20', alcance: 'GRADO', grado: 1, tipo: 'JORNADA_ESPECIAL' }),
      ex({ fecha: '2026-10-21', alcance: 'AULA', aula_id: 'a1', tipo: 'INTERRUPCION' }),
    ]
    const aula1A = { tipo: 'AULA', aula_id: 'a1', grado: 1 } as const
    const aula2A = { tipo: 'AULA', aula_id: 'a2', grado: 2 } as const
    expect(estadoDelDia('2026-10-20', ANIO, lista, aula1A).estado).toBe('JORNADA_ESPECIAL')
    expect(estadoDelDia('2026-10-20', ANIO, lista, aula2A).estado).toBe('FERIADO')
    expect(estadoDelDia('2026-10-21', ANIO, lista, aula1A).estado).toBe('INTERRUPCION')
    expect(estadoDelDia('2026-10-21', ANIO, lista, aula2A).estado).toBe('LECTIVO')
    // En la vista de institución, las reglas de grado o aula no pintan el día pero se avisan.
    const inst = estadoDelDia('2026-10-21', ANIO, lista, INSTITUCION)
    expect(inst.estado).toBe('LECTIVO')
    expect(inst.otras).toHaveLength(1)
  })

  test('el mes empieza en su día de la semana y se completa por semanas', () => {
    const semanas = semanasDelMes(2026, 10, ANIO, [], INSTITUCION) // octubre 2026 empieza en jueves
    expect(semanas[0]!.slice(0, 3)).toEqual([null, null, null])
    expect(semanas[0]![3]!.dia).toBe(1)
    expect(semanas.every((s) => s.length === 7)).toBe(true)
    expect(lectivosDelMes(semanas)).toBe(22)
  })
})
