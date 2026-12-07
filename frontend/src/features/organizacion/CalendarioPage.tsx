import { CalendarX2 } from 'lucide-react'
import { useState } from 'react'

import { Aviso } from '../../components/Aviso'
import { Boton } from '../../components/Boton'
import { Campo } from '../../components/Campo'
import { Cargando } from '../../components/Cargando'
import { Insignia } from '../../components/Insignia'
import { Selector } from '../../components/Selector'
import { useConsulta } from '../../hooks/useConsulta'
import { plural } from '../../lib/plural'
import { servicioOrganizacion } from '../../services/organizacion'
import {
  ETIQUETA_CATEGORIA,
  ETIQUETA_CATEGORIA_CORTA,
  ETIQUETA_TIPO_CALENDARIO,
  type CategoriaNoLectivo,
  type ExcepcionCalendario,
  type TipoExcepcionCalendario,
} from '../../types/organizacion'
import {
  ALCANCE_INICIAL,
  describirObjetivo,
  objetivoDeAlcance,
  validarAlcance,
  type ValorAlcance,
} from './alcance'
import { CalendarioMensual } from './CalendarioMensual'
import { filtrarExcepciones, POR_TANDA, type FiltroExcepciones } from './listaExcepciones'
import { CamposAlcance } from './CamposAlcance'
import { DialogoMotivo } from './DialogoMotivo'
import { fechaLegible, horaCorta, hoyIso } from './formato'
import { diasHabilesEntre, MAXIMO_DIAS_RANGO, validarRango } from './rangoDias'
import { SelectorAnio } from './SelectorAnio'
import { explicarDia } from './explicarDia'
import { useAnioElegido } from './useAnioElegido'

/** §7.2: el cambio no recalcula lo registrado; se avisa del caso en revisión. */
function avisoCaso(e: ExcepcionCalendario): string {
  return e.caso_revision_id
    ? ' Esa fecha ya tenía asistencia registrada: no se recalculó y se abrió un caso en revisión.'
    : ''
}

/** N-212: lo que se registró al marcar varios días de una vez. */
function mensajeRango(dias: number, casos: number, desde: string, hasta: string): string {
  const aviso =
    casos > 0
      ? ` ${plural(casos, 'de esos días ya tenía', 'de esos días ya tenían')} asistencia registrada: no se recalculó y se abrió un caso en revisión por día.`
      : ''
  return `${plural(dias, 'día sin clases registrado', 'días sin clases registrados')}, del ${fechaLegible(desde)} al ${fechaLegible(hasta)}.${aviso}`
}

/**
 * Calendario escolar (RF-ORG-03, RF-ORG-08): el mes por colores y la lista de
 * excepciones. ADMIN y AUXILIAR: el servidor lo exige.
 */
