import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, test, vi } from 'vitest'

import { servicioOrganizacion } from '../../services/organizacion'
import { CAMPOS_INSTITUCION } from '../../types/organizacion'
import { cambiosInstitucion } from './institucion'
import { InstitucionPage } from './InstitucionPage'
import { INSTITUCION, renderizarAutenticado } from './pruebas'

afterEach(() => {
  vi.restoreAllMocks()
})

describe('cambiosInstitucion', () => {
  test('solo devuelve los campos que cambiaron, sin espacios sobrantes', () => {
    const formulario = Object.fromEntries(
      Object.entries(INSTITUCION).filter(([k]) => k !== 'zona_horaria' && k !== 'actualizado_en'),
    ) as Parameters<typeof cambiosInstitucion>[1]
    expect(cambiosInstitucion(INSTITUCION, formulario)).toEqual({})
    expect(cambiosInstitucion(INSTITUCION, { ...formulario, turno: ' Tarde ' })).toEqual({
      turno: 'Tarde',
    })
  })
})

describe('InstitucionPage', () => {
  test('agrupa todos los campos en secciones, sin perder ninguno', async () => {
    vi.spyOn(servicioOrganizacion, 'consultarInstitucion').mockResolvedValue(INSTITUCION)
    renderizarAutenticado(<InstitucionPage />)

    const ubicacion = await screen.findByRole('group', { name: 'Ubicación' })
    expect(within(ubicacion).getByLabelText('Distrito')).toBeInTheDocument()
    expect(
      within(screen.getByRole('group', { name: 'DRE y UGEL' })).getByLabelText('Nombre de la UGEL'),
    ).toBeInTheDocument()
    for (const { etiqueta } of CAMPOS_INSTITUCION) {
      expect(screen.getByLabelText(etiqueta)).toBeInTheDocument()
    }
    expect(screen.getByRole('region', { name: 'Preferencias regionales' })).toHaveTextContent(
      INSTITUCION.zona_horaria,
    )
  })

  test('muestra el uso de la base frente al límite del plan (N-192)', async () => {
    vi.spyOn(servicioOrganizacion, 'consultarInstitucion').mockResolvedValue(INSTITUCION)
    vi.spyOn(servicioOrganizacion, 'almacenamiento').mockResolvedValue({
      bytes: 367001600,
      limite_bytes: 524288000,
      porcentaje: 70,
      umbral_porcentaje: 70,
      encima: true,
      // 01:45 UTC del 30 es la noche del 29 en Lima (W3).
      medido_en: '2026-10-30T01:45:00Z',
    })
    renderizarAutenticado(<InstitucionPage />)

    // La sección existe desde el inicio («Midiendo…»): se espera al dato.
    await screen.findByText(/70 % del límite del plan/)
    const seccion = screen.getByRole('region', { name: 'Almacenamiento' })
    expect(seccion).toHaveTextContent(/350 MB de 500 MB/)
    expect(seccion).toHaveTextContent(/Última medición: 29 oct\. 2026/)
    expect(within(seccion).getByRole('progressbar')).toHaveAttribute('aria-valuenow', '70')
    expect(seccion).toHaveTextContent(/exportación y limpieza de años cerrados/)
  })

  test('envía solo los cambios con su motivo', async () => {
    vi.spyOn(servicioOrganizacion, 'consultarInstitucion').mockResolvedValue(INSTITUCION)
    const actualizar = vi
      .spyOn(servicioOrganizacion, 'actualizarInstitucion')
      .mockResolvedValue({ ...INSTITUCION, turno: 'Tarde' })
    renderizarAutenticado(<InstitucionPage />)

    const turno = await screen.findByLabelText('Turno')
    expect(screen.getByRole('button', { name: 'Guardar cambios' })).toBeDisabled()
    await userEvent.clear(turno)
    await userEvent.type(turno, 'Tarde')
    await userEvent.click(screen.getByRole('button', { name: 'Guardar cambios' }))
    expect(screen.getByRole('alert')).toHaveTextContent('Indica el motivo')
    expect(actualizar).not.toHaveBeenCalled()

    await userEvent.type(screen.getByLabelText('Motivo del cambio'), 'Cambio de turno')
    await userEvent.click(screen.getByRole('button', { name: 'Guardar cambios' }))

    expect(await screen.findByText('Información institucional actualizada.')).toBeInTheDocument()
    expect(actualizar.mock.calls[0]!.slice(1)).toEqual([{ turno: 'Tarde' }, 'Cambio de turno'])
  })
})
