import { Clock, Plus, Trash2, X } from 'lucide-react'
import { useState } from 'react'

import { Aviso } from '../../components/Aviso'
import { Boton } from '../../components/Boton'
import { Campo } from '../../components/Campo'
import { Insignia } from '../../components/Insignia'
import { useConsulta } from '../../hooks/useConsulta'
import { plural } from '../../lib/plural'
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
      className="flex flex-col gap-4 rounded-xl border border-borde bg-superficie p-4 sm:p-5"
    >
      {/* Arriba el título con su botón; debajo el día (06-12-2026: la fecha, su texto y el botón
          quedaban a distintas alturas). */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h2
            id="titulo-permanencias"
            className="flex items-center gap-2 text-base font-semibold text-texto"
          >
            <Clock className="size-5 text-primario" aria-hidden="true" />
            Permanencias autorizadas
          </h2>
          <p className="text-xs text-texto-suave">
            Quienes se quedan después de la hora de salida.
          </p>
        </div>
        <Boton onClick={() => setAbierto({ tipo: 'nueva' })}>
          <Plus className="size-4" aria-hidden="true" />
          Nueva permanencia
        </Boton>
      </div>
      <Campo
        etiqueta="Día"
        type="date"
        required
        value={fecha}
        onChange={(e) => setFecha(e.target.value)}
        className="sm:w-64"
      />
      {lista.error ? <Aviso tipo="error">{lista.error}</Aviso> : null}
      {lista.datos && permanencias.length === 0 ? (
        <p className="text-sm text-texto-suave">No hay permanencias autorizadas ese día.</p>
      ) : null}
      {permanencias.length > 0 ? (
        <ul className="flex flex-col gap-3">
          {permanencias.map((p) => {
            const presentes = p.estudiantes.filter((e) => !e.quitado_en)
            return (
              <li
                key={p.id}
                className="flex flex-col gap-3 rounded-xl border border-borde p-4 text-sm"
              >
                <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                  <div className="min-w-0">
                    <p className="text-base font-semibold text-texto">{p.motivo}</p>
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
                  <div className="flex shrink-0 items-center gap-2">
                    <span className="inline-flex min-h-11 items-center gap-1.5 rounded-lg bg-primario-suave px-3 text-xs font-medium text-primario">
                      <Clock className="size-3.5" aria-hidden="true" />
                      Hasta las {horaCorta(p.hora_limite)}
                    </span>
                    <Boton
                      variante="secundario"
                      className="min-h-11 text-peligro!"
                      onClick={() => setAbierto({ tipo: 'anular', permanencia: p })}
                    >
                      <Trash2 className="size-4" aria-hidden="true" />
                      Anular
                    </Boton>
                  </div>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead className="text-left text-[11px] font-semibold tracking-wide text-texto-suave uppercase">
                      <tr className="border-b border-borde">
                        <th scope="col" className="py-2 pr-3 font-semibold">
                          Estudiante
                        </th>
                        <th scope="col" className="px-3 py-2 font-semibold">
                          Grado y aula
                        </th>
                        <th scope="col" className="px-3 py-2 font-semibold">
                          Estado de ingreso
                        </th>
                        <th scope="col" className="py-2 pl-3 text-right font-semibold">
                          Acción
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-borde">
                      {presentes.map((e) => {
                        const estado = p.situacion.find((s) => s.estudiante_id === e.estudiante_id)
                        const nombre = `${e.apellidos}, ${e.nombres}`
                        return (
                          <tr key={e.estudiante_id}>
                            <td className="py-2 pr-3 font-medium text-texto">{nombre}</td>
                            <td className="px-3 py-2 text-texto-suave">{estado?.aula ?? '—'}</td>
                            <td className="px-3 py-2">
                              {estado ? (
                                <Insignia tono={TONO[estado.estado]}>
                                  {ETIQUETA_EN_PERMANENCIA[estado.estado]}
                                </Insignia>
                              ) : null}
                            </td>
                            <td className="py-2 pl-3 text-right">
                              <button
                                type="button"
                                onClick={() =>
                                  setAbierto({
                                    tipo: 'quitar',
                                    permanencia: p,
                                    estudiante: { estudiante_id: e.estudiante_id, nombre },
                                  })
                                }
                                className="inline-flex items-center gap-1 rounded text-xs font-medium text-peligro underline-offset-2 hover:underline"
                                aria-label={`Quitar a ${nombre}`}
                              >
                                <X className="size-3.5" aria-hidden="true" />
                                Quitar
                              </button>
                            </td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
                <p className="text-xs text-texto-suave">
                  {plural(presentes.length, 'estudiante autorizado', 'estudiantes autorizados')}
                </p>
              </li>
            )
          })}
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
