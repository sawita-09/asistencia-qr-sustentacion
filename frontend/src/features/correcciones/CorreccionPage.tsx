import { ArrowLeft, FilePen } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { useSearchParams } from 'react-router'

import { Aviso } from '../../components/Aviso'
import { Boton } from '../../components/Boton'
import { Campo } from '../../components/Campo'
import { Cargando } from '../../components/Cargando'
import { FiltroPorEstado } from '../../components/FiltroPorEstado'
import { Insignia } from '../../components/Insignia'
import { Selector } from '../../components/Selector'
import { useConsulta } from '../../hooks/useConsulta'
import { plural } from '../../lib/plural'
import { servicioAsistencia } from '../../services/asistencia'
import { servicioCorrecciones } from '../../services/correcciones'
import { ETIQUETA_CLASIFICACION, type FilaRelacion } from '../../types/asistencia'
import {
  ETIQUETA_ALCANCE,
  ETIQUETA_ORIGEN,
  ETIQUETA_TIPO_HECHO,
  type DiaEstudiante,
} from '../../types/correcciones'
import { filtrarPorEstado, opcionesPorEstado, textoIngreso } from '../asistencia/relacion'
import { textoAula } from '../estudiantes/aula'
import { BuscadorEstudiante } from '../estudiantes/BuscadorEstudiante'
import { useAulas } from '../estudiantes/useAulas'
import { useEstudianteElegido } from '../estudiantes/useEstudianteElegido'
import { fechaLegible, horaCorta, hoyIso, instanteLegible } from '../organizacion/formato'
import { useAnioElegido } from '../organizacion/useAnioElegido'
import { DialogoAnularIngreso, DialogoPresencia, DialogoRegularizar } from './DialogosCorreccion'
import { DialogoJustificar } from './PanelJustificaciones'
import { accionesDisponibles, resumenFechas, tonoClasificacion } from './reglas'

type Abierto = 'regularizar' | 'presencia' | 'anular' | null

/** Se justifica una falta o una tardanza: a esas filas se les ofrece «Justificar». */
const JUSTIFICABLE = ['FALTA', 'TARDANZA']

/**
 * «Corregir asistencia» (antes «Corrección del día», N-178): un día de un
 * estudiante (Base §6.8). Ver lo registrado y
 * regularizar, confirmar presencia sin hora o anular un ingreso por error.
 * Abre con la lista del día por aula o grado, filtrada por estado (W16, pedido de la usuaria):
 * se toca «Corregir» o «Justificar» sin buscar al estudiante por su nombre.
 * ADMIN y AUXILIAR. La precedencia (§7.5) la decide el servidor.
 */
export function CorreccionPage() {
  const [parametros, setParametros] = useSearchParams()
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

  function volverALaLista() {
    elegir(null)
    setMensaje(null)
    setParametros({}, { replace: true })
  }

  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-5">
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

      {elegido ? (
        <section className="flex flex-col gap-4 rounded-lg border border-borde bg-superficie p-4">
          <div>
            <Boton variante="secundario" onClick={volverALaLista}>
              <ArrowLeft className="size-4" aria-hidden="true" />
              Volver a la lista
            </Boton>
          </div>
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
      ) : (
        <ListaDelDia
          fecha={fecha}
          alCambiarFecha={setFecha}
          alCorregir={(id) => setParametros({ estudiante: id, fecha }, { replace: false })}
          buscador={
            <BuscadorEstudiante
              elegido={elegido}
              alElegir={(e) => {
                elegir(e)
                setMensaje(null)
              }}
            />
          }
        />
      )}
      {error ? <Aviso tipo="error">{error}</Aviso> : null}
    </div>
  )
}

/**
 * La lista del día (W16): fecha y aula o grado, botones por estado («Por revisar» primero) y,
 * en cada fila, «Corregir» y, si tiene falta o tardanza, «Justificar».
 */
