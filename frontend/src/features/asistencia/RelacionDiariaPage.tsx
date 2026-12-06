import { ChevronRight, Download, ListChecks, Search } from 'lucide-react'
import { useState } from 'react'
import { useSearchParams } from 'react-router'
import { Link } from 'react-router'

import { tieneAlgunRol, useCuenta } from '../../auth/contexto'
import { Aviso } from '../../components/Aviso'
import { Boton } from '../../components/Boton'
import { Campo } from '../../components/Campo'
import { Cargando } from '../../components/Cargando'
import { EncabezadoPagina } from '../../components/EncabezadoPagina'
import { FiltroPorEstado } from '../../components/FiltroPorEstado'
import { Insignia } from '../../components/Insignia'
import { Selector } from '../../components/Selector'
import { marcaAula, useMisAulas } from '../../hooks/useMisAulas'
import { useConsulta } from '../../hooks/useConsulta'
import { guardarArchivo } from '../../lib/archivos'
import { plural } from '../../lib/plural'
import { ErrorApi } from '../../services/api'
import { servicioAsistencia } from '../../services/asistencia'
import { ETIQUETA_CLASIFICACION, type FilaRelacion } from '../../types/asistencia'
import { useAulas } from '../estudiantes/useAulas'
import { hoyIso, instanteLegible } from '../organizacion/formato'
import { useAnioElegido } from '../organizacion/useAnioElegido'
import {
  coincide,
  filtrarPorEstado,
  opcionesPorEstado,
  textoIngreso,
  textoSalida,
} from './relacion'

const TONO: Record<string, 'exito' | 'aviso' | 'peligro' | 'neutro'> = {
  PUNTUAL: 'exito',
  TARDANZA: 'aviso',
  FALTA: 'peligro',
  SIN_INGRESO: 'neutro',
  NO_LECTIVO: 'neutro',
}

/**
 * Relación diaria (RF-ASI-11). ADMIN y AUXILIAR cualquier día; el docente solo hoy y sus aulas.
 * Se filtra por estado en pantalla (W17: ver solo faltas, tardanzas…) sin descargar el Excel.
 */
