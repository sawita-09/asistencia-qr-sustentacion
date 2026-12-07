import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router'
import { describe, expect, test, vi } from 'vitest'

import { ContextoSesion, MENSAJE_SESION_CERRADA, type ValorSesion } from '../../auth/contexto'
import { IngresarPage } from './IngresarPage'

function renderizar(cambios: Partial<ValorSesion> = {}) {
  const valor: ValorSesion = {
    sesion: { estado: 'anonimo', aviso: null },
    ingresar: vi.fn(async () => {}),
    completarIngreso: vi.fn(async () => {}),
    cerrarSesion: vi.fn(async () => {}),
    reintentar: vi.fn(),
    ...cambios,
  }
  render(
    <ContextoSesion.Provider value={valor}>
      <MemoryRouter initialEntries={['/ingresar']}>
        <Routes>
          <Route path="/ingresar" element={<IngresarPage />} />
          <Route path="/" element={<p>Inicio de prueba</p>} />
        </Routes>
      </MemoryRouter>
    </ContextoSesion.Provider>,
  )
  return valor
}

describe('IngresarPage', () => {
  test('enlaza la guía pública para familias (RF-AYU-02)', () => {
    renderizar()

    expect(screen.getByRole('link', { name: /cómo funciona para las familias/i })).toHaveAttribute(
      'href',
      '/ayuda/familias',
    )
  })

  test('pide correo y contraseña antes de enviar', async () => {
    const valor = renderizar()

    await userEvent.click(screen.getByRole('button', { name: 'Ingresar' }))

    expect(screen.getByRole('alert')).toHaveTextContent('Ingresa tu correo y tu contraseña.')
    expect(valor.ingresar).not.toHaveBeenCalled()
  })

  test('rechaza un correo sin formato válido sin llamar al servidor', async () => {
    const valor = renderizar()

    await userEvent.type(screen.getByLabelText('Correo electrónico'), 'akjkdsd')
    await userEvent.type(screen.getByLabelText('Contraseña'), 'Clave2026')
    await userEvent.click(screen.getByRole('button', { name: 'Ingresar' }))

    expect(screen.getByRole('alert')).toHaveTextContent('Escribe un correo válido')
    expect(valor.ingresar).not.toHaveBeenCalled()
  })

  test('muestra el error público y limpia la contraseña', async () => {
    renderizar({
      ingresar: vi.fn(async () => {
        throw new Error('Correo o contraseña incorrectos.')
      }),
    })

    await userEvent.type(screen.getByLabelText('Correo electrónico'), 'auxiliar@prueba.pe')
    await userEvent.type(screen.getByLabelText('Contraseña'), 'clave-incorrecta')
    await userEvent.click(screen.getByRole('button', { name: 'Ingresar' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('Correo o contraseña incorrectos.')
    expect(screen.getByLabelText('Contraseña')).toHaveValue('')
  })

  test('al ingresar correctamente va al inicio', async () => {
    const valor = renderizar()

    await userEvent.type(screen.getByLabelText('Correo electrónico'), 'auxiliar@prueba.pe')
    await userEvent.type(screen.getByLabelText('Contraseña'), 'Clave2026')
    await userEvent.click(screen.getByRole('button', { name: 'Ingresar' }))

    expect(await screen.findByText('Inicio de prueba')).toBeInTheDocument()
    expect(valor.ingresar).toHaveBeenCalledWith('auxiliar@prueba.pe', 'Clave2026')
  })

  test('ingresa aunque el navegador haya autocompletado sin avisar (07-12-2026)', async () => {
    const valor = renderizar()
    // El autocompletado llena los campos sin el evento que escucha React.
    const correo = screen.getByLabelText('Correo electrónico') as HTMLInputElement
    const clave = screen.getByLabelText('Contraseña') as HTMLInputElement
    correo.value = 'auxiliar@prueba.pe'
    clave.value = 'Clave2026'
    await userEvent.click(screen.getByRole('button', { name: 'Ingresar' }))

    expect(await screen.findByText('Inicio de prueba')).toBeInTheDocument()
    expect(valor.ingresar).toHaveBeenCalledWith('auxiliar@prueba.pe', 'Clave2026')
  })

  test('muestra el aviso de una sesión terminada por el servidor', () => {
    renderizar({
      sesion: {
        estado: 'anonimo',
        aviso: {
          tipo: 'aviso',
          texto: 'La sesión venció por inactividad. Inicia sesión nuevamente.',
        },
      },
    })

    expect(screen.getByRole('status')).toHaveTextContent('venció por inactividad')
  })

  test('tras cerrar sesión indica que puede ingresar otro operador', () => {
    renderizar({
      sesion: {
        estado: 'anonimo',
        aviso: { tipo: 'info', texto: MENSAJE_SESION_CERRADA },
      },
    })

    expect(screen.getByRole('status')).toHaveTextContent('su propia cuenta')
  })

  test('permite mostrar y ocultar la contraseña', async () => {
    renderizar()
    const campo = screen.getByLabelText('Contraseña')
    expect(campo).toHaveAttribute('type', 'password')

    await userEvent.click(screen.getByRole('button', { name: 'Mostrar contraseña' }))
    expect(campo).toHaveAttribute('type', 'text')

    await userEvent.click(screen.getByRole('button', { name: 'Ocultar contraseña' }))
    expect(campo).toHaveAttribute('type', 'password')
  })
})
