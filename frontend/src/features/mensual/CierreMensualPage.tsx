import { CalendarCheck2, LockKeyhole } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router'

import { tieneAlgunRol, useCuenta } from '../../auth/contexto'
import { Aviso } from '../../components/Aviso'
import { Boton } from '../../components/Boton'
import { Cargando } from '../../components/Cargando'
import { Insignia } from '../../components/Insignia'
import { Selector } from '../../components/Selector'
import { useConsulta } from '../../hooks/useConsulta'
import { plural } from '../../lib/plural'
import { servicioMensual, type DatosMensual } from '../../services/mensual'
import {
  ETIQUETA_ESTADO_MENSUAL,
  type AlcanceMensual,
  type AulaMensual,
  type EstadoAulaMensual,
  type ResultadoMensual,
  type SinClasificar,
} from '../../types/mensual'
import { useAulas } from '../estudiantes/useAulas'
import { DialogoMotivo } from '../organizacion/DialogoMotivo'
import { hoyIso, instanteLegible } from '../organizacion/formato'
import { SelectorAnio } from '../organizacion/SelectorAnio'
import { useAnioElegido } from '../organizacion/useAnioElegido'
import { mesesDelAnio, mesPorDefecto, nombreMes } from './meses'

const TONO: Record<EstadoAulaMensual, 'exito' | 'aviso' | 'neutro' | 'primario' | 'peligro'> = {
  LISTO: 'primario',
  CERRADO: 'exito',
  YA_CERRADO: 'exito',
  MES_EN_CURSO: 'neutro',
  ANIO_CERRADO: 'neutro',
  DIAS_SIN_CERRAR: 'aviso',
  PENDIENTES: 'aviso',
  SIN_CLASIFICAR: 'aviso',
}

function diasCortos(fechas: string[]): string {
  const dias = fechas.map((f) => Number(f.slice(8, 10)))
  return dias.length <= 6
    ? dias.join(', ')
    : `${dias.slice(0, 6).join(', ')} y ${dias.length - 6} más`
}

/** Agrupa por estudiante los días cerrados que quedaron sin clasificar (N-61). */
function sinClasificarPorEstudiante(lista: SinClasificar[]) {
  const grupos = new Map<string, Omit<SinClasificar, 'fecha'> & { fechas: string[] }>()
  for (const { fecha, ...estudiante } of lista) {
    const grupo = grupos.get(estudiante.estudiante_id) ?? { ...estudiante, fechas: [] }
    grupo.fechas.push(fecha)
    grupos.set(estudiante.estudiante_id, grupo)
  }
  return [...grupos.values()]
}

/**
 * Cierre mensual (RF-MES-01 a 05): vista previa por aula, grado o secundaria,
 * cierre de las aulas listas y reapertura (solo administrador, con motivo).
 * ADMIN y AUXILIAR; los requisitos los decide el servidor.
 */
