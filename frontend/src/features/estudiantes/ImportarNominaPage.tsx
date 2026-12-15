import { ArrowLeft, FileUp } from 'lucide-react'
import { useRef, useState, type FormEvent } from 'react'
import { Link } from 'react-router'

import { tieneAlgunRol, useCuenta } from '../../auth/contexto'
import { Aviso } from '../../components/Aviso'
import { Boton } from '../../components/Boton'
import { EntradaFecha } from '../../components/EntradaFecha'
import { EstadoComandoAviso } from '../../components/EstadoComandoAviso'
import { Insignia } from '../../components/Insignia'
import { Selector } from '../../components/Selector'
import { useComando } from '../../hooks/useComando'
import { plural } from '../../lib/plural'
import { ErrorApi } from '../../services/api'
import { servicioImportaciones } from '../../services/importaciones'
import { ETIQUETA_TIPO_DOCUMENTO, type TipoDocumento } from '../../types/estudiantes'
import {
  ETIQUETA_CLASIFICACION,
  ETIQUETA_SITUACION,
  type Clasificacion,
  type FilaElegida,
  type ResultadoImportacion,
  type VistaPrevia,
} from '../../types/importaciones'
import { fechaLegible } from '../organizacion/formato'
import { SelectorAnio } from '../organizacion/SelectorAnio'
import { useAnioElegido } from '../organizacion/useAnioElegido'
import { useAulas } from './useAulas'

const MAX_BYTES = 5 * 1024 * 1024

const TONO: Record<Clasificacion, 'exito' | 'neutro' | 'aviso' | 'peligro'> = {
  VALIDA: 'exito',
  DUPLICADA: 'neutro',
  EN_CONFLICTO: 'aviso',
  RECHAZADA: 'peligro',
}

/**
 * Importación de una nómina PDF de SIAGIE (RF-IMP-01 a 11): vista previa por
 * fila, elección explícita de las filas válidas con su fecha efectiva y
 * confirmación. El servidor lee el PDF, valida contra el «Resumen» y aplica todo
 * o nada; el PDF no se guarda.
 */
