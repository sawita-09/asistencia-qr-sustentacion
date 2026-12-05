import { Lock } from 'lucide-react'
import { useState } from 'react'

import { tieneAlgunRol, useCuenta } from '../../auth/contexto'
import { Aviso } from '../../components/Aviso'
import { Boton } from '../../components/Boton'
import { Campo } from '../../components/Campo'
import { Cargando } from '../../components/Cargando'
import { Insignia } from '../../components/Insignia'
import { useConsulta } from '../../hooks/useConsulta'
import { plural } from '../../lib/plural'
import { servicioAsistencia, type DatosCierre } from '../../services/asistencia'
import {
  ETIQUETA_ESTADO_CIERRE,
  type AulaCierre,
  type ResultadoCierreAulas,
} from '../../types/asistencia'
import { DialogoMotivo } from '../organizacion/DialogoMotivo'
import { fechaLegible, hoyIso } from '../organizacion/formato'

const TONO: Record<AulaCierre['estado'], 'exito' | 'aviso' | 'neutro' | 'primario'> = {
  LISTA: 'primario',
  CERRADA: 'exito',
  YA_CERRADA: 'neutro',
  NO_LECTIVO: 'neutro',
  ANTES_DE_HORA: 'aviso',
  SIN_HORARIO: 'aviso',
}

/** «1.º A» → 1. */
function gradoDe(aula: string): number {
  return Number.parseInt(aula, 10) || 0
}

/**
 * Cierre del ingreso del día (RF-ASI-08, RF-ASI-09, RF-ASI-12). ADMIN y AUXILIAR.
 * Las aulas se marcan con casillas por grado (N-185); cada una se cierra por separado.
 */
