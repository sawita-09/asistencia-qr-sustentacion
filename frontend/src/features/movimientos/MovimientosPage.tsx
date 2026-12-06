import { ArrowLeftRight, Clock, LogOut } from 'lucide-react'
import { useId, useState } from 'react'

import { Aviso } from '../../components/Aviso'
import { Boton } from '../../components/Boton'
import { Campo } from '../../components/Campo'
import { Cargando } from '../../components/Cargando'
import { EncabezadoPagina } from '../../components/EncabezadoPagina'
import { Insignia } from '../../components/Insignia'
import { useConsulta } from '../../hooks/useConsulta'
import { servicioCorrecciones } from '../../services/correcciones'
import { servicioMovimientos } from '../../services/movimientos'
import { ETIQUETA_PERMANENCIA, type Permanencia } from '../../types/asistencia'
import { ETIQUETA_TIPO_HECHO, type DiaEstudiante } from '../../types/correcciones'
import type { EstudianteResumen } from '../../types/estudiantes'
import { BuscadorEstudiante } from '../estudiantes/BuscadorEstudiante'
import { horaCorta, hoyIso, instanteLegible } from '../organizacion/formato'
import {
  DialogoAnularMovimiento,
  DialogoConvertir,
  DialogoRetorno,
  DialogoSalidaAutorizada,
  type Destino,
} from './DialogosMovimiento'
import { PanelFuera } from './PanelFuera'
import { PanelPermanencias } from './PanelPermanencias'
import { accionesMovimiento, type AccionMovimiento } from './reglas'

type Abierto = AccionMovimiento | 'ANULAR' | null

const TONO_PERMANENCIA: Record<Permanencia, 'exito' | 'aviso' | 'neutro' | 'primario'> = {
  SIN_INGRESO: 'neutro',
  DENTRO: 'exito',
  FUERA_TEMPORAL: 'aviso',
  SALIDA_DEFINITIVA: 'primario',
  SALIDA_AUTOMATICA_NO_CONFIRMADA: 'aviso',
}

const TEXTO_ACCION: Record<AccionMovimiento, string> = {
  TEMPORAL: 'Salida temporal',
  ANTICIPADA: 'Salida anticipada',
  RETORNO: 'Registrar retorno',
  CONVERTIR: 'Convertir en definitiva',
  REINGRESO: 'Reingreso',
}

/**
 * Movimientos (E2, RF-SAL-01 a 05): salidas anticipadas y temporales, retornos,
 * conversiones y reingresos, siempre con motivo y quién autoriza. Arriba, el
 * estudiante y su estado de hoy; abajo, «Fuera ahora» y «Permanencias» (N-186).
 * ADMIN y AUXILIAR.
 */
