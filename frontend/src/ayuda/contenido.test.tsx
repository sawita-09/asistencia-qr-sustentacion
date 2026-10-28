import { render } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { describe, expect, test } from 'vitest'

import { contenidoDeCapitulo } from './contenido'
import { CAPITULOS } from './indice'
import { Markdown } from './Markdown'

describe('contenido de los capítulos', () => {
  test('todo capítulo del índice tiene texto y empieza con su título', () => {
    for (const c of CAPITULOS) {
      const texto = contenidoDeCapitulo(c.id)
      expect(texto.startsWith(`# ${c.titulo}\n`), c.id).toBe(true)
      expect(texto.length, c.id).toBeGreaterThan(80)
    }
  })

  test('un identificador desconocido lanza un error claro', () => {
    expect(() => contenidoDeCapitulo('no-existe')).toThrow(/no-existe/)
  })

  test('ningún capítulo deja marcas de Markdown sin convertir', () => {
    for (const c of CAPITULOS) {
      const { container, unmount } = render(
        <MemoryRouter>
          <Markdown texto={contenidoDeCapitulo(c.id)} />
        </MemoryRouter>,
      )
      expect(container.textContent, c.id).not.toMatch(/\*\*|\]\(|^#|\n- /)
      unmount()
    }
  })
})
