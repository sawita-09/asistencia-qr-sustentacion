import {
  ArrowRight,
  Clock,
  MessageSquareText,
  MessageSquareWarning,
  Plus,
  School,
} from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router'

import { tieneAlgunRol, useCuenta } from '../../auth/contexto'
import { Aviso } from '../../components/Aviso'
import { BarraFiltros } from '../../components/BarraFiltros'
import { Boton } from '../../components/Boton'
import { Cargando } from '../../components/Cargando'
import { EncabezadoPagina, TituloSeccion } from '../../components/EncabezadoPagina'
import { FiltroPorEstado } from '../../components/FiltroPorEstado'
import { Insignia } from '../../components/Insignia'
import { Selector } from '../../components/Selector'
import { REFRESCO_AUTOMATICO_MS, useConsulta } from '../../hooks/useConsulta'
import { plural } from '../../lib/plural'
import { servicioIncidencias } from '../../services/incidencias'
import {
  ETIQUETA_ESTADO_INCIDENCIA,
  ETIQUETA_VISTA,
  type EstadoIncidencia,
  type Incidencia,
  type ResultadoIncidencia,
  type VistaIncidencias,
} from '../../types/incidencias'
import { DialogoMotivo } from '../organizacion/DialogoMotivo'
import { fechaLegible } from '../organizacion/formato'
import { DialogoIncidencia } from './DialogoIncidencia'
import { coincide, TONO_ESTADO } from './reglas'
import { SinResultados } from '../../components/SinResultados'
import { BotonesAula } from '../../components/BotonesAula'
import { aulasPorNombre, leerValorAula } from '../../lib/filtroAula'

/**
 * Incidencias docentes (§6.12): el docente reporta y sigue sus casos; el
 * auxiliar atiende los que recibe; el administrador ve todos y reasigna
 * (matriz §5). Las acciones de cada caso las indica el servidor.
 * Diseño de la maqueta de la usuaria (10-11-2026): estado en botones, buscador por estudiante
 * o descripción (sobre lo ya cargado) y tarjetas con quién reporta y quién atiende.
 */

