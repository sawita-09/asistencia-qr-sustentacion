import { FilePen } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { useSearchParams } from 'react-router'

import { Aviso } from '../../components/Aviso'
import { Boton } from '../../components/Boton'
import { Campo } from '../../components/Campo'
import { Cargando } from '../../components/Cargando'
import { Insignia } from '../../components/Insignia'
import { useConsulta } from '../../hooks/useConsulta'
import { servicioCorrecciones } from '../../services/correcciones'
import { ETIQUETA_CLASIFICACION } from '../../types/asistencia'
import {
  ETIQUETA_ALCANCE,
  ETIQUETA_ORIGEN,
  ETIQUETA_TIPO_HECHO,
  type DiaEstudiante,
} from '../../types/correcciones'
import { textoAula } from '../estudiantes/aula'
import { BuscadorEstudiante } from '../estudiantes/BuscadorEstudiante'
import { useEstudianteElegido } from '../estudiantes/useEstudianteElegido'
import { fechaLegible, horaCorta, hoyIso, instanteLegible } from '../organizacion/formato'
import { DialogoAnularIngreso, DialogoPresencia, DialogoRegularizar } from './DialogosCorreccion'
import { accionesDisponibles, resumenFechas, tonoClasificacion } from './reglas'

type Abierto = 'regularizar' | 'presencia' | 'anular' | null

/**
 * «Corregir asistencia» (antes «Corrección del día», N-178): un día de un
 * estudiante (Base §6.8). Ver lo registrado y
 * regularizar, confirmar presencia sin hora o anular un ingreso por error.
 * ADMIN y AUXILIAR. La precedencia (§7.5) la decide el servidor.
 */
export function CorreccionPage() {
  const [parametros] = useSearchParams()
  const { elegido, error, elegir } = useEstudianteElegido()
  const [fecha, setFecha] = useState(parametros.get('fecha') ?? hoyIso())
  const [abierto, setAbierto] = useState<Abierto>(null)
  const [mensaje, setMensaje] = useState<string | null>(null)

  const dia = useConsulta(`dia:${elegido?.id ?? ''}|${fecha}`, (senal) =>
    elegido && fecha ? servicioCorrecciones.dia(elegido.id, fecha, senal) : Promise.resolve(null),
  )

  function completar(texto: string) {
    setMensaje(texto)
    dia.recargar()
  }

  return (
    <div className="mx-auto flex max-w-4xl flex-col gap-5">
      <div>
        <h1 className="flex items-center gap-2 text-2xl font-semibold text-texto">
          <FilePen className="size-6" aria-hidden="true" />
          Corregir asistencia
        </h1>
        <p className="mt-1 text-sm text-texto-suave">
          Revisa lo registrado de un estudiante en una fecha y corrígelo con motivo. Todo cambio
          queda auditado; nada se borra.
        </p>
      </div>

      <BuscadorEstudiante
        elegido={elegido}
        alElegir={(e) => {
          elegir(e)
          setMensaje(null)
        }}
      />
      {error ? <Aviso tipo="error">{error}</Aviso> : null}

      {elegido ? (
        <section className="flex flex-col gap-4 rounded-lg border border-borde bg-superficie p-4">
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
              required
              max={hoyIso()}
              value={fecha}
              onChange={(e) => {
                setFecha(e.target.value)
                setMensaje(null)
              }}
              className="sm:w-48"
            />
          </div>
          {mensaje ? <Aviso tipo="exito">{mensaje}</Aviso> : null}
          {dia.error ? <Aviso tipo="error">{dia.error}</Aviso> : null}
          {dia.cargando && !dia.datos ? <Cargando texto="Cargando el día…" /> : null}
          {dia.datos ? (
            <DetalleDia
              dia={dia.datos}
              abierto={abierto}
              alAbrir={setAbierto}
              alCompletar={completar}
            />
          ) : null}
        </section>
      ) : null}
    </div>
  )
}

