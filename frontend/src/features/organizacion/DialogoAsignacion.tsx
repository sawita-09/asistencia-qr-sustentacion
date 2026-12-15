import { useState } from 'react'

import { Campo } from '../../components/Campo'
import { Selector } from '../../components/Selector'
import { useConsulta } from '../../hooks/useConsulta'
import { servicioOrganizacion } from '../../services/organizacion'
import type { Personal } from '../../types/acceso'
import {
  ETIQUETA_TIPO_ASIGNACION,
  type Anio,
  type AsignacionDocente,
  type Aula,
  type TipoAsignacionDocente,
} from '../../types/organizacion'
import { DialogoMotivo } from './DialogoMotivo'
import { fechaLegible } from './formato'

/**
 * Nueva asignación docente con varias aulas (N-177): mismo tipo y fechas para
 * todas, y se guardan todas o ninguna (lo garantiza el servidor). Las aulas que
 * el docente ya tiene de ese tipo en esas fechas aparecen deshabilitadas.
 * Con `docente`, el docente ya está elegido (desde su ficha).
 */
export function DialogoNuevaAsignacion({
  abierto,
  anio,
  aulas,
  docentes = [],
  docente,
  alCerrar,
  alCompletar,
}: {
  abierto: boolean
  anio: Anio
  /** Solo aulas activas. */
  aulas: Aula[]
  docentes?: Personal[]
  docente?: Pick<Personal, 'id' | 'nombres' | 'apellidos'>
  alCerrar: () => void
  alCompletar: (asignaciones: AsignacionDocente[]) => void
}) {
  const [elegidoId, setElegidoId] = useState('')
  const cuentaId = docente?.id ?? elegidoId
  const [tipo, setTipo] = useState<TipoAsignacionDocente>('CURSO')
  const [inicio, setInicio] = useState('')
  const [fin, setFin] = useState('')
  const [elegidas, setElegidas] = useState<ReadonlySet<string>>(new Set())

  // Lo que el docente ya tiene en el año, para marcar «ya asignada».
  const existentes = useConsulta(
    `asignaciones-docente:${anio.id}:${cuentaId}:${abierto}`,
    (senal) =>
      abierto && cuentaId
        ? servicioOrganizacion.listarAsignacionesDocentes(anio.id, { cuenta_id: cuentaId }, senal)
        : Promise.resolve([]),
  )
  const desde = inicio || anio.inicio
  const hasta = fin || anio.fin
  const yaAsignadas = new Set(
    (existentes.datos ?? [])
      .filter((a) => a.tipo === tipo && a.inicio <= hasta && a.fin >= desde)
      .map((a) => a.aula.id),
  )
  const aulasElegidas = aulas.filter((a) => elegidas.has(a.id) && !yaAsignadas.has(a.id))
  const grados = [...new Set(aulas.map((a) => a.grado))].sort((a, b) => a - b)

  function alternar(id: string) {
    setElegidas((previas) => {
      const nuevas = new Set(previas)
      if (nuevas.has(id)) nuevas.delete(id)
      else nuevas.add(id)
      return nuevas
    })
  }

  function cerrar() {
    setElegidoId('')
    setTipo('CURSO')
    setInicio('')
    setFin('')
    setElegidas(new Set())
    alCerrar()
  }

  return (
    <DialogoMotivo
      abierto={abierto}
      titulo={
        docente
          ? `Nueva asignación de ${docente.nombres} ${docente.apellidos} (${anio.anio})`
          : `Nueva asignación docente (${anio.anio})`
      }
      descripcion="Elige una o varias aulas: se guardan todas o ninguna, con el mismo tipo y las mismas fechas. Sin fechas, la asignación cubre todo el año escolar."
      textoBoton="Asignar"
      requiereMotivo={false}
      validar={() =>
        !cuentaId
          ? 'Elige el docente.'
          : aulasElegidas.length === 0
            ? 'Elige al menos un aula.'
            : inicio && fin && inicio > fin
              ? 'La fecha de inicio debe ser anterior o igual a la de fin.'
              : null
      }
      ejecutar={(operationId) =>
        servicioOrganizacion
          .crearAsignacionesDocentes(operationId, {
            cuenta_id: cuentaId,
            aula_ids: aulasElegidas.map((a) => a.id),
            tipo,
            inicio: inicio || null,
            fin: fin || null,
          })
          .then((r) => r.asignaciones)
      }
      alCerrar={cerrar}
      alCompletar={alCompletar}
    >
      {docente ? null : (
        <Selector
          etiqueta="Docente"
          value={elegidoId}
          onChange={(e) => setElegidoId(e.target.value)}
          ayuda={
            docentes.length === 0
              ? 'No hay personal activo con el rol Docente. Asígnalo en Personal.'
              : undefined
          }
        >
          <option value="">Elige un docente</option>
          {docentes.map((d) => (
            <option key={d.id} value={d.id}>
              {d.apellidos}, {d.nombres}
            </option>
          ))}
        </Selector>
      )}
      <div className="grid gap-4 sm:grid-cols-3">
        <Selector
          etiqueta="Tipo"
          value={tipo}
          onChange={(e) => setTipo(e.target.value as TipoAsignacionDocente)}
        >
          <option value="CURSO">{ETIQUETA_TIPO_ASIGNACION.CURSO}</option>
          <option value="TUTORIA">{ETIQUETA_TIPO_ASIGNACION.TUTORIA}</option>
        </Selector>
        <Campo
          etiqueta="Desde (opcional)"
          type="date"
          min={anio.inicio}
          max={anio.fin}
          value={inicio}
          onChange={(e) => setInicio(e.target.value)}
        />
        <Campo
          etiqueta="Hasta (opcional)"
          type="date"
          min={anio.inicio}
          max={anio.fin}
          value={fin}
          onChange={(e) => setFin(e.target.value)}
        />
      </div>
      <div className="flex flex-col gap-3">
        <p className="text-sm font-medium text-texto">
          Aulas{aulasElegidas.length > 0 ? ` (${aulasElegidas.length} elegidas)` : ''}
        </p>
        {aulas.length === 0 ? (
          <p className="text-sm text-texto-suave">El año no tiene aulas activas.</p>
        ) : null}
        {grados.map((grado) => (
          <fieldset key={grado} className="rounded-lg border border-borde p-3">
            <legend className="px-1 text-xs font-medium text-texto-suave">{grado}.º grado</legend>
            <div className="flex flex-wrap gap-x-4 gap-y-2">
              {aulas
                .filter((a) => a.grado === grado)
                .map((a) => {
                  const asignada = yaAsignadas.has(a.id)
                  return (
                    <label
                      key={a.id}
                      className={`inline-flex min-h-11 items-center gap-2 text-sm ${
                        asignada ? 'text-texto-suave' : 'text-texto'
                      }`}
                    >
                      <input
                        type="checkbox"
                        className="size-4"
                        checked={elegidas.has(a.id) && !asignada}
                        disabled={asignada}
                        onChange={() => alternar(a.id)}
                      />
                      {a.nombre}
                      {asignada ? ' (ya asignada)' : ''}
                    </label>
                  )
                })}
            </div>
          </fieldset>
        ))}
      </div>
    </DialogoMotivo>
  )
}

