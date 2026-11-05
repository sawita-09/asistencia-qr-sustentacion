import { ArrowLeft } from 'lucide-react'
import { useState } from 'react'
import { Link, useParams } from 'react-router'

import { Aviso } from '../../components/Aviso'
import { Boton } from '../../components/Boton'
import { Cargando } from '../../components/Cargando'
import { Insignia } from '../../components/Insignia'
import { useConsulta } from '../../hooks/useConsulta'
import { servicioAlertas } from '../../services/alertas'
import {
  ETIQUETA_ESTADO_ALERTA,
  ETIQUETA_NIVEL_ALERTA,
  ETIQUETA_TIPO_ALERTA,
} from '../../types/alertas'
import { fechaLegible, instanteLegible } from '../organizacion/formato'
import { DialogoDescartarAlerta, DialogoRevisarAlerta } from './DialogosAlerta'
import { describirCierre, TONO_ESTADO, TONO_NIVEL } from './reglas'
import { TablaCifras } from './TablaCifras'

/** Una alerta con sus cifras, su historial y sus acciones (RF-ALE-03, N-205). */
export function DetalleAlertaPage() {
  const { id = '' } = useParams()
  const detalle = useConsulta(`alerta:${id}`, (senal) => servicioAlertas.detalle(id, senal))
  const [accion, setAccion] = useState<'revisar' | 'descartar' | null>(null)
  const [mensaje, setMensaje] = useState<string | null>(null)
  const a = detalle.datos

  function hecho(texto: string) {
    setMensaje(texto)
    detalle.recargar()
  }

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-5">
      <Link
        to="/asistencia/alertas"
        className="inline-flex items-center gap-1 self-start text-sm font-medium text-primario hover:underline"
      >
        <ArrowLeft className="size-4" aria-hidden="true" />
        Alertas de asistencia
      </Link>

      {detalle.error ? <Aviso tipo="error">{detalle.error}</Aviso> : null}
      {!a && !detalle.error ? <Cargando texto="Cargando la alerta…" /> : null}
      {mensaje ? <Aviso tipo="exito">{mensaje}</Aviso> : null}

      {a ? (
        <>
          <div className="flex flex-col gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <Insignia tono={TONO_NIVEL[a.nivel]}>{ETIQUETA_NIVEL_ALERTA[a.nivel]}</Insignia>
              <Insignia tono={TONO_ESTADO[a.estado]}>{ETIQUETA_ESTADO_ALERTA[a.estado]}</Insignia>
              <span className="text-xs text-texto-suave">
                {fechaLegible(a.desde)} a {fechaLegible(a.hasta)}
              </span>
            </div>
            <h1 className="text-2xl font-semibold text-texto">{ETIQUETA_TIPO_ALERTA[a.tipo]}</h1>
            {a.estudiante ? (
              <p className="text-sm">
                <Link
                  to={`/estudiantes/${a.estudiante.id}`}
                  className="font-medium text-primario hover:underline"
                >
                  {a.estudiante.apellidos}, {a.estudiante.nombres}
                </Link>{' '}
                <span className="text-texto-suave">
                  · {a.estudiante.codigo} · {a.aula.nombre} · {a.anio.anio}
                </span>
              </p>
            ) : (
              <p className="text-sm font-medium text-texto">
                {a.aula.nombre} <span className="text-texto-suave">· {a.anio.anio}</span>
              </p>
            )}
          </div>

          <section
            aria-label="Explicación"
            className="flex flex-col gap-3 rounded-lg border border-borde bg-superficie p-4"
          >
            <p className="text-sm text-texto">{a.explicacion}</p>
            <TablaCifras alerta={a} />
            <p className="text-xs text-texto-suave">
              Es un aviso para revisar: no es un diagnóstico ni una sanción, no cambia la asistencia
              y la familia no lo ve.
            </p>
          </section>

          <section
            aria-label="Historial de la alerta"
            className="rounded-lg border border-borde bg-superficie p-4 text-sm"
          >
            <h2 className="mb-2 text-base font-semibold text-texto">Historial</h2>
            <ul className="flex flex-col gap-1 text-texto">
              <li>Detectada el {instanteLegible(a.detectada_en)}.</li>
              {a.actualizaciones > 0 ? (
                <li>
                  Actualizada {a.actualizaciones === 1 ? 'una vez' : `${a.actualizaciones} veces`};
                  la última el {instanteLegible(a.actualizada_en)}.
                </li>
              ) : null}
              {a.cerrada_en ? <li>{describirCierre(a)}.</li> : null}
            </ul>
          </section>

          {a.acciones?.revisar || a.acciones?.descartar ? (
            <div className="flex flex-wrap justify-end gap-2">
              {a.acciones.descartar ? (
                <Boton variante="secundario" onClick={() => setAccion('descartar')}>
                  Descartar
                </Boton>
              ) : null}
              {a.acciones.revisar ? (
                <Boton onClick={() => setAccion('revisar')}>Marcar revisada</Boton>
              ) : null}
            </div>
          ) : null}

          {accion === 'revisar' ? (
            <DialogoRevisarAlerta
              alerta={a}
              alCerrar={() => setAccion(null)}
              alCompletar={() => hecho('Alerta marcada como revisada.')}
            />
          ) : null}
          {accion === 'descartar' ? (
            <DialogoDescartarAlerta
              alerta={a}
              alCerrar={() => setAccion(null)}
              alCompletar={() => hecho('Alerta descartada.')}
            />
          ) : null}
        </>
      ) : null}
    </div>
  )
}
