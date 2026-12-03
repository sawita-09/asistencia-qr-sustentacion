import { Link } from 'react-router'

import type { Alerta, CifrasDia, CifrasJuntos } from '../../types/alertas'
import { fechaLegible, listaLegible } from '../organizacion/formato'
import { azarLegible, decimalLegible, fraccionLegible } from './reglas'

const celda = 'px-2 py-1.5 text-left align-top'

/** P1 (F18, N-236): el día de la semana frente a los demás días y a su aula ese día. */
export function CifrasDiaSemana({ alerta }: { alerta: Alerta }) {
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
export function CifrasFaltanJuntos({ alerta }: { alerta: Alerta }) {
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
