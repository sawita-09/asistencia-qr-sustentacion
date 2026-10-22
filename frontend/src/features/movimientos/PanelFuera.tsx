import { DoorOpen } from 'lucide-react'
import { useEffect, useState } from 'react'

import { Aviso } from '../../components/Aviso'
import { Boton } from '../../components/Boton'
import { Insignia } from '../../components/Insignia'
import { useConsulta } from '../../hooks/useConsulta'
import { servicioMovimientos } from '../../services/movimientos'
import type { FilaFuera } from '../../types/movimientos'
import { horaCorta, hoyIso } from '../organizacion/formato'
import { DialogoConvertir, DialogoRetorno, type Destino } from './DialogosMovimiento'
import { textoRetraso } from './reglas'

/** Cada cuánto se actualiza la lista mientras la pantalla está abierta (el retraso avanza solo). */
const ACTUALIZAR_MS = 60_000

type Props = {
  /** Cambia cuando se registró un movimiento en otra parte de la pantalla. */
  version: number
  alCompletar: (texto: string) => void
}

/**
 * «Fuera ahora» (RF-SAL-03, N-52): estudiantes con una salida temporal sin
 * retorno hoy. El retraso lo calcula el servidor al consultar; primero van los
 * que ya debían haber vuelto.
 */
export function PanelFuera({ version, alCompletar }: Props) {
  const [abierto, setAbierto] = useState<{
    fila: FilaFuera
    accion: 'RETORNO' | 'CONVERTIR'
  } | null>(null)
  const fuera = useConsulta(`fuera:${version}`, (senal) => servicioMovimientos.fuera({}, senal))
  const { recargar } = fuera
  useEffect(() => {
    const intervalo = window.setInterval(recargar, ACTUALIZAR_MS)
    return () => window.clearInterval(intervalo)
  }, [recargar])

  const filas = fuera.datos?.filas ?? []
  const destino = (f: FilaFuera): Destino => ({
    estudianteId: f.estudiante_id,
    nombre: `${f.apellidos}, ${f.nombres} · ${f.aula}`,
    fecha: fuera.datos?.fecha ?? hoyIso(),
  })

  function completar(texto: string) {
    alCompletar(texto)
    recargar()
  }

  return (
    <section
      aria-labelledby="titulo-fuera"
      className="flex flex-col gap-3 rounded-lg border border-borde bg-superficie p-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2
          id="titulo-fuera"
          className="flex items-center gap-2 text-base font-semibold text-texto"
        >
          <DoorOpen className="size-5" aria-hidden="true" />
          Fuera ahora
        </h2>
        <span className="text-xs text-texto-suave">Salidas temporales de hoy sin retorno</span>
      </div>
      {fuera.error ? <Aviso tipo="error">{fuera.error}</Aviso> : null}
      {!fuera.datos && !fuera.error ? <p className="text-sm text-texto-suave">Cargando…</p> : null}
      {fuera.datos && filas.length === 0 ? (
        <p className="text-sm text-texto-suave">Nadie está fuera con una salida temporal.</p>
      ) : null}
      {filas.length > 0 ? (
        <ul className="divide-y divide-borde">
          {filas.map((f) => {
            const vencido = (f.minutos_retraso ?? 0) > 0
            return (
              <li
                key={f.salida.id}
                className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="flex flex-col gap-1 text-sm">
                  <span className="font-medium text-texto">
                    {f.apellidos}, {f.nombres}{' '}
                    <span className="font-normal text-texto-suave">
                      · {f.codigo} · {f.aula}
                    </span>
                  </span>
                  <span className="flex flex-wrap items-center gap-2 text-xs text-texto-suave">
                    Salió {horaCorta(f.salida.hora_observada)} · debía volver{' '}
                    {horaCorta(f.hora_prevista_retorno)}
                    {f.salida.autorizacion ? ` · autorizó ${f.salida.autorizacion.autoriza}` : ''}
                    <Insignia tono={vencido ? 'peligro' : 'neutro'}>
                      {textoRetraso(f.minutos_retraso)}
                    </Insignia>
                  </span>
                </div>
                <div className="flex gap-2">
                  <Boton onClick={() => setAbierto({ fila: f, accion: 'RETORNO' })}>
                    Registrar retorno
                  </Boton>
                  <Boton
                    variante="secundario"
                    onClick={() => setAbierto({ fila: f, accion: 'CONVERTIR' })}
                  >
                    No volverá
                  </Boton>
                </div>
              </li>
            )
          })}
        </ul>
      ) : null}

      {abierto?.accion === 'RETORNO' ? (
        <DialogoRetorno
          abierto
          destino={destino(abierto.fila)}
          prevista={abierto.fila.hora_prevista_retorno}
          alCerrar={() => setAbierto(null)}
          alCompletar={completar}
        />
      ) : null}
      {abierto?.accion === 'CONVERTIR' ? (
        <DialogoConvertir
          abierto
          destino={destino(abierto.fila)}
          salida={abierto.fila.salida}
          alCerrar={() => setAbierto(null)}
          alCompletar={completar}
        />
      ) : null}
    </section>
  )
}
