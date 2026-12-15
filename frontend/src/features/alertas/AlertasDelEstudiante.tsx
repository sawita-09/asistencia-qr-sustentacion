import { useState } from 'react'
import { Link } from 'react-router'

import { tieneAlgunRol, useCuenta } from '../../auth/contexto'
import { Aviso } from '../../components/Aviso'
import { Boton } from '../../components/Boton'
import { Insignia } from '../../components/Insignia'
import {
  ETIQUETA_NIVEL_ALERTA,
  ETIQUETA_TIPO_ALERTA,
  type Alerta,
  type BandejaAlertas,
} from '../../types/alertas'
import { fechaLegible } from '../organizacion/formato'
import { DialogoDescartarAlerta, DialogoRevisarAlerta } from './DialogosAlerta'
import { TONO_NIVEL } from './reglas'

/** La consulta de las alertas abiertas del estudiante (`useAlertasEstudiante`), compartida por la ficha. */
export type ConsultaAlertas = {
  datos: BandejaAlertas | null
  error: string | null
  recargar: () => void
}

/**
 * Alertas abiertas de un estudiante, en su ficha (N-205): se ven, se revisan y se
 * descartan ahí mismo. Sin alertas abiertas, solo queda el enlace a las anteriores. La consulta la hace la
 * ficha (F18): así el calendario marca los días de los patrones con la misma petición.
 */
export function AlertasDelEstudiante({
  estudianteId,
  alertas,
}: {
  estudianteId: string
  alertas: ConsultaAlertas
}) {
  const actua = tieneAlgunRol(useCuenta().roles, ['ADMIN', 'AUXILIAR'])
  const [accion, setAccion] = useState<{ tipo: 'revisar' | 'descartar'; alerta: Alerta } | null>(
    null,
  )
  const [mensaje, setMensaje] = useState<string | null>(null)
  const filas = alertas.datos?.filas ?? []
  if (alertas.error) return <Aviso tipo="error">{alertas.error}</Aviso>
  if (filas.length === 0 && !mensaje) {
    // Sin abiertas, solo el enlace a las anteriores: la bandeja oculta las revisadas o
    // descartadas hace más de 30 días, y aquí siguen a mano (revisión del 12-12-2026).
    if (!alertas.datos) return null
    return (
      <p className="text-sm text-texto-suave">
        No tiene alertas abiertas.{' '}
        <Link
          to={`/asistencia/alertas?estudiante=${encodeURIComponent(estudianteId)}&estado=TODAS`}
          className="font-medium text-primario hover:underline"
        >
          Ver sus alertas anteriores
        </Link>
      </p>
    )
  }

  return (
    <section
      aria-label="Alertas de asistencia"
      className="flex flex-col gap-3 rounded-lg border border-peligro/40 bg-peligro-suave p-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-base font-semibold text-texto">Alertas de asistencia</h2>
        <Link
          to={`/asistencia/alertas?estudiante=${encodeURIComponent(estudianteId)}&estado=TODAS`}
          className="text-sm font-medium text-primario hover:underline"
        >
          Ver todas sus alertas
        </Link>
      </div>
      <p className="text-sm text-texto-suave">
        Lo que se sale de lo habitual en el estudiante o en su aula, y los patrones que se repiten.
        Son avisos para revisar: no cambian la asistencia y la familia no los ve.
      </p>
      {mensaje ? <Aviso tipo="exito">{mensaje}</Aviso> : null}
      {filas.length === 0 ? (
        <p className="text-sm text-texto-suave">Ya no tiene alertas abiertas.</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {filas.map((a) => (
            <li
              key={a.id}
              className="flex flex-col gap-2 rounded-lg border border-borde bg-superficie p-3 text-sm"
            >
              <div className="flex flex-wrap items-center gap-2">
                <Insignia tono={TONO_NIVEL[a.nivel]}>{ETIQUETA_NIVEL_ALERTA[a.nivel]}</Insignia>
                <span className="font-semibold text-texto">{ETIQUETA_TIPO_ALERTA[a.tipo]}</span>
                <span className="text-xs text-texto-suave">
                  {fechaLegible(a.desde)} a {fechaLegible(a.hasta)}
                </span>
              </div>
              <p className="text-texto">{a.explicacion}</p>
              <div className="flex flex-wrap items-center justify-end gap-2">
                <Link
                  to={`/asistencia/alertas/${a.id}`}
                  className="rounded px-2 py-1 text-sm font-medium text-primario hover:underline"
                >
                  Ver detalle
                </Link>
                {actua ? (
                  <>
                    <Boton
                      variante="secundario"
                      onClick={() => setAccion({ tipo: 'revisar', alerta: a })}
                    >
                      Marcar revisada
                    </Boton>
                    <Boton
                      variante="secundario"
                      onClick={() => setAccion({ tipo: 'descartar', alerta: a })}
                    >
                      Descartar
                    </Boton>
                  </>
                ) : null}
              </div>
            </li>
          ))}
        </ul>
      )}
      {accion?.tipo === 'revisar' ? (
        <DialogoRevisarAlerta
          alerta={accion.alerta}
          alCerrar={() => setAccion(null)}
          alCompletar={() => {
            setMensaje('Alerta marcada como revisada.')
            alertas.recargar()
          }}
        />
      ) : null}
      {accion?.tipo === 'descartar' ? (
        <DialogoDescartarAlerta
          alerta={accion.alerta}
          alCerrar={() => setAccion(null)}
          alCompletar={() => {
            setMensaje('Alerta descartada.')
            alertas.recargar()
          }}
        />
      ) : null}
    </section>
  )
}
