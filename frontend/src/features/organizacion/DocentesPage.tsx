import { UserRoundPlus } from 'lucide-react'
import { useState } from 'react'

import { Aviso } from '../../components/Aviso'
import { Boton } from '../../components/Boton'
import { Campo } from '../../components/Campo'
import { Cargando } from '../../components/Cargando'
import { Insignia } from '../../components/Insignia'
import { Selector } from '../../components/Selector'
import { useConsulta } from '../../hooks/useConsulta'
import { servicioOrganizacion } from '../../services/organizacion'
import { servicioPersonal } from '../../services/personal'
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
import { SelectorAnio } from './SelectorAnio'
import { useAnioElegido } from './useAnioElegido'

/** Asignaciones docentes CURSO y TUTORIA (RF-ACC-03). Solo ADMIN: el servidor lo exige. */
export function DocentesPage() {
  const anios = useAnioElegido()
  const elegido = anios.elegido
  const [aulaId, setAulaId] = useState('')
  const [dialogo, setDialogo] = useState<'nueva' | AsignacionDocente | null>(null)
  const [exito, setExito] = useState<string | null>(null)

  const aulas = useConsulta(`aulas:${elegido?.id ?? ''}`, (senal) =>
    elegido ? servicioOrganizacion.listarAulas(elegido.id, senal) : Promise.resolve([]),
  )
  const asignaciones = useConsulta(`asignaciones:${elegido?.id ?? ''}:${aulaId}`, (senal) =>
    elegido
      ? servicioOrganizacion.listarAsignacionesDocentes(
          elegido.id,
          aulaId ? { aula_id: aulaId } : {},
          senal,
        )
      : Promise.resolve([]),
  )
  // Docentes activos: personal con el rol DOCENTE (la lista cabe en una página).
  const docentes = useConsulta('docentes', async (senal) => {
    const pagina = await servicioPersonal.listar(
      { estado: 'ACTIVA', limite: 100, desplazamiento: 0 },
      senal,
    )
    return pagina.filas.filter((p) => p.roles.includes('DOCENTE'))
  })

  function completado(mensaje: string) {
    setExito(mensaje)
    asignaciones.recargar()
  }

  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold text-texto">Asignaciones docentes</h1>
          <p className="mt-1 text-sm text-texto-suave">
            Qué aulas atiende cada docente (curso) y de cuáles es tutor o tutora. La tutoría no es
            un rol: es un tipo de asignación.
          </p>
        </div>
        <Boton
          onClick={() => setDialogo('nueva')}
          disabled={!elegido || elegido.estado === 'CERRADO'}
        >
          <UserRoundPlus className="size-4" aria-hidden="true" />
          Nueva asignación
        </Boton>
      </div>

      {exito ? <Aviso tipo="exito">{exito}</Aviso> : null}
      {anios.error ? <Aviso tipo="error">{anios.error}</Aviso> : null}

      <div className="grid gap-3 rounded-lg border border-borde bg-superficie p-4 sm:grid-cols-2">
        <SelectorAnio anios={anios.anios} elegido={elegido} alElegir={anios.elegir} />
        <Selector etiqueta="Aula" value={aulaId} onChange={(e) => setAulaId(e.target.value)}>
          <option value="">Todas las aulas</option>
          {(aulas.datos ?? []).map((a) => (
            <option key={a.id} value={a.id}>
              {a.nombre}
            </option>
          ))}
        </Selector>
      </div>

      {asignaciones.error ? (
        <Aviso tipo="error">{asignaciones.error}</Aviso>
      ) : asignaciones.cargando && !asignaciones.datos ? (
        <Cargando texto="Cargando asignaciones…" />
      ) : (asignaciones.datos ?? []).length === 0 ? (
        <p className="rounded-lg border border-dashed border-borde bg-superficie p-8 text-center text-sm text-texto-suave">
          No hay asignaciones docentes con estos filtros.
        </p>
      ) : (
        <table className="w-full overflow-hidden rounded-lg border border-borde bg-superficie text-sm">
          <thead className="bg-fondo text-left text-xs text-texto-suave uppercase">
            <tr>
              <th scope="col" className="px-4 py-3 font-medium">
                Docente
              </th>
              <th scope="col" className="px-4 py-3 font-medium">
                Aula
              </th>
              <th scope="col" className="px-4 py-3 font-medium">
                Tipo
              </th>
              <th scope="col" className="px-4 py-3 font-medium">
                Vigencia
              </th>
              <th scope="col" className="px-4 py-3">
                <span className="sr-only">Acciones</span>
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-borde">
            {(asignaciones.datos ?? []).map((a) => (
              <tr key={a.id}>
                <td className="px-4 py-3">
                  <p className="font-medium text-texto">
                    {a.cuenta.apellidos}, {a.cuenta.nombres}
                  </p>
                  <p className="text-xs break-all text-texto-suave">{a.cuenta.correo}</p>
                </td>
                <td className="px-4 py-3">{a.aula.nombre}</td>
                <td className="px-4 py-3">
                  <Insignia tono={a.tipo === 'TUTORIA' ? 'primario' : 'neutro'}>
                    {ETIQUETA_TIPO_ASIGNACION[a.tipo]}
                  </Insignia>
                </td>
                <td className="px-4 py-3 text-texto-suave">
                  {fechaLegible(a.inicio)} – {fechaLegible(a.fin)}{' '}
                  {a.vigente ? <Insignia tono="exito">Vigente</Insignia> : null}
                  {a.motivo_termino ? (
                    <p className="text-xs">Terminada: {a.motivo_termino}</p>
                  ) : null}
                </td>
                <td className="px-4 py-3 text-right">
                  {elegido?.estado !== 'CERRADO' ? (
                    <button
                      type="button"
                      className="rounded-md px-2 py-1 text-xs font-medium text-primario hover:bg-primario-suave"
                      onClick={() => setDialogo(a)}
                      aria-label={`Terminar la asignación de ${a.cuenta.nombres} ${a.cuenta.apellidos} en ${a.aula.nombre}`}
                    >
                      Terminar antes
                    </button>
                  ) : null}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      {elegido ? (
        <DialogoNuevaAsignacion
          abierto={dialogo === 'nueva'}
          anio={elegido}
          aulas={(aulas.datos ?? []).filter((a) => a.estado === 'ACTIVA')}
          docentes={docentes.datos ?? []}
          alCerrar={() => setDialogo(null)}
          alCompletar={(a) =>
            completado(`${a.cuenta.nombres} ${a.cuenta.apellidos} asignado/a a ${a.aula.nombre}.`)
          }
        />
      ) : null}
      <DialogoTerminar
        asignacion={dialogo && dialogo !== 'nueva' ? dialogo : null}
        alCerrar={() => setDialogo(null)}
        alCompletar={(a) => completado(`Asignación en ${a.aula.nombre} terminada.`)}
      />
    </div>
  )
}

function DialogoNuevaAsignacion({
  abierto,
  anio,
  aulas,
  docentes,
  alCerrar,
  alCompletar,
}: {
  abierto: boolean
  anio: Anio
  aulas: Aula[]
  docentes: Personal[]
  alCerrar: () => void
  alCompletar: (a: AsignacionDocente) => void
}) {
  const [cuentaId, setCuentaId] = useState('')
  const [aulaId, setAulaId] = useState('')
  const [tipo, setTipo] = useState<TipoAsignacionDocente>('CURSO')
  const [inicio, setInicio] = useState('')
  const [fin, setFin] = useState('')

  return (
    <DialogoMotivo
      abierto={abierto}
      titulo={`Nueva asignación docente (${anio.anio})`}
      descripcion="Sin fechas, la asignación cubre todo el año escolar."
      textoBoton="Asignar"
      requiereMotivo={false}
      validar={() =>
        !cuentaId
          ? 'Elige el docente.'
          : !aulaId
            ? 'Elige el aula.'
            : inicio && fin && inicio > fin
              ? 'La fecha de inicio debe ser anterior o igual a la de fin.'
              : null
      }
      ejecutar={(operationId) =>
        servicioOrganizacion.crearAsignacionDocente(operationId, {
          cuenta_id: cuentaId,
          aula_id: aulaId,
          tipo,
          inicio: inicio || null,
          fin: fin || null,
        })
      }
      alCerrar={alCerrar}
      alCompletar={alCompletar}
    >
      <Selector
        etiqueta="Docente"
        value={cuentaId}
        onChange={(e) => setCuentaId(e.target.value)}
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
      <div className="grid gap-4 sm:grid-cols-2">
        <Selector etiqueta="Aula" value={aulaId} onChange={(e) => setAulaId(e.target.value)}>
          <option value="">Elige un aula</option>
          {aulas.map((a) => (
            <option key={a.id} value={a.id}>
              {a.nombre}
            </option>
          ))}
        </Selector>
        <Selector
          etiqueta="Tipo"
          value={tipo}
          onChange={(e) => setTipo(e.target.value as TipoAsignacionDocente)}
        >
          <option value="CURSO">Curso</option>
          <option value="TUTORIA">Tutoría</option>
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
    </DialogoMotivo>
  )
}

function DialogoTerminar({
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
