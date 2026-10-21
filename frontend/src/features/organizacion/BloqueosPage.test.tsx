import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, test, vi } from 'vitest'

import { servicioOrganizacion } from '../../services/organizacion'
import { servicioReglas } from '../../services/reglasOperativas'
import type { ReglaOperativa } from '../../types/reglasOperativas'
import { BloqueosPage } from './BloqueosPage'
import { ADMIN, ANIO_2026, AULA_1A, renderizarAutenticado } from './pruebas'

const BLOQUEO: ReglaOperativa = {
  id: 'b-1',
  operacion: 'INGRESO',
  medio: 'AMBOS',
  alcance: 'GRADO',
  grado: 1,
  aula_id: null,
  aula: null,
  desde: '2026-10-20T13:00:00Z',
  hasta: null,
  motivo: 'Simulacro de sismo',
  creado_en: '2026-10-20T13:00:00Z',
  creado_por: 'María Gómez',
  terminado_en: null,
  motivo_termino: null,
}

function preparar(bloqueos: ReglaOperativa[] = [BLOQUEO]) {
  vi.spyOn(servicioOrganizacion, 'listarAnios').mockResolvedValue([ANIO_2026])
  vi.spyOn(servicioOrganizacion, 'listarAulas').mockResolvedValue([AULA_1A])
  vi.spyOn(servicioReglas, 'listar').mockResolvedValue({
    generado_en: '2026-10-20T14:00:00Z',
    bloqueos,
    habilitaciones: [],
  })
}

afterEach(() => vi.restoreAllMocks())

describe('BloqueosPage', () => {
  test('el auxiliar consulta sin acciones', async () => {
    preparar()
    renderizarAutenticado(<BloqueosPage />, { ...ADMIN, roles: ['AUXILIAR'] })
    expect(await screen.findByText(/Ingreso · QR y manual · 1.º grado/)).toBeInTheDocument()
    expect(screen.getByText('Vigente')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Nuevo bloqueo' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Terminar' })).toBeNull()
  })

  test('el administrador crea una habilitación por aula en hora de Lima', async () => {
    preparar([])
    const habilitar = vi.spyOn(servicioReglas, 'habilitar').mockResolvedValue(BLOQUEO)
    renderizarAutenticado(<BloqueosPage />)

    await userEvent.click(await screen.findByRole('button', { name: 'Nueva habilitación' }))
    const dialogo = screen.getByRole('dialog', { name: 'Nueva habilitación' })
    expect(
      within(within(dialogo).getByLabelText('Operación')).queryByRole('option', {
        name: /Retorno/,
      }),
    ).toBeNull()
    await userEvent.type(within(dialogo).getByLabelText('Motivo'), 'Bus escolar averiado')
    await userEvent.click(within(dialogo).getByRole('button', { name: 'Registrar' }))
    expect(within(dialogo).getByText('Elige la operación.')).toBeInTheDocument()

    await userEvent.selectOptions(within(dialogo).getByLabelText('Operación'), 'INGRESO')
    await userEvent.selectOptions(within(dialogo).getByLabelText('Medio'), 'QR')
    await userEvent.selectOptions(within(dialogo).getByLabelText('Alcance'), 'AULA')
    await userEvent.selectOptions(await within(dialogo).findByLabelText('Aula'), AULA_1A.id)
    await userEvent.click(within(dialogo).getByRole('button', { name: 'Registrar' }))
    expect(
      within(dialogo).getByText('Indica hasta cuándo rige la habilitación.'),
    ).toBeInTheDocument()

    await userEvent.type(within(dialogo).getByLabelText('Hasta'), '2026-10-20T09:00')
    await userEvent.click(within(dialogo).getByRole('button', { name: 'Registrar' }))

    expect(habilitar.mock.calls[0]![1]).toEqual({
      operacion: 'INGRESO',
      medio: 'QR',
      alcance: 'AULA',
      grado: null,
      aula_id: AULA_1A.id,
      desde: null,
      hasta: '2026-10-20T09:00:00-05:00',
      motivo: 'Bus escolar averiado',
    })
    expect(await screen.findByText('Habilitación registrada.')).toBeInTheDocument()
  })

  test('el administrador termina un bloqueo con motivo', async () => {
    preparar()
    const terminar = vi.spyOn(servicioReglas, 'terminarBloqueo').mockResolvedValue({
      ...BLOQUEO,
      terminado_en: '2026-10-20T14:05:00Z',
      motivo_termino: 'Fin del simulacro',
    })
    renderizarAutenticado(<BloqueosPage />)

    await userEvent.click(await screen.findByRole('button', { name: 'Terminar' }))
    const dialogo = screen.getByRole('dialog', { name: 'Terminar el bloqueo' })
    await userEvent.type(within(dialogo).getByLabelText('Motivo'), 'Fin del simulacro')
    await userEvent.click(within(dialogo).getByRole('button', { name: 'Terminar' }))
    expect(terminar).toHaveBeenCalledWith(expect.any(String), 'b-1', 'Fin del simulacro')
  })
})
