import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, test, vi } from 'vitest'

import { supabase } from '../../lib/supabase'
import { servicioFamilia } from '../../services/familia'
import type { MisDatos } from '../../types/familia'
import { ADMIN, renderizarAutenticado } from '../organizacion/pruebas'
import { MisDatosPage } from './MisDatosPage'

const DATOS: MisDatos = {
  nombres: 'Rosa',
  apellidos: 'Prueba',
  correo: 'rosa@familia.pe',
  correo_pendiente: null,
  correo_editable: true,
  tipo_documento: 'DNI',
  numero_documento: '41234567',
  telefono: '987654321',
  actualizado_en: '2026-11-11T21:00:00Z',
}
const FAMILIA = { ...ADMIN, tipo: 'FAMILIA' as const, roles: [], apoderado: true }

afterEach(() => vi.restoreAllMocks())

describe('MisDatosPage (N-213)', () => {
  test('muestra los datos y cambia el celular, pero no el nombre ni el documento', async () => {
    vi.spyOn(servicioFamilia, 'misDatos').mockResolvedValue(DATOS)
    const cambiar = vi
      .spyOn(servicioFamilia, 'cambiarTelefono')
      .mockResolvedValue({ ...DATOS, telefono: '923456789' })
    renderizarAutenticado(<MisDatosPage />, FAMILIA, '/familia/mis-datos')

    const datos = await screen.findByRole('region', { name: 'Tus datos' })
    expect(datos).toHaveTextContent('41234567')
    expect(within(datos).queryByRole('textbox')).toBeNull()
    expect(datos).toHaveTextContent(/Pide a la tutora o al auxiliar/)

    const celular = screen.getByLabelText('Tu celular')
    await userEvent.clear(celular)
    await userEvent.type(celular, '81234')
    await userEvent.click(screen.getByRole('button', { name: 'Guardar celular' }))
    expect(screen.getByText('Tu celular debe tener 9 dígitos y empezar con 9.')).toBeInTheDocument()
    expect(cambiar).not.toHaveBeenCalled()

    await userEvent.clear(celular)
    await userEvent.type(celular, '+51 923 456 789')
    await userEvent.click(screen.getByRole('button', { name: 'Guardar celular' }))
    expect(await screen.findByText('Celular actualizado.')).toBeInTheDocument()
    expect(cambiar).toHaveBeenCalledWith(expect.any(String), '923456789')
  })

  test('el correo se cambia con un enlace a cada correo', async () => {
    vi.spyOn(servicioFamilia, 'misDatos').mockResolvedValue(DATOS)
    const actualizar = vi
      .spyOn(supabase.auth, 'updateUser')
      .mockResolvedValue({ data: { user: null }, error: null } as never)
    renderizarAutenticado(<MisDatosPage />, FAMILIA, '/familia/mis-datos')

    const correo = await screen.findByLabelText('Correo nuevo')
    await userEvent.type(correo, 'rosa@familia.pe')
    await userEvent.click(screen.getByRole('button', { name: 'Cambiar correo' }))
    expect(screen.getByText('Es el mismo correo que ya tienes.')).toBeInTheDocument()

    await userEvent.clear(correo)
    await userEvent.type(correo, 'rosa.nueva@familia.pe')
    await userEvent.click(screen.getByRole('button', { name: 'Cambiar correo' }))
    expect(await screen.findByText(/Te enviamos un enlace a tu correo actual/)).toBeInTheDocument()
    expect(actualizar).toHaveBeenCalledWith(
      { email: 'rosa.nueva@familia.pe' },
      { emailRedirectTo: `${window.location.origin}/confirmar-correo` },
    )
  })

  test('con un cambio pendiente lo avisa, y una cuenta del personal no cambia su correo aquí', async () => {
    vi.spyOn(servicioFamilia, 'misDatos').mockResolvedValue({
      ...DATOS,
      correo_pendiente: 'rosa.nueva@familia.pe',
      correo_editable: false,
    })
    renderizarAutenticado(<MisDatosPage />, ADMIN, '/mi-familia/mis-datos')

    expect(
      await screen.findByText(/Falta confirmar el cambio a rosa.nueva@familia.pe/),
    ).toBeInTheDocument()
    expect(screen.queryByLabelText('Correo nuevo')).toBeNull()
    expect(screen.getByText(/lo cambia el administrador/)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Mi familia' })).toHaveAttribute('href', '/mi-familia')
  })
})
