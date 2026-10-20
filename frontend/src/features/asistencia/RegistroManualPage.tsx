import { ClipboardPen, Search } from 'lucide-react'
import { useEffect, useState, type FormEvent } from 'react'

import { Aviso } from '../../components/Aviso'
import { Boton } from '../../components/Boton'
import { Campo } from '../../components/Campo'
import { EstadoComandoAviso } from '../../components/EstadoComandoAviso'
import { Selector } from '../../components/Selector'
import { useComando } from '../../hooks/useComando'
import { useConsulta } from '../../hooks/useConsulta'
import {
  servicioAsistencia,
  type DatosIngresoManual,
  type DatosSalidaManual,
} from '../../services/asistencia'
import { servicioEstudiantes } from '../../services/estudiantes'
import type { Clasificacion, ResultadoAsistencia } from '../../types/asistencia'
import type { EstudianteResumen } from '../../types/estudiantes'
import { textoAula } from '../estudiantes/aula'
import { fechaLegible, hoyIso } from '../organizacion/formato'
import { describirResultado } from './escaneo'

type Tipo = 'INGRESO' | 'SALIDA'
type Entrada =
  { tipo: 'INGRESO'; datos: DatosIngresoManual } | { tipo: 'SALIDA'; datos: DatosSalidaManual }

/**
 * Registro manual de ingreso y salida (RF-ASI-04, RF-ASI-07). El auxiliar elige
 * siempre la clasificación del ingreso; la hora real es opcional y nunca se
 * inventa. La salida fuera de ventana exige motivo. ADMIN y AUXILIAR.
 */