export function MovimientosPage() {
  const [elegido, setElegido] = useState<EstudianteResumen | null>(null)
  const [fecha, setFecha] = useState(hoyIso())
  const [mensaje, setMensaje] = useState<string | null>(null)
  const [version, setVersion] = useState(0)
  const [pestana, setPestana] = useState<'fuera' | 'permanencias'>('fuera')
  const idPestanas = useId()

  const dia = useConsulta(`movimientos-dia:${elegido?.id ?? ''}|${fecha}|${version}`, (senal) =>
    elegido && fecha ? servicioCorrecciones.dia(elegido.id, fecha, senal) : Promise.resolve(null),
  )
  // Solo para el contador de la pestaña; el panel hace su propia consulta.
  const fuera = useConsulta(`movimientos-fuera-contador:${version}`, (senal) =>
    servicioMovimientos.fuera({}, senal),
  )
  const fueraAhora = fuera.datos?.filas.length ?? 0

  function completar(texto: string) {
    setMensaje(texto)
    setVersion((v) => v + 1)
  }

  return (
    <div className="mx-auto flex max-w-pagina flex-col gap-5">
      <EncabezadoPagina
        Icono={ArrowLeftRight}
        titulo="Salidas y regresos"
        descripcion="Salidas antes de hora, salidas temporales, retornos y permanencias después de la salida. Cada salida necesita el motivo y quién la autoriza."
      />
      <Aviso tipo="info">Ningún movimiento cambia la clasificación del ingreso.</Aviso>

      {mensaje ? <Aviso tipo="exito">{mensaje}</Aviso> : null}

      {/* N-186: lo más usado arriba: buscar al estudiante, con la fecha al lado. */}
      <section
        aria-labelledby="titulo-estudiante"
        data-ayuda="pantalla:movimientos:buscador"
        className="flex flex-col gap-4 rounded-xl border border-borde bg-superficie p-4 sm:p-5"
      >
        <h2 id="titulo-estudiante" className="text-base font-semibold text-texto">
          Registrar un movimiento
        </h2>
        <div className="grid gap-3 sm:grid-cols-[1fr_12rem] sm:items-end">
          <BuscadorEstudiante
            elegido={elegido}
            alElegir={(e) => {
              setElegido(e)
              setMensaje(null)
            }}
            focoInicial
          />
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
        </div>
        {fecha !== hoyIso() ? (
          <Aviso tipo="info">
            Fecha pasada: solo para cargar lo anotado en papel. La hora real es obligatoria.
          </Aviso>
        ) : null}
        {elegido ? (
          <>
            {dia.error ? <Aviso tipo="error">{dia.error}</Aviso> : null}
            {dia.cargando && !dia.datos ? <Cargando texto="Cargando el día…" /> : null}
            {dia.datos ? (
              <DiaMovimientos
                key={`${dia.datos.estudiante.id}|${dia.datos.fecha}`}
                dia={dia.datos}
                alCompletar={completar}
              />
            ) : null}
          </>
        ) : null}
      </section>

      <div className="flex flex-col gap-3">
        <div
          role="tablist"
          aria-label="Listas del día"
          data-ayuda="pantalla:movimientos:listas"
          className="flex gap-1 border-b border-borde"
        >
          {(
            [
              ['fuera', fueraAhora > 0 ? `Fuera ahora (${fueraAhora})` : 'Fuera ahora', LogOut],
              ['permanencias', 'Permanencias', Clock],
            ] as const
          ).map(([clave, texto, Icono]) => (
            <button
              key={clave}
              id={`${idPestanas}-${clave}`}
              type="button"
              role="tab"
              aria-selected={pestana === clave}
              aria-controls={`${idPestanas}-panel`}
              tabIndex={pestana === clave ? 0 : -1}
              onClick={() => setPestana(clave)}
              className={`-mb-px inline-flex min-h-11 items-center gap-2 rounded-t-lg border-b-2 px-4 text-sm font-medium ${
                pestana === clave
                  ? 'border-primario bg-primario-suave text-primario'
                  : 'border-transparent text-texto-suave hover:text-texto'
              }`}
            >
              <Icono className="size-4" aria-hidden="true" />
              {texto}
            </button>
          ))}
        </div>
        <div
          id={`${idPestanas}-panel`}
          role="tabpanel"
          aria-labelledby={`${idPestanas}-${pestana}`}
        >
          {pestana === 'fuera' ? (
            <PanelFuera version={version} alCompletar={completar} />
          ) : (
            <PanelPermanencias version={version} alCompletar={completar} />
          )}
        </div>
      </div>
    </div>
  )
}

