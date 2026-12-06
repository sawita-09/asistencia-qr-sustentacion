import { describe, expect, test } from 'vitest'

import type { FilaRelacion } from '../../types/asistencia'
import {
  admiteRegistro,
  agruparPorAula,
  filtrarFilas,
  horaActualLima,
  yaRegistrado,
} from './listaManual'

function fila(cambios: Partial<FilaRelacion>): FilaRelacion {
  return {
    estudiante_id: 'e',
    codigo: 'EST-000001',
    apellidos: 'Quispe',
    nombres: 'Ana',
    documento: { tipo: 'DNI', numero: '70000001' },
    aula_id: 'a1',
    aula: '1.º A',
    grado: 1,
    seccion: 'A',
    estado: 'SIN_INGRESO',
    origen: null,
    ingreso: null,
    salida: null,
    ...cambios,
  }
}

const INGRESO = { hora: '07:20:00', origen: 'QR', registrada_en: '2026-10-20T12:20:00Z' }

describe('lista del registro manual', () => {
  test('pendientes de ingreso: sin ingreso (también con F del cierre); no los que ya ingresaron', () => {
    const filas = [
      fila({ estudiante_id: 'sin' }),
      fila({ estudiante_id: 'falta', estado: 'FALTA', origen: 'CIERRE' }),
      fila({ estudiante_id: 'con', estado: 'PUNTUAL', origen: 'QR', ingreso: INGRESO }),
      fila({ estudiante_id: 'reg', estado: 'PUNTUAL', origen: 'REGULARIZACION' }),
      fila({ estudiante_id: 'nl', estado: 'NO_LECTIVO' }),
    ]
    const ids = (mostrar: 'PENDIENTES' | 'REGISTRADOS' | 'TODOS') =>
      filtrarFilas(filas, { modo: 'INGRESO', mostrar, texto: '' }).map((f) => f.estudiante_id)
    expect(ids('PENDIENTES')).toEqual(['sin', 'falta'])
    expect(ids('REGISTRADOS')).toEqual(['con', 'reg'])
    expect(ids('TODOS')).toEqual(['sin', 'falta', 'con', 'reg', 'nl'])
  })

  test('en salida solo se ofrece a quien ingresó y aún no salió', () => {
    const conIngreso = fila({ estado: 'PUNTUAL', origen: 'QR', ingreso: INGRESO })
    expect(admiteRegistro(conIngreso, 'SALIDA')).toBe(true)
    expect(admiteRegistro(fila({}), 'SALIDA')).toBe(false)
    const salio = {
      ...conIngreso,
      salida: { hora: '14:50:00', tipo: 'SALIDA_REGULAR', motivo: null },
    }
    expect(admiteRegistro(salio, 'SALIDA')).toBe(false)
    expect(yaRegistrado(salio, 'SALIDA')).toBe(true)
    // N-51: estando fuera con una salida temporal, primero se registra su retorno.
    expect(admiteRegistro({ ...conIngreso, permanencia: 'FUERA_TEMPORAL' }, 'SALIDA')).toBe(false)
  })

  test('la búsqueda ignora tildes y mayúsculas y encuentra por N.º de carnet o documento', () => {
    const filas = [
      fila({ apellidos: 'Gómez Díaz' }),
      fila({ estudiante_id: 'otro', codigo: 'EST-000099' }),
    ]
    const buscar = (texto: string) =>
      filtrarFilas(filas, { modo: 'INGRESO', mostrar: 'TODOS', texto }).length
    expect(buscar('gomez diaz')).toBe(1)
    expect(buscar('000099')).toBe(1)
    expect(buscar('70000001')).toBe(2)
  })

  test('agrupa por aula en orden de grado y sección, y ordena alfabéticamente', () => {
    const grupos = agruparPorAula([
      fila({
        estudiante_id: '1',
        aula_id: 'b2',
        aula: '2.º B',
        grado: 2,
        seccion: 'B',
        apellidos: 'Zea',
      }),
      fila({ estudiante_id: '2', apellidos: 'Ñahui' }),
      fila({ estudiante_id: '3', apellidos: 'Álvarez' }),
      fila({ estudiante_id: '4', apellidos: 'Nuñez' }),
    ])
    expect(grupos.map((g) => g.aula)).toEqual(['1.º A', '2.º B'])
    expect(grupos[0]!.filas.map((f) => f.apellidos)).toEqual(['Álvarez', 'Nuñez', 'Ñahui'])
  })

  test('la hora de «salida ahora» se toma en Lima', () => {
    expect(horaActualLima(new Date('2026-10-20T19:45:00Z'))).toBe('14:45')
  })
})
