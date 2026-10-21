import { Ban } from 'lucide-react'
import { useState, type FormEvent } from 'react'

import { tieneAlgunRol, useCuenta } from '../../auth/contexto'
import { AreaTexto } from '../../components/AreaTexto'
import { Aviso } from '../../components/Aviso'
import { Boton } from '../../components/Boton'
import { Campo } from '../../components/Campo'
import { Cargando } from '../../components/Cargando'
import { Dialogo } from '../../components/Dialogo'
import { EstadoComandoAviso } from '../../components/EstadoComandoAviso'
import { Insignia } from '../../components/Insignia'
import { useComando } from '../../hooks/useComando'
import { useConsulta } from '../../hooks/useConsulta'
import { servicioCorrecciones, type DatosSuspension } from '../../services/correcciones'
import type { ResultadoSuspension, Suspension } from '../../types/correcciones'
import type { EstudianteResumen } from '../../types/estudiantes'
import { textoAula } from '../estudiantes/aula'
import { BuscadorEstudiante } from '../estudiantes/BuscadorEstudiante'
import { DialogoMotivo } from '../organizacion/DialogoMotivo'
import { fechaLegible, hoyIso, instanteLegible } from '../organizacion/formato'
import { estadoSuspension, ETIQUETA_SUSPENSION, type EstadoSuspension } from './reglas'

const TONO: Record<EstadoSuspension, 'peligro' | 'aviso' | 'neutro'> = {
  VIGENTE: 'peligro',
  PROGRAMADA: 'aviso',
  TERMINADA: 'neutro',
  LEVANTADA: 'neutro',
  ANULADA: 'neutro',
}

type Accion = { tipo: 'levantar' | 'excepcion'; suspension: Suspension } | null

/**
 * Suspensiones individuales (Base §6.7). El auxiliar y el administrador las
 * registran; solo el administrador las levanta o autoriza fechas de excepción
 * (RF-SUS-04, N-24). Mientras rige, el ingreso del estudiante se rechaza.
 */
