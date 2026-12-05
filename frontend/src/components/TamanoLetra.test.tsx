import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, test } from 'vitest'

import { aplicarNivel, leerNivel } from '../lib/tamanoLetra'
import { TamanoLetra } from './TamanoLetra'

describe('Tamaño de letra (bloque B, 05-12-2026)', () => {
  afterEach(() => {
    localStorage.clear()
    document.documentElement.style.fontSize = ''
  })

  test('agranda toda la página, marca el elegido y lo recuerda', async () => {
    render(<TamanoLetra />)
    expect(screen.getByRole('button', { name: 'Letra normal' })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
    await userEvent.click(screen.getByRole('button', { name: 'Letra grande' }))
    expect(document.documentElement.style.fontSize).toBe('112.5%')
    expect(screen.getByRole('button', { name: 'Letra grande' })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
    expect(leerNivel()).toBe('grande')
    await userEvent.click(screen.getByRole('button', { name: 'Letra normal' }))
    expect(document.documentElement.style.fontSize).toBe('')
  })

  test('al abrir de nuevo se aplica lo guardado; un valor raro vuelve a normal', () => {
    localStorage.setItem('tamano-letra', 'muy-grande')
    aplicarNivel(leerNivel())
    expect(document.documentElement.style.fontSize).toBe('125%')
    localStorage.setItem('tamano-letra', 'gigante')
    expect(leerNivel()).toBe('normal')
  })
})
