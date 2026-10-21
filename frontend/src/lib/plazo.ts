/**
 * Ejecuta una operación de red con un plazo máximo. Si vence el plazo o se
 * cancela, rechaza con `PlazoVencidoError` o `CanceladoError` y aborta la
 * petición. El plazo cubre también la lectura del cuerpo de la respuesta.
 * (Patrón tomado de requestDeadline.ts del proyecto anterior.)
 */
export class PlazoVencidoError extends Error {
  constructor() {
    super('PLAZO_VENCIDO')
    this.name = 'PlazoVencidoError'
  }
}

export class CanceladoError extends Error {
  constructor() {
    super('CANCELADO')
    this.name = 'CanceladoError'
  }
}

export async function conPlazo<T>(
  operacion: (senal: AbortSignal) => Promise<T>,
  senalPadre?: AbortSignal,
  plazoMs = 20_000,
): Promise<T> {
  const controlador = new AbortController()
  let motivo: Error | null = null
  const abortar = (error: Error) => {
    if (!motivo) {
      motivo = error
      controlador.abort()
    }
  }

  const alCancelarPadre = () => abortar(new CanceladoError())
  senalPadre?.addEventListener('abort', alCancelarPadre, { once: true })
  const temporizador = setTimeout(() => abortar(new PlazoVencidoError()), plazoMs)

  const interrumpida = new Promise<never>((_resolver, rechazar) => {
    controlador.signal.addEventListener('abort', () => rechazar(motivo ?? new CanceladoError()), {
      once: true,
    })
  })

  try {
    if (senalPadre?.aborted) {
      abortar(new CanceladoError())
    }
    return await Promise.race([operacion(controlador.signal), interrumpida])
  } finally {
    clearTimeout(temporizador)
    senalPadre?.removeEventListener('abort', alCancelarPadre)
  }
}