export function RelacionDiariaPage() {
  const misAulas = useMisAulas()
  const cuenta = useCuenta()
  const gestiona = tieneAlgunRol(cuenta.roles, ['ADMIN', 'AUXILIAR'])
  const anios = useAnioElegido()
  const aulas = useAulas(anios.elegido?.id ?? null)
  // F17: un atajo del asistente abre el día, el aula o grado y el estado ya puestos
  // (?fecha=AAAA-MM-DD&aula=<id> o &grado=N&estado=FALTA).
  const [parametros] = useSearchParams()
  const [fecha, setFecha] = useState(() => {
    const pedida = parametros.get('fecha')
    return pedida && /^\d{4}-\d{2}-\d{2}$/.test(pedida) && pedida <= hoyIso() ? pedida : hoyIso()
  })
  const [filtro, setFiltro] = useState(() => {
    // '' = todo · 'g:1' = grado · 'a:<id>' = aula
    const aula = parametros.get('aula')
    const grado = parametros.get('grado')
    if (aula) return `a:${aula}`
    if (grado && /^[1-5]$/.test(grado)) return `g:${grado}`
    return ''
  })

  const consulta = {
    fecha,
    aula_id: filtro.startsWith('a:') ? filtro.slice(2) : undefined,
    grado: filtro.startsWith('g:') ? Number(filtro.slice(2)) : undefined,
  }
  const relacion = useConsulta(`relacion:${JSON.stringify(consulta)}`, (senal) =>
    fecha ? servicioAsistencia.relacion(consulta, senal) : Promise.resolve(null),
  )
  const datos = relacion.datos
  const [estado, setEstado] = useState(() => parametros.get('estado') ?? 'TODOS')
  const [buscar, setBuscar] = useState('')
  const filas = datos
    ? filtrarPorEstado(datos.filas, estado).filter((f) => coincide(f, buscar))
    : []

  const [descargando, setDescargando] = useState(false)
  const [errorDescarga, setErrorDescarga] = useState<string | null>(null)

  // N-183: el servidor arma el Excel por hojas con los mismos filtros de la pantalla.
  async function exportar() {
    setDescargando(true)
    setErrorDescarga(null)
    try {
      const { blob, nombre } = await servicioAsistencia.relacionExcel(consulta)
      guardarArchivo(blob, nombre)
    } catch (e) {
      setErrorDescarga(e instanceof ErrorApi ? e.message : 'No se pudo descargar el Excel.')
    } finally {
      setDescargando(false)
    }
  }

  return (
    <div className="mx-auto flex max-w-pagina flex-col gap-5">
      <EncabezadoPagina
        Icono={ListChecks}
        titulo="Asistencia del día"
        descripcion="La asistencia del día por aula o grado."
        acciones={
          <Boton
            variante="secundario"
            onClick={exportar}
            disabled={!datos || datos.filas.length === 0}
            cargando={descargando}
          >
            <Download className="size-4" aria-hidden="true" />
            Descargar Excel
          </Boton>
        }
      />

      <div className="grid gap-3 rounded-xl border border-borde bg-superficie p-4 sm:grid-cols-2">
        <Campo
          etiqueta="Fecha"
          type="date"
          required
          max={hoyIso()}
          min={gestiona ? undefined : hoyIso()}
          value={fecha}
          onChange={(e) => setFecha(e.target.value)}
          ayuda={gestiona ? undefined : 'Como docente solo puedes ver hoy.'}
        />
        <Selector
          etiqueta="Aula o grado"
          value={filtro}
          onChange={(e) => setFiltro(e.target.value)}
        >
          {/* La docente solo tiene sus aulas: sin grados enteros (05-12-2026). */}
          <option value="">{misAulas ? 'Todas mis aulas' : 'Toda la secundaria'}</option>
          {misAulas
            ? null
            : [1, 2, 3, 4, 5].map((g) => (
                <option key={g} value={`g:${g}`}>
                  {g}.º grado
                </option>
              ))}
          {aulas.map((a) => (
            <option key={a.id} value={`a:${a.id}`}>
              Aula {a.nombre}
              {marcaAula(a.id, misAulas)}
            </option>
          ))}
        </Selector>
      </div>

      {errorDescarga ? <Aviso tipo="error">{errorDescarga}</Aviso> : null}
      {relacion.error ? (
        <Aviso tipo="error">{relacion.error}</Aviso>
      ) : relacion.cargando && !datos ? (
        <Cargando texto="Cargando la relación…" />
      ) : datos ? (
        <section aria-label="Asistencia del día" className="flex flex-col gap-2">
          {datos.filas.length > 0 ? (
            <div className="mb-2 flex flex-col gap-3">
              <FiltroPorEstado
                etiqueta="Estado"
                opciones={opcionesPorEstado(datos.filas, { elegido: estado })}
                valor={estado}
                alCambiar={setEstado}
              />
              <Campo
                etiqueta="Buscar"
                icono={Search}
                placeholder="Buscar por nombre, ID o documento"
                value={buscar}
                onChange={(e) => setBuscar(e.target.value)}
                className="sm:max-w-sm"
              />
            </div>
          ) : null}
          <p className="text-xs text-texto-suave">
            {estado === 'TODOS' && !buscar
              ? plural(datos.filas.length, 'estudiante', 'estudiantes')
              : `${filas.length} de ${datos.filas.length}`}{' '}
            · aulas:{' '}
            {datos.aulas
              .map((a) => `${a.aula}${a.cerrada ? ' (cerrada)' : a.lectivo ? '' : ' (no lectivo)'}`)
              .join(', ') || '—'}{' '}
            · generada el {instanteLegible(datos.generado_en)}
          </p>
          {filas.length === 0 ? (
            <p className="rounded-lg border border-dashed border-borde bg-superficie p-8 text-center text-sm text-texto-suave">
              {datos.filas.length === 0
                ? 'No hay estudiantes para esa fecha y ese alcance.'
                : buscar
                  ? 'Nadie coincide con la búsqueda.'
                  : 'Nadie con ese estado.'}
            </p>
          ) : (
            <>
              {/* En el celular, una tarjeta por estudiante (maqueta de la usuaria, 11-11-2026). */}
              <ul aria-label="Estudiantes" className="flex flex-col gap-3 md:hidden">
                {filas.map((f) => (
                  <TarjetaRelacion
                    key={f.estudiante_id}
                    f={f}
                    fecha={datos.fecha}
                    gestiona={gestiona}
                  />
                ))}
              </ul>
              <div className="hidden overflow-x-auto rounded-lg border border-borde bg-superficie md:block">
                <table className="w-full text-sm">
                  <thead className="bg-fondo text-left text-xs text-texto-suave uppercase">
                    <tr>
                      <th scope="col" className="px-3 py-3 font-medium">
                        ID
                      </th>
                      {gestiona ? (
                        <th scope="col" className="px-3 py-3 font-medium">
                          Documento
                        </th>
                      ) : null}
                      <th scope="col" className="px-3 py-3 font-medium">
                        Apellidos y nombres
                      </th>
                      <th scope="col" className="px-3 py-3 font-medium">
                        Aula
                      </th>
                      <th scope="col" className="px-3 py-3 font-medium">
                        Estado
                      </th>
                      <th scope="col" className="px-3 py-3 font-medium">
                        Ingreso
                      </th>
                      <th scope="col" className="px-3 py-3 font-medium">
                        Salida
                      </th>
                      {gestiona ? (
                        <th scope="col" className="px-3 py-3">
                          <span className="sr-only">Corregir</span>
                        </th>
                      ) : null}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-borde">
                    {filas.map((f) => (
                      <Fila
                        key={f.estudiante_id}
                        f={f}
                        fecha={datos.fecha}
                        conDocumento={gestiona}
                      />
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </section>
      ) : null}
    </div>
  )
}

function Fila({
  f,
  fecha,
  conDocumento,
}: {
  f: FilaRelacion
  fecha: string
  conDocumento: boolean
}) {
  return (
    <tr>
      <td className="px-3 py-2 text-texto-suave">{f.codigo}</td>
      {conDocumento ? (
        <td className="px-3 py-2 text-texto-suave">
          <span className="font-mono">{f.documento?.numero ?? '—'}</span>
        </td>
      ) : null}
      <td className="px-3 py-2 font-medium text-texto">
        {f.apellidos}, {f.nombres}
      </td>
      <td className="px-3 py-2">{f.aula}</td>
      <td className="px-3 py-2">
        <Insignia tono={TONO[f.estado] ?? 'neutro'}>
          {ETIQUETA_CLASIFICACION[f.estado] ?? f.estado}
        </Insignia>
      </td>
      <td className="px-3 py-2 text-texto-suave">{textoIngreso(f.ingreso) || '—'}</td>
      <td className="px-3 py-2 text-texto-suave">{textoSalida(f.salida) || '—'}</td>
      {/* N-178: corregir ese día sin buscar al estudiante otra vez (administrador y auxiliar). */}
      {conDocumento ? (
        <td className="px-3 py-2 text-right">
          <Link
            to={`/asistencia/correccion?estudiante=${f.estudiante_id}&fecha=${fecha}`}
            aria-label={`Corregir: ${f.apellidos}, ${f.nombres}`}
            className="text-xs font-medium text-primario hover:underline"
          >
            Corregir
          </Link>
        </td>
      ) : null}
    </tr>
  )
}

/** Tarjeta de un estudiante en el celular: estado, ingreso, salida y a dónde ir. */
function TarjetaRelacion({
  f,
  fecha,
  gestiona,
}: {
  f: FilaRelacion
  fecha: string
  gestiona: boolean
}) {
  const nombre = `${f.apellidos}, ${f.nombres}`
  return (
    <li className="flex flex-col gap-3 rounded-xl border border-borde bg-superficie p-4 text-sm">
      <div>
        <p className="font-semibold text-texto">{nombre}</p>
        <p className="mt-1 flex flex-wrap items-center gap-2 text-xs text-texto-suave">
          {f.aula} · {f.codigo}
          <Insignia tono={TONO[f.estado] ?? 'neutro'}>
            {ETIQUETA_CLASIFICACION[f.estado] ?? f.estado}
          </Insignia>
        </p>
      </div>
      <dl className="grid grid-cols-2 gap-2 text-xs">
        <div>
          <dt className="text-texto-suave">Ingreso</dt>
          <dd className="font-medium text-texto">{textoIngreso(f.ingreso) || '—'}</dd>
        </div>
        <div>
          <dt className="text-texto-suave">Salida</dt>
          <dd className="font-medium text-texto">{textoSalida(f.salida) || '—'}</dd>
        </div>
      </dl>
      <div className="flex items-center justify-between border-t border-borde pt-3">
        <Link
          to={`/estudiantes/${f.estudiante_id}`}
          className="inline-flex min-h-9 items-center gap-1 font-medium text-primario"
          aria-label={`Ver detalle: ${nombre}`}
        >
          Ver detalle
          <ChevronRight className="size-4" aria-hidden="true" />
        </Link>
        {gestiona ? (
          <Link
            to={`/asistencia/correccion?estudiante=${f.estudiante_id}&fecha=${fecha}`}
            aria-label={`Corregir: ${nombre}`}
            className="inline-flex min-h-9 items-center text-xs font-medium text-primario"
          >
            Corregir
          </Link>
        ) : null}
      </div>
    </li>
  )
}
