import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { describe, expect, test } from 'vitest'

import { Markdown } from './Markdown'

function mostrar(texto: string) {
  return render(
    <MemoryRouter>
      <Markdown texto={texto} />
    </MemoryRouter>,
  )
}

describe('Markdown de la ayuda (RF-AYU-01)', () => {
  test('títulos de dos niveles', () => {
    mostrar('# Horarios\n\n## Tolerancia\n')
    expect(screen.getByRole('heading', { level: 1, name: 'Horarios' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { level: 2, name: 'Tolerancia' })).toBeInTheDocument()
  })

  test('párrafos con negrita y código; las líneas seguidas forman un solo párrafo', () => {
    const { container } = mostrar('Elige el **modo** y usa `Esc`\npara cerrar.\n\nOtro párrafo.\n')
    const parrafos = container.querySelectorAll('p')
    expect(parrafos).toHaveLength(2)
    expect(parrafos[0]).toHaveTextContent('Elige el modo y usa Esc para cerrar.')
    expect(parrafos[0]?.querySelector('strong')).toHaveTextContent('modo')
    expect(parrafos[0]?.querySelector('code')).toHaveTextContent('Esc')
  })

  test('listas con viñetas y numeradas; una línea sangrada continúa el elemento', () => {
    mostrar('- Uno\n- Dos que sigue\n  en otra línea\n\n1. Primero\n2. Segundo\n')
    const listas = screen.getAllByRole('list')
    expect(listas).toHaveLength(2)
    expect(listas[0]?.tagName).toBe('UL')
    expect(listas[1]?.tagName).toBe('OL')
    const elementos = screen.getAllByRole('listitem')
    expect(elementos.map((e) => e.textContent)).toEqual([
      'Uno',
      'Dos que sigue en otra línea',
      'Primero',
      'Segundo',
    ])
  })

  test('enlaces internos navegan dentro de la aplicación y los externos abren aparte', () => {
    mostrar('Ver [Horarios](/organizacion/horarios) o [la guía](https://ejemplo.pe/x).\n')
    const interno = screen.getByRole('link', { name: 'Horarios' })
    expect(interno).toHaveAttribute('href', '/organizacion/horarios')
    expect(interno).not.toHaveAttribute('target')
    const externo = screen.getByRole('link', { name: 'la guía' })
    expect(externo).toHaveAttribute('href', 'https://ejemplo.pe/x')
    expect(externo).toHaveAttribute('target', '_blank')
    expect(externo).toHaveAttribute('rel', expect.stringContaining('noopener'))
  })

  test('imágenes con texto alternativo y citas', () => {
    mostrar('![Pantalla del escáner](/capturas/escaner.png)\n\n> Solo administrador.\n')
    expect(screen.getByRole('img', { name: 'Pantalla del escáner' })).toHaveAttribute(
      'src',
      '/capturas/escaner.png',
    )
    expect(screen.getByText('Solo administrador.').closest('blockquote')).not.toBeNull()
  })

  test('el HTML escrito en el texto se muestra como texto, nunca como elementos', () => {
    const { container } = mostrar('Hola <b>mundo</b> <img src=x onerror=alert(1)>\n')
    expect(container.querySelector('b')).toBeNull()
    expect(container.querySelector('img')).toBeNull()
    expect(container).toHaveTextContent('Hola <b>mundo</b> <img src=x onerror=alert(1)>')
  })
})
