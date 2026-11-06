import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { Route, Routes } from 'react-router'

import { servicioAlertas } from '../../services/alertas'
import type { Alerta } from '../../types/alertas'
import { ADMIN, renderizarAutenticado } from '../organizacion/pruebas'
import { ALERTA } from './pruebas'
import { DetalleAlertaPage } from './DetalleAlertaPage'

const DETALLE: Alerta = {
  ...ALERTA,
  cifras: {
    base: 'PROPIA',
    p: 0.0218,
    p_aula: 0.0091,
    tasa: 0.4,
    cola: 0.0000421,
    cola_propia: 0.0000421,
    cola_aula: 0.0000011,
    cumple_propia: true,
    cumple_aula: true,
    nivel: 'ALTA',
    reciente: { n: 10, x: 4, desde: '2026-10-14', hasta: '2026-10-28' },
    propia: { n: 40, x: 1, desde: '2026-08-18', hasta: '2026-10-13', usable: true },
    aula: { dias: 40, n: 440, x: 4, desde: '2026-08-18', hasta: '2026-10-13' },
  },
  acciones: { revisar: true, descartar: true },
}

function renderizar(roles: ('ADMIN' | 'AUXILIAR' | 'DOCENTE')[] = ['AUXILIAR']) {
  renderizarAutenticado(
    <Routes>
      <Route path="/asistencia/alertas/:id" element={<DetalleAlertaPage />} />
    </Routes>,
    { ...ADMIN, roles },
    '/asistencia/alertas/al-1',
  )
}

afterEach(() => vi.restoreAllMocks())

describe('DetalleAlertaPage', () => {
  test('muestra la explicación, la tabla de cifras y marca revisada', async () => {
    vi.spyOn(servicioAlertas, 'detalle').mockResolvedValue(DETALLE)
    const revisar = vi.spyOn(servicioAlertas, 'revisar').mockResolvedValue({
      ...DETALLE,
      estado: 'REVISADA',
      nota: null,
      cerrada_en: '2026-10-29T21:00:00Z',
      cerrada_por: 'Auxiliar Uno',
      acciones: { revisar: false, descartar: false },
    })
    renderizar()

    expect(
      await screen.findByRole('heading', { name: 'Más faltas de lo habitual' }),
    ).toBeInTheDocument()
    expect(screen.getByText(/Faltó 4 de sus últimos 10 días evaluables/)).toBeInTheDocument()
    // W7: la hora termina en «p. m.»; no se añade otro punto.
    expect(screen.getByText(/^Detectada el /)).not.toHaveTextContent(/\.\./)
    const tabla = screen.getByRole('table', { name: 'Cifras de la alerta' })
    expect(within(tabla).getByText('4 de 10 (40,0 %)')).toBeInTheDocument()
    expect(within(tabla).getByText('1 de 40 (2,5 %)')).toBeInTheDocument()
    expect(within(tabla).getByText('4 de 440 (0,9 %)')).toBeInTheDocument()
    expect(within(tabla).getByText('14 oct. 2026 a 28 oct. 2026')).toBeInTheDocument()
    expect(
      screen.getByText(/Por azar, con su ritmo habitual: alrededor de 1 vez de cada 23753/),
    ).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Aguilar, Ana' })).toHaveAttribute(
      'href',
      '/estudiantes/e-1',
    )
    expect(screen.getByRole('link', { name: 'Alertas de asistencia' })).toHaveAttribute(
      'href',
      '/asistencia/alertas',
    )

    await userEvent.click(screen.getByRole('button', { name: 'Marcar revisada' }))
    const dialogo = screen.getByRole('dialog', { name: 'Marcar la alerta como revisada' })
    await userEvent.click(within(dialogo).getByRole('button', { name: 'Marcar revisada' }))
    expect(revisar).toHaveBeenCalledWith(expect.any(String), 'al-1', '')
    expect(await screen.findByText('Alerta marcada como revisada.')).toBeInTheDocument()
    expect(servicioAlertas.detalle).toHaveBeenCalledTimes(2)
  })

  test('una revisada muestra quién y cuándo, sin acciones; la racha lista sus fechas', async () => {
    vi.spyOn(servicioAlertas, 'detalle').mockResolvedValue({
      ...DETALLE,
      tipo: 'RACHA_FALTAS',
      nivel: 'MEDIA',
      estado: 'REVISADA',
      explicacion: 'Lleva 3 días evaluables seguidos con falta sin justificar (24/10 a 28/10).',
      cerrada_en: '2026-10-29T21:00:00Z',
      cerrada_por: 'Auxiliar Uno',
      nota: 'Se citó a la familia',
      cifras: {
        racha: 3,
        desde: '2026-10-24',
        hasta: '2026-10-28',
        fechas: ['2026-10-28', '2026-10-27', '2026-10-24'],
      },
      acciones: { revisar: false, descartar: false },
    })
    renderizar()
    expect(await screen.findByRole('heading', { name: 'Racha de faltas' })).toBeInTheDocument()
    expect(screen.getByText('Revisada')).toBeInTheDocument()
    expect(screen.getByText(/por Auxiliar Uno/)).toBeInTheDocument()
    expect(screen.getByText(/Se citó a la familia/)).toBeInTheDocument()
    expect(screen.getByText('24 oct. 2026, 27 oct. 2026 y 28 oct. 2026')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Marcar revisada' })).toBeNull()
  })

  test('la alerta del aula muestra la tasa de cada día y marca los atípicos', async () => {
    vi.spyOn(servicioAlertas, 'detalle').mockResolvedValue({
      ...DETALLE,
      tipo: 'AULA_FALTAS',
      estudiante: null,
      explicacion:
        'En 1.º A faltó en promedio el 50.0 % de los estudiantes en sus últimos 5 días cerrados (22/10–28/10); lo habitual en el aula es 2.8 % (± 6.3) en los 30 días anteriores. Días atípicos: 22/10 (83.3 %).',
      cifras: {
        aula: '1.º A',
        reciente: {
          dias: 5,
          media: 50,
          desde: '2026-10-22',
          hasta: '2026-10-28',
          detalle: [
            { fecha: '2026-10-22', tasa: 83.3, n: 6, faltas: 5, atipico: true },
            { fecha: '2026-10-23', tasa: 0, n: 6, faltas: 0, atipico: false },
          ],
        },
        propia: { dias: 30, media: 2.8, desviacion: 6.3, desde: '2026-09-10', hasta: '2026-10-21' },
        z: 16.8,
        diferencia: 47.2,
        nivel: 'ALTA',
      },
      acciones: { revisar: false, descartar: false },
    })
    renderizar(['DOCENTE'])
    expect(await screen.findByRole('heading', { name: 'Caída del aula' })).toBeInTheDocument()
    const tabla = screen.getByRole('table', { name: 'Faltas por día del aula' })
    expect(within(tabla).getByText('83,3 %')).toBeInTheDocument()
    expect(within(tabla).getByText('Día atípico')).toBeInTheDocument()
    expect(screen.getByText(/Lo habitual en el aula: 2,8 % \(± 6,3\)/)).toBeInTheDocument()
  })
})
