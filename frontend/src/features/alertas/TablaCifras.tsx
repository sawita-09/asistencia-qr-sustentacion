import { Link } from 'react-router'

import type {
  Alerta,
  CifrasAula,
  CifrasDia,
  CifrasJuntos,
  CifrasRacha,
  CifrasTasa,
  Periodo,
} from '../../types/alertas'
import { fechaLegible, listaLegible } from '../organizacion/formato'
import { porcentajeLegible } from '../reportes/formato'
import { azarLegible, decimalLegible, fraccionLegible } from './reglas'

function periodo(p: { desde: string | null; hasta: string | null }): string {
  return p.desde && p.hasta ? `${fechaLegible(p.desde)} a ${fechaLegible(p.hasta)}` : '—'
}

const celda = 'px-2 py-1.5 text-left align-top'

/** Las cifras que sostienen la alerta, en una tabla corta (RF-ALE-03). */
export function TablaCifras({ alerta }: { alerta: Alerta }) {
  if (!alerta.cifras) return null
  if (alerta.tipo === 'FALTAS' || alerta.tipo === 'TARDANZAS') {
    const c = alerta.cifras as unknown as CifrasTasa
    const fila = (p: Periodo) => fraccionLegible(p.x, p.n)
    const ritmo =
      c.cumple_propia && c.base === 'PROPIA' ? 'con su ritmo habitual' : 'con el ritmo de su aula'
    return (
      <div className="flex flex-col gap-2 text-sm">
        <div className="overflow-x-auto">
          <table aria-label="Cifras de la alerta" className="w-full min-w-[28rem] border-collapse">
            <thead>
              <tr className="border-b border-borde text-xs text-texto-suave">
                <th scope="col" className={celda}></th>
                <th scope="col" className={celda}>
                  Reciente
                </th>
                <th scope="col" className={celda}>
                  Lo habitual en el estudiante
                </th>
                <th scope="col" className={celda}>
                  Su aula
                </th>
              </tr>
            </thead>
            <tbody>
              <tr className="border-b border-borde">
                <th scope="row" className={`${celda} font-medium text-texto`}>
                  {alerta.tipo === 'FALTAS' ? 'Faltas' : 'Tardanzas (sobre los días que asistió)'}
                </th>
                <td className={celda}>{fila(c.reciente)}</td>
                <td className={celda}>
                  {c.propia.usable ? fila(c.propia) : `Sin línea base propia (${c.propia.n} días)`}
                </td>
                <td className={celda}>
                  {alerta.tipo === 'FALTAS' ? fila(c.aula) : fraccionLegible(c.aula.x, c.aula.n)}{' '}
                  <span className="text-texto-suave">
                    {alerta.tipo === 'FALTAS' ? 'estudiante-días' : 'asistencias'}
                  </span>
                </td>
              </tr>
              <tr>
                <th scope="row" className={`${celda} font-medium text-texto`}>
                  Periodo
                </th>
                <td className={celda}>{periodo(c.reciente)}</td>
                <td className={celda}>{c.propia.usable ? periodo(c.propia) : '—'}</td>
                <td className={celda}>
                  {periodo(c.aula)} ({c.aula.dias} días cerrados)
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        <p className="text-texto">
          Por azar, {ritmo}: {azarLegible(c.cola)}.
        </p>
      </div>
    )
  }
  if (alerta.tipo === 'DIA_FALTAS' || alerta.tipo === 'DIA_TARDANZAS') {
    return <CifrasDiaSemana alerta={alerta} />
  }
  if (alerta.tipo === 'FALTAN_JUNTOS') {
    return <CifrasFaltanJuntos alerta={alerta} />
  }
  if (alerta.tipo === 'RACHA_FALTAS') {
    const c = alerta.cifras as unknown as CifrasRacha
    const fechas = [...c.fechas].sort().map(fechaLegible)
    return (
      <dl className="grid gap-2 text-sm sm:grid-cols-[auto_1fr]">
        <dt className="font-medium text-texto">Días seguidos sin asistir ni justificar</dt>
        <dd>{c.racha}</dd>
        <dt className="font-medium text-texto">Fechas</dt>
        <dd>{listaLegible(fechas)}</dd>
      </dl>
    )
  }
  const c = alerta.cifras as unknown as CifrasAula
  return (
    <div className="flex flex-col gap-2 text-sm">
      <div className="overflow-x-auto">
        <table aria-label="Faltas por día del aula" className="w-full border-collapse">
          <thead>
            <tr className="border-b border-borde text-xs text-texto-suave">
              <th scope="col" className={celda}>
                Día
              </th>
              <th scope="col" className={celda}>
                Faltaron
              </th>
              <th scope="col" className={celda}>
                Tasa
              </th>
              <th scope="col" className={celda}>
                <span className="sr-only">Observación</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {c.reciente.detalle.map((d) => (
              <tr key={d.fecha} className="border-b border-borde">
                <td className={celda}>{fechaLegible(d.fecha)}</td>
                <td className={celda}>
                  {d.faltas} de {d.n}
                </td>
                <td className={celda}>{porcentajeLegible(d.tasa)}</td>
                <td className={`${celda} text-peligro`}>{d.atipico ? 'Día atípico' : ''}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-texto">
        Promedio reciente: {porcentajeLegible(c.reciente.media)} en {c.reciente.dias} días (
        {periodo(c.reciente)}). Lo habitual en el aula: {porcentajeLegible(c.propia.media)} (±{' '}
        {decimalLegible(c.propia.desviacion)}) en los {c.propia.dias} días anteriores (
        {periodo(c.propia)}).
      </p>
    </div>
  )
}

/** P1 (F18, N-236): el día de la semana frente a los demás días y a su aula ese día. */
function CifrasDiaSemana({ alerta }: { alerta: Alerta }) {
  const c = alerta.cifras as unknown as CifrasDia
  const faltas = alerta.tipo === 'DIA_FALTAS'
  const evento = faltas ? 'faltas' : 'tardanzas'
  return (
    <div className="flex flex-col gap-2 text-sm">
      <div className="overflow-x-auto">
        <table aria-label="Cifras del patrón" className="w-full min-w-[28rem] border-collapse">
          <thead>
            <tr className="border-b border-borde text-xs text-texto-suave">
              <th scope="col" className={celda}>
                Día
              </th>
              <th scope="col" className={celda}>
                Ese día
              </th>
              <th scope="col" className={celda}>
                Los demás días
              </th>
              <th scope="col" className={celda}>
                Resto de su aula ese día
              </th>
            </tr>
          </thead>
          <tbody>
            {c.dias.map((d) => (
              <tr key={d.dia} className="border-b border-borde">
                <th scope="row" className={`${celda} font-medium text-texto`}>
                  {d.nombre}
                </th>
                <td className={celda}>{fraccionLegible(d.x, d.n)}</td>
                <td className={celda}>{fraccionLegible(d.otros.x, d.otros.n)}</td>
                <td className={celda}>{fraccionLegible(d.aula.x, d.aula.n)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-texto-suave">
        {faltas
          ? 'Faltas sin justificar sobre los días evaluables.'
          : 'Tardanzas sobre los días que asistió.'}{' '}
        No cuentan las justificadas, los días sin cerrar ni los días atípicos del aula.
      </p>
      {c.dias.map((d) => (
        <p key={d.dia} className="text-texto">
          Fechas de las {evento}
          {c.dias.length > 1 ? ` de los ${d.nombre}` : ''}:{' '}
          {listaLegible([...d.fechas].sort().map(fechaLegible))}.
        </p>
      ))}
      <p className="text-texto">
        Por azar, ya contando que se revisan los cinco días: {azarLegible(c.dias[0]?.cola_ajustada)}
        .
      </p>
    </div>
  )
}

/** P3 (F18, N-235): con quién falta, cuántas veces y cuánto daría el azar. */
function CifrasFaltanJuntos({ alerta }: { alerta: Alerta }) {
  const c = alerta.cifras as unknown as CifrasJuntos
  const nombres = new Map((alerta.companeros ?? []).map((o) => [o.id, o]))
  const menor = c.companeros.length ? Math.min(...c.companeros.map((o) => o.cola_ajustada)) : null
  return (
    <div className="flex flex-col gap-2 text-sm">
      <ul aria-label="Compañeros con los que falta" className="flex flex-col gap-2">
        {c.companeros.map((o) => {
          const companero = nombres.get(o.estudiante_id)
          return (
            <li key={o.estudiante_id} className="rounded-lg border border-borde p-3">
              {companero ? (
                <Link
                  to={`/estudiantes/${companero.id}`}
                  className="font-medium text-primario hover:underline"
                >
                  {companero.apellidos}, {companero.nombres}
                </Link>
              ) : (
                <span className="font-medium text-texto">Otro estudiante de su aula</span>
              )}
              <p className="text-texto">
                {o.juntos} faltas el mismo día de sus {o.faltas_propias} (el otro tuvo{' '}
                {o.faltas_otro}) en {o.dias} días evaluables; por azar serían unas{' '}
                {decimalLegible(o.esperado)}.
              </p>
              <p className="text-texto-suave">
                Fechas: {listaLegible([...o.fechas].sort().map(fechaLegible))}.
              </p>
            </li>
          )
        })}
      </ul>
      <p className="text-texto">
        Por azar, ya contando los {c.pares_aula} pares del aula: {azarLegible(menor)}.
      </p>
      <p className="text-xs text-texto-suave">
        Solo lo ven el administrador y el auxiliar. Que falten juntos no dice por qué: pueden ser
        hermanos, vecinos o compañeros de viaje.
      </p>
    </div>
  )
}
