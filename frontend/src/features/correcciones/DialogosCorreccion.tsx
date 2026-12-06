import { useState } from 'react'

import { AreaTexto } from '../../components/AreaTexto'
import { servicioCorrecciones } from '../../services/correcciones'
import {
  ETIQUETA_TIPO_HECHO,
  type ClasificacionRegularizacion,
  type DiaEstudiante,
  type HechoDia,
} from '../../types/correcciones'
import { DialogoMotivo } from '../organizacion/DialogoMotivo'
import { fechaLegible, horaCorta } from '../organizacion/formato'
import { dependientesVigentes } from './reglas'

const OPCIONES: { valor: ClasificacionRegularizacion; texto: string }[] = [
  { valor: 'PUNTUAL', texto: 'Puntual (.)' },
  { valor: 'TARDANZA', texto: 'Tardanza (T)' },
  { valor: 'FALTA', texto: 'Falta (F)' },
  { valor: 'JUSTIFICADA', texto: 'Falta justificada (J)' },
  { valor: 'TARDANZA_JUSTIFICADA', texto: 'Tardanza justificada (U)' },
]

type Base = {
  dia: DiaEstudiante
  abierto: boolean
  alCerrar: () => void
  alCompletar: () => void
}

/**
 * Regularización (RF-COR-01): el auxiliar elige siempre la clasificación (nada
 * preseleccionado), con motivo y fundamento. J y U exigen una justificación
 * registrada; si falta, el servidor lo rechaza y se muestra su mensaje.
 */
export function DialogoRegularizar({ dia, abierto, alCerrar, alCompletar }: Base) {
  const [clasificacion, setClasificacion] = useState<ClasificacionRegularizacion | ''>('')
  const [fundamento, setFundamento] = useState('')

  function cerrar() {
    setClasificacion('')
    setFundamento('')
    alCerrar()
  }

  return (
    <DialogoMotivo
      abierto={abierto}
      titulo="Corregir el día"
      descripcion={`${dia.estudiante.apellidos}, ${dia.estudiante.nombres} · ${fechaLegible(dia.fecha)}. Reemplaza la clasificación vigente; queda auditado con los valores anterior y nuevo.`}
      textoBoton="Corregir el día"
      validar={() => {
        if (!clasificacion) return 'Elige la clasificación.'
        if (fundamento.trim().length < 3) return 'Indica el fundamento (al menos 3 caracteres).'
        return null
      }}
      ejecutar={(operationId, motivo) =>
        servicioCorrecciones.regularizar(operationId, {
          estudiante_id: dia.estudiante.id,
          fecha: dia.fecha,
          clasificacion: clasificacion as ClasificacionRegularizacion,
          motivo,
          fundamento: fundamento.trim(),
        })
      }
      alCerrar={cerrar}
      alCompletar={alCompletar}
    >
      <fieldset className="flex flex-col gap-2">
        <legend className="text-sm font-medium text-texto">Clasificación</legend>
        <div className="grid gap-2 sm:grid-cols-2">
          {OPCIONES.map((o) => (
            <label
              key={o.valor}
              className={`flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 text-sm ${
                clasificacion === o.valor ? 'border-primario bg-primario-suave' : 'border-borde'
              }`}
            >
              <input
                type="radio"
                name="clasificacion-regularizacion"
                value={o.valor}
                checked={clasificacion === o.valor}
                onChange={() => setClasificacion(o.valor)}
                className="accent-primario"
              />
              {o.texto}
            </label>
          ))}
        </div>
        <p className="text-xs text-texto-suave">
          J y U solo si ya registraste la justificación de esa fecha. Una falta no reemplaza un
          ingreso registrado: si fue un error, anula el ingreso.
        </p>
      </fieldset>
      <AreaTexto
        etiqueta="Fundamento"
        ayuda="En qué te basas: lista de clase, constancia, oficio…"
        value={fundamento}
        onChange={(e) => setFundamento(e.target.value)}
        maxLength={500}
      />
    </DialogoMotivo>
  )
}

/** Presencia confirmada sin hora (RF-COR-02): queda pendiente de puntualidad hasta regularizar. */
export function DialogoPresencia({ dia, abierto, alCerrar, alCompletar }: Base) {
  const [nota, setNota] = useState('')

  return (
    <DialogoMotivo
      abierto={abierto}
      titulo="Confirmar presencia sin hora"
      descripcion={`${dia.estudiante.apellidos}, ${dia.estudiante.nombres} · ${fechaLegible(dia.fecha)}. Úsala cuando constatas que el estudiante está pero no sabes a qué hora llegó. Su puntualidad quedará pendiente hasta que regularices el día.`}
      textoBoton="Confirmar presencia"
      requiereMotivo={false}
      ejecutar={(operationId) =>
        servicioCorrecciones.confirmarPresencia(operationId, {
          estudiante_id: dia.estudiante.id,
          fecha: dia.fecha,
          nota: nota.trim() || null,
        })
      }
      alCerrar={() => {
        setNota('')
        alCerrar()
      }}
      alCompletar={alCompletar}
    >
      <AreaTexto
        etiqueta="Nota (opcional)"
        value={nota}
        onChange={(e) => setNota(e.target.value)}
        maxLength={300}
      />
    </DialogoMotivo>
  )
}

/** Anular un ingreso registrado por error (N-23): también los movimientos del día, que se muestran antes (N-57). */
export function DialogoAnularIngreso({
  dia,
  ingreso,
  abierto,
  alCerrar,
  alCompletar,
}: Base & { ingreso: HechoDia }) {
  const movimientos = dependientesVigentes(dia, ingreso).map(
    (h) =>
      `${(ETIQUETA_TIPO_HECHO[h.tipo] ?? h.tipo).toLowerCase()}${h.hora_observada ? ` de las ${horaCorta(h.hora_observada)}` : ''}`,
  )
  const efecto =
    movimientos.length === 0
      ? ''
      : movimientos.length === 1
        ? ` También se anulará su ${movimientos[0]}.`
        : ` También se anularán sus ${movimientos.length} movimientos del día: ${movimientos.join(', ')}.`
  return (
    <DialogoMotivo
      abierto={abierto}
      titulo="Anular el ingreso"
      descripcion={`${dia.estudiante.apellidos}, ${dia.estudiante.nombres} · ${fechaLegible(dia.fecha)}. Solo si se registró por error (por ejemplo, el estudiante no vino). El registro no se borra: queda marcado como anulado.${efecto} El día vuelve a «sin ingreso» (o a falta, si ya se cerró).`}
      textoBoton="Anular ingreso"
      peligro
      ejecutar={(operationId, motivo) =>
        servicioCorrecciones.anularIngreso(operationId, ingreso.id, motivo)
      }
      alCerrar={alCerrar}
      alCompletar={alCompletar}
    />
  )
}
