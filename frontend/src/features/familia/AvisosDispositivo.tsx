import { Bell, BellOff } from 'lucide-react'
import { useState } from 'react'

import { Aviso } from '../../components/Aviso'
import { Boton } from '../../components/Boton'
import { Cargando } from '../../components/Cargando'
import { useConsulta } from '../../hooks/useConsulta'
import {
  desuscribir,
  endpointActual,
  esBrave,
  permisoAvisos,
  soporteAvisos,
  suscribir,
} from '../../lib/avisosNavegador'
import { ErrorApi, nuevoOperationId } from '../../services/api'
import { servicioAvisos } from '../../services/avisos'

export const MENSAJE_BRAVE =
  'Brave tiene apagados los avisos de los sitios web. En Brave para computadora, actívalos en Configuración → Privacidad y seguridad → «Usar los servicios de Google para la mensajería push» y vuelve a intentar. Si tu Brave no tiene esa opción (por ejemplo, en el celular), usa Chrome para recibir los avisos.'

async function cargarEstado(senal: AbortSignal) {
  const soporte = soporteAvisos()
  const configuracion = await servicioAvisos.configuracion(senal)
  if (soporte !== 'soportado' || !configuracion.disponible) {
    return { soporte, configuracion, estado: null }
  }
  const estado = await servicioAvisos.estado(await endpointActual(), senal)
  return { soporte, configuracion, estado }
}

/**
 * «Avisos en este celular» (RF-NOT-01, N-156 a N-163): cada apoderado decide en cada
 * dispositivo si recibe avisos de ingreso, faltas, salidas y correcciones.
 */
export function AvisosDispositivo() {
  const consulta = useConsulta('avisos-dispositivo', cargarEstado)
  const [ocupado, setOcupado] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // Se sabe al intentar activar: si el permiso ya estaba bloqueado, el navegador lo dice enseguida.
  const [bloqueado, setBloqueado] = useState(false)
  const datos = consulta.datos

  async function ejecutar(accion: () => Promise<void>) {
    setOcupado(true)
    setError(null)
    try {
      await accion()
      consulta.recargar()
    } catch (e) {
      // Un fallo del navegador (no de la API) en Brave casi siempre es su servicio de avisos apagado.
      const brave = !(e instanceof ErrorApi) && (await esBrave())
      setError(
        e instanceof ErrorApi
          ? e.message
          : brave
            ? MENSAJE_BRAVE
            : 'No se pudo cambiar los avisos de este celular. Intenta de nuevo.',
      )
    } finally {
      setOcupado(false)
    }
  }

  const activar = () =>
    ejecutar(async () => {
      const destino = await suscribir(datos?.configuracion.clave_publica ?? '')
      if (!destino) {
        setBloqueado(permisoAvisos() === 'denied')
        return
      }
      await servicioAvisos.activar(nuevoOperationId(), destino)
    })

  const desactivar = () =>
    ejecutar(async () => {
      const endpoint = await endpointActual()
      if (endpoint) await servicioAvisos.desactivar(nuevoOperationId(), endpoint)
      await desuscribir()
    })

  let contenido
  if (consulta.error) {
    contenido = <Aviso tipo="error">{consulta.error}</Aviso>
  } else if (!datos) {
    contenido = <Cargando texto="Revisando los avisos de este celular…" />
  } else if (!datos.configuracion.disponible) {
    contenido = (
      <p className="text-sm text-texto-suave">
        Los avisos al celular todavía no están disponibles.
      </p>
    )
  } else if (datos.soporte === 'instalar_en_ios') {
    contenido = (
      <Aviso tipo="info">
        En iPhone o iPad, primero agrega esta página a tu pantalla de inicio: toca{' '}
        <strong>Compartir</strong> y luego <strong>«Agregar a inicio»</strong>. Después ábrela desde
        ese ícono, ingresa y activa los avisos aquí.
      </Aviso>
    )
  } else if (datos.soporte === 'no_soportado') {
    contenido = (
      <p className="text-sm text-texto-suave">
        Este navegador no puede recibir avisos. Prueba con Chrome, Edge, Firefox o Safari
        actualizados.
      </p>
    )
  } else if (datos.estado?.activa) {
    contenido = (
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-sm text-texto">
          <strong>Este celular recibe avisos</strong> cuando tu hija o hijo ingresa, falta, sale o
          se corrige su registro.
          {datos.estado.dispositivos > 1
            ? ` Tienes avisos activos en ${datos.estado.dispositivos} celulares.`
            : null}
        </p>
        <Boton variante="secundario" onClick={desactivar} cargando={ocupado} className="shrink-0">
          <BellOff className="size-4" aria-hidden="true" />
          Desactivar
        </Boton>
      </div>
    )
  } else if (bloqueado) {
    contenido = (
      <Aviso tipo="aviso">
        Bloqueaste los avisos de este sitio. Para recibirlos, permítelos en la configuración del
        navegador y vuelve a esta página.
      </Aviso>
    )
  } else {
    contenido = (
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-sm text-texto-suave">
          Recibe un aviso cuando tu hija o hijo ingresa, falta, sale o se corrige su registro.
        </p>
        <Boton onClick={activar} cargando={ocupado} className="shrink-0">
          <Bell className="size-4" aria-hidden="true" />
          Activar avisos
        </Boton>
      </div>
    )
  }

  return (
    <section
      data-ayuda="pantalla:mi-familia:avisos"
      aria-labelledby="titulo-avisos"
      className="flex flex-col gap-2 rounded-lg border border-borde bg-superficie p-4"
    >
      <h2 id="titulo-avisos" className="flex items-center gap-2 text-base font-semibold text-texto">
        <Bell className="size-5" aria-hidden="true" />
        Avisos en este celular
      </h2>
      {contenido}
      {error ? <Aviso tipo="error">{error}</Aviso> : null}
      {datos?.configuracion.disponible && datos.soporte === 'soportado' ? (
        <p className="text-xs text-texto-suave">
          En la pantalla bloqueada solo aparece el nombre de pila. Al cerrar sesión, este celular
          deja de recibir avisos.
        </p>
      ) : null}
    </section>
  )
}