export function SuspensionesPage() {
  const esAdmin = tieneAlgunRol(useCuenta().roles, ['ADMIN'])
  const [elegido, setElegido] = useState<EstudianteResumen | null>(null)
  const [registrando, setRegistrando] = useState(false)
  const [accion, setAccion] = useState<Accion>(null)
  const [fechaAccion, setFechaAccion] = useState(hoyIso())
  const [mensaje, setMensaje] = useState<{ texto: string; caso: boolean } | null>(null)
  const hoy = hoyIso()

  const lista = useConsulta(`suspensiones:${elegido?.id ?? ''}`, (senal) =>
    elegido ? servicioCorrecciones.suspensiones(elegido.id, senal) : Promise.resolve(null),
  )

  function completar(texto: string, resultado?: ResultadoSuspension) {
    setMensaje({ texto, caso: Boolean(resultado?.caso_revision_id) })
    lista.recargar()
  }

  function abrir(tipo: 'levantar' | 'excepcion', suspension: Suspension) {
    const inicial = hoy < suspension.desde ? suspension.desde : hoy
    setFechaAccion(inicial > suspension.hasta ? suspension.hasta : inicial)
    setAccion({ tipo, suspension })
  }

  return (
    <div className="mx-auto flex max-w-4xl flex-col gap-5">
      <div>
        <h1 className="flex items-center gap-2 text-2xl font-semibold text-texto">
          <Ban className="size-6" aria-hidden="true" />
          Suspensiones
        </h1>
        <p className="mt-1 text-sm text-texto-suave">
          Suspensiones autorizadas por la institución. Mientras rigen, el escáner y el registro
          manual rechazan el ingreso. Los días siguen contando: sin justificación, falta.
        </p>
      </div>

      <BuscadorEstudiante
        elegido={elegido}
        alElegir={(e) => {
          setElegido(e)
          setMensaje(null)
        }}
      />

      {elegido ? (
        <section className="flex flex-col gap-4 rounded-lg border border-borde bg-superficie p-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-sm">
              <span className="font-semibold text-texto">
                {elegido.apellidos}, {elegido.nombres}
              </span>{' '}
              <span className="text-texto-suave">
                · {elegido.codigo} · {textoAula(elegido)}
              </span>
            </p>
            <Boton onClick={() => setRegistrando(true)}>Registrar suspensión</Boton>
          </div>
          {mensaje ? (
            <Aviso tipo="exito">
              {mensaje.texto}
              {mensaje.caso ? (
                <span className="block">
                  Ya había asistencia registrada en esas fechas: no se cambió y se abrió un caso en
                  revisión.
                </span>
              ) : null}
            </Aviso>
          ) : null}
          {lista.error ? <Aviso tipo="error">{lista.error}</Aviso> : null}
          {lista.cargando && !lista.datos ? <Cargando texto="Cargando suspensiones…" /> : null}
          {lista.datos && lista.datos.length === 0 ? (
            <p className="text-sm text-texto-suave">Este estudiante no tiene suspensiones.</p>
          ) : null}
          {lista.datos && lista.datos.length > 0 ? (
            <ul className="divide-y divide-borde">
              {lista.datos.map((s) => {
                const estado = estadoSuspension(s, hoy)
                const accionable = esAdmin && !s.levantada_desde && s.hasta >= hoy
                return (
                  <li
                    key={s.id}
                    className="flex flex-col gap-2 py-3 text-sm sm:flex-row sm:items-start sm:justify-between"
                  >
                    <div className="flex flex-col gap-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <Insignia tono={TONO[estado]}>{ETIQUETA_SUSPENSION[estado]}</Insignia>
                        <span className="text-texto">
                          Del {fechaLegible(s.desde)} al {fechaLegible(s.hasta)}
                        </span>
                      </div>
                      <span className="text-xs text-texto-suave">
                        Ref.: {s.referencia} · {s.motivo} · registrada{' '}
                        {instanteLegible(s.creada_en)}
                        {s.creada_por ? ` por ${s.creada_por}` : ''}
                      </span>
                      {s.levantada_desde && estado !== 'ANULADA' ? (
                        <span className="text-xs text-texto-suave">
                          Levantada desde el {fechaLegible(s.levantada_desde)}:{' '}
                          {s.motivo_levantamiento}
                        </span>
                      ) : null}
                      {estado === 'ANULADA' ? (
                        <span className="text-xs text-texto-suave">{s.motivo_levantamiento}</span>
                      ) : null}
                      {s.excepciones.length > 0 ? (
                        <span className="text-xs text-texto-suave">
                          Puede ingresar:{' '}
                          {s.excepciones
                            .map((x) => `${fechaLegible(x.fecha)} (${x.motivo})`)
                            .join(', ')}
                        </span>
                      ) : null}
                    </div>
                    {accionable ? (
                      <div className="flex flex-col gap-2 sm:flex-row">
                        <Boton variante="secundario" onClick={() => abrir('excepcion', s)}>
                          Autorizar excepción
                        </Boton>
                        <Boton variante="secundario" onClick={() => abrir('levantar', s)}>
                          Levantar
                        </Boton>
                      </div>
                    ) : null}
                  </li>
                )
              })}
            </ul>
          ) : null}

          <DialogoSuspender
            estudiante={elegido}
            abierto={registrando}
            alCerrar={() => setRegistrando(false)}
            alCompletar={(r) => completar('Suspensión registrada.', r)}
          />
          {accion ? (
            <DialogoMotivo
              abierto
              titulo={
                accion.tipo === 'levantar' ? 'Levantar la suspensión' : 'Autorizar una excepción'
              }
              descripcion={
                accion.tipo === 'levantar'
                  ? 'La suspensión deja de regir desde la fecha indicada. Si es la fecha de inicio, queda sin efecto.'
                  : 'Ese día el estudiante sí podrá ingresar (por ejemplo, para rendir un examen).'
              }
              textoBoton={accion.tipo === 'levantar' ? 'Levantar' : 'Autorizar'}
              validar={() =>
                fechaAccion < accion.suspension.desde || fechaAccion > accion.suspension.hasta
                  ? 'La fecha debe estar dentro de la suspensión.'
                  : null
              }
              ejecutar={(operationId, motivo) =>
                accion.tipo === 'levantar'
                  ? servicioCorrecciones.levantarSuspension(
                      operationId,
                      accion.suspension.id,
                      fechaAccion,
                      motivo,
                    )
                  : servicioCorrecciones.autorizarExcepcion(
                      operationId,
                      accion.suspension.id,
                      fechaAccion,
                      motivo,
                    )
              }
              alCerrar={() => setAccion(null)}
              alCompletar={() =>
                completar(
                  accion.tipo === 'levantar' ? 'Suspensión levantada.' : 'Excepción autorizada.',
                )
              }
            >
              <Campo
                etiqueta={accion.tipo === 'levantar' ? 'Deja de regir desde' : 'Fecha'}
                type="date"
                min={accion.suspension.desde}
                max={accion.suspension.hasta}
                value={fechaAccion}
                onChange={(e) => setFechaAccion(e.target.value)}
              />
            </DialogoMotivo>
          ) : null}
        </section>
      ) : null}
    </div>
  )
}

