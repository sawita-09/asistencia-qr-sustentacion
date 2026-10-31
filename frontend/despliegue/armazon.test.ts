// @vitest-environment node
import { describe, expect, test } from 'vitest'

import {
  ARCHIVOS_PUBLICOS_DEL_ARMAZON,
  archivosDelArmazon,
  inyectarArmazon,
  MARCA_ARMAZON,
  versionDelArmazon,
} from './armazon.ts'

describe('lista del armazón (N-198, ADR-16)', () => {
  test('la página va como «/», con los JS y CSS de la compilación y los archivos públicos fijos', () => {
    const archivos = archivosDelArmazon([
      'index.html',
      'assets/index-AbC123.js',
      'assets/EscanerPage-XyZ789.js',
      'assets/index-Def456.css',
      '_headers',
      'assets/index-AbC123.js.map',
    ])
    expect(archivos).toEqual([
      '/',
      '/assets/EscanerPage-XyZ789.js',
      '/assets/index-AbC123.js',
      '/assets/index-Def456.css',
      ...ARCHIVOS_PUBLICOS_DEL_ARMAZON,
    ])
  })

  test('nunca guarda la API, las capturas de la ayuda ni el fondo del ingreso', () => {
    const archivos = archivosDelArmazon(['index.html', 'assets/index-AbC123.js'])
    expect(archivos.some((a) => a.startsWith('/api'))).toBe(false)
    expect(archivos.some((a) => a.startsWith('/capturas/'))).toBe(false)
    expect(archivos).not.toContain('/images/fondo-acceso.jpg')
    expect(archivos).toContain('/images/logo-alfonso-ugarte.png')
    expect(archivos).toContain('/manifest.webmanifest')
  })
})

describe('versión del armazón', () => {
  const base = [
    { ruta: '/', contenido: '<html>1</html>' },
    { ruta: '/iconos/icono-192.png', contenido: new Uint8Array([1, 2, 3]) },
  ]

  test('es la misma con el mismo contenido y cambia si cambia cualquier archivo', () => {
    expect(versionDelArmazon(base)).toBe(versionDelArmazon([...base].reverse()))
    expect(versionDelArmazon(base)).toMatch(/^[0-9a-f]{12}$/)
    // Un ícono sin huella en el nombre también renueva la caché.
    const otroIcono = [base[0], { ruta: '/iconos/icono-192.png', contenido: new Uint8Array([9]) }]
    expect(versionDelArmazon(otroIcono)).not.toBe(versionDelArmazon(base))
    const otraPagina = [{ ruta: '/', contenido: '<html>2</html>' }, base[1]]
    expect(versionDelArmazon(otraPagina)).not.toBe(versionDelArmazon(base))
  })
})

describe('inyección en sw.js', () => {
  test('reemplaza la marca una sola vez por la versión y los archivos', () => {
    const codigo = `const A = 1\n${MARCA_ARMAZON}\nconsole.log(ARMAZON)\n`
    const resultado = inyectarArmazon(codigo, { version: 'abc123', archivos: ['/', '/a.js'] })
    expect(resultado).toContain('const ARMAZON = {"version":"abc123","archivos":["/","/a.js"]}')
    expect(resultado).not.toContain(MARCA_ARMAZON)
  })

  test('falla si sw.js no tiene la marca (el sitio quedaría sin arranque sin red)', () => {
    expect(() => inyectarArmazon('const ARMAZON = {}', { version: 'x', archivos: [] })).toThrow(
      /marca/,
    )
  })
})
