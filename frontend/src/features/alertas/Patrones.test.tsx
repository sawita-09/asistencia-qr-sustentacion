/* Patrones de asistencia (F18, §6.18; solo demostración): bandeja, detalle y calendario. */
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { Route, Routes } from 'react-router'

import { servicioAlertas } from '../../services/alertas'
import { servicioEstudiantes } from '../../services/estudiantes'
import type { Alerta } from '../../types/alertas'
import { CalendarioEstudiante } from '../estudiantes/CalendarioEstudiante'
import { hoyIso } from '../organizacion/formato'
import { ADMIN, renderizarAutenticado } from '../organizacion/pruebas'
import { AlertasPage } from './AlertasPage'
import { DetalleAlertaPage } from './DetalleAlertaPage'
import { marcasDePatrones, useAlertasEstudiante, useMarcasPatron } from './marcasPatron'
import { ALERTA, ESTADO } from './pruebas'

// Datos ficticios.
const DIA: Alerta = {
  ...ALERTA,
  id: 'al-dia',
  tipo: 'DIA_FALTAS',
  nivel: 'MEDIA',
  desde: '2026-07-06',
  hasta: '2026-11-30',
  explicacion: 'Faltó sin justificar 12 de 24 lunes evaluables (06/07–30/11).',
  cifras: {
    dias: [
      {
        dia: 1,
        nombre: 'lunes',
        n: 24,
        x: 12,
        desde: '2026-07-06',
        hasta: '2026-11-30',
        fechas: ['2026-11-09', '2026-11-23'],
        otros: { n: 96, x: 1 },
        aula: { n: 650, x: 26 },
        p: 0.054,
        tasa: 0.5,
        cola: 1e-9,
        cola_ajustada: 4.5e-9,
      },
    ],
  },
  acciones: { revisar: true, descartar: true },
}

const JUNTOS: Alerta = {
  ...ALERTA,
  id: 'al-juntos',
  tipo: 'FALTAN_JUNTOS',
  nivel: 'MEDIA',
  explicacion: 'Faltó 6 veces el mismo día que otro estudiante de su aula.',
  cifras: {
    pares_aula: 378,
    companeros: [
      {
        estudiante_id: 'e-2',
        juntos: 6,
        faltas_propias: 9,
        faltas_otro: 7,
        dias: 118,
        esperado: 0.53,
        cola: 1e-7,
        cola_ajustada: 3.78e-5,
        fechas: ['2026-11-05', '2026-11-19'],
      },
    ],
  },
  companeros: [
    { id: 'e-2', codigo: 'EST-000008', apellidos: 'Benites', nombres: 'Luis', juntos: 6 },
  ],
  acciones: { revisar: true, descartar: true },
}

function detalle(alerta: Alerta) {
  vi.spyOn(servicioAlertas, 'detalle').mockResolvedValue(alerta)
  renderizarAutenticado(
    <Routes>
      <Route path="/asistencia/alertas/:id" element={<DetalleAlertaPage />} />
    </Routes>,
    { ...ADMIN, roles: ['AUXILIAR'] },
    `/asistencia/alertas/${alerta.id}`,
  )
}

afterEach(() => vi.restoreAllMocks())

describe('detalle de un patrón', () => {
  test('día de la semana: el día, los demás días, el aula y el azar ya corregido', async () => {
    detalle(DIA)
    expect(
      await screen.findByRole('heading', { name: 'Faltas en un día de la semana' }),
    ).toBeInTheDocument()
    const tabla = screen.getByRole('table', { name: 'Cifras del patrón' })
    const fila = within(tabla).getByRole('row', { name: /lunes/ })
    expect(within(fila).getByText('12 de 24 (50,0 %)')).toBeInTheDocument()
    expect(within(fila).getByText('1 de 96 (1,0 %)')).toBeInTheDocument()
    expect(within(fila).getByText('26 de 650 (4,0 %)')).toBeInTheDocument()
    expect(
      screen.getByText(/contando que se revisan los cinco días: menos de 1 vez en un millón/),
    ).toBeInTheDocument()
    expect(
      screen.getByText(/Fechas de las faltas: 9 nov\. 2026 y 23 nov\. 2026/),
    ).toBeInTheDocument()
  })

  test('faltan juntos: el compañero con enlace a su ficha y las cifras', async () => {
    detalle(JUNTOS)
    expect(await screen.findByRole('heading', { name: 'Faltan juntos' })).toBeInTheDocument()
    const lista = screen.getByRole('list', { name: 'Compañeros con los que falta' })
    expect(within(lista).getByRole('link', { name: 'Benites, Luis' })).toHaveAttribute(
      'href',
      '/estudiantes/e-2',
    )
    expect(
      within(lista).getByText(/6 faltas el mismo día de sus 9 \(el otro tuvo 7\)/),
    ).toBeInTheDocument()
    expect(within(lista).getByText(/por azar serían unas 0,5/)).toBeInTheDocument()
    expect(screen.getByText(/ya contando los 378 pares del aula/)).toBeInTheDocument()
  })
})

