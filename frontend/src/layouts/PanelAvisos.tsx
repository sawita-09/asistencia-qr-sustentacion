import { Bell } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Link, useLocation } from 'react-router'

import { tieneAlgunRol, useCuenta } from '../auth/contexto'
import { REFRESCO_AUTOMATICO_MS, useConsulta } from '../hooks/useConsulta'
import { ErrorApi } from '../services/api'
import { servicioMensual } from '../services/mensual'
import type { Aviso } from '../types/mensual'
import { servicioMovimientos } from '../services/movimientos'
import { alMarcarAvisos, avisarAvisosLeidos, sinLeerDe } from '../features/avisos/leidos'
import { instanteLegible } from '../features/organizacion/formato'
import { plural } from '../lib/plural'

const MAXIMO_VISIBLE = 5

/**
 * Campana de la barra superior: despliega los últimos avisos sin salir de la
 * pantalla; «Ver todos» lleva a la bandeja completa. Se revisa al cambiar de
 * pantalla, al abrirse y cada minuto. Al abrirla, los avisos sin leer que muestra
 * quedan leídos y el número baja (N-222); durante esa vista siguen resaltados como
 * «Nuevo». A administración y auxiliares también les avisa quién no volvió a la hora
 * prevista de una salida temporal (N-52) y las permanencias vencidas (N-66): eso se
 * calcula al consultar, no se marca como leído y cuenta hasta que se resuelve.
 */
/** Adónde lleva un aviso, según su tipo (N-181: la solicitud de apoderado). */
function destinoAviso(a: Aviso): string | null {
  if (a.tipo === 'SOLICITUD_APODERADO' && typeof a.referencia.vinculo_id === 'string') {
    return `/apoderados/solicitudes/${a.referencia.vinculo_id}`
  }
  // N-205: el resumen de alertas nuevas (y un fallo del cálculo) abren la bandeja.
  if (a.tipo === 'ALERTAS_ASISTENCIA' || a.tipo === 'ALERTAS_FALLO') {
    return '/asistencia/alertas'
  }
  return null
}