export function CalendarioPage() {
  const anios = useAnioElegido()
  const elegido = anios.elegido
  const [dialogo, setDialogo] = useState<'nueva' | ExcepcionCalendario | null>(null)
  const [fechaNueva, setFechaNueva] = useState(hoyIso())
  // El día que se mira en «¿Hay clases ese día?» (empieza en hoy; se elige tocando el calendario).
  const [diaElegido, setDiaElegido] = useState(hoyIso())
  const [filtro, setFiltro] = useState<FiltroExcepciones>({ tipo: 'PROXIMAS' })
  const [cantidad, setCantidad] = useState(POR_TANDA)
  const [exito, setExito] = useState<string | null>(null)

  const aulas = useConsulta(`aulas:${elegido?.id ?? ''}`, (senal) =>
    elegido ? servicioOrganizacion.listarAulas(elegido.id, senal) : Promise.resolve([]),
  )
  const excepciones = useConsulta(`calendario:${elegido?.id ?? ''}`, (senal) =>
    elegido ? servicioOrganizacion.listarCalendario(elegido.id, senal) : Promise.resolve([]),
  )

  const visibles = filtrarExcepciones(
    (excepciones.datos ?? []).filter((e) => e.anio_id === elegido?.id),
    filtro,
    hoyIso(),
  )

  function completado(mensaje: string) {
    setExito(mensaje)
    excepciones.recargar()
  }

  return (
    <div className="mx-auto flex max-w-pagina flex-col gap-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold text-texto">Calendario escolar</h1>
          <p className="mt-1 text-sm text-texto-suave">
            De lunes a viernes hay clases dentro del año. Si un día tiene un cambio para un aula y
            otro para todo el colegio, vale el del aula (después el del grado).
          </p>
        </div>
        <Boton
          onClick={() => {
            setFechaNueva(hoyIso())
            setDialogo('nueva')
          }}
          disabled={!elegido}
        >
          <CalendarX2 className="size-4" aria-hidden="true" />
          Nueva excepción
        </Boton>
      </div>

      {exito ? <Aviso tipo="exito">{exito}</Aviso> : null}
      {anios.error ? <Aviso tipo="error">{anios.error}</Aviso> : null}

      <div className="grid grid-cols-[minmax(0,1fr)] gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,22rem)]">
        <section className="flex flex-col gap-3 rounded-lg border border-borde bg-superficie p-4">
          <SelectorAnio anios={anios.anios} elegido={elegido} alElegir={anios.elegir} />
          {elegido && excepciones.datos ? (
            <CalendarioMensual
              key={elegido.id}
              anio={elegido}
              // Mientras carga otro año, la consulta conserva los datos anteriores: se descartan.
              excepciones={excepciones.datos.filter((e) => e.anio_id === elegido.id)}
              aulas={aulas.datos ?? []}
              alElegirDia={setDiaElegido}
              elegido={diaElegido}
            />
          ) : null}
          <h2 className="mt-2 text-sm font-semibold text-texto">Excepciones del año</h2>
          <FiltrosExcepciones
            filtro={filtro}
            alCambiar={(f) => {
              setFiltro(f)
              setCantidad(POR_TANDA)
            }}
            anio={elegido}
          />
          {excepciones.error ? (
            <Aviso tipo="error">{excepciones.error}</Aviso>
          ) : excepciones.cargando && !excepciones.datos ? (
            <Cargando texto="Cargando el calendario…" />
          ) : (excepciones.datos ?? []).length === 0 ? (
            <p className="text-sm text-texto-suave">
              Sin excepciones: hay clases de lunes a viernes en todo el año.
            </p>
          ) : visibles.length === 0 ? (
            <p className="text-sm text-texto-suave">{VACIO[filtro.tipo]}</p>
          ) : (
            <>
              <p className="text-xs text-texto-suave">
                {plural(visibles.length, 'excepción', 'excepciones')}
                {filtro.tipo === 'PROXIMAS'
                  ? visibles.length === 1
                    ? ' próxima'
                    : ' próximas, la más cercana primero'
                  : ''}
                {filtro.tipo === 'PASADAS'
                  ? visibles.length === 1
                    ? ' pasada'
                    : ' pasadas, la más reciente primero'
                  : ''}
                .
              </p>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="text-left text-xs text-texto-suave uppercase">
                    <tr>
                      <th scope="col" className="py-2 pr-3 font-medium">
                        Fecha
                      </th>
                      <th scope="col" className="py-2 pr-3 font-medium">
                        Alcance
                      </th>
                      <th scope="col" className="py-2 pr-3 font-medium">
                        Tipo
                      </th>
                      <th scope="col" className="py-2 pr-3 font-medium">
                        Motivo
                      </th>
                      <th scope="col" className="py-2">
                        <span className="sr-only">Acciones</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-borde">
                    {visibles.slice(0, cantidad).map((e) => (
                      <tr key={e.id}>
                        <td className="py-2 pr-3 whitespace-nowrap">{fechaLegible(e.fecha)}</td>
                        <td className="py-2 pr-3">{describirObjetivo(e)}</td>
                        <td className="py-2 pr-3">
                          <Insignia tono={e.tipo === 'NO_LECTIVO' ? 'neutro' : 'primario'}>
                            {e.categoria
                              ? ETIQUETA_CATEGORIA_CORTA[e.categoria]
                              : ETIQUETA_TIPO_CALENDARIO[e.tipo]}
                            {e.tipo === 'INTERRUPCION'
                              ? ` · ${horaCorta(e.hora_interrupcion)}`
                              : ''}
                          </Insignia>
                        </td>
                        <td className="py-2 pr-3 text-texto-suave">{e.motivo}</td>
                        <td className="py-2 text-right">
                          {elegido?.estado !== 'CERRADO' ? (
                            <button
                              type="button"
                              className="rounded-md px-2 py-1 text-xs font-medium text-peligro hover:bg-peligro-suave"
                              onClick={() => setDialogo(e)}
                              aria-label={`Eliminar la excepción del ${fechaLegible(e.fecha)}`}
                            >
                              Eliminar
                            </button>
                          ) : null}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {visibles.length > cantidad ? (
                <Boton
                  variante="secundario"
                  className="self-center"
                  onClick={() => setCantidad((c) => c + POR_TANDA)}
                >
                  Mostrar más ({visibles.length - cantidad} restantes)
                </Boton>
              ) : null}
            </>
          )}
        </section>

        <ConsultaDia
          aulas={aulas.datos ?? []}
          excepciones={excepciones.datos ?? []}
          fecha={diaElegido}
          alCambiarFecha={setDiaElegido}
          alAgregar={
            elegido && elegido.estado !== 'CERRADO'
              ? () => {
                  setFechaNueva(diaElegido || hoyIso())
                  setDialogo('nueva')
                }
              : null
          }
        />
      </div>

      {elegido ? (
        <DialogoNuevaExcepcion
          key={fechaNueva}
          fechaInicial={fechaNueva}
          abierto={dialogo === 'nueva'}
          anioId={elegido.id}
          aulas={aulas.datos ?? []}
          alCerrar={() => setDialogo(null)}
          alCompletar={completado}
        />
      ) : null}
      <DialogoMotivo
        abierto={dialogo !== null && dialogo !== 'nueva'}
        titulo="Eliminar excepción"
        descripcion={
          dialogo && dialogo !== 'nueva'
            ? `${fechaLegible(dialogo.fecha)} · ${describirObjetivo(dialogo)} · ${ETIQUETA_TIPO_CALENDARIO[dialogo.tipo]}`
            : undefined
        }
        textoBoton="Eliminar"
        peligro
        ejecutar={(operationId, motivo) =>
          servicioOrganizacion.eliminarExcepcionCalendario(
            operationId,
            dialogo && dialogo !== 'nueva' ? dialogo.id : '',
            motivo,
          )
        }
        alCerrar={() => setDialogo(null)}
        alCompletar={(e) =>
          completado(`Excepción del ${fechaLegible(e.fecha)} eliminada.${avisoCaso(e)}`)
        }
      />
    </div>
  )
}

const VACIO: Record<FiltroExcepciones['tipo'], string> = {
  PROXIMAS: 'No hay excepciones próximas. Las pasadas se ven con el filtro «Pasadas».',
  PASADAS: 'No hay excepciones pasadas.',
  RANGO: 'No hay excepciones en esas fechas.',
  TODAS: 'No hay excepciones.',
}

const OPCIONES_FILTRO: { tipo: FiltroExcepciones['tipo']; texto: string }[] = [
  { tipo: 'PROXIMAS', texto: 'Próximas' },
  { tipo: 'PASADAS', texto: 'Pasadas' },
  { tipo: 'RANGO', texto: 'Por fechas' },
  { tipo: 'TODAS', texto: 'Todas' },
]

/** Próximas (por defecto), pasadas, un rango de fechas o todo el año. */
function FiltrosExcepciones({
  filtro,
  alCambiar,
  anio,
}: {
  filtro: FiltroExcepciones
  alCambiar: (filtro: FiltroExcepciones) => void
  anio: { inicio: string; fin: string } | null | undefined
}) {
  return (
    <div className="flex flex-col gap-3">
      <div role="radiogroup" aria-label="Qué excepciones ver" className="flex flex-wrap gap-2">
        {OPCIONES_FILTRO.map((o) => (
          <button
            key={o.tipo}
            type="button"
            role="radio"
            aria-checked={filtro.tipo === o.tipo}
            onClick={() =>
              alCambiar(
                o.tipo === 'RANGO'
                  ? { tipo: 'RANGO', desde: hoyIso(), hasta: hoyIso() }
                  : { tipo: o.tipo },
              )
            }
            className={`min-h-11 rounded-full border px-4 text-sm ${
              filtro.tipo === o.tipo
                ? 'border-primario bg-primario-suave font-medium text-primario'
                : 'border-borde text-texto hover:bg-fondo'
            }`}
          >
            {o.texto}
          </button>
        ))}
      </div>
      {filtro.tipo === 'RANGO' ? (
        <div className="grid gap-3 sm:grid-cols-2">
          <Campo
            etiqueta="Desde"
            type="date"
            min={anio?.inicio}
            max={anio?.fin}
            value={filtro.desde}
            onChange={(e) =>
              alCambiar({
                ...filtro,
                desde: e.target.value,
                hasta:
                  filtro.hasta && e.target.value > filtro.hasta ? e.target.value : filtro.hasta,
              })
            }
          />
          <Campo
            etiqueta="Hasta"
            type="date"
            min={filtro.desde || anio?.inicio}
            max={anio?.fin}
            value={filtro.hasta}
            onChange={(e) => alCambiar({ ...filtro, hasta: e.target.value })}
            ayuda="Para un solo día, la misma fecha en ambos."
          />
        </div>
      ) : null}
    </div>
  )
}

function DialogoNuevaExcepcion({
  fechaInicial,
  abierto,
  anioId,
  aulas,
  alCerrar,
  alCompletar,
}: {
  fechaInicial: string
  abierto: boolean
  anioId: string
  aulas: { id: string; nombre: string }[]
  alCerrar: () => void
  alCompletar: (mensaje: string) => void
}) {
  const [fecha, setFecha] = useState(fechaInicial)
  const [varios, setVarios] = useState(false)
  const [hasta, setHasta] = useState(fechaInicial)
  const [alcance, setAlcance] = useState<ValorAlcance>(ALCANCE_INICIAL)
  const [tipo, setTipo] = useState<TipoExcepcionCalendario>('NO_LECTIVO')
  const [categoria, setCategoria] = useState<CategoriaNoLectivo | ''>('')
  const [hora, setHora] = useState('')
  // N-212: varios días seguidos solo para días sin clases (de lunes a viernes).
  const enRango = varios && tipo === 'NO_LECTIVO'
  const diasDelRango = enRango ? diasHabilesEntre(fecha, hasta).length : 0

  return (
    <DialogoMotivo
      abierto={abierto}
      titulo="Nueva excepción del calendario"
      textoBoton="Registrar"
      validar={() =>
        !fecha
          ? 'Indica la fecha.'
          : ((enRango ? validarRango(fecha, hasta) : null) ??
            validarAlcance(alcance) ??
            (tipo === 'INTERRUPCION' && !/^\d{2}:\d{2}$/.test(hora)
              ? 'Indica la hora de la interrupción.'
              : tipo === 'NO_LECTIVO' && !categoria
                ? 'Elige si es feriado, vacaciones o sin clases.'
                : null))
      }
      ejecutar={(operationId, motivo) =>
        enRango
          ? servicioOrganizacion
              .crearExcepcionesEnRango(operationId, {
                anio_id: anioId,
                desde: fecha,
                hasta,
                alcance: alcance.alcance,
                ...objetivoDeAlcance(alcance),
                categoria: categoria as CategoriaNoLectivo,
                motivo,
              })
              .then((r) => mensajeRango(r.dias, r.casos_revision, fecha, hasta))
          : servicioOrganizacion
              .crearExcepcionCalendario(operationId, {
                anio_id: anioId,
                fecha,
                alcance: alcance.alcance,
                ...objetivoDeAlcance(alcance),
                tipo,
                hora_interrupcion: tipo === 'INTERRUPCION' ? hora : null,
                categoria: tipo === 'NO_LECTIVO' ? (categoria as CategoriaNoLectivo) : null,
                motivo,
              })
              .then((e) => `Excepción del ${fechaLegible(e.fecha)} registrada.${avisoCaso(e)}`)
      }
      alCerrar={alCerrar}
      alCompletar={alCompletar}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Campo
          etiqueta={enRango ? 'Desde' : 'Fecha'}
          type="date"
          value={fecha}
          onChange={(e) => setFecha(e.target.value)}
        />
        <Selector
          etiqueta="Tipo"
          value={tipo}
          onChange={(e) => setTipo(e.target.value as TipoExcepcionCalendario)}
          ayuda={
            tipo === 'JORNADA_ESPECIAL'
              ? 'Lectiva aunque sea sábado o domingo. Si tiene horario propio, regístralo en Horarios.'
              : tipo === 'INTERRUPCION'
                ? 'Clases interrumpidas después del inicio: se conservan los ingresos.'
                : 'Feriado, vacaciones o cancelación previa de clases.'
          }
        >
          {(Object.keys(ETIQUETA_TIPO_CALENDARIO) as TipoExcepcionCalendario[]).map((t) => (
            <option key={t} value={t}>
              {ETIQUETA_TIPO_CALENDARIO[t]}
            </option>
          ))}
        </Selector>
      </div>
      {tipo === 'NO_LECTIVO' ? (
        <Selector
          etiqueta="Categoría"
          value={categoria}
          onChange={(e) => setCategoria(e.target.value as CategoriaNoLectivo | '')}
          ayuda="Solo cambia el color en el calendario: los tres son días sin clases."
        >
          <option value="">Elige</option>
          {(Object.keys(ETIQUETA_CATEGORIA) as CategoriaNoLectivo[]).map((c) => (
            <option key={c} value={c}>
              {ETIQUETA_CATEGORIA[c]}
            </option>
          ))}
        </Selector>
      ) : null}
      {tipo === 'NO_LECTIVO' ? (
        <div className="grid gap-3">
          <label className="flex items-center gap-2 text-sm text-texto">
            <input
              type="checkbox"
              className="size-4"
              checked={varios}
              onChange={(e) => setVarios(e.target.checked)}
            />
            Varios días seguidos (por ejemplo, una semana sin clases)
          </label>
          {enRango ? (
            <Campo
              etiqueta="Hasta"
              type="date"
              value={hasta}
              min={fecha || undefined}
              onChange={(e) => setHasta(e.target.value)}
              ayuda={`${
                diasDelRango > 0
                  ? `Se marcarán ${plural(diasDelRango, 'día', 'días')} de lunes a viernes.`
                  : 'Elige hasta qué día.'
              } Los sábados y domingos no se tocan. Hasta ${MAXIMO_DIAS_RANGO} días seguidos; si un día no se puede, no se guarda ninguno.`}
            />
          ) : null}
        </div>
      ) : null}
      {tipo === 'INTERRUPCION' ? (
        <Campo
          etiqueta="Hora de la interrupción"
          type="time"
          value={hora}
          onChange={(e) => setHora(e.target.value)}
        />
      ) : null}
      <CamposAlcance valor={alcance} alCambiar={setAlcance} aulas={aulas as never} />
    </DialogoMotivo>
  )
}

/**
 * «¿Hay clases ese día?» para un aula (la misma regla que usa el escáner). Responde sola al
 * cambiar el aula o el día, y el día también se elige tocándolo en el calendario (07-12-2026:
 * antes tenía su propia fecha y un botón «Consultar», y tocar el calendario abría el formulario).
 */
function ConsultaDia({
  aulas,
  excepciones,
  fecha,
  alCambiarFecha,
  alAgregar,
}: {
  aulas: { id: string; nombre: string }[]
  excepciones: ExcepcionCalendario[]
  fecha: string
  alCambiarFecha: (fecha: string) => void
  alAgregar: (() => void) | null
}) {
  const [aulaId, setAulaId] = useState('')
  const aulaEfectiva = aulaId || aulas[0]?.id || ''
  const dia = useConsulta(`dia:${aulaEfectiva}:${fecha}`, (senal) =>
    aulaEfectiva && fecha
      ? servicioOrganizacion.consultarDia(aulaEfectiva, fecha, senal)
      : Promise.resolve(null),
  )
  const explicado = dia.datos
    ? explicarDia(
        dia.datos,
        excepciones.find((e) => e.id === dia.datos?.excepcion_id),
      )
    : null

  return (
    <section
      aria-labelledby="titulo-consulta-dia"
      className="flex flex-col gap-3 self-start rounded-xl border border-borde bg-superficie p-4"
    >
      <h2 id="titulo-consulta-dia" className="text-base font-semibold text-texto">
        ¿Hay clases ese día?
      </h2>
      <p className="text-sm text-texto-suave">Toca un día en el calendario o escribe la fecha.</p>
      <Selector etiqueta="Aula" value={aulaEfectiva} onChange={(e) => setAulaId(e.target.value)}>
        {aulas.length === 0 ? <option value="">Sin aulas</option> : null}
        {aulas.map((a) => (
          <option key={a.id} value={a.id}>
            {a.nombre}
          </option>
        ))}
      </Selector>
      <Campo
        etiqueta="Fecha"
        type="date"
        value={fecha}
        onChange={(e) => alCambiarFecha(e.target.value)}
      />
      {dia.error ? <Aviso tipo="error">{dia.error}</Aviso> : null}
      {dia.cargando && !dia.datos ? <Cargando texto="Revisando el día…" /> : null}
      {explicado ? (
        <div
          role="status"
          className={`flex flex-col gap-1 rounded-lg border p-3 text-sm ${
            explicado.hay
              ? 'border-exito/40 bg-exito-suave text-texto'
              : 'border-aviso/40 bg-aviso-suave text-texto'
          }`}
        >
          <p className="font-semibold">{explicado.titular}</p>
          <p>{explicado.detalle}</p>
        </div>
      ) : null}
      {alAgregar ? (
        <Boton variante="secundario" onClick={alAgregar} disabled={!fecha}>
          <CalendarX2 className="size-4" aria-hidden="true" />
          Agregar un cambio para este día
        </Boton>
      ) : null}
    </section>
  )
}
