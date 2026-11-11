import { describe, expect, test } from 'vitest'

import type { DiaFamilia, HijoFamilia } from '../../types/familia'
import {
  cifrasHoy,
  fechaCorta,
  fechaLarga,
  iniciales,
  moverMes,
  nombreMes,
  resumenDia,
} from './presentacion'

describe('presentación de la consulta de la familia', () => {
  test('resumenDia distingue «Aún sin registro» antes del cierre (N-136)', () => {
    expect(
      resumenDia({ fecha: '2026-10-23', estado: 'SIN_REGISTRO', cierre_pendiente: true }),
    ).toBe('Aún sin registro')
    expect(
      resumenDia({ fecha: '2026-10-22', estado: 'SIN_REGISTRO', cierre_pendiente: false }),
    ).toBe('Sin registro')
    expect(resumenDia({ fecha: '2026-10-22', estado: 'PUNTUAL', hora_ingreso: '07:42' })).toBe(
      'Llegó 07:42 · Puntual',
    )
    expect(resumenDia({ fecha: '2026-10-21', estado: 'JUSTIFICADA' })).toBe('Falta justificada')
    expect(resumenDia({ fecha: '2026-10-24', estado: 'SIN_CLASES' })).toBe('Sin clases')
  })

  test('moverMes cruza años y nombreMes va en español', () => {
    expect(moverMes('2026-01-01', -1)).toBe('2025-12-01')
    expect(moverMes('2026-12-01', 1)).toBe('2027-01-01')
    expect(nombreMes('2026-10-01')).toBe('Octubre de 2026')
  })
})

describe('tarjetas de «Mi familia»', () => {
  const dia = (estado: DiaFamilia['estado'], extra: Partial<DiaFamilia> = {}): DiaFamilia => ({
    fecha: '2026-11-09',
    estado,
    ...extra,
  })
  const hijo = (id: string, estado: DiaFamilia['estado']): HijoFamilia => ({
    id,
    codigo: `EST-${id}`,
    apellidos: 'Guerrero Núñez',
    nombres: 'Valeria',
    parentesco: 'MADRE',
    parentesco_otro: null,
    aula: '1.º A',
    hoy: dia(estado),
  })

  test('iniciales: dos nombres, o nombre y apellido', () => {
    expect(iniciales('María Fernanda', 'Blas Rodríguez')).toBe('MF')
    expect(iniciales('Valeria', 'Guerrero Núñez')).toBe('VG')
    expect(iniciales('  ', '')).toBe('·')
  })

  test('fechas legibles en español', () => {
    expect(fechaLarga('2026-11-09')).toBe('Lunes, 9 de noviembre de 2026')
    expect(fechaCorta('2026-11-09')).toMatch(/^9 nov\.?$/)
  })

  test('cifras de hoy: presentes y sin registro', () => {
    const cifras = cifrasHoy([
      hijo('1', 'PUNTUAL'),
      hijo('2', 'TARDANZA'),
      hijo('3', 'SIN_REGISTRO'),
    ])
    expect(cifras).toEqual({ vinculados: 3, presentes: 2, sinRegistro: 1 })
    expect(cifrasHoy([])).toEqual({ vinculados: 0, presentes: 0, sinRegistro: 0 })
  })
})
