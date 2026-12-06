import { ClockAlert } from 'lucide-react'
import { useState } from 'react'

import { Aviso } from '../../components/Aviso'
import { BarraFiltros } from '../../components/BarraFiltros'
import { Boton } from '../../components/Boton'
import { Campo } from '../../components/Campo'
import { Cargando } from '../../components/Cargando'
import { Insignia } from '../../components/Insignia'
import { Selector } from '../../components/Selector'
import { useConsulta } from '../../hooks/useConsulta'
import { coincideTexto } from '../../lib/buscar'
import { plural } from '../../lib/plural'
import { servicioAsistencia } from '../../services/asistencia'
import { servicioMovimientos } from '../../services/movimientos'
import type { CategoriaPendiente, FilaPendiente } from '../../types/movimientos'
import { horaActualLima } from '../asistencia/listaManual'
import { useAulas } from '../estudiantes/useAulas'
import { DialogoMotivo } from '../organizacion/DialogoMotivo'
import { fechaLegible, horaCorta, hoyIso } from '../organizacion/formato'
import { useAnioElegido } from '../organizacion/useAnioElegido'
import { DialogoConvertir, DialogoRetorno, type Destino } from './DialogosMovimiento'
import { textoRetraso } from './reglas'

const CATEGORIAS: { clave: CategoriaPendiente; titulo: string; ayuda: string }[] = [
  {
    clave: 'TEMPORAL_SIN_RETORNO',
    titulo: 'Salida temporal sin retorno',
    ayuda: 'Salieron y no se registró su retorno.',
  },
  {
    clave: 'PERMANENCIA_VENCIDA',
    titulo: 'Permanencia vencida',
    ayuda: 'Se quedaron con permiso y pasó la hora límite sin registrar su salida.',
  },
  {
    clave: 'SIN_SALIDA',
    titulo: 'Sin salida',
    ayuda: 'Ingresaron y no se registró su salida (hoy, solo después del fin de la salida).',
  },
  {
    clave: 'AUTOMATICA_SIN_CONFIRMAR',
    titulo: 'Salida automática sin confirmar',
    ayuda: 'El sistema marcó su salida (sin hora observada). Confirmarla registra la hora real.',
  },
]

type Abierto = { fila: FilaPendiente; accion: 'SALIDA' | 'RETORNO' | 'CONVERTIR' } | null

/**
 * Pendientes de salida (RF-SAL-08, N-69, N-70): por fecha (también pasadas) y
 * aula o grado, quién no terminó el día con una salida, con la acción que
 * corresponde. ADMIN y AUXILIAR.
 */
