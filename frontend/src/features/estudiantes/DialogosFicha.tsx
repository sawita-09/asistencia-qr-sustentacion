/**
 * Acciones de la ficha del estudiante. Todas usan DialogoMotivo: un intento
 * con resultado incierto se reintenta con la misma clave (ADR-07) y el diálogo
 * queda bloqueado mientras se escribe. Las reglas las decide la base.
 */
import { useState } from 'react'

import { Aviso } from '../../components/Aviso'
import { Campo } from '../../components/Campo'
import { Selector } from '../../components/Selector'
import { servicioEstudiantes } from '../../services/estudiantes'
import {
  ETIQUETA_CAUSA,
  ETIQUETA_TIPO_DOCUMENTO,
  type AsignacionEstudiante,
  type CausaManual,
  type Documento,
  type EstudianteDetalle,
  type ResultadoEstudiante,
  type TipoDocumento,
} from '../../types/estudiantes'
import { DialogoMotivo } from '../organizacion/DialogoMotivo'
import { hoyIso } from '../organizacion/formato'
import { useAnioElegido } from '../organizacion/useAnioElegido'
import { CamposDocumento } from './CamposDocumento'
import { problemaDocumento } from './documento'
import { fechaEfectivaPropuesta, useAulas } from './useAulas'

/** Lo mínimo para nombrar a un estudiante (sirve la ficha o una fila de lista). */
type EstudianteBasico = Pick<EstudianteDetalle, 'id' | 'codigo' | 'apellidos' | 'nombres'>

const nombre = (e: EstudianteBasico) => `${e.nombres} ${e.apellidos}`

/** Hoy, si cabe un cambio en esa fecha (posterior al inicio y dentro de la asignación). */
function fechaPropuestaCambio(actual: AsignacionEstudiante): string {
  const hoy = hoyIso()
  return hoy > actual.inicio && hoy <= actual.fin ? hoy : ''
}

// --- Datos personales ------------------------------------------------------------------

export function DialogoDatosEstudiante({
  estudiante,
  alCerrar,
  alCompletar,
}: {
  estudiante: EstudianteDetalle | null
  alCerrar: () => void
  alCompletar: () => void
}) {
  return estudiante ? (
    <FormularioDatos
      key={estudiante.id}
      estudiante={estudiante}
      alCerrar={alCerrar}
      alCompletar={alCompletar}
    />
  ) : null
}

function FormularioDatos({
  estudiante,
  alCerrar,
  alCompletar,
}: {
  estudiante: EstudianteDetalle
  alCerrar: () => void
  alCompletar: () => void
}) {
  const [apellidos, setApellidos] = useState(estudiante.apellidos)
  const [nombres, setNombres] = useState(estudiante.nombres)
  const [nacimiento, setNacimiento] = useState(estudiante.fecha_nacimiento ?? '')
  return (
    <DialogoMotivo
      abierto
      titulo="Corregir datos"
      descripcion={`${estudiante.codigo}: el N.º de carnet no cambia. Se guardan los valores anterior y nuevo.`}
      textoBoton="Guardar corrección"
      validar={() =>
        !apellidos.trim() || !nombres.trim() || !nacimiento
          ? 'Completa apellidos, nombres y fecha de nacimiento.'
          : null
      }
      ejecutar={(operationId, motivo) =>
        servicioEstudiantes.corregirDatos(operationId, estudiante.id, {
          apellidos: apellidos.trim(),
          nombres: nombres.trim(),
          fecha_nacimiento: nacimiento,
          motivo,
        })
      }
      alCerrar={alCerrar}
      alCompletar={alCompletar}
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <Campo
          etiqueta="Apellidos"
          value={apellidos}
          onChange={(e) => setApellidos(e.target.value)}
          maxLength={100}
        />
        <Campo
          etiqueta="Nombres"
          value={nombres}
          onChange={(e) => setNombres(e.target.value)}
          maxLength={100}
        />
      </div>
      <Campo
        etiqueta="Fecha de nacimiento"
        type="date"
        value={nacimiento}
        onChange={(e) => setNacimiento(e.target.value)}
      />
    </DialogoMotivo>
  )
}

