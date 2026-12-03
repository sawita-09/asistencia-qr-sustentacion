/* Riesgo estimado de inasistencia (F19, §6.19; solo demostración): lista, ficha y textos. */
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { MemoryRouter } from 'react-router'

import { servicioOrganizacion } from '../../services/organizacion'
import { servicioRiesgo } from '../../services/riesgo'
import type { ListaRiesgo, ModeloRiesgo, Prediccion } from '../../types/riesgo'
import { ADMIN, ANIO_2026, AULA_1A, renderizarAutenticado } from '../organizacion/pruebas'
import { avisoModelo, factorLegible, resumenMetricas } from './reglas'
import { RiesgoDelEstudiante } from './RiesgoDelEstudiante'
import { RiesgoPage } from './RiesgoPage'

// Datos ficticios.
const MODELO: ModeloRiesgo = {
  id: 'modelo-1',
  version: '1',
  origen_datos: 'SIMULADOS',
  descripcion: 'Regresión logística entrenada con asistencia SIMULADA.',
  entrenado_en: '2026-12-03T05:00:00',
  caracteristicas: ['f10', 'f20', 'f40'],
  umbral_alto: 0.4,
  umbral_medio: 0.2,
  metricas: {
    auc: 0.799,
    umbral_alto: { precision: 0.657, exhaustividad: 0.198, marcados: 280 },
    umbral_medio: { precision: 0.505, exhaustividad: 0.448, marcados: 826 },
    regla_simple: { precision: 0.35, exhaustividad: 0.62, marcados: 1668, auc: 0.718 },
  },
}
const PREDICCION: Prediccion = {
  estudiante: { id: 'e-1', codigo: 'EST-000007', apellidos: 'Aguilar', nombres: 'Ana' },
  aula: { id: 'aula-1a', nombre: '1.º A' },
  probabilidad: 0.4681,
  nivel: 'ALTO',
  fecha: '2026-12-02',
  dias: 120,
  factores: [
    { nombre: 'f40', valor: 6, peso: 0.901, efecto: 'SUBE' },
    { nombre: 'f20', valor: 4, peso: 0.753, efecto: 'SUBE' },
    { nombre: 'tasa_aula', valor: 0.02, peso: -0.16, efecto: 'BAJA' },
  ],
  caracteristicas: { f10: 3, f20: 4, f40: 6 },
  calculada_en: '2026-12-03T01:30:00Z',
}
const LISTA: ListaRiesgo = {
  activa: true,
  modelo: MODELO,
  calculada_en: '2026-12-03T01:30:00Z',
  evaluados: 130,
  altos: 1,
  medios: 2,
  total: 1,
  filas: [PREDICCION],
}

afterEach(() => vi.restoreAllMocks())

describe('reglas', () => {
  test('los factores se leen con su valor, su significado y su efecto', () => {
    expect(factorLegible(PREDICCION.factores[0]!)).toBe(
      '6 · faltas sin justificar en sus últimos 40 días (sube el riesgo)',
    )
    expect(factorLegible(PREDICCION.factores[2]!)).toBe(
      '2,0 % · faltas del resto de su aula en los últimos 20 días (baja el riesgo)',
    )
  })

  test('el aviso dice siempre que el modelo se entrenó con datos simulados', () => {
    expect(avisoModelo(MODELO)).toMatch(/entrenado con datos simulados/)
    expect(avisoModelo(null)).toMatch(/No hay un modelo/)
    expect(resumenMetricas(MODELO)).toMatch(/AUC 0.80 frente a 0.72 de la regla simple/)
    expect(resumenMetricas({ ...MODELO, metricas: {} })).toBeNull()
  })
})

