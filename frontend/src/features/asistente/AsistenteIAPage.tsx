import { Bot, Download, ThumbsDown, ThumbsUp } from 'lucide-react'
import { useState } from 'react'

import { Aviso } from '../../components/Aviso'
import { Boton } from '../../components/Boton'
import { Cargando } from '../../components/Cargando'
import { EncabezadoPagina, TituloSeccion } from '../../components/EncabezadoPagina'
import { Insignia } from '../../components/Insignia'
import { Selector } from '../../components/Selector'
import { useConsulta } from '../../hooks/useConsulta'
import { guardarArchivo } from '../../lib/archivos'
import { ErrorApi } from '../../services/api'
import { servicioAsistente } from '../../services/asistente'
import {
  ETIQUETA_INTENCION,
  ETIQUETA_PERFIL,
  type PerfilAsistente,
  type PreguntaRegistrada,
} from '../../types/asistente'
import { instanteLegible } from '../organizacion/formato'

const PERFILES: readonly PerfilAsistente[] = ['AUXILIAR', 'TUTOR', 'DOCENTE', 'ADMIN']
const INTENCIONES = Object.keys(ETIQUETA_INTENCION)

const etiqueta = (intencion: string) => ETIQUETA_INTENCION[intencion] ?? intencion

/**
 * Apartado «Asistente IA» del administrador (RF-ASE-14 a 16, N-242, ADR-21): qué pregunta cada
 * persona y cada perfil, corrección de lo que el asistente entendió mal (se usa al instante) y
 * descarga de las frases corregidas para reentrenar el modelo en la PC.
 */
