import { Clock, Plus } from 'lucide-react'
import { useState } from 'react'

import { Aviso } from '../../components/Aviso'
import { Boton } from '../../components/Boton'
import { Campo } from '../../components/Campo'
import { Cargando } from '../../components/Cargando'
import { useConsulta } from '../../hooks/useConsulta'
import { servicioOrganizacion } from '../../services/organizacion'
import type { ExcepcionHorario, HorarioVersion, ValoresHorario } from '../../types/organizacion'
import {
  ALCANCE_INICIAL,
  describirObjetivo,
  objetivoDeAlcance,
  validarAlcance,
  type ValorAlcance,
} from './alcance'
import { CamposAlcance } from './CamposAlcance'
import { CamposHorario } from './CamposHorario'
import {
  aValoresHorario,
  HORARIO_VACIO,
  validarHorarioTexto,
  type ValoresHorarioTexto,
} from './horario'
import { DialogoMotivo } from './DialogoMotivo'
import { fechaLegible, horaCorta, hoyIso, instanteLegible } from './formato'
import { SelectorAnio } from './SelectorAnio'
import { useAnioElegido } from './useAnioElegido'

function ResumenHorario({ h }: { h: ValoresHorario }) {
  return (
    <dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-sm sm:grid-cols-3">
      <div>
        <dt className="text-texto-suave">Apertura</dt>
        <dd>{horaCorta(h.apertura)}</dd>
      </div>
      <div>
        <dt className="text-texto-suave">Entrada</dt>
        <dd>
          {horaCorta(h.entrada)} (+{h.tolerancia_minutos} min)
        </dd>
      </div>
      <div>
        <dt className="text-texto-suave">Límite QR</dt>
        <dd>{horaCorta(h.limite_qr)}</dd>
      </div>
      <div>
        <dt className="text-texto-suave">Salida regular</dt>
        <dd>{horaCorta(h.salida_regular)}</dd>
      </div>
      <div>
        <dt className="text-texto-suave">Fin de salida</dt>
        <dd>{horaCorta(h.fin_salida)}</dd>
      </div>
    </dl>
  )
}