export function PanelAvisos() {
  const ubicacion = useLocation()
  const [abierto, setAbierto] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // N-222: lo que se marcó al abrir sigue resaltado mientras la campana esté abierta.
  const [recienLeidos, setRecienLeidos] = useState<ReadonlySet<string>>(new Set())
  const porMarcar = useRef(false)
  // Cada apertura tiene su número: una respuesta que llega tarde no resalta en la siguiente.
  const apertura = useRef(0)
  const contenedor = useRef<HTMLDivElement>(null)
  const boton = useRef<HTMLButtonElement>(null)
  const avisos = useConsulta(
    `avisos-panel:${ubicacion.pathname}`,
    (senal) => servicioMensual.avisos(false, senal),
    { refrescarCadaMs: REFRESCO_AUTOMATICO_MS },
  )
  const veMovimientos = tieneAlgunRol(useCuenta().roles, ['ADMIN', 'AUXILIAR'])
  const fuera = useConsulta(
    `fuera-panel:${ubicacion.pathname}:${veMovimientos}`,
    (senal) => (veMovimientos ? servicioMovimientos.fuera({}, senal) : Promise.resolve(null)),
    { refrescarCadaMs: REFRESCO_AUTOMATICO_MS },
  )
  const permanencias = useConsulta(
    `permanencias-panel:${ubicacion.pathname}:${veMovimientos}`,
    (senal) =>
      veMovimientos ? servicioMovimientos.permanencias(undefined, senal) : Promise.resolve(null),
    { refrescarCadaMs: REFRESCO_AUTOMATICO_MS },
  )
  // Si alguna consulta falla, la campana sigue funcionando con los demás avisos.
  const vencidos = (fuera.datos?.filas ?? []).filter((f) => (f.minutos_retraso ?? 0) > 0).length
  // N-66: quien se quedó con permiso y pasó la hora límite sin salida.
  const permanenciasVencidas = (permanencias.datos?.permanencias ?? []).reduce(
    (total, p) => total + p.situacion.filter((s) => s.estado === 'VENCIDA').length,
    0,
  )
  const sinLeer = (avisos.datos?.no_leidos ?? 0) + vencidos + permanenciasVencidas
  // Los últimos y, además, todo lo que esté sin leer: lo que se marca tiene que haberse visto.
  const lista = (avisos.datos?.avisos ?? []).filter(
    (a, i) => i < MAXIMO_VISIBLE || !a.leido_en || recienLeidos.has(a.id),
  )

  // Abrir la campana marca como leído lo que muestra (N-222). Solo tras ese gesto: un aviso
  // que llegue con el refresco automático mientras está abierta espera a la siguiente vez.
  const { datos, cargando, recargar: recargarAvisos } = avisos
  useEffect(() => {
    if (!abierto || cargando || !datos || !porMarcar.current) return
    porMarcar.current = false
    const ids = sinLeerDe(datos.avisos)
    if (ids.length === 0) return
    const estaApertura = apertura.current
    servicioMensual.marcarLeidos(ids).then(
      (resultado) => {
        // «Nuevo» solo si se marcaron ahora y en esta misma apertura: si ya estaban leídos
        // (otra pestaña, o la apertura anterior aún sin responder), son avisos ya vistos.
        if (resultado.marcados > 0 && apertura.current === estaApertura) {
          setRecienLeidos((previos) => new Set([...previos, ...ids]))
        }
        // Esta campana e Inicio («Últimos avisos») vuelven a pedir la lista.
        avisarAvisosLeidos()
      },
      (e: unknown) =>
        setError(e instanceof ErrorApi ? e.message : 'No se pudieron marcar los avisos.'),
    )
  }, [abierto, cargando, datos, recargarAvisos])
  // La bandeja «Avisos» también los marca: el número de la campana baja enseguida. La propia
  // campana se recarga por esta misma señal después de marcar.
  useEffect(() => alMarcarAvisos(recargarAvisos), [recargarAvisos])

  // Se cierra al navegar, con Esc o al tocar fuera.
  const [rutaAnterior, setRutaAnterior] = useState(ubicacion.pathname)
  if (rutaAnterior !== ubicacion.pathname) {
    setRutaAnterior(ubicacion.pathname)
    setAbierto(false)
  }
  useEffect(() => {
    if (!abierto) return
    const alPresionar = (evento: KeyboardEvent) => {
      if (evento.key === 'Escape') {
        setAbierto(false)
        boton.current?.focus()
      }
    }
    const alTocar = (evento: PointerEvent) => {
      if (!contenedor.current?.contains(evento.target as Node)) setAbierto(false)
    }
    window.addEventListener('keydown', alPresionar)
    window.addEventListener('pointerdown', alTocar)
    return () => {
      window.removeEventListener('keydown', alPresionar)
      window.removeEventListener('pointerdown', alTocar)
    }
  }, [abierto])

  function alternar() {
    if (!abierto) {
      porMarcar.current = true
      apertura.current += 1
      setRecienLeidos(new Set())
      avisos.recargar()
      fuera.recargar()
      permanencias.recargar()
    }
    setError(null)
    setAbierto(!abierto)
  }

  return (
    <div ref={contenedor} className="relative">
      <button
        ref={boton}
        type="button"
        onClick={alternar}
        aria-expanded={abierto}
        aria-controls="panel-avisos"
        data-ayuda="campana"
        aria-label={sinLeer > 0 ? `Avisos, ${sinLeer} sin leer` : 'Avisos'}
        className={`relative inline-flex size-11 items-center justify-center rounded-full ${
          abierto
            ? 'bg-primario text-sobre-primario'
            : 'bg-primario-suave text-primario hover:bg-borde'
        }`}
      >
        <Bell className="size-5" aria-hidden="true" />
        {sinLeer > 0 ? (
          <span
            aria-hidden="true"
            className="absolute -top-0.5 -right-0.5 min-w-5 rounded-full bg-acento-rojo px-1.5 text-center text-[11px] leading-5 font-semibold text-white"
          >
            {sinLeer}
          </span>
        ) : null}
      </button>

      {abierto ? (
        <section
          id="panel-avisos"
          aria-labelledby="titulo-panel-avisos"
          className="absolute top-full right-0 z-40 mt-2 flex w-80 max-w-[calc(100vw-2rem)] flex-col overflow-hidden rounded-xl border border-borde bg-superficie shadow-lg"
        >
          <div className="flex items-center justify-between border-b border-borde px-4 py-3">
            <h2 id="titulo-panel-avisos" className="text-sm font-semibold text-texto">
              Avisos
            </h2>
            <span className="text-xs text-texto-suave">
              {sinLeer > 0
                ? `${sinLeer} sin leer`
                : recienLeidos.size > 0
                  ? plural(recienLeidos.size, 'nuevo', 'nuevos')
                  : 'Todo leído'}
            </span>
          </div>

          <div className="max-h-80 overflow-y-auto">
            {vencidos > 0 ? (
              <Link
                to="/asistencia/movimientos"
                className="flex flex-col gap-1 border-b border-borde bg-primario-suave px-4 py-3 text-sm hover:bg-borde"
              >
                <span className="font-semibold text-peligro">
                  {vencidos === 1
                    ? '1 estudiante no volvió a la hora prevista'
                    : `${vencidos} estudiantes no volvieron a la hora prevista`}
                </span>
                <span className="text-xs text-texto-suave">
                  Revisa «Fuera ahora» en Movimientos.
                </span>
              </Link>
            ) : null}
            {permanenciasVencidas > 0 ? (
              <Link
                to="/asistencia/pendientes-salida"
                className="flex flex-col gap-1 border-b border-borde bg-primario-suave px-4 py-3 text-sm hover:bg-borde"
              >
                <span className="font-semibold text-peligro">
                  {permanenciasVencidas === 1
                    ? '1 permanencia vencida sin salida registrada'
                    : `${permanenciasVencidas} permanencias vencidas sin salida registrada`}
                </span>
                <span className="text-xs text-texto-suave">Revisa «Sin salida registrada».</span>
              </Link>
            ) : null}
            {error || avisos.error ? (
              <p role="alert" className="px-4 py-3 text-sm text-peligro">
                {error ?? avisos.error}
              </p>
            ) : null}
            {!avisos.datos && !avisos.error ? (
              <p className="px-4 py-6 text-center text-sm text-texto-suave">Cargando avisos…</p>
            ) : null}
            {avisos.datos && lista.length === 0 && vencidos === 0 && permanenciasVencidas === 0 ? (
              <p className="px-4 py-6 text-center text-sm text-texto-suave">No tienes avisos.</p>
            ) : null}
            {lista.length > 0 ? (
              <ul className="divide-y divide-borde">
                {lista.map((a) => {
                  const nuevo = !a.leido_en || recienLeidos.has(a.id)
                  const destino = destinoAviso(a)
                  return (
                    <li
                      key={a.id}
                      className={`flex flex-col gap-1 px-4 py-3 text-sm ${
                        nuevo ? 'bg-primario-suave' : ''
                      }`}
                    >
                      {destino ? (
                        <Link
                          to={destino}
                          className={`hover:underline ${nuevo ? 'font-semibold text-texto' : 'text-texto'}`}
                        >
                          {a.titulo}
                        </Link>
                      ) : (
                        <p className={nuevo ? 'font-semibold text-texto' : 'text-texto'}>
                          {a.titulo}
                        </p>
                      )}
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs text-texto-suave">
                          {instanteLegible(a.creado_en)}
                        </span>
                        {nuevo ? (
                          <span className="text-xs font-semibold text-primario">Nuevo</span>
                        ) : null}
                      </div>
                    </li>
                  )
                })}
              </ul>
            ) : null}
          </div>

          <Link
            to="/avisos"
            className="border-t border-borde px-4 py-3 text-center text-sm font-semibold text-primario hover:bg-primario-suave"
          >
            Ver todos los avisos
          </Link>
        </section>
      ) : null}
    </div>
  )
}
