import { useState, type FormEvent } from 'react'

import { Aviso } from '../../components/Aviso'
import { Boton } from '../../components/Boton'
import { Campo } from '../../components/Campo'
import { Cargando } from '../../components/Cargando'
import { Dialogo } from '../../components/Dialogo'
import { EstadoComandoAviso } from '../../components/EstadoComandoAviso'
import { Insignia } from '../../components/Insignia'
import { useComando } from '../../hooks/useComando'
import { useConsulta } from '../../hooks/useConsulta'
import { plural } from '../../lib/plural'
import { servicioCorrecciones, type DatosJustificacion } from '../../services/correcciones'
import {
  ETIQUETA_ALCANCE,
  RAZON_OMITIDA,
  type AlcanceJustificacion,
  type Justificacion,
  type ResultadoJustificacion,
} from '../../types/correcciones'
import type { EstudianteResumen } from '../../types/estudiantes'
import { textoAula } from '../estudiantes/aula'
import { DialogoMotivo } from '../organizacion/DialogoMotivo'
import { fechaLegible, hoyIso, instanteLegible } from '../organizacion/formato'
import { fechasDelRango, MAXIMO_FECHAS, resumenFechas } from './reglas'

/**
 * Justificaciones de un estudiante (RF-JUS-01/02): la lista, registrar y
 * anular. Lo usa la ficha del estudiante (N-178); la pantalla con buscador se retiró (W15).
 */
