import { ShieldCheck } from 'lucide-react'
import type { ReactNode } from 'react'

import { Escudo } from '../../components/Escudo'

/**
 * Fotografía de fondo de las pantallas de acceso. El archivo se coloca en
 * `frontend/public/images/` con este nombre (ver `public/images/LEEME.md`).
 * Si no existe, se ve el color institucional de respaldo.
 */
export const FONDO_ACCESO = '/images/fondo-acceso.jpg'

/** Marco común de las pantallas públicas (ingresar, recuperar, activar, restablecer). */
export function PantallaAcceso({
  titulo,
  amplia = false,
  children,
}: {
  titulo: string
  /** Formularios largos (registro de familias): más ancho en pantallas grandes. */
  amplia?: boolean
  children: ReactNode
}) {
  return (
    <div
      className="relative flex min-h-screen flex-col bg-primario bg-cover bg-center"
      style={{ backgroundImage: `url(${FONDO_ACCESO})` }}
    >
      {/* Capa oscura para que el formulario se lea siempre bien sobre la foto. */}
      <div className="absolute inset-0 bg-primario/70" aria-hidden="true" />

      <main className="relative flex flex-1 items-center justify-center p-4 sm:p-6">
        <section
          className={`w-full ${amplia ? 'max-w-2xl' : 'max-w-sm'} overflow-hidden rounded-xl bg-superficie shadow-2xl`}
        >
          <div className="h-1.5 bg-acento-rojo" aria-hidden="true" />
          <div className="px-6 pt-7 pb-8 sm:px-9">
            <header className="flex flex-col items-center text-center">
              <Escudo className="size-20" />
              <p className="mt-4 text-base font-bold tracking-wide text-texto">
                I. E. N.º 88021 «ALFONSO UGARTE»
              </p>
              <p className="text-xs text-texto-suave">Nuevo Chimbote — Sistema de asistencia</p>
              <hr className="my-5 w-full border-borde" />
              <h1 className="text-xl font-bold text-texto">{titulo}</h1>
            </header>
            <div className="mt-5">{children}</div>
          </div>
          <div className="h-1.5 bg-acento-amarillo" aria-hidden="true" />
        </section>
      </main>

      <footer className="relative flex items-center justify-center gap-1.5 pb-4 text-xs text-white/75">
        <ShieldCheck className="size-3.5" aria-hidden="true" />
        I. E. N.º 88021 «Alfonso Ugarte» · Sistema de asistencia
      </footer>
    </div>
  )
}
