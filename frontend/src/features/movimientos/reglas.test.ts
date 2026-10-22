import { describe, expect, it } from 'vitest'

import type { DiaEstudiante, HechoDia } from '../../types/correcciones'
import { accionesMovimiento, textoRetraso, ultimoVigente } from './reglas'

function hecho(id: string, tipo: string, minuto: number, anulado = false): HechoDia {
  return {
    id,
    tipo,
    origen: 'MANUAL',
    fecha: '2026-10-20',
    hora_observada: null,
    registrada_en: `2026-10-20T15:${String(minuto).padStart(2, '0')}:00+00:00`,
    clasificacion: null,
    motivo_codigo: null,
    nota: null,
    motivo: null,
    aula_id: 'a',
    aula: '1.º A',
    anulado_en: anulado ? '2026-10-20T16:00:00+00:00' : null,
    motivo_anulacion: anulado ? 'Error' : null,
    relacionado_id: null,
  }
}

function dia(cambios: Partial<DiaEstudiante>): DiaEstudiante {
  return {
    fecha: '2026-10-20',
    estudiante: {
      id: 'e',
      codigo: 'EST-000001',
      apellidos: 'Quispe',
      nombres: 'Ana',
      aula: null,
      proxima_aula: null,
    },
    lectivo: true,
    con_asignacion: true,
    cerrado: false,
    estado: null,
    permanencia: 'DENTRO',
    hechos: [hecho('i', 'INGRESO', 0)],
    regularizaciones: [],
    justificaciones: [],
    ...cambios,
  } as DiaEstudiante
}

describe('accionesMovimiento', () => {
  it('dentro: salida temporal o anticipada; el ingreso no se anula aquí', () => {
    const r = accionesMovimiento(dia({}))
    expect(r.acciones).toEqual(['TEMPORAL', 'ANTICIPADA'])
    expect(r.anulable).toBeNull()
  })

  it('fuera: retorno o convertir la salida temporal, que es la anulable', () => {
    const r = accionesMovimiento(
      dia({
        permanencia: 'FUERA_TEMPORAL',
        hechos: [hecho('i', 'INGRESO', 0), hecho('t', 'SALIDA_TEMPORAL', 5)],
      }),
    )
    expect(r.acciones).toEqual(['RETORNO', 'CONVERTIR'])
    expect(r.convertible?.id).toBe('t')
    expect(r.anulable?.id).toBe('t')
  })

  it('salió: reingreso; una salida manual de C1 también se puede convertir (N-50)', () => {
    const anticipada = accionesMovimiento(
      dia({
        permanencia: 'SALIDA_DEFINITIVA',
        hechos: [hecho('i', 'INGRESO', 0), hecho('a', 'SALIDA_ANTICIPADA', 5)],
      }),
    )
    expect(anticipada.acciones).toEqual(['REINGRESO'])
    const manual = accionesMovimiento(
      dia({
        permanencia: 'SALIDA_DEFINITIVA',
        hechos: [hecho('i', 'INGRESO', 0), hecho('m', 'SALIDA_MANUAL', 5)],
      }),
    )
    expect(manual.acciones).toEqual(['REINGRESO', 'CONVERTIR'])
    expect(manual.convertible?.id).toBe('m')
  })

  it('sin ingreso, sin aula o sin clases: ninguna acción y el motivo', () => {
    expect(accionesMovimiento(dia({ permanencia: 'SIN_INGRESO', hechos: [] })).bloqueo).toMatch(
      /ingreso/,
    )
    expect(accionesMovimiento(dia({ con_asignacion: false })).bloqueo).toMatch(/aula/)
    expect(accionesMovimiento(dia({ lectivo: false })).acciones).toEqual([])
  })
})

describe('ultimoVigente', () => {
  it('ignora los anulados y respeta el orden de registro', () => {
    const d = dia({
      hechos: [
        hecho('i', 'INGRESO', 0),
        hecho('t', 'SALIDA_TEMPORAL', 5),
        hecho('r', 'RETORNO', 9, true),
      ],
    })
    expect(ultimoVigente(d)?.id).toBe('t')
  })
})

describe('textoRetraso', () => {
  it('describe el retraso en minutos u horas', () => {
    expect(textoRetraso(0)).toBe('Aún no vence')
    expect(textoRetraso(25)).toBe('Retraso de 25 min')
    expect(textoRetraso(65)).toBe('Retraso de 1 h 05 min')
    expect(textoRetraso(null)).toBe('Sin retorno registrado')
  })
})
