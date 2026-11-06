import { Timer } from 'lucide-react'
import { useState } from 'react'

import { tieneAlgunRol, useCuenta } from '../../auth/contexto'
import { Aviso } from '../../components/Aviso'
import { Boton } from '../../components/Boton'
import { Campo } from '../../components/Campo'
import { Cargando } from '../../components/Cargando'
import { Insignia } from '../../components/Insignia'
import { useConsulta } from '../../hooks/useConsulta'
import { plural } from '../../lib/plural'
import { servicioTareas } from '../../services/tareas'
import {
  NOMBRE_TAREA,
  type Ejecucion,
  type EstadoEjecucion,
  type TareaConfiguracion,
} from '../../types/tareas'
import { DialogoMotivo } from './DialogoMotivo'
import { fechaLegible, horaCorta, instanteLegible } from './formato'

const REFERENCIA: Record<TareaConfiguracion['tarea'], string> = {
  CIERRE_DIARIO: 'después del límite QR',
  SALIDA_AUTOMATICA: 'después del fin de la salida',
}

const EXPLICACION: Record<TareaConfiguracion['tarea'], string> = {
  CIERRE_DIARIO:
    'Cierra el ingreso de cada aula: quien no ingresó queda con falta (o J si tiene justificación). Se omite si el aula ya se cerró o si un cierre se deshizo a mano.',
  SALIDA_AUTOMATICA:
    'Marca la salida de quien sigue dentro, sin hora observada, salvo a quien tiene permanencia. Si hay dudas abre un caso en revisión. Una salida registrada después la confirma.',
}

const TONO_ESTADO: Record<EstadoEjecucion, 'exito' | 'neutro' | 'peligro'> = {
  HECHA: 'exito',
  OMITIDA: 'neutro',
  FALLO: 'peligro',
}

/** Resumen legible del detalle de una ejecución. */
function textoDetalle(e: Ejecucion): string {
  if (e.estado === 'FALLO') return e.error ?? 'Falló'
  const d = e.detalle as Record<string, string | number | undefined>
  if (d.omitida) return String(d.omitida)
  if (e.tarea === 'CIERRE_DIARIO')
    return `${plural(Number(d.faltas ?? 0), 'falta', 'faltas')}, ${d.presentes ?? 0} con evidencia`
  return `${plural(Number(d.salidas ?? 0), 'salida', 'salidas')}; ${d.con_permanencia ?? 0} con permanencia; ${d.inciertos ?? 0} a revisión`
}

/**
 * Tareas automáticas (RF-ORG-09, N-72 a N-83): cierre del día y salida
 * automática, que pg_cron revisa cada 5 minutos. Se activan por separado; se
 * ve el horario efectivo de hoy y las últimas ejecuciones con retrasos y fallos.
 * ADMIN y AUXILIAR; «Ejecutar ahora» solo el administrador.
 */
