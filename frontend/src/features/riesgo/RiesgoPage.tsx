import { Activity } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router'

import { Aviso } from '../../components/Aviso'
import { BarraFiltros } from '../../components/BarraFiltros'
import { Cargando } from '../../components/Cargando'
import { EncabezadoPagina } from '../../components/EncabezadoPagina'
import { Insignia } from '../../components/Insignia'
import { BotonesAula } from '../../components/BotonesAula'
import { useConsulta } from '../../hooks/useConsulta'
import { coincideTexto } from '../../lib/buscar'
import { plural } from '../../lib/plural'
import { servicioRiesgo } from '../../services/riesgo'
import { ETIQUETA_NIVEL_RIESGO, type Prediccion } from '../../types/riesgo'
import { useAulas } from '../estudiantes/useAulas'
import { fechaLegible, instanteLegible } from '../organizacion/formato'
import { useAnioElegido } from '../organizacion/useAnioElegido'
import {
  avisoModelo,
  factorLegible,
  probabilidadLegible,
  resumenMetricas,
  TONO_RIESGO,
} from './reglas'
import { leerValorAula } from '../../lib/filtroAula'
import { useMisAulas } from '../../hooks/useMisAulas'
import { SinResultados } from '../../components/SinResultados'

/**
 * Lista «Riesgo estimado» (F19, RF-PRE-04): quiénes tienen más probabilidad de acumular 3 o más
 * faltas sin justificar en sus próximos 20 días, con los 3 factores que más pesan. El servidor
 * decide el ámbito (el tutor solo ve su aula). Solo demostración: el modelo se entrenó con
 * datos simulados y la pantalla lo dice siempre (D9).
 */
