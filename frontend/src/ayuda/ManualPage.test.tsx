import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router'
import { afterEach, describe, expect, test, vi } from 'vitest'

import { ContextoSesion, type ValorSesion } from '../auth/contexto'
import { ADMIN, INSTITUCION } from '../features/organizacion/pruebas'
import { servicioOrganizacion } from '../services/organizacion'
import type { CuentaActual } from '../types/acceso'
import { ManualPage } from './ManualPage'

const FAMILIA: CuentaActual = { ...ADMIN, tipo: 'FAMILIA', roles: [], apoderado: true }

function mostrar(ruta: string, cuenta: CuentaActual | null) {
  const valor: ValorSesion = {
    sesion: cuenta ? { estado: 'autenticado', cuenta } : { estado: 'anonimo', aviso: null },
    ingresar: vi.fn(),
    completarIngreso: vi.fn(),
    cerrarSesion: vi.fn(),
    reintentar: vi.fn(),
  }
  return render(
    <ContextoSesion.Provider value={valor}>
      <MemoryRouter initialEntries={[ruta]}>
        <Routes>
          <Route path="/ayuda/manual" element={<ManualPage modo="personal" />} />
          <Route path="/familia/ayuda/manual" element={<ManualPage modo="familia" />} />
          <Route path="/ayuda/familias/manual" element={<ManualPage modo="publico" />} />
        </Routes>
      </MemoryRouter>
    </ContextoSesion.Provider>,
  )
}

/** Títulos de los capítulos (secciones del manual), sin el del índice. */
const titulos = () =>
  screen
    .getAllByRole('heading', { level: 2 })
    .filter((h) => h.closest('article') !== null)
    .map((h) => h.textContent?.trim())

afterEach(() => vi.restoreAllMocks())

describe('ManualPage (RF-AYU-04, N-189)', () => {
  test('el auxiliar ve la portada con la institución, el índice y sus capítulos en orden', async () => {
    const consulta = vi
      .spyOn(servicioOrganizacion, 'consultarInstitucion')
      .mockResolvedValue(INSTITUCION)
    mostrar('/ayuda/manual', { ...ADMIN, roles: ['AUXILIAR'] })

    expect(screen.getByRole('heading', { level: 1, name: /Manual de uso/ })).toBeInTheDocument()
    expect(await screen.findByText(INSTITUCION.nombre_ie)).toBeInTheDocument()
    expect(screen.getByText(INSTITUCION.codigo_modular)).toBeInTheDocument()
    // UGEL y DRE tal como están guardadas, sin prefijo repetido.
    expect(
      screen.getByText(`${INSTITUCION.ugel_nombre} · ${INSTITUCION.dre_nombre}`),
    ).toBeInTheDocument()
    expect(screen.getByText('Manual del auxiliar', { selector: 'p' })).toBeInTheDocument()
    expect(consulta).toHaveBeenCalledTimes(1)

    const indice = screen.getByRole('navigation', { name: 'Índice' })
    expect(within(indice).getByRole('link', { name: 'Escáner QR' })).toHaveAttribute(
      'href',
      '#capitulo-escaner',
    )
    const secciones = titulos()
    expect(secciones[0]).toBe('Ingresar y recuperar la contraseña')
    expect(secciones).toContain('Escáner QR')
    expect(secciones).not.toContain('Personal')
    expect(secciones).not.toContain('Mi familia')
    const captura = screen.getByRole('img', { name: /escáner/i })
    expect(captura).toHaveAttribute('src', '/capturas/escaner.png')
    // En el manual las imágenes no son perezosas: al imprimir saldrían en blanco.
    expect(captura).toHaveAttribute('loading', 'eager')
  })

  test('el administrador elige el perfil con ?rol= y por defecto tiene el completo con Familia', async () => {
    vi.spyOn(servicioOrganizacion, 'consultarInstitucion').mockResolvedValue(INSTITUCION)
    const { unmount } = mostrar('/ayuda/manual?rol=docente', ADMIN)
    expect(await screen.findByText('Manual del docente', { selector: 'p' })).toBeInTheDocument()
    expect(titulos()).toContain('Asistencia del día')
    expect(titulos()).not.toContain('Escáner QR')
    expect(screen.getByRole('combobox', { name: 'Perfil del manual' })).toHaveValue('docente')
    unmount()

    mostrar('/ayuda/manual', ADMIN)
    expect(await screen.findByText('Manual completo', { selector: 'p' })).toBeInTheDocument()
    expect(titulos()).toContain('Mi familia')
    expect(titulos()).toContain('Horarios')
  })

  test('el auxiliar no puede pedir otro perfil ni ve el selector', async () => {
    vi.spyOn(servicioOrganizacion, 'consultarInstitucion').mockResolvedValue(INSTITUCION)
    mostrar('/ayuda/manual?rol=admin', { ...ADMIN, roles: ['AUXILIAR'] })
    expect(await screen.findByText('Manual del auxiliar', { selector: 'p' })).toBeInTheDocument()
    expect(screen.queryByRole('combobox', { name: 'Perfil del manual' })).toBeNull()
    expect(titulos()).not.toContain('Personal')
  })

  test('sin datos de la institución, la portada usa el nombre fijo y el manual se muestra igual', async () => {
    vi.spyOn(servicioOrganizacion, 'consultarInstitucion').mockRejectedValue(new Error('caída'))
    mostrar('/ayuda/manual', { ...ADMIN, roles: ['AUXILIAR'] })
    expect(await screen.findByText(/Alfonso Ugarte/)).toBeInTheDocument()
    expect(titulos()).toContain('Escáner QR')
  })

  test('la familia tiene su manual sin consultar la institución', () => {
    const consulta = vi.spyOn(servicioOrganizacion, 'consultarInstitucion')
    mostrar('/familia/ayuda/manual', FAMILIA)
    expect(screen.getByText('Manual para las familias')).toBeInTheDocument()
    expect(screen.getByText(/Alfonso Ugarte/)).toBeInTheDocument()
    expect(titulos()).toContain('Mi familia')
    expect(titulos()).not.toContain('Inicio')
    expect(consulta).not.toHaveBeenCalled()
  })

  test('sin sesión, el manual público trae solo los capítulos públicos', () => {
    mostrar('/ayuda/familias/manual', null)
    expect(screen.getByText('Manual para las familias')).toBeInTheDocument()
    expect(titulos()).toContain('Crear la cuenta de familia')
    expect(titulos()).not.toContain('Asistencia de mi hijo')
    expect(titulos()).not.toContain('Escáner QR')
  })

  test('«Imprimir o guardar como PDF» llama a la impresión del navegador', async () => {
    vi.spyOn(servicioOrganizacion, 'consultarInstitucion').mockResolvedValue(INSTITUCION)
    const imprimir = vi.spyOn(window, 'print').mockImplementation(() => {})
    mostrar('/ayuda/manual', { ...ADMIN, roles: ['AUXILIAR'] })
    await userEvent.click(screen.getByRole('button', { name: 'Imprimir o guardar como PDF' }))
    expect(imprimir).toHaveBeenCalledTimes(1)
  })
})
