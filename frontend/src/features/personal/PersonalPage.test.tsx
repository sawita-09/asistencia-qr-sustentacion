import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { afterEach, describe, expect, test, vi } from 'vitest'

import { ContextoSesion, type ValorSesion } from '../../auth/contexto'
import { servicioPersonal } from '../../services/personal'
import type { CuentaActual, Personal } from '../../types/acceso'
import { PersonalPage } from './PersonalPage'

const YO: CuentaActual = {
  id: 'admin-1',
  tipo: 'PERSONAL',
  nombres: 'María',
  apellidos: 'Gómez',
  correo: 'directora@prueba.pe',
  roles: ['ADMIN'],
  sesion_vence_en: '2026-10-19T21:00:00Z',
}

function persona(cambios: Partial<Personal>): Personal {
  return {
    id: 'p-1',
    nombres: 'Ana',
    apellidos: 'Ruiz',
    correo: 'ana@prueba.pe',
    roles: ['AUXILIAR'],
    estado: 'ACTIVA',
    activacion_pendiente: false,
    ultimo_ingreso: null,
    creada_en: '2026-10-19T20:00:00Z',
    ...cambios,
  }
}

function renderizar() {
  const valor: ValorSesion = {
    sesion: { estado: 'autenticado', cuenta: YO },
    ingresar: vi.fn(),
    completarIngreso: vi.fn(),
    cerrarSesion: vi.fn(),
    reintentar: vi.fn(),
  }
  render(
    <ContextoSesion.Provider value={valor}>
      <MemoryRouter>
        <PersonalPage />
      </MemoryRouter>
    </ContextoSesion.Provider>,
  )
}

afterEach(() => {
  vi.restoreAllMocks()
})

describe('PersonalPage', () => {
  test('lista el personal con su estado y roles', async () => {
    vi.spyOn(servicioPersonal, 'listar').mockResolvedValue({
      total: 2,
      limite: 20,
      desplazamiento: 0,
      filas: [
        persona({ id: 'admin-1', nombres: 'María', apellidos: 'Gómez', roles: ['ADMIN'] }),
        persona({ activacion_pendiente: true }),
      ],
    })
    renderizar()

    const tabla = await screen.findByRole('table')
    expect(within(tabla).getByText('Ruiz, Ana')).toBeInTheDocument()
    expect(within(tabla).getByText('Invitación pendiente')).toBeInTheDocument()
    expect(screen.getByText('Mostrando 1–2 de 2')).toBeInTheDocument()
  })

  test('no permite desactivar la propia cuenta', async () => {
    vi.spyOn(servicioPersonal, 'listar').mockResolvedValue({
      total: 1,
      limite: 20,
      desplazamiento: 0,
      filas: [persona({ id: 'admin-1', nombres: 'María', apellidos: 'Gómez', roles: ['ADMIN'] })],
    })
    renderizar()

    const tabla = await screen.findByRole('table')
    expect(within(tabla).getByRole('button', { name: 'Desactivar a María Gómez' })).toBeDisabled()
  })

  test('invita con operation_id y muestra la confirmación', async () => {
    vi.spyOn(servicioPersonal, 'listar').mockResolvedValue({
      total: 0,
      limite: 20,
      desplazamiento: 0,
      filas: [],
    })
    const invitar = vi
      .spyOn(servicioPersonal, 'invitar')
      .mockResolvedValue(persona({ correo: 'nueva@prueba.pe', activacion_pendiente: true }))
    renderizar()

    await screen.findByText('Todavía no hay personal registrado.')
    await userEvent.click(screen.getByRole('button', { name: 'Invitar personal' }))
    const dialogo = screen.getByRole('dialog')
    await userEvent.type(within(dialogo).getByLabelText('Correo electrónico'), 'nueva@prueba.pe')
    await userEvent.type(within(dialogo).getByLabelText('Nombres'), 'Lucía')
    await userEvent.type(within(dialogo).getByLabelText('Apellidos'), 'Ramos')
    await userEvent.click(within(dialogo).getByRole('checkbox', { name: /Docente/ }))
    await userEvent.click(within(dialogo).getByRole('button', { name: 'Enviar invitación' }))

    expect(await screen.findByText('Invitación enviada a nueva@prueba.pe.')).toBeInTheDocument()
    const [operationId, datos] = invitar.mock.calls[0]!
    expect(operationId).toMatch(/^[0-9a-f-]{36}$/)
    expect(datos).toEqual({
      correo: 'nueva@prueba.pe',
      nombres: 'Lucía',
      apellidos: 'Ramos',
      roles: ['DOCENTE'],
    })
  })

  test('la invitación valida los datos antes de enviar', async () => {
    vi.spyOn(servicioPersonal, 'listar').mockResolvedValue({
      total: 0,
      limite: 20,
      desplazamiento: 0,
      filas: [],
    })
    const invitar = vi.spyOn(servicioPersonal, 'invitar')
    renderizar()

    await screen.findByText('Todavía no hay personal registrado.')
    await userEvent.click(screen.getByRole('button', { name: 'Invitar personal' }))
    const dialogo = screen.getByRole('dialog')
    await userEvent.type(within(dialogo).getByLabelText('Correo electrónico'), 'akjkdsd')
    await userEvent.click(within(dialogo).getByRole('button', { name: 'Enviar invitación' }))

    expect(within(dialogo).getByText(/Escribe un correo válido/)).toBeInTheDocument()
    expect(within(dialogo).getByText('Elige al menos un rol.')).toBeInTheDocument()
    expect(invitar).not.toHaveBeenCalled()
  })
})
