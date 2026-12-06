import { UserCheck } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router'

import { Aviso } from '../../components/Aviso'
import { Boton } from '../../components/Boton'
import { Campo } from '../../components/Campo'
import { Cargando } from '../../components/Cargando'
import { Insignia } from '../../components/Insignia'
import { BotonesAula } from '../../components/BotonesAula'
import { Selector } from '../../components/Selector'
import { REFRESCO_AUTOMATICO_MS, useConsulta } from '../../hooks/useConsulta'
import { plural } from '../../lib/plural'
import { servicioVinculos } from '../../services/vinculos'
import { ETIQUETA_PARENTESCO, requiereAutorizacion, type EstadoVinculo } from '../../types/familia'
import { ETIQUETA_ESTADO_SOLICITUD, type ConteosVinculos } from '../../types/vinculos'
import { useAulas } from '../estudiantes/useAulas'
import { useAnioElegido } from '../organizacion/useAnioElegido'
import { instanteLegible } from '../organizacion/formato'
import { leerValorAula } from '../../lib/filtroAula'
import { useMisAulas } from '../../hooks/useMisAulas'

const POR_PAGINA = 30
/** N-182: una caja por estado, en este orden. */
const CAJAS: [EstadoVinculo, keyof ConteosVinculos, string][] = [
  ['PENDIENTE', 'pendientes', 'Pendientes'],
  ['APROBADO', 'aprobados', 'Aprobadas'],
  ['RECHAZADO', 'rechazados', 'Rechazadas'],
  ['REVOCADO', 'revocados', 'Revocadas'],
  ['RETIRADO', 'retirados', 'Retiradas'],
]
/** N-124: orientación de cinco días hábiles. */
const DIAS_ORIENTACION = 5

/**
 * Bandeja de solicitudes de apoderados (RF-APO-03, N-124, N-125): administrador y
 * auxiliar. Las pendientes van de la más antigua a la más reciente.
 */