function ListaDelDia({
  fecha,
  alCambiarFecha,
  alCorregir,
  buscador,
}: {
  fecha: string
  alCambiarFecha: (fecha: string) => void
  alCorregir: (estudianteId: string) => void
  buscador: ReactNode
}) {
  const anio = useAnioElegido()
  const aulas = useAulas(anio.elegido?.id ?? null)
  const [filtro, setFiltro] = useState('') // '' = toda la secundaria · 'g:1' = grado · 'a:<id>' = aula
  const [estado, setEstado] = useState('POR_REVISAR')
  const [justificando, setJustificando] = useState<FilaRelacion | null>(null)
  const [mensaje, setMensaje] = useState<string | null>(null)

  const consulta = {
    fecha,
    aula_id: filtro.startsWith('a:') ? filtro.slice(2) : undefined,
    grado: filtro.startsWith('g:') ? Number(filtro.slice(2)) : undefined,
  }
  const relacion = useConsulta(`correccion-lista:${JSON.stringify(consulta)}`, (senal) =>
    fecha ? servicioAsistencia.relacion(consulta, senal) : Promise.resolve(null),
  )
  const todas = relacion.datos?.filas ?? []
  const filas = filtrarPorEstado(todas, estado)

  return (
    <section aria-label="Estudiantes del día" className="flex flex-col gap-4">
      <div className="grid gap-3 rounded-lg border border-borde bg-superficie p-4 sm:grid-cols-3">
        <Campo
          etiqueta="Fecha"
          type="date"
          required
          max={hoyIso()}
          value={fecha}
          onChange={(e) => {
            alCambiarFecha(e.target.value)
            setMensaje(null)
          }}
        />
        <Selector
          etiqueta="Aula o grado"
          value={filtro}
          onChange={(e) => {
            setFiltro(e.target.value)
            setMensaje(null)
          }}
        >
          <option value="">Toda la secundaria</option>
          {[1, 2, 3, 4, 5].map((g) => (
            <option key={g} value={`g:${g}`}>
              {g}.º grado
            </option>
          ))}
          {aulas.map((a) => (
            <option key={a.id} value={`a:${a.id}`}>
              Aula {a.nombre}
            </option>
          ))}
        </Selector>
        <div>{buscador}</div>
      </div>

      {relacion.datos ? (
        <FiltroPorEstado
          etiqueta="Estado"
          opciones={opcionesPorEstado(todas, { porRevisar: true, elegido: estado })}
          valor={estado}
          alCambiar={setEstado}
        />
      ) : null}
      {mensaje ? <Aviso tipo="exito">{mensaje}</Aviso> : null}
      {relacion.error ? <Aviso tipo="error">{relacion.error}</Aviso> : null}
      {relacion.cargando && !relacion.datos ? <Cargando texto="Cargando el día…" /> : null}
      {relacion.datos ? (
        filas.length === 0 ? (
          <p className="rounded-lg border border-dashed border-borde bg-superficie p-6 text-center text-sm text-texto-suave">
            {todas.length === 0
              ? 'No hay estudiantes para esa fecha y ese alcance.'
              : estado === 'POR_REVISAR'
                ? `Nada por revisar el ${fechaLegible(fecha)}: nadie tiene falta, tardanza ni ingreso pendiente.`
                : 'Nadie con ese estado.'}
          </p>
        ) : (
          <div className="flex flex-col gap-2">
            <p className="text-xs text-texto-suave">
              {plural(filas.length, 'estudiante', 'estudiantes')} · {fechaLegible(fecha)}
            </p>
            <ul
              aria-label="Lista del día"
              className="divide-y divide-borde overflow-hidden rounded-lg border border-borde bg-superficie"
            >
              {filas.map((f) => (
                <li
                  key={f.estudiante_id}
                  className="flex flex-col gap-2 p-3 sm:flex-row sm:items-center sm:gap-4"
                >
                  <div className="min-w-0 flex-1">
                    <p className="font-medium text-texto">
                      {f.apellidos}, {f.nombres}
                    </p>
                    <p className="text-xs text-texto-suave">
                      {f.codigo} · {f.aula}
                      {f.ingreso ? ` · Ingreso ${textoIngreso(f.ingreso)}` : ''}
                    </p>
                  </div>
                  <Insignia tono={tonoClasificacion(f.estado)}>
                    {ETIQUETA_CLASIFICACION[f.estado] ?? f.estado}
                  </Insignia>
                  <div className="flex gap-2">
                    {JUSTIFICABLE.includes(f.estado) ? (
                      <Boton
                        variante="secundario"
                        aria-label={`Justificar: ${f.apellidos}, ${f.nombres}`}
                        onClick={() => {
                          setMensaje(null)
                          setJustificando(f)
                        }}
                      >
                        Justificar
                      </Boton>
                    ) : null}
                    <Boton
                      aria-label={`Corregir: ${f.apellidos}, ${f.nombres}`}
                      onClick={() => alCorregir(f.estudiante_id)}
                    >
                      Corregir
                    </Boton>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        )
      ) : null}

      {justificando ? (
        <DialogoJustificar
          key={justificando.estudiante_id}
          estudiante={{
            id: justificando.estudiante_id,
            apellidos: justificando.apellidos,
            nombres: justificando.nombres,
          }}
          fechaInicial={fecha}
          abierto
          alCerrar={() => setJustificando(null)}
          alCompletar={(resultado) => {
            setMensaje(
              `Justificación registrada para ${justificando.apellidos}, ${justificando.nombres}: ${plural(resultado.justificacion.fechas.length, 'día', 'días')} de clases.`,
            )
            setJustificando(null)
            relacion.recargar()
          }}
        />
      ) : null}
    </section>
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
          Presencia confirmada sin hora: falta decidir si fue puntual o tardanza. Corrígelo con
          «Corregir el día».
        </Aviso>
      ) : null}

      <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
        {acciones.regularizar ? (
          <Boton onClick={() => alAbrir('regularizar')}>Corregir el día</Boton>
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
        <Bloque titulo="Correcciones de este día">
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
        alCompletar={() => alCompletar('Día corregido.')}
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