function DetalleDia({
  dia,
  abierto,
  alAbrir,
  alCompletar,
}: {
  dia: DiaEstudiante
  abierto: Abierto
  alAbrir: (a: Abierto) => void
  alCompletar: (texto: string) => void
}) {
  const acciones = accionesDisponibles(dia)
  const final = dia.estado?.clasificacion_final ?? null
  const cerrar = () => alAbrir(null)

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className="text-texto-suave">Clasificación vigente:</span>
        <Insignia tono={tonoClasificacion(final)}>
          {final ? (ETIQUETA_CLASIFICACION[final] ?? final) : 'Sin ingreso registrado'}
        </Insignia>
        {dia.estado ? (
          <span className="text-xs text-texto-suave">
            por {ETIQUETA_ORIGEN[dia.estado.origen] ?? dia.estado.origen}
          </span>
        ) : null}
        <Insignia tono={dia.cerrado ? 'neutro' : 'aviso'}>
          {dia.cerrado ? 'Día cerrado' : 'Día sin cerrar'}
        </Insignia>
      </div>

      {acciones.bloqueo ? <Aviso tipo="info">{acciones.bloqueo}</Aviso> : null}
      {final === 'PENDIENTE' ? (
        <Aviso tipo="aviso">
          Presencia confirmada sin hora: falta decidir si fue puntual o tardanza. Regulariza el día.
        </Aviso>
      ) : null}

      <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
        {acciones.regularizar ? (
          <Boton onClick={() => alAbrir('regularizar')}>Regularizar</Boton>
        ) : null}
        {acciones.confirmarPresencia ? (
          <Boton variante="secundario" onClick={() => alAbrir('presencia')}>
            Confirmar presencia sin hora
          </Boton>
        ) : null}
        {acciones.anular ? (
          <Boton variante="secundario" onClick={() => alAbrir('anular')}>
            Anular el ingreso
          </Boton>
        ) : null}
      </div>

      <Bloque titulo="Registros del día">
        {dia.hechos.length === 0 ? (
          <p className="text-sm text-texto-suave">No hay ingresos ni salidas registrados.</p>
        ) : (
          <ul className="divide-y divide-borde">
            {dia.hechos.map((h) => (
              <li key={h.id} className="flex flex-col gap-1 py-2 text-sm">
                <div className="flex flex-wrap items-center gap-2">
                  <span className={h.anulado_en ? 'text-texto-suave line-through' : 'text-texto'}>
                    {ETIQUETA_TIPO_HECHO[h.tipo] ?? h.tipo}
                    {h.clasificacion ? ` · ${ETIQUETA_CLASIFICACION[h.clasificacion]}` : ''}
                  </span>
                  <span className="text-xs text-texto-suave">
                    {h.origen === 'QR' ? 'QR' : 'Manual'} · hora real{' '}
                    {h.hora_observada ? horaCorta(h.hora_observada) : 'desconocida'} · registrado{' '}
                    {instanteLegible(h.registrada_en)}
                  </span>
                  {h.diferido ? <Insignia tono="aviso">Sin conexión</Insignia> : null}
                  {h.anulado_en ? <Insignia tono="peligro">Anulado</Insignia> : null}
                </div>
                {h.diferido && h.hora_dispositivo ? (
                  <p className="text-xs text-texto-suave">
                    Leído sin conexión: la hora real es la hora del equipo (
                    {instanteLegible(h.hora_dispositivo)}); se registró al volver la red.
                  </p>
                ) : null}
                {h.motivo || h.nota ? (
                  <p className="text-xs text-texto-suave">{h.motivo ?? h.nota}</p>
                ) : null}
                {h.anulado_en ? (
                  <p className="text-xs text-texto-suave">
                    Anulado el {instanteLegible(h.anulado_en)}: {h.motivo_anulacion}
                  </p>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </Bloque>

      {dia.regularizaciones.length > 0 ? (
        <Bloque titulo="Regularizaciones">
          <ul className="divide-y divide-borde">
            {dia.regularizaciones.map((r) => (
              <li key={r.id} className="flex flex-col gap-1 py-2 text-sm">
                <span className="text-texto">
                  {ETIQUETA_CLASIFICACION[r.clasificacion]} · {instanteLegible(r.creada_en)}
                  {r.actor ? ` · ${r.actor}` : ''}
                </span>
                <span className="text-xs text-texto-suave">
                  Motivo: {r.motivo} · Fundamento: {r.fundamento}
                </span>
              </li>
            ))}
          </ul>
        </Bloque>
      ) : null}

      {dia.justificaciones.length > 0 ? (
        <Bloque titulo="Justificaciones que cubren la fecha">
          <ul className="divide-y divide-borde">
            {dia.justificaciones.map((j) => (
              <li key={j.id} className="flex flex-wrap items-center gap-2 py-2 text-sm">
                <span className="text-texto">
                  {ETIQUETA_ALCANCE[j.alcance]} · {j.referencia}
                </span>
                <span className="text-xs text-texto-suave">
                  {resumenFechas(j.fechas, fechaLegible)}
                </span>
                {j.estado === 'ANULADA' ? <Insignia tono="peligro">Anulada</Insignia> : null}
              </li>
            ))}
          </ul>
        </Bloque>
      ) : null}

      <DialogoRegularizar
        dia={dia}
        abierto={abierto === 'regularizar'}
        alCerrar={cerrar}
        alCompletar={() => alCompletar('Día regularizado.')}
      />
      <DialogoPresencia
        dia={dia}
        abierto={abierto === 'presencia'}
        alCerrar={cerrar}
        alCompletar={() => alCompletar('Presencia confirmada: queda pendiente de puntualidad.')}
      />
      {acciones.anular ? (
        <DialogoAnularIngreso
          dia={dia}
          ingreso={acciones.anular}
          abierto={abierto === 'anular'}
          alCerrar={cerrar}
          alCompletar={() => alCompletar('Ingreso anulado.')}
        />
      ) : null}
    </div>
  )
}

function Bloque({ titulo, children }: { titulo: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-1">
      <h2 className="text-sm font-semibold text-texto">{titulo}</h2>
      {children}
    </section>
  )
}
