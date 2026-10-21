import { FileUp, Search, UserPlus, UserX } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link } from 'react-router'

import { tieneAlgunRol, useCuenta } from '../../auth/contexto'
import { Aviso } from '../../components/Aviso'
import { Boton } from '../../components/Boton'
import { Campo } from '../../components/Campo'
import { Cargando } from '../../components/Cargando'
import { Selector } from '../../components/Selector'
import { useConsulta } from '../../hooks/useConsulta'
import { servicioEstudiantes } from '../../services/estudiantes'
import { type EstudianteResumen, type ResultadoEstudiante } from '../../types/estudiantes'
import { fechaLegible, hoyIso } from '../organizacion/formato'
import { useAnioElegido } from '../organizacion/useAnioElegido'
import { textoAula } from './aula'
import { DialogoRegistrar } from './DialogoRegistrar'
import { useAulas } from './useAulas'

const POR_PAGINA = 20

/**
 * Búsqueda de estudiantes (RF-EST-04). ADMIN y AUXILIAR ven documento y fecha
 * de nacimiento y pueden registrar; el docente ve solo sus aulas de hoy. El
 * servidor decide qué se devuelve: la interfaz solo se adapta.
 */
export function EstudiantesPage() {
  const cuenta = useCuenta()
  const gestiona = tieneAlgunRol(cuenta.roles, ['ADMIN', 'AUXILIAR'])
  const anios = useAnioElegido()
  const [texto, setTexto] = useState('')
  const [buscar, setBuscar] = useState('')
  const [aulaId, setAulaId] = useState('')
  const [grado, setGrado] = useState('')
  const [fecha, setFecha] = useState('')
  const [pagina, setPagina] = useState(0)
  const [registrando, setRegistrando] = useState(false)
  const [registrado, setRegistrado] = useState<ResultadoEstudiante | null>(null)
  const aulas = useAulas(anios.elegido?.id ?? null)

  useEffect(() => {
    const espera = window.setTimeout(() => {
      setBuscar(texto.trim())
      setPagina(0)
    }, 350)
    return () => window.clearTimeout(espera)
  }, [texto])

  // Un aula de un año que no incluye hoy se consulta desde el inicio de ese año.
  const anio = anios.elegido
  const hoy = hoyIso()
  const fechaConsulta =
    fecha || (aulaId && anio && (hoy < anio.inicio || hoy > anio.fin) ? anio.inicio : undefined)
  const filtros = {
    buscar: buscar || undefined,
    aula_id: aulaId || undefined,
    grado: grado ? Number(grado) : undefined,
    fecha: gestiona ? fechaConsulta : undefined,
    limite: POR_PAGINA,
    desplazamiento: pagina * POR_PAGINA,
  }
  const consulta = useConsulta(JSON.stringify(filtros), (senal) =>
    servicioEstudiantes.buscar(filtros, senal),
  )
  const datos = consulta.datos
  const desde = datos && datos.total > 0 ? datos.desplazamiento + 1 : 0
  const hasta = datos ? datos.desplazamiento + datos.filas.length : 0

  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold text-texto">Estudiantes</h1>
          <p className="mt-1 text-sm text-texto-suave">
            {gestiona
              ? 'Cada estudiante tiene un ID propio que no cambia con el aula, el año ni el documento.'
              : 'Estudiantes de tus aulas asignadas hoy.'}
          </p>
        </div>
        {gestiona ? (
          <div className="flex flex-wrap gap-2">
            <Link
              to="/estudiantes/sin-aula"
              className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-borde bg-superficie px-4 text-sm font-medium text-texto hover:bg-fondo"
            >
              <UserX className="size-4" aria-hidden="true" />
              Sin aula
            </Link>
            <Link
              to="/estudiantes/importar"
              className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-borde bg-superficie px-4 text-sm font-medium text-texto hover:bg-fondo"
            >
              <FileUp className="size-4" aria-hidden="true" />
              Importar nómina
            </Link>
            <Boton onClick={() => setRegistrando(true)} disabled={!anio}>
              <UserPlus className="size-4" aria-hidden="true" />
              Registrar estudiante
            </Boton>
          </div>
        ) : null}
      </div>

      {registrado ? (
        <div className="flex flex-col gap-2">
          <Aviso tipo="exito">
            Se registró a {registrado.estudiante.nombres} {registrado.estudiante.apellidos} con el
            ID {registrado.estudiante.codigo}.{' '}
            <Link className="font-medium underline" to={`/estudiantes/${registrado.estudiante.id}`}>
              Ver ficha
            </Link>
          </Aviso>
          {registrado.advertencias.map((advertencia) => (
            <Aviso key={advertencia.codigo} tipo="aviso">
              {advertencia.mensaje}
            </Aviso>
          ))}
        </div>
      ) : null}

      <div
        className={`grid gap-3 rounded-lg border border-borde bg-superficie p-4 sm:grid-cols-2 ${gestiona ? 'lg:grid-cols-5' : 'lg:grid-cols-4'}`}
      >
        <Campo
          etiqueta="Buscar"
          type="search"
          icono={Search}
          placeholder={gestiona ? 'Nombre, apellido, ID o documento' : 'Nombre, apellido o ID'}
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
            setAulaId('')
            setGrado('')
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
        <Selector
          etiqueta="Grado"
          value={grado}
          onChange={(e) => {
            setGrado(e.target.value)
            setAulaId('')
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
        <Selector
          etiqueta="Sección / aula"
          value={aulaId}
          onChange={(e) => {
            setAulaId(e.target.value)
            setPagina(0)
          }}
        >
          <option value="">{grado ? 'Todas las secciones' : 'Todas'}</option>
          {aulas
            .filter((a) => !grado || String(a.grado) === grado)
            .map((a) => (
              <option key={a.id} value={a.id}>
                {a.nombre}
              </option>
            ))}
        </Selector>
        {gestiona ? (
          <Campo
            etiqueta="Aula a la fecha"
            type="date"
            ayuda="Vacío: hoy."
            value={fecha}
            onChange={(e) => {
              setFecha(e.target.value)
              setPagina(0)
            }}
          />
        ) : null}
      </div>

      {consulta.error ? (
        <div className="flex flex-col items-start gap-3">
          <Aviso tipo="error">{consulta.error}</Aviso>
          <Boton variante="secundario" onClick={consulta.recargar}>
            Reintentar
          </Boton>
        </div>
      ) : consulta.cargando && !datos ? (
        <Cargando texto="Cargando estudiantes…" />
      ) : datos && datos.filas.length === 0 ? (
        <p className="rounded-lg border border-dashed border-borde bg-superficie p-8 text-center text-sm text-texto-suave">
          {buscar || aulaId || grado
            ? 'Ningún estudiante coincide con la búsqueda.'
            : gestiona
              ? 'Todavía no hay estudiantes registrados.'
              : 'No tienes estudiantes en aulas asignadas hoy.'}
        </p>
      ) : datos ? (
        <section aria-label="Lista de estudiantes" aria-busy={consulta.cargando}>
          <p className="mb-2 text-xs text-texto-suave">Aula al {fechaLegible(datos.fecha)}.</p>
          <ul className="flex flex-col gap-3 md:hidden">
            {datos.filas.map((estudiante) => (
              <li key={estudiante.id} className="rounded-lg border border-borde bg-superficie p-4">
                <FichaBreve estudiante={estudiante} />
              </li>
            ))}
          </ul>
          <table className="hidden w-full overflow-hidden rounded-lg border border-borde bg-superficie text-sm md:table">
            <thead className="bg-fondo text-left text-xs text-texto-suave uppercase">
              <tr>
                <th scope="col" className="px-4 py-3 font-medium">
                  ID
                </th>
                <th scope="col" className="px-4 py-3 font-medium">
                  Apellidos y nombres
                </th>
                <th scope="col" className="px-4 py-3 font-medium">
                  Aula
                </th>
                {gestiona ? (
                  <>
                    <th scope="col" className="px-4 py-3 font-medium">
                      Documento
                    </th>
                    <th scope="col" className="px-4 py-3 font-medium">
                      Nacimiento
                    </th>
                  </>
                ) : null}
              </tr>
            </thead>
            <tbody className="divide-y divide-borde">
              {datos.filas.map((estudiante) => (
                <tr key={estudiante.id}>
                  <td className="px-4 py-3 font-mono text-xs">{estudiante.codigo}</td>
                  <td className="px-4 py-3">
                    <Link
                      to={`/estudiantes/${estudiante.id}`}
                      className="font-medium text-primario hover:underline"
                    >
                      {estudiante.apellidos}, {estudiante.nombres}
                    </Link>
                  </td>
                  <td className="px-4 py-3">{textoAula(estudiante)}</td>
                  {gestiona ? (
                    <>
                      <td className="px-4 py-3">
                        <span className="font-mono">{estudiante.documento?.numero ?? '—'}</span>
                      </td>
                      <td className="px-4 py-3">
                        {estudiante.fecha_nacimiento
                          ? fechaLegible(estudiante.fecha_nacimiento)
                          : '—'}
                      </td>
                    </>
                  ) : null}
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

      {gestiona && anio ? (
        <DialogoRegistrar
          key={anio.id}
          abierto={registrando}
          anio={anio}
          aulas={aulas}
          alCerrar={() => setRegistrando(false)}
          alRegistrar={(resultado) => {
            setRegistrado(resultado)
            consulta.recargar()
          }}
        />
      ) : null}
    </div>
  )
}

function FichaBreve({ estudiante }: { estudiante: EstudianteResumen }) {
  return (
    <div className="flex flex-col gap-1">
      <Link to={`/estudiantes/${estudiante.id}`} className="font-medium text-primario">
        {estudiante.apellidos}, {estudiante.nombres}
      </Link>
      <p className="font-mono text-xs text-texto-suave">{estudiante.codigo}</p>
      <p className="text-sm">{textoAula(estudiante)}</p>
      {estudiante.documento ? (
        <p className="text-xs text-texto-suave">
          <span className="font-mono">{estudiante.documento.numero}</span>
          {estudiante.fecha_nacimiento ? ` · ${fechaLegible(estudiante.fecha_nacimiento)}` : ''}
        </p>
      ) : null}
    </div>
  )
}