export function RiesgoPage() {
  const [incluirBajo, setIncluirBajo] = useState(false)
  const [aulaId, setAulaId] = useState('')
  const anios = useAnioElegido()
  const misAulas = useMisAulas()
  const aulas = useAulas(anios.elegido?.id ?? null, { soloTutoria: true })
  const lista = useConsulta(`riesgo:${incluirBajo}:${aulaId}`, (senal) =>
    servicioRiesgo.listar({ incluir_bajo: incluirBajo, aula_id: aulaId || undefined }, senal),
  )
  const datos = lista.datos
  const [buscar, setBuscar] = useState('')
  const filas = (datos?.filas ?? []).filter((p) =>
    coincideTexto(buscar, p.estudiante.apellidos, p.estudiante.nombres, p.estudiante.codigo),
  )
  const hayFiltros = Boolean(buscar || aulaId || incluirBajo)
  const metricas = datos?.modelo ? resumenMetricas(datos.modelo) : null

  function quitarFiltros() {
    setBuscar('')
    setAulaId('')
    setIncluirBajo(false)
  }

  return (
    <div className="flex flex-col gap-5">
      <EncabezadoPagina
        Icono={Activity}
        titulo="Riesgo estimado de inasistencia"
        insignia={
          datos && datos.altos > 0 ? (
            <Insignia tono="peligro">{datos.altos} en riesgo alto</Insignia>
          ) : null
        }
        descripcion="Probabilidad de que un estudiante acumule 3 o más faltas sin justificar en sus próximos 20 días, según su asistencia reciente y la de su aula."
      />
      <Aviso tipo="aviso">{avisoModelo(datos?.modelo ?? null)}</Aviso>
      <Aviso tipo="info">
        Es una estimación para decidir a quién mirar primero: no es un diagnóstico ni una sanción,
        no cambia la asistencia y la familia no la ve. Siempre decide una persona.
      </Aviso>
      {lista.error ? <Aviso tipo="error">{lista.error}</Aviso> : null}
      {!datos ? (
        <Cargando texto="Calculando la lista…" />
      ) : !datos.activa ? (
        <p className="text-sm text-texto-suave">La predicción del riesgo está desactivada.</p>
      ) : (
        <>
          <section
            aria-label="Resumen del cálculo"
            className="grid gap-3 rounded-lg border border-borde bg-superficie p-4 text-sm sm:grid-cols-3"
          >
            <p>
              <span className="block text-2xl font-semibold text-texto">{datos.evaluados}</span>
              <span className="text-texto-suave">estudiantes evaluados (con 40 días o más)</span>
            </p>
            <p>
              <span className="block text-2xl font-semibold text-peligro">{datos.altos}</span>
              <span className="text-texto-suave">en riesgo alto</span>
            </p>
            <p>
              <span className="block text-2xl font-semibold text-aviso">{datos.medios}</span>
              <span className="text-texto-suave">en riesgo medio</span>
            </p>
            {datos.calculada_en ? (
              <p className="text-texto-suave sm:col-span-3">
                Calculado el {instanteLegible(datos.calculada_en)}; se repite cada noche y con
                «Recalcular ahora» en Alertas de asistencia.
              </p>
            ) : null}
          </section>
          <BarraFiltros
            buscar={{ valor: buscar, alCambiar: setBuscar }}
            hayFiltros={hayFiltros}
            alQuitar={quitarFiltros}
            resumen={`${filas.length === datos.filas.length ? '' : `Mostrando ${filas.length} de `}${plural(datos.filas.length, 'estudiante', 'estudiantes')}${incluirBajo ? '' : ' en riesgo alto o medio'}.`}
          >
            <label className="flex min-h-11 items-center gap-2 self-end text-sm text-texto">
              <input
                type="checkbox"
                className="size-5"
                checked={incluirBajo}
                onChange={(e) => setIncluirBajo(e.target.checked)}
              />
              Mostrar también el riesgo bajo
            </label>
            <div className="col-span-full">
              <BotonesAula
                aulas={aulas}
                valor={aulaId ? `a:${aulaId}` : ''}
                alCambiar={(valor) => setAulaId(leerValorAula(valor).aulaId)}
                conGrados={false}
                misAulas={misAulas}
              />
            </div>
          </BarraFiltros>
          {datos.filas.length === 0 ? (
            <p className="text-sm text-texto-suave">Nadie en riesgo alto ni medio.</p>
          ) : filas.length === 0 ? (
            <SinResultados alQuitar={quitarFiltros}>Nadie coincide con la búsqueda.</SinResultados>
          ) : (
            <ul className="flex flex-col gap-3" aria-label="Estudiantes por riesgo">
              {filas.map((p) => (
                <FilaRiesgo key={p.estudiante.id} prediccion={p} />
              ))}
            </ul>
          )}
          {metricas ? (
            <details className="text-sm text-texto-suave">
              <summary className="cursor-pointer font-medium text-primario">
                Cómo se calcula y qué tan bien acierta
              </summary>
              <div className="mt-2 flex flex-col gap-2">
                <p>
                  Una regresión logística: cada característica (faltas en sus últimos 10, 20 y 40
                  días, racha, tardanzas, días desde la última falta, faltas concentradas en un día
                  de la semana y faltas del resto de su aula) tiene un peso aprendido; la suma da la
                  probabilidad. Riesgo alto desde{' '}
                  {probabilidadLegible(datos.modelo?.umbral_alto ?? 0)}, medio desde{' '}
                  {probabilidadLegible(datos.modelo?.umbral_medio ?? 0)}.
                </p>
                <p>{metricas}</p>
                <p>{datos.modelo?.descripcion}</p>
              </div>
            </details>
          ) : null}
        </>
      )}
    </div>
  )
}

function FilaRiesgo({ prediccion: p }: { prediccion: Prediccion }) {
  return (
    <li className="flex flex-col gap-2 rounded-lg border border-borde bg-superficie p-4 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <Insignia tono={TONO_RIESGO[p.nivel]}>{ETIQUETA_NIVEL_RIESGO[p.nivel]}</Insignia>
          <span className="text-base font-semibold text-texto">
            {probabilidadLegible(p.probabilidad)}
          </span>
          <Link
            to={`/estudiantes/${p.estudiante.id}`}
            className="font-medium text-primario hover:underline"
          >
            {p.estudiante.apellidos}, {p.estudiante.nombres}
          </Link>
          <span className="text-texto-suave">
            · {p.estudiante.codigo} · {p.aula.nombre}
          </span>
        </div>
        <span className="text-xs text-texto-suave">
          al {fechaLegible(p.fecha)} · {p.dias} días evaluables
        </span>
      </div>
      <ul className="list-disc pl-5 text-texto" aria-label="Factores que más pesan">
        {p.factores.map((f) => (
          <li key={f.nombre}>{factorLegible(f)}</li>
        ))}
      </ul>
    </li>
  )
}
