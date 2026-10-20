import {
  Building2,
  CalendarDays,
  Clock,
  GraduationCap,
  House,
  LogOut,
  School,
  Users,
  Backpack,
} from 'lucide-react'
import { useState } from 'react'
import { NavLink, Outlet, useNavigate } from 'react-router'

import { tieneAlgunRol, useCuenta, useSesion } from '../auth/contexto'
import { Boton } from '../components/Boton'
import { Escudo } from '../components/Escudo'
import { ETIQUETA_ROL, type RolPersonal } from '../types/acceso'

type ElementoMenu = {
  ruta: string
  texto: string
  Icono: typeof House
  roles: readonly RolPersonal[] | null
}

/** Solo módulos que ya existen. Cada fase agrega los suyos. */
const MENU: ElementoMenu[] = [
  { ruta: '/', texto: 'Inicio', Icono: House, roles: null },
  {
    ruta: '/estudiantes',
    texto: 'Estudiantes',
    Icono: Backpack,
    roles: ['ADMIN', 'AUXILIAR', 'DOCENTE'],
  },
  { ruta: '/personal', texto: 'Personal', Icono: Users, roles: ['ADMIN'] },
  { ruta: '/organizacion/anios', texto: 'Años y aulas', Icono: School, roles: ['ADMIN'] },
  {
    ruta: '/organizacion/calendario',
    texto: 'Calendario',
    Icono: CalendarDays,
    roles: ['ADMIN', 'AUXILIAR'],
  },
  { ruta: '/organizacion/horarios', texto: 'Horarios', Icono: Clock, roles: ['ADMIN', 'AUXILIAR'] },
  { ruta: '/organizacion/docentes', texto: 'Docentes', Icono: GraduationCap, roles: ['ADMIN'] },
  { ruta: '/organizacion/institucion', texto: 'Institución', Icono: Building2, roles: ['ADMIN'] },
]

export function LayoutAutenticado() {
  const cuenta = useCuenta()
  const { cerrarSesion } = useSesion()
  const navegar = useNavigate()
  const [cerrando, setCerrando] = useState(false)
  const menu = MENU.filter((elemento) => tieneAlgunRol(cuenta.roles, elemento.roles))

  async function cambiarOperador() {
    setCerrando(true)
    await cerrarSesion()
    navegar('/ingresar', { replace: true })
  }

  return (
    <div className="flex min-h-screen flex-col bg-fondo md:flex-row">
      <aside className="border-b border-borde bg-superficie md:w-60 md:border-r md:border-b-0">
        <div className="flex items-center gap-2 px-4 py-3">
          <Escudo className="size-9" />
          <div className="leading-tight">
            <p className="text-sm font-semibold text-texto">Asistencia QR</p>
            <p className="text-xs text-texto-suave">Alfonso Ugarte</p>
          </div>
        </div>
        <nav
          aria-label="Principal"
          className="flex gap-1 overflow-x-auto px-2 pb-2 md:flex-col md:pb-0"
        >
          {menu.map(({ ruta, texto, Icono }) => (
            <NavLink
              key={ruta}
              to={ruta}
              end={ruta === '/'}
              className={({ isActive }) =>
                `flex items-center gap-2 rounded-md px-3 py-2 text-sm whitespace-nowrap ${
                  isActive
                    ? 'bg-primario-suave font-medium text-primario'
                    : 'text-texto hover:bg-fondo'
                }`
              }
            >
              <Icono className="size-4" aria-hidden="true" />
              {texto}
            </NavLink>
          ))}
        </nav>
      </aside>

      <div className="flex flex-1 flex-col">
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-borde bg-superficie px-4 py-3">
          <div className="leading-tight">
            <p className="text-sm font-medium text-texto">
              {cuenta.nombres} {cuenta.apellidos}
            </p>
            <p className="text-xs text-texto-suave">
              {cuenta.roles.map((rol) => ETIQUETA_ROL[rol]).join(' · ')}
            </p>
          </div>
          <Boton variante="secundario" onClick={cambiarOperador} cargando={cerrando}>
            <LogOut className="size-4" aria-hidden="true" />
            Cerrar sesión / cambiar operador
          </Boton>
        </header>
        <main className="flex-1 p-4 md:p-6">
          <Outlet />
        </main>
      </div>
    </div>
  )
}
