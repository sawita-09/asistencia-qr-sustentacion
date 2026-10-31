/**
 * Última cuenta conocida en este equipo (N-199, N-200, ADR-16): con ella el escáner abre sin
 * red. Solo la del administrador o el auxiliar confirmada por el servidor, sin contraseñas,
 * tokens ni correo. Se olvida al cerrar sesión o si el servidor la rechaza.
 *
 * También el cierre pendiente (RF-ACC-06): cerrar sesión sin red no llega al servidor y, si el
 * token ya venció, Supabase tampoco borra su sesión; la marca obliga a completarlo al volver la
 * red antes de abrir ninguna sesión.
 */
import type { CuentaActual } from '../types/acceso'
import { inicioDeActividad, INACTIVIDAD_MAXIMA_MS, vencidaPorInactividad } from './actividad'

export const CLAVE_CUENTA_CONOCIDA = 'asistencia.cuenta_sin_conexion'
export const CLAVE_CIERRE_PENDIENTE = 'asistencia.cierre_pendiente'

/** Solo quien usa el escáner (N-194): administrador o auxiliar. */
function trabajaSinConexion(cuenta: CuentaActual): boolean {
  return (
    cuenta.tipo === 'PERSONAL' && cuenta.roles.some((rol) => rol === 'ADMIN' || rol === 'AUXILIAR')
  )
}

function esCuenta(valor: unknown): valor is CuentaActual {
  if (typeof valor !== 'object' || valor === null) return false
  const c = valor as Record<string, unknown>
  return (
    typeof c.id === 'string' &&
    c.tipo === 'PERSONAL' &&
    typeof c.nombres === 'string' &&
    typeof c.apellidos === 'string' &&
    Array.isArray(c.roles) &&
    c.roles.every((rol) => typeof rol === 'string') &&
    typeof c.apoderado === 'boolean' &&
    typeof c.sesion_vence_en === 'string' &&
    (c.inactividad_segundos === undefined || typeof c.inactividad_segundos === 'number')
  )
}

/** La recuerda si trabaja sin conexión; si no, olvida la anterior (es otra persona). */
export function recordarCuenta(cuenta: CuentaActual): void {
  if (!trabajaSinConexion(cuenta)) {
    olvidarCuenta()
    return
  }
  // Sin el correo: no hace falta para abrir el escáner.
  const { id, tipo, nombres, apellidos, roles, apoderado, sesion_vence_en } = cuenta
  const { inactividad_segundos } = cuenta
  const guardada = { id, tipo, nombres, apellidos, roles, apoderado, sesion_vence_en }
  try {
    localStorage.setItem(
      CLAVE_CUENTA_CONOCIDA,
      JSON.stringify({ ...guardada, inactividad_segundos }),
    )
  } catch {
    // Sin almacenamiento (modo privado estricto): sin red no abrirá.
  }
}

export function cuentaConocida(): CuentaActual | null {
  try {
    const valor: unknown = JSON.parse(localStorage.getItem(CLAVE_CUENTA_CONOCIDA) ?? 'null')
    return esCuenta(valor) && trabajaSinConexion(valor) ? { ...valor, correo: null } : null
  } catch {
    return null
  }
}

export function olvidarCuenta(): void {
  try {
    localStorage.removeItem(CLAVE_CUENTA_CONOCIDA)
  } catch {
    // Nada que olvidar.
  }
}

/**
 * N-200: vale mientras no pase el plazo sin actividad humana en este equipo, contando desde lo
 * más reciente entre lo confirmado por el servidor y la actividad compartida entre pestañas (el
 * mismo reloj de la página abierta).
 */
export function vigenteSinConexion(
  cuenta: CuentaActual,
  actividadCompartida: number | null,
  ahora: number,
): boolean {
  const plazo = cuenta.inactividad_segundos
    ? cuenta.inactividad_segundos * 1000
    : INACTIVIDAD_MAXIMA_MS
  const ultima = inicioDeActividad(cuenta.sesion_vence_en, actividadCompartida, ahora, plazo)
  return !vencidaPorInactividad(ultima, ahora, plazo)
}

export function marcarCierrePendiente(): void {
  try {
    localStorage.setItem(CLAVE_CIERRE_PENDIENTE, '1')
  } catch {
    // Sin almacenamiento: no hay cómo recordarlo.
  }
}

export function hayCierrePendiente(): boolean {
  try {
    return localStorage.getItem(CLAVE_CIERRE_PENDIENTE) !== null
  } catch {
    return false
  }
}

export function limpiarCierrePendiente(): void {
  try {
    localStorage.removeItem(CLAVE_CIERRE_PENDIENTE)
  } catch {
    // Nada que limpiar.
  }
}
