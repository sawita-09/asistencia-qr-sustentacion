import { registrarServiceWorker } from './serviceWorker'

function navegadorFalso(registrar = vi.fn().mockResolvedValue({})) {
  return {
    navegador: { serviceWorker: { register: registrar } } as unknown as Navigator,
    registrar,
  }
}

describe('registro del service worker al iniciar (N-198)', () => {
  test('en la versión compilada se registra para todo el sitio', async () => {
    const { navegador, registrar } = navegadorFalso()
    await registrarServiceWorker({ produccion: true, navegador })
    expect(registrar).toHaveBeenCalledWith('/sw.js', { scope: '/' })
  })

  test('en desarrollo no se registra (Vite sirve los archivos sin huella)', async () => {
    const { navegador, registrar } = navegadorFalso()
    await registrarServiceWorker({ produccion: false, navegador })
    expect(registrar).not.toHaveBeenCalled()
  })

  test('un navegador sin service worker sigue funcionando', async () => {
    await expect(
      registrarServiceWorker({ produccion: true, navegador: {} as Navigator }),
    ).resolves.toBeUndefined()
  })

  test('si el registro falla, la aplicación no se entera', async () => {
    const { navegador } = navegadorFalso(vi.fn().mockRejectedValue(new Error('SecurityError')))
    await expect(registrarServiceWorker({ produccion: true, navegador })).resolves.toBeUndefined()
  })
})
