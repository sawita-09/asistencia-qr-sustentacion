import { ArrowLeft } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { Link, useParams } from 'react-router'

import { Aviso } from '../../components/Aviso'
import { Boton } from '../../components/Boton'
import { Cargando } from '../../components/Cargando'
import { Insignia } from '../../components/Insignia'
import { Selector } from '../../components/Selector'
import { useConsulta } from '../../hooks/useConsulta'
import { servicioIncidencias } from '../../services/incidencias'
import { ETIQUETA_ESTADO_INCIDENCIA, type DetalleIncidencia } from '../../types/incidencias'
import { DialogoMotivo } from '../organizacion/DialogoMotivo'
import { fechaLegible, instanteLegible } from '../organizacion/formato'
import { DialogoIncidencia } from './DialogoIncidencia'
import { describirEvento, TONO_ESTADO } from './reglas'

type Accion = 'editar' | 'cancelar' | 'nota' | 'asumir' | 'reasignar' | 'resolver'

/** Una incidencia con sus datos, sus acciones y su historial (RF-INC-02, RF-INC-03). */
export function DetalleIncidenciaPage() {
  const { id = '' } = useParams()
  const detalle = useConsulta(`incidencia:${id}`, (senal) => servicioIncidencias.detalle(id, senal))
  const [accion, setAccion] = useState<Accion | null>(null)
  const [mensaje, setMensaje] = useState<string | null>(null)
  const i = detalle.datos

  function hecho(texto: string) {
    setMensaje(texto)
    detalle.recargar()
  }

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-5">
      <Link
        to="/incidencias"
        className="inline-flex items-center gap-1 self-start text-sm font-medium text-primario hover:underline"
      >
        <ArrowLeft className="size-4" aria-hidden="true" />
        Incidencias
      </Link>

      {detalle.error ? <Aviso tipo="error">{detalle.error}</Aviso> : null}
      {!i && !detalle.error ? <Cargando texto="Cargando la incidencia…" /> : null}
      {mensaje ? <Aviso tipo="exito">{mensaje}</Aviso> : null}

      {i ? (
        <>
          <div className="flex flex-col gap-1">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-2xl font-semibold text-texto">
                {i.aula.nombre} · {i.curso}
              </h1>
              <Insignia tono={TONO_ESTADO[i.estado]}>
                {ETIQUETA_ESTADO_INCIDENCIA[i.estado]}
              </Insignia>
            </div>
            <p className="text-sm text-texto-suave">
              {fechaLegible(i.fecha)}, {i.hora.slice(0, 5)} · Reporta {i.autor.nombre ?? '—'}
            </p>
          </div>

          <Acciones detalle={i} elegir={setAccion} />

          <section className="flex flex-col gap-3 rounded-lg border border-borde bg-superficie p-4 text-sm">
            <Dato titulo="Estudiantes">
              <ul className="flex flex-col gap-0.5">
                {i.estudiantes.map((e) => (
                  <li key={e.estudiante_id}>
                    {e.apellidos}, {e.nombres}{' '}
                    <span className="text-xs text-texto-suave">{e.codigo}</span>
                  </li>
                ))}
              </ul>
            </Dato>
            <Dato titulo="Observación">
              <p className="whitespace-pre-line">{i.observacion}</p>
            </Dato>
            <Dato titulo="Destinatarios">
              {i.para_todos ? 'Todos los auxiliares activos al reportarla: ' : null}
              {i.destinatarios.map((d) => d.nombre ?? '—').join(', ')}
            </Dato>
            {i.responsable ? <Dato titulo="Responsable">{i.responsable.nombre}</Dato> : null}
            {i.resultado ? (
              <Dato titulo="Resultado">
                <p className="whitespace-pre-line">{i.resultado}</p>
              </Dato>
            ) : null}
            {i.motivo_cancelacion ? (
              <Dato titulo="Motivo de la cancelación">{i.motivo_cancelacion}</Dato>
            ) : null}
          </section>

          <section aria-labelledby="titulo-historial" className="flex flex-col gap-2">
            <h2 id="titulo-historial" className="text-lg font-semibold text-texto">
              Historial
            </h2>
            <ol className="flex flex-col gap-2 border-l-2 border-borde pl-4 text-sm">
              {i.historial.map((e, n) => (
                <li key={`${e.creado_en}-${n}`}>
                  <p className="text-texto">{describirEvento(e)}</p>
                  {e.texto ? (
                    <p className="whitespace-pre-line text-texto-suave">{e.texto}</p>
                  ) : null}
                  <p className="text-xs text-texto-suave">{instanteLegible(e.creado_en)}</p>
                </li>
              ))}
            </ol>
          </section>

          <Dialogos detalle={i} accion={accion} cerrar={() => setAccion(null)} hecho={hecho} />
        </>
      ) : null}
    </div>
  )
}

