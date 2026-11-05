import {
  Activity,
  ArrowLeftRight,
  Backpack,
  ChartColumn,
  CircleHelp,
  ScrollText,
  Ban,
  ClipboardPen,
  FileSpreadsheet,
  FileCheck,
  FilePen,
  ListChecks,
  Lock,
  ScanLine,
  CalendarCheck2,
  ClockAlert,
  GraduationCap,
  House,
  Inbox,
  MessageSquareWarning,
  IdCard,
  Settings,
  Siren,
  Users,
  UserCheck,
  UsersRound,
} from 'lucide-react'

import type { RolPersonal } from '../types/acceso'
import { RUTAS_CONFIGURACION } from './configuracion'

export type ElementoMenu = {
  ruta: string
  texto: string
  Icono: typeof House
  roles: readonly RolPersonal[] | null
  /** Otras direcciones en las que esta entrada se marca como actual. */
  activoEn?: readonly string[]
  /** Número que se muestra junto al texto (N-93 incidencias por asumir, N-125 solicitudes). */
  contador?: 'incidencias' | 'vinculos' | 'casos' | 'alertas'
}

export type GrupoMenu = { titulo: string | null; elementos: ElementoMenu[] }

/**
 * Solo módulos que ya existen (cada fase agrega los suyos: asistencia en F7,
 * correcciones en F8, cierre mensual y reportes en F9). El menú es una guía: la autorización la decide el servidor.
 */
export const GRUPOS_MENU: GrupoMenu[] = [
  {
    titulo: null,
    elementos: [
      { ruta: '/', texto: 'Inicio', Icono: House, roles: null },
      {
        ruta: '/incidencias',
        texto: 'Incidencias',
        Icono: MessageSquareWarning,
        roles: ['ADMIN', 'AUXILIAR', 'DOCENTE'],
        contador: 'incidencias',
      },
    ],
  },
  {
    titulo: 'Asistencia',
    elementos: [
      {
        ruta: '/asistencia/escaner',
        texto: 'Escáner',
        Icono: ScanLine,
        roles: ['ADMIN', 'AUXILIAR'],
      },
      {
        ruta: '/asistencia/manual',
        texto: 'Registro manual',
        Icono: ClipboardPen,
        roles: ['ADMIN', 'AUXILIAR'],
      },
      {
        ruta: '/asistencia/movimientos',
        texto: 'Movimientos',
        Icono: ArrowLeftRight,
        roles: ['ADMIN', 'AUXILIAR'],
      },
      {
        ruta: '/asistencia/pendientes-salida',
        texto: 'Pendientes de salida',
        Icono: ClockAlert,
        roles: ['ADMIN', 'AUXILIAR'],
      },
      {
        ruta: '/asistencia/cierre',
        texto: 'Cierre del día',
        Icono: Lock,
        roles: ['ADMIN', 'AUXILIAR'],
      },
      {
        ruta: '/asistencia/cierre-mensual',
        texto: 'Cierre mensual',
        Icono: CalendarCheck2,
        roles: ['ADMIN', 'AUXILIAR'],
      },
      {
        ruta: '/asistencia/correccion',
        texto: 'Corregir asistencia',
        Icono: FilePen,
        roles: ['ADMIN', 'AUXILIAR'],
      },
      {
        ruta: '/asistencia/justificaciones',
        texto: 'Justificaciones',
        Icono: FileCheck,
        roles: ['ADMIN', 'AUXILIAR'],
      },
      {
        ruta: '/asistencia/suspensiones',
        texto: 'Suspensiones',
        Icono: Ban,
        roles: ['ADMIN', 'AUXILIAR'],
      },
      {
        ruta: '/asistencia/casos',
        texto: 'Casos en revisión',
        Icono: Inbox,
        roles: ['ADMIN', 'AUXILIAR'],
        contador: 'casos',
      },
      {
        // F14 (N-205): patrones de asistencia para revisar; el tutor solo lee las de sus aulas.
        ruta: '/asistencia/alertas',
        texto: 'Alertas de asistencia',
        Icono: Siren,
        roles: ['ADMIN', 'AUXILIAR', 'DOCENTE'],
        contador: 'alertas',
      },
      {
        ruta: '/asistencia/relacion',
        texto: 'Relación diaria',
        Icono: ListChecks,
        roles: ['ADMIN', 'AUXILIAR', 'DOCENTE'],
      },
    ],
  },
  {
    titulo: 'Reportes',
    elementos: [
      {
        ruta: '/reportes/mensual',
        texto: 'Reporte mensual',
        Icono: FileSpreadsheet,
        roles: ['ADMIN', 'AUXILIAR'],
      },
      {
        ruta: '/reportes/estadisticas',
        texto: 'Estadísticas',
        Icono: ChartColumn,
        roles: ['ADMIN', 'AUXILIAR', 'DOCENTE'],
      },
      {
        ruta: '/reportes/actividad',
        texto: 'Actividad',
        Icono: Activity,
        roles: ['ADMIN', 'AUXILIAR'],
      },
      {
        ruta: '/reportes/auditoria',
        texto: 'Auditoría',
        Icono: ScrollText,
        roles: ['ADMIN', 'AUXILIAR'],
      },
    ],
  },
  {
    titulo: 'Comunidad educativa',
    elementos: [
      {
        ruta: '/estudiantes',
        texto: 'Estudiantes',
        Icono: Backpack,
        roles: ['ADMIN', 'AUXILIAR', 'DOCENTE'],
      },
      {
        ruta: '/carnets',
        texto: 'Carnets QR',
        Icono: IdCard,
        roles: ['ADMIN', 'AUXILIAR', 'DOCENTE'],
      },
      {
        ruta: '/apoderados/solicitudes',
        texto: 'Solicitudes de apoderados',
        Icono: UserCheck,
        roles: ['ADMIN', 'AUXILIAR'],
        contador: 'vinculos',
      },
      { ruta: '/personal', texto: 'Personal', Icono: Users, roles: ['ADMIN'] },
      {
        ruta: '/organizacion/docentes',
        texto: 'Asignación docente',
        Icono: GraduationCap,
        roles: ['ADMIN'],
      },
    ],
  },
  {
    // Organización escolar e institución, juntas con su propio submenú (LayoutConfiguracion).
    titulo: null,
    elementos: [
      {
        ruta: '/configuracion',
        texto: 'Configuración',
        Icono: Settings,
        roles: ['ADMIN', 'AUXILIAR'],
        activoEn: RUTAS_CONFIGURACION,
      },
      // Para el personal que también es madre, padre o apoderado (ADR-14, N-117).
      { ruta: '/mi-familia', texto: 'Mi familia', Icono: UsersRound, roles: null },
      // Manual de uso dentro del sistema (RF-AYU-01, N-187).
      { ruta: '/ayuda', texto: 'Ayuda', Icono: CircleHelp, roles: null },
    ],
  },
]