export function PanelJustificaciones({
  estudiante,
  enFicha = false,
  alCambiar,
}: {
  estudiante: EstudianteResumen
  /** En la ficha, el título es «Justificaciones» (el nombre ya está arriba). */
  enFicha?: boolean
  alCambiar?: () => void
}) {
  const [registrando, setRegistrando] = useState(false)
  const [anulando, setAnulando] = useState<Justificacion | null>(null)
  const [mensaje, setMensaje] = useState<{ texto: string; omitidas: string | null } | null>(null)

  const lista = useConsulta(`justificaciones:${estudiante.id}`, (senal) =>
    servicioCorrecciones.justificaciones(estudiante.id, senal),
  )

  function registrada(resultado: ResultadoJustificacion) {
    const { justificacion, omitidas } = resultado
    setMensaje({
      texto: `Justificación registrada para ${plural(justificacion.fechas.length, 'día', 'días')} de clases.`,
      omitidas:
        omitidas.length > 0
          ? `No se incluyeron: ${omitidas.map((o) => `${fechaLegible(o.fecha)} (${RAZON_OMITIDA[o.razon]})`).join(', ')}.`
          : null,
    })
    lista.recargar()
    alCambiar?.()
  }

  return (
    <section
      aria-label="Justificaciones"
      className="flex flex-col gap-4 rounded-lg border border-borde bg-superficie p-4"
    >
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        {enFicha ? (
          <h2 className="text-base font-semibold text-texto">Justificaciones</h2>
        ) : (
          <p className="text-sm">
            <span className="font-semibold text-texto">
              {estudiante.apellidos}, {estudiante.nombres}
            </span>{' '}
            <span className="text-texto-suave">
              · {estudiante.codigo} · {textoAula(estudiante)}
            </span>
          </p>
        )}
        <Boton onClick={() => setRegistrando(true)}>Registrar justificación</Boton>
      </div>
      {mensaje ? (
        <Aviso tipo="exito">
          {mensaje.texto}
          {mensaje.omitidas ? <span className="block">{mensaje.omitidas}</span> : null}
        </Aviso>
      ) : null}
      {lista.error ? <Aviso tipo="error">{lista.error}</Aviso> : null}
      {lista.cargando && !lista.datos ? <Cargando texto="Cargando justificaciones…" /> : null}
      {lista.datos && lista.datos.length === 0 ? (
        <p className="text-sm text-texto-suave">Este estudiante no tiene justificaciones.</p>
      ) : null}
      {lista.datos && lista.datos.length > 0 ? (
        <ul className="divide-y divide-borde">
          {lista.datos.map((j) => (
            <li
              key={j.id}
              className="flex flex-col gap-2 py-3 text-sm sm:flex-row sm:items-start sm:justify-between"
            >
              <div className="flex flex-col gap-1">
                <div className="flex flex-wrap items-center gap-2">
                  <Insignia tono="primario">{ETIQUETA_ALCANCE[j.alcance]}</Insignia>
                  {j.estado === 'ANULADA' ? <Insignia tono="peligro">Anulada</Insignia> : null}
                  <span className="text-texto">{resumenFechas(j.fechas, fechaLegible)}</span>
                </div>
                <span className="text-xs text-texto-suave">
                  Ref.: {j.referencia} · registrada {instanteLegible(j.creada_en)}
                  {j.creada_por ? ` por ${j.creada_por}` : ''}
                </span>
                {j.anulada_en ? (
                  <span className="text-xs text-texto-suave">
                    Anulada el {instanteLegible(j.anulada_en)}: {j.motivo_anulacion}
                  </span>
                ) : null}
              </div>
              {j.estado === 'ACTIVA' ? (
                <Boton variante="secundario" onClick={() => setAnulando(j)}>
                  Anular
                </Boton>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}

      <DialogoJustificar
        estudiante={estudiante}
        abierto={registrando}
        alCerrar={() => setRegistrando(false)}
        alCompletar={registrada}
      />
      {anulando ? (
        <DialogoMotivo
          abierto
          titulo="Anular la justificación"
          descripcion={`${ETIQUETA_ALCANCE[anulando.alcance]} · ${resumenFechas(anulando.fechas, fechaLegible)}. Las J y U que produjo vuelven a F y T.`}
          textoBoton="Anular justificación"
          peligro
          ejecutar={(operationId, motivo) =>
            servicioCorrecciones.anularJustificacion(operationId, anulando.id, motivo)
          }
          alCerrar={() => setAnulando(null)}
          alCompletar={() => {
            setMensaje({ texto: 'Justificación anulada.', omitidas: null })
            lista.recargar()
          }}
        />
      ) : null}
    </section>
  )
}

export function DialogoJustificar({
  estudiante,
  fechaInicial,
  abierto,
  alCerrar,
  alCompletar,
}: {
  estudiante: Pick<EstudianteResumen, 'id' | 'apellidos' | 'nombres'>
  /** Fecha con la que abre (por ejemplo, la del registro manual); por defecto, hoy. */
  fechaInicial?: string
  abierto: boolean
  alCerrar: () => void
  alCompletar: (resultado: ResultadoJustificacion) => void
}) {
  const [alcance, setAlcance] = useState<AlcanceJustificacion | ''>('')
  const [desde, setDesde] = useState(fechaInicial ?? hoyIso())
  const [hasta, setHasta] = useState(fechaInicial ?? hoyIso())
  const [referencia, setReferencia] = useState('')
  const [error, setError] = useState<string | null>(null)
  const comando = useComando((operationId: string, datos: DatosJustificacion) =>
    servicioCorrecciones.justificar(operationId, datos),
  )

  function cerrar() {
    if (comando.ocupado) return
    setAlcance('')
    setDesde(fechaInicial ?? hoyIso())
    setHasta(fechaInicial ?? hoyIso())
    setReferencia('')
    setError(null)
    comando.reiniciar()
    alCerrar()
  }

  async function enviar(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault()
    const fechas = fechasDelRango(desde, hasta)
    if (!alcance) return setError('Elige qué justifica: falta, tardanza o ambas.')
    if (fechas.length === 0) return setError('Revisa las fechas: «hasta» no puede ser anterior.')
    if (fechas.length > MAXIMO_FECHAS)
      return setError(`Una justificación cubre como máximo ${MAXIMO_FECHAS} días.`)
    if (referencia.trim().length < 3)
      return setError('Indica la referencia (al menos 3 caracteres).')
    setError(null)
    const resultado = await comando.enviar({
      estudiante_id: estudiante.id,
      fechas,
      alcance,
      referencia: referencia.trim(),
    })
    if (resultado) {
      alCompletar(resultado)
      cerrar()
    }
  }

  return (
    <Dialogo
      abierto={abierto}
      titulo="Registrar justificación"
      descripcion={`${estudiante.apellidos}, ${estudiante.nombres}. Solo justificaciones ya aprobadas por el procedimiento de la institución; se pueden registrar por adelantado.`}
      alCerrar={cerrar}
      bloqueado={comando.ocupado}
    >
      <form onSubmit={enviar} className="flex flex-col gap-4" noValidate>
        <EstadoComandoAviso estado={comando.estado} />
        {error ? <Aviso tipo="error">{error}</Aviso> : null}
        <fieldset className="flex flex-col gap-2">
          <legend className="text-sm font-medium text-texto">Justifica</legend>
          <div className="flex flex-wrap gap-2">
            {(['FALTA', 'TARDANZA', 'AMBAS'] as const).map((a) => (
              <label
                key={a}
                className={`flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 text-sm ${
                  alcance === a ? 'border-primario bg-primario-suave' : 'border-borde'
                }`}
              >
                <input
                  type="radio"
                  name="alcance-justificacion"
                  value={a}
                  checked={alcance === a}
                  onChange={() => setAlcance(a)}
                  className="accent-primario"
                />
                {ETIQUETA_ALCANCE[a]}
              </label>
            ))}
          </div>
        </fieldset>
        <div className="grid gap-4 sm:grid-cols-2">
          <Campo
            etiqueta="Desde"
            type="date"
            value={desde}
            onChange={(e) => {
              setDesde(e.target.value)
              if (e.target.value > hasta) setHasta(e.target.value)
            }}
          />
          <Campo
            etiqueta="Hasta"
            type="date"
            min={desde}
            value={hasta}
            onChange={(e) => setHasta(e.target.value)}
            ayuda="Los días sin clases del rango se omiten solos."
          />
        </div>
        <Campo
          etiqueta="Referencia"
          placeholder="N.º de oficio, constancia o certificado"
          value={referencia}
          onChange={(e) => setReferencia(e.target.value)}
          maxLength={200}
        />
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Boton variante="secundario" onClick={cerrar} disabled={comando.ocupado}>
            Cancelar
          </Boton>
          <Boton type="submit" cargando={comando.ocupado}>
            {comando.pendiente ? 'Reintentar' : 'Registrar'}
          </Boton>
        </div>
      </form>
    </Dialogo>
  )
}
