import { UserRoundPlus } from 'lucide-react'
import { useState } from 'react'

import { Aviso } from '../../components/Aviso'
import { Boton } from '../../components/Boton'
import { Cargando } from '../../components/Cargando'
import { Insignia } from '../../components/Insignia'
import { Selector } from '../../components/Selector'
import { useConsulta } from '../../hooks/useConsulta'
import { servicioOrganizacion } from '../../services/organizacion'
import { servicioPersonal } from '../../services/personal'
import { ETIQUETA_TIPO_ASIGNACION, type AsignacionDocente } from '../../types/organizacion'
import { DialogoAnular, DialogoNuevaAsignacion, DialogoTerminar } from './DialogoAsignacion'
import { fechaLegible, hoyIso, mensajeAsignadas } from './formato'
import { SelectorAnio } from './SelectorAnio'
import { useAnioElegido } from './useAnioElegido'

/** Asignaciones docentes CURSO y TUTORIA (RF-ACC-03). Solo ADMIN: el servidor lo exige. */
export function DocentesPage() {
  const anios = useAnioElegido()
  const elegido = anios.elegido
  const [aulaId, setAulaId] = useState('')
  const [dialogo, setDialogo] = useState<'nueva' | AsignacionDocente | null>(null)
  const [anulando, setAnulando] = useState<AsignacionDocente | null>(null)
  const hoy = hoyIso()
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
    <div className="mx-auto flex max-w-pagina flex-col gap-5">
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

      <div className="grilla-filtros rounded-xl border border-borde bg-superficie p-4">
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
        <div className="overflow-x-auto rounded-lg border border-borde bg-superficie">
          <table className="w-full text-sm">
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
                  <td className="px-4 py-3 text-right whitespace-nowrap">
                    {/* Hallazgo 9: la que todavía no empezó (o empieza hoy) se puede anular. */}
                    {elegido?.estado !== 'CERRADO' && a.inicio >= hoy ? (
                      <button
                        type="button"
                        className="rounded-md px-2 py-1 text-xs font-medium text-peligro hover:bg-peligro-suave"
                        onClick={() => setAnulando(a)}
                        aria-label={`Anular la asignación de ${a.cuenta.nombres} ${a.cuenta.apellidos} en ${a.aula.nombre}`}
                      >
                        Anular
                      </button>
                    ) : null}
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
        </div>
      )}

      {elegido ? (
        <DialogoNuevaAsignacion
          abierto={dialogo === 'nueva'}
          anio={elegido}
          aulas={(aulas.datos ?? []).filter((a) => a.estado === 'ACTIVA')}
          docentes={docentes.datos ?? []}
          alCerrar={() => setDialogo(null)}
          alCompletar={(creadas) => completado(mensajeAsignadas(creadas))}
        />
      ) : null}
      <DialogoTerminar
        asignacion={dialogo && dialogo !== 'nueva' ? dialogo : null}
        alCerrar={() => setDialogo(null)}
        alCompletar={(a) => completado(`Asignación en ${a.aula.nombre} terminada.`)}
      />
      <DialogoAnular
        asignacion={anulando}
        alCerrar={() => setAnulando(null)}
        alCompletar={(a) =>
          completado(
            `Asignación de ${a.cuenta.nombres} ${a.cuenta.apellidos} en ${a.aula.nombre} anulada.`,
          )
        }
      />
    </div>
  )
}
