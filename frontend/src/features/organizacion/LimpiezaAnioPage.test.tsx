import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Route, Routes } from 'react-router'
import { afterEach, describe, expect, test, vi } from 'vitest'

import * as archivos from '../../lib/archivos'
import { servicioOrganizacion } from '../../services/organizacion'
import type { LimpiezaVistaPrevia } from '../../types/organizacion'
import { LimpiezaAnioPage } from './LimpiezaAnioPage'
import { ANIO_2026, renderizarAutenticado } from './pruebas'

const CERRADO = { ...ANIO_2026, id: 'anio-2023', anio: 2023, estado: 'CERRADO' as const }
const EXPORTACION = {
  id: 'exp-1',
  huella: 'ab'.repeat(32),
  bytes: 12345,
  archivos: 4,
  generada_en: '2026-10-29T12:00:00Z',
}
const VISTA: LimpiezaVistaPrevia = {
  anio: { ...CERRADO, limpiado_en: null, limpiado_por: null, exportacion_id: null },
  elegible: true,
  motivo_no_elegible: null,
  cerrados_posteriores: 2,
  requeridos: 2,
  por_borrar: { hechos: 120, estados: 118, cierres_diarios: 40, justificaciones: 3 },
  por_seudonimizar: 60,
  se_conservan: { estudiantes: 30, cierres_mensuales: 2, aulas: 1 },
  exportaciones: [],
}

function mostrar(vista: LimpiezaVistaPrevia) {
  const consulta = vi.spyOn(servicioOrganizacion, 'vistaPreviaLimpieza').mockResolvedValue(vista)
  renderizarAutenticado(
    <Routes>
      <Route path="/organizacion/anios/:id/limpieza" element={<LimpiezaAnioPage />} />
    </Routes>,
    undefined,
    `/organizacion/anios/${vista.anio.id}/limpieza`,
  )
  return consulta
}

afterEach(() => vi.restoreAllMocks())