export function PendientesSalidaPage() {
  const anio = useAnioElegido()
  const aulas = useAulas(anio.elegido?.id ?? null)
  const [fecha, setFecha] = useState(hoyIso())
  const [grado, setGrado] = useState('')
  const [aulaId, setAulaId] = useState('')
  const [mensaje, setMensaje] = useState<string | null>(null)
  const [abierto, setAbierto] = useState<Abierto>(null)
  const filtros = {
    fecha,
    aula_id: aulaId || undefined,
    grado: !aulaId && grado ? Number(grado) : undefined,
  }
  const pendientes = useConsulta(`pendientes-salida:${JSON.stringify(filtros)}`, (senal) =>
    fecha ? servicioMovimientos.pendientes(filtros, senal) : Promise.resolve(null),
  )
  const todas = pendientes.datos?.filas ?? []
  const [buscar, setBuscar] = useState('')
  const filas = todas.filter((f) => coincideTexto(buscar, f.apellidos, f.nombres, f.codigo))
  const hayFiltros = Boolean(buscar || grado || aulaId || fecha !== hoyIso())
  const grados = [...new Set(aulas.map((a) => a.grado))].sort()

  function completar(texto: string) {
    setMensaje(texto)
    pendientes.recargar()
  }
  const destino = (f: FilaPendiente): Destino => ({
    estudianteId: f.estudiante_id,
    nombre: `${f.apellidos}, ${f.nombres} · ${f.aula}`,
    fecha,
  })

  return (
    <div className="mx-auto flex max-w-pagina flex-col gap-5">
      <div>
        <h1 className="flex items-center gap-2 text-2xl font-semibold text-texto">
          <ClockAlert className="size-6" aria-hidden="true" />
          Sin salida registrada
        </h1>
        <p className="mt-1 text-sm text-texto-suave">
          Quien no terminó el día con una salida registrada. Ningún pendiente cambia la asistencia
          del día.
        </p>
      </div>

      <BarraFiltros
        buscar={{ valor: buscar, alCambiar: setBuscar }}
        hayFiltros={hayFiltros}
        alQuitar={() => {
          setBuscar('')
          setGrado('')
          setAulaId('')
          setFecha(hoyIso())
        }}
        resumen={
          pendientes.datos
            ? `${filas.length === todas.length ? '' : `Mostrando ${filas.length} de `}${plural(todas.length, 'pendiente', 'pendientes')} el ${fechaLegible(fecha)}.`
            : null
        }
      >
        <Campo
          etiqueta="Fecha"
          type="date"
          required
          max={hoyIso()}
          value={fecha}
          onChange={(e) => {
            setFecha(e.target.value)
            setMensaje(null)
          }}
        />
        <Selector
          etiqueta="Grado"
          value={grado}
          onChange={(e) => {
            setGrado(e.target.value)
            setAulaId('')
          }}
        >
          <option value="">Toda la secundaria</option>
          {grados.map((g) => (
            <option key={g} value={g}>
              {g}.º
            </option>
          ))}
        </Selector>
        <Selector etiqueta="Aula" value={aulaId} onChange={(e) => setAulaId(e.target.value)}>
          <option value="">Todas</option>
          {aulas
            .filter((a) => !grado || String(a.grado) === grado)
            .map((a) => (
              <option key={a.id} value={a.id}>
                {a.nombre}
              </option>
            ))}
        </Selector>
      </BarraFiltros>

      {mensaje ? <Aviso tipo="exito">{mensaje}</Aviso> : null}
      {pendientes.error ? <Aviso tipo="error">{pendientes.error}</Aviso> : null}
      {pendientes.cargando && !pendientes.datos ? <Cargando texto="Cargando pendientes…" /> : null}
      {pendientes.datos && todas.length === 0 ? (
        <Aviso tipo="exito">No hay pendientes de salida el {fechaLegible(fecha)}.</Aviso>
      ) : null}
      {todas.length > 0 && filas.length === 0 ? (
        <p className="rounded-lg border border-borde bg-superficie p-4 text-sm text-texto-suave">
          Nadie coincide con la búsqueda.
        </p>
      ) : null}

      {CATEGORIAS.filter((c) => filas.some((f) => f.categoria === c.clave)).map((c) => (
        <section
          key={c.clave}
          aria-labelledby={`pendientes-${c.clave}`}
          className="flex flex-col gap-2 rounded-lg border border-borde bg-superficie p-4"
        >
          <div>
            <h2 id={`pendientes-${c.clave}`} className="text-base font-semibold text-texto">
              {c.titulo} ({pendientes.datos?.conteos[c.clave] ?? 0})
            </h2>
            <p className="text-xs text-texto-suave">{c.ayuda}</p>
          </div>
          <ul className="divide-y divide-borde">
            {filas
              .filter((f) => f.categoria === c.clave)
              .map((f) => (
                <li
                  key={f.estudiante_id}
                  className="flex flex-col gap-2 py-2 text-sm sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="flex flex-col gap-1">
                    <span className="font-medium text-texto">
                      {f.apellidos}, {f.nombres}{' '}
                      <span className="font-normal text-texto-suave">
                        · {f.codigo} · {f.aula}
                      </span>
                    </span>
                    <span className="flex flex-wrap items-center gap-2 text-xs text-texto-suave">
                      Ingresó {horaCorta(f.ingreso?.hora)}
                      {f.categoria === 'TEMPORAL_SIN_RETORNO' && f.ultimo ? (
                        <>
                          {' '}
                          · salió {horaCorta(f.ultimo.hora_observada)} · debía volver{' '}
                          {horaCorta(f.ultimo.autorizacion?.hora_prevista_retorno)}
                          <Insignia tono={(f.minutos_retraso ?? 0) > 0 ? 'peligro' : 'neutro'}>
                            {textoRetraso(f.minutos_retraso)}
                          </Insignia>
                        </>
                      ) : null}
                      {f.categoria === 'AUTOMATICA_SIN_CONFIRMAR' && f.ultimo
                        ? ` · salida automática programada a las ${horaCorta(f.ultimo.hora_programada)}`
                        : ''}
                      {f.permanencia
                        ? ` · ${f.permanencia.motivo} (${f.permanencia.responsable}) hasta las ${horaCorta(f.permanencia.hora_limite)}`
                        : ''}
                    </span>
                  </div>
                  <div className="flex gap-2">
                    {f.categoria === 'TEMPORAL_SIN_RETORNO' ? (
                      <>
                        <Boton onClick={() => setAbierto({ fila: f, accion: 'RETORNO' })}>
                          Registrar retorno
                        </Boton>
                        <Boton
                          variante="secundario"
                          onClick={() => setAbierto({ fila: f, accion: 'CONVERTIR' })}
                        >
                          No volvió
                        </Boton>
                      </>
                    ) : null}
                    {f.categoria === 'SIN_SALIDA' || f.categoria === 'PERMANENCIA_VENCIDA' ? (
                      <Boton onClick={() => setAbierto({ fila: f, accion: 'SALIDA' })}>
                        Registrar salida
                      </Boton>
                    ) : null}
                    {f.categoria === 'AUTOMATICA_SIN_CONFIRMAR' ? (
                      <Boton onClick={() => setAbierto({ fila: f, accion: 'SALIDA' })}>
                        Confirmar salida
                      </Boton>
                    ) : null}
                  </div>
                </li>
              ))}
          </ul>
        </section>
      ))}

      {abierto?.accion === 'SALIDA' ? (
        <DialogoSalidaPendiente
          fila={abierto.fila}
          fecha={fecha}
          alCerrar={() => setAbierto(null)}
          alCompletar={completar}
        />
      ) : null}
      {abierto?.accion === 'RETORNO' ? (
        <DialogoRetorno
          abierto
          destino={destino(abierto.fila)}
          prevista={abierto.fila.ultimo?.autorizacion?.hora_prevista_retorno ?? null}
          alCerrar={() => setAbierto(null)}
          alCompletar={completar}
        />
      ) : null}
      {abierto?.accion === 'CONVERTIR' && abierto.fila.ultimo ? (
        <DialogoConvertir
          abierto
          destino={destino(abierto.fila)}
          salida={abierto.fila.ultimo}
          alCerrar={() => setAbierto(null)}
          alCompletar={completar}
        />
      ) : null}
    </div>
  )
}

