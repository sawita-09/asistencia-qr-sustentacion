import { Download, FileSpreadsheet } from 'lucide-react'
import { useState } from 'react'

import { Aviso } from '../../components/Aviso'
import { Boton } from '../../components/Boton'
import { Cargando } from '../../components/Cargando'
import { Insignia } from '../../components/Insignia'
import { Selector } from '../../components/Selector'
import { useConsulta } from '../../hooks/useConsulta'
import { guardarArchivo } from '../../lib/archivos'
import { ErrorApi } from '../../services/api'
import { servicioReportes, type FiltrosReporte } from '../../services/reportes'
import { ETIQUETA_SOMBRA, type Sombra } from '../../types/reportes'
import { useAulas } from '../estudiantes/useAulas'
import { mesesDelAnio, mesPorDefecto, nombreMes } from '../mensual/meses'
import { hoyIso, instanteLegible } from '../organizacion/formato'
import { SelectorAnio } from '../organizacion/SelectorAnio'
import { useAnioElegido } from '../organizacion/useAnioElegido'
import { FONDO } from './estilos'
import { TablaReporte } from './TablaReporte'

const LEYENDA_SIMBOLOS: [string, string][] = [
  ['.', 'Asistió'],
  ['F', 'Faltó'],
  ['T', 'Tardanza'],
  ['J', 'Falta justificada'],
  ['U', 'Tardanza justificada'],
]

/**
 * Reporte mensual (RF-REP-01 a 03): la matriz de cada aula en pantalla y su
 * Excel con la plantilla de los auxiliares. Con el mes abierto es PRELIMINAR;
 * cerrado, sale de su versión (definitivo). ADMIN y AUXILIAR.
 */
