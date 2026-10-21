import { Lock } from 'lucide-react'
import { useState } from 'react'

import { tieneAlgunRol, useCuenta } from '../../auth/contexto'
import { Aviso } from '../../components/Aviso'
import { Boton } from '../../components/Boton'
import { Campo } from '../../components/Campo'
import { Cargando } from '../../components/Cargando'
import { Insignia } from '../../components/Insignia'
import { Selector } from '../../components/Selector'
import { useConsulta } from '../../hooks/useConsulta'
import { servicioAsistencia, type DatosCierre } from '../../services/asistencia'
import {
  ETIQUETA_ESTADO_CIERRE,
  type AlcanceCierre,
  type AulaCierre,
  type ResultadoCierre,
} from '../../types/asistencia'
import { useAulas } from '../estudiantes/useAulas'
import { DialogoMotivo } from '../organizacion/DialogoMotivo'
import { fechaLegible, hoyIso } from '../organizacion/formato'
import { useAnioElegido } from '../organizacion/useAnioElegido'

const TONO: Record<AulaCierre['estado'], 'exito' | 'aviso' | 'neutro' | 'primario'> = {
  LISTA: 'primario',
  CERRADA: 'exito',
  YA_CERRADA: 'neutro',
  NO_LECTIVO: 'neutro',
  ANTES_DE_HORA: 'aviso',
  SIN_HORARIO: 'aviso',
}

