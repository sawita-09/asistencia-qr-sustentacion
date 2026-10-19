import type { ReactNode } from 'react'

import { Escudo } from '../../components/Escudo'

/** Marco común de las pantallas públicas (ingresar, recuperar, activar). */
export function PantallaAcceso({ titulo, children }: { titulo: string; children: ReactNode }) {
  return (
    <main className="flex min-h-screen items-center justify-center bg-fondo p-4">
      <section className="w-full max-w-sm rounded-lg border border-borde bg-superficie p-6 shadow-sm sm:p-8">
        <header className="mb-6 flex flex-col items-center gap-2 text-center">
          <Escudo className="size-20" />
          <p className="text-xs font-medium tracking-wide text-texto-suave uppercase">
            I. E. N.º 88021 «Alfonso Ugarte»
          </p>
          <h1 className="text-xl font-semibold text-texto">{titulo}</h1>
        </header>
        {children}
      </section>
    </main>
  )
}
