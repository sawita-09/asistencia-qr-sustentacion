import { matchPath } from 'react-router'

import type { CuentaActual, RolPersonal } from '../types/acceso'

/** Grupos del índice de la ayuda, en el orden del menú (N-187). */
export const GRUPOS_AYUDA = [
  'Primeros pasos',
  'Asistencia',
  'Reportes',
  'Estudiantes y personal',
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

const AA = ['ADMIN', 'AUXILIAR'] as const
const AAD = ['ADMIN', 'AUXILIAR', 'DOCENTE'] as const
const ADMIN = ['ADMIN'] as const

export const CAPITULOS: readonly Capitulo[] = [
  // Primeros pasos
  {
    id: 'acceso',
    titulo: 'Ingresar y recuperar la contraseña',
    grupo: 'Primeros pasos',
    roles: null,
    familia: true,
    publico: true,
    rutas: ['/ingresar', '/recuperar', '/activar', '/restablecer', '/confirmar-correo'],
  },
  {
    id: 'inicio',
    titulo: 'Inicio',
    grupo: 'Primeros pasos',
    roles: null,
    rutas: ['/'],
    clave: true,
  },
  {
    id: 'avisos',
    titulo: 'Avisos (la campana)',
    grupo: 'Primeros pasos',
    roles: null,
    rutas: ['/avisos'],
  },
  // Asistencia
  {
    id: 'escaner',
    titulo: 'Escáner QR',
    grupo: 'Asistencia',
    roles: AA,
    rutas: ['/asistencia/escaner'],
    clave: true,
  },
  {
    id: 'registro-manual',
    titulo: 'Registro manual',
    grupo: 'Asistencia',
    roles: AA,
    rutas: ['/asistencia/manual'],
    clave: true,
  },
  {
    id: 'movimientos',
    titulo: 'Salidas y regresos',
    grupo: 'Asistencia',
    roles: AA,
    rutas: ['/asistencia/movimientos'],
    clave: true,
  },
  {
    id: 'pendientes-salida',
    titulo: 'Sin salida registrada',
    grupo: 'Asistencia',
    roles: AA,
    rutas: ['/asistencia/pendientes-salida'],
  },
  {
    id: 'cierre-dia',
    titulo: 'Cerrar el día',
    grupo: 'Asistencia',
    roles: AA,
    rutas: ['/asistencia/cierre'],
    clave: true,
  },
  {
    id: 'cierre-mensual',
    titulo: 'Cerrar el mes',
    grupo: 'Asistencia',
    roles: AA,
    rutas: ['/asistencia/cierre-mensual'],
  },
  {
    id: 'corregir-asistencia',
    titulo: 'Corregir asistencia',
    grupo: 'Asistencia',
    roles: AA,
    rutas: ['/asistencia/correccion'],
  },
  {
    id: 'justificaciones',
    titulo: 'Justificaciones',
    grupo: 'Asistencia',
    roles: AA,
    rutas: ['/asistencia/justificaciones', '/asistencia/justificaciones/lista'],
  },
  {
    id: 'suspensiones',
    titulo: 'Suspensiones',
    grupo: 'Asistencia',
    roles: AA,
    rutas: ['/asistencia/suspensiones', '/asistencia/suspendidos'],
  },
  {
    id: 'casos-revision',
    titulo: 'Registros por revisar',
    grupo: 'Asistencia',
    roles: AA,
    rutas: ['/asistencia/casos'],
  },
  {
    id: 'asistente',
    titulo: 'Asistente',
    grupo: 'Asistencia',
    roles: AAD,
    rutas: ['/asistente', '/reportes/asistente-ia'],
  },
  {
    id: 'alertas',
    titulo: 'Alertas de asistencia',
    grupo: 'Asistencia',
    roles: AAD,
    rutas: ['/asistencia/alertas', '/asistencia/alertas/:id'],
  },
  {
    id: 'riesgo',
    titulo: 'Riesgo estimado de inasistencia',
    grupo: 'Asistencia',
    roles: AAD,
    rutas: ['/asistencia/riesgo'],
  },
  {
    id: 'relacion-diaria',
    titulo: 'Asistencia del día',
    grupo: 'Asistencia',
    roles: AAD,
    rutas: ['/asistencia/relacion'],
  },
  // Reportes
  {
    id: 'reporte-mensual',
    titulo: 'Reporte mensual',
    grupo: 'Reportes',
    roles: AA,
    rutas: ['/reportes/mensual'],
  },
  {
    id: 'estadisticas',
    titulo: 'Estadísticas',
    grupo: 'Reportes',
    roles: AAD,
    rutas: ['/reportes/estadisticas'],
  },
  {
    id: 'actividad',
    titulo: 'Actividad del personal',
    grupo: 'Reportes',
    roles: AA,
    rutas: ['/reportes/actividad'],
  },
  {
    id: 'auditoria',
    titulo: 'Auditoría',
    grupo: 'Reportes',
    roles: AA,
    rutas: ['/reportes/auditoria'],
  },
  // Estudiantes y personal
  {
    id: 'estudiantes',
    titulo: 'Estudiantes',
    grupo: 'Estudiantes y personal',
    roles: AAD,
    rutas: ['/estudiantes'],
    clave: true,
  },
  {
    id: 'ficha-estudiante',
    titulo: 'Ficha del estudiante',
    grupo: 'Estudiantes y personal',
    roles: AAD,
    rutas: ['/estudiantes/:id'],
    clave: true,
  },
  {
    id: 'estudiantes-sin-aula',
    titulo: 'Estudiantes sin aula',
    grupo: 'Estudiantes y personal',
    roles: AA,
    rutas: ['/estudiantes/sin-aula'],
  },
  {
    id: 'importar-nominas',
    titulo: 'Importar nóminas',
    grupo: 'Estudiantes y personal',
    roles: AA,
    rutas: ['/estudiantes/importar', '/estudiantes/importar/lotes'],
    clave: true,
  },
  {
    id: 'carnets',
    titulo: 'Carnets QR',
    grupo: 'Estudiantes y personal',
    roles: AAD,
    rutas: ['/carnets'],
  },
  {
    id: 'solicitudes-apoderados',
    titulo: 'Solicitudes de apoderados',
    grupo: 'Estudiantes y personal',
    roles: AAD,
    rutas: ['/apoderados/solicitudes', '/apoderados/solicitudes/:id'],
    clave: true,
  },
  {
    id: 'incidencias',
    titulo: 'Incidencias',
    grupo: 'Estudiantes y personal',
    roles: AAD,
    rutas: ['/incidencias', '/incidencias/:id'],
  },
  {
    id: 'personal',
    titulo: 'Personal',
    grupo: 'Estudiantes y personal',
    roles: ADMIN,
    rutas: ['/personal'],
  },
  {
    id: 'ficha-personal',
    titulo: 'Ficha del personal',
    grupo: 'Estudiantes y personal',
    roles: AA,
    rutas: ['/personal/:id'],
  },
  {
    id: 'asignacion-docente',
    titulo: 'Docentes y sus aulas',
    grupo: 'Estudiantes y personal',
    roles: ADMIN,
    rutas: ['/organizacion/docentes'],
  },
  // Configuración
  {
    id: 'configuracion',
    titulo: 'Configuración',
    grupo: 'Configuración',
    roles: AA,
    rutas: ['/configuracion'],
  },
  {
    id: 'institucion',
    titulo: 'Institución',
    grupo: 'Configuración',
    roles: ADMIN,
    rutas: ['/organizacion/institucion'],
  },
  {
    id: 'anios-aulas',
    titulo: 'Años escolares y aulas',
    grupo: 'Configuración',
    roles: ADMIN,
    rutas: ['/organizacion/anios', '/organizacion/anios/:id/limpieza'],
  },
  {
    id: 'calendario',
    titulo: 'Calendario escolar',
    grupo: 'Configuración',
    roles: AA,
    rutas: ['/organizacion/calendario'],
  },
  {
    id: 'horarios',
    titulo: 'Horarios',
    grupo: 'Configuración',
    roles: AA,
    rutas: ['/organizacion/horarios'],
  },
  {
    id: 'bloqueos',
    titulo: 'Bloqueos y habilitaciones',
    grupo: 'Configuración',
    roles: AA,
    rutas: ['/organizacion/bloqueos'],
  },
  {
    id: 'tareas-automaticas',
    titulo: 'Tareas automáticas',
    grupo: 'Configuración',
    roles: AA,
    rutas: ['/organizacion/tareas'],
  },
  // Familia (el personal con perfil de apoderado también los ve, N-117)
  {
    id: 'registro-familia',
    titulo: 'Crear la cuenta de familia',
    grupo: 'Familia',
    roles: [],
    familia: true,
    publico: true,
    rutas: ['/registro'],
  },
  {
    id: 'mi-familia',
    titulo: 'Mi familia',
    grupo: 'Familia',
    roles: [],
    familia: true,
    publico: true,
    rutas: ['/mi-familia', '/familia', '/mi-familia/mis-datos', '/familia/mis-datos'],
    clave: true,
  },
  {
    id: 'asistencia-hijo',
    titulo: 'Asistencia de mi hijo',
    grupo: 'Familia',
    roles: [],
    familia: true,
    rutas: ['/mi-familia/estudiantes/:id', '/familia/estudiantes/:id'],
  },
  {
    id: 'avisos-celular',
    titulo: 'Avisos en el celular',
    grupo: 'Familia',
    roles: [],
    familia: true,
    publico: true,
    rutas: [],
  },
]

/**
 * Capítulo que corresponde a la dirección actual (el botón «?»), si lo hay. Una dirección
 * escrita tal cual gana a un patrón con parámetro: `/estudiantes/importar` es Importar
 * nóminas, no la ficha de un estudiante (`/estudiantes/:id`).
 */
export function capituloDeRuta(pathname: string): Capitulo | undefined {
  const direccion = pathname.replace(/\/+$/, '') || '/'
  return (
    CAPITULOS.find((c) => c.rutas.includes(direccion)) ??
    CAPITULOS.find((c) => c.rutas.some((patron) => matchPath(patron, pathname) !== null))
  )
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
