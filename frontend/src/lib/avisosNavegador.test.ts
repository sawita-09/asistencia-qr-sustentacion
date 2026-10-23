import { afterEach, describe, expect, test, vi } from 'vitest'

import { claveABytes, esIos, soporteAvisos } from './avisosNavegador'

afterEach(() => vi.unstubAllGlobals())

describe('avisos en el navegador (F11e)', () => {
  test('la clave pública VAPID (base64url) se convierte en bytes', () => {
    expect(Array.from(claveABytes('AQID_-8'))).toEqual([1, 2, 3, 255, 239])
  })

  test('reconoce iPhone y iPad (que se presenta como Mac con pantalla táctil)', () => {
    expect(esIos('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)', 5)).toBe(true)
    expect(esIos('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', 5)).toBe(true)
    expect(esIos('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', 0)).toBe(false)
    expect(esIos('Mozilla/5.0 (Linux; Android 14; Pixel 8)', 5)).toBe(false)
  })

  test('sin Web Push, un iPhone sin instalar recibe la instrucción de instalar (N-162)', () => {
    // jsdom no tiene PushManager: es como Safari en iPhone fuera de la pantalla de inicio.
    vi.stubGlobal('navigator', {
      ...navigator,
      userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0)',
    })
    expect(soporteAvisos()).toBe('instalar_en_ios')
    vi.stubGlobal('navigator', { ...navigator, userAgent: 'Mozilla/5.0 (X11; Linux x86_64)' })
    expect(soporteAvisos()).toBe('no_soportado')
  })
})
