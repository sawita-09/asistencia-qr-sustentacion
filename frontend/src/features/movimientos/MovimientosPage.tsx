import { ArrowLeftRight } from 'lucide-react'
import { useState } from 'react'

import { Aviso } from '../../components/Aviso'
import { Boton } from '../../components/Boton'
import { Campo } from '../../components/Campo'
import { Cargando } from '../../components/Cargando'
import { Insignia } from '../../components/Insignia'
import { useConsulta } from '../../hooks/useConsulta'
import { servicioCorrecciones } from '../../services/correcciones'
import { ETIQUETA_PERMANENCIA, type Permanencia } from '../../types/asistencia'
import { ETIQUETA_TIPO_HECHO, type DiaEstudiante } from '../../types/correcciones'
import type { EstudianteResumen } from '../../types/estudiantes'
import { textoAula } from '../estudiantes/aula'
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
 * conversiones y reingresos, siempre con motivo y quién autoriza. Arriba, quién
 * está fuera ahora; abajo, el día de un estudiante. ADMIN y AUXILIAR.
 */
export function MovimientosPage() {
  const [elegido, setElegido] = useState<EstudianteResumen | null>(null)
  const [fecha, setFecha] = useState(hoyIso())
  const [mensaje, setMensaje] = useState<string | null>(null)
  const [version, setVersion] = useState(0)

  const dia = useConsulta(`movimientos-dia:${elegido?.id ?? ''}|${fecha}|${version}`, (senal) =>
    elegido && fecha ? servicioCorrecciones.dia(elegido.id, fecha, senal) : Promise.resolve(null),
  )

  function completar(texto: string) {
    setMensaje(texto)
    setVersion((v) => v + 1)
  }

  return (
    <div className="mx-auto flex max-w-4xl flex-col gap-5">
      <div>
        <h1 className="flex items-center gap-2 text-2xl font-semibold text-texto">
          <ArrowLeftRight className="size-6" aria-hidden="true" />
          Movimientos
        </h1>
        <p className="mt-1 text-sm text-texto-suave">
          Salidas antes de hora, salidas temporales, retornos y permanencias después de la salida.
          Cada salida necesita el motivo y quién la autoriza. Ningún movimiento cambia la
          clasificación del ingreso.
        </p>
      </div>

      {mensaje ? <Aviso tipo="exito">{mensaje}</Aviso> : null}

      <PanelFuera version={version} alCompletar={completar} />

      <PanelPermanencias version={version} alCompletar={completar} />

      <section
        aria-labelledby="titulo-estudiante"
        className="flex flex-col gap-4 rounded-lg border border-borde bg-superficie p-4"
      >
        <h2 id="titulo-estudiante" className="text-base font-semibold text-texto">
          Registrar un movimiento
        </h2>
        <BuscadorEstudiante
          elegido={elegido}
          alElegir={(e) => {
            setElegido(e)
            setMensaje(null)
          }}
        />
        {elegido ? (
          <>
            <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
              <p className="text-sm">
                <span className="font-semibold text-texto">
                  {elegido.apellidos}, {elegido.nombres}
                </span>{' '}
                <span className="text-texto-suave">
                  · {elegido.codigo} · {textoAula(elegido)}
                </span>
              </p>
              <Campo
                etiqueta="Fecha"
                type="date"
                max={hoyIso()}
                value={fecha}
                onChange={(e) => {
                  setFecha(e.target.value)
                  setMensaje(null)
                }}
                className="sm:w-48"
              />
            </div>
            {fecha !== hoyIso() ? (
              <Aviso tipo="info">
                Fecha pasada: solo para cargar lo anotado en papel. La hora real es obligatoria.
              </Aviso>
            ) : null}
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

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className="text-texto-suave">Ahora:</span>
        <Insignia tono={TONO_PERMANENCIA[permanencia]}>
          {ETIQUETA_PERMANENCIA[permanencia]}
        </Insignia>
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

      <section className="flex flex-col gap-1">
        <h3 className="text-sm font-semibold text-texto">Registros del día</h3>
        {dia.hechos.length === 0 ? (
          <p className="text-sm text-texto-suave">No hay ingresos ni salidas registrados.</p>
        ) : (
          <ol className="divide-y divide-borde">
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
      </section>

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
    </div>
  )
}
