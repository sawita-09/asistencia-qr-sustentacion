/**
 * Lecturas del escáner que siguen en este equipo, vistas desde cualquier pantalla: las envía
 * solas al volver la red (y cada 30 s mientras haya) y da el conteo para avisar en la barra y
 * antes de cerrar sesión. Sin esto, la cola solo se enviaba con «Escáner» abierto.
 */
import { useEffect, useState } from 'react'

import { alCambiarCola, leerRechazadas } from './colaEscaner'
import { enviarCola, porEnviarDe } from './envioCola'

const INTERVALO_ENVIO_MS = 30_000

function contar(cuentaId: string) {
  return { porEnviar: porEnviarDe(cuentaId).length, rechazadas: leerRechazadas(cuentaId).length }
}

export function usePendientesEscaner(cuentaId: string) {
  const [conteo, setConteo] = useState(() => contar(cuentaId))

  useEffect(() => {
    const refrescar = () => setConteo(contar(cuentaId))
    refrescar()
    const dejarDeOir = alCambiarCola(refrescar)
    const intentar = () => {
      if (porEnviarDe(cuentaId).length > 0) void enviarCola(cuentaId)
    }
    intentar()
    window.addEventListener('online', intentar)
    const intervalo = window.setInterval(intentar, INTERVALO_ENVIO_MS)
    return () => {
      dejarDeOir()
      window.removeEventListener('online', intentar)
      window.clearInterval(intervalo)
    }
  }, [cuentaId])

  return conteo
}
