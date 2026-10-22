import { useState } from 'react'

import { Campo } from '../../components/Campo'
import { servicioMovimientos } from '../../services/movimientos'
import type { ResultadoAsistencia } from '../../types/asistencia'
import type { DiaEstudiante, HechoDia } from '../../types/correcciones'
import { ETIQUETA_TIPO_HECHO } from '../../types/correcciones'
import { DialogoMotivo } from '../organizacion/DialogoMotivo'
import { fechaLegible, horaCorta, hoyIso } from '../organizacion/formato'

/** A quién y en qué fecha se registra el movimiento. */
export type Destino = { estudianteId: string; nombre: string; fecha: string }

type Base = {
  destino: Destino
  abierto: boolean
  alCerrar: () => void
  alCompletar: (texto: string) => void
}

export type TipoSalidaAutorizada = 'TEMPORAL' | 'ANTICIPADA' | 'REINGRESO'

const TEXTOS: Record<
  TipoSalidaAutorizada,
  { titulo: string; boton: string; explicacion: string; hecho: string }
> = {
  TEMPORAL: {
    titulo: 'Salida temporal',
    boton: 'Registrar salida temporal',
    explicacion: 'Sale y vuelve el mismo día: registra su retorno cuando regrese (RF-SAL-02).',
    hecho: 'Salida temporal registrada.',
  },
  ANTICIPADA: {
    titulo: 'Salida anticipada',
    boton: 'Registrar salida anticipada',
    explicacion: 'Se retira antes de la hora de salida y no vuelve (RF-SAL-01).',
    hecho: 'Salida anticipada registrada.',
  },
  REINGRESO: {
    titulo: 'Reingreso excepcional',
    boton: 'Registrar reingreso',
    explicacion:
      'Vuelve después de una salida definitiva. No crea otro ingreso ni cambia su clasificación (RF-SAL-05).',
    hecho: 'Reingreso registrado.',
  },
}

/** Ayuda de la hora real: hoy puede quedar vacía; en una fecha pasada es obligatoria (N-55). */
function ayudaHora(fecha: string): string {
  return fecha === hoyIso()
    ? 'Vacía = ahora (la hora del servidor). Escríbela solo si ocurrió antes.'
    : 'Obligatoria: en una fecha pasada no se usa la hora actual.'
}

function validarHora(fecha: string, hora: string): string | null {
  return fecha !== hoyIso() && !hora ? 'Indica la hora real: es una fecha pasada.' : null
}

/** Salida temporal, salida anticipada o reingreso: motivo y quién autoriza (N-48). */
export function DialogoSalidaAutorizada({
  tipo,
  destino,
  abierto,
  alCerrar,
  alCompletar,
}: Base & { tipo: TipoSalidaAutorizada }) {
  const [autoriza, setAutoriza] = useState('')
  const [prevista, setPrevista] = useState('')
  const [hora, setHora] = useState('')
  const textos = TEXTOS[tipo]

  function cerrar() {
    setAutoriza('')
    setPrevista('')
    setHora('')
    alCerrar()
  }

  function ejecutar(operationId: string, motivo: string): Promise<ResultadoAsistencia> {
    const datos = {
      estudiante_id: destino.estudianteId,
      fecha: destino.fecha,
      motivo,
      autoriza: autoriza.trim(),
      hora_observada: hora || null,
    }
    if (tipo === 'TEMPORAL') {
      return servicioMovimientos.salidaTemporal(operationId, {
        ...datos,
        hora_prevista_retorno: prevista,
      })
    }
    return tipo === 'ANTICIPADA'
      ? servicioMovimientos.salidaAnticipada(operationId, datos)
      : servicioMovimientos.reingreso(operationId, datos)
  }

  return (
    <DialogoMotivo
      abierto={abierto}
      titulo={textos.titulo}
      descripcion={`${destino.nombre} · ${fechaLegible(destino.fecha)}. ${textos.explicacion}`}
      textoBoton={textos.boton}
      validar={() => {
        if (autoriza.trim().length < 3) return 'Indica quién autoriza (al menos 3 caracteres).'
        if (tipo === 'TEMPORAL' && !prevista) return 'Indica la hora prevista de retorno.'
        return validarHora(destino.fecha, hora)
      }}
      ejecutar={ejecutar}
      alCerrar={cerrar}
      alCompletar={() => alCompletar(textos.hecho)}
    >
      <Campo
        etiqueta="Quién autoriza"
        value={autoriza}
        onChange={(e) => setAutoriza(e.target.value)}
        ayuda="Nombre o cargo, por ejemplo «Subdirectora» o «Madre, con DNI»."
        maxLength={150}
        required
      />
      <div className="grid gap-4 sm:grid-cols-2">
        {tipo === 'TEMPORAL' ? (
          <Campo
            etiqueta="Hora prevista de retorno"
            type="time"
            value={prevista}
            onChange={(e) => setPrevista(e.target.value)}
            required
          />
        ) : null}
        <Campo
          etiqueta={tipo === 'REINGRESO' ? 'Hora real del reingreso' : 'Hora real de la salida'}
          type="time"
          value={hora}
          onChange={(e) => setHora(e.target.value)}
          ayuda={ayudaHora(destino.fecha)}
        />
      </div>
    </DialogoMotivo>
  )
}