/** Cierre del ingreso del día (RF-ASI-08, RF-ASI-09, RF-ASI-12). ADMIN y AUXILIAR. */
export function CierrePage() {
  const anios = useAnioElegido()
  const aulas = useAulas(anios.elegido?.id ?? null)
  const [fecha, setFecha] = useState(hoyIso())
  const [alcance, setAlcance] = useState<AlcanceCierre>('SECUNDARIA')
  const [aulaId, setAulaId] = useState('')
  const [grado, setGrado] = useState('1')
  const [confirmando, setConfirmando] = useState(false)
  const [resultado, setResultado] = useState<ResultadoCierre | null>(null)
  const [deshaciendo, setDeshaciendo] = useState<AulaCierre | null>(null)
  const [deshecho, setDeshecho] = useState<string | null>(null)
  const esAdmin = tieneAlgunRol(useCuenta().roles, ['ADMIN'])

  const datos: DatosCierre = {
    alcance,
    fecha,
    aula_id: alcance === 'AULA' ? aulaId || undefined : undefined,
    grado: alcance === 'GRADO' ? Number(grado) : undefined,
  }
  const listo = Boolean(fecha) && (alcance !== 'AULA' || Boolean(aulaId))
  const vista = useConsulta(`cierre:${JSON.stringify(datos)}`, (senal) =>
    listo ? servicioAsistencia.vistaPreviaCierre(datos, senal) : Promise.resolve(null),
  )
  const pendientes = useConsulta('cierres-pendientes', (senal) =>
    servicioAsistencia.pendientes(undefined, senal),
  )
  const listas = (vista.datos?.aulas ?? []).filter((a) => a.estado === 'LISTA')

  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-5">
      <div>
        <h1 className="flex items-center gap-2 text-2xl font-semibold text-texto">
          <Lock className="size-6" aria-hidden="true" />
          Cierre del día
        </h1>
        <p className="mt-1 text-sm text-texto-suave">
          Quien no tiene ingreso queda con falta. No cancela salidas; un ingreso posterior dentro de
          la ventana reemplaza la falta. Hoy solo se puede cerrar después de entrada + tolerancia.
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
          {resultado.aulas.filter((a) => a.estado === 'CERRADA').length} aula(s) cerrada(s)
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
          max={hoyIso()}
          value={fecha}
          onChange={(e) => setFecha(e.target.value)}
        />
        <Selector
          etiqueta="Alcance"
          value={alcance}
          onChange={(e) => setAlcance(e.target.value as AlcanceCierre)}
        >
          <option value="SECUNDARIA">Toda la secundaria</option>
          <option value="GRADO">Un grado</option>
          <option value="AULA">Un aula</option>
        </Selector>
        {alcance === 'GRADO' ? (
          <Selector etiqueta="Grado" value={grado} onChange={(e) => setGrado(e.target.value)}>
            {[1, 2, 3, 4, 5].map((g) => (
              <option key={g} value={g}>
                {g}.º
              </option>
            ))}
          </Selector>
        ) : alcance === 'AULA' ? (
          <Selector etiqueta="Aula" value={aulaId} onChange={(e) => setAulaId(e.target.value)}>
            <option value="">Elige un aula</option>
            {aulas.map((a) => (
              <option key={a.id} value={a.id}>
                {a.nombre}
              </option>
            ))}
          </Selector>
        ) : (
          <div />
        )}
      </div>

      {vista.error ? (
        <Aviso tipo="error">{vista.error}</Aviso>
      ) : listo && vista.cargando && !vista.datos ? (
        <Cargando texto="Preparando la vista previa…" />
      ) : vista.datos ? (
        <section aria-label="Vista previa del cierre" className="flex flex-col gap-3">
          <table className="w-full overflow-hidden rounded-lg border border-borde bg-superficie text-sm">
            <thead className="bg-fondo text-left text-xs text-texto-suave uppercase">
              <tr>
                <th scope="col" className="px-3 py-3 font-medium">
                  Aula
                </th>
                <th scope="col" className="px-3 py-3 font-medium">
                  Con ingreso
                </th>
                <th scope="col" className="px-3 py-3 font-medium">
                  Sin ingreso (quedarán con F)
                </th>
                <th scope="col" className="px-3 py-3 font-medium">
                  Estado
                </th>
                {esAdmin ? (
                  <th scope="col" className="px-3 py-3 font-medium">
                    <span className="sr-only">Acciones</span>
                  </th>
                ) : null}
              </tr>
            </thead>
            <tbody className="divide-y divide-borde">
              {vista.datos.aulas.map((a) => (
                <tr key={a.aula_id}>
                  <td className="px-3 py-2 font-medium text-texto">{a.aula}</td>
                  <td className="px-3 py-2">{a.con_ingreso}</td>
                  <td className="px-3 py-2">{a.sin_ingreso}</td>
                  <td className="px-3 py-2">
                    <Insignia tono={TONO[a.estado]}>{ETIQUETA_ESTADO_CIERRE[a.estado]}</Insignia>
                  </td>
                  {esAdmin ? (
                    <td className="px-3 py-2 text-right">
                      {a.estado === 'YA_CERRADA' ? (
                        <Boton
                          variante="texto"
                          className="min-h-8 px-2 text-xs"
                          onClick={() => setDeshaciendo(a)}
                        >
                          Deshacer cierre
                        </Boton>
                      ) : null}
                    </td>
                  ) : null}
                </tr>
              ))}
            </tbody>
          </table>
          <div className="flex justify-end">
            <Boton onClick={() => setConfirmando(true)} disabled={listas.length === 0}>
              <Lock className="size-4" aria-hidden="true" />
              Cerrar {listas.length} aula(s)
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
              `Cierre de ${r.aula} deshecho: ${r.revertidos} estudiante(s) volvieron a «sin ingreso registrado».`,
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
        descripcion={`Se cerrarán ${listas.length} aula(s): ${listas.map((a) => a.aula).join(', ')}. ${listas.reduce((n, a) => n + a.sin_ingreso, 0)} estudiante(s) quedarán con falta.`}
        textoBoton="Cerrar ahora"
        requiereMotivo={false}
        ejecutar={(operationId) => servicioAsistencia.cerrar(operationId, datos)}
        alCerrar={() => setConfirmando(false)}
        alCompletar={(r) => {
          setResultado(r)
          setDeshecho(null)
          vista.recargar()
          pendientes.recargar()
        }}
      />
    </div>
  )
}
