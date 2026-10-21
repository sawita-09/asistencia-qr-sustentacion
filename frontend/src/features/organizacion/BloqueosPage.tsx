import { ShieldBan } from 'lucide-react'
import { useState } from 'react'

import { tieneAlgunRol, useCuenta } from '../../auth/contexto'
import { Aviso } from '../../components/Aviso'
import { Boton } from '../../components/Boton'
import { Campo } from '../../components/Campo'
import { Cargando } from '../../components/Cargando'
import { Insignia } from '../../components/Insignia'
import { Selector } from '../../components/Selector'
import { useConsulta } from '../../hooks/useConsulta'
import { servicioReglas } from '../../services/reglasOperativas'
import {
  ETIQUETA_MEDIO,
  ETIQUETA_OPERACION,
  type MedioRegla,
  type OperacionRegla,
  type ReglaOperativa,
} from '../../types/reglasOperativas'
import { useAulas } from '../estudiantes/useAulas'
import { ALCANCE_INICIAL, describirObjetivo, objetivoDeAlcance, validarAlcance } from './alcance'
import { CamposAlcance } from './CamposAlcance'
import { DialogoMotivo } from './DialogoMotivo'
import { instanteLegible } from './formato'
import { estadoRegla, instanteLima, type EstadoRegla } from './reglasOperativas'
import { useAnioElegido } from './useAnioElegido'

type Tipo = 'BLOQUEO' | 'HABILITACION'

const TONO: Record<EstadoRegla, 'peligro' | 'aviso' | 'neutro'> = {
  VIGENTE: 'peligro',
  PROGRAMADA: 'aviso',
  TERMINADA: 'neutro',
}
const ETIQUETA_ESTADO: Record<EstadoRegla, string> = {
  VIGENTE: 'Vigente',
  PROGRAMADA: 'Programada',
  TERMINADA: 'Terminada',
}

/**
 * Bloqueos administrativos (RF-ORG-06) y habilitaciones excepcionales
 * (RF-ORG-07). Solo el administrador los crea, termina o anula; el auxiliar
 * los consulta para saber por qué se rechaza una operación.
 */
