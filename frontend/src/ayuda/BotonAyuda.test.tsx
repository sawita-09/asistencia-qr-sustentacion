import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router'
import { describe, expect, test } from 'vitest'

import { BotonAyuda } from './BotonAyuda'

function mostrar(ruta: string, base: '/ayuda' | '/familia/ayuda' = '/ayuda') {
  return render(
    <MemoryRouter initialEntries={[ruta]}>
      <Routes>
        <Route path="*" element={<BotonAyuda base={base} />} />
      </Routes>
    </MemoryRouter>,
  )
}

describe('BotonAyuda («?» de cada pantalla, RF-AYU-01)', () => {
  test('abre el capítulo de la pantalla actual sin salir de ella', async () => {
    mostrar('/organizacion/horarios')

    await userEvent.click(screen.getByRole('button', { name: 'Ayuda de esta pantalla' }))

    const dialogo = screen.getByRole('dialog')
    expect(within(dialogo).getByRole('heading', { name: 'Horarios' })).toBeInTheDocument()
    expect(within(dialogo).getAllByText(/tolerancia/i).length).toBeGreaterThan(0)
    expect(within(dialogo).getByRole('link', { name: /página de ayuda/i })).toHaveAttribute(
      'href',
      '/ayuda/horarios',
    )

    await userEvent.click(within(dialogo).getByRole('button', { name: 'Cerrar' }))
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  test('con «?recorrido=1» (botón del asistente) el recorrido empieza solo', async () => {
    mostrar('/asistencia/escaner?recorrido=1')
    const recorrido = await screen.findByRole('dialog', { name: 'Recorrido guiado' })
    expect(recorrido).toHaveTextContent(/1 de [4-6]/)
  })

  test('«?recorrido=1» en una pantalla sin recorrido no abre nada', async () => {
    mostrar('/organizacion/horarios?recorrido=1')
    await new Promise((listo) => setTimeout(listo, 500))
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  test('en una pantalla clave ofrece recorrerla; «Recorrer» lanza el recorrido y no el capítulo', async () => {
    mostrar('/asistencia/escaner')

    await userEvent.click(screen.getByRole('button', { name: 'Ayuda de esta pantalla' }))
    const dialogo = screen.getByRole('dialog')
    expect(within(dialogo).getByRole('heading', { name: 'Escáner QR' })).toBeInTheDocument()

    await userEvent.click(within(dialogo).getByRole('button', { name: 'Recorrer esta pantalla' }))

    const recorrido = screen.getByRole('dialog', { name: 'Recorrido guiado' })
    expect(recorrido).toHaveTextContent(/1 de [4-6]/)
    expect(screen.queryByRole('heading', { name: 'Escáner QR' })).toBeNull()
    await userEvent.click(within(recorrido).getByRole('button', { name: 'Cerrar el recorrido' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    // Es a demanda: no deja marca de «visto».
    expect(Object.keys(localStorage).filter((k) => k.startsWith('ayuda-recorrido'))).toEqual([])
  })

  test('en una pantalla sin recorrido propio el «?» solo muestra el capítulo', async () => {
    mostrar('/organizacion/horarios')

    await userEvent.click(screen.getByRole('button', { name: 'Ayuda de esta pantalla' }))

    expect(screen.queryByRole('button', { name: 'Recorrer esta pantalla' })).toBeNull()
  })

  test('resuelve rutas con parámetros', async () => {
    mostrar('/estudiantes/abc-123')

    await userEvent.click(screen.getByRole('button', { name: 'Ayuda de esta pantalla' }))

    expect(
      within(screen.getByRole('dialog')).getByRole('heading', { name: 'Ficha del estudiante' }),
    ).toBeInTheDocument()
  })

  test('en una pantalla sin capítulo lleva al índice de la ayuda', () => {
    mostrar('/ayuda')

    expect(screen.queryByRole('button', { name: 'Ayuda de esta pantalla' })).toBeNull()
    expect(screen.getByRole('link', { name: 'Ayuda' })).toHaveAttribute('href', '/ayuda')
  })

  test('en la cuenta de familia enlaza a su propia página de ayuda', async () => {
    mostrar('/familia', '/familia/ayuda')

    await userEvent.click(screen.getByRole('button', { name: 'Ayuda de esta pantalla' }))

    expect(
      within(screen.getByRole('dialog')).getByRole('link', { name: /página de ayuda/i }),
    ).toHaveAttribute('href', '/familia/ayuda/mi-familia')
  })
})
