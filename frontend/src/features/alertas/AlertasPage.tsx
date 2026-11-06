import { Siren } from 'lucide-react'
import { useState } from 'react'
import { Link, useSearchParams } from 'react-router'

import { tieneAlgunRol, useCuenta } from '../../auth/contexto'
import { Aviso } from '../../components/Aviso'
import { Boton } from '../../components/Boton'
import { Cargando } from '../../components/Cargando'
import { EstadoComandoAviso } from '../../components/EstadoComandoAviso'
import { Insignia } from '../../components/Insignia'
import { Selector } from '../../components/Selector'
import { useComando } from '../../hooks/useComando'
import { useConsulta } from '../../hooks/useConsulta'
import { plural } from '../../lib/plural'
import { servicioAlertas, type FiltrosAlertas } from '../../services/alertas'
import {
  ETIQUETA_ESTADO_ALERTA,
  ETIQUETA_NIVEL_ALERTA,
  ETIQUETA_TIPO_ALERTA,
  type Alerta,
  type EstadoAlerta,
  type NivelAlerta,
  type TipoAlerta,
} from '../../types/alertas'
import { useAulas } from '../estudiantes/useAulas'
import { fechaLegible, instanteLegible } from '../organizacion/formato'
import { useAnioElegido } from '../organizacion/useAnioElegido'
import {
  DialogoConfigurarAlertas,
  DialogoDescartarAlerta,
  DialogoRevisarAlerta,
} from './DialogosAlerta'
import { describirCierre, resumenRecalculo, TONO_ESTADO, TONO_NIVEL } from './reglas'

const POR_PAGINA = 20
const ESTADOS: readonly (EstadoAlerta | 'TODAS')[] = [
  'ABIERTA',
  'REVISADA',
  'DESCARTADA',
  'CADUCADA',
  'TODAS',
]

type Accion = { tipo: 'revisar' | 'descartar'; alerta: Alerta } | { tipo: 'configurar' }

/**
 * Bandeja de alertas tempranas de asistencia (F14, RF-ALE-04): patrones que el
 * sistema detecta frente a la línea base de cada estudiante y de su aula, para que
 * una persona los revise. Administrador y auxiliar actúan; el tutor solo lee las
 * de sus aulas (N-205).
 */
