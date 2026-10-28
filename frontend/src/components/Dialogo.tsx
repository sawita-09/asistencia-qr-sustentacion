import { X } from 'lucide-react'
import { useEffect, useId, useRef, type ReactNode } from 'react'

type Props = {
  abierto: boolean
  titulo: string
  descripcion?: string
  alCerrar: () => void
  /** Mientras se guarda, no se puede cerrar (evita perder el resultado). */
  bloqueado?: boolean
  /** Contenido largo (la ayuda): más ancho en pantallas grandes. */
  amplio?: boolean
  children: ReactNode
}

/**
 * Diálogo modal con el elemento nativo <dialog>: el navegador gestiona el foco,
 * la tecla Esc y el fondo inerte. Con `bloqueado`, ni la X, ni Esc, ni un
 * cierre forzado por el navegador desmontan el contenido mientras una
 * escritura sigue en curso.
 */
export function Dialogo({
  abierto,
  titulo,
  descripcion,
  alCerrar,
  bloqueado = false,
  amplio = false,
  children,
}: Props) {
  const referencia = useRef<HTMLDialogElement>(null)
  const idTitulo = useId()
  const idDescripcion = useId()

  useEffect(() => {
    const dialogo = referencia.current
    if (!dialogo) {
      return
    }
    if (abierto && !dialogo.open) {
      dialogo.showModal()
    } else if (!abierto && dialogo.open) {
      dialogo.close()
    }
  }, [abierto])

  return (
    <dialog
      ref={referencia}
      aria-labelledby={idTitulo}
      aria-describedby={descripcion ? idDescripcion : undefined}
      onCancel={(evento) => {
        evento.preventDefault()
        if (!bloqueado) {
          alCerrar()
        }
      }}
      onClose={() => {
        // Algunos navegadores cierran el <dialog> aunque se cancele el evento
        // (por ejemplo, al pulsar Esc varias veces). Si todavía debe estar
        // abierto, se vuelve a mostrar o se avisa al contenedor.
        if (!abierto) {
          return
        }
        if (bloqueado) {
          referencia.current?.showModal()
        } else {
          alCerrar()
        }
      }}
      className={`m-auto w-[calc(100%-2rem)] ${amplio ? 'max-w-2xl' : 'max-w-lg'} rounded-xl bg-superficie p-0 text-texto shadow-2xl backdrop:bg-primario/50`}
    >
      {abierto ? (
        <div className="flex flex-col gap-4 p-6">
          <header className="flex items-start justify-between gap-4">
            <div>
              <h2 id={idTitulo} className="text-lg font-semibold">
                {titulo}
              </h2>
              {descripcion ? (
                <p id={idDescripcion} className="mt-1 text-sm text-texto-suave">
                  {descripcion}
                </p>
              ) : null}
            </div>
            <button
              type="button"
              onClick={() => {
                if (!bloqueado) {
                  alCerrar()
                }
              }}
              disabled={bloqueado}
              aria-label="Cerrar"
              className="rounded-md p-1 text-texto-suave hover:bg-fondo hover:text-texto disabled:opacity-50"
            >
              <X className="size-5" aria-hidden="true" />
            </button>
          </header>
          {children}
        </div>
      ) : null}
    </dialog>
  )
}
