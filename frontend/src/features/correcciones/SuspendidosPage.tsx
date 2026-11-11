import { Ban } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router'

import { Aviso } from '../../components/Aviso'
import { Campo } from '../../components/Campo'
import { Cargando } from '../../components/Cargando'
import { useConsulta } from '../../hooks/useConsulta'
import { servicioCorrecciones } from '../../services/correcciones'
import { fechaLegible, hoyIso } from '../organizacion/formato'

/**
 * Suspendidos de un día en toda la institución (N-180): la caja «Suspendidos
 * hoy» de Inicio lleva aquí y de aquí se va a cada ficha, donde se levanta o se
 * autoriza una excepción. Administrador y auxiliar.
 */
export function SuspendidosPage() {
  const [fecha, setFecha] = useState(hoyIso())
  const lista = useConsulta(`suspendidos:${fecha}`, (senal) =>
    fecha ? servicioCorrecciones.suspensionesVigentes(fecha, senal) : Promise.resolve(null),
  )
  const filas = lista.datos?.filas ?? []

  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-5">
      <div>
        <h1 className="flex items-center gap-2 text-2xl font-semibold text-texto">
          <Ban className="size-6" aria-hidden="true" />
          Suspendidos
        </h1>
        <p className="mt-1 text-sm text-texto-suave">
          Estudiantes con una suspensión que rige ese día. Para levantarla o autorizar una
          excepción, abre la ficha del estudiante.
        </p>
      </div>
      <div className="grid gap-3 rounded-lg border border-borde bg-superficie p-4 sm:grid-cols-2">
        <Campo
          etiqueta="Fecha"
          type="date"
          required
          value={fecha}
          onChange={(e) => setFecha(e.target.value)}
        />
      </div>
      {lista.error ? <Aviso tipo="error">{lista.error}</Aviso> : null}
      {lista.cargando && !lista.datos ? <Cargando texto="Cargando…" /> : null}
      {lista.datos && filas.length === 0 ? (
        <p className="rounded-lg border border-borde bg-superficie p-4 text-sm text-texto-suave">
          Nadie está suspendido el {fechaLegible(fecha)}.
        </p>
      ) : null}
      {filas.length > 0 ? (
        <div className="overflow-x-auto rounded-lg border border-borde bg-superficie">
          <table className="w-full text-sm">
            <thead className="bg-fondo text-left text-xs text-texto-suave uppercase">
              <tr>
                <th scope="col" className="px-3 py-2 font-medium">
                  Estudiante
                </th>
                <th scope="col" className="px-3 py-2 font-medium">
                  Aula
                </th>
                <th scope="col" className="px-3 py-2 font-medium">
                  Suspensión
                </th>
                <th scope="col" className="px-3 py-2 font-medium">
                  Referencia
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-borde">
              {filas.map((s) => (
                <tr key={s.id}>
                  <td className="px-3 py-2">
                    <Link
                      to={`/estudiantes/${s.estudiante.id}`}
                      className="font-medium text-primario hover:underline"
                    >
                      {s.estudiante.apellidos}, {s.estudiante.nombres}
                    </Link>
                    <p className="font-mono text-xs text-texto-suave">{s.estudiante.codigo}</p>
                  </td>
                  <td className="px-3 py-2">{s.estudiante.aula ?? '—'}</td>
                  <td className="px-3 py-2 text-texto">
                    Del {fechaLegible(s.desde)} al {fechaLegible(s.hasta_efectivo)}
                    {s.excepciones.length > 0 ? (
                      <p className="text-xs text-texto-suave">
                        Puede ingresar: {s.excepciones.map((x) => fechaLegible(x.fecha)).join(', ')}
                      </p>
                    ) : null}
                  </td>
                  <td className="px-3 py-2 text-texto-suave">{s.referencia}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
    </div>
  )
}