function DialogoSuspender({
  estudiante,
  abierto,
  alCerrar,
  alCompletar,
}: {
  estudiante: EstudianteResumen
  abierto: boolean
  alCerrar: () => void
  alCompletar: (resultado: ResultadoSuspension) => void
}) {
  const [desde, setDesde] = useState(hoyIso())
  const [hasta, setHasta] = useState(hoyIso())
  const [referencia, setReferencia] = useState('')
  const [motivo, setMotivo] = useState('')
  const [error, setError] = useState<string | null>(null)
  const comando = useComando((operationId: string, datos: DatosSuspension) =>
    servicioCorrecciones.suspender(operationId, datos),
  )

  function cerrar() {
    if (comando.ocupado) return
    setDesde(hoyIso())
    setHasta(hoyIso())
    setReferencia('')
    setMotivo('')
    setError(null)
    comando.reiniciar()
    alCerrar()
  }

  async function enviar(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault()
    if (!desde || !hasta || hasta < desde)
      return setError('Revisa las fechas: el fin no puede ser anterior al inicio.')
    if (referencia.trim().length < 3)
      return setError('Indica la referencia (al menos 3 caracteres).')
    if (motivo.trim().length < 3) return setError('Indica el motivo (al menos 3 caracteres).')
    setError(null)
    const resultado = await comando.enviar({
      estudiante_id: estudiante.id,
      desde,
      hasta,
      referencia: referencia.trim(),
      motivo: motivo.trim(),
    })
    if (resultado) {
      alCompletar(resultado)
      cerrar()
    }
  }

  return (
    <Dialogo
      abierto={abierto}
      titulo="Registrar suspensión"
      descripcion={`${estudiante.apellidos}, ${estudiante.nombres}. Solo suspensiones ya autorizadas por la institución. No es un día sin clases: los días cuentan.`}
      alCerrar={cerrar}
      bloqueado={comando.ocupado}
    >
      <form onSubmit={enviar} className="flex flex-col gap-4" noValidate>
        <EstadoComandoAviso estado={comando.estado} />
        {error ? <Aviso tipo="error">{error}</Aviso> : null}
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
          />
        </div>
        <Campo
          etiqueta="Referencia"
          placeholder="N.º de resolución o acta"
          value={referencia}
          onChange={(e) => setReferencia(e.target.value)}
          maxLength={200}
        />
        <AreaTexto
          etiqueta="Motivo"
          ayuda="Queda registrado en la auditoría."
          value={motivo}
          onChange={(e) => setMotivo(e.target.value)}
          maxLength={500}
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
