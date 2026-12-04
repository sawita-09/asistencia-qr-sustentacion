import { Maximize2, MessageCircle, RotateCcw, Sparkles, X } from 'lucide-react'
import { useEffect } from 'react'
import { Link, useLocation } from 'react-router'

import { tieneAlgunRol, useCuenta } from '../../auth/contexto'
import { useAsistente } from './usoAsistente'
import { ConversacionAsistente } from './ConversacionAsistente'

/**
 * Botón redondo abajo a la derecha que abre el asistente en una ventanita (pedido de la
 * responsable, 01-12-2026: «como un chat de Messenger», sin ir a otra pantalla ni tapar todo).
 * Solo para el personal; en la pantalla completa no se muestra.
 */
export function AsistenteFlotante() {
  const cuenta = useCuenta()
  const { pathname } = useLocation()
  const { abierto, alternar, cerrar, nuevaConversacion, turnos } = useAsistente()

  useEffect(() => {
    if (!abierto) return
    const alTeclear = (e: KeyboardEvent) => {
      if (e.key === 'Escape') cerrar()
    }
    window.addEventListener('keydown', alTeclear)
    return () => window.removeEventListener('keydown', alTeclear)
  }, [abierto, cerrar])

  if (!tieneAlgunRol(cuenta.roles, ['ADMIN', 'AUXILIAR', 'DOCENTE'])) return null
  if (pathname === '/asistente') return null

  // En el celular la ventanita ocupa casi todo: al seguir un atajo se cierra para ver la pantalla.
  const cerrarEnCelular = () => {
    if (window.matchMedia?.('(max-width: 639px)').matches) cerrar()
  }

  return (
    <>
      {abierto ? (
        <div
          role="dialog"
          aria-label="Asistente"
          className="fixed inset-x-2 bottom-20 z-40 flex h-[min(34rem,calc(100dvh-7rem))] flex-col gap-3 rounded-2xl border border-borde bg-fondo p-4 shadow-2xl sm:inset-x-auto sm:right-4 sm:w-[24rem]"
        >
          <header className="flex items-center gap-2">
            <Sparkles className="size-5 text-primario" aria-hidden="true" />
            <h2 className="flex-1 font-semibold text-texto">Asistente</h2>
            {turnos.length ? (
              <button
                type="button"
                aria-label="Nueva conversación"
                title="Nueva conversación"
                onClick={nuevaConversacion}
                className="rounded-md p-1.5 text-texto-suave hover:bg-superficie"
              >
                <RotateCcw className="size-4" aria-hidden="true" />
              </button>
            ) : null}
            <Link
              to="/asistente"
              aria-label="Ampliar el asistente"
              title="Ampliar"
              className="rounded-md p-1.5 text-texto-suave hover:bg-superficie"
            >
              <Maximize2 className="size-4" aria-hidden="true" />
            </Link>
            <button
              type="button"
              aria-label="Cerrar la ventana del asistente"
              onClick={cerrar}
              className="rounded-md p-1.5 text-texto-suave hover:bg-superficie"
            >
              <X className="size-4" aria-hidden="true" />
            </button>
          </header>
          <ConversacionAsistente compacta alSeguirAtajo={cerrarEnCelular} />
        </div>
      ) : null}
      <button
        type="button"
        onClick={alternar}
        aria-expanded={abierto}
        aria-label={abierto ? 'Cerrar el asistente' : 'Abrir el asistente'}
        title="Asistente"
        className="fixed right-4 bottom-4 z-40 inline-flex size-14 items-center justify-center rounded-full bg-primario text-sobre-primario shadow-lg hover:bg-primario-hover focus-visible:ring-4 focus-visible:ring-primario/40"
      >
        {abierto ? (
          <X className="size-6" aria-hidden="true" />
        ) : (
          <MessageCircle className="size-6" aria-hidden="true" />
        )}
      </button>
    </>
  )
}