describe('RiesgoPage', () => {
  test('lista con el aviso, el resumen, los factores y el filtro de riesgo bajo', async () => {
    vi.spyOn(servicioOrganizacion, 'listarAnios').mockResolvedValue([ANIO_2026])
    vi.spyOn(servicioOrganizacion, 'listarAulas').mockResolvedValue([AULA_1A])
    const listar = vi.spyOn(servicioRiesgo, 'listar').mockResolvedValue(LISTA)
    renderizarAutenticado(<RiesgoPage />, { ...ADMIN, roles: ['AUXILIAR'] })

    expect(
      await screen.findByRole('heading', { name: 'Riesgo estimado de inasistencia' }),
    ).toBeInTheDocument()
    expect(screen.getByText(/Modelo entrenado con datos simulados/)).toBeInTheDocument()
    const resumen = screen.getByRole('region', { name: 'Resumen del cálculo' })
    expect(resumen).toHaveTextContent('130')
    const lista = screen.getByRole('list', { name: 'Estudiantes por riesgo' })
    expect(within(lista).getByText('Riesgo alto')).toBeInTheDocument()
    expect(within(lista).getByText('47 %')).toBeInTheDocument()
    expect(within(lista).getByRole('link', { name: 'Aguilar, Ana' })).toHaveAttribute(
      'href',
      '/estudiantes/e-1',
    )
    expect(
      within(lista).getByText('6 · faltas sin justificar en sus últimos 40 días (sube el riesgo)'),
    ).toBeInTheDocument()
    expect(listar.mock.calls[0]![0]).toEqual({ incluir_bajo: false, aula_id: undefined })

    await userEvent.click(screen.getByLabelText('Mostrar también el riesgo bajo'))
    await vi.waitFor(() =>
      expect(listar).toHaveBeenLastCalledWith(
        { incluir_bajo: true, aula_id: undefined },
        expect.anything(),
      ),
    )
  })

  test('apagada, lo dice y no muestra lista', async () => {
    vi.spyOn(servicioOrganizacion, 'listarAnios').mockResolvedValue([ANIO_2026])
    vi.spyOn(servicioOrganizacion, 'listarAulas').mockResolvedValue([])
    vi.spyOn(servicioRiesgo, 'listar').mockResolvedValue({
      ...LISTA,
      activa: false,
      modelo: null,
      filas: [],
      altos: 0,
      medios: 0,
      total: 0,
    })
    renderizarAutenticado(<RiesgoPage />, { ...ADMIN, roles: ['AUXILIAR'] })
    expect(await screen.findByText(/está desactivada/)).toBeInTheDocument()
    expect(screen.queryByRole('list', { name: 'Estudiantes por riesgo' })).toBeNull()
  })
})

describe('RiesgoDelEstudiante', () => {
  test('en la ficha: nivel, probabilidad, factores y el aviso', async () => {
    vi.spyOn(servicioRiesgo, 'deEstudiante').mockResolvedValue({
      activa: true,
      modelo: MODELO,
      prediccion: PREDICCION,
    })
    render(
      <MemoryRouter>
        <RiesgoDelEstudiante estudianteId="e-1" />
      </MemoryRouter>,
    )
    const seccion = await screen.findByRole('region', { name: 'Riesgo estimado de inasistencia' })
    expect(seccion).toHaveTextContent('Riesgo alto')
    expect(seccion).toHaveTextContent('47 %')
    expect(seccion).toHaveTextContent('entrenado con datos simulados')
    expect(
      within(seccion).getByRole('list', { name: 'Factores que más pesan' }).children,
    ).toHaveLength(3)
  })

  test('sin predicción (menos de 40 días) no aparece', async () => {
    const consulta = vi.spyOn(servicioRiesgo, 'deEstudiante').mockResolvedValue({
      activa: true,
      modelo: MODELO,
      prediccion: null,
    })
    const { container } = render(
      <MemoryRouter>
        <RiesgoDelEstudiante estudianteId="e-2" />
      </MemoryRouter>,
    )
    await vi.waitFor(() => expect(consulta).toHaveBeenCalled())
    expect(container).toBeEmptyDOMElement()
  })
})