export function TareasAutomaticasPage() {
  const esAdmin = tieneAlgunRol(useCuenta().roles, ['ADMIN'])
  const estado = useConsulta('tareas-automaticas', (senal) => servicioTareas.estado(senal))
  const [editando, setEditando] = useState<TareaConfiguracion | null>(null)
  const [ejecutar, setEjecutar] = useState(false)
  const [mensaje, setMensaje] = useState<string | null>(null)
  const datos = estado.datos
  const activa = (t: TareaConfiguracion['tarea']) =>
    datos?.tareas.find((x) => x.tarea === t)?.activa ?? false

  function completar(texto: string) {
    setMensaje(texto)
    estado.recargar()
  }

  return (
    <div className="flex flex-col gap-5">
      <div>
        <h1 className="flex items-center gap-2 text-2xl font-semibold text-texto">
          <Timer className="size-6" aria-hidden="true" />
          Tareas automáticas
        </h1>
        <p className="mt-1 text-sm text-texto-suave">
          El sistema revisa cada 5 minutos. Cada tarea corre una sola vez por aula y día, y se
          recupera hasta 7 días atrás si hubo un corte.
        </p>
      </div>

      {mensaje ? <Aviso tipo="exito">{mensaje}</Aviso> : null}
      {estado.error ? <Aviso tipo="error">{estado.error}</Aviso> : null}
      {estado.cargando && !datos ? <Cargando texto="Cargando tareas…" /> : null}

      {datos ? (
        <>
          <div className="grid gap-4 md:grid-cols-2">
            {datos.tareas.map((t) => (
              <section
                key={t.tarea}
                aria-labelledby={`tarea-${t.tarea}`}
                className="flex flex-col gap-2 rounded-lg border border-borde bg-superficie p-4 text-sm"
              >
                <div className="flex items-center justify-between gap-2">
                  <h2 id={`tarea-${t.tarea}`} className="text-base font-semibold text-texto">
                    {NOMBRE_TAREA[t.tarea]}
                  </h2>
                  <Insignia tono={t.activa ? 'exito' : 'neutro'}>
                    {t.activa ? 'Activa' : 'Desactivada'}
                  </Insignia>
                </div>
                <p className="text-texto-suave">{EXPLICACION[t.tarea]}</p>
                <p>
                  Corre <strong>{t.minutos} min</strong> {REFERENCIA[t.tarea]} de cada aula.
                </p>
                <p className="text-xs text-texto-suave">
                  {t.ultima
                    ? `Última ejecución: ${instanteLegible(t.ultima.hora_efectiva)} (${t.ultima.estado.toLowerCase()})`
                    : 'Todavía no se ha ejecutado.'}
                  {t.fallos ? ` · ${t.fallos} con fallo` : ''}
                  {t.actualizada_por ? ` · cambió ${t.actualizada_por}` : ''}
                </p>
                <div>
                  <Boton variante="secundario" onClick={() => setEditando(t)}>
                    Cambiar
                  </Boton>
                </div>
              </section>
            ))}
          </div>

          {esAdmin ? (
            <div>
              <Boton variante="secundario" onClick={() => setEjecutar(true)}>
                Ejecutar ahora
              </Boton>
            </div>
          ) : null}

          <section aria-labelledby="titulo-hoy" className="flex flex-col gap-2">
            <h2 id="titulo-hoy" className="text-base font-semibold text-texto">
              Hoy, {fechaLegible(datos.fecha)}
            </h2>
            <div className="overflow-x-auto rounded-lg border border-borde bg-superficie">
              <table className="w-full text-sm">
                <thead className="bg-fondo text-xs text-texto-suave uppercase">
                  <tr>
                    <th scope="col" className="px-3 py-2 text-left font-medium">
                      Aula
                    </th>
                    <th scope="col" className="px-3 py-2 text-left font-medium">
                      Límite QR
                    </th>
                    <th scope="col" className="px-3 py-2 text-left font-medium">
                      Cierre automático
                    </th>
                    <th scope="col" className="px-3 py-2 text-left font-medium">
                      Fin de la salida
                    </th>
                    <th scope="col" className="px-3 py-2 text-left font-medium">
                      Salida automática
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-borde">
                  {datos.hoy.map((a) => (
                    <tr key={a.aula_id}>
                      <th scope="row" className="px-3 py-2 text-left font-medium text-texto">
                        {a.aula}
                      </th>
                      {a.lectivo ? (
                        <>
                          <td className="px-3 py-2">{horaCorta(a.limite_qr)}</td>
                          <td className="px-3 py-2">
                            {activa('CIERRE_DIARIO') ? horaCorta(a.cierre_previsto) : 'Desactivado'}
                          </td>
                          <td className="px-3 py-2">{horaCorta(a.fin_salida)}</td>
                          <td className="px-3 py-2">
                            {activa('SALIDA_AUTOMATICA')
                              ? horaCorta(a.salida_prevista)
                              : 'Desactivada'}
                          </td>
                        </>
                      ) : (
                        <td colSpan={4} className="px-3 py-2 text-texto-suave">
                          Sin clases
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section aria-labelledby="titulo-ejecuciones" className="flex flex-col gap-2">
            <h2 id="titulo-ejecuciones" className="text-base font-semibold text-texto">
              Últimas ejecuciones
            </h2>
            {datos.ejecuciones.length === 0 ? (
              <p className="text-sm text-texto-suave">Todavía no hay ejecuciones.</p>
            ) : (
              <ul className="divide-y divide-borde rounded-lg border border-borde bg-superficie">
                {datos.ejecuciones.map((e) => (
                  <li
                    key={`${e.tarea}|${e.fecha}|${e.aula_id}`}
                    className="flex flex-col gap-1 px-3 py-2 text-sm"
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-medium text-texto">
                        {NOMBRE_TAREA[e.tarea]} · {e.aula ?? ''} · {fechaLegible(e.fecha)}
                      </span>
                      <Insignia tono={TONO_ESTADO[e.estado]}>
                        {e.estado === 'HECHA'
                          ? 'Hecha'
                          : e.estado === 'OMITIDA'
                            ? 'Omitida'
                            : 'Fallo'}
                      </Insignia>
                      {e.retraso_minutos > 5 ? (
                        <Insignia tono="aviso">{e.retraso_minutos} min de retraso</Insignia>
                      ) : null}
                    </div>
                    <span className="text-xs text-texto-suave">
                      {textoDetalle(e)} · prevista {instanteLegible(e.hora_prevista)} · hecha{' '}
                      {instanteLegible(e.hora_efectiva)}
                      {e.origen === 'MANUAL' ? ' (a mano)' : ''}
                      {e.intentos > 1 ? ` · ${e.intentos} intentos` : ''}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </>
      ) : null}

      {editando ? (
        <DialogoConfigurar
          tarea={editando}
          alCerrar={() => setEditando(null)}
          alCompletar={completar}
        />
      ) : null}
      <DialogoMotivo
        abierto={ejecutar}
        titulo="Ejecutar ahora"
        descripcion="Corre la revisión sin esperar a los 5 minutos. Solo hace lo que ya está vencido; lo hecho no se repite."
        textoBoton="Ejecutar"
        requiereMotivo={false}
        ejecutar={(operationId) => servicioTareas.ejecutarAhora(operationId)}
        alCerrar={() => setEjecutar(false)}
        alCompletar={(r) =>
          completar(
            `Revisión hecha: ${plural(r.hechas, 'tarea hecha', 'tareas hechas')}, ${plural(r.omitidas, 'omitida', 'omitidas')}, ${r.fallos} con fallo.`,
          )
        }
      />
    </div>
  )
}

function DialogoConfigurar({
  tarea,
  alCerrar,
  alCompletar,
}: {
  tarea: TareaConfiguracion
  alCerrar: () => void
  alCompletar: (texto: string) => void
}) {
  const [activa, setActiva] = useState(tarea.activa)
  const [minutos, setMinutos] = useState(String(tarea.minutos))
  return (
    <DialogoMotivo
      abierto
      titulo={NOMBRE_TAREA[tarea.tarea]}
      descripcion={EXPLICACION[tarea.tarea]}
      textoBoton="Guardar"
      validar={() => {
        const n = Number(minutos)
        return Number.isInteger(n) && n >= 0 && n <= 240 ? null : 'Los minutos van de 0 a 240.'
      }}
      ejecutar={(operationId, motivo) =>
        servicioTareas.configurar(operationId, tarea.tarea, {
          activa,
          minutos: Number(minutos),
          motivo,
        })
      }
      alCerrar={alCerrar}
      alCompletar={(t) =>
        alCompletar(
          `${NOMBRE_TAREA[t.tarea]}: ${t.activa ? 'activa' : 'desactivada'}, ${t.minutos} min.`,
        )
      }
    >
      <label className="flex items-center gap-2 text-sm text-texto">
        <input
          type="checkbox"
          checked={activa}
          onChange={(e) => setActiva(e.target.checked)}
          className="size-4 accent-primario"
        />
        Activa
      </label>
      <Campo
        etiqueta={`Minutos ${REFERENCIA[tarea.tarea]}`}
        type="number"
        min={0}
        max={240}
        value={minutos}
        onChange={(e) => setMinutos(e.target.value)}
      />
    </DialogoMotivo>
  )
}
