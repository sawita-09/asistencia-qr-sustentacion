import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { afterEach, describe, expect, test, vi } from 'vitest'

import { ContextoSesion, type ValorSesion } from '../../auth/contexto'
import { servicioImportaciones } from '../../services/importaciones'
import { servicioOrganizacion } from '../../services/organizacion'
import type {
  DependenciasAsignacion,
  LoteImportacion,
  VistaCompensacion,
} from '../../types/importaciones'
import { ADMIN, ANIO_2026 } from '../organizacion/pruebas'
import { LotesImportadosPage } from './LotesImportadosPage'
import { motivosBloqueo } from './lotes'

// Datos ficticios.
const LOTE: LoteImportacion = {
  id: 'lote-1',
  creado_en: '2026-03-20T14:00:00Z',
  autor: 'Auxiliar Prueba',
  aula: '5.º A',
  anio: 2026,
  registradas: 2,
  incorporadas: 0,
  omitidas: 1,
  compensacion: null,
}
const SIN_DEPENDENCIAS: DependenciasAsignacion = {
  ingresos: 0,
  regularizaciones: 0,
  justificaciones: 0,
  meses_cerrados: [],
  movimiento_posterior: false,
  dias_derivados: 0,
  bloqueada: false,
}

function vista(dependencias: DependenciasAsignacion[]): VistaCompensacion {
  const bloqueadas = dependencias.filter((d) => d.bloqueada).length
  return {
    lote: {
      id: LOTE.id,
      creado_en: LOTE.creado_en,
      autor: LOTE.autor,
      aula: LOTE.aula,
      anio: 2026,
    },
    compensacion: null,
    filas: dependencias.map((d, i) => ({
      orden: i + 1,
      resultado: 'REGISTRADA',
      estudiante: {
        id: `est-${i}`,
        codigo: `EST-00000${i}`,
        apellidos: `Prueba ${i}`,
        nombres: 'Ana',
      },
      asignacion: { id: `asig-${i}`, inicio: '2026-03-16', fin: '2026-12-18' },
      dependencias: d,
    })),
    bloqueadas,
    compensable: bloqueadas === 0,
  }
}

function montar() {
  const valor: ValorSesion = {
    sesion: { estado: 'autenticado', cuenta: ADMIN },
    ingresar: vi.fn(),
    completarIngreso: vi.fn(),
    cerrarSesion: vi.fn(),
    reintentar: vi.fn(),
  }
  return render(
    <ContextoSesion.Provider value={valor}>
      <MemoryRouter>
        <LotesImportadosPage />
      </MemoryRouter>
    </ContextoSesion.Provider>,
  )
}

afterEach(() => {
  vi.restoreAllMocks()
})

describe('motivosBloqueo (N-39)', () => {
  test('describe cada dependencia; las F del cierre no bloquean', () => {
    expect(
      motivosBloqueo({
        ...SIN_DEPENDENCIAS,
        ingresos: 1,
        justificaciones: 2,
        meses_cerrados: ['2026-04'],
        movimiento_posterior: true,
        dias_derivados: 5,
      }),
    ).toEqual([
      '1 ingreso o salida',
      '2 justificaciones',
      'Mes cerrado: 2026-04',
      'Cambio de aula o término posterior',
    ])
    expect(motivosBloqueo({ ...SIN_DEPENDENCIAS, dias_derivados: 3 })).toEqual([])
  })
})

describe('LotesImportadosPage (RF-IMP-09)', () => {
  test('con dependencias muestra qué bloquea y no ofrece compensar', async () => {
    vi.spyOn(servicioOrganizacion, 'listarAnios').mockResolvedValue([ANIO_2026])
    vi.spyOn(servicioImportaciones, 'listarLotes').mockResolvedValue({
      total: 1,
      limite: 20,
      desplazamiento: 0,
      filas: [LOTE],
    })
    vi.spyOn(servicioImportaciones, 'vistaCompensacion').mockResolvedValue(
      vista([{ ...SIN_DEPENDENCIAS, justificaciones: 1, bloqueada: true }, SIN_DEPENDENCIAS]),
    )
    montar()

    await userEvent.click(await screen.findByRole('button', { name: /Revisar el lote de 5\.º A/ }))
    const revision = await screen.findByRole('region', { name: 'Revisión del lote' })
    expect(await within(revision).findByText('1 justificación')).toBeInTheDocument()
    expect(
      within(revision).getByText(/No se puede deshacer: 1 fila tiene algo registrado después/),
    ).toBeInTheDocument()
    expect(within(revision).queryByRole('button', { name: 'Deshacer importación' })).toBeNull()
  })

  test('sin dependencias compensa con motivo, con la misma clave en cada intento', async () => {
    const usuario = userEvent.setup()
    vi.spyOn(servicioOrganizacion, 'listarAnios').mockResolvedValue([ANIO_2026])
    const listar = vi.spyOn(servicioImportaciones, 'listarLotes').mockResolvedValue({
      total: 1,
      limite: 20,
      desplazamiento: 0,
      filas: [LOTE],
    })
    vi.spyOn(servicioImportaciones, 'vistaCompensacion').mockResolvedValue(
      vista([{ ...SIN_DEPENDENCIAS, dias_derivados: 2 }]),
    )
    const compensar = vi.spyOn(servicioImportaciones, 'compensar').mockResolvedValue({
      ...vista([]),
      compensacion: {
        id: 'comp-1',
        creada_en: '2026-03-21T15:00:00Z',
        por: 'María Gómez',
        motivo: 'Importada en el aula equivocada',
        resumen: { asignaciones_anuladas: 1, dias_recalculados: 2, casos_descartados: 0 },
      },
      resultado: { asignaciones_anuladas: 1, dias_recalculados: 2, casos_descartados: 0 },
    })
    montar()

    await usuario.click(await screen.findByRole('button', { name: /Revisar el lote/ }))
    const revision = await screen.findByRole('region', { name: 'Revisión del lote' })
    expect(await within(revision).findByText('Se quitarán 2 F del cierre')).toBeInTheDocument()
    await usuario.click(within(revision).getByRole('button', { name: 'Deshacer importación' }))
    const dialogo = await screen.findByRole('dialog')
    await usuario.click(within(dialogo).getByRole('button', { name: 'Deshacer importación' }))
    expect(within(dialogo).getByText(/Indica el motivo/)).toBeInTheDocument()
    expect(compensar).not.toHaveBeenCalled()

    const llamadasLista = listar.mock.calls.length
    await usuario.type(within(dialogo).getByLabelText('Motivo'), 'Importada en el aula equivocada')
    await usuario.click(within(dialogo).getByRole('button', { name: 'Deshacer importación' }))

    expect(await within(revision).findByText(/Lote compensado: 1 asignación/)).toBeInTheDocument()
    expect(compensar.mock.calls[0]!.slice(1)).toEqual(['lote-1', 'Importada en el aula equivocada'])
    expect(listar.mock.calls.length).toBeGreaterThan(llamadasLista)
  })
})
