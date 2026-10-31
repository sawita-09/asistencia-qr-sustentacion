import { createContext, useContext } from 'react'

import type { CuentaActual, RolPersonal } from '../types/acceso'

// Cambio de operador en equipos compartidos (RF-ACC-06): se cierra la sesión y la
// siguiente persona ingresa con su propia cuenta.
export const MENSAJE_SESION_CERRADA =
  'Sesión cerrada. La siguiente persona puede ingresar con su propia cuenta.'

/** Mensaje para la pantalla de ingreso: informativo (cierre voluntario) o de advertencia. */
export type AvisoSesion = { tipo: 'info' | 'aviso'; texto: string }

export type EstadoSesion =
  | { estado: 'cargando' }
  | { estado: 'anonimo'; aviso: AvisoSesion | null }
  | { estado: 'autenticado'; cuenta: CuentaActual }
  /** Sin red y con la última cuenta conocida (N-199): solo abre el escáner. */
  | { estado: 'sin_conexion'; cuenta: CuentaActual }
  | { estado: 'error'; mensaje: string }

export type ValorSesion = {
  sesion: EstadoSesion
  /** Correo y contraseña. Lanza un Error con mensaje público si no se puede ingresar. */
  ingresar: (correo: string, contrasena: string) => Promise<void>
  /** Tras activar o restablecer la contraseña (la sesión ya existe en Auth). */
  completarIngreso: () => Promise<void>
  /** Cierre voluntario o cambio de operador. */
  cerrarSesion: () => Promise<void>
  reintentar: () => void
}

export const ContextoSesion = createContext<ValorSesion | null>(null)

export function useSesion(): ValorSesion {
  const valor = useContext(ContextoSesion)
  if (!valor) {
    throw new Error('useSesion debe usarse dentro de <ProveedorSesion>.')
  }
  return valor
}

/** Cuenta autenticada o, sin red, la última conocida (solo dentro de rutas protegidas). */
export function useCuenta(): CuentaActual {
  const { sesion } = useSesion()
  if (sesion.estado !== 'autenticado' && sesion.estado !== 'sin_conexion') {
    throw new Error('useCuenta requiere una sesión autenticada.')
  }
  return sesion.cuenta
}

/** Modo «Sin conexión» (N-199): solo el escáner funciona y no se consulta al servidor. */
export function useSinConexion(): boolean {
  return useSesion().sesion.estado === 'sin_conexion'
}

/** Solo adapta la interfaz: la autorización real la decide el servidor. */
export function tieneAlgunRol(
  roles: readonly RolPersonal[],
  admitidos: readonly RolPersonal[] | null,
): boolean {
  return admitidos === null || roles.some((rol) => admitidos.includes(rol))
}
