import { useState } from 'react'

import { useConsulta } from '../../hooks/useConsulta'
import { servicioReportes } from '../../services/reportes'
import type { AsignacionEstudiante } from '../../types/estudiantes'
import { fechaLegible, hoyIso } from '../organizacion/formato'
import { DonaAsistencia } from '../reportes/graficos'

type Periodo = 'MES' | 'ANIO'

/**
 * Asistencia del estudiante en su aula vigente (RF-REP-05): sale de las mismas
 * estadísticas del aula, filtradas a su fila. El docente solo la ve en sus
 * tutorías: lo decide el servidor.
 */
export function AsistenciaEstudiante({
  estudianteId,
  asignacion,
}: {
  estudianteId: string
  asignacion: AsignacionEstudiante
}) {
  const [periodo, setPeriodo] = useState<Periodo>('MES')
  const hoy = hoyIso()
  const inicioMes = `${hoy.slice(0, 7)}-01`
  const desde = periodo === 'MES' && inicioMes > asignacion.inicio ? inicioMes : asignacion.inicio
  const hasta = hoy < asignacion.fin ? hoy : asignacion.fin
  const hayDias = desde <= hasta

  const consulta = useConsulta(`asistencia:${asignacion.aula.id}:${desde}:${hasta}`, (senal) =>
    hayDias
      ? servicioReportes.estadisticas(
          { desde, hasta, alcance: 'AULA', aula_id: asignacion.aula.id },
          senal,
        )
      : Promise.resolve(null),
  )
  const fila = consulta.datos?.estudiantes?.find((s) => s.estudiante_id === estudianteId)

  return (
    <section
      aria-label="Asistencia"
      className="flex flex-col gap-4 rounded-lg border border-borde bg-superficie p-4"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-texto">Asistencia</h2>
          <p className="text-xs text-texto-suave">
            En {asignacion.aula.nombre}
            {hayDias ? ` · del ${fechaLegible(desde)} al ${fechaLegible(hasta)}` : ''}
          </p>
        </div>
        <div
          role="group"
          aria-label="Periodo"
          className="flex rounded-lg border border-borde p-0.5"
        >
          {(
            [
              ['MES', 'Este mes'],
              ['ANIO', 'Año escolar'],
            ] as const
          ).map(([valor, texto]) => (
            <button
              key={valor}
              type="button"
              aria-pressed={periodo === valor}
              onClick={() => setPeriodo(valor)}
              className={`min-h-9 rounded-md px-3 text-sm font-medium ${
                periodo === valor ? 'bg-primario text-sobre-primario' : 'text-texto hover:bg-fondo'
              }`}
            >
              {texto}
            </button>
          ))}
        </div>
      </div>

      {!hayDias ? (
        <p className="text-sm text-texto-suave">
          Su aula empieza el {fechaLegible(asignacion.inicio)}.
        </p>
      ) : consulta.error ? (
        <p className="text-sm text-texto-suave">{consulta.error}</p>
      ) : !consulta.datos ? (
        <p className="text-sm text-texto-suave">Calculando…</p>
      ) : !fila ? (
        <p className="text-sm text-texto-suave">Aún no tiene registros en este periodo.</p>
      ) : (
        <>
          <DonaAsistencia conteo={fila} tamano="chico" />
          {fila.pendientes > 0 ? (
            <p className="text-xs text-texto-suave">
              {fila.pendientes} día(s) con puntualidad pendiente: no entran en el porcentaje.
            </p>
          ) : null}
        </>
      )}
    </section>
  )
}