export function ImportarNominaPage() {
  const esAdmin = tieneAlgunRol(useCuenta().roles, ['ADMIN'])
  const anios = useAnioElegido()
  const aulas = useAulas(anios.elegido?.id ?? null).filter((a) => a.estado === 'ACTIVA')
  const [aulaId, setAulaId] = useState('')
  const [archivo, setArchivo] = useState<File | null>(null)
  const [leyendo, setLeyendo] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [vista, setVista] = useState<VistaPrevia | null>(null)
  const [resultado, setResultado] = useState<ResultadoImportacion | null>(null)
  /**
   * Cuenta las lecturas. Sirve de clave de la vista previa: releer el mismo PDF (misma huella)
   * tras «Vuelve a cargar la vista previa» la dibuja de nuevo, sin las filas marcadas que ya no
   * son válidas; y descarta la respuesta de una lectura que ya no corresponde (revisión del
   * 12-12-2026).
   */
  const lectura = useRef(0)
  const [numeroLectura, setNumeroLectura] = useState(0)

  function reiniciar() {
    lectura.current += 1
    setLeyendo(false)
    setVista(null)
    setResultado(null)
    setError(null)
  }

  async function leer(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault()
    if (!aulaId || !archivo) {
      setError('Elige el aula y el archivo PDF de la nómina.')
      return
    }
    if (archivo.size > MAX_BYTES) {
      setError('El archivo supera los 5 MiB.')
      return
    }
    setError(null)
    setLeyendo(true)
    const esta = ++lectura.current
    try {
      const nueva = await servicioImportaciones.previsualizar(aulaId, archivo)
      if (esta !== lectura.current) return
      setVista(nueva)
      setNumeroLectura(esta)
    } catch (problema) {
      if (esta !== lectura.current) return
      setError(problema instanceof ErrorApi ? problema.message : 'No se pudo leer la nómina.')
    } finally {
      if (esta === lectura.current) setLeyendo(false)
    }
  }

  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-5">
      <Link
        to="/estudiantes"
        className="inline-flex items-center gap-1 text-sm text-primario hover:underline"
      >
        <ArrowLeft className="size-4" aria-hidden="true" />
        Estudiantes
      </Link>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold text-texto">Importar nómina</h1>
          <p className="mt-1 text-sm text-texto-suave">
            Solo la «Nómina de Matrícula» en PDF descargada de SIAGIE. El archivo se lee y se
            descarta: no se guarda. Importar nunca quita estudiantes.
          </p>
        </div>
        {esAdmin ? (
          <Link
            to="/estudiantes/importar/lotes"
            data-ayuda="pantalla:importar-nominas:lotes"
            className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-borde bg-superficie px-4 text-sm font-medium text-texto hover:bg-fondo"
          >
            Lotes importados
          </Link>
        ) : null}
      </div>

      {resultado ? (
        <Resultado
          resultado={resultado}
          alReiniciar={() => {
            reiniciar()
            setArchivo(null)
          }}
        />
      ) : (
        <>
          <form
            onSubmit={leer}
            data-ayuda="pantalla:importar-nominas:formulario"
            className="grid items-start gap-3 rounded-xl border border-borde bg-superficie p-4 sm:grid-cols-3"
            noValidate
          >
            <SelectorAnio
              anios={anios.anios}
              elegido={anios.elegido}
              alElegir={(id) => {
                anios.elegir(id)
                setAulaId('')
                reiniciar()
              }}
            />
            <Selector
              etiqueta="Aula"
              value={aulaId}
              disabled={leyendo}
              onChange={(e) => {
                setAulaId(e.target.value)
                reiniciar()
              }}
            >
              <option value="">Elige un aula</option>
              {aulas.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.nombre}
                </option>
              ))}
            </Selector>
            <div className="flex flex-col gap-1.5">
              <label htmlFor="archivo-nomina" className="text-sm font-medium text-texto">
                Archivo PDF
              </label>
              {/* El botón del navegador sale en inglés («Choose File»): se dibuja uno propio en
                  español con la misma altura que los demás campos (06-12-2026). */}
              <input
                id="archivo-nomina"
                type="file"
                accept="application/pdf,.pdf"
                disabled={leyendo}
                onChange={(e) => {
                  setArchivo(e.target.files?.[0] ?? null)
                  reiniciar()
                  // Así elegir otra vez el mismo archivo también avisa del cambio.
                  e.target.value = ''
                }}
                className="peer sr-only"
              />
              <label
                htmlFor="archivo-nomina"
                aria-hidden="true"
                className="flex min-h-11 cursor-pointer items-center gap-3 rounded-lg border border-borde bg-campo px-1.5 text-sm peer-focus-visible:outline-2 peer-focus-visible:outline-primario"
              >
                <span className="rounded-md bg-primario-suave px-3 py-1.5 font-medium text-primario">
                  Elegir archivo
                </span>
                <span className="truncate text-texto-suave">
                  {archivo ? archivo.name : 'Ningún archivo elegido'}
                </span>
              </label>
            </div>
            <div className="sm:col-span-3">
              <Boton type="submit" cargando={leyendo} disabled={!aulaId || !archivo}>
                <FileUp className="size-4" aria-hidden="true" />
                Leer nómina
              </Boton>
            </div>
          </form>
          {error ? <Aviso tipo="error">{error}</Aviso> : null}
          {vista && archivo ? (
            <Previsualizacion
              key={`${vista.huella}#${numeroLectura}`}
              vista={vista}
              archivo={archivo}
              alImportar={setResultado}
            />
          ) : null}
        </>
      )}
    </div>
  )
}

