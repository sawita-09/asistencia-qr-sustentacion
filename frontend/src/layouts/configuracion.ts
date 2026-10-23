import { Building2, CalendarDays, Clock, School, ShieldBan, Timer } from 'lucide-react'

import type { ElementoMenu } from './menu'

/**
 * Secciones de Configuración (submenú propio, como en las referencias de
 * Figma). Las direcciones no cambian: los enlaces existentes siguen sirviendo.
 */
export const SECCIONES_CONFIGURACION: (ElementoMenu & { descripcion: string })[] = [
  {
    ruta: '/organizacion/institucion',
    texto: 'Institución',
    descripcion: 'Datos de los reportes oficiales',
    Icono: Building2,
    roles: ['ADMIN'],
  },
  {
    ruta: '/organizacion/anios',
    texto: 'Años y aulas',
    descripcion: 'Años escolares, grados y secciones',
    Icono: School,
    roles: ['ADMIN'],
  },
  {
    ruta: '/organizacion/calendario',
    texto: 'Calendario escolar',
    descripcion: 'Días lectivos, feriados y vacaciones',
    Icono: CalendarDays,
    roles: ['ADMIN', 'AUXILIAR'],
  },
  {
    ruta: '/organizacion/horarios',
    texto: 'Horarios',
    descripcion: 'Hora de ingreso y tolerancia',
    Icono: Clock,
    roles: ['ADMIN', 'AUXILIAR'],
  },
  {
    ruta: '/organizacion/bloqueos',
    texto: 'Bloqueos y habilitaciones',
    descripcion: 'Excepciones del registro',
    Icono: ShieldBan,
    roles: ['ADMIN', 'AUXILIAR'],
  },
  {
    ruta: '/organizacion/tareas',
    texto: 'Tareas automáticas',
    descripcion: 'Cierre del día y salida automática',
    Icono: Timer,
    roles: ['ADMIN', 'AUXILIAR'],
  },
]

export const RUTAS_CONFIGURACION = SECCIONES_CONFIGURACION.map((s) => s.ruta)
