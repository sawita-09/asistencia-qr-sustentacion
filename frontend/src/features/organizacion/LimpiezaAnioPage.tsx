import { Archive, ArrowLeft, Download, Eraser, ShieldCheck } from 'lucide-react'
import { useState } from 'react'
import { Link, useParams } from 'react-router'

import { Aviso } from '../../components/Aviso'
import { Boton } from '../../components/Boton'
import { Campo } from '../../components/Campo'
import { Cargando } from '../../components/Cargando'
import { Insignia } from '../../components/Insignia'
import { useComando } from '../../hooks/useComando'
import { useConsulta } from '../../hooks/useConsulta'
import { guardarArchivo } from '../../lib/archivos'
import { servicioOrganizacion } from '../../services/organizacion'
import type {
  Exportacion,
  LimpiezaVistaPrevia,
  MotivoNoElegible,
  ResultadoLimpieza,
} from '../../types/organizacion'
import { DialogoMotivo } from './DialogoMotivo'
import { fechaLegible } from './formato'

/** Nombres en pantalla de lo que la limpieza borra (claves de la RPC). */
const ETIQUETA_BORRADO: Record<string, string> = {
  hechos: 'Hechos de asistencia',
  estados: 'Estados diarios',
  cierres_diarios: 'Cierres diarios',
  regularizaciones: 'Correcciones de asistencia',
  justificaciones: 'Justificaciones',
  suspensiones: 'Suspensiones',
  movimientos: 'Salidas y regresos',
  incidencias: 'Incidencias',
  casos: 'Registros por revisar',
  lotes: 'Lotes de importación',
  avisos: 'Avisos a familias',
  alertas: 'Alertas de asistencia',
}

const EXPLICACION_NO_ELEGIBLE: Record<MotivoNoElegible, string> = {
  ya_limpiado:
    'Este año ya fue limpiado: sus registros operativos se borraron y sus instantáneas quedaron sin nombres.',
  no_cerrado: 'Solo se limpia un año cerrado (no reabierto).',
  conservacion:
    'Todavía no se puede limpiar: la política de conservación de la institución lo mantiene en línea. Mientras tanto sí puedes exportar sus reportes.',
}

/** Lo que la institución puede elegir conservar en línea (N-224). */
const OPCIONES_CONSERVACION: { valor: number; texto: string }[] = [
  { valor: 0, texto: 'Solo el año en curso' },
  { valor: 1, texto: 'El año en curso y el último año cerrado' },
  { valor: 2, texto: 'El año en curso y los dos últimos años cerrados' },
]

function instante(valor: string | null | undefined): string {
  return valor
    ? new Intl.DateTimeFormat('es-PE', { dateStyle: 'medium', timeStyle: 'short' }).format(
        new Date(valor),
      )
    : '—'
}

function tamano(bytes: number): string {
  return bytes >= 1024 * 1024
    ? `${(bytes / (1024 * 1024)).toFixed(1)} MB`
    : `${Math.max(1, Math.round(bytes / 1024))} KB`
}

/**
 * Exportar y limpiar un año cerrado (RF-DAT-01, §11.4, N-191): vista previa, exportación
 * verificada (ZIP con huella) y limpieza con declaración de archivo, año escrito y motivo.
 * Las reglas (elegibilidad, qué se borra, qué se conserva) las decide la RPC.
 */