export function AsistenteIAPage() {
  const [perfil, setPerfil] = useState<PerfilAsistente | ''>('')
  const [sinRevisar, setSinRevisar] = useState(false)
  const [mensaje, setMensaje] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [descargando, setDescargando] = useState(false)
  const filtros = { perfil: perfil || null, sin_revisar: sinRevisar }
  const lista = useConsulta(`asistente-preguntas:${JSON.stringify(filtros)}`, (senal) =>
    servicioAsistente.preguntas(filtros, senal),
  )
  const resumen = lista.datos?.resumen

  async function descargarFrases() {
    setDescargando(true)
    setError(null)
    try {
      const { blob, nombre } = await servicioAsistente.frasesCorregidas()
      guardarArchivo(blob, nombre)
    } catch (e) {
      setError(e instanceof ErrorApi ? e.message : 'No se pudo descargar el archivo.')
    } finally {
      setDescargando(false)
    }
  }

  return (
    <div className="mx-auto flex max-w-pagina flex-col gap-5">
      <EncabezadoPagina
        Icono={Bot}
        titulo="Asistente IA"
        descripcion="Qué pregunta el personal, qué entendió el asistente y qué hay que enseñarle."
      />
      <Aviso tipo="info">
        Las preguntas se guardan 90 días, con el nombre del estudiante tapado, y solo las ve la
        administración. El personal lo sabe: la pantalla del asistente lo avisa. Nada sale del
        sistema.
      </Aviso>
      {mensaje ? <Aviso tipo="exito">{mensaje}</Aviso> : null}
      {error ? <Aviso tipo="error">{error}</Aviso> : null}

      {resumen ? (
        <dl className="grid grid-cols-2 gap-3 rounded-xl border border-borde bg-superficie p-4 sm:grid-cols-5">
          <Cifra valor={resumen.total} texto="Preguntas (90 días)" />
          <Cifra valor={resumen.con_frase} texto="Con su frase" />
          <Cifra valor={resumen.sin_revisar} texto="Sin revisar" />
          <Cifra valor={resumen.corregidas} texto="Corregidas" />
          <Cifra valor={resumen.no_sirvio} texto="«No me sirvió»" />
        </dl>
      ) : null}

      <section aria-label="Preguntas de cada perfil" className="flex flex-col gap-3">
        <TituloSeccion titulo="Lo que más pregunta cada perfil (30 días)" />
        <p className="text-sm text-texto-suave">
          Se recomiendan solas como botones a todas las personas del mismo perfil.
        </p>
        <div className="grid gap-3 sm:grid-cols-2">
          {PERFILES.map((p) => (
            <RecomendadasDelPerfil key={p} perfil={p} />
          ))}
        </div>
      </section>

      <section aria-label="Preguntas registradas" className="flex flex-col gap-3">
        <TituloSeccion titulo="Preguntas" />
        <div className="grilla-filtros rounded-xl border border-borde bg-superficie p-4">
          <Selector
            etiqueta="Perfil"
            value={perfil}
            onChange={(e) => setPerfil(e.target.value as PerfilAsistente | '')}
          >
            <option value="">Todos</option>
            {PERFILES.map((p) => (
              <option key={p} value={p}>
                {ETIQUETA_PERFIL[p]}
              </option>
            ))}
          </Selector>
          <label className="flex items-center gap-2 self-end text-sm text-texto">
            <input
              type="checkbox"
              checked={sinRevisar}
              onChange={(e) => setSinRevisar(e.target.checked)}
            />
            Solo las que falta revisar
          </label>
        </div>
        {lista.error ? <Aviso tipo="error">{lista.error}</Aviso> : null}
        {lista.cargando && !lista.datos ? <Cargando /> : null}
        {lista.datos && lista.datos.preguntas.length === 0 ? (
          <p className="text-sm text-texto-suave">No hay preguntas con estos filtros.</p>
        ) : null}
        <ul className="flex flex-col gap-2">
          {lista.datos?.preguntas.map((pregunta) => (
            <FilaPregunta
              key={pregunta.id}
              pregunta={pregunta}
              alCorregir={(texto) => {
                setMensaje(texto)
                lista.recargar()
              }}
            />
          ))}
        </ul>
      </section>

      <section
        aria-label="Entrenar el modelo"
        className="flex flex-col gap-3 rounded-xl border border-borde bg-superficie p-4 text-sm"
      >
        <TituloSeccion titulo="Enseñar al asistente" />
        <p className="text-texto-suave">
          Cada corrección (de 3 palabras o más) se usa enseguida: si alguien pregunta algo muy
          parecido, el asistente responde con lo que marcaste. «Está bien» solo marca la pregunta
          como revisada: no le enseña nada. Para que el modelo aprenda de forma permanente, descarga
          las frases corregidas y reentrénalo en la PC (el archivo no se sube a ningún lado).
        </p>
        <div>
          <Boton variante="secundario" cargando={descargando} onClick={descargarFrases}>
            <Download className="size-4" aria-hidden="true" />
            Descargar frases corregidas
          </Boton>
        </div>
      </section>
    </div>
  )
}

function Cifra({ valor, texto }: { valor: number; texto: string }) {
  return (
    <div className="flex flex-col">
      <dd className="text-2xl font-semibold text-texto">{valor}</dd>
      <dt className="text-xs text-texto-suave">{texto}</dt>
    </div>
  )
}

function RecomendadasDelPerfil({ perfil }: { perfil: PerfilAsistente }) {
  const datos = useConsulta(`asistente-recomendadas:${perfil}`, (senal) =>
    servicioAsistente.recomendadas(perfil, senal),
  )
  return (
    <div className="rounded-xl border border-borde bg-superficie p-4 text-sm">
      <h3 className="mb-2 font-semibold text-texto">{ETIQUETA_PERFIL[perfil]}</h3>
      {datos.error ? <p className="text-peligro">{datos.error}</p> : null}
      {datos.datos && datos.datos.preguntas.length === 0 ? (
        <p className="text-texto-suave">Todavía no hay preguntas de este perfil.</p>
      ) : null}
      <ol className="flex list-decimal flex-col gap-1 pl-5">
        {datos.datos?.preguntas.map((p) => (
          <li key={`${p.intencion}-${JSON.stringify(p.parametros)}`}>
            {p.frase}{' '}
            <span className="text-texto-suave">
              ({p.veces} {p.veces === 1 ? 'vez' : 'veces'}, {p.personas}{' '}
              {p.personas === 1 ? 'persona' : 'personas'})
            </span>
          </li>
        ))}
      </ol>
    </div>
  )
}