// --- Documentos ---------------------------------------------------------------------------

export function DialogoDocumento({
  estudiante,
  abierto,
  documento,
  alCerrar,
  alCompletar,
}: {
  estudiante: EstudianteDetalle
  abierto: boolean
  /** null: agregar un documento de otro tipo; si no, corregir este. */
  documento: Documento | null
  alCerrar: () => void
  alCompletar: (texto: string) => void
}) {
  return abierto ? (
    <FormularioDocumento
      key={documento?.id ?? 'nuevo'}
      estudiante={estudiante}
      documento={documento}
      alCerrar={alCerrar}
      alCompletar={alCompletar}
    />
  ) : null
}

function FormularioDocumento({
  estudiante,
  documento,
  alCerrar,
  alCompletar,
}: {
  estudiante: EstudianteDetalle
  documento: Documento | null
  alCerrar: () => void
  alCompletar: (texto: string) => void
}) {
  const vigentes = new Set(
    (estudiante.documentos ?? []).filter((d) => d.estado === 'VIGENTE').map((d) => d.tipo),
  )
  const tipoInicial: TipoDocumento = documento?.tipo ?? (vigentes.has('DNI') ? 'CE' : 'DNI')
  const [tipo, setTipo] = useState<TipoDocumento>(tipoInicial)
  const [numero, setNumero] = useState(documento?.numero ?? '')
  const corrigiendo = documento !== null
  return (
    <DialogoMotivo
      abierto
      titulo={corrigiendo ? 'Corregir documento' : 'Agregar documento'}
      descripcion={
        corrigiendo
          ? `El ${ETIQUETA_TIPO_DOCUMENTO[documento.tipo]} actual queda en el historial como anulado. Si el número correcto pertenece a otro estudiante, no se unen los registros.`
          : 'Por ejemplo, el DNI de quien estaba registrado con código: el código se conserva.'
      }
      textoBoton={corrigiendo ? 'Corregir' : 'Agregar'}
      validar={() => problemaDocumento(tipo, numero)}
      ejecutar={(operationId, motivo) => {
        const datos = { tipo, numero: numero.trim(), motivo }
        return corrigiendo
          ? servicioEstudiantes.corregirDocumento(operationId, documento.id, datos)
          : servicioEstudiantes.agregarDocumento(operationId, estudiante.id, datos)
      }}
      alCerrar={alCerrar}
      alCompletar={() => alCompletar(corrigiendo ? 'Documento corregido.' : 'Documento agregado.')}
    >
      <CamposDocumento
        tipo={tipo}
        numero={numero}
        alCambiarTipo={setTipo}
        alCambiarNumero={setNumero}
      />
    </DialogoMotivo>
  )
}

// --- Cambio de aula (RF-EST-06) ------------------------------------------------------------

/**
 * Durante el año solo se cambia de sección dentro del mismo grado (N-232). El administrador
 * puede corregir un grado registrado por error: marca la casilla, elige un aula de otro grado
 * y queda auditado como corrección de grado. La regla la impone la base.
 */
