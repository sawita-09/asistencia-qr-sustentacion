import { CheckCheck, IdCard, ListChecks, Printer, RefreshCw, X } from 'lucide-react'
import { useRef, useState } from 'react'

import { tieneAlgunRol, useCuenta } from '../../auth/contexto'
import { Aviso } from '../../components/Aviso'
import { BarraFiltros } from '../../components/BarraFiltros'
import { Boton } from '../../components/Boton'
import { Cargando } from '../../components/Cargando'
import { EstadoComandoAviso } from '../../components/EstadoComandoAviso'
import { Insignia } from '../../components/Insignia'
import { BotonesAula } from '../../components/BotonesAula'
import { useComando } from '../../hooks/useComando'
import { useConsulta } from '../../hooks/useConsulta'
import { coincideTexto } from '../../lib/buscar'
import { guardarArchivo } from '../../lib/archivos'
import { plural } from '../../lib/plural'
import { servicioCarnets, type DatosEmision } from '../../services/carnets'
import { servicioOrganizacion } from '../../services/organizacion'
import type { ArchivoDescargado, FilaCarnets } from '../../types/carnets'
import { useAulas } from '../estudiantes/useAulas'
import { DialogoMotivo } from '../organizacion/DialogoMotivo'
import { fechaDeInstanteLegible } from '../organizacion/formato'
import { SelectorAnio } from '../organizacion/SelectorAnio'
import { useAnioElegido } from '../organizacion/useAnioElegido'
import { descripcionReposicion } from './reposicion'
import { leerValorAula } from '../../lib/filtroAula'

export const AVISO_PDF =
  'El PDF se descargó a tu computadora. Guárdalo: el servidor no conserva los carnets. Reimprimirlo no repone ni revoca nada.'
export const AVISO_SIN_PDF =
  'La emisión quedó registrada, pero el PDF no llegó. Para obtener carnets válidos, repón los de esos estudiantes.'

/**
 * Carnets QR por aula (RF-QR-03, RF-QR-04). ADMIN y AUXILIAR en todas las aulas;
 * el docente solo en sus aulas de tutoría. El servidor lo exige.
 * W19: se puede seleccionar toda el aula y reponer en un solo paso aunque algunos aún no
 * tengan carnet (a ellos se les emite el primero); el motivo es obligatorio igual.
 */

