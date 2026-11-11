import { X } from 'lucide-react'
import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react'

import { Boton } from '../components/Boton'
import type { PasoRecorrido } from './recorridos'

type Props = {
  pasos: readonly PasoRecorrido[]
  alTerminar: () => void
  alCerrar: () => void
  /**
   * Antes de señalar un paso del menú (en el celular lo abre; `ancla` dice qué entrada, para
   * desplegar su submenú); al terminar lo cierra.
   */
  alNecesitarMenu?: (abierto: boolean, ancla?: string) => void
}

type Marco = { top: number; left: number; width: number; height: number }
const MARGEN = 6

function elementoDe(ancla: string): HTMLElement | null {
  return document.querySelector<HTMLElement>(`[data-ayuda="${ancla}"]`)
}

/**
 * Cajita paso a paso con una capa oscura que deja ver el elemento señalado (RF-AYU-03).
 * Pasiva: señala y explica; la persona avanza con Siguiente. Sin elemento en pantalla, el
 * paso se muestra centrado.
 */
export function RecorridoGuiado({ pasos, alTerminar, alCerrar, alNecesitarMenu }: Props) {
  const [indice, setIndice] = useState(0)
  const [marco, setMarco] = useState<Marco | null>(null)
  const caja = useRef<HTMLDivElement>(null)
  const idTitulo = useId()
  const paso = pasos[indice]
  const ultimo = indice === pasos.length - 1
  // Solo se avisa al marco cuando cambia lo que se señala del menú (abrirlo, otra entrada, cerrarlo).
  const senalado = useRef<string | null>(null)

  // Abre el menú si el paso lo necesita y marca el elemento señalado.
  useLayoutEffect(() => {
    if (!paso) return
    const necesita = paso.menu === true
    const ancla = necesita ? paso.ancla : null
    if (ancla !== senalado.current) {
      senalado.current = ancla
      alNecesitarMenu?.(necesita, ancla ?? undefined)
    }
    // Señala el elemento y lo mide; si la pantalla termina de cargar o se vuelve a montar con
    // el recorrido abierto, el observador lo vuelve a encontrar y a marcar.
    const medir = () => {
      const e = elementoDe(paso.ancla)
      if (!e) {
        setMarco(null)
        return
      }
      const fuera = (r: DOMRect) => r.bottom > window.innerHeight || r.top < 0
      if (!e.hasAttribute('data-ayuda-actual')) {
        e.setAttribute('data-ayuda-actual', '')
        e.scrollIntoView?.({ block: 'nearest' })
      } else if (fuera(e.getBoundingClientRect())) {
        // Un submenú que se despliega después puede empujarlo fuera de la vista.
        e.scrollIntoView?.({ block: 'nearest' })
      }
      const r = e.getBoundingClientRect()
      setMarco({
        top: r.top - MARGEN,
        left: r.left - MARGEN,
        width: r.width + MARGEN * 2,
        height: r.height + MARGEN * 2,
      })
    }
    medir()
    // El menú se abre con una transición: se vuelve a medir cuando termina.
    const tardio = window.setTimeout(medir, 250)
    window.addEventListener('resize', medir)
    const observador = new MutationObserver(medir)
    // `hidden`: un submenú del menú lateral que se despliega para este paso.
    observador.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['hidden'],
    })
    return () => {
      window.clearTimeout(tardio)
      window.removeEventListener('resize', medir)
      observador.disconnect()
      document.querySelector('[data-ayuda-actual]')?.removeAttribute('data-ayuda-actual')
    }
  }, [paso, alNecesitarMenu])

  // Foco dentro de la cajita en cada paso; Esc cierra.
  useEffect(() => {
    caja.current?.focus()
  }, [indice])
  useEffect(() => {
    const alPresionar = (evento: KeyboardEvent) => {
      if (evento.key === 'Escape') {
        evento.stopPropagation()
        alCerrar()
      }
    }
    window.addEventListener('keydown', alPresionar, true)
    return () => window.removeEventListener('keydown', alPresionar, true)
  }, [alCerrar])

  if (!paso) return null

  // La cajita va debajo del elemento si cabe; si no, encima; sin elemento, al centro.
  const alto = typeof window !== 'undefined' ? window.innerHeight : 800
  const ancho = typeof window !== 'undefined' ? window.innerWidth : 1280
  let posicion: React.CSSProperties = {
    top: '50%',
    left: '50%',
    transform: 'translate(-50%, -50%)',
  }
  if (marco) {
    const debajo = marco.top + marco.height + 12
    const cabeDebajo = debajo + 220 < alto
    const izquierda = Math.max(12, Math.min(marco.left, ancho - 360 - 12))
    posicion = cabeDebajo
      ? { top: debajo, left: izquierda }
      : { bottom: alto - marco.top + 12, left: izquierda }
  }

  return (
    <div className="fixed inset-0 z-[60]" data-recorrido="">
      {/* Capa oscura con un «agujero» sobre el elemento (sombra enorme alrededor del marco). */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed rounded-lg ring-2 ring-acento-amarillo transition-all duration-200 motion-reduce:transition-none"
        style={
          marco
            ? { ...marco, boxShadow: '0 0 0 100vmax rgba(26, 31, 60, 0.6)' }
            : { inset: 0, boxShadow: 'none', backgroundColor: 'rgba(26, 31, 60, 0.6)' }
        }
      />
      <div
        ref={caja}
        role="dialog"
        aria-modal="true"
        aria-label="Recorrido guiado"
        aria-describedby={idTitulo}
        tabIndex={-1}
        className="fixed flex w-[min(22.5rem,calc(100vw-1.5rem))] flex-col gap-3 rounded-xl bg-superficie p-4 text-texto shadow-2xl outline-none"
        style={posicion}
      >
        <div className="flex items-start justify-between gap-3">
          <p className="text-xs font-semibold tracking-wide text-texto-suave uppercase">
            {indice + 1} de {pasos.length}
          </p>
          <button
            type="button"
            onClick={alCerrar}
            aria-label="Cerrar el recorrido"
            className="-m-1 rounded-md p-1 text-texto-suave hover:bg-fondo hover:text-texto"
          >
            <X className="size-4" aria-hidden="true" />
          </button>
        </div>
        <div id={idTitulo} aria-live="polite">
          <h2 className="text-base font-semibold">{paso.titulo}</h2>
          <p className="mt-1 text-sm leading-relaxed text-texto">{paso.texto}</p>
        </div>
        <div className="flex items-center justify-end gap-2">
          {indice > 0 ? (
            <Boton variante="secundario" onClick={() => setIndice(indice - 1)}>
              Atrás
            </Boton>
          ) : null}
          {ultimo ? (
            <Boton onClick={alTerminar}>Terminar</Boton>
          ) : (
            <Boton onClick={() => setIndice(indice + 1)}>Siguiente</Boton>
          )}
        </div>
      </div>
    </div>
  )
}