export function BloqueosPage() {
  const esAdmin = tieneAlgunRol(useCuenta().roles, ['ADMIN'])
  const reglas = useConsulta('reglas-operativas', (senal) => servicioReglas.listar(senal))
  const [creando, setCreando] = useState<Tipo | null>(null)
  const [terminando, setTerminando] = useState<{ tipo: Tipo; regla: ReglaOperativa } | null>(null)
  const [mensaje, setMensaje] = useState<string | null>(null)

  function completar(texto: string) {
    setMensaje(texto)
    reglas.recargar()
  }

  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-semibold text-texto">
            <ShieldBan className="size-6" aria-hidden="true" />
            Bloqueos y habilitaciones
          </h1>
          <p className="mt-1 text-sm text-texto-suave">
            Un bloqueo impide registrar una operación y siempre prevalece. Una habilitación solo
            amplía la ventana horaria en días de clases; no anula un bloqueo.
          </p>
        </div>
        {esAdmin ? (
          <div className="flex flex-col gap-2 sm:flex-row">
            <Boton onClick={() => setCreando('BLOQUEO')}>Nuevo bloqueo</Boton>
            <Boton variante="secundario" onClick={() => setCreando('HABILITACION')}>
              Nueva habilitación
            </Boton>
          </div>
        ) : null}
      </div>

      {mensaje ? <Aviso tipo="exito">{mensaje}</Aviso> : null}
      {reglas.error ? <Aviso tipo="error">{reglas.error}</Aviso> : null}
      {reglas.cargando && !reglas.datos ? <Cargando texto="Cargando…" /> : null}
      {reglas.datos ? (
        <>
          <ListaReglas
            titulo="Bloqueos"
            vacio="No hay bloqueos vigentes, programados ni recientes."
            reglas={reglas.datos.bloqueos}
            ahora={reglas.datos.generado_en}
            textoAccion={esAdmin ? 'Terminar' : null}
            alActuar={(regla) => setTerminando({ tipo: 'BLOQUEO', regla })}
          />
          <ListaReglas
            titulo="Habilitaciones"
            vacio="No hay habilitaciones vigentes, programadas ni recientes."
            reglas={reglas.datos.habilitaciones}
            ahora={reglas.datos.generado_en}
            textoAccion={esAdmin ? 'Anular' : null}
            alActuar={(regla) => setTerminando({ tipo: 'HABILITACION', regla })}
          />
        </>
      ) : null}

      {creando ? (
        <DialogoRegla
          tipo={creando}
          alCerrar={() => setCreando(null)}
          alCompletar={() =>
            completar(creando === 'BLOQUEO' ? 'Bloqueo registrado.' : 'Habilitación registrada.')
          }
        />
      ) : null}
      {terminando ? (
        <DialogoMotivo
          abierto
          titulo={terminando.tipo === 'BLOQUEO' ? 'Terminar el bloqueo' : 'Anular la habilitación'}
          descripcion={`${ETIQUETA_OPERACION[terminando.regla.operacion]} · ${ETIQUETA_MEDIO[terminando.regla.medio]} · ${describirObjetivo(terminando.regla)}. Deja de regir desde ahora.`}
          textoBoton={terminando.tipo === 'BLOQUEO' ? 'Terminar' : 'Anular'}
          peligro
          ejecutar={(operationId, motivo) =>
            terminando.tipo === 'BLOQUEO'
              ? servicioReglas.terminarBloqueo(operationId, terminando.regla.id, motivo)
              : servicioReglas.anularHabilitacion(operationId, terminando.regla.id, motivo)
          }
          alCerrar={() => setTerminando(null)}
          alCompletar={() =>
            completar(
              terminando.tipo === 'BLOQUEO' ? 'Bloqueo terminado.' : 'Habilitación anulada.',
            )
          }
        />
      ) : null}
    </div>
  )
}

