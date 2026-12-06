import { ArrowLeft, Search } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link } from 'react-router'

import { Aviso } from '../../components/Aviso'
import { Boton } from '../../components/Boton'
import { Campo } from '../../components/Campo'
import { Cargando } from '../../components/Cargando'
import { Selector } from '../../components/Selector'
import { useConsulta } from '../../hooks/useConsulta'
import { servicioEstudiantes } from '../../services/estudiantes'
import type {
  EstudianteSinAsignacion,
  ResultadoEstudiante,
  SituacionSinAsignacion,
} from '../../types/estudiantes'
import { fechaLegible } from '../organizacion/formato'
import { useAnioElegido } from '../organizacion/useAnioElegido'
import { DialogoIncorporar } from './DialogosFicha'
import { ETIQUETA_SITUACION, textoSituacion, textoUltimaAula } from './sinAsignacion'

const POR_PAGINA = 20

/**
 * Estudiantes sin asignación vigente en un año y una fecha (RF-EST-10, N-36) y
 * preparación del año nuevo sin promoción automática (RF-EST-09, N-37): desde aquí
 * se incorpora a cada estudiante en un aula. Solo ADMIN y AUXILIAR.
 */
export function SinAsignacionPage() {
  const anios = useAnioElegido()
  const anio = anios.elegido
  const [texto, setTexto] = useState('')
  const [buscar, setBuscar] = useState('')
  const [fecha, setFecha] = useState('')
  const [situacion, setSituacion] = useState('')
  const [grado, setGrado] = useState('')
  const [pagina, setPagina] = useState(0)
  const [incorporando, setIncorporando] = useState<EstudianteSinAsignacion | null>(null)
  const [incorporado, setIncorporado] = useState<ResultadoEstudiante | null>(null)

  useEffect(() => {
    const espera = window.setTimeout(() => {
      setBuscar(texto.trim())
      setPagina(0)
    }, 350)
    return () => window.clearTimeout(espera)
  }, [texto])

  const filtros = anio
    ? {
        anio_id: anio.id,
        fecha: fecha || undefined,
        buscar: buscar || undefined,
        situacion: (situacion || undefined) as SituacionSinAsignacion | undefined,
        grado: grado ? Number(grado) : undefined,
        limite: POR_PAGINA,
        desplazamiento: pagina * POR_PAGINA,
      }
    : null
  // Sin año elegido todavía (cargando o ninguno registrado) no se consulta.
  const consulta = useConsulta(filtros ? JSON.stringify(filtros) : 'sin-anio', (senal) =>
    filtros ? servicioEstudiantes.sinAsignacion(filtros, senal) : Promise.resolve(null),
  )
  const datos = consulta.datos
  const desde = datos && datos.total > 0 ? datos.desplazamiento + 1 : 0
  const hasta = datos ? datos.desplazamiento + datos.filas.length : 0

  return (
    <div className="mx-auto flex max-w-pagina flex-col gap-5">
      <div>
        <Link
          to="/estudiantes"
          className="inline-flex items-center gap-1 text-sm text-primario hover:underline"
        >
          <ArrowLeft className="size-4" aria-hidden="true" />
          Estudiantes
        </Link>
        <h1 className="mt-2 text-2xl font-semibold text-texto">Estudiantes sin aula</h1>
        <p className="mt-1 text-sm text-texto-suave">
          Quienes no tienen aula en la fecha elegida del año: del año anterior todavía no asignados,
          con la asignación terminada o sin ninguna aula registrada. No hay promoción automática:
          para preparar el año nuevo, importa sus nóminas o incorpora aquí a cada estudiante.
        </p>
      </div>

      {incorporado ? (
        <div className="flex flex-col gap-2">
          <Aviso tipo="exito">
            Se incorporó a {incorporado.estudiante.nombres} {incorporado.estudiante.apellidos}.
          </Aviso>
          {incorporado.advertencias.map((advertencia) => (
            <Aviso key={advertencia.codigo} tipo="aviso">
              {advertencia.mensaje}
            </Aviso>
          ))}
        </div>
      ) : null}

      <div className="grid gap-3 rounded-lg border border-borde bg-superficie p-4 sm:grid-cols-2 lg:grid-cols-5">
        <Campo
          etiqueta="Buscar"
          type="search"
          icono={Search}
          placeholder="Nombre, apellido, N.º de carnet o documento"
          value={texto}
          onChange={(e) => setTexto(e.target.value)}
          className="sm:col-span-2 lg:col-span-1"
          maxLength={100}
        />
        <Selector
          etiqueta="Año escolar"
          value={anio?.id ?? ''}
          onChange={(e) => {
            anios.elegir(e.target.value)
            setFecha('')
            setPagina(0)
          }}
        >
          {anios.anios.length === 0 ? <option value="">Sin años registrados</option> : null}
          {anios.anios.map((a) => (
            <option key={a.id} value={a.id}>
              {a.anio}
            </option>
          ))}
        </Selector>
        <Campo
          etiqueta="Sin aula al"
          type="date"
          ayuda="Vacío: hoy (o el inicio del año, si aún no empieza)."
          value={fecha}
          min={anio?.inicio}
          max={anio?.fin}
          onChange={(e) => {
            setFecha(e.target.value)
            setPagina(0)
          }}
        />
        <Selector
          etiqueta="Situación"
          value={situacion}
          onChange={(e) => {
            setSituacion(e.target.value)
            setPagina(0)
          }}
        >
          <option value="">Todas</option>
          <option value="AUN_NO_ASIGNADO">{ETIQUETA_SITUACION.AUN_NO_ASIGNADO}</option>
          <option value="ASIGNACION_TERMINADA">{ETIQUETA_SITUACION.ASIGNACION_TERMINADA}</option>
        </Selector>
        <Selector
          etiqueta="Grado de su última aula"
          value={grado}
          onChange={(e) => {
            setGrado(e.target.value)
            setPagina(0)
          }}
        >
          <option value="">Todos</option>
          {[1, 2, 3, 4, 5].map((g) => (
            <option key={g} value={g}>
              {g}.º grado
            </option>
          ))}
        </Selector>
      </div>

      {anios.error ? (
        <Aviso tipo="error">{anios.error}</Aviso>
      ) : !anio && !anios.cargando ? (
        <p className="rounded-lg border border-dashed border-borde bg-superficie p-8 text-center text-sm text-texto-suave">
          Todavía no hay años escolares registrados.
        </p>
      ) : consulta.error ? (
        <div className="flex flex-col items-start gap-3">
          <Aviso tipo="error">{consulta.error}</Aviso>
          <Boton variante="secundario" onClick={consulta.recargar}>
            Reintentar
          </Boton>
        </div>
      ) : (consulta.cargando && !datos) || anios.cargando ? (
        <Cargando texto="Cargando estudiantes sin aula…" />
      ) : datos && datos.filas.length === 0 ? (
        <p className="rounded-lg border border-dashed border-borde bg-superficie p-8 text-center text-sm text-texto-suave">
          {buscar || situacion || grado
            ? 'Ningún estudiante coincide con los filtros.'
            : `Todos los estudiantes tienen aula al ${fechaLegible(datos.fecha)}.`}
        </p>
      ) : datos ? (
        <section aria-label="Estudiantes sin aula" aria-busy={consulta.cargando}>
          <p className="mb-2 text-xs text-texto-suave">Sin aula al {fechaLegible(datos.fecha)}.</p>
          <ul className="flex flex-col gap-3 md:hidden">
            {datos.filas.map((fila) => (
              <li key={fila.id} className="rounded-lg border border-borde bg-superficie p-4">
                <div className="flex flex-col gap-1">
                  <Link to={`/estudiantes/${fila.id}`} className="font-medium text-primario">
                    {fila.apellidos}, {fila.nombres}
                  </Link>
                  <p className="font-mono text-xs text-texto-suave">
                    {fila.codigo}
                    {fila.documento ? ` · ${fila.documento.numero}` : ''}
                  </p>
                  <p className="text-sm">{textoSituacion(fila)}</p>
                  <p className="text-sm text-texto-suave">{textoUltimaAula(fila)}</p>
                  <Boton
                    variante="secundario"
                    className="mt-2 self-start"
                    onClick={() => setIncorporando(fila)}
                    aria-label={`Incorporar a ${fila.apellidos}, ${fila.nombres}`}
                  >
                    Incorporar
                  </Boton>
                </div>
              </li>
            ))}
          </ul>
          <table className="hidden w-full overflow-hidden rounded-lg border border-borde bg-superficie text-sm md:table">
            <thead className="bg-fondo text-left text-xs text-texto-suave uppercase">
              <tr>
                <th scope="col" className="px-4 py-3 font-medium">
                  N.º de carnet
                </th>
                <th scope="col" className="px-4 py-3 font-medium">
                  Apellidos y nombres
                </th>
                <th scope="col" className="px-4 py-3 font-medium">
                  Documento
                </th>
                <th scope="col" className="px-4 py-3 font-medium">
                  Situación
                </th>
                <th scope="col" className="px-4 py-3 font-medium">
                  Última aula
                </th>
                <th scope="col" className="px-4 py-3 font-medium">
                  <span className="sr-only">Acción</span>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-borde">
              {datos.filas.map((fila) => (
                <tr key={fila.id}>
                  <td className="px-4 py-3 font-mono text-xs">{fila.codigo}</td>
                  <td className="px-4 py-3">
                    <Link
                      to={`/estudiantes/${fila.id}`}
                      className="font-medium text-primario hover:underline"
                    >
                      {fila.apellidos}, {fila.nombres}
                    </Link>
                  </td>
                  <td className="px-4 py-3">
                    <span className="font-mono">{fila.documento?.numero ?? '—'}</span>
                  </td>
                  <td className="px-4 py-3">{textoSituacion(fila)}</td>
                  <td className="px-4 py-3">{textoUltimaAula(fila)}</td>
                  <td className="px-4 py-3 text-right">
                    <Boton
                      variante="secundario"
                      onClick={() => setIncorporando(fila)}
                      aria-label={`Incorporar a ${fila.apellidos}, ${fila.nombres}`}
                    >
                      Incorporar
                    </Boton>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>

          <nav
            aria-label="Paginación"
            className="mt-3 flex flex-wrap items-center justify-between gap-2 text-sm"
          >
            <p className="text-texto-suave">
              Mostrando {desde}–{hasta} de {datos.total}
            </p>
            <div className="flex gap-2">
              <Boton
                variante="secundario"
                disabled={pagina === 0}
                onClick={() => setPagina((p) => p - 1)}
              >
                Anterior
              </Boton>
              <Boton
                variante="secundario"
                disabled={hasta >= datos.total}
                onClick={() => setPagina((p) => p + 1)}
              >
                Siguiente
              </Boton>
            </div>
          </nav>
        </section>
      ) : null}

      {incorporando && anio ? (
        <DialogoIncorporar
          key={incorporando.id}
          estudiante={incorporando}
          abierto
          anioInicial={anio.id}
          alCerrar={() => setIncorporando(null)}
          alCompletar={(resultado) => {
            setIncorporado(resultado)
            setIncorporando(null)
            consulta.recargar()
          }}
        />
      ) : null}
    </div>
  )
}
