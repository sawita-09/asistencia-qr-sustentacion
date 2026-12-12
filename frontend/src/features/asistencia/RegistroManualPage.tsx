import { ClipboardPen, Clock, Search } from 'lucide-react'
import { useState } from 'react'

import { Aviso } from '../../components/Aviso'
import { Boton } from '../../components/Boton'
import { Campo } from '../../components/Campo'
import { Cargando } from '../../components/Cargando'
import { Insignia } from '../../components/Insignia'
import { useConsulta } from '../../hooks/useConsulta'
import { plural } from '../../lib/plural'
import { servicioAsistencia } from '../../services/asistencia'
import { servicioOrganizacion } from '../../services/organizacion'
import {
  ETIQUETA_CLASIFICACION,
  type FilaRelacion,
  type ResultadoAsistencia,
} from '../../types/asistencia'
import { useAulas } from '../estudiantes/useAulas'
import { fechaLegible, horaCorta, hoyIso } from '../organizacion/formato'
import { useAnioElegido } from '../organizacion/useAnioElegido'
import { DialogoJustificar } from '../correcciones/PanelJustificaciones'
import { DialogoMarcacion } from './DialogoMarcacion'
import { describirResultado } from './escaneo'
import {
  admiteRegistro,
  agruparPorAula,
  filtrarFilas,
  horaActualLima,
  type ModoManual,
  type Mostrar,
} from './listaManual'
import { useMarcacion } from './useMarcacion'
import { BotonesAula } from '../../components/BotonesAula'
import { leerValorAula, valorAula } from '../../lib/filtroAula'
import { SinResultados } from '../../components/SinResultados'

const TONO_ESTADO: Record<string, 'exito' | 'aviso' | 'peligro' | 'primario' | 'neutro'> = {
  PUNTUAL: 'exito',
  TARDANZA: 'aviso',
  FALTA: 'peligro',
  JUSTIFICADA: 'primario',
  TARDANZA_JUSTIFICADA: 'primario',
}

const ETIQUETA_MOSTRAR: Record<ModoManual, Record<Mostrar, string>> = {
  INGRESO: { PENDIENTES: 'Sin ingreso', REGISTRADOS: 'Con ingreso', TODOS: 'Todos' },
  SALIDA: { PENDIENTES: 'Sin salida', REGISTRADOS: 'Con salida', TODOS: 'Todos' },
}

/**
 * Registro manual (RF-ASI-04, RF-ASI-07): la lista del aula en orden alfabético
 * y un botón por estudiante. El auxiliar elige siempre la clasificación (no hay
 * nada preseleccionado); «Más…» añade motivo, nota u hora anotada. ADMIN y AUXILIAR.
 */