export function LimpiezaAnioPage() {
  const { id = '' } = useParams()
  const vista = useConsulta(`limpieza:${id}`, (senal) =>
    servicioOrganizacion.vistaPreviaLimpieza(id, senal),
  )
  const [ultimaExportacion, setUltimaExportacion] = useState<{
    id: string
    huella: string
    nombre: string
  } | null>(null)
  const [limpiando, setLimpiando] = useState(false)
  const [resultado, setResultado] = useState<ResultadoLimpieza | null>(null)
  const [conservacionElegida, setConservacionElegida] = useState<number | null>(null)
  const [cambiandoConservacion, setCambiandoConservacion] = useState(false)
  const exportar = useComando(async (operationId: string, _entrada: undefined) => {
    const archivo = await servicioOrganizacion.exportarAnio(operationId, id)
    guardarArchivo(archivo.blob, archivo.nombre)
    return archivo
  })

  if (vista.error && !vista.datos) {
    return <Aviso tipo="error">{vista.error}</Aviso>
  }
  if (!vista.datos) {
    return <Cargando texto="Preparando la vista previa…" />
  }
  const datos: LimpiezaVistaPrevia = vista.datos
  const anio = resultado?.anio ?? datos.anio
  const limpiado = anio.limpiado_en != null
  const exportaciones: Exportacion[] = datos.exportaciones
  const exportacionElegida =
    ultimaExportacion?.id ?? exportaciones[0]?.id ?? anio.exportacion_id ?? null

  async function alExportar() {
    const archivo = await exportar.enviar(undefined)
    if (archivo) {
      // Cada exportación es un intento nuevo: el siguiente ZIP tendrá otra huella.
      exportar.reiniciar()
      setUltimaExportacion({
        id: archivo.exportacionId,
        huella: archivo.huella,
        nombre: archivo.nombre,
      })
      vista.recargar()
    }
  }

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-5">
      <Link
        to="/organizacion/anios"
        className="inline-flex items-center gap-1 self-start text-sm font-medium text-primario hover:underline"
      >
        <ArrowLeft className="size-4" aria-hidden="true" />
        Años y aulas
      </Link>
      <header>
        <h1 className="text-2xl font-semibold text-texto">Exportar y limpiar el año {anio.anio}</h1>
        <p className="mt-1 text-sm text-texto-suave">
          {fechaLegible(anio.inicio)} – {fechaLegible(anio.fin)} · Antes de limpiar se exportan los
          reportes definitivos y la institución los archiva fuera del sistema. Nada se borra
          automáticamente.
        </p>
      </header>

      {resultado ? (
        <Aviso tipo="exito">
          <p className="font-semibold">Año {anio.anio} limpiado.</p>
          <p>
            {resultado.seudonimizadas} filas de instantáneas seudonimizadas;{' '}
            {Object.values(resultado.borrado).reduce((a, b) => a + b, 0)} registros operativos
            borrados; {resultado.resumen_filas} resúmenes por aula y mes conservados.
          </p>
        </Aviso>
      ) : limpiado ? (
        <Aviso tipo="info">
          Este año ya fue limpiado el {instante(anio.limpiado_en)}. Sus registros operativos se
          borraron y sus instantáneas quedaron sin nombres; no se puede reabrir.
        </Aviso>
      ) : datos.elegible ? (
        <Aviso tipo="aviso">
          Este año es elegible para la limpieza según la política de conservación. La limpieza no se
          puede deshacer.
        </Aviso>
      ) : (
        <Aviso tipo="info">
          {EXPLICACION_NO_ELEGIBLE[datos.motivo_no_elegible ?? 'conservacion']}
          {datos.motivo_no_elegible === 'conservacion'
            ? ` Años cerrados posteriores: ${datos.cerrados_posteriores} de ${datos.requeridos}.`
            : ''}
        </Aviso>
      )}

      <section
        aria-label="Política de conservación"
        className="flex flex-col gap-3 rounded-xl border border-borde bg-superficie p-5"
      >
        <div>
          <h2 className="font-semibold text-texto">Política de conservación</h2>
          <p className="mt-1 text-sm text-texto-suave">
            La institución decide qué años quedan en línea. Vale para todos los años, y un año solo
            se limpia cuando el administrador lo hace: nada se borra por cambiar esta opción.
          </p>
        </div>
        <div className="flex flex-wrap items-end gap-3">
          <label className="flex flex-col gap-1 text-sm font-medium text-texto">
            Se conserva en línea
            <select
              value={conservacionElegida ?? datos.requeridos}
              onChange={(e) => setConservacionElegida(Number(e.target.value))}
              className="rounded-lg border border-borde bg-superficie px-3 py-2 text-sm font-normal"
            >
              {OPCIONES_CONSERVACION.map((opcion) => (
                <option key={opcion.valor} value={opcion.valor}>
                  {opcion.texto}
                </option>
              ))}
            </select>
          </label>
          <Boton
            variante="secundario"
            disabled={conservacionElegida == null || conservacionElegida === datos.requeridos}
            onClick={() => setCambiandoConservacion(true)}
          >
            Cambiar la política
          </Boton>
        </div>
      </section>

      {cambiandoConservacion && conservacionElegida != null ? (
        <DialogoMotivo
          abierto
          titulo="Cambiar la política de conservación"
          descripcion={`Se conservará en línea: ${OPCIONES_CONSERVACION[conservacionElegida]?.texto.toLowerCase()}. El cambio queda en la auditoría con tu nombre y el motivo.`}
          textoBoton="Cambiar la política"
          ejecutar={(_operationId, motivo) =>
            servicioOrganizacion.establecerConservacion(conservacionElegida, motivo)
          }
          alCerrar={() => setCambiandoConservacion(false)}
          alCompletar={() => {
            setCambiandoConservacion(false)
            setConservacionElegida(null)
            vista.recargar()
          }}
        />
      ) : null}

      <section
        aria-label="Vista previa de la limpieza"
        className="grid gap-4 rounded-xl border border-borde bg-superficie p-5 sm:grid-cols-2"
      >
        <div>
          <h2 className="font-semibold text-texto">Se borraría</h2>
          <ul className="mt-2 divide-y divide-borde text-sm">
            {Object.entries(datos.por_borrar).map(([clave, n]) => (
              <li key={clave} className="flex justify-between py-1">
                <span>{ETIQUETA_BORRADO[clave] ?? clave}</span>
                <span className="font-mono">{n}</span>
              </li>
            ))}
            <li className="flex justify-between py-1">
              <span>Filas de instantáneas a seudonimizar</span>
              <span className="font-mono">{datos.por_seudonimizar}</span>
            </li>
          </ul>
        </div>
        <div>
          <h2 className="flex items-center gap-2 font-semibold text-texto">
            <ShieldCheck className="size-4 text-exito" aria-hidden="true" />
            Se conserva
          </h2>
          <p className="mt-2 text-sm text-texto">
            {datos.se_conservan.estudiantes ?? 0} estudiantes con sus documentos, carnets y
            vínculos; {datos.se_conservan.cierres_mensuales ?? 0} cierres mensuales (sin nombres ni
            documentos, con sus celdas); un resumen agregado por aula y mes; las cuentas, la
            auditoría y la configuración.
          </p>
        </div>
      </section>

      {!limpiado && !resultado ? (
        <>
          <section
            aria-label="Paso 1: exportar"
            className="flex flex-col gap-3 rounded-xl border border-borde bg-superficie p-5"
          >
            <h2 className="flex items-center gap-2 font-semibold text-texto">
              <Archive className="size-4 text-primario" aria-hidden="true" />
              Paso 1 · Exportar los reportes definitivos
            </h2>
            <p className="text-sm text-texto-suave">
              Un ZIP con el Excel definitivo de cada aula y mes del año y un resumen con la huella
              de cada archivo. El sistema registra la huella del ZIP; el archivo lo custodia la
              institución (respaldo cifrado con el CIST, Base §12.3).
            </p>
            <div>
              <Boton onClick={alExportar} cargando={exportar.ocupado}>
                <Download className="size-4" aria-hidden="true" />
                Exportar reportes del año
              </Boton>
            </div>
            {exportar.estado.fase === 'error' ? (
              <Aviso tipo="error">{exportar.estado.mensaje}</Aviso>
            ) : null}
            {ultimaExportacion ? (
              <p className="text-sm text-texto">
                Descargado <span className="font-medium">{ultimaExportacion.nombre}</span>. Huella
                SHA-256:{' '}
                <span className="font-mono text-xs break-all">{ultimaExportacion.huella}</span>
              </p>
            ) : null}
            {exportaciones.length > 0 ? (
              <ul className="divide-y divide-borde text-sm" aria-label="Exportaciones registradas">
                {exportaciones.map((e) => (
                  <li key={e.id} className="flex flex-wrap items-center justify-between gap-2 py-1">
                    <span>
                      {instante(e.generada_en)} · {e.archivos} archivos · {tamano(e.bytes)}
                    </span>
                    <span className="font-mono text-xs text-texto-suave">
                      {e.huella.slice(0, 16)}…
                    </span>
                    {e.id === exportacionElegida ? (
                      <Insignia tono="primario">Se usará</Insignia>
                    ) : null}
                  </li>
                ))}
              </ul>
            ) : null}
          </section>

          <section
            aria-label="Paso 2: limpiar"
            className="flex flex-col gap-3 rounded-xl border border-borde bg-superficie p-5"
          >
            <h2 className="flex items-center gap-2 font-semibold text-texto">
              <Eraser className="size-4 text-peligro" aria-hidden="true" />
              Paso 2 · Limpiar el año
            </h2>
            <p className="text-sm text-texto-suave">
              Solo con una exportación de este año archivada fuera del sistema. Exige motivo y queda
              en la auditoría. No se puede deshacer ni reabrir el año después.
            </p>
            {datos.elegible ? (
              <div>
                <Boton
                  variante="peligro"
                  disabled={!exportacionElegida}
                  onClick={() => setLimpiando(true)}
                >
                  <Eraser className="size-4" aria-hidden="true" />
                  Limpiar el año
                </Boton>
              </div>
            ) : null}
          </section>
        </>
      ) : null}

      {limpiando && exportacionElegida ? (
        <DialogoLimpiar
          anio={anio.anio}
          anioId={id}
          exportacionId={exportacionElegida}
          alCerrar={() => setLimpiando(false)}
          alCompletar={(r) => {
            setLimpiando(false)
            setResultado(r)
          }}
        />
      ) : null}
    </div>
  )
}