/** Retorno de una salida temporal: sin motivo; la nota es opcional (RF-SAL-03). */
export function DialogoRetorno({
  destino,
  prevista,
  abierto,
  alCerrar,
  alCompletar,
}: Base & { prevista: string | null }) {
  const [hora, setHora] = useState('')
  const [nota, setNota] = useState('')

  function cerrar() {
    setHora('')
    setNota('')
    alCerrar()
  }

  return (
    <DialogoMotivo
      abierto={abierto}
      titulo="Registrar retorno"
      descripcion={`${destino.nombre} · ${fechaLegible(destino.fecha)}.${prevista ? ` Debía volver a las ${horaCorta(prevista)}.` : ''} El retorno no cambia la clasificación de su ingreso.`}
      textoBoton="Registrar retorno"
      requiereMotivo={false}
      validar={() => validarHora(destino.fecha, hora)}
      ejecutar={(operationId) =>
        servicioMovimientos.retorno(operationId, {
          estudiante_id: destino.estudianteId,
          fecha: destino.fecha,
          hora_observada: hora || null,
          nota: nota.trim() || null,
        })
      }
      alCerrar={cerrar}
      alCompletar={(resultado) => {
        const retraso = resultado.hecho?.minutos_retraso ?? 0
        alCompletar(
          retraso > 0 ? `Retorno registrado con ${retraso} min de retraso.` : 'Retorno registrado.',
        )
      }}
    >
      <Campo
        etiqueta="Hora real del retorno"
        type="time"
        value={hora}
        onChange={(e) => setHora(e.target.value)}
        ayuda={ayudaHora(destino.fecha)}
      />
      <Campo
        etiqueta="Nota (opcional)"
        value={nota}
        onChange={(e) => setNota(e.target.value)}
        ayuda="En un mes ya cerrado hace de motivo y es obligatoria."
        maxLength={300}
      />
    </DialogoMotivo>
  )
}

/** Convierte una salida temporal sin retorno (o una manual de C1) en anticipada (RF-SAL-04, N-50). */
export function DialogoConvertir({
  destino,
  salida,
  abierto,
  alCerrar,
  alCompletar,
}: Base & { salida: Pick<HechoDia, 'id' | 'tipo' | 'hora_observada'> }) {
  const [autoriza, setAutoriza] = useState('')

  function cerrar() {
    setAutoriza('')
    alCerrar()
  }

  return (
    <DialogoMotivo
      abierto={abierto}
      titulo="Convertir en salida definitiva"
      descripcion={`${destino.nombre} · ${fechaLegible(destino.fecha)}. La ${(ETIQUETA_TIPO_HECHO[salida.tipo] ?? salida.tipo).toLowerCase()}${salida.hora_observada ? ` de las ${horaCorta(salida.hora_observada)}` : ''} pasa a ser una salida anticipada; el registro original se conserva.`}
      textoBoton="Convertir"
      validar={() =>
        autoriza.trim().length < 3 ? 'Indica quién autoriza (al menos 3 caracteres).' : null
      }
      ejecutar={(operationId, motivo) =>
        servicioMovimientos.convertir(operationId, {
          hecho_id: salida.id,
          motivo,
          autoriza: autoriza.trim(),
        })
      }
      alCerrar={cerrar}
      alCompletar={() => alCompletar('La salida quedó como definitiva (anticipada).')}
    >
      <Campo
        etiqueta="Quién autoriza"
        value={autoriza}
        onChange={(e) => setAutoriza(e.target.value)}
        maxLength={150}
        required
      />
    </DialogoMotivo>
  )
}

/** Anula el último movimiento del día, con motivo; nada se borra (N-57). */
export function DialogoAnularMovimiento({
  dia,
  movimiento,
  abierto,
  alCerrar,
  alCompletar,
}: Omit<Base, 'destino'> & { dia: DiaEstudiante; movimiento: HechoDia }) {
  const etiqueta = ETIQUETA_TIPO_HECHO[movimiento.tipo] ?? movimiento.tipo
  return (
    <DialogoMotivo
      abierto={abierto}
      titulo="Anular el último movimiento"
      descripcion={`${dia.estudiante.apellidos}, ${dia.estudiante.nombres} · ${fechaLegible(dia.fecha)}. Se anulará este registro: ${etiqueta}${movimiento.hora_observada ? ` de las ${horaCorta(movimiento.hora_observada)}` : ''}. Solo si se registró por error: no se borra, queda marcado como anulado y el estudiante vuelve al estado anterior.`}
      textoBoton="Anular"
      peligro
      ejecutar={(operationId, motivo) =>
        servicioMovimientos.anular(operationId, { hecho_id: movimiento.id, motivo })
      }
      alCerrar={alCerrar}
      alCompletar={() => alCompletar('Movimiento anulado.')}
    />
  )
}
