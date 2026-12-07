import { Info } from 'lucide-react'
import { Navigate, NavLink, Outlet } from 'react-router'

import { tieneAlgunRol, useCuenta } from '../auth/contexto'
import { SECCIONES_CONFIGURACION } from './configuracion'

/**
 * Configuración: un submenú propio (a la izquierda en la computadora, como
 * pestañas arriba en el celular) para no recargar el menú principal. Cada
 * sección mantiene su página y sus permisos (el servidor los exige).
 */
export function LayoutConfiguracion() {
  const cuenta = useCuenta()
  const secciones = SECCIONES_CONFIGURACION.filter((s) => tieneAlgunRol(cuenta.roles, s.roles))
  const esAdmin = tieneAlgunRol(cuenta.roles, ['ADMIN'])

  return (
    <div className="mx-auto flex max-w-pagina flex-col gap-5 lg:flex-row lg:items-start">
      <aside className="flex min-w-0 flex-col gap-3 lg:sticky lg:top-24 lg:w-64 lg:shrink-0">
        <nav
          aria-label="Configuración"
          className="rounded-xl border border-borde bg-superficie p-2"
        >
          <p className="px-2 pt-1 pb-1.5 text-[11px] font-semibold tracking-wide text-texto-suave uppercase">
            Configuración
          </p>
          <ul className="flex gap-1 overflow-x-auto lg:flex-col lg:overflow-visible">
            {secciones.map(({ ruta, texto, descripcion, Icono }) => (
              <li key={ruta} className="shrink-0">
                <NavLink
                  to={ruta}
                  className={({ isActive }) =>
                    `flex min-h-11 items-center gap-2.5 rounded-lg px-3 py-2 text-sm ${
                      isActive
                        ? 'bg-primario-suave font-semibold text-primario'
                        : 'text-texto hover:bg-fondo'
                    }`
                  }
                >
                  <Icono className="size-4 shrink-0" aria-hidden="true" />
                  <span className="flex flex-col leading-tight">
                    <span className="whitespace-nowrap">{texto}</span>
                    <span className="hidden text-[11px] font-normal text-texto-suave lg:block">
                      {descripcion}
                    </span>
                  </span>
                </NavLink>
              </li>
            ))}
          </ul>
        </nav>

        <div className="hidden rounded-xl border border-borde bg-superficie p-4 text-sm lg:block">
          <p className="flex items-center gap-2 font-semibold text-texto">
            <Info className="size-4 text-primario" aria-hidden="true" />
            Quién modifica qué
          </p>
          <p className="mt-1 text-xs text-texto-suave">
            {esAdmin
              ? 'Institución, años y bloqueos: solo el administrador. Calendario, horarios y tareas automáticas: también el auxiliar. Cada cambio queda en la auditoría.'
              : 'Calendario, horarios y tareas automáticas: auxiliar y administrador. La institución, los años y los bloqueos los configura el administrador (tú los ves).'}
          </p>
        </div>
      </aside>

      <div className="min-w-0 flex-1">
        <Outlet />
      </div>
    </div>
  )
}

/** /configuracion abre la primera sección que la cuenta puede ver. */
export function InicioConfiguracion() {
  const cuenta = useCuenta()
  const primera = SECCIONES_CONFIGURACION.find((s) => tieneAlgunRol(cuenta.roles, s.roles))
  return <Navigate to={primera?.ruta ?? '/'} replace />
}