export function DialogoCambiarAula({
  estudiante,
  actual,
  esAdmin,
  abierto,
  alCerrar,
  alCompletar,
}: {
  estudiante: EstudianteDetalle
  actual: AsignacionEstudiante
  esAdmin: boolean
  abierto: boolean
  alCerrar: () => void
  alCompletar: (resultado: ResultadoEstudiante) => void
}) {
  const [correccion, setCorreccion] = useState(false)
  const aulas = useAulas(abierto ? actual.aula.anio_id : null).filter(
    (a) =>
      a.estado === 'ACTIVA' &&
      a.id !== actual.aula.id &&
      (correccion ? a.grado !== actual.aula.grado : a.grado === actual.aula.grado),
  )
  const [aulaId, setAulaId] = useState('')
  const [fecha, setFecha] = useState(() => fechaPropuestaCambio(actual))
  return (
    <DialogoMotivo
      abierto={abierto}
      titulo={correccion ? 'Corregir el grado' : 'Cambiar de aula'}
      descripcion={`${nombre(estudiante)} sigue en ${actual.aula.nombre} hasta el día anterior a la fecha efectiva y pasa a la nueva aula desde esa fecha. Durante el año solo se cambia de sección dentro del mismo grado.`}
      textoBoton={correccion ? 'Corregir el grado' : 'Cambiar de aula'}
      validar={() =>
        !aulaId ? 'Elige la nueva aula.' : !fecha ? 'Indica la fecha efectiva.' : null
      }
      ejecutar={(operationId, motivo) =>
        servicioEstudiantes.cambiarAula(operationId, estudiante.id, {
          aula_id: aulaId,
          fecha_efectiva: fecha,
          motivo,
          correccion_grado: correccion,
        })
      }
      alCerrar={alCerrar}
      alCompletar={alCompletar}
    >
      {esAdmin ? (
        <label className="flex items-start gap-2 text-sm text-texto">
          <input
            type="checkbox"
            className="mt-0.5 size-4 accent-primario"
            checked={correccion}
            onChange={(e) => {
              setCorreccion(e.target.checked)
              setAulaId('')
            }}
          />
          <span>Corregir un grado registrado por error (solo el administrador)</span>
        </label>
      ) : null}
      {correccion ? (
        <Aviso tipo="error">
          <span className="font-semibold">Solo para corregir un error de registro.</span> Un
          estudiante no sube ni baja de grado durante el año. Explica el error en el motivo: queda
          en la auditoría como corrección de grado.
        </Aviso>
      ) : null}
      {aulas.length === 0 && !correccion ? (
        <p className="text-sm text-texto-suave">
          No hay otra sección activa de {actual.aula.grado}.º en este año.
        </p>
      ) : null}
      <div className="grid gap-3 sm:grid-cols-2">
        <Selector etiqueta="Nueva aula" value={aulaId} onChange={(e) => setAulaId(e.target.value)}>
          <option value="">Elige un aula</option>
          {aulas.map((a) => (
            <option key={a.id} value={a.id}>
              {a.nombre}
            </option>
          ))}
        </Selector>
        <Campo
          etiqueta="Fecha efectiva"
          type="date"
          value={fecha}
          min={actual.inicio}
          max={actual.fin}
          onChange={(e) => setFecha(e.target.value)}
          ayuda="Debe ser posterior al inicio en el aula actual."
        />
      </div>
    </DialogoMotivo>
  )
}

// --- Traslado, retiro o fallecimiento (RF-EST-07) -----------------------------------------

export function DialogoTerminar({
  estudiante,
  actual,
  esAdmin,
  abierto,
  alCerrar,
  alCompletar,
}: {
  estudiante: EstudianteDetalle
  actual: AsignacionEstudiante
  esAdmin: boolean
  abierto: boolean
  alCerrar: () => void
  alCompletar: () => void
}) {
  // FALLECIMIENTO solo lo registra el administrador; la base también lo exige.
  const causas: CausaManual[] = esAdmin
    ? ['TRASLADO_OTRA_IE', 'RETIRO', 'FALLECIMIENTO']
    : ['TRASLADO_OTRA_IE', 'RETIRO']
  const [causa, setCausa] = useState<CausaManual>('TRASLADO_OTRA_IE')
  const [fecha, setFecha] = useState(() => fechaPropuestaCambio(actual))
  return (
    <DialogoMotivo
      abierto={abierto}
      peligro
      titulo="Traslado o retiro"
      descripcion={`Desde la fecha efectiva ya no se exige asistencia a ${nombre(estudiante)} en ${actual.aula.nombre}. Su último día en el aula es el anterior.`}
      textoBoton="Registrar término"
      validar={() => (!fecha ? 'Indica la fecha efectiva.' : null)}
      ejecutar={(operationId, motivo) =>
        servicioEstudiantes.terminar(operationId, estudiante.id, {
          fecha_efectiva: fecha,
          causa,
          motivo,
        })
      }
      alCerrar={alCerrar}
      alCompletar={alCompletar}
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <Selector
          etiqueta="Causa"
          value={causa}
          onChange={(e) => setCausa(e.target.value as CausaManual)}
        >
          {causas.map((c) => (
            <option key={c} value={c}>
              {ETIQUETA_CAUSA[c]}
            </option>
          ))}
        </Selector>
        <Campo
          etiqueta="Fecha efectiva"
          type="date"
          value={fecha}
          min={actual.inicio}
          max={actual.fin}
          onChange={(e) => setFecha(e.target.value)}
        />
      </div>
    </DialogoMotivo>
  )
}