export function RegistroManualPage() {
  const [texto, setTexto] = useState('')
  const [buscar, setBuscar] = useState('')
  const [elegido, setElegido] = useState<EstudianteResumen | null>(null)
  const [tipo, setTipo] = useState<Tipo>('INGRESO')
  const [fecha, setFecha] = useState(hoyIso())
  const [clasificacion, setClasificacion] = useState<Clasificacion | ''>('')
  const [hora, setHora] = useState('')
  const [motivoCodigo, setMotivoCodigo] = useState('')
  const [nota, setNota] = useState('')
  const [motivoSalida, setMotivoSalida] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [hecho, setHecho] = useState<ResultadoAsistencia | null>(null)

  useEffect(() => {
    const espera = window.setTimeout(() => setBuscar(texto.trim()), 350)
    return () => window.clearTimeout(espera)
  }, [texto])

  const resultados = useConsulta(`manual:${buscar}`, (senal) =>
    buscar.length >= 2
      ? servicioEstudiantes.buscar({ buscar, limite: 8, desplazamiento: 0 }, senal)
      : Promise.resolve(null),
  )
  const motivos = useConsulta('motivos-manuales', (senal) => servicioAsistencia.motivos(senal))

  const comando = useComando((operationId: string, entrada: Entrada) =>
    entrada.tipo === 'INGRESO'
      ? servicioAsistencia.ingresoManual(operationId, entrada.datos)
      : servicioAsistencia.salidaManual(operationId, entrada.datos),
  )

  function elegir(estudiante: EstudianteResumen) {
    setElegido(estudiante)
    setHecho(null)
    setError(null)
    comando.reiniciar()
  }

  async function enviar(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault()
    if (!elegido) {
      setError('Busca y elige al estudiante.')
      return
    }
    if (!fecha) {
      setError('Indica la fecha.')
      return
    }
    if (tipo === 'INGRESO' && !clasificacion) {
      setError('Elige la clasificación: puntual o tardanza.')
      return
    }
    setError(null)
    const entrada: Entrada =
      tipo === 'INGRESO'
        ? {
            tipo,
            datos: {
              estudiante_id: elegido.id,
              fecha,
              clasificacion: clasificacion as Clasificacion,
              hora_observada: hora || null,
              motivo_codigo: motivoCodigo || null,
              nota: nota.trim() || null,
            },
          }
        : {
            tipo,
            datos: {
              estudiante_id: elegido.id,
              fecha,
              hora_observada: hora || null,
              motivo: motivoSalida.trim() || null,
            },
          }
    const resultado = await comando.enviar(entrada)
    if (resultado) {
      setHecho(resultado)
      setClasificacion('')
      setHora('')
      setNota('')
      setMotivoSalida('')
      comando.reiniciar()
    }
  }

  return (
    <div className="mx-auto flex max-w-4xl flex-col gap-5">
      <div>
        <h1 className="flex items-center gap-2 text-2xl font-semibold text-texto">
          <ClipboardPen className="size-6" aria-hidden="true" />
          Registro manual
        </h1>
        <p className="mt-1 text-sm text-texto-suave">
          Para quien no trae carnet, falla el lector o se carga la contingencia en papel. Tú eliges
          la clasificación; si no conoces la hora real, déjala vacía.
        </p>
      </div>

      <section className="flex flex-col gap-3 rounded-lg border border-borde bg-superficie p-4">
        <Campo
          etiqueta="Estudiante"
          type="search"
          icono={Search}
          placeholder="Apellidos, nombres, ID o documento"
          value={texto}
          onChange={(e) => setTexto(e.target.value)}
        />
        {resultados.error ? <Aviso tipo="error">{resultados.error}</Aviso> : null}
        {resultados.datos && resultados.datos.filas.length > 0 ? (
          <ul className="divide-y divide-borde rounded-md border border-borde">
            {resultados.datos.filas.map((e) => (
              <li key={e.id}>
                <button
                  type="button"
                  onClick={() => elegir(e)}
                  aria-pressed={elegido?.id === e.id}
                  className={`flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-sm hover:bg-fondo ${
                    elegido?.id === e.id ? 'bg-primario-suave' : ''
                  }`}
                >
                  <span className="font-medium text-texto">
                    {e.apellidos}, {e.nombres}
                  </span>
                  <span className="text-xs text-texto-suave">
                    {e.codigo} · {textoAula(e)}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        ) : resultados.datos ? (
          <p className="text-sm text-texto-suave">Sin coincidencias.</p>
        ) : null}
      </section>

      {elegido ? (
        <form
          onSubmit={enviar}
          className="flex flex-col gap-4 rounded-lg border border-borde bg-superficie p-4"
          noValidate
        >
          <p className="text-sm">
            <span className="font-semibold text-texto">
              {elegido.apellidos}, {elegido.nombres}
            </span>{' '}
            <span className="text-texto-suave">
              · {elegido.codigo} · {textoAula(elegido)}
            </span>
          </p>
          <EstadoComandoAviso estado={comando.estado} />
          {error ? <Aviso tipo="error">{error}</Aviso> : null}
          <div className="grid gap-4 sm:grid-cols-3">
            <Selector
              etiqueta="Tipo"
              value={tipo}
              onChange={(e) => setTipo(e.target.value as Tipo)}
            >
              <option value="INGRESO">Ingreso</option>
              <option value="SALIDA">Salida</option>
            </Selector>
            <Campo
              etiqueta="Fecha"
              type="date"
              max={hoyIso()}
              value={fecha}
              onChange={(e) => setFecha(e.target.value)}
            />
            <Campo
              etiqueta="Hora real (si se conoce)"
              type="time"
              value={hora}
              onChange={(e) => setHora(e.target.value)}
              ayuda="Vacía = desconocida."
            />
          </div>
          {tipo === 'INGRESO' ? (
            <>
              <fieldset className="flex flex-col gap-2">
                <legend className="text-sm font-medium text-texto">Clasificación</legend>
                <div className="flex flex-wrap gap-2">
                  {(['PUNTUAL', 'TARDANZA'] as const).map((c) => (
                    <label
                      key={c}
                      className={`flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 text-sm ${
                        clasificacion === c ? 'border-primario bg-primario-suave' : 'border-borde'
                      }`}
                    >
                      <input
                        type="radio"
                        name="clasificacion"
                        value={c}
                        checked={clasificacion === c}
                        onChange={() => setClasificacion(c)}
                        className="accent-primario"
                      />
                      {c === 'PUNTUAL' ? 'Puntual' : 'Tardanza'}
                    </label>
                  ))}
                </div>
                <p className="text-xs text-texto-suave">Nada viene preseleccionado: decides tú.</p>
              </fieldset>
              <div className="grid gap-4 sm:grid-cols-2">
                <Selector
                  etiqueta="Motivo (opcional)"
                  value={motivoCodigo}
                  onChange={(e) => setMotivoCodigo(e.target.value)}
                >
                  <option value="">Sin motivo</option>
                  {(motivos.datos ?? []).map((m) => (
                    <option key={m.codigo} value={m.codigo}>
                      {m.nombre}
                    </option>
                  ))}
                </Selector>
                <Campo
                  etiqueta="Nota (opcional)"
                  value={nota}
                  onChange={(e) => setNota(e.target.value)}
                  maxLength={300}
                />
              </div>
            </>
          ) : (
            <Campo
              etiqueta="Motivo"
              value={motivoSalida}
              onChange={(e) => setMotivoSalida(e.target.value)}
              ayuda="Obligatorio si la salida es fuera de la ventana de salida regular."
              maxLength={500}
            />
          )}
          <div className="flex justify-end">
            <Boton type="submit" cargando={comando.ocupado}>
              {comando.pendiente
                ? 'Reintentar'
                : tipo === 'INGRESO'
                  ? 'Registrar ingreso'
                  : 'Registrar salida'}
            </Boton>
          </div>
        </form>
      ) : null}

      {hecho ? (
        <Aviso tipo="exito">
          {hecho.estudiante.apellidos}, {hecho.estudiante.nombres} · {fechaLegible(hecho.fecha)}:{' '}
          {describirResultado(hecho)}
        </Aviso>
      ) : null}
    </div>
  )
}