export function SolicitudesApoderadosPage() {
  const [estado, setEstado] = useState<EstadoVinculo | 'TODOS'>('PENDIENTE')
  const [buscar, setBuscar] = useState('')
  const [aulaId, setAulaId] = useState('')
  const [pagina, setPagina] = useState(0)
  const anios = useAnioElegido()
  const misAulas = useMisAulas()
  const aulas = useAulas(anios.elegido?.id ?? null, { soloTutoria: true })
  const filtros = {
    estado,
    buscar: buscar.trim() || undefined,
    aula_id: aulaId || undefined,
    limite: POR_PAGINA,
    desplazamiento: pagina * POR_PAGINA,
  }
  const bandeja = useConsulta(
    `vinculos:${JSON.stringify(filtros)}`,
    (senal) => servicioVinculos.listar(filtros, senal),
    { refrescarCadaMs: REFRESCO_AUTOMATICO_MS },
  )
  const total = bandeja.datos?.total ?? 0

  return (
    <div className="mx-auto flex max-w-pagina flex-col gap-5">
      <div>
        <h1
          className="flex items-center gap-2 text-2xl font-semibold text-texto"
          data-ayuda="pantalla:solicitudes-apoderados:titulo"
        >
          <UserCheck className="size-6" aria-hidden="true" />
          Solicitudes de apoderados
          {bandeja.datos && bandeja.datos.pendientes > 0 ? (
            <Insignia tono="aviso">
              {plural(bandeja.datos.pendientes, 'pendiente', 'pendientes')}
            </Insignia>
          ) : null}
        </h1>
        <p className="mt-1 text-sm text-texto-suave">
          Madres, padres y apoderados que piden ver la asistencia de un estudiante. Antes de
          aprobar, confirma que de verdad es su apoderado.
        </p>
      </div>

      {bandeja.datos ? (
        <div
          role="group"
          aria-label="Solicitudes por estado"
          data-ayuda="pantalla:solicitudes-apoderados:cajas"
          className="grid grid-cols-2 gap-3 sm:grid-cols-5"
        >
          {CAJAS.map(([valor, clave, texto]) => (
            <button
              key={valor}
              type="button"
              aria-pressed={estado === valor}
              onClick={() => {
                // Tocar una caja filtra por ese estado y limpia la búsqueda (N-182).
                setEstado(valor)
                setBuscar('')
                setPagina(0)
              }}
              className={`flex flex-col gap-1 rounded-lg border p-3 text-left ${
                estado === valor
                  ? 'border-primario bg-primario-suave'
                  : 'border-borde bg-superficie hover:bg-fondo'
              }`}
            >
              <span className="text-xs font-medium text-texto-suave">{texto}</span>
              <span className="text-2xl font-semibold text-texto">
                {bandeja.datos?.conteos[clave] ?? 0}
              </span>
            </button>
          ))}
        </div>
      ) : null}

      <div
        className="grid gap-4 rounded-lg border border-borde bg-superficie p-4 sm:grid-cols-3"
        data-ayuda="pantalla:solicitudes-apoderados:filtros"
      >
        <Selector
          etiqueta="Estado"
          value={estado}
          onChange={(e) => {
            setEstado(e.target.value as EstadoVinculo | 'TODOS')
            setPagina(0)
          }}
        >
          {(Object.keys(ETIQUETA_ESTADO_SOLICITUD) as EstadoVinculo[]).map((e) => (
            <option key={e} value={e}>
              {ETIQUETA_ESTADO_SOLICITUD[e]}
            </option>
          ))}
          <option value="TODOS">Todas</option>
        </Selector>
        <Campo
          etiqueta="Buscar"
          value={buscar}
          onChange={(e) => {
            setBuscar(e.target.value)
            setPagina(0)
          }}
          placeholder="Apoderado, estudiante o N.º de carnet"
          maxLength={100}
        />
        <div className="col-span-full">
          <BotonesAula
            aulas={aulas}
            valor={aulaId ? `a:${aulaId}` : ''}
            alCambiar={(valor) => {
              setAulaId(leerValorAula(valor).aulaId)
              setPagina(0)
            }}
            conGrados={false}
            misAulas={misAulas}
          />
        </div>
      </div>

      {bandeja.error ? <Aviso tipo="error">{bandeja.error}</Aviso> : null}
      {bandeja.cargando && !bandeja.datos ? <Cargando texto="Cargando solicitudes…" /> : null}
      {bandeja.datos && bandeja.datos.filas.length === 0 ? (
        <p className="rounded-lg border border-borde bg-superficie p-4 text-sm text-texto-suave">
          {estado === 'PENDIENTE' ? 'No hay solicitudes pendientes.' : 'No hay solicitudes.'}
        </p>
      ) : null}

      {bandeja.datos && bandeja.datos.filas.length > 0 ? (
        <ul
          className="flex flex-col gap-3"
          aria-label="Solicitudes"
          data-ayuda="pantalla:solicitudes-apoderados:lista"
        >
          {bandeja.datos.filas.map((f) => (
            <li
              key={f.id}
              className="flex flex-col gap-2 rounded-lg border border-borde bg-superficie p-4 text-sm sm:flex-row sm:items-center sm:justify-between"
            >
              <div className="flex flex-col gap-1">
                <div className="flex flex-wrap items-center gap-2">
                  <Insignia tono={f.estado === 'PENDIENTE' ? 'aviso' : 'neutro'}>
                    {ETIQUETA_ESTADO_SOLICITUD[f.estado]}
                  </Insignia>
                  <span className="font-semibold text-texto">{f.solicitante}</span>
                  <span className="text-texto-suave">
                    ·{' '}
                    {f.parentesco === 'OTRO'
                      ? f.parentesco_otro
                      : ETIQUETA_PARENTESCO[f.parentesco]}{' '}
                    de {f.estudiante.apellidos}, {f.estudiante.nombres} ({f.estudiante.codigo})
                  </span>
                </div>
                <p className="text-xs text-texto-suave">
                  Indicó {f.grado}.º {f.seccion} · enviada {instanteLegible(f.solicitado_en)}
                  {f.dias_habiles_espera !== null
                    ? ` · ${plural(f.dias_habiles_espera, 'día hábil', 'días hábiles')} de espera`
                    : ''}
                </p>
                <div className="flex flex-wrap gap-2">
                  {f.dias_habiles_espera !== null && f.dias_habiles_espera > DIAS_ORIENTACION ? (
                    <Insignia tono="peligro">Más de {DIAS_ORIENTACION} días hábiles</Insignia>
                  ) : null}
                  {f.propia ? (
                    <Insignia tono="primario">Tu solicitud: la aprueba otra persona</Insignia>
                  ) : null}
                  {f.posible_duplicado ? <Insignia tono="aviso">Posible duplicado</Insignia> : null}
                  {f.estado === 'PENDIENTE' && requiereAutorizacion(f.parentesco) ? (
                    <Insignia tono="peligro">
                      No es padre, madre ni tutor: pide la autorización escrita
                    </Insignia>
                  ) : null}
                </div>
              </div>
              <Link
                to={`/apoderados/solicitudes/${f.id}`}
                className="inline-flex min-h-11 shrink-0 items-center rounded-lg px-3 text-sm font-medium text-primario hover:underline"
              >
                {f.estado === 'PENDIENTE' && !f.propia ? 'Revisar' : 'Ver detalle'}
              </Link>
            </li>
          ))}
        </ul>
      ) : null}

      {total > POR_PAGINA ? (
        <nav className="flex items-center justify-between text-sm" aria-label="Páginas">
          <Boton
            variante="secundario"
            disabled={pagina === 0}
            onClick={() => setPagina((p) => p - 1)}
          >
            Anterior
          </Boton>
          <span className="text-texto-suave">
            Página {pagina + 1} de {Math.ceil(total / POR_PAGINA)}
          </span>
          <Boton
            variante="secundario"
            disabled={(pagina + 1) * POR_PAGINA >= total}
            onClick={() => setPagina((p) => p + 1)}
          >
            Siguiente
          </Boton>
        </nav>
      ) : null}
    </div>
  )
}
