import { describe, expect, it } from 'vitest'

import type { DependenciasAsignacion } from '../../types/importaciones'
import { motivosBloqueo } from './lotes'

const SIN_NADA: DependenciasAsignacion = {
  ingresos: 0,
  regularizaciones: 0,
  justificaciones: 0,
  meses_cerrados: [],
  movimiento_posterior: false,
  dias_derivados: 0,
  bloqueada: false,
}

describe('motivosBloqueo', () => {
  it('no da motivos si nada impide deshacer', () => {
    expect(motivosBloqueo(SIN_NADA)).toEqual([])
  })

  it('dice que un registro anulado también impide deshacer la importación', () => {
    expect(motivosBloqueo({ ...SIN_NADA, ingresos_anulados: 1, bloqueada: true })).toEqual([
      '1 registro de asistencia anulado',
    ])
    expect(motivosBloqueo({ ...SIN_NADA, ingresos: 2, ingresos_anulados: 3 })).toEqual([
      '2 ingresos o salidas',
      '3 registros de asistencia anulados',
    ])
  })
})
