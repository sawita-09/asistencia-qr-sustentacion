import { useState, type FormEvent } from 'react'

import { AreaTexto } from '../../components/AreaTexto'
import { Aviso } from '../../components/Aviso'
import { Boton } from '../../components/Boton'
import { Campo } from '../../components/Campo'
import { Dialogo } from '../../components/Dialogo'
import { EstadoComandoAviso } from '../../components/EstadoComandoAviso'
import { Selector } from '../../components/Selector'
import { useComando } from '../../hooks/useComando'
import { useConsulta } from '../../hooks/useConsulta'
import { plural } from '../../lib/plural'
import { servicioIncidencias } from '../../services/incidencias'
import type { CasoIncidencia, Incidencia, ResultadoIncidencia } from '../../types/incidencias'
import { hoyIso } from '../organizacion/formato'
import { horaActual, restarDias, validarCaso } from './reglas'

type Props = {
  /** Sin incidencia: nueva. Con incidencia: edición mientras está pendiente (N-91). */
  incidencia?: Incidencia
  alCerrar: () => void
  alCompletar: (resultado: ResultadoIncidencia) => void
}

/**
 * Reporte de una incidencia (RF-INC-01): estudiantes de una sola aula del
 * docente (N-84), fecha de hoy a 7 días atrás (N-85), curso y observación
 * (N-86) y destinatarios. Avisa de un posible duplicado sin impedirlo (N-92).
 * Se monta al abrirse: cada apertura empieza con un intento nuevo.
 */