export function CierrePage() {
  const [fecha, setFecha] = useState(hoyIso())
  // N-185: aulas marcadas con casillas; se cierran en una operación, cada una por separado.
  const [marcadas, setMarcadas] = useState<ReadonlySet<string>>(new Set())
  const [confirmando, setConfirmando] = useState(false)
  const [resultado, setResultado] = useState<ResultadoCierreAulas | null>(null)
  const [deshaciendo, setDeshaciendo] = useState<AulaCierre | null>(null)
  const [deshecho, setDeshecho] = useState<string | null>(null)
  const esAdmin = tieneAlgunRol(useCuenta().roles, ['ADMIN'])

  // La vista previa de toda la secundaria ya informa cada aula (lista, ya cerrada, antes de hora…).
  const datos: DatosCierre = { alcance: 'SECUNDARIA', fecha }
  const listo = Boolean(fecha)
  const vista = useConsulta(`cierre:${JSON.stringify(datos)}`, (senal) =>
    listo ? servicioAsistencia.vistaPreviaCierre(datos, senal) : Promise.resolve(null),
  )
  const pendientes = useConsulta('cierres-pendientes', (senal) =>
    servicioAsistencia.pendientes(undefined, senal),
  )
  const todas = vista.datos?.aulas ?? []
  const cerrables = todas.filter((a) => a.estado === 'LISTA')
  const listas = cerrables.filter((a) => marcadas.has(a.aula_id))
  const grados = [...new Set(todas.map((a) => gradoDe(a.aula)))].sort((x, y) => x - y)

  function marcar(ids: string[], valor: boolean) {
    setMarcadas((previas) => {
      const nuevas = new Set(previas)
      for (const id of ids) {
        if (valor) nuevas.add(id)
        else nuevas.delete(id)
      }
      return nuevas
    })
  }
  const todasMarcadas = cerrables.length > 0 && cerrables.every((a) => marcadas.has(a.aula_id))

  return (
    <div className="mx-auto flex max-w-pagina flex-col gap-5">
      <div>
        <h1
          className="flex items-center gap-2 text-2xl font-semibold text-texto"
          data-ayuda="pantalla:cierre-dia:titulo"
        >
          <Lock className="size-6" aria-hidden="true" />
          Cierre del día
        </h1>
        <p className="mt-1 text-sm text-texto-suave">
          Quien no tiene ingreso queda con falta. No cancela salidas; un ingreso posterior dentro de
          la ventana reemplaza la falta. Hoy solo se puede cerrar cuando ya pasó la hora de entrada
          más la tolerancia.
        </p>
      </div>

      {pendientes.datos && pendientes.datos.aulas.length > 0 ? (
        <Aviso tipo="aviso">
          Aulas con cierre pendiente hoy:{' '}
          {pendientes.datos.aulas.map((a) => `${a.aula} (${a.sin_ingreso} sin ingreso)`).join(', ')}
          .
        </Aviso>
      ) : null}
      {deshecho ? <Aviso tipo="exito">{deshecho}</Aviso> : null}
      {resultado ? (
        <Aviso tipo="exito">
          Cierre del {fechaLegible(resultado.fecha)}:{' '}
          {plural(
            resultado.aulas.filter((a) => a.estado === 'CERRADA').length,
            'aula cerrada',
            'aulas cerradas',
          )}
          {resultado.aulas.some((a) => a.estado !== 'CERRADA')
            ? `, ${resultado.aulas.filter((a) => a.estado !== 'CERRADA').length} sin cambios`
            : ''}
          .
        </Aviso>
      ) : null}

      <div className="grid gap-3 rounded-lg border border-borde bg-superficie p-4 sm:grid-cols-3">
        <Campo
          etiqueta="Fecha"
          type="date"
          required
          max={hoyIso()}
          value={fecha}
          onChange={(e) => {
            setFecha(e.target.value)
            setMarcadas(new Set())
          }}
        />
      </div>

      {vista.error ? (
        <Aviso tipo="error">{vista.error}</Aviso>
      ) : listo && vista.cargando && !vista.datos ? (
        <Cargando texto="Preparando la vista previa…" />
      ) : vista.datos ? (
        <section
          aria-label="Vista previa del cierre"
          data-ayuda="pantalla:cierre-dia:aulas"
          className="flex flex-col gap-3"
        >
          <label className="inline-flex items-center gap-2 text-sm font-medium text-texto">
            <input
              type="checkbox"
              className="size-4"
              checked={todasMarcadas}
              disabled={cerrables.length === 0}
              onChange={(e) =>
                marcar(
                  cerrables.map((a) => a.aula_id),
                  e.target.checked,
                )
              }
            />
            Todas las aulas
          </label>
          {grados.map((g) => {
            const delGrado = todas.filter((a) => gradoDe(a.aula) === g)
            const cerrablesDelGrado = delGrado.filter((a) => a.estado === 'LISTA')
            return (
              <fieldset key={g} className="rounded-lg border border-borde bg-superficie p-3">
                <legend className="px-1 text-sm font-semibold text-texto">{g}.º grado</legend>
                <label className="mb-2 inline-flex items-center gap-2 text-xs font-medium text-texto-suave">
                  <input
                    type="checkbox"
                    className="size-4"
                    checked={
                      cerrablesDelGrado.length > 0 &&
                      cerrablesDelGrado.every((a) => marcadas.has(a.aula_id))
                    }
                    disabled={cerrablesDelGrado.length === 0}
                    onChange={(e) =>
                      marcar(
                        cerrablesDelGrado.map((a) => a.aula_id),
                        e.target.checked,
                      )
                    }
                  />
                  Todo el grado
                </label>
                <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                  {delGrado.map((a) => (
                    <li
                      key={a.aula_id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-borde px-3 py-2 text-sm"
                    >
                      <label className="inline-flex items-center gap-2">
                        <input
                          type="checkbox"
                          className="size-4"
                          checked={a.estado === 'LISTA' && marcadas.has(a.aula_id)}
                          disabled={a.estado !== 'LISTA'}
                          onChange={(e) => marcar([a.aula_id], e.target.checked)}
                          aria-label={`${a.aula}: ${a.con_ingreso} con ingreso, ${a.sin_ingreso} sin ingreso`}
                        />
                        <span className="font-medium text-texto">{a.aula}</span>
                        <span className="text-xs text-texto-suave">
                          {a.con_ingreso} con ingreso · {a.sin_ingreso} sin
                        </span>
                      </label>
                      <span className="flex items-center gap-2">
                        <Insignia tono={TONO[a.estado]}>
                          {ETIQUETA_ESTADO_CIERRE[a.estado]}
                        </Insignia>
                        {esAdmin && a.estado === 'YA_CERRADA' ? (
                          <Boton
                            data-ayuda="pantalla:cierre-dia:deshacer"
                            variante="texto"
                            className="min-h-8 px-2 text-xs"
                            onClick={() => setDeshaciendo(a)}
                          >
                            Deshacer cierre
                          </Boton>
                        ) : null}
                      </span>
                    </li>
                  ))}
                </ul>
              </fieldset>
            )
          })}
          <div className="flex justify-end">
            <Boton
              onClick={() => setConfirmando(true)}
              disabled={listas.length === 0}
              data-ayuda="pantalla:cierre-dia:cerrar"
            >
              <Lock className="size-4" aria-hidden="true" />
              Cerrar {plural(listas.length, 'aula', 'aulas')}
            </Boton>
          </div>
        </section>
      ) : null}

      {deshaciendo ? (
        <DialogoMotivo
          abierto
          titulo={`Deshacer el cierre de ${deshaciendo.aula}`}
          descripcion={`${fechaLegible(fecha)}. Solo las faltas y justificadas que puso este cierre vuelven a «sin ingreso registrado»; los ingresos y regularizaciones no cambian. Después podrás volver a cerrar el aula.`}
          textoBoton="Deshacer cierre"
          peligro
          ejecutar={(operationId, motivo) =>
            servicioAsistencia.deshacerCierre(operationId, {
              aula_id: deshaciendo.aula_id,
              fecha,
              motivo,
            })
          }
          alCerrar={() => setDeshaciendo(null)}
          alCompletar={(r) => {
            setDeshecho(
              `Cierre de ${r.aula} deshecho: ${plural(r.revertidos, 'estudiante volvió', 'estudiantes volvieron')} a «sin ingreso registrado».`,
            )
            setResultado(null)
            vista.recargar()
            pendientes.recargar()
          }}
        />
      ) : null}

      <DialogoMotivo
        abierto={confirmando}
        titulo={`Cerrar el ingreso del ${fechaLegible(fecha)}`}
        descripcion={`Se ${listas.length === 1 ? 'cerrará' : 'cerrarán'} ${plural(listas.length, 'aula', 'aulas')}: ${listas.map((a) => a.aula).join(', ')}. ${plural(
          listas.reduce((n, a) => n + a.sin_ingreso, 0),
          'estudiante quedará',
          'estudiantes quedarán',
        )} con falta.`}
        textoBoton="Cerrar ahora"
        requiereMotivo={false}
        ejecutar={(operationId) =>
          servicioAsistencia.cerrarAulas(operationId, {
            fecha,
            aula_ids: listas.map((a) => a.aula_id),
          })
        }
        alCerrar={() => setConfirmando(false)}
        alCompletar={(r) => {
          setResultado(r)
          setDeshecho(null)
          setMarcadas(new Set())
          vista.recargar()
          pendientes.recargar()
        }}
      />
    </div>
  )
}