export function CierreMensualPage() {
  const esAdmin = tieneAlgunRol(useCuenta().roles, ['ADMIN'])
  const anios = useAnioElegido()
  const anio = anios.elegido
  const aulas = useAulas(anio?.id ?? null)
  const [mesElegido, setMesElegido] = useState<string | null>(null)
  const [alcance, setAlcance] = useState<AlcanceMensual>('SECUNDARIA')
  const [grado, setGrado] = useState('1')
  const [aulaId, setAulaId] = useState('')
  const [confirmando, setConfirmando] = useState(false)
  const [reabriendo, setReabriendo] = useState<AulaMensual | null>(null)
  const [mensaje, setMensaje] = useState<string | null>(null)

  const mes = mesElegido ?? (anio ? mesPorDefecto(anio, hoyIso()) : null)
  const datos: DatosMensual | null = mes
    ? {
        mes,
        alcance,
        aula_id: alcance === 'AULA' ? aulaId || undefined : undefined,
        grado: alcance === 'GRADO' ? Number(grado) : undefined,
      }
    : null
  const listo = datos !== null && (alcance !== 'AULA' || Boolean(aulaId))
  const vista = useConsulta(
    `mensual:${JSON.stringify(datos)}`,
    (senal) => (listo && datos ? servicioMensual.vistaPrevia(datos, senal) : Promise.resolve(null)),
    { soloDeEstaClave: true },
  )
  const pendientes = useConsulta('meses-pendientes', (senal) => servicioMensual.pendientes(senal))
  const historial = useConsulta(`historial-mensual:${anio?.id ?? ''}:${mes ?? ''}`, (senal) =>
    anio && mes ? servicioMensual.historial(anio.id, mes, senal) : Promise.resolve([]),
  )
  const listas = (vista.datos?.aulas ?? []).filter((a) => a.estado === 'LISTO')

  function recargar() {
    vista.recargar()
    pendientes.recargar()
    historial.recargar()
  }

  return (
    <div className="mx-auto flex max-w-pagina flex-col gap-5">
      <div>
        <h1 className="flex items-center gap-2 text-2xl font-semibold text-texto">
          <CalendarCheck2 className="size-6" aria-hidden="true" />
          Cerrar el mes
        </h1>
        <p className="mt-1 text-sm text-texto-suave">
          Al terminar el mes, ciérralo por aula: queda guardada una versión del reporte y ya no se
          puede cambiar la asistencia de ese mes. Para cerrarlo, todos sus días de clases deben
          estar cerrados y no puede quedar ninguna puntualidad pendiente.
        </p>
      </div>

      {pendientes.datos && pendientes.datos.length > 0 ? (
        <Aviso tipo="aviso">
          Meses terminados sin cerrar:{' '}
          {pendientes.datos.map((p) => `${nombreMes(p.mes)} (${p.aulas.join(', ')})`).join(' · ')}.
        </Aviso>
      ) : null}
      {mensaje ? <Aviso tipo="exito">{mensaje}</Aviso> : null}

      <section className="grilla-filtros rounded-xl border border-borde bg-superficie p-4">
        <SelectorAnio
          anios={anios.anios}
          elegido={anio}
          alElegir={(id) => {
            anios.elegir(id)
            setMesElegido(null)
            setAulaId('')
          }}
        />
        <Selector
          etiqueta="Mes"
          value={mes ?? ''}
          onChange={(e) => {
            setMesElegido(e.target.value)
            setMensaje(null)
          }}
        >
          {(anio ? mesesDelAnio(anio) : []).map((m) => (
            <option key={m} value={m}>
              {nombreMes(m)}
            </option>
          ))}
        </Selector>
        <Selector
          etiqueta="Alcance"
          value={alcance}
          onChange={(e) => setAlcance(e.target.value as AlcanceMensual)}
        >
          <option value="SECUNDARIA">Toda la secundaria</option>
          <option value="GRADO">Un grado</option>
          <option value="AULA">Un aula</option>
        </Selector>
        {alcance === 'GRADO' ? (
          <Selector etiqueta="Grado" value={grado} onChange={(e) => setGrado(e.target.value)}>
            {[1, 2, 3, 4, 5].map((g) => (
              <option key={g} value={g}>
                {g}.º grado
              </option>
            ))}
          </Selector>
        ) : alcance === 'AULA' ? (
          <Selector etiqueta="Aula" value={aulaId} onChange={(e) => setAulaId(e.target.value)}>
            <option value="">Elige un aula</option>
            {aulas.map((a) => (
              <option key={a.id} value={a.id}>
                {a.nombre}
              </option>
            ))}
          </Selector>
        ) : null}
      </section>

      {vista.error ? <Aviso tipo="error">{vista.error}</Aviso> : null}
      {listo && vista.cargando && !vista.datos ? <Cargando texto="Revisando el mes…" /> : null}
      {vista.datos ? (
        <section aria-label="Vista previa del cierre mensual" className="flex flex-col gap-3">
          <ul className="flex flex-col gap-2">
            {vista.datos.aulas.map((a) => (
              <li
                key={a.aula_id}
                className="flex flex-col gap-2 rounded-lg border border-borde bg-superficie p-3 text-sm sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="flex flex-col gap-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold text-texto">{a.aula}</span>
                    <Insignia tono={TONO[a.estado]}>
                      {ETIQUETA_ESTADO_MENSUAL[a.estado]}
                      {a.cierre ? ` · versión ${a.cierre.version}` : ''}
                    </Insignia>
                    <span className="text-xs text-texto-suave">
                      {plural(a.estudiantes, 'estudiante', 'estudiantes')}
                    </span>
                  </div>
                  {a.estado === 'DIAS_SIN_CERRAR' ? (
                    <p className="text-xs text-texto-suave">
                      Días sin cerrar: {diasCortos(a.dias_sin_cerrar)}.{' '}
                      <Link to="/asistencia/cierre" className="text-primario underline">
                        Ir a «Cerrar el día»
                      </Link>
                    </p>
                  ) : null}
                  {a.estado === 'PENDIENTES' ? (
                    <p className="text-xs text-texto-suave">
                      {plural(a.pendientes, 'presencia', 'presencias')} sin puntualidad.{' '}
                      <Link to="/asistencia/correccion" className="text-primario underline">
                        Corregir en «Corregir asistencia»
                      </Link>
                    </p>
                  ) : null}
                  {a.estado === 'SIN_CLASIFICAR' ? (
                    <div className="text-xs text-texto-suave">
                      <p>
                        Sin clasificación en días ya cerrados (se incorporaron después del cierre).
                        Registra su ingreso o regularízalos:{' '}
                        <Link to="/asistencia/correccion" className="text-primario underline">
                          Corregir asistencia
                        </Link>
                      </p>
                      <ul className="mt-1 list-disc pl-5">
                        {sinClasificarPorEstudiante(a.sin_clasificar ?? []).map((s) => (
                          <li key={s.estudiante_id}>
                            {s.apellidos}, {s.nombres} ({s.codigo}):{' '}
                            {s.fechas.length === 1 ? 'día' : 'días'} {diasCortos(s.fechas)}
                          </li>
                        ))}
                      </ul>
                    </div>
                  ) : null}
                  {a.salidas_sin_registrar > 0 && a.estado !== 'MES_EN_CURSO' ? (
                    <p className="text-xs text-texto-suave">
                      Observación: {plural(a.salidas_sin_registrar, 'ingreso', 'ingresos')} sin
                      salida registrada (no impide el cierre).
                    </p>
                  ) : null}
                  {a.cierre ? (
                    <p className="text-xs text-texto-suave">
                      Cerrado el {instanteLegible(a.cierre.cerrado_en)}
                      {a.cierre.cerrado_por ? ` por ${a.cierre.cerrado_por}` : ''}.
                    </p>
                  ) : null}
                </div>
                {esAdmin && a.estado === 'YA_CERRADO' ? (
                  <Boton variante="secundario" onClick={() => setReabriendo(a)}>
                    Reabrir
                  </Boton>
                ) : null}
              </li>
            ))}
          </ul>
          <div className="flex justify-end">
            <Boton onClick={() => setConfirmando(true)} disabled={listas.length === 0}>
              <LockKeyhole className="size-4" aria-hidden="true" />
              Cerrar {plural(listas.length, 'aula', 'aulas')}
            </Boton>
          </div>
        </section>
      ) : null}

      {historial.datos && historial.datos.some((c) => c.estado === 'SUSTITUIDA') ? (
        <section className="flex flex-col gap-2 rounded-lg border border-borde bg-superficie p-4">
          <h2 className="text-sm font-semibold text-texto">
            Versiones de {mes ? nombreMes(mes) : ''}
          </h2>
          <ul className="flex flex-col gap-1 text-xs text-texto-suave">
            {historial.datos.map((c) => (
              <li key={c.id}>
                {c.aula} · versión {c.version} · {c.estado === 'VIGENTE' ? 'vigente' : 'sustituida'}{' '}
                · cerrada {instanteLegible(c.cerrado_en)}
                {c.motivo_reapertura ? ` · reabierta: ${c.motivo_reapertura}` : ''}
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {confirmando && mes ? (
        <DialogoMotivo
          abierto
          titulo={`Cerrar ${nombreMes(mes)}`}
          descripcion={`Se ${listas.length === 1 ? 'cerrará' : 'cerrarán'} ${plural(listas.length, 'aula', 'aulas')}: ${listas.map((a) => a.aula).join(', ')}. Después ya no se podrá cambiar la asistencia de ese mes sin que un administrador lo reabra.`}
          textoBoton="Cerrar el mes"
          requiereMotivo={false}
          ejecutar={(operationId) => servicioMensual.cerrar(operationId, datos!)}
          alCerrar={() => setConfirmando(false)}
          alCompletar={(r: ResultadoMensual) => {
            setMensaje(
              `${nombreMes(r.mes)}: ${plural(r.aulas.filter((a) => a.estado === 'CERRADO').length, 'aula cerrada', 'aulas cerradas')}.`,
            )
            recargar()
          }}
        />
      ) : null}
      {reabriendo ? (
        <DialogoMotivo
          abierto
          titulo={`Reabrir ${reabriendo.aula} · ${nombreMes(reabriendo.mes)}`}
          descripcion={`Se podrá volver a cambiar la asistencia del mes. La versión ${reabriendo.cierre?.version ?? ''} queda guardada como sustituida y al cerrar de nuevo se crea otra.`}
          textoBoton="Reabrir el mes"
          peligro
          ejecutar={(operationId, motivo) =>
            servicioMensual.reabrir(operationId, {
              aula_id: reabriendo.aula_id,
              mes: reabriendo.mes,
              motivo,
            })
          }
          alCerrar={() => setReabriendo(null)}
          alCompletar={(r) => {
            setMensaje(`${r.aula}: ${nombreMes(r.mes)} reabierto.`)
            recargar()
          }}
        />
      ) : null}
    </div>
  )
}
