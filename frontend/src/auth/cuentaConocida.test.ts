import { ADMIN } from '../features/organizacion/pruebas'
import {
  CLAVE_CUENTA_CONOCIDA,
  cuentaConocida,
  hayCierrePendiente,
  limpiarCierrePendiente,
  marcarCierrePendiente,
  olvidarCuenta,
  recordarCuenta,
  vigenteSinConexion,
} from './cuentaConocida'

const HORA = 60 * 60_000
const AHORA = Date.parse('2026-10-30T13:00:00Z')

afterEach(() => localStorage.clear())

describe('última cuenta conocida (N-199)', () => {
  test('recuerda al administrador y al auxiliar sin el correo', () => {
    recordarCuenta({ ...ADMIN, roles: ['AUXILIAR'], inactividad_segundos: 3600 })
    const guardada = JSON.parse(localStorage.getItem(CLAVE_CUENTA_CONOCIDA)!)
    expect(guardada).not.toHaveProperty('correo')
    expect(cuentaConocida()).toEqual({
      ...ADMIN,
      correo: null,
      roles: ['AUXILIAR'],
      inactividad_segundos: 3600,
    })
  })

  test.each([
    ['el docente', { ...ADMIN, roles: ['DOCENTE' as const] }],
    ['la familia', { ...ADMIN, tipo: 'FAMILIA' as const, roles: [] }],
  ])('%s no se recuerda y borra la cuenta anterior del equipo', (_quien, cuenta) => {
    recordarCuenta(ADMIN)
    recordarCuenta(cuenta)
    expect(cuentaConocida()).toBeNull()
  })

  test('olvidarla la borra; un contenido dañado se ignora', () => {
    recordarCuenta(ADMIN)
    olvidarCuenta()
    expect(cuentaConocida()).toBeNull()
    localStorage.setItem(CLAVE_CUENTA_CONOCIDA, '{"id":1}')
    expect(cuentaConocida()).toBeNull()
    localStorage.setItem(CLAVE_CUENTA_CONOCIDA, 'no es json')
    expect(cuentaConocida()).toBeNull()
  })
})

describe('límite del modo sin conexión (N-200, RF-ACC-05)', () => {
  const cuenta = (venceEnMs: number) => ({
    ...ADMIN,
    sesion_vence_en: new Date(venceEnMs).toISOString(),
    inactividad_segundos: 3600,
  })

  test('vale mientras el servidor no dio por vencida la sesión', () => {
    expect(vigenteSinConexion(cuenta(AHORA + 10 * 60_000), null, AHORA)).toBe(true)
    expect(vigenteSinConexion(cuenta(AHORA - 60_000), null, AHORA)).toBe(false)
  })

  test('cuenta la actividad del equipo aunque el servidor ya no la reciba (opción elegida)', () => {
    // El servidor la daba por vencida hace 2 horas, pero el auxiliar siguió trabajando sin red.
    const actividad = AHORA - 50 * 60_000
    expect(vigenteSinConexion(cuenta(AHORA - 2 * HORA), actividad, AHORA)).toBe(true)
    expect(vigenteSinConexion(cuenta(AHORA - 2 * HORA), AHORA - HORA - 60_000, AHORA)).toBe(false)
  })

  test('sin plazo informado usa una hora', () => {
    const sinPlazo = { ...ADMIN, sesion_vence_en: new Date(AHORA - 3 * HORA).toISOString() }
    expect(vigenteSinConexion(sinPlazo, AHORA - 59 * 60_000, AHORA)).toBe(true)
    expect(vigenteSinConexion(sinPlazo, AHORA - 61 * 60_000, AHORA)).toBe(false)
  })
})

describe('cierre pendiente (RF-ACC-06)', () => {
  test('se marca, se consulta y se limpia', () => {
    expect(hayCierrePendiente()).toBe(false)
    marcarCierrePendiente()
    expect(hayCierrePendiente()).toBe(true)
    limpiarCierrePendiente()
    expect(hayCierrePendiente()).toBe(false)
  })
})
