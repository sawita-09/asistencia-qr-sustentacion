import { X } from 'lucide-react'
import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'

import { Boton } from '../components/Boton'
import { useAsistenteOpcional } from '../features/asistente/usoAsistente'
import { posicionDeCaja, seVeEntero, type Rectangulo, type Tamano } from './posicionRecorrido'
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

type Marco = Rectangulo
const MARGEN = 6
/** Tras empezar un paso, cuánto se sigue trayendo el elemento a la vista (menú que se abre). */
const PLAZO_REUBICAR_MS = 700

function elementoDe(ancla: string): HTMLElement | null {
  return document.querySelector<HTMLElement>(`[data-ayuda="${ancla}"]`)
}

/**
 * Cajita paso a paso con una capa oscura que deja ver el elemento señalado (RF-AYU-03).
 * Pasiva: señala y explica; la persona avanza con Siguiente. Sin elemento en pantalla, el
 * paso se muestra centrado. La cajita nunca sale de la pantalla (`posicionDeCaja`) y el marco
 * sigue al elemento si la persona desplaza la página.
 */
export function RecorridoGuiado({ pasos, alTerminar, alCerrar, alNecesitarMenu }: Props) {
  const [indice, setIndice] = useState(0)
  const [marco, setMarco] = useState<Marco | null>(null)
  // Tamaño real de la cajita (cambia con el texto del paso y el ancho de la pantalla).
  const [tamano, setTamano] = useState<Tamano>({ ancho: 360, alto: 220 })
  const caja = useRef<HTMLDivElement>(null)
  const idTitulo = useId()
  const paso = pasos[indice]
  const ultimo = indice === pasos.length - 1
  // Solo se avisa al marco cuando cambia lo que se señala del menú (abrirlo, otra entrada, cerrarlo).
  const senalado = useRef<string | null>(null)
  // La ventanita del asistente taparía lo que se señala: se cierra al empezar (05-12-2026).
  const asistente = useAsistenteOpcional()
  const cerrarAsistente = asistente?.abierto ? asistente.cerrar : null
  useEffect(() => {
    cerrarAsistente?.()
  }, [cerrarAsistente])

  // Abre el menú si el paso lo necesita y marca el elemento señalado.
  useLayoutEffect(() => {
    if (!paso) return
    const necesita = paso.menu === true
    const ancla = necesita ? paso.ancla : null
    if (ancla !== senalado.current) {
      senalado.current = ancla
      alNecesitarMenu?.(necesita, ancla ?? undefined)
    }
    // Solo al empezar el paso se trae el elemento a la vista (y un momento después, por si un
    // submenú que se despliega lo empuja). Luego manda la persona: si desplaza la página, el
    // marco la sigue, pero la pantalla no vuelve sola a su sitio.
    const reubicarHasta = performance.now() + PLAZO_REUBICAR_MS
    // Señala el elemento y lo mide; si la pantalla termina de cargar o se vuelve a montar con
    // el recorrido abierto, el observador lo vuelve a encontrar y a marcar.
    const medir = (reubicar: boolean) => {
      const e = elementoDe(paso.ancla)
      if (!e) {
        setMarco(null)
        return
      }
      const nuevo = !e.hasAttribute('data-ayuda-actual')
      if (nuevo) e.setAttribute('data-ayuda-actual', '')
      const antes = e.getBoundingClientRect()
      if ((nuevo || reubicar) && !seVeEntero(antes, window.innerHeight)) {
        // Uno pequeño va al centro, para que la cajita quepa arriba o abajo; uno alto (una
        // lista, el calendario), desde su comienzo.
        const pequeno = antes.height <= window.innerHeight * 0.5
        e.scrollIntoView?.({ block: pequeno ? 'center' : 'start' })
      }
      const r = e.getBoundingClientRect()
      const siguiente = {
        top: r.top - MARGEN,
        left: r.left - MARGEN,
        width: r.width + MARGEN * 2,
        height: r.height + MARGEN * 2,
      }
      // Sin cambios no se vuelve a dibujar (el observador y el desplazamiento avisan a menudo).
      setMarco((previo) =>
        previo &&
        previo.top === siguiente.top &&
        previo.left === siguiente.left &&
        previo.width === siguiente.width &&
        previo.height === siguiente.height
          ? previo
          : siguiente,
      )
    }
    const medirYReubicar = () => medir(performance.now() < reubicarHasta)
    const soloMedir = () => medir(false)
    medir(true)
    // El menú se abre con una transición: se vuelve a medir cuando termina.
    const tardios = [250, 500].map((ms) => window.setTimeout(medirYReubicar, ms))
    window.addEventListener('resize', medirYReubicar)
    // Cualquier desplazamiento (la página o el menú lateral): el marco sigue al elemento.
    window.addEventListener('scroll', soloMedir, { capture: true, passive: true })
    const observador = new MutationObserver(medirYReubicar)
    // `hidden`: un submenú del menú lateral que se despliega para este paso.
    observador.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['hidden'],
    })
    return () => {
      tardios.forEach((t) => window.clearTimeout(t))
      window.removeEventListener('resize', medirYReubicar)
      window.removeEventListener('scroll', soloMedir, { capture: true })
      observador.disconnect()
      document.querySelector('[data-ayuda-actual]')?.removeAttribute('data-ayuda-actual')
    }
  }, [paso, alNecesitarMenu])

  // Mide la cajita después de dibujarla: su alto depende del texto de cada paso.
  useLayoutEffect(() => {
    const e = caja.current
    if (!e || !e.offsetWidth || !e.offsetHeight) return
    const ancho = e.offsetWidth
    const alto = e.offsetHeight
    setTamano((previo) =>
      previo.ancho === ancho && previo.alto === alto ? previo : { ancho, alto },
    )
  }, [indice, marco])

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

  // La cajita va debajo del elemento si cabe; si no, encima; si no, pegada abajo; sin
  // elemento, al centro. Siempre dentro de la pantalla.
  const vista: Tamano = {
    ancho: typeof window !== 'undefined' ? window.innerWidth : 1280,
    alto: typeof window !== 'undefined' ? window.innerHeight : 800,
  }
  const posicion: React.CSSProperties = posicionDeCaja(marco, tamano, vista) ?? {
    top: '50%',
    left: '50%',
    transform: 'translate(-50%, -50%)',
  }

  // Directo en <body>: dentro de la barra de arriba (que tiene su propia capa) el menú lateral
  // quedaba encima y tapaba la cajita (prueba de la responsable, 05-12-2026).
  return createPortal(
    <div className="fixed inset-0 z-[60]" data-recorrido="">
      {/* Capa oscura con un «agujero» sobre el elemento (sombra enorme alrededor del marco). */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed rounded-lg ring-4 ring-acento-amarillo transition-all duration-200 motion-reduce:transition-none"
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
        className="fixed flex max-h-[calc(100dvh-1.5rem)] w-[min(22.5rem,calc(100vw-1.5rem))] flex-col gap-3 overflow-y-auto rounded-xl border-2 border-primario bg-superficie p-4 text-texto shadow-2xl outline-none"
        style={posicion}
      >
        <div className="flex items-start justify-between gap-3">
          {/* Borde y contador en azul: la cajita no se confunde con la tarjeta blanca que señala
              (prueba de la responsable, 05-12-2026). */}
          <p className="rounded bg-primario px-2 py-0.5 text-xs font-semibold text-sobre-primario">
            Paso {indice + 1} de {pasos.length}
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
    </div>,
    document.body,
  )
}
