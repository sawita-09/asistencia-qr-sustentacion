import { useState } from 'react'

import { AreaTexto } from '../../components/AreaTexto'
import { servicioAlertas } from '../../services/alertas'
import { ETIQUETA_TIPO_ALERTA, type Alerta, type ConfiguracionAlertas } from '../../types/alertas'
import { DialogoMotivo } from '../organizacion/DialogoMotivo'
import { nombreSujeto } from './reglas'

type Props = { alerta: Alerta; alCerrar: () => void; alCompletar: (alerta: Alerta) => void }

/** Marcar revisada: queda quién y cuándo; la nota es opcional (N-205). */
export function DialogoRevisarAlerta({ alerta, alCerrar, alCompletar }: Props) {
  const [nota, setNota] = useState('')
  return (
    <DialogoMotivo
      abierto
      titulo="Marcar la alerta como revisada"
      descripcion={`${ETIQUETA_TIPO_ALERTA[alerta.tipo]} · ${nombreSujeto(alerta)}. Queda registrado quién la revisó y cuándo; no cambia la asistencia.`}
      textoBoton="Marcar revisada"
      requiereMotivo={false}
      ejecutar={(operationId) => servicioAlertas.revisar(operationId, alerta.id, nota.trim())}
      alCerrar={alCerrar}
      alCompletar={alCompletar}
    >
      <AreaTexto
        etiqueta="Nota (opcional)"
        ayuda="Qué se hizo o con quién se habló. Queda en la auditoría."
        value={nota}
        onChange={(e) => setNota(e.target.value)}
        maxLength={500}
      />
    </DialogoMotivo>
  )
}

/** Descartar: no corresponde revisar (por ejemplo, ya está justificado); el motivo es obligatorio. */
export function DialogoDescartarAlerta({ alerta, alCerrar, alCompletar }: Props) {
  return (
    <DialogoMotivo
      abierto
      titulo="Descartar la alerta"
      descripcion={`${ETIQUETA_TIPO_ALERTA[alerta.tipo]} · ${nombreSujeto(alerta)}. Explica por qué no corresponde (por ejemplo, la familia ya justificó o el dato está en corrección).`}
      textoBoton="Descartar"
      ejecutar={(operationId, motivo) => servicioAlertas.descartar(operationId, alerta.id, motivo)}
      alCerrar={alCerrar}
      alCompletar={alCompletar}
    />
  )
}

/** Interruptor de las alertas: solo el administrador, con motivo (N-207). */
export function DialogoConfigurarAlertas({
  activa,
  alCerrar,
  alCompletar,
}: {
  activa: boolean
  alCerrar: () => void
  alCompletar: (resultado: ConfiguracionAlertas) => void
}) {
  return (
    <DialogoMotivo
      abierto
      titulo={activa ? 'Desactivar las alertas' : 'Activar las alertas'}
      descripcion={
        activa
          ? 'El cálculo diario deja de abrir, actualizar y caducar alertas. Las abiertas quedan como están.'
          : 'El cálculo diario vuelve a evaluar a los estudiantes y las aulas.'
      }
      textoBoton={activa ? 'Desactivar' : 'Activar'}
      peligro={activa}
      ejecutar={(operationId, motivo) => servicioAlertas.configurar(operationId, !activa, motivo)}
      alCerrar={alCerrar}
      alCompletar={alCompletar}
    />
  )
}
