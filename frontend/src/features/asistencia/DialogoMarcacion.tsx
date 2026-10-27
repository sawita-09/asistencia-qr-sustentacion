import { useState, type FormEvent } from 'react'

import { Aviso } from '../../components/Aviso'
import { Boton } from '../../components/Boton'
import { Campo } from '../../components/Campo'
import { Dialogo } from '../../components/Dialogo'
import { EstadoComandoAviso } from '../../components/EstadoComandoAviso'
import { Selector } from '../../components/Selector'
import { useComando } from '../../hooks/useComando'
import { useConsulta } from '../../hooks/useConsulta'
import { servicioAsistencia } from '../../services/asistencia'
import type { Clasificacion, FilaRelacion, ResultadoAsistencia } from '../../types/asistencia'
import { fechaLegible, hoyIso } from '../organizacion/formato'
import { horaActualLima, type ModoManual } from './listaManual'

type Props = {
  fila: FilaRelacion
  modo: ModoManual
  fecha: string
  /** Mensaje del servidor que llevó a abrir el diálogo (p. ej. «indica el motivo»). */
  aviso?: string | null
  alCerrar: () => void
  alCompletar: (resultado: ResultadoAsistencia) => void
  /** Atajo discreto a «Registrar justificación» con el estudiante y la fecha (N-178). */
  alJustificar?: () => void
}

/**
 * «Más…» del registro manual: lo mismo que el botón rápido, con motivo, nota y
 * la hora real anotada (solo para cargar registros en papel; vacía = desconocida).
 */
export function DialogoMarcacion({
  fila,
  modo,
  fecha,
  aviso,
  alCerrar,
  alCompletar,
  alJustificar,
}: Props) {
  const [clasificacion, setClasificacion] = useState<Clasificacion | ''>('')
  const [hora, setHora] = useState('')
  const [motivoCodigo, setMotivoCodigo] = useState('')
  const [nota, setNota] = useState('')
  const [motivoSalida, setMotivoSalida] = useState('')
  const [error, setError] = useState<string | null>(null)
  const motivos = useConsulta('motivos-manuales', (senal) => servicioAsistencia.motivos(senal))
  const comando = useComando((operationId: string) =>
    modo === 'INGRESO'
      ? servicioAsistencia.ingresoManual(operationId, {
          estudiante_id: fila.estudiante_id,
          fecha,
          clasificacion: clasificacion as Clasificacion,
          hora_observada: hora || null,
          motivo_codigo: motivoCodigo || null,
          nota: nota.trim() || null,
        })
      : servicioAsistencia.salidaManual(operationId, {
          estudiante_id: fila.estudiante_id,
          fecha,
          // Hoy, sin hora anotada: la de este momento (quien registra la está viendo salir).
          hora_observada: hora || (fecha === hoyIso() ? horaActualLima() : null),
          motivo: motivoSalida.trim() || null,
        }),
  )

  function cerrar() {
    if (comando.ocupado) return
    alCerrar()
  }

  async function enviar(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault()
    if (modo === 'INGRESO' && !clasificacion) {
      setError('Elige la clasificación: puntual o tardanza.')
      return
    }
    setError(null)
    const resultado = await comando.enviar(null)
    if (resultado) {
      alCompletar(resultado)
      alCerrar()
    }
  }

  return (
    <Dialogo
      abierto
      titulo={modo === 'INGRESO' ? 'Registrar ingreso' : 'Registrar salida'}
      descripcion={`${fila.apellidos}, ${fila.nombres} · ${fila.aula} · ${fechaLegible(fecha)}`}
      alCerrar={cerrar}
      bloqueado={comando.ocupado}
    >
      <form onSubmit={enviar} className="flex flex-col gap-4" noValidate>
        {aviso ? <Aviso tipo="aviso">{aviso}</Aviso> : null}
        <EstadoComandoAviso estado={comando.estado} />
        {error ? <Aviso tipo="error">{error}</Aviso> : null}
        {modo === 'INGRESO' ? (
          <>
            <fieldset className="flex flex-col gap-2">
              <legend className="text-sm font-medium text-texto">Clasificación</legend>
              <div className="flex flex-wrap gap-2">
                {(['PUNTUAL', 'TARDANZA'] as const).map((c) => (
                  <label
                    key={c}
                    className={`flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 text-sm ${
                      clasificacion === c ? 'border-primario bg-primario-suave' : 'border-borde'
                    }`}
                  >
                    <input
                      type="radio"
                      name="clasificacion-mas"
                      value={c}
                      checked={clasificacion === c}
                      onChange={() => setClasificacion(c)}
                      className="accent-primario"
                    />
                    {c === 'PUNTUAL' ? 'Puntual' : 'Tardanza'}
                  </label>
                ))}
              </div>
            </fieldset>
            <div className="grid gap-4 sm:grid-cols-2">
              <Selector
                etiqueta="Motivo (opcional)"
                value={motivoCodigo}
                onChange={(e) => setMotivoCodigo(e.target.value)}
              >
                <option value="">Sin motivo</option>
                {(motivos.datos ?? []).map((m) => (
                  <option key={m.codigo} value={m.codigo}>
                    {m.nombre}
                  </option>
                ))}
              </Selector>
              <Campo
                etiqueta="Nota (opcional)"
                value={nota}
                onChange={(e) => setNota(e.target.value)}
                maxLength={300}
              />
            </div>
          </>
        ) : (
          <Campo
            etiqueta="Motivo"
            value={motivoSalida}
            onChange={(e) => setMotivoSalida(e.target.value)}
            ayuda="Obligatorio si la salida es fuera del horario de salida."
            maxLength={500}
          />
        )}
        <Campo
          etiqueta="Hora anotada (solo para registros en papel)"
          type="time"
          value={hora}
          onChange={(e) => setHora(e.target.value)}
          ayuda="Déjala vacía si registras ahora: la hora en que guardas queda registrada sola."
        />
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Boton variante="secundario" onClick={cerrar} disabled={comando.ocupado}>
            Cancelar
          </Boton>
          <Boton type="submit" cargando={comando.ocupado}>
            {comando.pendiente ? 'Reintentar' : 'Guardar'}
          </Boton>
        </div>
        {alJustificar && modo === 'INGRESO' ? (
          <p className="border-t border-borde pt-3 text-sm text-texto-suave">
            ¿Trajo una justificación ya aprobada?{' '}
            <Boton
              variante="texto"
              className="min-h-0 px-0"
              onClick={alJustificar}
              disabled={comando.ocupado}
            >
              Registrar una justificación…
            </Boton>
          </p>
        ) : null}
      </form>
    </Dialogo>
  )
}