export function AlertasPage() {
  const cuenta = useCuenta()
  const actua = tieneAlgunRol(cuenta.roles, ['ADMIN', 'AUXILIAR'])
  const esAdmin = tieneAlgunRol(cuenta.roles, ['ADMIN'])
  const [parametros] = useSearchParams()
  const estudianteId = parametros.get('estudiante') ?? undefined
  const estadoInicial = parametros.get('estado')
  const [estado, setEstado] = useState<EstadoAlerta | 'TODAS'>(
    ESTADOS.find((e) => e === estadoInicial) ?? 'ABIERTA',
  )
  const [tipo, setTipo] = useState<TipoAlerta | ''>('')
  const [nivel, setNivel] = useState<NivelAlerta | ''>('')
  const [aulaId, setAulaId] = useState('')
  const [pagina, setPagina] = useState(0)
  const [accion, setAccion] = useState<Accion | null>(null)
  const [mensaje, setMensaje] = useState<string | null>(null)
  const anios = useAnioElegido()
  const aulas = useAulas(anios.elegido?.id ?? null)

  const filtros: FiltrosAlertas = {
    estado,
    tipo: tipo || undefined,
    nivel: nivel || undefined,
    aula_id: aulaId || undefined,
    estudiante_id: estudianteId,
    limite: POR_PAGINA,
    desplazamiento: pagina * POR_PAGINA,
  }
  const bandeja = useConsulta(`alertas:${JSON.stringify(filtros)}`, (senal) =>
    servicioAlertas.listar(filtros, senal),
  )
  const calculo = useConsulta('alertas-estado', (senal) => servicioAlertas.estado(senal))
  const recalculo = useComando((operationId: string, _entrada: undefined) =>
    servicioAlertas.recalcular(operationId),
  )
  const total = bandeja.datos?.total ?? 0
  const ultima = calculo.datos?.ultima ?? null
  const activa = calculo.datos?.activa ?? true

  function filtrar(cambio: () => void) {
    cambio()
    setPagina(0)
  }

  function hecho(texto: string) {
    setMensaje(texto)
    bandeja.recargar()
  }

  async function recalcular() {
    const resultado = await recalculo.enviar(undefined)
    if (resultado) {
      recalculo.reiniciar()
      hecho(resumenRecalculo(resultado))
      calculo.recargar()
    }
  }

  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-5">
      <div>
        <h1 className="flex items-center gap-2 text-2xl font-semibold text-texto">
          <Siren className="size-6" aria-hidden="true" />
          Alertas de asistencia
          {bandeja.datos && bandeja.datos.abiertas > 0 ? (
            <Insignia tono="aviso">
              {plural(bandeja.datos.abiertas, 'abierta', 'abiertas')}
            </Insignia>
          ) : null}
        </h1>
        <p className="mt-1 text-sm text-texto-suave">
          Patrones de faltas y tardanzas que se salen de lo habitual en cada estudiante o en su
          aula. Son avisos para que una persona revise: no cambian la asistencia, no son una sanción
          y la familia no los ve.
        </p>
      </div>

      <section
        aria-label="Estado del cálculo"
        className="flex flex-col gap-2 rounded-lg border border-borde bg-superficie p-4 text-sm"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-texto">
            {calculo.error
              ? calculo.error
              : !calculo.datos
                ? 'Cargando el estado del cálculo…'
                : ultima
                  ? `Última evaluación: ${instanteLegible(ultima.instante)} · ${ultima.estudiantes} estudiantes y ${ultima.aulas} aulas evaluados · ${ultima.nuevas} nuevas · ${ultima.caducadas} caducadas${
                      ultima.estado === 'FALLO'
                        ? ' · falló'
                        : ultima.estado === 'OMITIDA'
                          ? ' · omitida'
                          : ''
                    }`
                  : 'Todavía no se ejecutó ningún cálculo. Se hace cada noche a las 20:30.'}
          </p>
          <div className="flex flex-wrap gap-2">
            {actua ? (
              <Boton variante="secundario" cargando={recalculo.ocupado} onClick={recalcular}>
                Recalcular ahora
              </Boton>
            ) : null}
            {esAdmin && calculo.datos ? (
              <Boton variante="secundario" onClick={() => setAccion({ tipo: 'configurar' })}>
                {activa ? 'Desactivar las alertas' : 'Activar las alertas'}
              </Boton>
            ) : null}
          </div>
        </div>
        {calculo.datos && !activa ? (
          <Aviso tipo="aviso">
            Las alertas están desactivadas
            {calculo.datos.actualizada_por ? ` por ${calculo.datos.actualizada_por}` : ''} desde el{' '}
            {instanteLegible(calculo.datos.actualizada_en)}: no se abren, actualizan ni caducan.
          </Aviso>
        ) : null}
        <EstadoComandoAviso estado={recalculo.estado} />
        {calculo.datos ? <ComoSeCalcula configuracion={calculo.datos.configuracion} /> : null}
      </section>

      <section
        aria-label="Filtros"
        className="grid gap-3 rounded-lg border border-borde bg-superficie p-4 sm:grid-cols-2 lg:grid-cols-4"
      >
        <Selector
          etiqueta="Estado"
          value={estado}
          onChange={(e) => filtrar(() => setEstado(e.target.value as EstadoAlerta | 'TODAS'))}
        >
          <option value="ABIERTA">Abiertas</option>
          <option value="REVISADA">Revisadas</option>
          <option value="DESCARTADA">Descartadas</option>
          <option value="CADUCADA">Caducadas</option>
          <option value="TODAS">Todas</option>
        </Selector>
        <Selector
          etiqueta="Tipo"
          value={tipo}
          onChange={(e) => filtrar(() => setTipo(e.target.value as TipoAlerta | ''))}
        >
          <option value="">Todos los tipos</option>
          {(Object.keys(ETIQUETA_TIPO_ALERTA) as TipoAlerta[]).map((t) => (
            <option key={t} value={t}>
              {ETIQUETA_TIPO_ALERTA[t]}
            </option>
          ))}
        </Selector>
        <Selector
          etiqueta="Nivel"
          value={nivel}
          onChange={(e) => filtrar(() => setNivel(e.target.value as NivelAlerta | ''))}
        >
          <option value="">Todos los niveles</option>
          <option value="ALTA">Solo altas</option>
          <option value="MEDIA">Solo medias</option>
        </Selector>
        <Selector
          etiqueta="Aula"
          value={aulaId}
          onChange={(e) => filtrar(() => setAulaId(e.target.value))}
        >
          <option value="">Todas las aulas</option>
          {aulas.map((a) => (
            <option key={a.id} value={a.id}>
              {a.nombre}
            </option>
          ))}
        </Selector>
      </section>
      {estudianteId ? (
        <p className="text-sm text-texto-suave">
          Solo las alertas de un estudiante.{' '}
          <Link to="/asistencia/alertas" className="font-medium text-primario hover:underline">
            Ver todas
          </Link>
        </p>
      ) : null}

      {mensaje ? <Aviso tipo="exito">{mensaje}</Aviso> : null}
      {bandeja.error ? <Aviso tipo="error">{bandeja.error}</Aviso> : null}
      {bandeja.cargando && !bandeja.datos ? <Cargando texto="Cargando alertas…" /> : null}
      {bandeja.datos && bandeja.datos.filas.length === 0 ? (
        <p className="rounded-lg border border-borde bg-superficie p-4 text-sm text-texto-suave">
          {estado === 'ABIERTA' && !tipo && !nivel && !aulaId && !estudianteId
            ? 'No hay alertas abiertas.'
            : 'No hay alertas con esos filtros.'}
        </p>
      ) : null}
      {bandeja.datos && bandeja.datos.filas.length > 0 ? (
        <ul className="flex flex-col gap-3">
          {bandeja.datos.filas.map((a) => (
            <li
              key={a.id}
              className="flex flex-col gap-2 rounded-lg border border-borde bg-superficie p-4 text-sm"
            >
              <div className="flex flex-wrap items-center gap-2">
                <Insignia tono={TONO_NIVEL[a.nivel]}>{ETIQUETA_NIVEL_ALERTA[a.nivel]}</Insignia>
                <Insignia tono={TONO_ESTADO[a.estado]}>{ETIQUETA_ESTADO_ALERTA[a.estado]}</Insignia>
                <span className="font-semibold text-texto">{ETIQUETA_TIPO_ALERTA[a.tipo]}</span>
                <span className="text-xs text-texto-suave">
                  {fechaLegible(a.desde)} a {fechaLegible(a.hasta)} · detectada{' '}
                  {instanteLegible(a.detectada_en)}
                </span>
              </div>
              {a.estudiante ? (
                <p>
                  <Link
                    to={`/estudiantes/${a.estudiante.id}`}
                    className="font-medium text-primario hover:underline"
                  >
                    {a.estudiante.apellidos}, {a.estudiante.nombres}
                  </Link>{' '}
                  <span className="text-texto-suave">
                    · {a.estudiante.codigo} · {a.aula.nombre}
                  </span>
                </p>
              ) : (
                <p className="font-medium text-texto">{a.aula.nombre}</p>
              )}
              <p className="text-texto">{a.explicacion}</p>
              {a.cerrada_en ? (
                <p className="text-xs text-texto-suave">{describirCierre(a)}</p>
              ) : null}
              <div className="flex flex-wrap items-center justify-end gap-2">
                <Link
                  to={`/asistencia/alertas/${a.id}`}
                  className="rounded px-2 py-1 text-sm font-medium text-primario hover:underline"
                >
                  Ver detalle
                </Link>
                {actua && a.estado === 'ABIERTA' ? (
                  <>
                    <Boton
                      variante="secundario"
                      onClick={() => setAccion({ tipo: 'revisar', alerta: a })}
                    >
                      Marcar revisada
                    </Boton>
                    <Boton
                      variante="secundario"
                      onClick={() => setAccion({ tipo: 'descartar', alerta: a })}
                    >
                      Descartar
                    </Boton>
                  </>
                ) : null}
              </div>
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

      {accion?.tipo === 'revisar' ? (
        <DialogoRevisarAlerta
          alerta={accion.alerta}
          alCerrar={() => setAccion(null)}
          alCompletar={() => hecho('Alerta marcada como revisada.')}
        />
      ) : null}
      {accion?.tipo === 'descartar' ? (
        <DialogoDescartarAlerta
          alerta={accion.alerta}
          alCerrar={() => setAccion(null)}
          alCompletar={() => hecho('Alerta descartada.')}
        />
      ) : null}
      {accion?.tipo === 'configurar' ? (
        <DialogoConfigurarAlertas
          activa={activa}
          alCerrar={() => setAccion(null)}
          alCompletar={(r) => {
            setMensaje(
              r.activa ? 'Las alertas quedaron activadas.' : 'Las alertas quedaron desactivadas.',
            )
            calculo.recargar()
          }}
        />
      ) : null}
    </div>
  )
}

/** Los parámetros vigentes (N-204), en palabras. Solo cambian por migración. */
function ComoSeCalcula({ configuracion: c }: { configuracion: Record<string, number> }) {
  const unaDeCada = (p: number | undefined) => (p && p > 0 ? Math.round(1 / p) : '—')
  return (
    <details className="text-texto-suave">
      <summary className="cursor-pointer text-sm font-medium text-primario">
        Cómo se calcula
      </summary>
      <ul className="mt-2 flex list-disc flex-col gap-1 pl-5 text-xs">
        <li>
          Cuentan solo los <strong>días evaluables</strong>: lectivos, con el día cerrado y sin
          suspensión. Las faltas y tardanzas justificadas no cuentan; tampoco los días en que faltó
          el {c.aula_dia_atipico_pct} % o más del aula (día atípico).
        </li>
        <li>
          Se comparan los últimos {c.ventana_reciente} días evaluables del estudiante (al menos{' '}
          {c.ventana_reciente_minima}) con su línea base de hasta {c.ventana_base} días anteriores:
          propia desde {c.minimo_base_propia} días; si no los tiene, la de su aula (que necesita al
          menos {c.minimo_base_aula_dias} días cerrados).
        </li>
        <li>
          Se alerta cuando lo reciente pasaría por azar menos de 1 vez de cada{' '}
          {unaDeCada(c.umbral_probabilidad)} con su ritmo habitual o con el de su aula, con al menos{' '}
          {c.minimo_eventos} faltas o tardanzas y al menos {c.factor_minimo} veces lo esperado.
          Nivel alta: menos de 1 vez de cada {unaDeCada(c.umbral_probabilidad_alta)} o{' '}
          {c.eventos_nivel_alta} o más.
        </li>
        <li>
          Racha: {c.racha_minima} o más días evaluables seguidos con falta sin justificar. Aula: sus
          últimos {c.aula_ventana_reciente} días cerrados frente a la media y la desviación de los{' '}
          {c.aula_ventana_base} anteriores.
        </li>
        <li>
          Se evalúa cada noche y al tocar «Recalcular ahora». Una alerta abierta se actualiza con
          cada cálculo y caduca sola si el patrón deja de cumplirse (por ejemplo, al registrar una
          justificación).
        </li>
      </ul>
    </details>
  )
}