export function RegistroManualPage() {
  const anios = useAnioElegido()
  const aulas = useAulas(anios.elegido?.id ?? null)
  const [modo, setModo] = useState<ModoManual>('INGRESO')
  const [fecha, setFecha] = useState(hoyIso())
  const [grado, setGrado] = useState('')
  const [aulaId, setAulaId] = useState('')
  const [mostrar, setMostrar] = useState<Mostrar>('PENDIENTES')
  const [texto, setTexto] = useState('')
  const [detalle, setDetalle] = useState<{ fila: FilaRelacion; aviso: string | null } | null>(null)
  const [ultimo, setUltimo] = useState<ResultadoAsistencia | null>(null)
  const [justificando, setJustificando] = useState<FilaRelacion | null>(null)
  const [justificada, setJustificada] = useState<string | null>(null)
  const marcacion = useMarcacion()

  const filtros = {
    fecha,
    aula_id: aulaId || undefined,
    grado: !aulaId && grado ? Number(grado) : undefined,
  }
  const relacion = useConsulta(
    `manual:${JSON.stringify(filtros)}`,
    (senal) => (fecha ? servicioAsistencia.relacion(filtros, senal) : Promise.resolve(null)),
    { soloDeEstaClave: true },
  )
  const visibles = filtrarFilas(relacion.datos?.filas ?? [], { modo, mostrar, texto })
  const grupos = agruparPorAula(visibles)
  const esHoy = fecha === hoyIso()
  // N-202: el ingreso manual de hoy solo dentro de la franja del día. Se muestra la del horario
  // general; el servidor decide con el de cada aula (y sus habilitaciones).
  const horario = useConsulta(
    'manual:horario',
    async (senal) => (await servicioOrganizacion.listarVersionesHorario(senal))[0] ?? null,
  )

  function registrado(resultado: ResultadoAsistencia) {
    setUltimo(resultado)
    relacion.recargar()
  }

  async function rapido(fila: FilaRelacion, accion: 'PUNTUAL' | 'TARDANZA' | 'SALIDA') {
    const resultado = await marcacion.marcar(fila.estudiante_id, accion, (operationId) =>
      accion === 'SALIDA'
        ? servicioAsistencia.salidaManual(operationId, {
            estudiante_id: fila.estudiante_id,
            fecha,
            // Hoy: la hora en que se la ve salir; otro día no se inventa una hora.
            hora_observada: esHoy ? horaActualLima() : null,
          })
        : servicioAsistencia.ingresoManual(operationId, {
            estudiante_id: fila.estudiante_id,
            fecha,
            clasificacion: accion,
          }),
    )
    if (resultado) registrado(resultado)
  }

  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-5">
      <div>
        <h1 className="flex items-center gap-2 text-2xl font-semibold text-texto">
          <ClipboardPen className="size-6" aria-hidden="true" />
          Registro manual
        </h1>
        <p className="mt-1 text-sm text-texto-suave">
          Para quien no trae carnet, falla el lector o se carga la contingencia en papel. Presiona
          el botón del estudiante; usa «Más…» si quieres añadir un motivo o una nota.
        </p>
      </div>

      {modo === 'INGRESO' && esHoy && horario.datos ? (
        <p
          role="note"
          aria-label="Horario del ingreso manual"
          className="flex items-start gap-2 rounded-lg border border-borde bg-superficie px-4 py-2 text-sm text-texto"
        >
          <Clock className="mt-0.5 size-4 shrink-0 text-primario" aria-hidden="true" />
          <span>
            El ingreso manual de hoy se registra de{' '}
            <span className="font-medium">{horaCorta(horario.datos.apertura)}</span> a{' '}
            <span className="font-medium">{horaCorta(horario.datos.fin_salida)}</span>{' '}
            <span className="text-texto-suave">
              (horario general; un aula con horario especial usa el suyo). Fuera de esa franja hace
              falta una habilitación; los días anteriores se cargan a cualquier hora.
            </span>
          </span>
        </p>
      ) : null}

      <section
        className="flex flex-col gap-4 rounded-lg border border-borde bg-superficie p-4"
        data-ayuda="pantalla:registro-manual:filtros"
      >
        {/* Qué, cuándo y qué mostrar en tres columnas que llenan el recuadro; abajo el aula y
            el buscador a todo el ancho (pedido de la responsable, 06-12-2026: quedaba blanco). */}
        <div className="grid items-start gap-4 sm:grid-cols-2 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] lg:gap-6">
          <div className="flex flex-col gap-1.5">
            <p aria-hidden="true" className="text-sm font-medium text-texto">
              Qué registras
            </p>
            <div
              role="radiogroup"
              aria-label="Qué registras"
              data-ayuda="pantalla:registro-manual:que"
              className="flex h-11 overflow-hidden rounded-lg border border-borde"
            >
              {(['INGRESO', 'SALIDA'] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  role="radio"
                  aria-checked={modo === m}
                  onClick={() => setModo(m)}
                  className={`flex-1 px-4 text-sm font-medium ${
                    modo === m ? 'bg-primario text-sobre-primario' : 'text-texto hover:bg-fondo'
                  }`}
                >
                  {m === 'INGRESO' ? 'Ingreso' : 'Salida'}
                </button>
              ))}
            </div>
          </div>
          <Campo
            etiqueta="Fecha"
            type="date"
            required
            max={hoyIso()}
            value={fecha}
            onChange={(e) => setFecha(e.target.value)}
          />
          <div className="flex flex-col gap-1.5">
            <p aria-hidden="true" className="text-sm font-medium text-texto">
              Mostrar
            </p>
            <div
              role="radiogroup"
              aria-label="Mostrar"
              data-ayuda="pantalla:registro-manual:mostrar"
              className="flex gap-2"
            >
              {(['PENDIENTES', 'REGISTRADOS', 'TODOS'] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  role="radio"
                  aria-checked={mostrar === m}
                  onClick={() => setMostrar(m)}
                  className={`min-h-11 flex-1 rounded-full border px-4 text-sm whitespace-nowrap ${
                    mostrar === m
                      ? 'border-primario bg-primario-suave font-medium text-primario'
                      : 'border-borde text-texto hover:bg-fondo'
                  }`}
                >
                  {ETIQUETA_MOSTRAR[modo][m]}
                </button>
              ))}
            </div>
          </div>
        </div>
        <BotonesAula
          aulas={aulas}
          valor={valorAula(grado, aulaId)}
          alCambiar={(valor) => {
            const elegido = leerValorAula(valor)
            setGrado(elegido.grado)
            setAulaId(elegido.aulaId)
          }}
        />
        <Campo
          etiqueta="Buscar"
          type="search"
          icono={Search}
          placeholder="Nombre, N.º de carnet o documento"
          value={texto}
          onChange={(e) => setTexto(e.target.value)}
        />
      </section>

      {justificada ? <Aviso tipo="exito">{justificada}</Aviso> : null}
      {ultimo ? (
        <Aviso tipo={ultimo.resultado === 'RECHAZADO' ? 'error' : 'exito'}>
          {ultimo.estudiante.apellidos}, {ultimo.estudiante.nombres} · {fechaLegible(ultimo.fecha)}:{' '}
          {describirResultado(ultimo)}
        </Aviso>
      ) : null}
      {relacion.error ? <Aviso tipo="error">{relacion.error}</Aviso> : null}
      {relacion.cargando && !relacion.datos ? <Cargando texto="Cargando estudiantes…" /> : null}
      {relacion.datos && grupos.length === 0 ? (
        <SinResultados
          alQuitar={
            grado || aulaId || texto
              ? () => {
                  setGrado('')
                  setAulaId('')
                  setTexto('')
                }
              : null
          }
        >
          {mostrar === 'PENDIENTES'
            ? modo === 'INGRESO'
              ? 'No queda nadie sin ingreso con estos filtros.'
              : 'No queda nadie sin salida con estos filtros.'
            : 'No hay estudiantes con estos filtros.'}
        </SinResultados>
      ) : null}

      {grupos.map((g) => (
        <section
          key={g.aula_id}
          aria-label={g.aula}
          data-ayuda="pantalla:registro-manual:lista"
          className="overflow-hidden rounded-lg border border-borde bg-superficie"
        >
          <h2 className="border-b border-borde bg-fondo px-4 py-2 text-sm font-semibold text-texto">
            {g.aula} <span className="font-normal text-texto-suave">· {g.filas.length}</span>
          </h2>
          <ul className="divide-y divide-borde">
            {g.filas.map((f) => (
              <FilaManual
                key={f.estudiante_id}
                fila={f}
                modo={modo}
                estado={marcacion.estados[f.estudiante_id]}
                alRapido={(accion) => rapido(f, accion)}
                alMas={(aviso) => {
                  marcacion.limpiar(f.estudiante_id)
                  setDetalle({ fila: f, aviso })
                }}
              />
            ))}
          </ul>
        </section>
      ))}

      {detalle ? (
        <DialogoMarcacion
          fila={detalle.fila}
          modo={modo}
          fecha={fecha}
          aviso={detalle.aviso}
          alCerrar={() => setDetalle(null)}
          alCompletar={registrado}
          alJustificar={() => {
            setJustificando(detalle.fila)
            setDetalle(null)
          }}
        />
      ) : null}
      {justificando ? (
        <DialogoJustificar
          abierto
          estudiante={{
            id: justificando.estudiante_id,
            apellidos: justificando.apellidos,
            nombres: justificando.nombres,
          }}
          fechaInicial={fecha}
          alCerrar={() => setJustificando(null)}
          alCompletar={(r) => {
            setJustificada(
              `Justificación de ${justificando.apellidos}, ${justificando.nombres} registrada para ${plural(r.justificacion.fechas.length, 'día', 'días')} de clases.`,
            )
            relacion.recargar()
          }}
        />
      ) : null}
    </div>
  )
}

