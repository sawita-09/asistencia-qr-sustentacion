import { LogOut } from 'lucide-react'
import { useState } from 'react'
import { Outlet, useNavigate } from 'react-router'

import { plazoSesionLegible } from '../../auth/actividad'
import { useCuenta, useSesion } from '../../auth/contexto'
import { BotonAyuda } from '../../ayuda/BotonAyuda'
import { TamanoLetra } from '../../components/TamanoLetra'
import { RecorridosDeCuenta } from '../../ayuda/RecorridosDeCuenta'
import { Escudo } from '../../components/Escudo'
import { LimiteError } from '../../components/LimiteError'

/**
 * Marco de la cuenta de familia: solo su pantalla, sin el menú del personal. Pensado
 * primero para el celular (RNF-13).
 */
export function LayoutFamilia() {
  const cuenta = useCuenta()
  const { cerrarSesion } = useSesion()
  const navegar = useNavigate()
  const [cerrando, setCerrando] = useState(false)

  async function salir() {
    setCerrando(true)
    await cerrarSesion()
    navegar('/ingresar', { replace: true })
  }

  return (
    <div className="flex min-h-screen flex-col bg-fondo">
      <header className="sticky top-0 z-30 flex h-16 items-center gap-3 border-b border-borde bg-superficie px-4 md:px-8">
        <Escudo className="size-9 shrink-0" />
        <div className="min-w-0 leading-tight">
          <p className="truncate text-sm font-semibold text-texto">Alfonso Ugarte</p>
          <p className="truncate text-xs text-texto-suave">
            {cuenta.nombres} {cuenta.apellidos} · Apoderado
          </p>
        </div>
        <div className="ml-auto flex items-center gap-3">
          <TamanoLetra />
          <BotonAyuda base="/familia/ayuda" />
        </div>
        <button
          type="button"
          onClick={salir}
          disabled={cerrando}
          className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-borde px-3 text-sm font-medium whitespace-nowrap text-texto hover:bg-fondo disabled:opacity-60"
        >
          <LogOut className="size-4" aria-hidden="true" />
          {cerrando ? 'Cerrando…' : 'Cerrar sesión'}
        </button>
      </header>
      <main className="min-w-0 flex-1 p-4 md:p-8">
        <LimiteError inicio="/familia">
          <Outlet />
        </LimiteError>
      </main>
      <RecorridosDeCuenta cuenta={cuenta} rutaInicio="/familia" />
      <footer className="border-t border-borde px-4 py-3 text-xs text-texto-suave md:px-8">
        I. E. N.º 88021 «Alfonso Ugarte» · Por seguridad, la sesión se cierra tras{' '}
        {plazoSesionLegible(cuenta.inactividad_segundos)} sin actividad.
      </footer>
    </div>
  )
}