export function DialogoIncidencia({ incidencia, alCerrar, alCompletar }: Props) {
  const hoy = hoyIso()
  const [aulaId, setAulaId] = useState(incidencia?.aula.id ?? '')
  const [fecha, setFecha] = useState(incidencia?.fecha ?? hoy)
  const [hora, setHora] = useState(incidencia?.hora.slice(0, 5) ?? horaActual())
  const [curso, setCurso] = useState(incidencia?.curso ?? '')
  const [observacion, setObservacion] = useState(incidencia?.observacion ?? '')
  const [elegidos, setElegidos] = useState<string[]>(
    incidencia?.estudiantes.map((e) => e.estudiante_id) ?? [],
  )
  const [paraTodos, setParaTodos] = useState(incidencia?.para_todos ?? true)
  const [destinatarios, setDestinatarios] = useState<string[]>(
    incidencia && !incidencia.para_todos ? incidencia.destinatarios.map((d) => d.id) : [],
  )
  const [error, setError] = useState<string | null>(null)

  // Solo las opciones de la fecha elegida: con las de la fecha anterior se podía enviar a
  // estudiantes que ya no figuran en el aula ese día (revisión del 12-12-2026).
  const opciones = useConsulta(
    `incidencia-opciones:${fecha}`,
    (senal) => (fecha ? servicioIncidencias.opciones(fecha, senal) : Promise.resolve(null)),
    { soloDeEstaClave: true },
  )
  const aula = opciones.datos?.aulas.find((a) => a.id === aulaId)
  const estudiantes = aula?.estudiantes ?? []
  // Al cambiar la fecha, los marcados que no están en la lista de ese día dejan de contar (no
  // se ven, no se cuentan ni se envían).
  const elegidosVigentes = elegidos.filter((id) => estudiantes.some((e) => e.estudiante_id === id))
  const clave = [...elegidosVigentes].sort().join(',')
  const duplicados = useConsulta(`incidencia-duplicados:${aulaId}|${fecha}|${clave}`, (senal) =>
    aulaId && fecha && elegidosVigentes.length > 0
      ? servicioIncidencias.duplicados(
          { aula_id: aulaId, fecha, estudiantes: elegidosVigentes, incidencia_id: incidencia?.id },
          senal,
        )
      : Promise.resolve(null),
  )
  const advertencias = duplicados.datos?.advertencias ?? []

  const comando = useComando((operationId: string, caso: CasoIncidencia) =>
    incidencia
      ? servicioIncidencias.editar(operationId, incidencia.id, caso)
      : servicioIncidencias.crear(operationId, aulaId, caso),
  )

  function cerrar() {
    if (comando.ocupado) return
    alCerrar()
  }

  function alternar(lista: string[], id: string): string[] {
    return lista.includes(id) ? lista.filter((x) => x !== id) : [...lista, id]
  }

  async function enviar(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault()
    const caso: CasoIncidencia = {
      estudiantes: elegidosVigentes,
      curso: curso.trim(),
      fecha,
      hora,
      observacion: observacion.trim(),
      para_todos: paraTodos,
      destinatarios: paraTodos ? null : destinatarios,
    }
    const problema = validarCaso(aulaId, caso, hoy)
    setError(problema)
    if (problema) return
    const resultado = await comando.enviar(caso)
    if (resultado !== null) {
      alCompletar(resultado)
      alCerrar()
    }
  }

  return (
    <Dialogo
      abierto
      titulo={incidencia ? 'Editar incidencia' : 'Reportar incidencia'}
      descripcion="Llega a los auxiliares que elijas. No cambia la asistencia ni se envía a las familias."
      alCerrar={cerrar}
      bloqueado={comando.ocupado}
    >
      <form onSubmit={enviar} className="flex flex-col gap-4" noValidate>
        <EstadoComandoAviso estado={comando.estado} />
        {opciones.error ? <Aviso tipo="error">{opciones.error}</Aviso> : null}

        <div className="grid gap-4 sm:grid-cols-3">
          <Campo
            etiqueta="Fecha de la situación"
            type="date"
            min={restarDias(hoy, 7)}
            max={hoy}
            value={fecha}
            onChange={(e) => setFecha(e.target.value)}
            ayuda="Hasta 7 días atrás."
          />
          <Campo
            etiqueta="Hora"
            type="time"
            value={hora}
            onChange={(e) => setHora(e.target.value)}
          />
          <Campo
            etiqueta="Curso"
            value={curso}
            onChange={(e) => setCurso(e.target.value)}
            maxLength={80}
            placeholder="Por ejemplo, Matemática"
          />
        </div>

        {incidencia ? (
          <p className="text-sm text-texto">
            Aula: <span className="font-medium">{incidencia.aula.nombre}</span>{' '}
            <span className="text-texto-suave">(no se puede cambiar)</span>
          </p>
        ) : (
          <Selector
            etiqueta="Aula"
            value={aulaId}
            onChange={(e) => {
              setAulaId(e.target.value)
              setElegidos([])
            }}
            ayuda={
              opciones.datos && opciones.datos.aulas.length === 0
                ? 'No tenías aulas asignadas en esa fecha.'
                : undefined
            }
          >
            <option value="">Elige un aula</option>
            {(opciones.datos?.aulas ?? []).map((a) => (
              <option key={a.id} value={a.id}>
                {a.nombre}
              </option>
            ))}
          </Selector>
        )}

        {aulaId ? (
          <fieldset className="flex flex-col gap-2">
            <legend className="text-sm font-medium text-texto">
              Estudiantes ({plural(elegidosVigentes.length, 'elegido', 'elegidos')})
            </legend>
            {opciones.datos && estudiantes.length === 0 ? (
              <p className="text-xs text-texto-suave">
                El aula no tiene estudiantes en esa fecha, o ya no la tenías asignada.
              </p>
            ) : null}
            {estudiantes.length > 0 ? (
              <ul className="max-h-48 overflow-y-auto rounded border border-borde p-2 text-sm">
                {estudiantes.map((e) => (
                  <li key={e.estudiante_id}>
                    <label className="flex items-center gap-2 py-0.5">
                      <input
                        type="checkbox"
                        checked={elegidosVigentes.includes(e.estudiante_id)}
                        onChange={() => setElegidos(alternar(elegidosVigentes, e.estudiante_id))}
                        className="accent-primario"
                      />
                      {e.apellidos}, {e.nombres}
                      <span className="text-xs text-texto-suave">{e.codigo}</span>
                    </label>
                  </li>
                ))}
              </ul>
            ) : null}
          </fieldset>
        ) : null}

        {advertencias.length > 0 ? (
          <Aviso tipo="aviso">
            <span className="font-medium">Posible duplicado.</span>{' '}
            {advertencias.map((a) => a.mensaje).join(' ')} Puedes registrarla igual.
          </Aviso>
        ) : null}

        <AreaTexto
          etiqueta="Observación"
          value={observacion}
          onChange={(e) => setObservacion(e.target.value)}
          maxLength={1000}
          rows={4}
          ayuda="Describe lo que pasó. Escribe solo lo necesario y evita datos sensibles que no hagan falta."
        />

        <fieldset className="flex flex-col gap-2">
          <legend className="text-sm font-medium text-texto">Destinatarios</legend>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="radio"
              name="destinatarios"
              checked={paraTodos}
              onChange={() => setParaTodos(true)}
              className="accent-primario"
            />
            Todos los auxiliares activos
          </label>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="radio"
              name="destinatarios"
              checked={!paraTodos}
              onChange={() => setParaTodos(false)}
              className="accent-primario"
            />
            Elegir auxiliares
          </label>
          {!paraTodos ? (
            <ul className="ml-6 flex flex-col gap-1 text-sm">
              {(opciones.datos?.auxiliares ?? []).map((a) => (
                <li key={a.id}>
                  <label className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={destinatarios.includes(a.id)}
                      onChange={() => setDestinatarios((l) => alternar(l, a.id))}
                      className="accent-primario"
                    />
                    {a.nombre}
                  </label>
                </li>
              ))}
            </ul>
          ) : null}
        </fieldset>

        {error ? (
          <p className="text-sm text-peligro" role="alert">
            {error}
          </p>
        ) : null}

        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Boton variante="secundario" onClick={cerrar} disabled={comando.ocupado}>
            Cancelar
          </Boton>
          <Boton type="submit" cargando={comando.ocupado}>
            {comando.pendiente ? 'Reintentar' : incidencia ? 'Guardar cambios' : 'Enviar reporte'}
          </Boton>
        </div>
      </form>
    </Dialogo>
  )
}
