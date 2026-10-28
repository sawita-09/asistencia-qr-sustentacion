import { matchPath } from 'react-router'

import type { CuentaActual, RolPersonal } from '../types/acceso'

/** Grupos del índice de la ayuda, en el orden del menú (N-187). */
export const GRUPOS_AYUDA = [
  'Primeros pasos',
  'Asistencia',
  'Reportes',
  'Comunidad educativa',
  'Configuración',
  'Familia',
] as const

export type GrupoAyuda = (typeof GRUPOS_AYUDA)[number]

export type Capitulo = {
  /** Identificador y nombre del archivo `capitulos/<id>.md`. */
  id: string
  titulo: string
  grupo: GrupoAyuda
  /** Roles del personal que lo ven; `null` = todo el personal; `[]` = solo familia. */
  roles: readonly RolPersonal[] | null
  /** Lo ve la cuenta de familia y el personal con perfil de apoderado. */
  familia?: boolean
  /** Se muestra sin sesión en `/ayuda/familias` (RF-AYU-02). */
  publico?: boolean
  /** Patrones de ruta (los de `App.tsx`) cuyo botón «?» abre este capítulo. */
  rutas: readonly string[]
  /** Pantalla clave: lleva captura (F15b) y recorrido propio (F15d). */
  clave?: boolean
}

export const CAPITULOS: readonly Capitulo[] = []

/** Capítulo que corresponde a la dirección actual (el botón «?»), si lo hay. */
export function capituloDeRuta(pathname: string): Capitulo | undefined {
  return CAPITULOS.find((c) => c.rutas.some((patron) => matchPath(patron, pathname) !== null))
}

/** Capítulos que puede leer quien entra: por rol del personal o por su perfil de familia. */
export function capitulosVisibles(cuenta: CuentaActual | null): Capitulo[] {
  if (cuenta === null) return CAPITULOS.filter((c) => c.publico === true)
  if (cuenta.tipo === 'FAMILIA') return CAPITULOS.filter((c) => c.familia === true)
  return CAPITULOS.filter((c) => {
    if (c.familia === true && cuenta.apoderado) return true
    if (c.roles === null) return true
    return c.roles.some((rol) => cuenta.roles.includes(rol))
  })
}