export function DialogoTerminar({
  asignacion,
  alCerrar,
  alCompletar,
}: {
  asignacion: AsignacionDocente | null
  alCerrar: () => void
  alCompletar: (a: AsignacionDocente) => void
}) {
  const [fin, setFin] = useState('')
  return (
    <DialogoMotivo
      abierto={asignacion !== null}
      titulo={
        asignacion
          ? `Terminar la asignación de ${asignacion.cuenta.nombres} ${asignacion.cuenta.apellidos}`
          : ''
      }
      descripcion={
        asignacion
          ? `${asignacion.aula.nombre} · ${ETIQUETA_TIPO_ASIGNACION[asignacion.tipo]} · hasta ahora ${fechaLegible(asignacion.fin)}`
          : undefined
      }
      textoBoton="Terminar asignación"
      peligro
      validar={() => (!fin ? 'Indica el último día de la asignación.' : null)}
      ejecutar={(operationId, motivo) =>
        servicioOrganizacion.terminarAsignacionDocente(operationId, asignacion?.id ?? '', {
          fin,
          motivo,
        })
      }
      alCerrar={() => {
        setFin('')
        alCerrar()
      }}
      alCompletar={alCompletar}
    >
      <Campo
        etiqueta="Último día"
        type="date"
        min={asignacion?.inicio}
        max={asignacion?.fin}
        value={fin}
        onChange={(e) => setFin(e.target.value)}
      />
    </DialogoMotivo>
  )
}

/**
 * Hallazgo 9: anular una asignación registrada por error. Solo si todavía no empezó, o si
 * empezó hoy y el docente no registró nada en esa aula (lo decide el servidor). Se elimina y
 * queda en la auditoría con el motivo.
 */
export function DialogoAnular({
  asignacion,
  alCerrar,
  alCompletar,
}: {
  asignacion: AsignacionDocente | null
  alCerrar: () => void
  alCompletar: (a: AsignacionDocente) => void
}) {
  return (
    <DialogoMotivo
      abierto={asignacion !== null}
      titulo={
        asignacion
          ? `Anular la asignación de ${asignacion.cuenta.nombres} ${asignacion.cuenta.apellidos}`
          : ''
      }
      descripcion={
        asignacion
          ? `${asignacion.aula.nombre} · ${ETIQUETA_TIPO_ASIGNACION[asignacion.tipo]} · desde ${fechaLegible(asignacion.inicio)}. Úsalo si se registró por error: la asignación se borra (queda anotada en la auditoría). Si ya empezó y el docente trabajó en el aula, usa «Terminar antes».`
          : undefined
      }
      textoBoton="Anular asignación"
      peligro
      ejecutar={(operationId, motivo) =>
        servicioOrganizacion.anularAsignacionDocente(operationId, asignacion?.id ?? '', { motivo })
      }
      alCerrar={alCerrar}
      alCompletar={alCompletar}
    />
  )
}
