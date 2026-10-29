import { describe, expect, test } from 'vitest'

import { ADMIN } from '../features/organizacion/pruebas'
import type { CuentaActual } from '../types/acceso'
import { CAPITULOS, GRUPOS_AYUDA } from './indice'
import { capitulosDelManual, perfilDelManual } from './manual'

const FAMILIA: CuentaActual = { ...ADMIN, tipo: 'FAMILIA', roles: [], apoderado: true }

describe('perfil del manual (N-189)', () => {
  test('cada cuenta recibe el suyo; solo el administrador elige otro', () => {
    expect(perfilDelManual({ ...ADMIN, roles: ['AUXILIAR'] }, null)).toBe('auxiliar')
    expect(perfilDelManual({ ...ADMIN, roles: ['DOCENTE'] }, null)).toBe('docente')
    expect(perfilDelManual({ ...ADMIN, roles: ['AUXILIAR', 'DOCENTE'] }, null)).toBe('auxiliar')
    expect(perfilDelManual(ADMIN, null)).toBe('completo')
    expect(perfilDelManual(ADMIN, 'docente')).toBe('docente')
    expect(perfilDelManual(ADMIN, 'familia')).toBe('familia')
    expect(perfilDelManual(ADMIN, 'cualquier-cosa')).toBe('completo')
    expect(perfilDelManual({ ...ADMIN, roles: ['AUXILIAR'] }, 'admin')).toBe('auxiliar')
    expect(perfilDelManual(FAMILIA, 'admin')).toBe('familia')
    expect(perfilDelManual(null, 'admin')).toBe('familia')
  })
})

describe('capítulos del manual', () => {
  const ids = (perfil: Parameters<typeof capitulosDelManual>[0]) =>
    capitulosDelManual(perfil).map((c) => c.id)

  test('el completo trae todos los capítulos, en el orden del índice', () => {
    expect(ids('completo')).toEqual(CAPITULOS.map((c) => c.id))
    const grupos = capitulosDelManual('completo').map((c) => GRUPOS_AYUDA.indexOf(c.grupo))
    expect([...grupos].sort((a, b) => a - b)).toEqual(grupos)
  })

  test('auxiliar y docente: lo de su rol, sin Familia; administrador: sin Familia', () => {
    expect(ids('auxiliar')).toContain('escaner')
    expect(ids('auxiliar')).not.toContain('personal')
    expect(ids('auxiliar')).not.toContain('mi-familia')
    expect(ids('docente')).toContain('relacion-diaria')
    expect(ids('docente')).not.toContain('escaner')
    expect(ids('admin')).toContain('personal')
    expect(ids('admin')).toContain('escaner')
    expect(ids('admin')).not.toContain('mi-familia')
  })

  test('familia: solo sus capítulos', () => {
    expect(ids('familia')).toEqual(CAPITULOS.filter((c) => c.familia).map((c) => c.id))
  })
})