function DiaMovimientos({
  dia,
  alCompletar,
}: {
  dia: DiaEstudiante
  alCompletar: (texto: string) => void
}) {
  const [abierto, setAbierto] = useState<Abierto>(null)
  const { permanencia, acciones, convertible, anulable, bloqueo } = accionesMovimiento(dia)
  const destino: Destino = {
    estudianteId: dia.estudiante.id,
    nombre: `${dia.estudiante.apellidos}, ${dia.estudiante.nombres}`,
    fecha: dia.fecha,
  }
  const cerrar = () => setAbierto(null)
  const prevista = convertible?.autorizacion?.hora_prevista_retorno ?? null

  const vigentes = dia.hechos.filter((h) => !h.anulado_en)
  const ultimo = vigentes[vigentes.length - 1]
  const desde = ultimo
    ? ultimo.tipo === 'SALIDA_AUTOMATICA'
      ? horaCorta(ultimo.hora_programada)
      : horaCorta(ultimo.hora_observada)
    : null

  return (
    <section
      aria-label="Estado de hoy"
      data-ayuda="pantalla:movimientos:estado"
      className="flex flex-col gap-4 rounded-lg border border-borde bg-fondo p-4"
    >
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <Insignia tono={TONO_PERMANENCIA[permanencia]}>
          {ETIQUETA_PERMANENCIA[permanencia]}
        </Insignia>
        {desde && permanencia !== 'SIN_INGRESO' ? (
          <span className="text-texto">
            {ETIQUETA_PERMANENCIA[permanencia]} desde las {desde}
          </span>
        ) : null}
      </div>
      {bloqueo ? <Aviso tipo="info">{bloqueo}</Aviso> : null}

      {acciones.length > 0 || anulable ? (
        <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
          {acciones.map((a, i) => (
            <Boton
              key={a}
              variante={i === 0 ? 'primario' : 'secundario'}
              onClick={() => setAbierto(a)}
            >
              {TEXTO_ACCION[a]}
            </Boton>
          ))}
          {anulable ? (
            <Boton variante="secundario" onClick={() => setAbierto('ANULAR')}>
              Anular el último movimiento
            </Boton>
          ) : null}
        </div>
      ) : null}

      <div className="flex flex-col gap-1">
        <h3 className="text-sm font-semibold text-texto">Línea de tiempo del día</h3>
        {dia.hechos.length === 0 ? (
          <p className="text-sm text-texto-suave">No hay ingresos ni salidas registrados.</p>
        ) : (
          <ol
            aria-label="Línea de tiempo"
            data-ayuda="pantalla:movimientos:linea"
            className="divide-y divide-borde"
          >
            {dia.hechos.map((h) => (
              <li key={h.id} className="flex flex-col gap-1 py-2 text-sm">
                <div className="flex flex-wrap items-center gap-2">
                  <span className={h.anulado_en ? 'text-texto-suave line-through' : 'text-texto'}>
                    {ETIQUETA_TIPO_HECHO[h.tipo] ?? h.tipo} ·{' '}
                    {h.tipo === 'SALIDA_AUTOMATICA'
                      ? `programada ${horaCorta(h.hora_programada)} (no observada)`
                      : horaCorta(h.hora_observada)}
                  </span>
                  {h.minutos_retraso ? (
                    <Insignia tono="peligro">{h.minutos_retraso} min de retraso</Insignia>
                  ) : null}
                  {h.anulado_en ? <Insignia tono="peligro">Anulado</Insignia> : null}
                </div>
                {h.autorizacion ? (
                  <p className="text-xs text-texto-suave">
                    Autorizó {h.autorizacion.autoriza} · {h.autorizacion.motivo}
                    {h.autorizacion.hora_prevista_retorno
                      ? ` · debía volver ${horaCorta(h.autorizacion.hora_prevista_retorno)}`
                      : ''}
                  </p>
                ) : h.motivo || h.nota ? (
                  <p className="text-xs text-texto-suave">{h.motivo ?? h.nota}</p>
                ) : null}
                {h.anulado_en ? (
                  <p className="text-xs text-texto-suave">
                    Anulado el {instanteLegible(h.anulado_en)}: {h.motivo_anulacion}
                  </p>
                ) : null}
              </li>
            ))}
          </ol>
        )}
      </div>

      {abierto === 'TEMPORAL' || abierto === 'ANTICIPADA' || abierto === 'REINGRESO' ? (
        <DialogoSalidaAutorizada
          abierto
          tipo={abierto}
          destino={destino}
          alCerrar={cerrar}
          alCompletar={alCompletar}
        />
      ) : null}
      {abierto === 'RETORNO' ? (
        <DialogoRetorno
          abierto
          destino={destino}
          prevista={prevista}
          alCerrar={cerrar}
          alCompletar={alCompletar}
        />
      ) : null}
      {abierto === 'CONVERTIR' && convertible ? (
        <DialogoConvertir
          abierto
          destino={destino}
          salida={convertible}
          alCerrar={cerrar}
          alCompletar={alCompletar}
        />
      ) : null}
      {abierto === 'ANULAR' && anulable ? (
        <DialogoAnularMovimiento
          abierto
          dia={dia}
          movimiento={anulable}
          alCerrar={cerrar}
          alCompletar={alCompletar}
        />
      ) : null}
    </section>
  )
}
