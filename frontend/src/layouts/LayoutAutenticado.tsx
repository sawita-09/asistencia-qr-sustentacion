import { Bell, LogOut, Menu, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router'

import { tieneAlgunRol, useCuenta, useSesion } from '../auth/contexto'
import { Escudo } from '../components/Escudo'
import { useConsulta } from '../hooks/useConsulta'
import { servicioMensual } from '../services/mensual'
import { ETIQUETA_ROL } from '../types/acceso'
import { GRUPOS_MENU } from './menu'

function iniciales(nombres: string, apellidos: string): string {
  return `${nombres.trim()[0] ?? ''}${apellidos.trim()[0] ?? ''}`.toUpperCase()
}

export function LayoutAutenticado() {
  const cuenta = useCuenta()
  const { cerrarSesion } = useSesion()
  const navegar = useNavigate()
  const ubicacion = useLocation()
  const [cerrando, setCerrando] = useState(false)
  const [menuAbierto, setMenuAbierto] = useState(false)
  // Avisos sin leer: se revisan al cambiar de pantalla (sin sondeo automático).
  const avisos = useConsulta(`avisos-sin-leer:${ubicacion.pathname}`, (senal) =>
    servicioMensual.avisos(true, senal),
  )
  const sinLeer = avisos.datos?.no_leidos ?? 0
  const grupos = GRUPOS_MENU.map((g) => ({
    ...g,
    elementos: g.elementos.filter((e) => tieneAlgunRol(cuenta.roles, e.roles)),
  })).filter((g) => g.elementos.length > 0)

  // En el celular, el menú se cierra al navegar y con la tecla Esc.
  const [rutaAnterior, setRutaAnterior] = useState(ubicacion.pathname)
  if (rutaAnterior !== ubicacion.pathname) {
    setRutaAnterior(ubicacion.pathname)
    setMenuAbierto(false)
  }
  useEffect(() => {
    if (!menuAbierto) return
    const alPresionar = (evento: KeyboardEvent) => {
      if (evento.key === 'Escape') setMenuAbierto(false)
    }
    window.addEventListener('keydown', alPresionar)
    return () => window.removeEventListener('keydown', alPresionar)
  }, [menuAbierto])

  async function cambiarOperador() {
    setCerrando(true)
    await cerrarSesion()
    navegar('/ingresar', { replace: true })
  }

  const roles = cuenta.roles.map((rol) => ETIQUETA_ROL[rol]).join(' · ')

  return (
    <div className="min-h-screen bg-fondo md:flex">
      {/* Barra superior solo en pantallas pequeñas */}
      <header className="sticky top-0 z-30 flex items-center justify-between gap-3 border-b border-borde bg-superficie px-4 py-2 md:hidden">
        <div className="flex items-center gap-2">
          <Escudo className="size-9" />
          <div className="leading-tight">
            <p className="text-sm font-semibold text-texto">Alfonso Ugarte</p>
            <p className="text-xs text-texto-suave">Asistencia QR</p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setMenuAbierto(true)}
          aria-expanded={menuAbierto}
          aria-controls="menu-lateral"
          className="inline-flex size-11 items-center justify-center rounded-lg border border-borde text-texto"
        >
          <Menu className="size-5" aria-hidden="true" />
          <span className="sr-only">Abrir menú</span>
        </button>
      </header>

      {menuAbierto ? (
        <button
          type="button"
          aria-label="Cerrar menú"
          onClick={() => setMenuAbierto(false)}
          className="fixed inset-0 z-40 bg-texto/40 md:hidden"
        />
      ) : null}

      <aside
        id="menu-lateral"
        className={`fixed inset-y-0 left-0 z-50 flex w-72 flex-col gap-4 overflow-y-auto border-r border-borde bg-superficie p-4 transition-transform md:sticky md:top-0 md:h-screen md:w-64 md:translate-x-0 ${
          menuAbierto ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-3">
            <Escudo className="size-11" />
            <div className="leading-tight">
              <p className="font-semibold text-texto">Alfonso Ugarte</p>
              <p className="text-xs text-texto-suave">I. E. 88021 · Nuevo Chimbote</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setMenuAbierto(false)}
            className="inline-flex size-9 items-center justify-center rounded-lg text-texto-suave hover:bg-fondo md:hidden"
          >
            <X className="size-5" aria-hidden="true" />
            <span className="sr-only">Cerrar menú</span>
          </button>
        </div>

        <div className="flex items-center gap-3 rounded-xl border border-borde bg-fondo p-3">
          <span
            aria-hidden="true"
            className="inline-flex size-10 shrink-0 items-center justify-center rounded-full bg-primario text-sm font-semibold text-sobre-primario"
          >
            {iniciales(cuenta.nombres, cuenta.apellidos)}
          </span>
          <div className="min-w-0 leading-tight">
            <p className="truncate text-sm font-semibold text-texto">
              {cuenta.nombres} {cuenta.apellidos}
            </p>
            <p className="truncate text-xs text-texto-suave">{roles}</p>
          </div>
        </div>

        <NavLink
          to="/avisos"
          className={({ isActive }) =>
            `flex min-h-10 items-center gap-2.5 rounded-lg border px-3 text-sm ${
              isActive
                ? 'border-primario bg-primario font-semibold text-sobre-primario'
                : 'border-borde text-texto hover:bg-primario-suave'
            }`
          }
        >
          <Bell className="size-4 shrink-0" aria-hidden="true" />
          <span className="flex-1">Avisos</span>
          {sinLeer > 0 ? (
            <span className="rounded-full bg-acento-rojo px-2 py-0.5 text-xs font-semibold text-white">
              {sinLeer}
              <span className="sr-only"> sin leer</span>
            </span>
          ) : null}
        </NavLink>

        <nav aria-label="Principal" className="flex flex-1 flex-col gap-3">
          {grupos.map((grupo) => (
            <div
              key={grupo.titulo ?? 'inicio'}
              className={grupo.titulo ? 'rounded-xl bg-fondo p-2' : ''}
            >
              {grupo.titulo ? (
                <p className="px-2 pt-1 pb-1.5 text-[11px] font-semibold tracking-wide text-texto-suave uppercase">
                  {grupo.titulo}
                </p>
              ) : null}
              <ul className="flex flex-col gap-0.5">
                {grupo.elementos.map(({ ruta, texto, Icono }) => (
                  <li key={ruta}>
                    <NavLink
                      to={ruta}
                      end={ruta === '/'}
                      className={({ isActive }) =>
                        `flex min-h-10 items-center gap-2.5 rounded-lg px-3 text-sm ${
                          isActive
                            ? 'bg-primario font-semibold text-sobre-primario'
                            : 'text-texto hover:bg-primario-suave'
                        }`
                      }
                    >
                      {({ isActive }) => (
                        <>
                          <Icono className="size-4 shrink-0" aria-hidden="true" />
                          <span className="flex-1">{texto}</span>
                          {isActive ? (
                            <span
                              aria-hidden="true"
                              className="size-2 rounded-full bg-acento-amarillo"
                            />
                          ) : null}
                        </>
                      )}
                    </NavLink>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </nav>

        <div className="flex flex-col gap-2 border-t border-borde pt-3">
          <button
            type="button"
            onClick={cambiarOperador}
            disabled={cerrando}
            className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-borde bg-superficie px-3 py-2 text-left text-sm font-medium text-texto hover:bg-fondo disabled:opacity-60"
          >
            <LogOut className="size-4" aria-hidden="true" />
            {cerrando ? 'Cerrando…' : 'Cerrar sesión / cambiar operador'}
          </button>
          <p className="text-center text-[11px] text-texto-suave">
            La sesión se cierra tras una hora sin actividad.
          </p>
        </div>
      </aside>

      <main className="min-w-0 flex-1 p-4 md:p-8">
        <Outlet />
      </main>
    </div>
  )
}