// --- Incorporar (reincorporación o año nuevo) ------------------------------------------------

export function DialogoIncorporar({
  estudiante,
  abierto,
  anioInicial,
  alCerrar,
  alCompletar,
}: {
  estudiante: EstudianteBasico
  abierto: boolean
  /** Año preelegido; sin él, el año activo. */
  anioInicial?: string
  alCerrar: () => void
  alCompletar: (resultado: ResultadoEstudiante) => void
}) {
  return abierto ? (
    <FormularioIncorporar
      estudiante={estudiante}
      anioInicial={anioInicial}
      alCerrar={alCerrar}
      alCompletar={alCompletar}
    />
  ) : null
}

function FormularioIncorporar({
  estudiante,
  anioInicial,
  alCerrar,
  alCompletar,
}: {
  estudiante: EstudianteBasico
  anioInicial?: string
  alCerrar: () => void
  alCompletar: (resultado: ResultadoEstudiante) => void
}) {
  const anios = useAnioElegido(anioInicial)
  const anio = anios.elegido
  const aulas = useAulas(anio?.id ?? null).filter((a) => a.estado === 'ACTIVA')
  const [aulaId, setAulaId] = useState('')
  const [fecha, setFecha] = useState('')
  const fechaElegida = fecha || (anio ? fechaEfectivaPropuesta(anio, hoyIso()) : '')
  return (
    <DialogoMotivo
      abierto
      requiereMotivo={false}
      titulo="Incorporar a un aula"
      descripcion={`${nombre(estudiante)} conserva su N.º de carnet ${estudiante.codigo}. No puede superponerse con otra aula asignada.`}
      textoBoton="Incorporar"
      validar={() =>
        !aulaId ? 'Elige el aula.' : !fechaElegida ? 'Indica la fecha efectiva.' : null
      }
      ejecutar={(operationId) =>
        servicioEstudiantes.incorporar(operationId, estudiante.id, {
          aula_id: aulaId,
          fecha_efectiva: fechaElegida,
        })
      }
      alCerrar={alCerrar}
      alCompletar={alCompletar}
    >
      <div className="grid gap-3 sm:grid-cols-3">
        <Selector
          etiqueta="Año escolar"
          value={anio?.id ?? ''}
          onChange={(e) => {
            anios.elegir(e.target.value)
            setAulaId('')
            setFecha('')
          }}
        >
          {anios.anios.map((a) => (
            <option key={a.id} value={a.id}>
              {a.anio}
            </option>
          ))}
        </Selector>
        <Selector etiqueta="Aula" value={aulaId} onChange={(e) => setAulaId(e.target.value)}>
          <option value="">Elige un aula</option>
          {aulas.map((a) => (
            <option key={a.id} value={a.id}>
              {a.nombre}
            </option>
          ))}
        </Selector>
        <Campo
          etiqueta="Fecha efectiva"
          type="date"
          value={fechaElegida}
          min={anio?.inicio}
          max={anio?.fin}
          onChange={(e) => setFecha(e.target.value)}
        />
      </div>
    </DialogoMotivo>
  )
}