/** Horario general versionado y excepciones (RF-ORG-04). ADMIN y AUXILIAR. */
export function HorariosPage() {
  const anios = useAnioElegido()
  const elegido = anios.elegido
  const [dialogo, setDialogo] = useState<'version' | 'excepcion' | ExcepcionHorario | null>(null)
  const [exito, setExito] = useState<string | null>(null)

  const versiones = useConsulta('horario:versiones', (senal) =>
    servicioOrganizacion.listarVersionesHorario(senal),
  )
  const aulas = useConsulta(`aulas:${elegido?.id ?? ''}`, (senal) =>
    elegido ? servicioOrganizacion.listarAulas(elegido.id, senal) : Promise.resolve([]),
  )
  const excepciones = useConsulta(`horario:excepciones:${elegido?.id ?? ''}`, (senal) =>
    elegido
      ? servicioOrganizacion.listarExcepcionesHorario(elegido.id, senal)
      : Promise.resolve([]),
  )
  const vigente = versiones.datos?.[0] ?? null

  function completado(mensaje: string) {
    setExito(mensaje)
    versiones.recargar()
    excepciones.recargar()
  }

  return (
    <div className="mx-auto flex max-w-pagina flex-col gap-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold text-texto">Horarios</h1>
          <p className="mt-1 text-sm text-texto-suave">
            Una versión nueva rige desde ese momento para las operaciones siguientes; nada del
            pasado se reclasifica.
          </p>
        </div>
        <Boton onClick={() => setDialogo('version')}>
          <Plus className="size-4" aria-hidden="true" />
          Nueva versión del horario
        </Boton>
      </div>

      {exito ? <Aviso tipo="exito">{exito}</Aviso> : null}
      {versiones.error ? <Aviso tipo="error">{versiones.error}</Aviso> : null}

      <section
        aria-labelledby="titulo-vigente"
        className="rounded-lg border border-borde bg-superficie p-4"
      >
        <h2
          id="titulo-vigente"
          className="flex items-center gap-2 text-base font-semibold text-texto"
        >
          <Clock className="size-4" aria-hidden="true" />
          Horario general vigente
        </h2>
        {versiones.cargando && !versiones.datos ? (
          <Cargando texto="Cargando horario…" />
        ) : vigente ? (
          <div className="mt-3 flex flex-col gap-2">
            <ResumenHorario h={vigente} />
            <p className="text-xs text-texto-suave">
              Versión {vigente.numero} · vigente desde {instanteLegible(vigente.vigente_desde)} ·{' '}
              {vigente.motivo}
            </p>
          </div>
        ) : (
          <Aviso tipo="aviso">
            Todavía no hay horario configurado. Sin horario no se puede registrar asistencia.
          </Aviso>
        )}
        {(versiones.datos ?? []).length > 1 ? (
          <details className="mt-3 text-sm">
            <summary className="cursor-pointer text-primario">Versiones anteriores</summary>
            <ul className="mt-2 flex flex-col gap-2">
              {(versiones.datos ?? []).slice(1).map((v: HorarioVersion) => (
                <li key={v.id} className="rounded-md border border-borde p-3">
                  <p className="mb-1 text-xs text-texto-suave">
                    Versión {v.numero} · desde {instanteLegible(v.vigente_desde)} · {v.motivo}
                  </p>
                  <ResumenHorario h={v} />
                </li>
              ))}
            </ul>
          </details>
        ) : null}
      </section>

      <section
        aria-labelledby="titulo-excepciones"
        className="flex flex-col gap-3 rounded-lg border border-borde bg-superficie p-4"
      >
        <div className="flex flex-wrap items-end justify-between gap-3">
          <h2 id="titulo-excepciones" className="text-base font-semibold text-texto">
            Horarios por fecha (excepciones)
          </h2>
          <Boton
            variante="secundario"
            onClick={() => setDialogo('excepcion')}
            disabled={!elegido || elegido.estado === 'CERRADO'}
          >
            Nueva excepción de horario
          </Boton>
        </div>
        <SelectorAnio anios={anios.anios} elegido={elegido} alElegir={anios.elegir} />
        {excepciones.error ? (
          <Aviso tipo="error">{excepciones.error}</Aviso>
        ) : (excepciones.datos ?? []).length === 0 ? (
          <p className="text-sm text-texto-suave">Sin excepciones: rige el horario general.</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {(excepciones.datos ?? []).map((e) => (
              <li key={e.id} className="rounded-md border border-borde p-3">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <p className="text-sm font-medium text-texto">
                    {fechaLegible(e.fecha)} · {describirObjetivo(e)}
                    <span className="ml-2 font-normal text-texto-suave">{e.motivo}</span>
                  </p>
                  {elegido?.estado !== 'CERRADO' ? (
                    <button
                      type="button"
                      className="rounded-md px-2 py-1 text-xs font-medium text-peligro hover:bg-peligro-suave"
                      onClick={() => setDialogo(e)}
                      aria-label={`Eliminar el horario del ${fechaLegible(e.fecha)}`}
                    >
                      Eliminar
                    </button>
                  ) : null}
                </div>
                <div className="mt-2">
                  <ResumenHorario h={e} />
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <DialogoVersion
        abierto={dialogo === 'version'}
        inicial={vigente}
        alCerrar={() => setDialogo(null)}
        alCompletar={(v) => completado(`Versión ${v.numero} del horario registrada.`)}
      />
      {elegido ? (
        <DialogoExcepcionHorario
          abierto={dialogo === 'excepcion'}
          anioId={elegido.id}
          inicial={vigente}
          aulas={aulas.datos ?? []}
          alCerrar={() => setDialogo(null)}
          alCompletar={(e) => completado(`Horario del ${fechaLegible(e.fecha)} registrado.`)}
        />
      ) : null}
      <DialogoMotivo
        abierto={dialogo !== null && typeof dialogo !== 'string'}
        titulo="Eliminar horario por fecha"
        descripcion={
          dialogo && typeof dialogo !== 'string'
            ? `${fechaLegible(dialogo.fecha)} · ${describirObjetivo(dialogo)}`
            : undefined
        }
        textoBoton="Eliminar"
        peligro
        ejecutar={(operationId, motivo) =>
          servicioOrganizacion.eliminarExcepcionHorario(
            operationId,
            dialogo && typeof dialogo !== 'string' ? dialogo.id : '',
            motivo,
          )
        }
        alCerrar={() => setDialogo(null)}
        alCompletar={(e) => completado(`Horario del ${fechaLegible(e.fecha)} eliminado.`)}
      />
    </div>
  )
}

function aTexto(h: ValoresHorario | null): ValoresHorarioTexto {
  return h
    ? {
        apertura: horaCorta(h.apertura),
        entrada: horaCorta(h.entrada),
        tolerancia_minutos: String(h.tolerancia_minutos),
        limite_qr: horaCorta(h.limite_qr),
        salida_regular: horaCorta(h.salida_regular),
        fin_salida: horaCorta(h.fin_salida),
      }
    : HORARIO_VACIO
}

function DialogoVersion({
  abierto,
  inicial,
  alCerrar,
  alCompletar,
}: {
  abierto: boolean
  inicial: ValoresHorario | null
  alCerrar: () => void
  alCompletar: (v: HorarioVersion) => void
}) {
  return abierto ? (
    <FormularioVersion inicial={inicial} alCerrar={alCerrar} alCompletar={alCompletar} />
  ) : null
}

function FormularioVersion({
  inicial,
  alCerrar,
  alCompletar,
}: {
  inicial: ValoresHorario | null
  alCerrar: () => void
  alCompletar: (v: HorarioVersion) => void
}) {
  const [valores, setValores] = useState<ValoresHorarioTexto>(() => aTexto(inicial))
  return (
    <DialogoMotivo
      abierto
      titulo="Nueva versión del horario general"
      descripcion="Rige desde que se guarda. La versión anterior se conserva para los registros previos."
      textoBoton="Guardar versión"
      validar={() => validarHorarioTexto(valores)}
      ejecutar={(operationId, motivo) =>
        servicioOrganizacion.crearVersionHorario(operationId, {
          ...aValoresHorario(valores),
          motivo,
        })
      }
      alCerrar={alCerrar}
      alCompletar={alCompletar}
    >
      <CamposHorario valores={valores} alCambiar={setValores} />
    </DialogoMotivo>
  )
}

function DialogoExcepcionHorario({
  abierto,
  anioId,
  inicial,
  aulas,
  alCerrar,
  alCompletar,
}: {
  abierto: boolean
  anioId: string
  inicial: ValoresHorario | null
  aulas: { id: string; nombre: string }[]
  alCerrar: () => void
  alCompletar: (e: ExcepcionHorario) => void
}) {
  return abierto ? (
    <FormularioExcepcionHorario
      anioId={anioId}
      inicial={inicial}
      aulas={aulas}
      alCerrar={alCerrar}
      alCompletar={alCompletar}
    />
  ) : null
}

function FormularioExcepcionHorario({
  anioId,
  inicial,
  aulas,
  alCerrar,
  alCompletar,
}: {
  anioId: string
  inicial: ValoresHorario | null
  aulas: { id: string; nombre: string }[]
  alCerrar: () => void
  alCompletar: (e: ExcepcionHorario) => void
}) {
  const [fecha, setFecha] = useState(hoyIso())
  const [alcance, setAlcance] = useState<ValorAlcance>(ALCANCE_INICIAL)
  const [valores, setValores] = useState<ValoresHorarioTexto>(() => aTexto(inicial))
  return (
    <DialogoMotivo
      abierto
      titulo="Horario propio para una fecha"
      descripcion="Por ejemplo, una jornada especial con entrada a las 09:00. Misma precedencia que el calendario."
      textoBoton="Guardar horario"
      validar={() =>
        !fecha ? 'Indica la fecha.' : (validarAlcance(alcance) ?? validarHorarioTexto(valores))
      }
      ejecutar={(operationId, motivo) =>
        servicioOrganizacion.crearExcepcionHorario(operationId, {
          anio_id: anioId,
          fecha,
          alcance: alcance.alcance,
          ...objetivoDeAlcance(alcance),
          ...aValoresHorario(valores),
          motivo,
        })
      }
      alCerrar={alCerrar}
      alCompletar={alCompletar}
    >
      <Campo
        etiqueta="Fecha"
        type="date"
        value={fecha}
        onChange={(e) => setFecha(e.target.value)}
      />
      <CamposAlcance valor={alcance} alCambiar={setAlcance} aulas={aulas as never} />
      <CamposHorario valores={valores} alCambiar={setValores} />
    </DialogoMotivo>
  )
}