export function ReporteMensualPage() {
  const anios = useAnioElegido()
  const anio = anios.elegido
  const aulas = useAulas(anio?.id ?? null)
  const [mesElegido, setMesElegido] = useState<string | null>(null)
  const [alcance, setAlcance] = useState<FiltrosReporte['alcance']>('AULA')
  const [aulaId, setAulaId] = useState('')
  const [grado, setGrado] = useState('1')
  const [descargando, setDescargando] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const mes = mesElegido ?? (anio ? mesPorDefecto(anio, hoyIso()) : null)
  const filtros: FiltrosReporte | null = mes
    ? {
        mes,
        alcance,
        aula_id: alcance === 'AULA' ? aulaId || undefined : undefined,
        grado: alcance === 'GRADO' ? Number(grado) : undefined,
      }
    : null
  const listo = filtros !== null && (alcance !== 'AULA' || Boolean(aulaId))
  const reporte = useConsulta(
    `reporte:${JSON.stringify(filtros)}`,
    (senal) =>
      listo && filtros ? servicioReportes.mensual(filtros, senal) : Promise.resolve(null),
    { soloDeEstaClave: true },
  )
  const preliminar = reporte.datos?.aulas.some((a) => a.tipo === 'PRELIMINAR') ?? false

  async function exportar() {
    if (!filtros) return
    setDescargando(true)
    setError(null)
    try {
      const { blob, nombre } = await servicioReportes.mensualExcel(filtros)
      guardarArchivo(blob, nombre)
    } catch (e) {
      setError(e instanceof ErrorApi ? e.message : 'No se pudo generar el Excel.')
    } finally {
      setDescargando(false)
    }
  }

  return (
    <div className="mx-auto flex max-w-pagina flex-col gap-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-semibold text-texto">
            <FileSpreadsheet className="size-6" aria-hidden="true" />
            Reporte mensual
          </h1>
          <p className="mt-1 text-sm text-texto-suave">
            Informe de asistencia con la plantilla de los auxiliares. Mientras el mes esté abierto
            es preliminar; al cerrarlo, sale de su versión definitiva.
          </p>
        </div>
        <Boton
          onClick={exportar}
          cargando={descargando}
          disabled={!reporte.datos || reporte.datos.aulas.length === 0}
        >
          <Download className="size-4" aria-hidden="true" />
          Descargar Excel{preliminar ? ' (preliminar)' : ''}
        </Boton>
      </div>

      <section className="grilla-filtros rounded-xl border border-borde bg-superficie p-4">
        <SelectorAnio
          anios={anios.anios}
          elegido={anio}
          alElegir={(id) => {
            anios.elegir(id)
            setMesElegido(null)
            setAulaId('')
          }}
        />
        <Selector etiqueta="Mes" value={mes ?? ''} onChange={(e) => setMesElegido(e.target.value)}>
          {(anio ? mesesDelAnio(anio) : []).map((m) => (
            <option key={m} value={m}>
              {nombreMes(m)}
            </option>
          ))}
        </Selector>
        <Selector
          etiqueta="Alcance"
          value={alcance}
          onChange={(e) => setAlcance(e.target.value as FiltrosReporte['alcance'])}
        >
          <option value="AULA">Un aula</option>
          <option value="GRADO">Un grado (una hoja por aula)</option>
          <option value="SECUNDARIA">Toda la secundaria (una hoja por aula)</option>
        </Selector>
        {alcance === 'AULA' ? (
          <Selector etiqueta="Aula" value={aulaId} onChange={(e) => setAulaId(e.target.value)}>
            <option value="">Elige un aula</option>
            {aulas.map((a) => (
              <option key={a.id} value={a.id}>
                {a.nombre}
              </option>
            ))}
          </Selector>
        ) : alcance === 'GRADO' ? (
          <Selector etiqueta="Grado" value={grado} onChange={(e) => setGrado(e.target.value)}>
            {[1, 2, 3, 4, 5].map((g) => (
              <option key={g} value={g}>
                {g}.º grado
              </option>
            ))}
          </Selector>
        ) : null}
      </section>

      {error ? <Aviso tipo="error">{error}</Aviso> : null}
      {reporte.error ? <Aviso tipo="error">{reporte.error}</Aviso> : null}
      {!listo ? (
        <p className="text-sm text-texto-suave">Elige un aula para ver su reporte.</p>
      ) : null}
      {listo && reporte.cargando && !reporte.datos ? (
        <Cargando texto="Preparando el reporte…" />
      ) : null}
      {preliminar ? (
        <Aviso tipo="aviso">
          Preliminar: el mes aún no está cerrado. Un día en blanco todavía no tiene cierre y «P» es
          una presencia sin puntualidad.
        </Aviso>
      ) : null}

      {reporte.datos?.aulas.map((a) => (
        <section
          key={a.aula_id}
          aria-label={`Reporte de ${a.aula}`}
          className="flex flex-col gap-2"
        >
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-lg font-semibold text-texto">
              {a.grado_nombre} «{a.seccion}» · {mes ? nombreMes(mes) : ''}
            </h2>
            {a.tipo === 'DEFINITIVO' ? (
              <Insignia tono="exito">Definitivo · versión {a.version}</Insignia>
            ) : (
              <Insignia tono="aviso">PRELIMINAR</Insignia>
            )}
            {a.cerrado_en ? (
              <span className="text-xs text-texto-suave">
                cerrado {instanteLegible(a.cerrado_en)}
              </span>
            ) : null}
          </div>
          {a.filas.length === 0 ? (
            <p className="text-sm text-texto-suave">Sin estudiantes en el mes.</p>
          ) : (
            <TablaReporte aula={a} />
          )}
        </section>
      ))}

      {reporte.datos && reporte.datos.aulas.length > 0 ? (
        <ul
          className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-texto-suave"
          aria-label="Leyenda"
        >
          {LEYENDA_SIMBOLOS.map(([s, t]) => (
            <li key={s}>
              <strong className="text-texto">{s}</strong> {t}
            </li>
          ))}
          {(Object.keys(ETIQUETA_SOMBRA) as Sombra[]).map((z) => (
            <li key={z} className="flex items-center gap-1">
              <span
                className={`inline-block size-3 rounded-sm border border-borde ${FONDO[z]}`}
                aria-hidden="true"
              />
              {ETIQUETA_SOMBRA[z]}
            </li>
          ))}
          <li>Generado {instanteLegible(reporte.datos.generado_en)}</li>
        </ul>
      ) : null}
    </div>
  )
}
