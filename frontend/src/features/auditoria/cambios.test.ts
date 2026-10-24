import { describe, expect, test } from 'vitest'

import { fechaLegible } from '../organizacion/formato'
import { listarCambios } from './cambios'

describe('lista de cambios «antes → después» (N-176)', () => {
  test('una modificación muestra solo lo que cambió, con nombres y valores legibles', () => {
    const cambios = listarCambios(
      {
        id: 'j-1',
        estudiante_id: 'e-1',
        clasificacion_final: 'FALTA',
        motivo: null,
        fecha: '2026-10-20',
      },
      {
        id: 'j-1',
        estudiante_id: 'e-1',
        clasificacion_final: 'JUSTIFICADA',
        motivo: 'Cita médica',
        fecha: '2026-10-20',
      },
    )
    expect(cambios).toEqual([
      { campo: 'Clasificación', antes: 'Falta', despues: 'Falta justificada' },
      { campo: 'Motivo', antes: null, despues: 'Cita médica' },
    ])
  })

  test('los identificadores internos nunca aparecen en la lista', () => {
    const cambios = listarCambios(null, {
      id: 'x',
      aula_id: 'a',
      anio_id: 'b',
      creada_en: '2026-10-20T15:00:00Z',
      tipo: 'TUTORIA',
    })
    expect(cambios.map((c) => c.campo)).toEqual(['Tipo'])
  })

  test('una creación muestra los datos registrados (sin «antes»)', () => {
    expect(listarCambios(null, { nombres: 'Ana', vigente: true, inicio: '2026-03-02' })).toEqual([
      { campo: 'Nombres', antes: null, despues: 'Ana' },
      { campo: 'Vigente', antes: null, despues: 'Sí' },
      // Igual que en el resto del sistema («2 mar. 2026»).
      { campo: 'Desde', antes: null, despues: fechaLegible('2026-03-02') },
    ])
  })

  test('un objeto anidado se muestra por su nombre y una lista se une con comas', () => {
    expect(
      listarCambios(
        { aula: { id: 'a1', nombre: '1.º A' }, roles: ['DOCENTE'] },
        { aula: { id: 'a2', nombre: '1.º B' }, roles: ['AUXILIAR', 'DOCENTE'] },
      ),
    ).toEqual([
      { campo: 'Aula', antes: '1.º A', despues: '1.º B' },
      { campo: 'Roles', antes: 'Docente', despues: 'Auxiliar, Docente' },
    ])
  })

  test('un código sin etiqueta propia se vuelve legible', () => {
    expect(listarCambios({ estado: 'EN_CIERRE' }, { estado: 'CERRADO' })).toEqual([
      { campo: 'Estado', antes: 'En cierre', despues: 'Cerrado' },
    ])
    expect(listarCambios(null, { hora_prevista_retorno: '10:30:00' })).toEqual([
      { campo: 'Hora prevista retorno', antes: null, despues: '10:30' },
    ])
  })

  test('sin datos, o si nada cambió, la lista está vacía', () => {
    expect(listarCambios(null, null)).toEqual([])
    expect(listarCambios({ estado: 'ACTIVA' }, { estado: 'ACTIVA' })).toEqual([])
    expect(listarCambios('texto', 3)).toEqual([])
  })
})
