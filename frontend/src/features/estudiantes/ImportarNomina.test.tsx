import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, test, vi } from 'vitest'

import { ErrorApi } from '../../services/api'
import { servicioImportaciones } from '../../services/importaciones'
import { servicioOrganizacion } from '../../services/organizacion'
import type { FilaVistaPrevia, VistaPrevia } from '../../types/importaciones'
import { ANIO_2026, AULA_1A, renderizarAutenticado } from '../organizacion/pruebas'
import { ImportarNominaPage } from './ImportarNominaPage'

// Datos ficticios.
const AULA_5A = { ...AULA_1A, id: 'aula-5a', grado: 5, nombre: '5.º A' }

const fila = (orden: number, cambios: Partial<FilaVistaPrevia> = {}): FilaVistaPrevia => ({
  orden,
  clasificacion: 'VALIDA',
  accion: 'REGISTRAR',
  motivo: null,
  mensaje: null,
  estudiante: null,
  datos: {
    apellidos: `APELLIDO${orden}`,
    nombres: 'Nombre',
    tipo_documento: 'DNI',
    numero_documento: `0000000${orden}`,
    fecha_nacimiento: '2011-05-01',
    situacion: 'P',
  },
  repetida_en: [],
  ...cambios,
})

const VISTA: VistaPrevia = {
  huella: 'a'.repeat(64),
  encabezado: {
    anio: 2026,
    numero_ie: '88021',
    nombre_ie: 'ALFONSO UGARTE',
    codigo_modular: '1002096',
    nivel: 'SEC',
    modalidad: 'EBR',
    grado: '5',
    seccion: 'A',
    inicio: '2026-03-16',
    fin: '2026-12-18',
  },
  resumen: { hombres: 1, mujeres: 2, total: 3, repetidas: 1, paginas: 2 },
  aula: AULA_5A,
  fecha_propuesta: '2026-03-16',
  filas: [
    fila(1),
    fila(2, { clasificacion: 'EN_CONFLICTO', accion: null, mensaje: 'Ya tiene otra aula.' }),
    fila(3),
  ],
  conteos: { VALIDA: 2, EN_CONFLICTO: 1 },
}

function preparar() {
  vi.spyOn(servicioOrganizacion, 'listarAnios').mockResolvedValue([ANIO_2026])
  vi.spyOn(servicioOrganizacion, 'listarAulas').mockResolvedValue([AULA_5A])
}

async function leerNomina(usuario: ReturnType<typeof userEvent.setup>, archivo: File) {
  await screen.findByRole('option', { name: '5.º A' })
  await usuario.selectOptions(screen.getByLabelText('Aula'), AULA_5A.id)
  await usuario.upload(screen.getByLabelText('Archivo PDF'), archivo)
  await usuario.click(screen.getByRole('button', { name: /Leer nómina/ }))
}

afterEach(() => {
  vi.restoreAllMocks()
})

