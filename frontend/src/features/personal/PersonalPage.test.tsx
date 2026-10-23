import { act, fireEvent, render, screen, within } from '@testing-library/react'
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
  apoderado: false,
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

  test('sobre la cuenta propia no permite añadirse roles ni quitarse ADMIN', async () => {
    vi.spyOn(servicioPersonal, 'listar').mockResolvedValue({
      total: 1,
      limite: 20,
      desplazamiento: 0,
      filas: [
        persona({
          id: 'admin-1',
          nombres: 'María',
          apellidos: 'Gómez',
          roles: ['ADMIN', 'DOCENTE'],
        }),
      ],
    })
    renderizar()

    await screen.findByRole('table')
    await userEvent.click(screen.getAllByRole('button', { name: 'Roles de María Gómez' })[0]!)
    const dialogo = screen.getByRole('dialog')

    expect(within(dialogo).getByRole('checkbox', { name: /Administrador/ })).toBeDisabled()
    expect(within(dialogo).getByRole('checkbox', { name: /Auxiliar/ })).toBeDisabled()
    expect(within(dialogo).getByText(/No puedes asignarte este rol/)).toBeInTheDocument()
    // El rol propio distinto de ADMIN sí se puede quitar.
    expect(within(dialogo).getByRole('checkbox', { name: /Docente/ })).toBeEnabled()
  })

  test('corregir datos exige motivo y lo envía', async () => {
    vi.spyOn(servicioPersonal, 'listar').mockResolvedValue({
      total: 1,
      limite: 20,
      desplazamiento: 0,
      filas: [persona({})],
    })
    const actualizar = vi
      .spyOn(servicioPersonal, 'actualizarDatos')
      .mockResolvedValue(persona({ apellidos: 'Ruiz Díaz' }))
    renderizar()

    await screen.findByRole('table')
    await userEvent.click(screen.getAllByRole('button', { name: 'Corregir datos de Ana Ruiz' })[0]!)
    const dialogo = screen.getByRole('dialog')
    await userEvent.clear(within(dialogo).getByLabelText('Apellidos'))
    await userEvent.type(within(dialogo).getByLabelText('Apellidos'), 'Ruiz Díaz')
    await userEvent.click(within(dialogo).getByRole('button', { name: 'Guardar' }))
    expect(within(dialogo).getByText(/Indica el motivo/)).toBeInTheDocument()
    expect(actualizar).not.toHaveBeenCalled()

    await userEvent.type(
      within(dialogo).getByLabelText('Motivo de la corrección'),
      'Apellido incompleto',
    )
    await userEvent.click(within(dialogo).getByRole('button', { name: 'Guardar' }))

    expect(await screen.findByText('Datos de Ana actualizados.')).toBeInTheDocument()
    expect(actualizar.mock.calls[0]![2]).toEqual({
      nombres: 'Ana',
      apellidos: 'Ruiz Díaz',
      motivo: 'Apellido incompleto',
    })
  })

  test('el diálogo no se puede cerrar mientras la escritura sigue en curso', async () => {
    vi.spyOn(servicioPersonal, 'listar').mockResolvedValue({
      total: 1,
      limite: 20,
      desplazamiento: 0,
      filas: [persona({})],
    })
    let resolver: (valor: Personal) => void = () => {}
    vi.spyOn(servicioPersonal, 'actualizarRoles').mockReturnValue(
      new Promise<Personal>((res) => {
        resolver = res
      }),
    )
    renderizar()

    await screen.findByRole('table')
    await userEvent.click(screen.getAllByRole('button', { name: 'Roles de Ana Ruiz' })[0]!)
    const dialogo = screen.getByRole('dialog')
    await userEvent.click(within(dialogo).getByRole('checkbox', { name: /Docente/ }))
    await userEvent.type(within(dialogo).getByLabelText('Motivo del cambio'), 'Nueva función')
    await userEvent.click(within(dialogo).getByRole('button', { name: 'Guardar roles' }))

    expect(within(dialogo).getByRole('button', { name: 'Cerrar' })).toBeDisabled()
    expect(within(dialogo).getByRole('button', { name: 'Cancelar' })).toBeDisabled()
    fireEvent(dialogo, new Event('cancel', { cancelable: true }))
    expect(dialogo).toHaveAttribute('open')

    await act(async () => {
      resolver(persona({ roles: ['AUXILIAR', 'DOCENTE'] }))
    })

    expect(await screen.findByText('Roles de Ana actualizados.')).toBeInTheDocument()
    // Un <dialog> cerrado deja de ser accesible.
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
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
