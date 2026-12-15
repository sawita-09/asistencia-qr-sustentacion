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

  test('alertas explica la racha que crece y la bandeja de 30 días (N-247)', () => {
    const texto = contenidoDeCapitulo('alertas')
    expect(texto).toMatch(/vuelve a avisar cada día que crece/)
    expect(texto).toMatch(/termina cuando el estudiante asiste/)
    expect(texto).toMatch(/hace más de 30 días/)
    expect(texto).toMatch(/siguen en la \*\*ficha del estudiante\*\*/)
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