/**
 * Registrar la salida de un pendiente (N-70): hoy, sin hora anotada, la de este
 * momento; en una fecha pasada, la hora real si se conoce. El motivo solo se
 * exige cuando el servidor lo pide (fuera de horario sin permanencia, contingencia).
 */
function DialogoSalidaPendiente({
  fila,
  fecha,
  alCerrar,
  alCompletar,
}: {
  fila: FilaPendiente
  fecha: string
  alCerrar: () => void
  alCompletar: (texto: string) => void
}) {
  const [hora, setHora] = useState('')
  const [motivo, setMotivo] = useState('')
  const esHoy = fecha === hoyIso()
  return (
    <DialogoMotivo
      abierto
      titulo="Registrar salida"
      descripcion={`${fila.apellidos}, ${fila.nombres} · ${fila.aula} · ${fechaLegible(fecha)}.`}
      textoBoton="Registrar salida"
      requiereMotivo={false}
      ejecutar={(operationId) =>
        servicioAsistencia.salidaManual(operationId, {
          estudiante_id: fila.estudiante_id,
          fecha,
          hora_observada: hora || (esHoy ? horaActualLima() : null),
          motivo: motivo.trim() || null,
        })
      }
      alCerrar={alCerrar}
      alCompletar={() => alCompletar(`Salida registrada: ${fila.apellidos}, ${fila.nombres}.`)}
    >
      <Campo
        etiqueta="Hora real de la salida"
        type="time"
        value={hora}
        onChange={(e) => setHora(e.target.value)}
        ayuda={
          esHoy
            ? 'Vacía = ahora. Escríbela si salió antes.'
            : 'Si no se conoce, déjala vacía e indica el motivo (carga de contingencia).'
        }
      />
      <Campo
        etiqueta="Motivo (si hace falta)"
        value={motivo}
        onChange={(e) => setMotivo(e.target.value)}
        ayuda="Se exige fuera del horario de salida sin permanencia, o sin hora conocida."
        maxLength={500}
      />
    </DialogoMotivo>
  )
}
