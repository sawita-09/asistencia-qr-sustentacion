import { describe, expect, test } from 'vitest'

import type { DiaEstudiante, HechoDia } from '../../types/correcciones'
import {
  accionesDisponibles,
  dependientesVigentes,
  describirCaso,
  estadoSuspension,
  fechasDelRango,
  MAXIMO_FECHAS,
  resumenFechas,
} from './reglas'

const HECHO: HechoDia = {
  id: 'h1',
  tipo: 'INGRESO',
  origen: 'MANUAL',
  fecha: '2026-10-20',
  hora_observada: null,
  registrada_en: '2026-10-20T12:00:00Z',
  clasificacion: 'PUNTUAL',
  motivo_codigo: null,
  nota: null,
  motivo: null,
  aula_id: 'a',
  aula: '1.º A',
  anulado_en: null,
  motivo_anulacion: null,
  relacionado_id: null,
}

function dia(cambios: Partial<DiaEstudiante> = {}): DiaEstudiante {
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
    hechos: [],
    regularizaciones: [],
    justificaciones: [],
    ...cambios,
  }
}

describe('fechasDelRango', () => {
  test('incluye ambos extremos y cruza meses sin saltar días', () => {
    expect(fechasDelRango('2026-10-30', '2026-11-02')).toEqual([
      '2026-10-30',
      '2026-10-31',
      '2026-11-01',
      '2026-11-02',
    ])
    expect(fechasDelRango('2026-10-20', '2026-10-20')).toEqual(['2026-10-20'])
  })

  test('un rango invertido o vacío no produce fechas; uno enorme se corta para avisar', () => {
    expect(fechasDelRango('2026-10-21', '2026-10-20')).toEqual([])
    expect(fechasDelRango('', '2026-10-20')).toEqual([])
    expect(fechasDelRango('2026-01-01', '2026-12-31').length).toBe(MAXIMO_FECHAS + 1)
  })
})

describe('accionesDisponibles', () => {
  test('sin ingreso: se puede confirmar presencia y regularizar, no anular', () => {
    expect(accionesDisponibles(dia())).toEqual({
      regularizar: true,
      confirmarPresencia: true,
      anular: null,
      bloqueo: null,
    })
  })

  test('con ingreso vigente: se ofrece anularlo, no confirmar presencia', () => {
    const acciones = accionesDisponibles(dia({ hechos: [HECHO] }))
    expect(acciones.anular?.id).toBe('h1')
    expect(acciones.confirmarPresencia).toBe(false)
  })

  test('un ingreso anulado no cuenta; una presencia regularizada impide confirmar otra', () => {
    const anulado = { ...HECHO, anulado_en: '2026-10-20T13:00:00Z', motivo_anulacion: 'Error' }
    expect(accionesDisponibles(dia({ hechos: [anulado] })).anular).toBeNull()
    const regularizada = dia({
      estado: {
        resultado_base: 'PUNTUAL',
        origen: 'REGULARIZACION',
        clasificacion_final: 'PUNTUAL',
        hecho_id: null,
        cierre_id: null,
        regularizacion_id: 'r',
        justificacion_id: null,
      },
    })
    expect(accionesDisponibles(regularizada).confirmarPresencia).toBe(false)
  })

  test('sin aula o sin clases no se corrige nada', () => {
    expect(accionesDisponibles(dia({ con_asignacion: false })).bloqueo).toMatch(/sin aula|no tenía/)
    expect(accionesDisponibles(dia({ lectivo: false })).regularizar).toBe(false)
  })

  test('la salida vigente del ingreso se anula con él', () => {
    const salida = { ...HECHO, id: 'h2', tipo: 'SALIDA_MANUAL', relacionado_id: 'h1' }
    const salidaAnulada = { ...salida, id: 'h3', anulado_en: 'x', motivo_anulacion: 'y' }
    expect(
      dependientesVigentes(dia({ hechos: [HECHO, salida, salidaAnulada] }), HECHO).map((h) => h.id),
    ).toEqual(['h2'])
  })
})

test('resumenFechas abrevia las listas largas', () => {
  const legible = (f: string) => f.slice(5)
  expect(resumenFechas(['2026-10-20', '2026-10-22'], legible)).toBe('10-20, 10-22')
  expect(resumenFechas(['2026-10-20', '2026-10-21', '2026-10-22', '2026-10-23'], legible)).toBe(
    'del 10-20 al 10-23 (4 días)',
  )
})