describe('bandeja', () => {
  test('el tutor no tiene el filtro «Faltan juntos»; el auxiliar sí', async () => {
    vi.spyOn(servicioAlertas, 'listar').mockResolvedValue({
      total: 0,
      abiertas: 0,
      limite: 50,
      desplazamiento: 0,
      filas: [],
    })
    vi.spyOn(servicioAlertas, 'estado').mockResolvedValue(ESTADO)
    const { unmount } = renderizarAutenticado(<AlertasPage />, { ...ADMIN, roles: ['DOCENTE'] })
    const tipoTutor = await screen.findByLabelText('Tipo')
    expect(
      within(tipoTutor).getByRole('option', { name: 'Faltas en un día de la semana' }),
    ).toBeInTheDocument()
    expect(within(tipoTutor).queryByRole('option', { name: 'Faltan juntos' })).toBeNull()
    unmount()
    renderizarAutenticado(<AlertasPage />, { ...ADMIN, roles: ['AUXILIAR'] })
    const tipoAux = await screen.findByLabelText('Tipo')
    expect(within(tipoAux).getByRole('option', { name: 'Faltan juntos' })).toBeInTheDocument()
  })
})

describe('calendario con los días del patrón', () => {
  test('marcasDePatrones junta las fechas de cada patrón con su descripción', () => {
    expect(marcasDePatrones([DIA, JUNTOS, { ...ALERTA, cifras: {} }])).toEqual({
      '2026-11-09': 'Falta del patrón de los lunes',
      '2026-11-23': 'Falta del patrón de los lunes',
      '2026-11-05': 'Faltó el mismo día que Benites, Luis',
      '2026-11-19': 'Faltó el mismo día que Benites, Luis',
    })
    const tarde = { ...DIA, tipo: 'DIA_TARDANZAS' as const }
    const ambos = marcasDePatrones([DIA, tarde])
    expect(ambos['2026-11-09']).toBe(
      'Falta del patrón de los lunes; tardanza del patrón de los lunes',
    )
  })

  test('el calendario de la ficha marca el día y lo dice en el detalle', async () => {
    const hoy = hoyIso()
    const dia1 = `${hoy.slice(0, 7)}-01`
    const dia2 = `${hoy.slice(0, 7)}-02`
    const conteo = {
      puntuales: 1,
      tardanzas: 0,
      tardanzas_justificadas: 0,
      faltas: 1,
      justificadas: 0,
      pendientes: 0,
      porcentaje: 50,
    }
    vi.spyOn(servicioEstudiantes, 'mes').mockResolvedValue({
      estudiante: { id: 'e-1', codigo: 'EST-000007', apellidos: 'Aguilar', nombres: 'Ana' },
      aula: '1.º A',
      anio: {
        anio: Number(hoy.slice(0, 4)),
        inicio: `${hoy.slice(0, 4)}-01-01`,
        fin: `${hoy.slice(0, 4)}-12-31`,
      },
      mes: dia1,
      dias: [
        { fecha: dia1, estado: 'FALTA' },
        { fecha: dia2, estado: 'PUNTUAL', hora_ingreso: '07:20' },
      ],
      resumen_mes: conteo,
      resumen_anio: conteo,
    })
    render(
      <CalendarioEstudiante
        estudianteId="e-1"
        marcas={{ [dia1]: 'Falta del patrón de los lunes' }}
      />,
    )
    const calendario = await screen.findByRole('grid', { name: /Asistencia de/ })
    const celda = within(calendario).getByRole('gridcell', {
      name: /Falta · Falta del patrón de los lunes$/,
    })
    expect(within(calendario).getAllByRole('gridcell', { name: /patrón/ })).toHaveLength(1)
    expect(screen.getByText('Día de un patrón de asistencia')).toBeInTheDocument()
    await userEvent.click(celda)
    expect(
      within(screen.getByRole('region', { name: 'Detalle del día' })).getByText(
        'Falta del patrón de los lunes',
      ),
    ).toBeInTheDocument()
  })
})

describe('consultas de la ficha', () => {
  function Sonda({ activo }: { activo: boolean }) {
    const alertas = useAlertasEstudiante('e-1', activo)
    const marcas = useMarcasPatron(alertas.datos?.filas)
    return <pre data-testid="marcas">{JSON.stringify(marcas)}</pre>
  }

  test('quien no ve alertas no llama a la API; quien sí, pide el detalle solo de los patrones', async () => {
    const listar = vi.spyOn(servicioAlertas, 'listar').mockResolvedValue({
      total: 2,
      abiertas: 2,
      limite: 20,
      desplazamiento: 0,
      filas: [ALERTA, { ...DIA, cifras: null }],
    })
    const detalle = vi.spyOn(servicioAlertas, 'detalle').mockResolvedValue(DIA)
    const { unmount } = render(<Sonda activo={false} />)
    await screen.findByTestId('marcas')
    expect(listar).not.toHaveBeenCalled()
    unmount()
    render(<Sonda activo />)
    await vi.waitFor(() =>
      expect(screen.getByTestId('marcas')).toHaveTextContent('Falta del patrón de los lunes'),
    )
    expect(listar).toHaveBeenCalledTimes(1)
    expect(detalle).toHaveBeenCalledTimes(1)
    expect(detalle).toHaveBeenCalledWith('al-dia', expect.anything())
  })

  test('si falla el detalle de un patrón, el calendario queda sin marcas y no rompe', async () => {
    vi.spyOn(servicioAlertas, 'listar').mockResolvedValue({
      total: 1,
      abiertas: 1,
      limite: 20,
      desplazamiento: 0,
      filas: [{ ...DIA, cifras: null }],
    })
    const detalle = vi.spyOn(servicioAlertas, 'detalle').mockRejectedValue(new Error('404'))
    render(<Sonda activo />)
    await vi.waitFor(() => expect(detalle).toHaveBeenCalled())
    expect(screen.getByTestId('marcas')).toHaveTextContent('{}')
  })
})
