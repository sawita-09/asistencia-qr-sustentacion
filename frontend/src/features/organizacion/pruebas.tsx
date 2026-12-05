import type { AsignacionDocente } from '../../types/organizacion'
/* Ayudantes compartidos por las pruebas de la organización escolar (datos ficticios). */
import { render } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { vi } from 'vitest'

import { ContextoSesion, type ValorSesion } from '../../auth/contexto'
import type { CuentaActual } from '../../types/acceso'
import type { Anio, Aula, HorarioVersion, Institucion } from '../../types/organizacion'

export const ADMIN: CuentaActual = {
  id: 'admin-1',
  tipo: 'PERSONAL',
  nombres: 'María',
  apellidos: 'Gómez',
  correo: 'directora@prueba.pe',
  roles: ['ADMIN'],
  apoderado: false,
  sesion_vence_en: '2026-10-19T21:00:00Z',
}

export const ANIO_2026: Anio = {
  id: 'anio-2026',
  anio: 2026,
  inicio: '2026-03-16',
  fin: '2026-12-18',
  estado: 'ACTIVO',
  aulas: 1,
  creado_en: '2026-10-19T20:00:00Z',
}

export const ANIO_2027: Anio = {
  ...ANIO_2026,
  id: 'anio-2027',
  anio: 2027,
  inicio: '2027-03-15',
  fin: '2027-12-17',
  estado: 'PREPARACION',
  aulas: 0,
}

export const AULA_1A: Aula = {
  id: 'aula-1a',
  anio_id: ANIO_2026.id,
  anio: 2026,
  grado: 1,
  grado_nombre: 'PRIMERO',
  seccion: 'A',
  nombre: '1.º A',
  estado: 'ACTIVA',
  creada_en: '2026-10-19T20:00:00Z',
}

export const VERSION_1: HorarioVersion = {
  id: 'version-1',
  numero: 1,
  apertura: '07:15:00',
  entrada: '07:30:00',
  tolerancia_minutos: 10,
  limite_qr: '07:45:00',
  salida_regular: '14:45:00',
  fin_salida: '15:30:00',
  vigente_desde: '2026-10-19T20:00:00Z',
  motivo: 'Instalación inicial',
  creada_en: '2026-10-19T20:00:00Z',
}

export const INSTITUCION: Institucion = {
  numero_ie: '88021',
  nombre_ie: 'ALFONSO UGARTE',
  codigo_modular: '1002096-0',
  dre_codigo: '0200',
  dre_nombre: 'DRE Ancash',
  ugel_codigo: '020018',
  ugel_nombre: 'UGEL Santa',
  gestion: 'Pública - Sector Educación',
  nivel: 'Secundaria',
  turno: 'Mañana',
  departamento: 'Áncash',
  provincia: 'Santa',
  distrito: 'Nuevo Chimbote',
  zona_horaria: 'America/Lima',
  actualizado_en: '2026-10-19T20:00:00Z',
}

export function renderizarAutenticado(
  elemento: React.ReactNode,
  cuenta: CuentaActual = ADMIN,
  ruta = '/',
) {
  const valor: ValorSesion = {
    sesion: { estado: 'autenticado', cuenta },
    ingresar: vi.fn(),
    completarIngreso: vi.fn(),
    cerrarSesion: vi.fn(),
    reintentar: vi.fn(),
  }
  return render(
    <ContextoSesion.Provider value={valor}>
      <MemoryRouter initialEntries={[ruta]}>{elemento}</MemoryRouter>
    </ContextoSesion.Provider>,
  )
}

/** Una asignación docente de prueba (aula «1.º A» → id «a-1.º A»). */
export function asignacion(
  aula: string,
  tipo: AsignacionDocente['tipo'],
  vigente = true,
): AsignacionDocente {
  return {
    id: `${aula}-${tipo}`,
    cuenta: { id: 'd-1', nombres: 'Rosa', apellidos: 'Vargas', correo: null },
    aula: { id: `a-${aula}`, anio_id: 'anio-1', anio: 2026, nombre: aula, estado: 'ACTIVA' },
    tipo,
    inicio: '2026-03-01',
    fin: '2026-12-18',
    vigente,
    motivo_termino: null,
    creada_en: '2026-03-01T12:00:00Z',
  } as AsignacionDocente
}