export function IncidenciasPage() {
  const { roles } = useCuenta()
  const vistas = (
    [
      ['TODAS', 'ADMIN'],
      ['RECIBIDAS', 'AUXILIAR'],
      ['PROPIAS', 'DOCENTE'],
    ] as const
  )
    .filter(([, rol]) => tieneAlgunRol(roles, [rol]))
    .map(([vista]) => vista)
  const esDocente = tieneAlgunRol(roles, ['DOCENTE'])
  const [vista, setVista] = useState<VistaIncidencias>(vistas[0] ?? 'PROPIAS')
  const [estado, setEstado] = useState<EstadoIncidencia | ''>('')
  const [nueva, setNueva] = useState(false)
  const [asumiendo, setAsumiendo] = useState<Incidencia | null>(null)
  const [mensaje, setMensaje] = useState<{ tipo: 'exito' | 'aviso'; texto: string } | null>(null)

  const filtros = { vista, estado: estado || undefined }
  const lista = useConsulta(
    `incidencias:${vista}|${estado}`,
    (senal) => servicioIncidencias.listar(filtros, senal),
    { refrescarCadaMs: REFRESCO_AUTOMATICO_MS },
  )
  const [buscar, setBuscar] = useState('')
  const [aula, setAula] = useState('')
  const cargadas = lista.datos?.incidencias ?? []
  const aulas = [
    ...new Set(cargadas.map((i) => i.aula.nombre).filter((n): n is string => Boolean(n))),
  ].sort((a, b) => a.localeCompare(b, 'es'))
  const incidencias = cargadas.filter(
    (i) => (!aula || i.aula.nombre === aula) && coincide(i, buscar),
  )
  const hayFiltros = Boolean(estado || aula || buscar || vista !== (vistas[0] ?? 'PROPIAS'))

  function creada(resultado: ResultadoIncidencia) {
    const avisos = resultado.advertencias.map((a) => a.mensaje).join(' ')
    setMensaje(
      avisos
        ? { tipo: 'aviso', texto: `Incidencia enviada. Posible duplicado: ${avisos}` }
        : { tipo: 'exito', texto: 'Incidencia enviada a los auxiliares.' },
    )
    if (vista !== 'PROPIAS' && vistas.includes('PROPIAS')) setVista('PROPIAS')
    lista.recargar()
  }

  function quitarFiltros() {
    setBuscar('')
    setAula('')
    setEstado('')
    setVista(vistas[0] ?? 'PROPIAS')
  }

  return (
    <div className="mx-auto flex max-w-pagina flex-col gap-5">
      <EncabezadoPagina
        Icono={MessageSquareWarning}
        titulo="Incidencias"
        descripcion="Situaciones que un docente comunica a los auxiliares."
        acciones={
          esDocente ? (
            <Boton onClick={() => setNueva(true)}>
              <Plus className="size-4" aria-hidden="true" />
              Reportar incidencia
            </Boton>
          ) : null
        }
      />
      <Aviso tipo="info">No cambian la asistencia ni se envían a las familias.</Aviso>

      <BarraFiltros
        buscar={{
          valor: buscar,
          alCambiar: setBuscar,
          etiqueta: 'Buscar incidencia',
          placeholder: 'Estudiante o descripción',
        }}
        hayFiltros={hayFiltros}
        alQuitar={quitarFiltros}
        resumen={
          lista.datos
            ? `${incidencias.length === cargadas.length ? '' : `Mostrando ${incidencias.length} de `}${plural(cargadas.length, 'incidencia', 'incidencias')}.`
            : null
        }
      >
        {/* Antes no se podía filtrar por aula (bloque B, 05-12-2026). */}
        <div className="col-span-full">
          <BotonesAula
            aulas={aulasPorNombre(aulas)}
            valor={aula ? `a:${aula}` : ''}
            alCambiar={(valor) => setAula(leerValorAula(valor).aulaId)}
            conGrados={false}
          />
        </div>
        {vistas.length > 1 ? (
          <Selector
            etiqueta="Ver"
            value={vista}
            onChange={(e) => setVista(e.target.value as VistaIncidencias)}
          >
            {vistas.map((v) => (
              <option key={v} value={v}>
                {ETIQUETA_VISTA[v]}
              </option>
            ))}
          </Selector>
        ) : null}
        <div className="sm:col-span-2 lg:col-span-4">
          <FiltroPorEstado
            etiqueta="Estado"
            opciones={[
              { valor: '', texto: 'Todos' },
              ...(Object.keys(ETIQUETA_ESTADO_INCIDENCIA) as EstadoIncidencia[]).map((e) => ({
                valor: e,
                texto: ETIQUETA_ESTADO_INCIDENCIA[e],
              })),
            ]}
            valor={estado}
            alCambiar={(valor) => setEstado(valor as EstadoIncidencia | '')}
          />
        </div>
      </BarraFiltros>

      {mensaje ? <Aviso tipo={mensaje.tipo}>{mensaje.texto}</Aviso> : null}
      {lista.error ? <Aviso tipo="error">{lista.error}</Aviso> : null}
      {lista.cargando && !lista.datos ? <Cargando texto="Cargando incidencias…" /> : null}

      {lista.datos ? (
        <section aria-labelledby="titulo-incidencias" className="flex flex-col gap-3">
          <TituloSeccion
            id="titulo-incidencias"
            titulo="Incidencias registradas"
            total={plural(incidencias.length, 'resultado', 'resultados')}
          />
          {incidencias.length === 0 ? (
            <SinResultados alQuitar={buscar || estado || aula ? quitarFiltros : null}>
              {buscar
                ? 'Ninguna incidencia coincide con la búsqueda.'
                : `No hay incidencias${estado || aula ? ' con esos filtros' : ''}.`}
            </SinResultados>
          ) : (
            <ul className="flex flex-col gap-3" aria-label="Incidencias">
              {incidencias.map((i) => (
                <TarjetaIncidencia
                  key={i.id}
                  incidencia={i}
                  conAutor={vista !== 'PROPIAS'}
                  alAsumir={() => setAsumiendo(i)}
                />
              ))}
            </ul>
          )}
          {incidencias.length > 0 ? (
            <p className="text-xs text-texto-suave">
              Mostrando {plural(incidencias.length, 'incidencia', 'incidencias')}
            </p>
          ) : null}
        </section>
      ) : null}

      {nueva ? <DialogoIncidencia alCerrar={() => setNueva(false)} alCompletar={creada} /> : null}
      {asumiendo ? (
        <DialogoMotivo
          abierto
          titulo="Asumir la incidencia"
          descripcion={`${asumiendo.aula.nombre} · ${asumiendo.curso}. Pasarás a ser el único responsable de atenderla y resolverla.`}
          textoBoton="Asumir"
          requiereMotivo={false}
          ejecutar={(operationId) => servicioIncidencias.asumir(operationId, asumiendo.id)}
          alCerrar={() => {
            setAsumiendo(null)
            lista.recargar()
          }}
          alCompletar={() => setMensaje({ tipo: 'exito', texto: 'Asumiste la incidencia.' })}
        />
      ) : null}
    </div>
  )
}

