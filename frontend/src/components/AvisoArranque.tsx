import { useEffect, useState } from 'react'

import { alDormirseLaApi } from '../lib/arranque'
import { config } from '../lib/config'

/** Cada cuánto se pregunta si la API ya despertó, y durante cuánto tiempo. */
const INTERVALO_MS = 5_000
const INTENTOS = 36

type Estado = 'oculto' | 'dormida' | 'lista'

/**
 * «El sistema se está iniciando» (N-221). Aparece cuando el sitio responde que la API no
 * está disponible. El botón abre, en otra pestaña, una dirección del sitio que redirige a la
 * API: esa visita directa del navegador es lo que la despierta (unos 30 segundos). Mientras
 * tanto se pregunta cada 5 segundos si ya responde, para avisar y ofrecer recargar.
 */
export function AvisoArranque() {
  const [estado, setEstado] = useState<Estado>('oculto')

  useEffect(
    () => alDormirseLaApi(() => setEstado((actual) => (actual === 'oculto' ? 'dormida' : actual))),
    [],
  )

  useEffect(() => {
    if (estado !== 'dormida') return
    let intentos = 0
    const reloj = window.setInterval(() => {
      intentos += 1
      if (intentos > INTENTOS) {
        window.clearInterval(reloj)
        return
      }
      // Llamada directa (sin el cliente HTTP) para no volver a disparar este aviso.
      fetch(`${config.apiUrl}/health`, { cache: 'no-store' })
        .then((respuesta) => {
          if (respuesta.ok) setEstado('lista')
        })
        .catch(() => {})
    }, INTERVALO_MS)
    return () => window.clearInterval(reloj)
  }, [estado])

  if (estado === 'oculto') return null

  return (
    <div
      role="alert"
      className="fixed inset-x-0 top-0 z-50 border-b border-borde bg-superficie px-4 py-3 shadow-md"
    >
      <div className="mx-auto flex max-w-3xl flex-col gap-2 text-sm text-texto sm:flex-row sm:items-center sm:justify-between">
        {estado === 'dormida' ? (
          <>
            <p>
              <span className="font-semibold">El sistema se está iniciando.</span> El servidor se
              apaga cuando nadie lo usa. Pulsa «Iniciar el sistema»: se abrirá otra pestaña; espera
              unos 30 segundos y vuelve aquí.
            </p>
            <a
              href={`${config.apiUrl}/iniciar-sistema`}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-11 shrink-0 items-center justify-center rounded-lg bg-primario px-4 font-medium text-sobre-primario hover:bg-primario-hover"
            >
              Iniciar el sistema
            </a>
          </>
        ) : (
          <>
            <p>
              <span className="font-semibold">El sistema ya respondió.</span> Recarga la página para
              continuar; si estabas guardando algo, revisa que haya quedado.
            </p>
            <div className="flex shrink-0 gap-2">
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="inline-flex min-h-11 items-center justify-center rounded-lg bg-primario px-4 font-medium text-sobre-primario hover:bg-primario-hover"
              >
                Recargar la página
              </button>
              <button
                type="button"
                onClick={() => setEstado('oculto')}
                className="inline-flex min-h-11 items-center justify-center rounded-lg border border-borde px-4 font-medium text-texto"
              >
                Cerrar
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  )
}
