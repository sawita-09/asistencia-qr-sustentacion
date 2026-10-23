import { useEffect, useRef } from 'react'

type OpcionesWidget = {
  sitekey: string
  language: string
  callback: (token: string) => void
  'expired-callback': () => void
  'error-callback': () => void
}

declare global {
  interface Window {
    turnstile?: {
      render: (elemento: HTMLElement, opciones: OpcionesWidget) => string
      remove: (id: string) => void
    }
  }
}

const SCRIPT = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit'
let carga: Promise<void> | null = null

/** Carga el script de Turnstile una sola vez, solo en la pantalla que lo usa. */
function cargarTurnstile(): Promise<void> {
  if (window.turnstile) return Promise.resolve()
  carga ??= new Promise<void>((resolver, rechazar) => {
    const script = document.createElement('script')
    script.src = SCRIPT
    script.async = true
    script.onload = () => resolver()
    script.onerror = () => {
      carga = null
      rechazar(new Error('No se pudo cargar el CAPTCHA'))
    }
    document.head.appendChild(script)
  })
  return carga
}

type Props = {
  /** Clave pública del widget. Vacía: no se muestra y se entrega un token de pruebas. */
  claveSitio: string
  alResolver: (token: string | null) => void
  alFallar: () => void
}

/**
 * CAPTCHA de Cloudflare Turnstile (N-101). El token es de un solo uso: quien lo
 * usa vuelve a montar el componente (cambiando su `key`) para pedir otro.
 * La verificación real la hace el servidor.
 */
export function CaptchaTurnstile({ claveSitio, alResolver, alFallar }: Props) {
  const contenedor = useRef<HTMLDivElement>(null)
  // Las funciones cambian en cada render; el widget usa siempre las últimas.
  const resolver = useRef(alResolver)
  const fallar = useRef(alFallar)
  useEffect(() => {
    resolver.current = alResolver
    fallar.current = alFallar
  })

  useEffect(() => {
    if (!claveSitio) {
      // Entorno de pruebas sin CAPTCHA: el servidor no lo verifica (N-113).
      resolver.current('sin-captcha')
      return
    }
    let id: string | null = null
    let activo = true
    cargarTurnstile().then(
      () => {
        if (!activo || !contenedor.current || !window.turnstile) return
        id = window.turnstile.render(contenedor.current, {
          sitekey: claveSitio,
          language: 'es',
          callback: (token) => resolver.current(token),
          'expired-callback': () => resolver.current(null),
          'error-callback': () => fallar.current(),
        })
      },
      () => fallar.current(),
    )
    return () => {
      activo = false
      if (id && window.turnstile) window.turnstile.remove(id)
    }
  }, [claveSitio])

  if (!claveSitio) return null
  return <div ref={contenedor} className="min-h-16" />
}
