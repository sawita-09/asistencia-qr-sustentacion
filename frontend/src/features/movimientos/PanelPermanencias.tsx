import { Clock } from 'lucide-react'
import { useState } from 'react'

import { Aviso } from '../../components/Aviso'
import { Boton } from '../../components/Boton'
import { Campo } from '../../components/Campo'
import { Insignia } from '../../components/Insignia'
import { useConsulta } from '../../hooks/useConsulta'
import { servicioMovimientos } from '../../services/movimientos'
import type { EstadoEnPermanencia, PermanenciaDelDia } from '../../types/movimientos'
import { fechaLegible, horaCorta, hoyIso } from '../organizacion/formato'
import {
  DialogoAnularPermanencia,
  DialogoNuevaPermanencia,
  DialogoQuitarDePermanencia,
} from './DialogosPermanencia'

const ETIQUETA_EN_PERMANENCIA: Record<EstadoEnPermanencia, string> = {
  SIN_INGRESO: 'Sin ingreso',
  DENTRO: 'Dentro',
  VENCIDA: 'Vencida',
  SALIO: 'Salió',
  FUERA_TEMPORAL: 'Fuera (temporal)',
  SALIDA_AUTOMATICA_NO_CONFIRMADA: 'Salida automática sin confirmar',
}

const TONO: Record<EstadoEnPermanencia, 'exito' | 'aviso' | 'peligro' | 'neutro' | 'primario'> = {
  SIN_INGRESO: 'neutro',
  DENTRO: 'exito',
  VENCIDA: 'peligro',
  SALIO: 'primario',
  FUERA_TEMPORAL: 'aviso',
  SALIDA_AUTOMATICA_NO_CONFIRMADA: 'aviso',
}

type Abierto =
  | { tipo: 'nueva' }
  | { tipo: 'anular'; permanencia: PermanenciaDelDia }
  | {
      tipo: 'quitar'
      permanencia: PermanenciaDelDia
      estudiante: { estudiante_id: string; nombre: string }
    }
  | null

type Props = { version: number; alCompletar: (texto: string) => void }

/**
 * Permanencias autorizadas de un día (RF-SAL-06): actividad, responsable, hora
 * límite y la situación de cada estudiante (dentro, salió, vencida, N-66).
 */
export function PanelPermanencias({ version, alCompletar }: Props) {
  const [fecha, setFecha] = useState(hoyIso())
  const [abierto, setAbierto] = useState<Abierto>(null)
  const lista = useConsulta(`permanencias:${fecha}|${version}`, (senal) =>
    fecha ? servicioMovimientos.permanencias(fecha, senal) : Promise.resolve(null),
  )
  const permanencias = lista.datos?.permanencias ?? []

  function completar(texto: string) {
    alCompletar(texto)
    lista.recargar()
  }
  const cerrar = () => setAbierto(null)

  return (
    <section
      aria-labelledby="titulo-permanencias"
      className="flex flex-col gap-3 rounded-lg border border-borde bg-superficie p-4"
    >
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h2
            id="titulo-permanencias"
            className="flex items-center gap-2 text-base font-semibold text-texto"
          >
            <Clock className="size-5" aria-hidden="true" />
            Permanencias autorizadas
          </h2>
          <p className="text-xs text-texto-suave">
            Quienes se quedan después de la hora de salida.
          </p>
        </div>
        <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
          <Campo
            etiqueta="Día"
            type="date"
            required
            value={fecha}
            onChange={(e) => setFecha(e.target.value)}
            className="sm:w-44"
          />
          <Boton onClick={() => setAbierto({ tipo: 'nueva' })}>Nueva permanencia</Boton>
        </div>
      </div>
      {lista.error ? <Aviso tipo="error">{lista.error}</Aviso> : null}
      {lista.datos && permanencias.length === 0 ? (
        <p className="text-sm text-texto-suave">No hay permanencias autorizadas ese día.</p>
      ) : null}
      {permanencias.length > 0 ? (
        <ul className="flex flex-col gap-3">
          {permanencias.map((p) => (
            <li key={p.id} className="flex flex-col gap-2 rounded border border-borde p-3 text-sm">
              <div className="flex flex-col gap-1 sm:flex-row sm:items-start sm:justify-between">
                <div>
                  <p className="font-medium text-texto">
                    {p.motivo} · hasta las {horaCorta(p.hora_limite)}
                  </p>
                  <p className="text-xs text-texto-suave">
                    Responsable: {p.responsable}
                    {p.responsable_cuenta?.nombre && p.responsable_cuenta.nombre !== p.responsable
                      ? ` (${p.responsable_cuenta.nombre})`
                      : ''}{' '}
                    · autorizó {p.autoriza}
                    {p.hasta !== p.desde
                      ? ` · del ${fechaLegible(p.desde)} al ${fechaLegible(p.hasta)}`
                      : ''}
                  </p>
                </div>
                <Boton
                  variante="secundario"
                  onClick={() => setAbierto({ tipo: 'anular', permanencia: p })}
                >
                  Anular
                </Boton>
              </div>
              <ul className="divide-y divide-borde">
                {p.estudiantes
                  .filter((e) => !e.quitado_en)
                  .map((e) => {
                    const estado = p.situacion.find((s) => s.estudiante_id === e.estudiante_id)
                    const nombre = `${e.apellidos}, ${e.nombres}`
                    return (
                      <li
                        key={e.estudiante_id}
                        className="flex items-center justify-between gap-2 py-1.5"
                      >
                        <span className="flex flex-wrap items-center gap-2">
                          {nombre}
                          <span className="text-xs text-texto-suave">{estado?.aula ?? ''}</span>
                          {estado ? (
                            <Insignia tono={TONO[estado.estado]}>
                              {ETIQUETA_EN_PERMANENCIA[estado.estado]}
                            </Insignia>
                          ) : null}
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            setAbierto({
                              tipo: 'quitar',
                              permanencia: p,
                              estudiante: { estudiante_id: e.estudiante_id, nombre },
                            })
                          }
                          className="rounded text-xs font-medium text-primario underline-offset-2 hover:underline"
                          aria-label={`Quitar a ${nombre}`}
                        >
                          Quitar
                        </button>
                      </li>
                    )
                  })}
              </ul>
            </li>
          ))}
        </ul>
      ) : null}

      {abierto?.tipo === 'nueva' ? (
        <DialogoNuevaPermanencia abierto alCerrar={cerrar} alCompletar={completar} />
      ) : null}
      {abierto?.tipo === 'anular' ? (
        <DialogoAnularPermanencia
          abierto
          permanencia={abierto.permanencia}
          alCerrar={cerrar}
          alCompletar={completar}
        />
      ) : null}
      {abierto?.tipo === 'quitar' ? (
        <DialogoQuitarDePermanencia
          abierto
          permanencia={abierto.permanencia}
          estudiante={abierto.estudiante}
          alCerrar={cerrar}
          alCompletar={completar}
        />
      ) : null}
    </section>
  )
}
