import { afterEach, describe, expect, test, vi } from 'vitest'

import {
  anotarRechazada,
  encolar,
  esRechazoPorHora,
  fechaEscolar,
  leerCola,
  leerRechazadas,
  pendientesDeOtrasCuentas,
  quitarDeCola,
  reintentarRechazada,
  separarVencidos,
  type ElementoCola,
} from './colaEscaner'

const UNO: ElementoCola = {
  id: 'op-1',
  token: 'TOKENAAAAAAAAAAAAAAAAAAAA',
  modo: 'INGRESO',
  hora: '2026-10-30T12:41:05.000Z',
  fecha: '2026-10-30',
}

afterEach(() => localStorage.clear())

describe('cola local del escáner (N-195, N-197)', () => {
  test('el día escolar se cuenta en la hora de Lima', () => {
    expect(fechaEscolar(new Date('2026-10-30T04:59:00Z'))).toBe('2026-10-29')
    expect(fechaEscolar(new Date('2026-10-30T05:00:00Z'))).toBe('2026-10-30')
  })

  test('cada cuenta tiene su propia cola, guardada en el equipo y en orden', () => {
    expect(encolar('cuenta-1', UNO)).toBe('guardada')
    expect(encolar('cuenta-1', { ...UNO, id: 'op-2', token: 'TOKENBBBBBBBBBBBBBBBBBBBB' })).toBe(
      'guardada',
    )
    expect(leerCola('cuenta-1').map((e) => e.id)).toEqual(['op-1', 'op-2'])
    expect(leerCola('cuenta-2')).toEqual([])
    expect(pendientesDeOtrasCuentas('cuenta-2')).toBe(2)
    expect(pendientesDeOtrasCuentas('cuenta-1')).toBe(0)
  })

  test('un carnet ya pendiente con el mismo modo no se vuelve a encolar; con el otro modo sí', () => {
    encolar('cuenta-1', UNO)
    expect(encolar('cuenta-1', { ...UNO, id: 'op-3' })).toBe('repetida')
    expect(encolar('cuenta-1', { ...UNO, id: 'op-4', modo: 'SALIDA' })).toBe('guardada')
    expect(leerCola('cuenta-1')).toHaveLength(2)
  })

  test('una lectura vencida de otro día no impide guardar la de hoy del mismo carnet', () => {
    encolar('cuenta-1', UNO)
    const otroDia = { ...UNO, id: 'op-5', fecha: '2031-01-02', hora: '2031-01-02T12:00:00.000Z' }
    expect(encolar('cuenta-1', otroDia)).toBe('guardada')
    expect(leerCola('cuenta-1').map((e) => e.id)).toEqual(['op-1', 'op-5'])
  })

  test('si el equipo no deja guardar, lo dice: la lectura no queda a salvo', () => {
    const escribir = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('QuotaExceededError')
    })
    expect(encolar('cuenta-1', UNO)).toBe('sin_guardar')
    escribir.mockRestore()
    expect(leerCola('cuenta-1')).toEqual([])
  })

  test('se quita un elemento por su clave', () => {
    encolar('cuenta-1', UNO)
    encolar('cuenta-1', { ...UNO, id: 'op-2', token: 'TOKENBBBBBBBBBBBBBBBBBBBB' })
    quitarDeCola('cuenta-1', 'op-1')
    expect(leerCola('cuenta-1').map((e) => e.id)).toEqual(['op-2'])
  })

  test('lo de otro día vence y no se envía', () => {
    const ayer = { ...UNO, id: 'op-0', fecha: '2026-10-29' }
    const { vigentes, vencidos } = separarVencidos([ayer, UNO], '2026-10-30')
    expect(vigentes.map((e) => e.id)).toEqual(['op-1'])
    expect(vencidos.map((e) => e.id)).toEqual(['op-0'])
  })

  test('un contenido dañado en el equipo se ignora sin romper el escáner', () => {
    localStorage.setItem('escaner.cola.cuenta-1', '{no es json')
    expect(leerCola('cuenta-1')).toEqual([])
    localStorage.setItem('escaner.cola.cuenta-1', JSON.stringify([{ id: 1 }, UNO]))
    expect(leerCola('cuenta-1')).toEqual([UNO])
  })

  test('la rechazada guarda el código; por la hora del equipo no vuelve a la cola', () => {
    anotarRechazada('cuenta-1', UNO, 'Hora no creíble.', 'hora_no_creible')
    anotarRechazada('cuenta-1', { ...UNO, id: 'op-2' }, 'Bloqueado.', 'operacion_bloqueada')
    const [porHora, bloqueada] = leerRechazadas('cuenta-1')
    expect(porHora).toMatchObject({ id: 'op-1', codigo: 'hora_no_creible' })
    expect(esRechazoPorHora(porHora!)).toBe(true)
    expect(esRechazoPorHora(bloqueada!)).toBe(false)

    reintentarRechazada('cuenta-1', 'op-1')
    expect(leerCola('cuenta-1')).toEqual([])
    expect(leerRechazadas('cuenta-1').map((e) => e.id)).toEqual(['op-1', 'op-2'])

    reintentarRechazada('cuenta-1', 'op-2')
    expect(leerCola('cuenta-1').map((e) => e.id)).toEqual(['op-2'])
    expect(leerRechazadas('cuenta-1').map((e) => e.id)).toEqual(['op-1'])
  })

  test('las rechazadas guardadas antes, sin código, siguen leyéndose', () => {
    localStorage.setItem(
      'escaner.rechazadas.cuenta-1',
      JSON.stringify([
        { ...UNO, mensaje: 'Bloqueado.' },
        {
          ...UNO,
          id: 'op-2',
          mensaje:
            'La hora del equipo no es creíble para esta lectura (otro día, en el futuro o antes de la apertura). Regístrala en Registro manual.',
        },
        { ...UNO, id: 'op-3', mensaje: 'x', codigo: 5 },
      ]),
    )
    const [vieja, viejaPorHora, ...resto] = leerRechazadas('cuenta-1')
    expect(resto).toEqual([])
    expect(vieja!.codigo).toBeUndefined()
    expect(esRechazoPorHora(vieja!)).toBe(false)
    // Sin código, el rechazo por la hora se reconoce por el mensaje del servidor.
    expect(esRechazoPorHora(viejaPorHora!)).toBe(true)

    reintentarRechazada('cuenta-1', 'op-2')
    expect(leerCola('cuenta-1')).toEqual([])
    reintentarRechazada('cuenta-1', UNO.id)
    expect(leerCola('cuenta-1')).toEqual([UNO])
  })
})
