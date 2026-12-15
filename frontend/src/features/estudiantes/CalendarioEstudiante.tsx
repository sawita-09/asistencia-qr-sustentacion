import { useState } from 'react'

import { useConsulta } from '../../hooks/useConsulta'
import { servicioEstudiantes } from '../../services/estudiantes'
import { CalendarioMes, DetalleDia } from '../familia/CalendarioMes'
import { pedirMesConsultable } from '../familia/mesConsultable'
import { moverMes, nombreMes } from '../familia/presentacion'
import { hoyIso } from '../organizacion/formato'

/**
 * Calendario de asistencia del estudiante en su ficha (N-230, RF-REP-09): qué pasó cada día
 * del mes sin abrir el reporte mensual. Lo ven el administrador, el auxiliar y el tutor; el
 * servidor decide el ámbito (al tutor, los días en otra aula le llegan sin detalle).
 */
export function CalendarioEstudiante({
  estudianteId,
  marcas,
}: {
  estudianteId: string
  /** Días de un patrón de asistencia (F18): fecha → qué patrón. */
  marcas?: Record<string, string>
}) {
  const hoy = hoyIso()
  const [mes, setMes] = useState(`${hoy.slice(0, 7)}-01`)
  const [elegido, setElegido] = useState(hoy)
  // En vacaciones el mes de hoy no es del año escolar: se muestra el último mes del año.
  const consulta = useConsulta(`estudiante-mes:${estudianteId}:${mes}`, (senal) =>
    pedirMesConsultable(mes, (m) => servicioEstudiantes.mes(estudianteId, m, senal)),
  )
  const datos = consulta.cargando ? null : (consulta.datos?.datos ?? null)
  // El mes que de verdad se muestra (puede ser anterior al pedido, en vacaciones).
  const mesVisto = (!consulta.cargando && consulta.datos?.mes) || mes
  const dia =
    datos?.dias.find((d) => d.fecha === elegido) ??
    (datos && mesVisto !== mes ? (datos.dias.at(-1) ?? null) : null)
  const puedeAtras = datos ? moverMes(mesVisto, -1) >= datos.anio.inicio.slice(0, 7) + '-01' : false
  const puedeAdelante = datos ? moverMes(mesVisto, 1) <= datos.anio.fin : false

  function cambiarMes(n: number) {
    const nuevo = moverMes(mesVisto, n)
    setMes(nuevo)
    setElegido(nuevo.slice(0, 7) === hoy.slice(0, 7) ? hoy : nuevo)
  }

  return (
    <section
      aria-label="Calendario de asistencia"
      className="flex flex-col gap-4 rounded-lg border border-borde bg-superficie p-4"
    >
      <div>
        <h2 className="text-base font-semibold text-texto">Calendario de asistencia</h2>
        <p className="text-xs text-texto-suave">
          Qué pasó cada día de {nombreMes(mesVisto).toLowerCase()}. Toca un día para ver su detalle.
        </p>
      </div>
      {consulta.error ? (
        <p className="text-sm text-texto-suave">{consulta.error}</p>
      ) : !datos ? (
        <p className="text-sm text-texto-suave">Cargando el calendario…</p>
      ) : (
        <div className="grid gap-4 md:grid-cols-[minmax(0,1fr)_minmax(0,18rem)]">
          <CalendarioMes
            mes={mesVisto}
            dias={datos.dias}
            elegido={dia?.fecha ?? elegido}
            elegir={setElegido}
            cambiarMes={cambiarMes}
            puedeAtras={puedeAtras}
            puedeAdelante={puedeAdelante}
            marcas={marcas}
          />
          {dia ? <DetalleDia dia={dia} hoy={hoy} marca={marcas?.[dia.fecha]} /> : null}
        </div>
      )}
    </section>
  )
}
