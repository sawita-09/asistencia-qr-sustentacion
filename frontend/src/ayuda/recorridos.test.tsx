import { screen } from '@testing-library/react'
import { Route, Routes } from 'react-router'
import { afterEach, describe, expect, test, vi } from 'vitest'

import { ADMIN, renderizarAutenticado } from '../features/organizacion/pruebas'
import { LayoutFamilia } from '../features/familia/LayoutFamilia'
import { MiFamiliaPage } from '../features/familia/MiFamiliaPage'
import { LayoutAutenticado } from '../layouts/LayoutAutenticado'
import { servicioCorrecciones } from '../services/correcciones'
import { servicioFamilia } from '../services/familia'
import { servicioIncidencias } from '../services/incidencias'
import { servicioVinculos } from '../services/vinculos'
import type { CuentaActual, RolPersonal } from '../types/acceso'
import {
  RECORRIDOS,
  claveVisto,
  marcarVisto,
  recorridosDeCuenta,
  recorridosPendientes,
  type RecorridoId,
} from './recorridos'

const FAMILIA: CuentaActual = { ...ADMIN, tipo: 'FAMILIA', roles: [], apoderado: true }

function personal(roles: RolPersonal[], apoderado = false): CuentaActual {
  return { ...ADMIN, roles, apoderado }
}

/** Anclas presentes en pantalla (`data-ayuda`). */
function anclas(): Set<string> {
  return new Set(
    [...document.querySelectorAll('[data-ayuda]')].map((e) => e.getAttribute('data-ayuda')!),
  )
}

afterEach(() => {
  vi.restoreAllMocks()
  localStorage.clear()
})

describe('pasos de los recorridos (N-188)', () => {
  test('cada rol tiene los pasos acordados, cortos y con ancla', () => {
    expect(RECORRIDOS.AUXILIAR).toHaveLength(7)
    expect(RECORRIDOS.ADMIN).toHaveLength(7)
    expect(RECORRIDOS.DOCENTE).toHaveLength(4)
    expect(RECORRIDOS.FAMILIA).toHaveLength(5)
    for (const [id, pasos] of Object.entries(RECORRIDOS)) {
      for (const p of pasos) {
        expect(p.ancla, `${id}: ancla`).toMatch(
          /^(ayuda|campana|menu:[a-z/-]+|pantalla:[a-z-]+:[a-z-]+)$/,
        )
        expect(p.titulo.length, `${id}: título`).toBeGreaterThan(0)
        expect(p.texto.length, `${id}: texto corto`).toBeLessThanOrEqual(230)
        expect(p.texto.length, `${id}: texto`).toBeGreaterThan(40)
      }
      // El último paso siempre señala la ayuda.
      expect(pasos[pasos.length - 1]?.ancla, `${id}: termina en la ayuda`).toBe('ayuda')
    }
  })

  test.each<[RecorridoId, RolPersonal]>([
    ['ADMIN', 'ADMIN'],
    ['AUXILIAR', 'AUXILIAR'],
    ['DOCENTE', 'DOCENTE'],
  ])('las anclas del recorrido %s existen en el marco del personal con ese rol', (id, rol) => {
    vi.spyOn(servicioIncidencias, 'contador').mockResolvedValue({ por_asumir: 0 })
    vi.spyOn(servicioVinculos, 'contador').mockResolvedValue({ pendientes: 0 })
    vi.spyOn(servicioCorrecciones, 'casos').mockResolvedValue({
      abiertos: 0,
      total: 0,
      casos: [],
    } as never)
    renderizarAutenticado(
      <Routes>
        <Route element={<LayoutAutenticado />}>
          <Route path="*" element={<p>Contenido</p>} />
        </Route>
      </Routes>,
      personal([rol]),
    )
    const presentes = anclas()
    for (const p of RECORRIDOS[id]) {
      expect(presentes.has(p.ancla), `${id}: ancla «${p.ancla}»`).toBe(true)
      if (p.ancla.startsWith('menu:')) expect(p.menu, `${id}: «${p.ancla}» es del menú`).toBe(true)
    }
  })

  test('las anclas del recorrido FAMILIA existen en Mi familia de una cuenta recién creada', async () => {
    vi.spyOn(servicioFamilia, 'resumen').mockResolvedValue({
      apoderado: {
        tipo_documento: 'DNI',
        numero_documento: '41234567',
        telefono: '987654321',
        privacidad_version: 'v',
      },
      solicitudes: [],
    })
    vi.spyOn(servicioFamilia, 'estudiantes').mockResolvedValue([])
    renderizarAutenticado(
      <Routes>
        <Route element={<LayoutFamilia />}>
          <Route path="/familia" element={<MiFamiliaPage />} />
        </Route>
      </Routes>,
      FAMILIA,
      '/familia',
    )
    await screen.findByRole('region', { name: 'Avisos en este celular' })
    const presentes = anclas()
    for (const p of RECORRIDOS.FAMILIA) {
      expect(presentes.has(p.ancla), `FAMILIA: ancla «${p.ancla}»`).toBe(true)
      expect(p.menu, 'la familia no tiene menú lateral').toBeFalsy()
    }
  })
})

describe('qué recorridos ve cada cuenta', () => {
  test('por rol, y con dos roles primero el de administrador', () => {
    expect(recorridosDeCuenta(personal(['AUXILIAR']))).toEqual(['AUXILIAR'])
    expect(recorridosDeCuenta(personal(['DOCENTE']))).toEqual(['DOCENTE'])
    expect(recorridosDeCuenta(personal(['AUXILIAR', 'ADMIN']))).toEqual(['ADMIN', 'AUXILIAR'])
    expect(recorridosDeCuenta(FAMILIA)).toEqual(['FAMILIA'])
  })

  test('el personal con perfil de apoderado no ve el de familia en el marco del personal', () => {
    expect(recorridosDeCuenta(personal(['DOCENTE'], true))).toEqual(['DOCENTE'])
  })

  test('los vistos se guardan en el equipo y dejan de estar pendientes', () => {
    const cuenta = personal(['ADMIN', 'AUXILIAR'])
    expect(recorridosPendientes(cuenta)).toEqual(['ADMIN', 'AUXILIAR'])
    marcarVisto('ADMIN')
    expect(localStorage.getItem(claveVisto('ADMIN'))).toBe('1')
    expect(recorridosPendientes(cuenta)).toEqual(['AUXILIAR'])
    marcarVisto('AUXILIAR')
    expect(recorridosPendientes(cuenta)).toEqual([])
  })
})

describe('pasos opcionales (zonas que solo tienen algunos roles)', () => {
  test('un paso opcional se omite si su zona no está en la pantalla', async () => {
    const { pasosVisibles } = await import('./recorridos')
    const pasos = [
      { ancla: 'fija', titulo: 'Fija', texto: 'Siempre se muestra, aunque vaya centrada.' },
      { ancla: 'solo-auxiliar', titulo: 'Opcional', texto: 'Solo si existe.', opcional: true },
    ]
    expect(pasosVisibles(pasos).map((p) => p.titulo)).toEqual(['Fija'])

    const zona = document.createElement('div')
    zona.setAttribute('data-ayuda', 'solo-auxiliar')
    document.body.append(zona)
    try {
      expect(pasosVisibles(pasos).map((p) => p.titulo)).toEqual(['Fija', 'Opcional'])
    } finally {
      zona.remove()
    }
  })
})