function Dato({ titulo, children }: { titulo: string; children: ReactNode }) {
  return (
    <div>
      <p className="text-xs font-semibold tracking-wide text-texto-suave uppercase">{titulo}</p>
      <div className="text-texto">{children}</div>
    </div>
  )
}

function Acciones({
  detalle,
  elegir,
}: {
  detalle: DetalleIncidencia
  elegir: (accion: Accion) => void
}) {
  const a = detalle.acciones
  if (!a || !Object.values(a).some(Boolean)) return null
  return (
    <div className="flex flex-wrap gap-2">
      {a.asumir ? <Boton onClick={() => elegir('asumir')}>Asumir</Boton> : null}
      {a.resolver ? <Boton onClick={() => elegir('resolver')}>Resolver</Boton> : null}
      {a.reasignar ? (
        <Boton variante="secundario" onClick={() => elegir('reasignar')}>
          Reasignar
        </Boton>
      ) : null}
      {a.editar ? (
        <Boton variante="secundario" onClick={() => elegir('editar')}>
          Editar
        </Boton>
      ) : null}
      {a.anadir_nota ? (
        <Boton variante="secundario" onClick={() => elegir('nota')}>
          Añadir información
        </Boton>
      ) : null}
      {a.cancelar ? (
        <Boton variante="peligro" onClick={() => elegir('cancelar')}>
          Cancelar incidencia
        </Boton>
      ) : null}
    </div>
  )
}

function Dialogos({
  detalle,
  accion,
  cerrar,
  hecho,
}: {
  detalle: DetalleIncidencia
  accion: Accion | null
  cerrar: () => void
  hecho: (texto: string) => void
}) {
  const [cuentaId, setCuentaId] = useState('')
  const auxiliares = (detalle.auxiliares ?? []).filter((a) => a.id !== detalle.responsable?.id)

  if (accion === 'editar') {
    return (
      <DialogoIncidencia
        incidencia={detalle}
        alCerrar={cerrar}
        alCompletar={() => hecho('Cambios guardados.')}
      />
    )
  }
  if (accion === 'asumir') {
    return (
      <DialogoMotivo
        abierto
        titulo="Asumir la incidencia"
        descripcion="Pasarás a ser el único responsable de atenderla y resolverla."
        textoBoton="Asumir"
        requiereMotivo={false}
        ejecutar={(op) => servicioIncidencias.asumir(op, detalle.id)}
        alCerrar={cerrar}
        alCompletar={() => hecho('Asumiste la incidencia.')}
      />
    )
  }
  if (accion === 'resolver') {
    return (
      <DialogoMotivo
        abierto
        titulo="Resolver la incidencia"
        descripcion="Cuenta qué se hizo. Una incidencia resuelta ya no se puede cambiar."
        textoBoton="Resolver"
        etiquetaMotivo="Resultado"
        largoMaximo={1000}
        ejecutar={(op, resultado) => servicioIncidencias.resolver(op, detalle.id, resultado)}
        alCerrar={cerrar}
        alCompletar={() => hecho('Incidencia resuelta.')}
      />
    )
  }
  if (accion === 'reasignar') {
    return (
      <DialogoMotivo
        abierto
        titulo="Reasignar la incidencia"
        descripcion="El auxiliar elegido pasa a ser el responsable."
        textoBoton="Reasignar"
        validar={() => (cuentaId ? null : 'Elige el auxiliar.')}
        ejecutar={(op, motivo) => servicioIncidencias.reasignar(op, detalle.id, cuentaId, motivo)}
        alCerrar={() => {
          setCuentaId('')
          cerrar()
        }}
        alCompletar={() => hecho('Incidencia reasignada.')}
      >
        <Selector
          etiqueta="Auxiliar"
          value={cuentaId}
          onChange={(e) => setCuentaId(e.target.value)}
        >
          <option value="">Elige un auxiliar</option>
          {auxiliares.map((a) => (
            <option key={a.id} value={a.id}>
              {a.nombre}
            </option>
          ))}
        </Selector>
      </DialogoMotivo>
    )
  }
  if (accion === 'nota') {
    return (
      <DialogoMotivo
        abierto
        titulo="Añadir información"
        descripcion="Se suma al historial; el caso sigue en atención."
        textoBoton="Añadir"
        etiquetaMotivo="Información"
        largoMaximo={1000}
        ejecutar={(op, texto) => servicioIncidencias.anadirNota(op, detalle.id, texto)}
        alCerrar={cerrar}
        alCompletar={() => hecho('Información añadida.')}
      />
    )
  }
  if (accion === 'cancelar') {
    return (
      <DialogoMotivo
        abierto
        peligro
        titulo="Cancelar la incidencia"
        descripcion="Los auxiliares ya no la atenderán. No se puede deshacer."
        textoBoton="Cancelar incidencia"
        ejecutar={(op, motivo) => servicioIncidencias.cancelar(op, detalle.id, motivo)}
        alCerrar={cerrar}
        alCompletar={() => hecho('Incidencia cancelada.')}
      />
    )
  }
  return null
}