function DialogoLimpiar({
  anio,
  anioId,
  exportacionId,
  alCerrar,
  alCompletar,
}: {
  anio: number
  anioId: string
  exportacionId: string
  alCerrar: () => void
  alCompletar: (resultado: ResultadoLimpieza) => void
}) {
  const [archivada, setArchivada] = useState(false)
  const [confirmacion, setConfirmacion] = useState('')
  return (
    <DialogoMotivo
      abierto
      titulo={`Limpiar el año ${anio}`}
      descripcion="Se borran los registros operativos del año y las instantáneas quedan sin nombres ni documentos. Los estudiantes, sus carnets y sus vínculos se conservan."
      textoBoton="Limpiar el año"
      peligro
      validar={() =>
        !archivada
          ? 'Confirma que archivaste la exportación fuera del sistema.'
          : confirmacion.trim() !== String(anio)
            ? `Escribe ${anio} para confirmar.`
            : null
      }
      ejecutar={(operationId, motivo) =>
        servicioOrganizacion.limpiarAnio(operationId, anioId, {
          exportacion_id: exportacionId,
          motivo,
          archivada: true,
        })
      }
      alCerrar={alCerrar}
      alCompletar={alCompletar}
    >
      <label className="flex items-start gap-2 text-sm text-texto">
        <input
          type="checkbox"
          checked={archivada}
          onChange={(e) => setArchivada(e.target.checked)}
          className="mt-1 size-4"
        />
        <span>
          Archivé esta exportación fuera del sistema (respaldo custodiado por la institución).
        </span>
      </label>
      <Campo
        etiqueta="Escribe el año para confirmar"
        value={confirmacion}
        onChange={(e) => setConfirmacion(e.target.value)}
        inputMode="numeric"
        maxLength={4}
      />
    </DialogoMotivo>
  )
}
