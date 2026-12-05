import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, test, vi } from 'vitest'

import { ContextoAsistente, type ValorAsistente } from '../features/asistente/usoAsistente'
import { RecorridoGuiado } from './RecorridoGuiado'
import type { PasoRecorrido } from './recorridos'

const PASOS: PasoRecorrido[] = [
  { ancla: 'uno', titulo: 'Primero', texto: 'Texto del primer paso.' },
  { ancla: 'dos', titulo: 'Segundo', texto: 'Texto del segundo paso.', menu: true },
  { ancla: 'no-existe', titulo: 'Tercero', texto: 'Sin elemento en pantalla.' },
]

function mostrar(props: Partial<Parameters<typeof RecorridoGuiado>[0]> = {}) {
  const alTerminar = vi.fn()
  const alCerrar = vi.fn()
  const alNecesitarMenu = vi.fn()
  render(
    <>
      <button type="button" data-ayuda="uno">
        Uno
      </button>
      <a href="/dos" data-ayuda="dos">
        Dos
      </a>
      <RecorridoGuiado
        pasos={PASOS}
        alTerminar={alTerminar}
        alCerrar={alCerrar}
        alNecesitarMenu={alNecesitarMenu}
        {...props}
      />
    </>,
  )
  return { alTerminar, alCerrar, alNecesitarMenu }
}

describe('RecorridoGuiado (RF-AYU-03)', () => {
  test('muestra el paso con su contador y avanza y retrocede', async () => {
    mostrar()
    const dialogo = screen.getByRole('dialog', { name: 'Recorrido guiado' })
    expect(dialogo).toHaveTextContent('1 de 3')
    expect(dialogo).toHaveTextContent('Primero')
    expect(screen.queryByRole('button', { name: 'Atrás' })).toBeNull()

    await userEvent.click(screen.getByRole('button', { name: 'Siguiente' }))
    expect(dialogo).toHaveTextContent('2 de 3')
    expect(dialogo).toHaveTextContent('Segundo')

    await userEvent.click(screen.getByRole('button', { name: 'Atrás' }))
    expect(dialogo).toHaveTextContent('1 de 3')
  })

  test('el último paso termina; Cerrar y Esc cierran sin terminar', async () => {
    const { alTerminar, alCerrar } = mostrar()
    await userEvent.click(screen.getByRole('button', { name: 'Siguiente' }))
    await userEvent.click(screen.getByRole('button', { name: 'Siguiente' }))
    expect(screen.queryByRole('button', { name: 'Siguiente' })).toBeNull()
    await userEvent.click(screen.getByRole('button', { name: 'Terminar' }))
    expect(alTerminar).toHaveBeenCalledTimes(1)
    expect(alCerrar).not.toHaveBeenCalled()
  })

  test('Cerrar y la tecla Esc cierran sin terminar', async () => {
    const { alTerminar, alCerrar } = mostrar()
    await userEvent.click(screen.getByRole('button', { name: 'Cerrar el recorrido' }))
    expect(alCerrar).toHaveBeenCalledTimes(1)
    await userEvent.keyboard('{Escape}')
    expect(alCerrar).toHaveBeenCalledTimes(2)
    expect(alTerminar).not.toHaveBeenCalled()
  })

  test('el foco entra en la cajita y el texto se anuncia', () => {
    mostrar()
    const dialogo = screen.getByRole('dialog', { name: 'Recorrido guiado' })
    expect(dialogo.contains(document.activeElement)).toBe(true)
    expect(dialogo.querySelector('[aria-live]')).not.toBeNull()
  })

  test('si el elemento aparece o se vuelve a crear después, lo señala igual', async () => {
    const alTerminar = vi.fn()
    const pasos = [PASOS[0]!]
    const alCerrar = vi.fn()
    // El recorrido conserva su posición en el árbol: no se vuelve a montar al cambiar la pantalla.
    const { rerender } = render(
      <>
        <p>Cargando…</p>
        <RecorridoGuiado pasos={pasos} alTerminar={alTerminar} alCerrar={alCerrar} />
      </>,
    )
    expect(document.querySelector('[data-ayuda-actual]')).toBeNull()

    // La pantalla termina de cargar con el recorrido ya abierto.
    rerender(
      <>
        <button type="button" data-ayuda="uno">
          Uno
        </button>
        <RecorridoGuiado pasos={pasos} alTerminar={alTerminar} alCerrar={alCerrar} />
      </>,
    )
    // Lo detecta el observador de mutaciones (microtarea), no el temporizador de 250 ms.
    await act(async () => {
      await Promise.resolve()
    })
    expect(screen.getByRole('button', { name: 'Uno' })).toHaveAttribute('data-ayuda-actual', '')
  })

  test('señala el elemento del paso y pide el menú cuando el paso es del menú', async () => {
    const { alNecesitarMenu } = mostrar()
    expect(screen.getByRole('button', { name: 'Uno' })).toHaveAttribute('data-ayuda-actual', '')
    expect(alNecesitarMenu).not.toHaveBeenCalled()

    await userEvent.click(screen.getByRole('button', { name: 'Siguiente' }))
    // Dice qué entrada señala, para desplegar su submenú (W15).
    expect(alNecesitarMenu).toHaveBeenLastCalledWith(true, 'dos')
    expect(screen.getByRole('link', { name: 'Dos' })).toHaveAttribute('data-ayuda-actual', '')
    expect(screen.getByRole('button', { name: 'Uno' })).not.toHaveAttribute('data-ayuda-actual')

    // Sin elemento en pantalla: el paso se muestra igual, centrado, y se cierra el menú.
    await userEvent.click(screen.getByRole('button', { name: 'Siguiente' }))
    expect(alNecesitarMenu).toHaveBeenLastCalledWith(false, undefined)
    expect(screen.getByRole('dialog', { name: 'Recorrido guiado' })).toHaveTextContent('Tercero')
  })

  test('se dibuja directo en la página y cierra el asistente (05-12-2026)', () => {
    // Dentro de la barra de arriba (con su propia capa) el menú lateral lo tapaba.
    const cerrar = vi.fn()
    const asistente = { abierto: true, cerrar } as unknown as ValorAsistente
    render(
      <header style={{ position: 'sticky', zIndex: 30 }} data-testid="barra">
        <ContextoAsistente.Provider value={asistente}>
          <RecorridoGuiado pasos={PASOS} alTerminar={vi.fn()} alCerrar={vi.fn()} />
        </ContextoAsistente.Provider>
      </header>,
    )
    const capa = screen.getByRole('dialog', { name: 'Recorrido guiado' }).parentElement!
    expect(capa.parentElement).toBe(document.body)
    expect(screen.getByTestId('barra')).not.toContainElement(capa)
    expect(cerrar).toHaveBeenCalledTimes(1)
  })
})