function ListaReglas({
  titulo,
  vacio,
  reglas,
  ahora,
  textoAccion,
  alActuar,
}: {
  titulo: string
  vacio: string
  reglas: ReglaOperativa[]
  ahora: string
  textoAccion: string | null
  alActuar: (regla: ReglaOperativa) => void
}) {
  return (
    <section className="flex flex-col gap-2 rounded-lg border border-borde bg-superficie p-4">
      <h2 className="text-base font-semibold text-texto">{titulo}</h2>
      {reglas.length === 0 ? (
        <p className="text-sm text-texto-suave">{vacio}</p>
      ) : (
        <ul className="divide-y divide-borde">
          {reglas.map((r) => {
            const estado = estadoRegla(r, ahora)
            return (
              <li
                key={r.id}
                className="flex flex-col gap-2 py-3 text-sm sm:flex-row sm:items-start sm:justify-between"
              >
                <div className="flex flex-col gap-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <Insignia tono={TONO[estado]}>{ETIQUETA_ESTADO[estado]}</Insignia>
                    <span className="font-medium text-texto">
                      {ETIQUETA_OPERACION[r.operacion]} · {ETIQUETA_MEDIO[r.medio]} ·{' '}
                      {describirObjetivo(r)}
                    </span>
                  </div>
                  <span className="text-xs text-texto-suave">
                    Desde {instanteLegible(r.desde)}
                    {r.hasta
                      ? ` hasta ${instanteLegible(r.hasta)}`
                      : ' hasta que se termine'} · {r.motivo}
                    {r.creado_por ? ` · ${r.creado_por}` : ''}
                  </span>
                  {r.terminado_en ? (
                    <span className="text-xs text-texto-suave">
                      Terminado el {instanteLegible(r.terminado_en)}: {r.motivo_termino}
                    </span>
                  ) : null}
                </div>
                {textoAccion && estado !== 'TERMINADA' ? (
                  <Boton variante="secundario" onClick={() => alActuar(r)}>
                    {textoAccion}
                  </Boton>
                ) : null}
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}

function DialogoRegla({
  tipo,
  alCerrar,
  alCompletar,
}: {
  tipo: Tipo
  alCerrar: () => void
  alCompletar: () => void
}) {
  const anios = useAnioElegido()
  const aulas = useAulas(anios.elegido?.id ?? null)
  const [operacion, setOperacion] = useState<OperacionRegla | ''>('')
  const [medio, setMedio] = useState<MedioRegla | ''>('')
  const [alcance, setAlcance] = useState(ALCANCE_INICIAL)
  const [desde, setDesde] = useState('')
  const [hasta, setHasta] = useState('')
  const operaciones: OperacionRegla[] =
    tipo === 'BLOQUEO' ? ['INGRESO', 'SALIDA', 'RETORNO'] : ['INGRESO', 'SALIDA']

  return (
    <DialogoMotivo
      abierto
      titulo={tipo === 'BLOQUEO' ? 'Nuevo bloqueo' : 'Nueva habilitación'}
      descripcion={
        tipo === 'BLOQUEO'
          ? 'Mientras rija, la operación elegida se rechaza (también si hay una habilitación). Las consultas no se bloquean.'
          : 'Mientras rija, la operación se acepta fuera de su ventana horaria, solo en días de clases. El ingreso se clasifica según el horario.'
      }
      textoBoton="Registrar"
      validar={() => {
        if (!operacion) return 'Elige la operación.'
        if (!medio) return 'Elige el medio.'
        const problema = validarAlcance(alcance)
        if (problema) return problema
        if (desde && !instanteLima(desde)) return 'Revisa la fecha y hora de inicio.'
        if (tipo === 'HABILITACION' && !hasta) return 'Indica hasta cuándo rige la habilitación.'
        if (hasta && desde && hasta <= desde) return 'El fin debe ser posterior al inicio.'
        return null
      }}
      ejecutar={(operationId, motivo) => {
        const datos = {
          operacion: operacion as OperacionRegla,
          medio: medio as MedioRegla,
          alcance: alcance.alcance,
          ...objetivoDeAlcance(alcance),
          desde: desde ? instanteLima(desde) : null,
          hasta: hasta ? instanteLima(hasta) : null,
          motivo,
        }
        return tipo === 'BLOQUEO'
          ? servicioReglas.bloquear(operationId, datos)
          : servicioReglas.habilitar(operationId, datos)
      }}
      alCerrar={alCerrar}
      alCompletar={alCompletar}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Selector
          etiqueta="Operación"
          value={operacion}
          onChange={(e) => setOperacion(e.target.value as OperacionRegla)}
        >
          <option value="">Elige</option>
          {operaciones.map((o) => (
            <option key={o} value={o}>
              {ETIQUETA_OPERACION[o]}
              {o === 'RETORNO' ? ' (se aplicará con los movimientos)' : ''}
            </option>
          ))}
        </Selector>
        <Selector
          etiqueta="Medio"
          value={medio}
          onChange={(e) => setMedio(e.target.value as MedioRegla)}
        >
          <option value="">Elige</option>
          {(Object.keys(ETIQUETA_MEDIO) as MedioRegla[]).map((m) => (
            <option key={m} value={m}>
              {ETIQUETA_MEDIO[m]}
            </option>
          ))}
        </Selector>
      </div>
      <CamposAlcance valor={alcance} alCambiar={setAlcance} aulas={aulas} />
      <div className="grid gap-4 sm:grid-cols-2">
        <Campo
          etiqueta="Desde (hora de Lima)"
          type="datetime-local"
          value={desde}
          onChange={(e) => setDesde(e.target.value)}
          ayuda="Vacío = desde ahora."
        />
        <Campo
          etiqueta={tipo === 'BLOQUEO' ? 'Hasta (opcional)' : 'Hasta'}
          type="datetime-local"
          value={hasta}
          onChange={(e) => setHasta(e.target.value)}
          ayuda={tipo === 'BLOQUEO' ? 'Vacío = hasta que lo termines.' : undefined}
        />
      </div>
    </DialogoMotivo>
  )
}