describe('ImportarNominaPage', () => {
  test('vista previa, elección explícita y confirmación con el mismo archivo', async () => {
    preparar()
    const previsualizar = vi.spyOn(servicioImportaciones, 'previsualizar').mockResolvedValue(VISTA)
    const confirmar = vi.spyOn(servicioImportaciones, 'confirmar').mockResolvedValue({
      lote_id: 'lote-1',
      aula: AULA_5A,
      resumen: {
        filas: 3,
        total_nomina: 3,
        registradas: 2,
        incorporadas: 0,
        omitidas: 1,
        casos_revision: 0,
      },
      filas: [
        {
          orden: 1,
          resultado: 'REGISTRADA',
          clasificacion: 'VALIDA',
          estudiante: { id: 'e1', codigo: 'EST-000001', apellidos: 'APELLIDO1', nombres: 'Nombre' },
          caso_revision_id: null,
        },
      ],
    })
    const usuario = userEvent.setup()
    const archivo = new File(['%PDF-1.4'], 'nomina.pdf', { type: 'application/pdf' })
    renderizarAutenticado(<ImportarNominaPage />)

    await leerNomina(usuario, archivo)

    expect(previsualizar).toHaveBeenCalledWith(AULA_5A.id, archivo)
    const tabla = await screen.findByRole('table')
    expect(within(tabla).getByText('Ya tiene otra aula.')).toBeInTheDocument()
    expect(within(tabla).queryByLabelText('Importar la fila 2')).toBeNull()
    expect(screen.getByText(/repite 1 fila/)).toBeInTheDocument()

    // Nada está marcado de antemano y hay que confirmar la revisión.
    await usuario.click(screen.getByRole('button', { name: /Importar 0 fila/ }))
    expect(screen.getByText('Marca al menos una fila válida.')).toBeInTheDocument()
    await usuario.click(screen.getByRole('button', { name: /Marcar todas las válidas/ }))
    await usuario.click(screen.getByRole('button', { name: /Importar 2 fila/ }))
    expect(screen.getByText(/Confirma que revisaste/)).toBeInTheDocument()
    expect(confirmar).not.toHaveBeenCalled()

    const fecha = within(tabla).getByLabelText('Fecha efectiva de la fila 3')
    await usuario.clear(fecha)
    await usuario.type(fecha, '2026-04-01')
    await usuario.click(screen.getByLabelText(/Revisé las filas elegidas/))
    await usuario.click(screen.getByRole('button', { name: /Importar 2 fila/ }))

    expect(confirmar).toHaveBeenCalledWith(expect.any(String), AULA_5A.id, archivo, [
      { orden: 1, fecha_efectiva: '2026-03-16' },
      { orden: 3, fecha_efectiva: '2026-04-01' },
    ])
    expect(await screen.findByText(/2 registrados/)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'APELLIDO1, Nombre' })).toHaveAttribute(
      'href',
      '/estudiantes/e1',
    )
  })

  test('una nómina rechazada muestra el motivo del servidor', async () => {
    preparar()
    vi.spyOn(servicioImportaciones, 'previsualizar').mockRejectedValue(
      new ErrorApi({
        tipo: 'http',
        estado: 422,
        codigo: 'conteo_no_coincide',
        mensaje: 'Se leyeron 33 estudiantes y el «Resumen» indica 34.',
      }),
    )
    const usuario = userEvent.setup()
    renderizarAutenticado(<ImportarNominaPage />)

    await leerNomina(usuario, new File(['%PDF-1.4'], 'nomina.pdf', { type: 'application/pdf' }))

    expect(await screen.findByText(/el «Resumen» indica 34/)).toBeInTheDocument()
    expect(screen.queryByRole('table')).toBeNull()
  })
  test('tras «Vuelve a cargar la vista previa», releer el mismo PDF empieza sin filas marcadas (12-12-2026)', async () => {
    preparar()
    const cambiada: VistaPrevia = {
      ...VISTA,
      filas: [
        fila(1, { clasificacion: 'EN_CONFLICTO', accion: null, mensaje: 'Ya tiene otra aula.' }),
        VISTA.filas[1]!,
        fila(3),
      ],
      conteos: { VALIDA: 1, EN_CONFLICTO: 2 },
    }
    const previsualizar = vi
      .spyOn(servicioImportaciones, 'previsualizar')
      .mockResolvedValueOnce(VISTA)
      .mockResolvedValueOnce(cambiada)
    const confirmar = vi.spyOn(servicioImportaciones, 'confirmar').mockRejectedValueOnce(
      new ErrorApi({
        tipo: 'http',
        estado: 409,
        codigo: 'importacion_cambio',
        mensaje: 'La fila 1 ya no se puede importar. Vuelve a cargar la vista previa.',
      }),
    )
    const usuario = userEvent.setup()
    const archivo = new File(['%PDF-1.4'], 'nomina.pdf', { type: 'application/pdf' })
    renderizarAutenticado(<ImportarNominaPage />)

    await leerNomina(usuario, archivo)
    await usuario.click(await screen.findByRole('button', { name: /Marcar todas las válidas/ }))
    await usuario.click(screen.getByLabelText(/Revisé las filas elegidas/))
    await usuario.click(screen.getByRole('button', { name: /Importar 2 fila/ }))
    expect(await screen.findByText(/Vuelve a cargar la vista previa/)).toBeInTheDocument()

    // Mismo archivo, misma huella: la vista se dibuja de nuevo, sin la fila 1 marcada.
    await usuario.click(screen.getByRole('button', { name: /Leer nómina/ }))
    await vi.waitFor(() => expect(previsualizar).toHaveBeenCalledTimes(2))
    expect(await screen.findByRole('button', { name: /Importar 0 fila/ })).toBeInTheDocument()
    expect(screen.queryByText(/Vuelve a cargar la vista previa/)).toBeNull()
    expect(confirmar).toHaveBeenCalledTimes(1)
  })

  test('mientras se lee la nómina no se puede cambiar el aula ni el archivo (12-12-2026)', async () => {
    preparar()
    let responder: (vista: VistaPrevia) => void = () => {}
    vi.spyOn(servicioImportaciones, 'previsualizar').mockReturnValue(
      new Promise((resolver) => {
        responder = resolver
      }),
    )
    const usuario = userEvent.setup()
    renderizarAutenticado(<ImportarNominaPage />)

    await leerNomina(usuario, new File(['%PDF-1.4'], 'nomina.pdf', { type: 'application/pdf' }))
    expect(screen.getByLabelText('Archivo PDF')).toBeDisabled()
    expect(screen.getByLabelText('Aula')).toBeDisabled()

    responder(VISTA)
    expect(await screen.findByRole('table')).toBeInTheDocument()
    expect(screen.getByLabelText('Archivo PDF')).toBeEnabled()
    expect(screen.getByLabelText('Aula')).toBeEnabled()
  })

  test('una lectura que ya no corresponde (se cambió de año) no se muestra (12-12-2026)', async () => {
    const OTRO_ANIO = { ...ANIO_2026, id: 'anio-2027', anio: 2027 }
    vi.spyOn(servicioOrganizacion, 'listarAnios').mockResolvedValue([ANIO_2026, OTRO_ANIO])
    vi.spyOn(servicioOrganizacion, 'listarAulas').mockResolvedValue([AULA_5A])
    let responder: (vista: VistaPrevia) => void = () => {}
    vi.spyOn(servicioImportaciones, 'previsualizar').mockReturnValue(
      new Promise((resolver) => {
        responder = resolver
      }),
    )
    const usuario = userEvent.setup()
    renderizarAutenticado(<ImportarNominaPage />)

    await leerNomina(usuario, new File(['%PDF-1.4'], 'nomina.pdf', { type: 'application/pdf' }))
    await usuario.selectOptions(screen.getByLabelText('Año escolar'), 'anio-2027')
    responder(VISTA)
    await new Promise((r) => setTimeout(r, 20))
    expect(screen.queryByRole('table')).toBeNull()
  })
})
