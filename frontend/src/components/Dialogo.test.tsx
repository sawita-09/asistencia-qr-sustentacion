import { fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, test, vi } from 'vitest'

import { Dialogo } from './Dialogo'

describe('Dialogo', () => {
  test('la X y la tecla Esc cierran cuando no está bloqueado', async () => {
    const alCerrar = vi.fn()
    render(
      <Dialogo abierto titulo="Prueba" alCerrar={alCerrar}>
        contenido
      </Dialogo>,
    )

    await userEvent.click(screen.getByRole('button', { name: 'Cerrar' }))
    fireEvent(screen.getByRole('dialog'), new Event('cancel', { cancelable: true }))

    expect(alCerrar).toHaveBeenCalledTimes(2)
  })

  test('mientras está bloqueado, ni la X, ni Esc, ni un cierre forzado lo cierran', async () => {
    const alCerrar = vi.fn()
    render(
      <Dialogo abierto bloqueado titulo="Guardando" alCerrar={alCerrar}>
        contenido
      </Dialogo>,
    )
    const dialogo = screen.getByRole('dialog')

    expect(screen.getByRole('button', { name: 'Cerrar' })).toBeDisabled()
    fireEvent(dialogo, new Event('cancel', { cancelable: true }))
    // Cierre forzado por el navegador: el diálogo se vuelve a mostrar.
    dialogo.removeAttribute('open')
    fireEvent(dialogo, new Event('close'))

    expect(alCerrar).not.toHaveBeenCalled()
    expect(dialogo).toHaveAttribute('open')
    expect(screen.getByText('contenido')).toBeInTheDocument()
  })
})