function FilaPregunta({
  pregunta,
  alCorregir,
}: {
  pregunta: PreguntaRegistrada
  alCorregir: (mensaje: string) => void
}) {
  const [elegida, setElegida] = useState(pregunta.intencion_correcta ?? pregunta.intencion)
  const [guardando, setGuardando] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const revisada = pregunta.intencion_correcta !== null
  const mal = revisada && pregunta.intencion_correcta !== pregunta.intencion

  async function guardar() {
    setGuardando(true)
    setError(null)
    try {
      const resultado = await servicioAsistente.corregir(pregunta.id, elegida)
      // «Está bien» solo la marca como revisada; el asistente aprende solo de las correcciones
      // de 3 palabras o más (hallazgo 20).
      alCorregir(
        elegida === pregunta.intencion
          ? 'Marcada como bien entendida.'
          : resultado.ensena === false
            ? `Corregida: «${etiqueta(elegida)}». Es muy corta para enseñarle al asistente (menos de 3 palabras).`
            : `Corregida: «${etiqueta(elegida)}». El asistente ya la usa.`,
      )
    } catch (e) {
      setError(e instanceof ErrorApi ? e.message : 'No se pudo guardar la corrección.')
    } finally {
      setGuardando(false)
    }
  }

  return (
    <li className="flex flex-col gap-2 rounded-xl border border-borde bg-superficie p-3 text-sm">
      <div className="flex flex-wrap items-center gap-2 text-xs text-texto-suave">
        <span>{instanteLegible(pregunta.creado_en)}</span>
        <span className="font-medium text-texto">{pregunta.persona}</span>
        {pregunta.perfil ? <Insignia>{ETIQUETA_PERFIL[pregunta.perfil]}</Insignia> : null}
        {pregunta.util === true ? (
          <span className="inline-flex items-center gap-1 text-exito">
            <ThumbsUp className="size-3" aria-hidden="true" /> Le sirvió
          </span>
        ) : pregunta.util === false ? (
          <span className="inline-flex items-center gap-1 text-peligro">
            <ThumbsDown className="size-3" aria-hidden="true" /> No le sirvió
          </span>
        ) : null}
      </div>
      <p className="text-base text-texto">
        {pregunta.frase ?? <span className="italic text-texto-suave">(frase ya borrada)</span>}
      </p>
      <div className="flex flex-wrap items-end gap-2">
        <span className="text-texto-suave">
          Entendió: <strong className="text-texto">{etiqueta(pregunta.intencion)}</strong>
        </span>
        {revisada ? (
          <Insignia tono={mal ? 'aviso' : 'exito'}>
            {mal ? `Corregida: ${etiqueta(pregunta.intencion_correcta ?? '')}` : 'Bien entendida'}
          </Insignia>
        ) : null}
      </div>
      {pregunta.frase ? (
        <div className="flex flex-wrap items-end gap-2">
          <Selector
            etiqueta="Debió entender"
            value={elegida}
            onChange={(e) => setElegida(e.target.value)}
            className="min-w-60"
          >
            {INTENCIONES.map((i) => (
              <option key={i} value={i}>
                {etiqueta(i)}
              </option>
            ))}
          </Selector>
          <Boton variante="secundario" cargando={guardando} onClick={guardar}>
            {elegida === pregunta.intencion ? 'Está bien' : 'Corregir'}
          </Boton>
        </div>
      ) : null}
      {error ? <Aviso tipo="error">{error}</Aviso> : null}
    </li>
  )
}