test('estado de una suspensión según la fecha y el levantamiento', () => {
  const s = { desde: '2026-10-20', hasta_efectivo: '2026-10-24', levantada_desde: null }
  expect(estadoSuspension(s, '2026-10-19')).toBe('PROGRAMADA')
  expect(estadoSuspension(s, '2026-10-20')).toBe('VIGENTE')
  expect(estadoSuspension(s, '2026-10-24')).toBe('VIGENTE')
  expect(estadoSuspension(s, '2026-10-25')).toBe('TERMINADA')
  const levantada = { ...s, hasta_efectivo: '2026-10-21', levantada_desde: '2026-10-22' }
  expect(estadoSuspension(levantada, '2026-10-23')).toBe('LEVANTADA')
  const anulada = { ...s, hasta_efectivo: '2026-10-19', levantada_desde: '2026-10-20' }
  expect(estadoSuspension(anulada, '2026-10-20')).toBe('ANULADA')
})

test('describirCaso explica cada tipo con sus referencias', () => {
  const base = {
    id: 'c',
    estado: 'ABIERTO' as const,
    estudiante: null,
    aula_id: null,
    aula: null,
    desde: '2026-10-01',
    hasta: '2026-10-19',
    creado_en: '2026-10-20T15:00:00Z',
    creado_por: null,
    resuelto_en: null,
    resuelto_por: null,
    resolucion: null,
  }
  const legible = (f: string) => f.slice(5)
  expect(
    describirCaso({ ...base, tipo: 'INCORPORACION_RETROACTIVA', referencias: {} }, legible),
  ).toMatch(/con fecha 10-01 .* hasta el 10-19/)
  expect(
    describirCaso(
      { ...base, tipo: 'SUSPENSION_RETROACTIVA', referencias: { fechas: ['2026-10-20'] } },
      legible,
    ),
  ).toContain('(10-20)')
  expect(
    describirCaso(
      {
        ...base,
        tipo: 'CAMBIO_CALENDARIO',
        referencias: {
          accion: 'ELIMINAR',
          excepcion: { tipo: 'NO_LECTIVO', fecha: '2026-10-20' },
          aulas: [{ aula: '1.º A' }, { aula: '1.º B' }],
        },
      },
      legible,
    ),
  ).toBe(
    'Se eliminó «día sin clases» para el 10-20 y ya había registros en 1.º A, 1.º B. No se recalculó nada.',
  )
  // La salida automática que el sistema no se atrevió a registrar: el día y el porqué.
  expect(
    describirCaso(
      {
        ...base,
        tipo: 'SALIDA_AUTOMATICA_INCIERTA',
        desde: '2026-10-20',
        hasta: '2026-10-20',
        referencias: {
          hora_prevista: '2026-10-20T18:00:00Z',
          motivo: 'Tiene registros hechos después de la hora prevista.',
        },
      },
      legible,
    ),
  ).toBe(
    'No se le registró la salida automática del 10-20. Tiene registros hechos después de la hora prevista. Revisa sus registros de ese día y registra la salida si corresponde.',
  )
  expect(
    describirCaso({ ...base, tipo: 'SALIDA_AUTOMATICA_INCIERTA', referencias: {} }, legible),
  ).toMatch(/^No se le registró la salida automática del 10-01\. Revisa/)
})

test('describirCaso del horario especial dice a quiénes revisar (hallazgo 36)', () => {
  const caso = {
    id: 'c',
    estado: 'ABIERTO' as const,
    estudiante: null,
    aula_id: null,
    aula: null,
    desde: '2026-10-20',
    hasta: '2026-10-20',
    creado_en: '2026-10-20T15:00:00Z',
    creado_por: null,
    resuelto_en: null,
    resuelto_por: null,
    resolucion: null,
    tipo: 'CAMBIO_HORARIO' as const,
    referencias: {
      horario: { entrada: '07:00:00', tolerancia_minutos: 10 },
      estudiantes: [
        { apellidos: 'Aguilar', nombres: 'Ana', aula: '1.º A', hora: '07:20:00' },
        { apellidos: 'Benites', nombres: 'Luis', aula: '1.º B', hora: null },
      ],
    },
  }
  const legible = (f: string) => f.slice(5)
  expect(describirCaso(caso, legible)).toBe(
    'Se registró un horario especial para el 10-20 (entrada 07:00 con 10 min de tolerancia) cuando ya había 2 ingresos. No se cambió su puntualidad: revisa si hay que corregirla. Afectados: Aguilar, Ana (1.º A, llegó 07:20); Benites, Luis (1.º B).',
  )
  const muchos = Array.from({ length: 12 }, (_, i) => ({
    apellidos: `Apellido${i}`,
    nombres: 'X',
    aula: '1.º A',
  }))
  const texto = describirCaso({ ...caso, referencias: { estudiantes: muchos } }, legible)
  expect(texto).toContain('cuando ya había 12 ingresos')
  expect(texto).toMatch(/Apellido9, X \(1\.º A\) y 2 más\.$/)
  expect(texto).not.toContain('Apellido10')
})
