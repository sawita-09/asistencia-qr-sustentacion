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

      <div className="flex min-w-0 flex-1 flex-col">
        {/* Barra superior: avisos y operador a la derecha (en el celular, también el menú). */}
        <header className="sticky top-0 z-30 flex h-16 items-center gap-3 border-b border-borde bg-superficie px-4 md:px-8">
          <button
            type="button"
            onClick={() => setMenuAbierto(true)}
            aria-expanded={menuAbierto}
            aria-controls="menu-lateral"
            className="inline-flex size-11 items-center justify-center rounded-lg border border-borde text-texto md:hidden"
          >
            <Menu className="size-5" aria-hidden="true" />
            <span className="sr-only">Abrir menú</span>
          </button>
          <div className="flex items-center gap-2 md:hidden">
            <Escudo className="size-9" />
            <p className="hidden text-sm font-semibold text-texto min-[400px]:block">
              Alfonso Ugarte
            </p>
          </div>

          <div className="ml-auto flex items-center gap-3">
            <NavLink
              to="/avisos"
              className={({ isActive }) =>
                `relative inline-flex size-11 items-center justify-center rounded-full ${
                  isActive
                    ? 'bg-primario text-sobre-primario'
                    : 'bg-primario-suave text-primario hover:bg-borde'
                }`
              }
            >
              <Bell className="size-5" aria-hidden="true" />
              <span className="sr-only">Avisos</span>
              {sinLeer > 0 ? (
                <span className="absolute -top-0.5 -right-0.5 min-w-5 rounded-full bg-acento-rojo px-1.5 text-center text-[11px] leading-5 font-semibold text-white">
                  {sinLeer}
                  <span className="sr-only"> sin leer</span>
                </span>
              ) : null}
            </NavLink>

            <div className="flex items-center gap-3">
              <div className="hidden min-w-0 text-right leading-tight sm:block">
                <p className="max-w-56 truncate text-sm font-semibold text-texto">
                  {cuenta.nombres} {cuenta.apellidos}
                </p>
                <p className="max-w-56 truncate text-xs font-medium text-primario">{roles}</p>
              </div>
              <span
                title={`${cuenta.nombres} ${cuenta.apellidos} · ${roles}`}
                className="inline-flex size-11 shrink-0 items-center justify-center rounded-full bg-primario text-sm font-semibold text-sobre-primario ring-2 ring-primario-suave"
              >
                <span aria-hidden="true">{iniciales(cuenta.nombres, cuenta.apellidos)}</span>
                <span className="sr-only sm:hidden">
                  {cuenta.nombres} {cuenta.apellidos} · {roles}
                </span>
              </span>
            </div>
          </div>
        </header>

        <main className="min-w-0 flex-1 p-4 md:p-8">
          <Outlet />
        </main>
      </div>
    </div>
  )
}