export function CarnetsPage() {
  const cuenta = useCuenta()
  const esTutor = !tieneAlgunRol(cuenta.roles, ['ADMIN', 'AUXILIAR'])
  const anios = useAnioElegido()
  const todasLasAulas = useAulas(anios.elegido?.id ?? null)
  const tutorias = useConsulta('mis-tutorias', async (senal) =>
    esTutor
      ? (await servicioOrganizacion.misAsignacionesDocentes(senal))
          // Antes del primer día del año cuentan las tutorías que regirán ese día (N-216).
          .filter((a) => a.tipo === 'TUTORIA' && (a.vigente || a.vigente_al_empezar))
          .map((a) => a.aula.id)
      : [],
  )
  const aulas = esTutor
    ? todasLasAulas.filter((a) => (tutorias.datos ?? []).includes(a.id))
    : todasLasAulas.filter((a) => a.estado === 'ACTIVA')
  const [aulaId, setAulaId] = useState('')
  const aulaEfectiva = aulas.some((a) => a.id === aulaId) ? aulaId : (aulas[0]?.id ?? '')
  const [seleccion, setSeleccion] = useState<string[]>([])
  const [reponiendo, setReponiendo] = useState(false)
  const [aviso, setAviso] = useState<{ tipo: 'exito' | 'aviso'; texto: string } | null>(null)

  const listado = useConsulta(`carnets:${aulaEfectiva}`, (senal) =>
    aulaEfectiva ? servicioCarnets.listar(aulaEfectiva, senal) : Promise.resolve(null),
  )
  const filas = listado.datos?.aula_id === aulaEfectiva ? listado.datos.filas : []
  const [buscar, setBuscar] = useState('')
  // La búsqueda solo achica la tabla: lo ya marcado sigue marcado (05-12-2026).
  const visibles = filas.filter((f) => coincideTexto(buscar, f.apellidos, f.nombres, f.codigo))
  const nombreAula = aulas.find((a) => a.id === aulaEfectiva)?.nombre ?? ''
  const seleccionadas = filas.filter((f) => seleccion.includes(f.estudiante_id))
  const sinCarnet = seleccionadas.filter((f) => !f.credencial)
  const conCarnet = seleccionadas.filter((f) => f.credencial)

  const emision = useComando((operationId: string, datos: DatosEmision) =>
    servicioCarnets.emitir(operationId, datos),
  )
  /** Estudiantes del último intento de «Emitir» (para saber si un reintento es el mismo). */
  const intentoPendiente = useRef<string | null>(null)

  /** El resultado normal es el PDF; tras un fallo de red puede llegar solo el lote confirmado. */
  function terminar(resultado: unknown) {
    if (!resultado) return
    const archivo = resultado as Partial<ArchivoDescargado>
    if (archivo.blob instanceof Blob) {
      guardarArchivo(archivo.blob, archivo.nombre ?? 'carnets.pdf')
      setAviso({
        tipo: 'exito',
        texto: `${archivo.carnets === undefined ? 'Carnets emitidos' : plural(archivo.carnets, 'carnet', 'carnets')}. ${AVISO_PDF}`,
      })
    } else {
      setAviso({ tipo: 'aviso', texto: AVISO_SIN_PDF })
    }
    setSeleccion([])
    emision.reiniciar()
    listado.recargar()
  }

  async function emitir() {
    const estudiantes = sinCarnet.map((f) => f.estudiante_id)
    const clave = [...estudiantes].sort().join(',')
    // Solo se reintenta con la misma operación si el intento anterior quedó incierto y con la
    // misma selección: así el servidor no duplica. En cualquier otro caso (otra selección, o un
    // rechazo definitivo como «ya se había registrado») se empieza una operación nueva; antes la
    // vieja quedaba pegada y «Emitir» respondía «ya se usó con otros datos» hasta recargar
    // (revisión del 12-12-2026).
    if (!(emision.pendiente && intentoPendiente.current === clave)) emision.reiniciar()
    intentoPendiente.current = clave
    const resultado = await emision.enviar({ estudiantes, reposicion: false })
    if (resultado === null) {
      // Si la emisión sí se registró, la lista muestra ahora sus carnets.
      listado.recargar()
      return
    }
    terminar(resultado)
  }

  function alternar(id: string) {
    setSeleccion((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]))
  }

  return (
    <div className="mx-auto flex max-w-pagina flex-col gap-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-semibold text-texto">
            <IdCard className="size-6" aria-hidden="true" />
            Carnets QR
          </h1>
          <p className="mt-1 text-sm text-texto-suave">
            Tarjetas horizontales de 86 × 54 mm, diez por hoja A4. Cada carnet lleva nombre, N.º de
            carnet y un código QR único; nunca el documento ni el aula.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Boton
            onClick={emitir}
            disabled={sinCarnet.length === 0 || conCarnet.length > 0}
            cargando={emision.ocupado && !reponiendo}
            title={
              conCarnet.length > 0
                ? 'La selección incluye estudiantes con carnet: usa «Reponer».'
                : undefined
            }
          >
            <Printer className="size-4" aria-hidden="true" />
            Emitir carnets ({sinCarnet.length})
          </Boton>
          <Boton
            variante="secundario"
            onClick={() => setReponiendo(true)}
            disabled={seleccionadas.length === 0}
          >
            <RefreshCw className="size-4" aria-hidden="true" />
            {conCarnet.length > 0 && sinCarnet.length > 0
              ? `Reponer y emitir (${seleccionadas.length})`
              : `Reponer (${seleccionadas.length})`}
          </Boton>
        </div>
      </div>

      <EstadoComandoAviso estado={emision.estado} />
      {aviso ? <Aviso tipo={aviso.tipo}>{aviso.texto}</Aviso> : null}
      {anios.error ? <Aviso tipo="error">{anios.error}</Aviso> : null}

      <BarraFiltros
        buscar={{ valor: buscar, alCambiar: setBuscar }}
        hayFiltros={Boolean(buscar)}
        alQuitar={() => setBuscar('')}
        resumen={
          filas.length
            ? `${visibles.length === filas.length ? '' : `Mostrando ${visibles.length} de `}${plural(filas.length, 'estudiante', 'estudiantes')} de ${nombreAula}.`
            : null
        }
      >
        <SelectorAnio anios={anios.anios} elegido={anios.elegido} alElegir={anios.elegir} />
        <div className="col-span-full">
          <BotonesAula
            aulas={aulas}
            valor={aulaEfectiva ? `a:${aulaEfectiva}` : ''}
            alCambiar={(valor) => {
              setAulaId(leerValorAula(valor).aulaId)
              setSeleccion([])
              setBuscar('')
            }}
            conGrados={false}
            sinTodas
          />
        </div>
        {aulas.length === 0 ? <p className="text-sm text-texto-suave">Sin aulas.</p> : null}
      </BarraFiltros>

      {listado.error ? (
        <Aviso tipo="error">{listado.error}</Aviso>
      ) : aulaEfectiva && listado.cargando && !listado.datos ? (
        <Cargando texto="Cargando estudiantes…" />
      ) : filas.length === 0 ? (
        <p className="rounded-lg border border-dashed border-borde bg-superficie p-8 text-center text-sm text-texto-suave">
          {aulaEfectiva ? 'El aula no tiene estudiantes hoy.' : 'Elige un aula.'}
        </p>
      ) : visibles.length === 0 ? (
        <p className="rounded-lg border border-dashed border-borde bg-superficie p-8 text-center text-sm text-texto-suave">
          Nadie coincide con la búsqueda.
        </p>
      ) : (
        <TablaCarnets
          filas={visibles}
          seleccion={seleccion}
          alAlternar={alternar}
          alSeleccionarSinCarnet={() =>
            setSeleccion(visibles.filter((f) => !f.credencial).map((f) => f.estudiante_id))
          }
          alSeleccionarTodos={() => setSeleccion(visibles.map((f) => f.estudiante_id))}
          alLimpiar={() => setSeleccion([])}
        />
      )}

      <DialogoMotivo
        abierto={reponiendo}
        titulo={`Reponer ${plural(seleccionadas.length, 'carnet', 'carnets')}`}
        descripcion={descripcionReposicion(conCarnet.length, sinCarnet.length)}
        textoBoton="Reponer y descargar"
        peligro
        ejecutar={(operationId, motivo) =>
          servicioCarnets.emitir(operationId, {
            estudiantes: seleccionadas.map((f) => f.estudiante_id),
            reposicion: true,
            motivo,
          })
        }
        alCerrar={() => setReponiendo(false)}
        alCompletar={terminar}
      />
    </div>
  )
}