describe('LimpiezaAnioPage (N-191)', () => {
  test('un año en conservación no se puede limpiar, pero sí exportar', async () => {
    mostrar({
      ...VISTA,
      elegible: false,
      motivo_no_elegible: 'conservacion',
      cerrados_posteriores: 1,
    })

    expect(
      await screen.findByRole('heading', { level: 1, name: 'Exportar y limpiar el año 2023' }),
    ).toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent(
      /política de conservación de la institución/,
    )
    expect(screen.getByRole('button', { name: 'Exportar reportes del año' })).toBeEnabled()
    expect(screen.queryByRole('button', { name: 'Limpiar el año' })).toBeNull()
    // La vista previa muestra lo que se borraría y lo que se conserva.
    expect(screen.getByText('Hechos de asistencia')).toBeInTheDocument()
    expect(screen.getByText('120')).toBeInTheDocument()
    expect(screen.getByText(/30 estudiantes/)).toBeInTheDocument()
  })

  test('exporta, registra la huella y después limpia con exportación, declaración, año y motivo', async () => {
    const consulta = mostrar(VISTA)
    const exportar = vi.spyOn(servicioOrganizacion, 'exportarAnio').mockResolvedValue({
      blob: new Blob(['zip']),
      nombre: 'exportacion-anio-2023-abababab.zip',
      exportacionId: 'exp-1',
      huella: EXPORTACION.huella,
    })
    const guardar = vi.spyOn(archivos, 'guardarArchivo').mockImplementation(() => {})
    const limpiar = vi.spyOn(servicioOrganizacion, 'limpiarAnio').mockResolvedValue({
      anio: {
        ...CERRADO,
        limpiado_en: '2026-10-29T12:30:00Z',
        limpiado_por: 'admin-1',
        exportacion_id: 'exp-1',
      },
      borrado: { hechos: 120, estados: 118 },
      seudonimizadas: 60,
      resumen_filas: 2,
      exportacion_id: 'exp-1',
    })
    // Sin exportación todavía no se puede limpiar.
    expect(await screen.findByRole('button', { name: 'Limpiar el año' })).toBeDisabled()

    consulta.mockResolvedValue({ ...VISTA, exportaciones: [EXPORTACION] })
    await userEvent.click(screen.getByRole('button', { name: 'Exportar reportes del año' }))
    expect(exportar).toHaveBeenCalledWith(expect.any(String), 'anio-2023')
    expect(guardar).toHaveBeenCalledWith(expect.any(Blob), 'exportacion-anio-2023-abababab.zip')
    expect(await screen.findByText(/Huella SHA-256/)).toBeInTheDocument()
    expect(screen.getByText(EXPORTACION.huella)).toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: 'Limpiar el año' }))
    const dialogo = screen.getByRole('dialog', { name: 'Limpiar el año 2023' })
    const confirmar = within(dialogo).getByRole('button', { name: 'Limpiar el año' })
    await userEvent.type(
      within(dialogo).getByLabelText('Motivo'),
      'Política de conservación ratificada',
    )
    const campoAnio = within(dialogo).getByLabelText('Escribe el año para confirmar')
    const casilla = within(dialogo).getByLabelText(/Archivé esta exportación fuera del sistema/)
    // Con la declaración pero el año equivocado no se envía.
    await userEvent.click(casilla)
    await userEvent.type(campoAnio, '2022')
    await userEvent.click(confirmar)
    expect(limpiar).not.toHaveBeenCalled()
    // Con el año correcto pero sin la declaración de archivo, tampoco.
    await userEvent.clear(campoAnio)
    await userEvent.type(campoAnio, '2023')
    await userEvent.click(casilla)
    await userEvent.click(confirmar)
    expect(limpiar).not.toHaveBeenCalled()
    // Con todo: se envía.
    await userEvent.click(casilla)
    await userEvent.click(confirmar)

    expect(limpiar).toHaveBeenCalledWith(expect.any(String), 'anio-2023', {
      exportacion_id: 'exp-1',
      motivo: 'Política de conservación ratificada',
      archivada: true,
    })
    expect(await screen.findByText(/Año 2023 limpiado/)).toBeInTheDocument()
    expect(screen.getByText(/60 filas de instantáneas seudonimizadas/)).toBeInTheDocument()
  })

  test('un año ya limpiado solo informa y no ofrece acciones', async () => {
    mostrar({
      ...VISTA,
      anio: {
        ...CERRADO,
        limpiado_en: '2026-10-29T12:30:00Z',
        limpiado_por: 'admin-1',
        exportacion_id: 'exp-1',
      },
      elegible: false,
      motivo_no_elegible: 'ya_limpiado',
      exportaciones: [EXPORTACION],
    })
    expect(await screen.findByText(/ya fue limpiado/i)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Exportar reportes del año' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Limpiar el año' })).toBeNull()
  })

  test('el administrador cambia la política de conservación con motivo (N-224)', async () => {
    const consulta = mostrar({
      ...VISTA,
      elegible: false,
      motivo_no_elegible: 'conservacion',
      cerrados_posteriores: 1,
    })
    const establecer = vi
      .spyOn(servicioOrganizacion, 'establecerConservacion')
      .mockResolvedValue({ anios_cerrados_conservados: 1 })
    const usuario = userEvent.setup()

    const lista = await screen.findByRole('combobox', { name: 'Se conserva en línea' })
    expect(lista).toHaveValue('2')
    const cambiar = screen.getByRole('button', { name: 'Cambiar la política' })
    // Sin elegir otra opción no hay nada que cambiar.
    expect(cambiar).toBeDisabled()

    await usuario.selectOptions(lista, 'El año en curso y el último año cerrado')
    await usuario.click(cambiar)
    const dialogo = await screen.findByRole('dialog')
    expect(dialogo).toHaveTextContent(/el año en curso y el último año cerrado/)
    await usuario.click(within(dialogo).getByRole('button', { name: 'Cambiar la política' }))
    // Sin motivo no se envía.
    expect(establecer).not.toHaveBeenCalled()
    await usuario.type(within(dialogo).getByLabelText(/Motivo/), 'Decisión de la Dirección')
    await usuario.click(within(dialogo).getByRole('button', { name: 'Cambiar la política' }))

    expect(establecer).toHaveBeenCalledWith(1, 'Decisión de la Dirección')
    // Tras el cambio se vuelve a pedir la vista previa: la elegibilidad puede haber cambiado.
    await vi.waitFor(() => expect(consulta).toHaveBeenCalledTimes(2))
  })
})