function FilaManual({
  fila,
  modo,
  estado,
  alRapido,
  alMas,
}: {
  fila: FilaRelacion
  modo: ModoManual
  estado: ReturnType<typeof useMarcacion>['estados'][string] | undefined
  alRapido: (accion: 'PUNTUAL' | 'TARDANZA' | 'SALIDA') => void
  alMas: (aviso: string | null) => void
}) {
  const ocupado = estado?.fase === 'enviando'
  const nombre = `${fila.apellidos}, ${fila.nombres}`
  // La salida fuera de horario exige motivo: se abre «Más…» con el aviso del servidor.
  const pideMotivo = estado?.fase === 'error' && estado.codigo === 'motivo_requerido'
  return (
    <li className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
      <div className="min-w-0">
        <p className="font-medium text-texto">{nombre}</p>
        <p className="flex flex-wrap items-center gap-2 text-xs text-texto-suave">
          <span className="font-mono">{fila.codigo}</span>
          {fila.estado !== 'SIN_INGRESO' ? (
            <Insignia tono={TONO_ESTADO[fila.estado] ?? 'neutro'}>
              {ETIQUETA_CLASIFICACION[fila.estado] ?? fila.estado}
              {fila.ingreso?.hora ? ` ${horaCorta(fila.ingreso.hora)}` : ''}
            </Insignia>
          ) : null}
          {fila.salida ? (
            <Insignia tono="neutro">
              {fila.salida.tipo === 'SALIDA_AUTOMATICA'
                ? `Salida automática ${horaCorta(fila.salida.hora_programada)} (sin confirmar)`
                : `Salió${fila.salida.hora ? ` ${horaCorta(fila.salida.hora)}` : ''}`}
            </Insignia>
          ) : null}
          {fila.permanencia === 'FUERA_TEMPORAL' ? (
            <Insignia tono="aviso">Fuera (salida temporal): su retorno va en Movimientos</Insignia>
          ) : null}
        </p>
        {estado?.fase === 'error' ? (
          <p
            className={`mt-1 text-xs ${estado.incierto ? 'text-aviso' : 'text-peligro'}`}
            role="alert"
          >
            {estado.mensaje}
          </p>
        ) : null}
      </div>
      {admiteRegistro(fila, modo) ? (
        <div className="flex flex-wrap gap-2">
          {modo === 'INGRESO' ? (
            <>
              <Boton
                variante="exito"
                className="min-h-11"
                cargando={ocupado && estado.accion === 'PUNTUAL'}
                disabled={ocupado}
                onClick={() => alRapido('PUNTUAL')}
                aria-label={`Puntual: ${nombre}`}
              >
                Puntual
              </Boton>
              <Boton
                variante="aviso"
                className="min-h-11"
                cargando={ocupado && estado.accion === 'TARDANZA'}
                disabled={ocupado}
                onClick={() => alRapido('TARDANZA')}
                aria-label={`Tardanza: ${nombre}`}
              >
                Tardanza
              </Boton>
            </>
          ) : (
            <Boton
              className="min-h-11"
              cargando={ocupado}
              disabled={ocupado}
              onClick={() => alRapido('SALIDA')}
              aria-label={`Salida: ${nombre}`}
            >
              {estado?.fase === 'error' && estado.incierto ? 'Reintentar salida' : 'Salida'}
            </Boton>
          )}
          <Boton
            variante="secundario"
            className="min-h-11"
            disabled={ocupado}
            onClick={() => alMas(pideMotivo && estado?.fase === 'error' ? estado.mensaje : null)}
            aria-label={`Más opciones: ${nombre}`}
          >
            {pideMotivo ? 'Indicar motivo…' : 'Más…'}
          </Boton>
        </div>
      ) : null}
    </li>
  )
}
