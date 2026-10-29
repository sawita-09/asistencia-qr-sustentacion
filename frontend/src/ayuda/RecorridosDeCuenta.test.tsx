import { act, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Route, Routes } from 'react-router'
import { afterEach, describe, expect, test } from 'vitest'

import { ADMIN, renderizarAutenticado } from '../features/organizacion/pruebas'
import type { CuentaActual, RolPersonal } from '../types/acceso'
import { RecorridosDeCuenta } from './RecorridosDeCuenta'
import { EVENTO_RELANZAR, claveVisto, marcarVisto, relanzarRecorridos } from './recorridos'

function personal(roles: RolPersonal[]): CuentaActual {
  return { ...ADMIN, roles }
}

function mostrar(cuenta: CuentaActual, ruta = '/') {
  return renderizarAutenticado(
    <Routes>
      <Route
        path="*"
        element={
          <>
            <p>Contenido</p>
            <RecorridosDeCuenta cuenta={cuenta} rutaInicio="/" />
          </>
        }
      />
    </Routes>,
    cuenta,
    ruta,
  )
}

afterEach(() => localStorage.clear())

describe('RecorridosDeCuenta (N-188)', () => {
  test('al primer ingreso, en Inicio, empieza solo; al terminar queda visto y no vuelve', async () => {
    const cuenta = personal(['AUXILIAR'])
    const { unmount } = mostrar(cuenta)
    const dialogo = screen.getByRole('dialog', { name: 'Recorrido guiado' })
    expect(dialogo).toHaveTextContent('1 de 7')
    for (let i = 0; i < 6; i++)
      await userEvent.click(screen.getByRole('button', { name: 'Siguiente' }))
    await userEvent.click(screen.getByRole('button', { name: 'Terminar' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(localStorage.getItem(claveVisto('AUXILIAR'))).toBe('1')

    unmount()
    mostrar(cuenta)
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  test('cerrarlo antes de terminar también lo marca como visto (no insiste)', async () => {
    mostrar(personal(['DOCENTE']))
    await userEvent.click(screen.getByRole('button', { name: 'Cerrar el recorrido' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(localStorage.getItem(claveVisto('DOCENTE'))).toBe('1')
  })

  test('fuera de Inicio no empieza (por ejemplo, al entrar por un enlace directo)', () => {
    mostrar(personal(['AUXILIAR']), '/estudiantes/abc')
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  test('con dos roles, primero el de administrador y después el de auxiliar', async () => {
    mostrar(personal(['ADMIN', 'AUXILIAR']))
    const dialogo = screen.getByRole('dialog', { name: 'Recorrido guiado' })
    expect(dialogo).toHaveTextContent(/Institución|Configuración/)
    await userEvent.click(screen.getByRole('button', { name: 'Cerrar el recorrido' }))
    expect(screen.getByRole('dialog', { name: 'Recorrido guiado' })).toHaveTextContent('1 de 7')
    expect(localStorage.getItem(claveVisto('ADMIN'))).toBe('1')
    expect(localStorage.getItem(claveVisto('AUXILIAR'))).toBeNull()
  })

  test('«Ver el recorrido otra vez» olvida los vistos y lo relanza', async () => {
    const cuenta = personal(['AUXILIAR'])
    marcarVisto('AUXILIAR')
    mostrar(cuenta)
    expect(screen.queryByRole('dialog')).toBeNull()

    act(() => relanzarRecorridos(cuenta))
    expect(screen.getByRole('dialog', { name: 'Recorrido guiado' })).toHaveTextContent('1 de 7')
    expect(localStorage.getItem(claveVisto('AUXILIAR'))).toBeNull()
  })

  test('el evento de relanzar tiene un nombre fijo que la página de ayuda usa', () => {
    expect(EVENTO_RELANZAR).toBe('ayuda:recorrido')
  })
})
