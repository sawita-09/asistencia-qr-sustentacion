import {
  Activity,
  ArrowLeftRight,
  Backpack,
  Bot,
  ChartColumn,
  ChartNoAxesCombined,
  CircleHelp,
  Ban,
  ClipboardPen,
  FileSpreadsheet,
  FileCheck,
  FilePen,
  ListChecks,
  Lock,
  ScanLine,
  CalendarCheck2,
  CalendarClock,
  ClipboardList,
  Clock,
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
  /** Para quien solo es docente, la entrada exige una tutoría vigente (N-210). */
  requiereTutoria?: boolean
}

/** Submenú que se despliega (W15): agrupa pantallas de un mismo trabajo. */
export type Submenu = { titulo: string; Icono: typeof House; elementos: ElementoMenu[] }
export type EntradaMenu = ElementoMenu | Submenu
/** Sección del menú con su rótulo («Asistencia», «Gestión») o sin él. */
export type SeccionMenu = { titulo: string | null; entradas: EntradaMenu[] }

export const esSubmenu = (entrada: EntradaMenu): entrada is Submenu => 'elementos' in entrada

/** ¿La entrada se marca como actual en esta dirección? Mismo criterio que `NavLink` sin `end`. */
export function entradaActual(elemento: ElementoMenu, ruta: string): boolean {
  if (elemento.activoEn?.includes(ruta)) return true
  if (elemento.ruta === '/') return ruta === '/'
  return ruta === elemento.ruta || ruta.startsWith(`${elemento.ruta}/`)
}

/**
 * Menú agrupado (W15, maquetas de la usuaria del 10-11-2026): Inicio e Incidencias sueltas,
 * cinco submenús en dos secciones y, al final, lo de cada persona. Solo módulos que existen; el
 * menú es una guía: la autorización la decide el servidor. «Auditoría» no está en el menú (W18):
 * se abre desde «Actividad».
 */
export const SECCIONES_MENU: SeccionMenu[] = [
  {
    titulo: null,
    entradas: [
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
    entradas: [
      {
        titulo: 'Registrar asistencia',
        Icono: Clock,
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
            texto: 'Salidas y regresos',
            Icono: ArrowLeftRight,
            roles: ['ADMIN', 'AUXILIAR'],
          },
          {
            ruta: '/asistencia/pendientes-salida',
            texto: 'Sin salida registrada',
            Icono: ClockAlert,
            roles: ['ADMIN', 'AUXILIAR'],
          },
          {
            ruta: '/asistencia/relacion',
            texto: 'Asistencia del día',
            Icono: ListChecks,
            roles: ['ADMIN', 'AUXILIAR', 'DOCENTE'],
          },
        ],
      },
      {
        titulo: 'Seguimiento',
        Icono: ClipboardList,
        elementos: [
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
            texto: 'Registros por revisar',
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
            // F19 (solo demostración): riesgo estimado con un modelo entrenado con datos simulados.
            ruta: '/asistencia/riesgo',
            texto: 'Riesgo estimado',
            Icono: Activity,
            roles: ['ADMIN', 'AUXILIAR', 'DOCENTE'],
            requiereTutoria: true,
          },
        ],
      },
      {
        titulo: 'Cierres y correcciones',
        Icono: CalendarClock,
        elementos: [
          {
            ruta: '/asistencia/cierre',
            texto: 'Cerrar el día',
            Icono: Lock,
            roles: ['ADMIN', 'AUXILIAR'],
          },
          {
            ruta: '/asistencia/correccion',
            texto: 'Corregir asistencia',
            Icono: FilePen,
            roles: ['ADMIN', 'AUXILIAR'],
          },
          {
            ruta: '/asistencia/cierre-mensual',
            texto: 'Cerrar el mes',
            Icono: CalendarCheck2,
            roles: ['ADMIN', 'AUXILIAR'],
          },
        ],
      },
    ],
  },
  {
    titulo: 'Gestión',
    entradas: [
      {
        titulo: 'Reportes',
        Icono: ChartNoAxesCombined,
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
            texto: 'Actividad del personal',
            Icono: Activity,
            roles: ['ADMIN', 'AUXILIAR'],
            activoEn: ['/reportes/auditoria'],
          },
          {
            ruta: '/reportes/asistente-ia',
            texto: 'Asistente IA',
            Icono: Bot,
            roles: ['ADMIN'],
          },
        ],
      },
      {
        titulo: 'Estudiantes y personal',
        Icono: Users,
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
            // N-210: también la tutora, solo las de su aula.
            roles: ['ADMIN', 'AUXILIAR', 'DOCENTE'],
            requiereTutoria: true,
            contador: 'vinculos',
          },
          { ruta: '/personal', texto: 'Personal', Icono: Users, roles: ['ADMIN'] },
          {
            ruta: '/organizacion/docentes',
            texto: 'Docentes y sus aulas',
            Icono: GraduationCap,
            roles: ['ADMIN'],
          },
        ],
      },
    ],
  },
  {
    // Organización escolar e institución, juntas con su propio submenú (LayoutConfiguracion).
    titulo: null,
    entradas: [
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

/**
 * Lo que ve una persona según sus roles: quita lo que no le corresponde y los grupos vacíos, y
 * un submenú con una sola pantalla se muestra como enlace directo (decisión 4 del 10-11-2026:
 * al docente le quedan grupos de un solo elemento).
 */
export function menuPara(
  tiene: (roles: ElementoMenu['roles']) => boolean,
  esTutor = false,
): SeccionMenu[] {
  // Administrador y auxiliar no necesitan tutoría; quien solo es docente, sí (N-210).
  const gestiona = tiene(['ADMIN', 'AUXILIAR'])
  const ve = (e: ElementoMenu) => tiene(e.roles) && (!e.requiereTutoria || gestiona || esTutor)
  return SECCIONES_MENU.map((seccion) => ({
    ...seccion,
    entradas: seccion.entradas.flatMap((entrada): EntradaMenu[] => {
      if (!esSubmenu(entrada)) return ve(entrada) ? [entrada] : []
      const elementos = entrada.elementos.filter(ve)
      if (elementos.length === 0) return []
      // Quien solo es docente tiene pocas opciones: sueltas, sin grupos que haya que adivinar
      // y abrir (bloque B de diseño, 05-12-2026). Administrador y auxiliar, en grupos.
      if (elementos.length === 1 || !gestiona) return elementos
      return [{ ...entrada, elementos }]
    }),
  })).filter((seccion) => seccion.entradas.length > 0)
}