function TarjetaIncidencia({
  incidencia: i,
  conAutor,
  alAsumir,
}: {
  incidencia: Incidencia
  conAutor: boolean
  alAsumir: () => void
}) {
  return (
    <li className="flex flex-col gap-3 rounded-xl border border-borde bg-superficie p-4 text-sm sm:p-5">
      <div className="flex flex-wrap items-center gap-2">
        <Insignia tono={TONO_ESTADO[i.estado]}>{ETIQUETA_ESTADO_INCIDENCIA[i.estado]}</Insignia>
        <span className="inline-flex items-center gap-1.5 rounded bg-fondo px-2 py-0.5 text-xs font-medium text-texto">
          <School className="size-3.5 text-texto-suave" aria-hidden="true" />
          {i.aula.nombre} · {i.curso}
        </span>
        <span className="ml-auto inline-flex items-center gap-1.5 text-xs text-texto-suave">
          <Clock className="size-3.5" aria-hidden="true" />
          {fechaLegible(i.fecha)}, {i.hora.slice(0, 5)}
        </span>
      </div>
      <p className="text-base font-semibold text-texto">
        {i.estudiantes.map((e) => `${e.apellidos}, ${e.nombres}`).join(' · ')}
      </p>
      <p className="flex items-start gap-2 rounded-lg bg-fondo px-3 py-2 text-texto">
        <MessageSquareText className="mt-0.5 size-4 shrink-0 text-texto-suave" aria-hidden="true" />
        <span className="line-clamp-2 whitespace-pre-line">{i.observacion}</span>
      </p>
      <div className="flex flex-col gap-3 border-t border-borde pt-3 sm:flex-row sm:items-end sm:justify-between">
        <div className="flex flex-wrap gap-x-10 gap-y-2">
          {conAutor ? <Dato titulo="Reporta" valor={i.autor.nombre ?? '—'} /> : null}
          {i.responsable ? <Dato titulo="Responsable" valor={i.responsable.nombre ?? '—'} /> : null}
        </div>
        <div className="flex flex-wrap justify-end gap-2">
          {i.acciones?.asumir ? (
            <Boton variante="secundario" onClick={alAsumir}>
              Asumir
            </Boton>
          ) : null}
          <Link
            to={`/incidencias/${i.id}`}
            className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-primario px-4 text-sm font-medium text-sobre-primario hover:bg-primario/90"
          >
            Ver detalle
            <ArrowRight className="size-4" aria-hidden="true" />
          </Link>
        </div>
      </div>
    </li>
  )
}

/** «REPORTA / Nombre»: el texto completo para un lector de pantalla es «Reporta: Nombre». */
function Dato({ titulo, valor }: { titulo: string; valor: string }) {
  return (
    <p className="flex flex-col">
      <span className="text-[11px] font-semibold tracking-wide text-texto-suave uppercase">
        {titulo}
        <span className="sr-only">: </span>
      </span>
      <span className="font-medium text-texto">{valor}</span>
    </p>
  )
}