function TablaCarnets({
  filas,
  seleccion,
  alAlternar,
  alSeleccionarSinCarnet,
  alSeleccionarTodos,
  alLimpiar,
}: {
  filas: FilaCarnets[]
  seleccion: string[]
  alAlternar: (id: string) => void
  alSeleccionarSinCarnet: () => void
  alSeleccionarTodos: () => void
  alLimpiar: () => void
}) {
  const sinCarnet = filas.filter((f) => !f.credencial).length
  return (
    <section aria-label="Estudiantes del aula" className="flex flex-col gap-2">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <span className="text-sm text-texto-suave">
          {filas.length} estudiantes · {sinCarnet} sin carnet · {seleccion.length} seleccionados
        </span>
        <div className="flex flex-wrap gap-2">
          <Boton
            variante="secundario"
            className="min-h-11 px-3 text-xs"
            onClick={alSeleccionarTodos}
            disabled={seleccion.length === filas.length}
          >
            <CheckCheck className="size-4" aria-hidden="true" />
            Seleccionar toda el aula
          </Boton>
          <Boton
            variante="secundario"
            className="min-h-11 px-3 text-xs"
            onClick={alSeleccionarSinCarnet}
            disabled={sinCarnet === 0}
          >
            <ListChecks className="size-4" aria-hidden="true" />
            Seleccionar los que no tienen carnet
          </Boton>
          <Boton
            variante="secundario"
            className="min-h-11 px-3 text-xs"
            onClick={alLimpiar}
            disabled={seleccion.length === 0}
          >
            <X className="size-4" aria-hidden="true" />
            Quitar selección
          </Boton>
        </div>
      </div>
      <div className="overflow-x-auto rounded-lg border border-borde bg-superficie">
        <table className="w-full text-sm">
          <thead className="bg-fondo text-left text-xs text-texto-suave uppercase">
            <tr>
              <th scope="col" className="px-3 py-3">
                <span className="sr-only">Seleccionar</span>
              </th>
              <th scope="col" className="px-3 py-3 font-medium">
                Estudiante
              </th>
              <th scope="col" className="px-3 py-3 font-medium">
                N.º de carnet
              </th>
              <th scope="col" className="px-3 py-3 font-medium">
                Carnet
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-borde">
            {filas.map((f) => (
              <tr key={f.estudiante_id}>
                <td className="px-3 py-2">
                  <input
                    type="checkbox"
                    className="size-4 accent-primario"
                    checked={seleccion.includes(f.estudiante_id)}
                    onChange={() => alAlternar(f.estudiante_id)}
                    aria-label={`Seleccionar a ${f.nombres} ${f.apellidos}`}
                  />
                </td>
                <td className="px-3 py-2 font-medium text-texto">
                  {f.apellidos}, {f.nombres}
                </td>
                <td className="px-3 py-2 text-texto-suave">{f.codigo}</td>
                <td className="px-3 py-2">
                  {f.credencial ? (
                    <span className="flex flex-wrap items-center gap-2">
                      <Insignia tono="exito">Activo</Insignia>
                      <span className="text-xs text-texto-suave">
                        emitido el {fechaDeInstanteLegible(f.credencial.emitida_en)}
                        {f.total_emitidas > 1
                          ? ` · ${plural(f.total_emitidas - 1, 'repuesto', 'repuestos')}`
                          : ''}
                      </span>
                    </span>
                  ) : (
                    <Insignia tono="aviso">Sin carnet</Insignia>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  )
}
