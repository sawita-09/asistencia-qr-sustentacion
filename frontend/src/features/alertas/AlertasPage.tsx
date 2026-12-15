import { ArrowRight, Check, RefreshCw, Siren } from 'lucide-react'
import { useState } from 'react'
import { Link, useSearchParams } from 'react-router'

import { tieneAlgunRol, useCuenta } from '../../auth/contexto'
import { Aviso } from '../../components/Aviso'
import { BarraFiltros } from '../../components/BarraFiltros'
import { Boton } from '../../components/Boton'
import { Cargando } from '../../components/Cargando'
import { EncabezadoPagina, TituloSeccion } from '../../components/EncabezadoPagina'
import { EstadoComandoAviso } from '../../components/EstadoComandoAviso'
import { Insignia } from '../../components/Insignia'
import { BotonesAula } from '../../components/BotonesAula'
import { Selector } from '../../components/Selector'
import { useComando } from '../../hooks/useComando'
import { useConsulta } from '../../hooks/useConsulta'
import { plural } from '../../lib/plural'
import { servicioAlertas, type FiltrosAlertas } from '../../services/alertas'
import {
  ETIQUETA_ESTADO_ALERTA,
  ETIQUETA_NIVEL_ALERTA,
  ETIQUETA_TIPO_ALERTA,
  TIPOS_SOLO_GESTION,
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
import { leerValorAula } from '../../lib/filtroAula'
import { useMisAulas } from '../../hooks/useMisAulas'
import { SinResultados } from '../../components/SinResultados'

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
 * de sus aulas (N-205). Diseño de la maqueta de la usuaria (10-11-2026): cifras de la última
 * evaluación, filtros y tarjetas con las acciones a la vista.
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
  // `?tipo=RACHA_FALTAS`: el asistente abre la bandeja ya filtrada (05-12-2026).
  const tipoInicial = parametros.get('tipo')
  const [tipo, setTipo] = useState<TipoAlerta | ''>(
    (Object.keys(ETIQUETA_TIPO_ALERTA) as TipoAlerta[]).find((t) => t === tipoInicial) ?? '',
  )
  const [nivel, setNivel] = useState<NivelAlerta | ''>('')
  const [aulaId, setAulaId] = useState('')
  const [pagina, setPagina] = useState(0)
  const [accion, setAccion] = useState<Accion | null>(null)
  const [mensaje, setMensaje] = useState<string | null>(null)
  const [fallo, setFallo] = useState<string | null>(null)
  const anios = useAnioElegido()
  const misAulas = useMisAulas()
  const aulas = useAulas(anios.elegido?.id ?? null, { soloTutoria: true })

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
      // Un cálculo fallido responde 200 con estado FALLO: no es un «hecho» (salía en verde).
      if (resultado.estado === 'FALLO') {
        setMensaje(null)
        setFallo(resumenRecalculo(resultado))
      } else {
        setFallo(null)
        hecho(resumenRecalculo(resultado))
      }
      calculo.recargar()
    }
  }

  function quitarFiltros() {
    filtrar(() => {
      setEstado('ABIERTA')
      setTipo('')
      setNivel('')
      setAulaId('')
    })
  }

  return (
    <div className="mx-auto flex max-w-pagina flex-col gap-5">
      <EncabezadoPagina
        Icono={Siren}
        titulo="Alertas de asistencia"
        insignia={
          bandeja.datos && bandeja.datos.abiertas > 0 ? (
            <Insignia tono="aviso">
              {plural(bandeja.datos.abiertas, 'abierta', 'abiertas')}
            </Insignia>
          ) : null
        }
        descripcion="Lo que se sale de lo habitual en cada estudiante o en su aula, y los patrones que se repiten (un día de la semana, faltar juntos)."
      />
      <Aviso tipo="info">
        Son avisos para que una persona revise: no cambian la asistencia, no son una sanción y la
        familia no los ve.
      </Aviso>

      <section
        aria-label="Estado del cálculo"
        className="flex flex-col gap-3 rounded-xl border border-borde bg-superficie p-4 text-sm"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="flex flex-wrap items-baseline gap-x-6 gap-y-1">
            <span className="font-semibold text-texto">Última evaluación</span>
            <span className="text-texto-suave">
              {calculo.error
                ? calculo.error
                : !calculo.datos
                  ? 'Cargando el estado del cálculo…'
                  : ultima
                    ? `${instanteLegible(ultima.instante)}${
                        ultima.estado === 'FALLO'
                          ? ' · falló'
                          : ultima.estado === 'OMITIDA'
                            ? ' · omitida'
                            : ''
                      }`
                    : 'Todavía no se ejecutó ningún cálculo. Se hace cada noche a las 20:30.'}
            </span>
          </p>
          <div className="flex flex-wrap gap-2">
            {actua ? (
              <Boton variante="secundario" cargando={recalculo.ocupado} onClick={recalcular}>
                <RefreshCw className="size-4" aria-hidden="true" />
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
        {ultima ? (
          <dl className="grid grid-cols-2 gap-y-3 sm:grid-cols-4 sm:divide-x sm:divide-borde">
            <Cifra valor={ultima.estudiantes} texto="Estudiantes evaluados" />
            <Cifra valor={ultima.aulas} texto="Aulas evaluadas" />
            <Cifra valor={ultima.nuevas} texto="Nuevas" />
            <Cifra valor={ultima.caducadas} texto="Caducadas" />
          </dl>
        ) : null}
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

      {/* Sin buscador: la bandeja viene por páginas y buscar solo en la visible engañaría. */}
      <BarraFiltros
        hayFiltros={estado !== 'ABIERTA' || Boolean(tipo || nivel || aulaId)}
        alQuitar={quitarFiltros}
        resumen={bandeja.datos ? `${plural(total, 'alerta', 'alertas')} con estos filtros.` : null}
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
          {(Object.keys(ETIQUETA_TIPO_ALERTA) as TipoAlerta[])
            .filter((t) => actua || !TIPOS_SOLO_GESTION.includes(t))
            .map((t) => (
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
        <div className="col-span-full">
          <BotonesAula
            aulas={aulas}
            valor={aulaId ? `a:${aulaId}` : ''}
            alCambiar={(valor) => filtrar(() => setAulaId(leerValorAula(valor).aulaId))}
            conGrados={false}
            misAulas={misAulas}
          />
        </div>
      </BarraFiltros>
      {!estudianteId && estado !== 'ABIERTA' && estado !== 'CADUCADA' ? (
        <p className="text-xs text-texto-suave">
          Las revisadas o descartadas hace más de 30 días ya no salen aquí: se ven en la ficha del
          estudiante.
        </p>
      ) : null}
      {estudianteId ? (
        <p className="text-sm text-texto-suave">
          Solo las alertas de un estudiante.{' '}
          <Link to="/asistencia/alertas" className="font-medium text-primario hover:underline">
            Ver todas
          </Link>
        </p>
      ) : null}

      {mensaje ? <Aviso tipo="exito">{mensaje}</Aviso> : null}
      {fallo ? <Aviso tipo="error">{fallo}</Aviso> : null}
      {bandeja.error ? <Aviso tipo="error">{bandeja.error}</Aviso> : null}
      {bandeja.cargando && !bandeja.datos ? <Cargando texto="Cargando alertas…" /> : null}
      {bandeja.datos ? (
        <section aria-labelledby="titulo-alertas" className="flex flex-col gap-3">
          <TituloSeccion
            id="titulo-alertas"
            titulo={estado === 'ABIERTA' ? 'Alertas para revisar' : 'Alertas'}
            total={
              estado === 'ABIERTA'
                ? plural(total, 'abierta', 'abiertas')
                : plural(total, 'alerta', 'alertas')
            }
          />
          {bandeja.datos.filas.length === 0 ? (
            estado === 'ABIERTA' && !tipo && !nivel && !aulaId && !estudianteId ? (
              <SinResultados>No hay alertas abiertas.</SinResultados>
            ) : (
              <SinResultados alQuitar={estudianteId ? null : quitarFiltros}>
                No hay alertas con esos filtros.
              </SinResultados>
            )
          ) : (
            <ul className="flex flex-col gap-3">
              {bandeja.datos.filas.map((a) => (
                <TarjetaAlerta
                  key={a.id}
                  alerta={a}
                  actua={actua}
                  alRevisar={() => setAccion({ tipo: 'revisar', alerta: a })}
                  alDescartar={() => setAccion({ tipo: 'descartar', alerta: a })}
                />
              ))}
            </ul>
          )}
          {bandeja.datos.filas.length > 0 ? (
            <p className="text-xs text-texto-suave">
              Mostrando {pagina * POR_PAGINA + 1}
              {bandeja.datos.filas.length > 1
                ? ` a ${pagina * POR_PAGINA + bandeja.datos.filas.length}`
                : ''}{' '}
              de {plural(total, 'alerta', 'alertas')}
            </p>
          ) : null}
        </section>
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

function Cifra({ valor, texto }: { valor: number; texto: string }) {
  return (
    <div className="flex flex-col-reverse px-0 sm:px-4 sm:first:pl-0">
      <dt className="text-xs text-texto-suave">{texto}</dt>
      <dd className="text-2xl font-semibold text-texto">{valor}</dd>
    </div>
  )
}

function TarjetaAlerta({
  alerta: a,
  actua,
  alRevisar,
  alDescartar,
}: {
  alerta: Alerta
  actua: boolean
  alRevisar: () => void
  alDescartar: () => void
}) {
  return (
    <li className="flex flex-col gap-3 rounded-xl border border-borde bg-superficie p-4 text-sm sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-base font-semibold text-texto">{ETIQUETA_TIPO_ALERTA[a.tipo]}</p>
          {a.estudiante ? (
            <p className="mt-0.5">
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
            <p className="mt-0.5 font-medium text-texto">{a.aula.nombre}</p>
          )}
        </div>
        <div className="flex flex-col items-end gap-1">
          <div className="flex gap-2">
            <Insignia tono={TONO_NIVEL[a.nivel]}>{ETIQUETA_NIVEL_ALERTA[a.nivel]}</Insignia>
            <Insignia tono={TONO_ESTADO[a.estado]}>{ETIQUETA_ESTADO_ALERTA[a.estado]}</Insignia>
          </div>
          <span className="text-xs text-texto-suave">
            {fechaLegible(a.desde)} a {fechaLegible(a.hasta)} · detectada{' '}
            {instanteLegible(a.detectada_en)}
          </span>
        </div>
      </div>
      <p className="text-texto">{a.explicacion}</p>
      {a.cerrada_en ? <p className="text-xs text-texto-suave">{describirCierre(a)}</p> : null}
      <div className="flex flex-wrap items-center justify-end gap-2">
        <Link
          to={`/asistencia/alertas/${a.id}`}
          className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-borde bg-superficie px-4 text-sm font-medium text-texto hover:bg-primario-suave"
        >
          Ver detalle
          <ArrowRight className="size-4" aria-hidden="true" />
        </Link>
        {actua && a.estado === 'ABIERTA' ? (
          <>
            <Boton onClick={alRevisar}>
              <Check className="size-4" aria-hidden="true" />
              Marcar revisada
            </Boton>
            <Boton variante="secundario" onClick={alDescartar} className="text-peligro!">
              Descartar
            </Boton>
          </>
        ) : null}
      </div>
    </li>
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
          Racha: {c.racha_minima} o más días evaluables seguidos con falta sin justificar; si se
          marcó revisada, vuelve a avisar cada día que crece y termina cuando el estudiante asiste.
          Aula: sus últimos {c.aula_ventana_reciente} días cerrados frente a la media y la
          desviación de los {c.aula_ventana_base} anteriores.
        </li>
        {c.patron_ventana_dias ? (
          <li>
            Patrones (día de la semana y faltar juntos): sobre los últimos {c.patron_ventana_dias}{' '}
            días evaluables, de lunes a viernes. Un día de la semana con al menos{' '}
            {c.patron_minimo_dias} días y {c.minimo_eventos} faltas o tardanzas, el doble de lo
            esperado y menos de 1 vez de cada {unaDeCada(c.patron_umbral)} por azar (ya contando que
            se revisan los cinco días). Faltar juntos: al menos {c.juntos_minimo} veces el mismo día
            y menos de 1 vez de cada {unaDeCada(c.juntos_umbral)} por azar (ya contando todos los
            pares del aula). Revisado o descartado, un patrón no vuelve a abrirse en{' '}
            {c.patron_silencio_dias} días.
          </li>
        ) : null}
        <li>
          Se evalúa cada noche y al tocar «Recalcular ahora». Una alerta abierta se actualiza con
          cada cálculo y caduca sola si el patrón deja de cumplirse (por ejemplo, al registrar una
          justificación).
        </li>
      </ul>
    </details>
  )
}
