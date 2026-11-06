import { X } from 'lucide-react'
import { useState } from 'react'

import { Boton } from '../../components/Boton'
import { Campo } from '../../components/Campo'
import { Selector } from '../../components/Selector'
import { useConsulta } from '../../hooks/useConsulta'
import { plural } from '../../lib/plural'
import { servicioEstudiantes } from '../../services/estudiantes'
import { servicioMovimientos } from '../../services/movimientos'
import type { Permanencia } from '../../types/movimientos'
import { useAulas } from '../estudiantes/useAulas'
import { DialogoMotivo } from '../organizacion/DialogoMotivo'
import { fechaLegible, horaCorta, hoyIso } from '../organizacion/formato'
import { useAnioElegido } from '../organizacion/useAnioElegido'

type Base = { abierto: boolean; alCerrar: () => void; alCompletar: (texto: string) => void }

type Elegido = { id: string; nombre: string; aula: string }

/**
 * Nueva permanencia autorizada (RF-SAL-06): uno o varios estudiantes de una o
 * más aulas (N-64), de hoy en adelante y hasta 31 días con una hora límite
 * (N-62, N-63), con la actividad, quién autoriza y el responsable (N-68).
 */
export function DialogoNuevaPermanencia({ abierto, alCerrar, alCompletar }: Base) {
  const anio = useAnioElegido()
  const aulas = useAulas(anio.elegido?.id ?? null)
  const [aulaId, setAulaId] = useState('')
  const [elegidos, setElegidos] = useState<Elegido[]>([])
  const [desde, setDesde] = useState(hoyIso())
  const [hasta, setHasta] = useState('')
  const [horaLimite, setHoraLimite] = useState('')
  const [autoriza, setAutoriza] = useState('')
  const [responsable, setResponsable] = useState('')
  const [cuentaId, setCuentaId] = useState('')
  const responsables = useConsulta('responsables', (senal) =>
    servicioMovimientos.responsables(senal),
  )
  const delAula = useConsulta(`permanencia-aula:${aulaId}|${desde}`, (senal) =>
    aulaId
      ? servicioEstudiantes.buscar(
          { aula_id: aulaId, fecha: desde, limite: 100, desplazamiento: 0 },
          senal,
        )
      : Promise.resolve(null),
  )
  const aula = aulas.find((a) => a.id === aulaId)
  const filas = delAula.datos?.filas ?? []
  const elegidosIds = new Set(elegidos.map((e) => e.id))

  function alternar(id: string, nombre: string) {
    setElegidos((previos) =>
      previos.some((e) => e.id === id)
        ? previos.filter((e) => e.id !== id)
        : [...previos, { id, nombre, aula: aula?.nombre ?? '' }],
    )
  }

  function todoElAula() {
    setElegidos((previos) => [
      ...previos,
      ...filas
        .filter((f) => !previos.some((e) => e.id === f.id))
        .map((f) => ({
          id: f.id,
          nombre: `${f.apellidos}, ${f.nombres}`,
          aula: aula?.nombre ?? '',
        })),
    ])
  }

  function cerrar() {
    setAulaId('')
    setElegidos([])
    setDesde(hoyIso())
    setHasta('')
    setHoraLimite('')
    setAutoriza('')
    setResponsable('')
    setCuentaId('')
    alCerrar()
  }

  return (
    <DialogoMotivo
      abierto={abierto}
      titulo="Nueva permanencia autorizada"
      descripcion="Estudiantes que se quedan después de la hora de salida (taller, ensayo, deporte). Su salida se registra sin motivo y no cuentan como pendientes hasta la hora límite."
      textoBoton="Registrar permanencia"
      etiquetaMotivo="Actividad"
      validar={() => {
        if (elegidos.length === 0) return 'Elige al menos un estudiante.'
        if (!desde || !horaLimite) return 'Indica la fecha y la hora límite.'
        if (autoriza.trim().length < 3) return 'Indica quién autoriza (al menos 3 caracteres).'
        if (responsable.trim().length < 3) return 'Indica el responsable (al menos 3 caracteres).'
        return null
      }}
      ejecutar={(operationId, motivo) =>
        servicioMovimientos.crearPermanencia(operationId, {
          estudiantes: elegidos.map((e) => e.id),
          desde,
          hasta: hasta || null,
          hora_limite: horaLimite,
          motivo,
          autoriza: autoriza.trim(),
          responsable: responsable.trim(),
          responsable_cuenta_id: cuentaId || null,
        })
      }
      alCerrar={cerrar}
      alCompletar={(p) =>
        alCompletar(
          `Permanencia registrada para ${plural(p.estudiantes.length, 'estudiante', 'estudiantes')} hasta las ${horaCorta(p.hora_limite)}.`,
        )
      }
    >
      <fieldset className="flex flex-col gap-2">
        <legend className="text-sm font-medium text-texto">Estudiantes</legend>
        <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
          <Selector
            etiqueta="Aula"
            value={aulaId}
            onChange={(e) => setAulaId(e.target.value)}
            className="sm:w-48"
          >
            <option value="">Elige un aula</option>
            {aulas.map((a) => (
              <option key={a.id} value={a.id}>
                {a.nombre}
              </option>
            ))}
          </Selector>
          {filas.length > 0 ? (
            <Boton variante="secundario" onClick={todoElAula}>
              Todo el aula
            </Boton>
          ) : null}
        </div>
        {aulaId && delAula.datos && filas.length === 0 ? (
          <p className="text-xs text-texto-suave">El aula no tiene estudiantes en esa fecha.</p>
        ) : null}
        {filas.length > 0 ? (
          <ul className="max-h-40 overflow-y-auto rounded border border-borde p-2 text-sm">
            {filas.map((f) => (
              <li key={f.id}>
                <label className="flex items-center gap-2 py-0.5">
                  <input
                    type="checkbox"
                    checked={elegidosIds.has(f.id)}
                    onChange={() => alternar(f.id, `${f.apellidos}, ${f.nombres}`)}
                    className="accent-primario"
                  />
                  {f.apellidos}, {f.nombres}
                </label>
              </li>
            ))}
          </ul>
        ) : null}
        {elegidos.length > 0 ? (
          <ul aria-label="Estudiantes elegidos" className="flex flex-wrap gap-1">
            {elegidos.map((e) => (
              <li
                key={e.id}
                className="inline-flex items-center gap-1 rounded bg-primario-suave px-2 py-0.5 text-xs text-texto"
              >
                {e.nombre} · {e.aula}
                <button
                  type="button"
                  onClick={() => alternar(e.id, e.nombre)}
                  aria-label={`Quitar a ${e.nombre}`}
                  className="rounded hover:text-peligro"
                >
                  <X className="size-3" aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
        ) : null}
      </fieldset>
      <div className="grid gap-4 sm:grid-cols-3">
        <Campo
          etiqueta="Desde"
          type="date"
          min={hoyIso()}
          value={desde}
          onChange={(e) => setDesde(e.target.value)}
        />
        <Campo
          etiqueta="Hasta (opcional)"
          type="date"
          min={desde}
          value={hasta}
          onChange={(e) => setHasta(e.target.value)}
          ayuda="Vacío = un solo día. Máximo 31 días."
        />
        <Campo
          etiqueta="Hora límite"
          type="time"
          value={horaLimite}
          onChange={(e) => setHoraLimite(e.target.value)}
        />
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <Campo
          etiqueta="Quién autoriza"
          value={autoriza}
          onChange={(e) => setAutoriza(e.target.value)}
          maxLength={150}
        />
        <Campo
          etiqueta="Responsable de la actividad"
          value={responsable}
          onChange={(e) => setResponsable(e.target.value)}
          maxLength={150}
        />
      </div>
      <Selector
        etiqueta="Cuenta del responsable (opcional)"
        value={cuentaId}
        onChange={(e) => {
          setCuentaId(e.target.value)
          const persona = (responsables.datos ?? []).find((r) => r.id === e.target.value)
          if (persona && !responsable.trim()) setResponsable(persona.nombre)
        }}
      >
        <option value="">Sin cuenta</option>
        {(responsables.datos ?? []).map((r) => (
          <option key={r.id} value={r.id}>
            {r.nombre}
          </option>
        ))}
      </Selector>
    </DialogoMotivo>
  )
}

/** Anula toda la permanencia, con motivo; las salidas registradas no cambian (N-67). */
export function DialogoAnularPermanencia({
  permanencia,
  abierto,
  alCerrar,
  alCompletar,
}: Base & { permanencia: Permanencia }) {
  return (
    <DialogoMotivo
      abierto={abierto}
      titulo="Anular la permanencia"
      descripcion={`${permanencia.motivo} · ${fechaLegible(permanencia.desde)}${permanencia.hasta !== permanencia.desde ? ` al ${fechaLegible(permanencia.hasta)}` : ''}. Deja de cubrir a sus estudiantes; las salidas ya registradas no cambian.`}
      textoBoton="Anular"
      peligro
      ejecutar={(operationId, motivo) =>
        servicioMovimientos.anularPermanencia(operationId, permanencia.id, motivo)
      }
      alCerrar={alCerrar}
      alCompletar={() => alCompletar('Permanencia anulada.')}
    />
  )
}

/** Quita a un estudiante de la permanencia, con motivo (N-67). */
export function DialogoQuitarDePermanencia({
  permanencia,
  estudiante,
  abierto,
  alCerrar,
  alCompletar,
}: Base & { permanencia: Permanencia; estudiante: { estudiante_id: string; nombre: string } }) {
  return (
    <DialogoMotivo
      abierto={abierto}
      titulo="Quitar de la permanencia"
      descripcion={`${estudiante.nombre} deja de estar cubierto por «${permanencia.motivo}». Su salida se registrará con las reglas normales.`}
      textoBoton="Quitar"
      peligro
      ejecutar={(operationId, motivo) =>
        servicioMovimientos.quitarDePermanencia(operationId, permanencia.id, {
          estudiante_id: estudiante.estudiante_id,
          motivo,
        })
      }
      alCerrar={alCerrar}
      alCompletar={() => alCompletar(`${estudiante.nombre} ya no está en la permanencia.`)}
    />
  )
}