function Previsualizacion({
  vista,
  archivo,
  alImportar,
}: {
  vista: VistaPrevia
  archivo: File
  alImportar: (resultado: ResultadoImportacion) => void
}) {
  const validas = vista.filas.filter((f) => f.clasificacion === 'VALIDA')
  const [elegidas, setElegidas] = useState<Set<number>>(new Set())
  const [fechas, setFechas] = useState<Record<number, string>>({})
  const [fechaGeneral, setFechaGeneral] = useState(vista.fecha_propuesta)
  const [revisado, setRevisado] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const comando = useComando((operationId: string, seleccion: FilaElegida[]) =>
    servicioImportaciones.confirmar(operationId, vista.aula.id, archivo, seleccion),
  )
  const e = vista.encabezado
  const fechaDe = (orden: number) => fechas[orden] ?? vista.fecha_propuesta

  function alternar(orden: number) {
    setElegidas((previas) => {
      const nuevas = new Set(previas)
      if (nuevas.has(orden)) nuevas.delete(orden)
      else nuevas.add(orden)
      return nuevas
    })
  }

  async function confirmar() {
    if (elegidas.size === 0) {
      setError('Marca al menos una fila válida.')
      return
    }
    if (!revisado) {
      setError('Confirma que revisaste la fecha efectiva de las filas elegidas.')
      return
    }
    setError(null)
    const seleccion = [...elegidas]
      .sort((a, b) => a - b)
      .map((orden) => ({ orden, fecha_efectiva: fechaDe(orden) }))
    const resultado = await comando.enviar(seleccion)
    if (resultado !== null) alImportar(resultado)
  }

  return (
    <section
      aria-label="Vista previa de la nómina"
      data-ayuda="pantalla:importar-nominas:vista"
      className="flex flex-col gap-4"
    >
      <div className="grid gap-3 rounded-lg border border-borde bg-superficie p-4 text-sm sm:grid-cols-3">
        <p>
          <span className="block text-xs text-texto-suave">Nómina</span>
          {e.numero_ie} {e.nombre_ie} · {e.nivel} · {e.grado}.º {e.seccion} · {e.anio}
        </p>
        <p>
          <span className="block text-xs text-texto-suave">Periodo lectivo</span>
          {e.inicio ? fechaLegible(e.inicio) : '—'} al {e.fin ? fechaLegible(e.fin) : '—'}
        </p>
        <p>
          <span className="block text-xs text-texto-suave">Resumen de la nómina</span>
          {vista.resumen.total} estudiantes ({vista.resumen.hombres} hombres,{' '}
          {vista.resumen.mujeres} mujeres): coincide con lo leído.
        </p>
      </div>
      {vista.resumen.repetidas > 0 ? (
        <Aviso tipo="info">
          La nómina repite {plural(vista.resumen.repetidas, 'fila idéntica', 'filas idénticas')};
          cada estudiante se cuenta una vez.
        </Aviso>
      ) : null}
      <div className="flex flex-wrap gap-2">
        {(Object.keys(ETIQUETA_CLASIFICACION) as Clasificacion[]).map((c) =>
          vista.conteos[c] ? (
            <Insignia key={c} tono={TONO[c]}>
              {ETIQUETA_CLASIFICACION[c]}: {vista.conteos[c]}
            </Insignia>
          ) : null,
        )}
      </div>

      <div className="flex flex-wrap items-end gap-3 rounded-lg border border-borde bg-superficie p-4">
        <div className="flex flex-col gap-1.5">
          <label htmlFor="fecha-general" className="text-sm font-medium text-texto">
            Fecha efectiva
          </label>
          <EntradaFecha
            id="fecha-general"
            value={fechaGeneral}
            onChange={(ev) => setFechaGeneral(ev.target.value)}
            className="min-h-11 rounded-lg border border-borde bg-campo px-3 text-sm"
          />
        </div>
        <Boton
          variante="secundario"
          onClick={() => setFechas(Object.fromEntries(validas.map((f) => [f.orden, fechaGeneral])))}
        >
          Aplicar a todas las válidas
        </Boton>
        <Boton
          variante="secundario"
          onClick={() => setElegidas(new Set(validas.map((f) => f.orden)))}
          disabled={validas.length === 0}
        >
          Marcar todas las válidas ({validas.length})
        </Boton>
        <p className="w-full text-xs text-texto-suave">
          Se propone el inicio del periodo lectivo de la nómina. Desde esa fecha se exige
          asistencia; antes, el estudiante no tiene faltas.
        </p>
      </div>

      <div className="overflow-x-auto rounded-lg border border-borde bg-superficie">
        <table className="w-full min-w-[880px] text-sm">
          <thead className="bg-fondo text-left text-xs text-texto-suave uppercase">
            <tr>
              <th scope="col" className="px-3 py-2 font-medium">
                N.º
              </th>
              <th scope="col" className="px-3 py-2 font-medium">
                Apellidos y nombres
              </th>
              <th scope="col" className="px-3 py-2 font-medium">
                Documento
              </th>
              <th scope="col" className="px-3 py-2 font-medium">
                Nacimiento
              </th>
              <th scope="col" className="px-3 py-2 font-medium">
                Situación
              </th>
              <th scope="col" className="px-3 py-2 font-medium">
                Resultado
              </th>
              <th scope="col" className="px-3 py-2 font-medium">
                Fecha efectiva
              </th>
              <th scope="col" className="px-3 py-2 font-medium">
                Importar
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-borde">
            {vista.filas.map((f) => {
              const nombre = `${f.datos.apellidos ?? ''}, ${f.datos.nombres ?? ''}`
              const valida = f.clasificacion === 'VALIDA'
              return (
                <tr key={f.orden} className={valida ? '' : 'text-texto-suave'}>
                  <td className="px-3 py-2">{f.orden}</td>
                  <td className="px-3 py-2">{nombre}</td>
                  <td className="px-3 py-2 font-mono text-xs">
                    {f.datos.tipo_documento
                      ? `${ETIQUETA_TIPO_DOCUMENTO[f.datos.tipo_documento as TipoDocumento] ?? f.datos.tipo_documento} `
                      : ''}
                    {f.datos.numero_documento}
                  </td>
                  <td className="px-3 py-2">
                    {f.datos.fecha_nacimiento ? fechaLegible(f.datos.fecha_nacimiento) : '—'}
                  </td>
                  <td className="px-3 py-2">
                    {f.datos.situacion
                      ? (ETIQUETA_SITUACION[f.datos.situacion] ?? f.datos.situacion)
                      : '—'}
                  </td>
                  <td className="px-3 py-2">
                    <Insignia tono={TONO[f.clasificacion]}>
                      {ETIQUETA_CLASIFICACION[f.clasificacion]}
                      {f.accion === 'INCORPORAR' ? ' · ya registrado' : ''}
                    </Insignia>
                    {f.mensaje ? <p className="mt-1 text-xs">{f.mensaje}</p> : null}
                  </td>
                  <td className="px-3 py-2">
                    {valida ? (
                      <EntradaFecha
                        aria-label={`Fecha efectiva de la fila ${f.orden}`}
                        value={fechaDe(f.orden)}
                        onChange={(ev) =>
                          setFechas((previas) => ({ ...previas, [f.orden]: ev.target.value }))
                        }
                        className="min-h-11 rounded-md border border-borde bg-campo px-2 text-xs"
                      />
                    ) : null}
                  </td>
                  <td className="px-3 py-2">
                    {valida ? (
                      <input
                        type="checkbox"
                        aria-label={`Importar la fila ${f.orden}`}
                        checked={elegidas.has(f.orden)}
                        onChange={() => alternar(f.orden)}
                        className="size-4"
                      />
                    ) : null}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>

      <EstadoComandoAviso estado={comando.estado} />
      {error ? <Aviso tipo="error">{error}</Aviso> : null}
      <label className="flex items-start gap-2 text-sm">
        <input
          type="checkbox"
          checked={revisado}
          onChange={(ev) => setRevisado(ev.target.checked)}
          className="mt-0.5 size-4"
        />
        Revisé las filas elegidas y su fecha efectiva. Se aplicarán todas o ninguna.
      </label>
      <div>
        <Boton
          onClick={confirmar}
          cargando={comando.ocupado}
          data-ayuda="pantalla:importar-nominas:confirmar"
        >
          {comando.pendiente ? 'Reintentar' : `Importar ${plural(elegidas.size, 'fila', 'filas')}`}
        </Boton>
      </div>
    </section>
  )
}

function Resultado({
  resultado,
  alReiniciar,
}: {
  resultado: ResultadoImportacion
  alReiniciar: () => void
}) {
  const r = resultado.resumen
  const aplicadas = resultado.filas.flatMap((f) =>
    f.resultado !== 'OMITIDA' && f.estudiante ? [{ ...f, estudiante: f.estudiante }] : [],
  )
  return (
    <section aria-label="Resultado de la importación" className="flex flex-col gap-4">
      <Aviso tipo="exito">
        Importación aplicada en {resultado.aula.nombre}:{' '}
        {plural(r.registradas, 'registrado', 'registrados')},{' '}
        {plural(r.incorporadas, 'incorporado', 'incorporados')} y{' '}
        {plural(r.omitidas, 'fila', 'filas')} sin importar.
      </Aviso>
      {r.casos_revision > 0 ? (
        <Aviso tipo="aviso">
          Se {r.casos_revision === 1 ? 'abrió' : 'abrieron'}{' '}
          {plural(r.casos_revision, 'caso', 'casos')} en revisión por incorporaciones retroactivas.
        </Aviso>
      ) : null}
      <ul className="divide-y divide-borde rounded-lg border border-borde bg-superficie text-sm">
        {aplicadas.map((f) => (
          <li key={f.orden} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2">
            <Link to={`/estudiantes/${f.estudiante.id}`} className="text-primario hover:underline">
              {f.estudiante.apellidos}, {f.estudiante.nombres}
            </Link>
            <span className="font-mono text-xs text-texto-suave">
              {f.estudiante.codigo} · {f.resultado === 'REGISTRADA' ? 'Registrado' : 'Incorporado'}
            </span>
          </li>
        ))}
      </ul>
      <div>
        <Boton variante="secundario" onClick={alReiniciar}>
          Importar otra nómina
        </Boton>
      </div>
    </section>
  )
}
