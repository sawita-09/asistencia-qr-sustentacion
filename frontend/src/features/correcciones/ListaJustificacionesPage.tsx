import { FileCheck, Plus } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router'

import { Aviso } from '../../components/Aviso'
import { Boton } from '../../components/Boton'
import { Campo } from '../../components/Campo'
import { Cargando } from '../../components/Cargando'
import { Insignia } from '../../components/Insignia'
import { BotonesAula } from '../../components/BotonesAula'
import { Selector } from '../../components/Selector'
import { useConsulta } from '../../hooks/useConsulta'
import { plural } from '../../lib/plural'
import { servicioCorrecciones, type FiltrosJustificaciones } from '../../services/correcciones'
import { ETIQUETA_ALCANCE } from '../../types/correcciones'
import type { EstudianteResumen } from '../../types/estudiantes'
import { DialogoElegirEstudiante } from '../estudiantes/DialogoElegirEstudiante'
import { useAulas } from '../estudiantes/useAulas'
import { fechaLegible, instanteLegible } from '../organizacion/formato'
import { useAnioElegido } from '../organizacion/useAnioElegido'
import { DialogoJustificar } from './PanelJustificaciones'
import { resumenFechas } from './reglas'
import { leerValorAula } from '../../lib/filtroAula'
import { SinResultados } from '../../components/SinResultados'

const POR_PAGINA = 20

/**
 * Justificaciones de la institución (N-180; desde el menú, W15): vigentes por defecto, con
 * filtros por estado, fecha justificada y aula. «Registrar justificación» deja elegir al
 * estudiante por aula, sin buscarlo por su nombre (pedido de la usuaria, 10-11-2026); anular
 * se hace en su ficha. Administrador y auxiliar.
 */
export function ListaJustificacionesPage() {
  const anios = useAnioElegido()
  const aulas = useAulas(anios.elegido?.id ?? null)
  const [estado, setEstado] = useState<FiltrosJustificaciones['estado']>('ACTIVA')
  const [desde, setDesde] = useState('')
  const [hasta, setHasta] = useState('')
  const [aulaId, setAulaId] = useState('')
  const [pagina, setPagina] = useState(0)
  const filtros: FiltrosJustificaciones = {
    estado,
    desde: desde || undefined,
    hasta: hasta || undefined,
    aula_id: aulaId || undefined,
    limite: POR_PAGINA,
    desplazamiento: pagina * POR_PAGINA,
  }
  const lista = useConsulta(`justificaciones-lista:${JSON.stringify(filtros)}`, (senal) =>
    servicioCorrecciones.justificacionesRecientes(filtros, senal),
  )
  const total = lista.datos?.total ?? 0
  const [eligiendo, setEligiendo] = useState(false)
  const [justificando, setJustificando] = useState<EstudianteResumen | null>(null)
  const [mensaje, setMensaje] = useState<string | null>(null)

  function filtrar(cambio: () => void) {
    cambio()
    setPagina(0)
  }

  return (
    <div className="mx-auto flex max-w-pagina flex-col gap-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-semibold text-texto">
            <FileCheck className="size-6" aria-hidden="true" />
            Justificaciones
          </h1>
          <p className="mt-1 text-sm text-texto-suave">
            La registrada más recientemente primero. Para anular una, abre la ficha del estudiante.
          </p>
        </div>
        <Boton
          onClick={() => {
            setMensaje(null)
            setEligiendo(true)
          }}
          className="self-start"
        >
          <Plus className="size-4" aria-hidden="true" />
          Registrar justificación
        </Boton>
      </div>
      {mensaje ? <Aviso tipo="exito">{mensaje}</Aviso> : null}
      <DialogoElegirEstudiante
        titulo="¿A quién justificas?"
        abierto={eligiendo}
        alCerrar={() => setEligiendo(false)}
        alElegir={(e) => {
          setEligiendo(false)
          setJustificando(e)
        }}
      />
      {justificando ? (
        <DialogoJustificar
          key={justificando.id}
          estudiante={justificando}
          abierto
          alCerrar={() => setJustificando(null)}
          alCompletar={(resultado) => {
            setMensaje(
              `Justificación registrada para ${justificando.apellidos}, ${justificando.nombres}: ${plural(resultado.justificacion.fechas.length, 'día', 'días')} de clases.`,
            )
            setJustificando(null)
            lista.recargar()
          }}
        />
      ) : null}
      <section
        aria-label="Filtros"
        className="grid gap-3 rounded-lg border border-borde bg-superficie p-4 sm:grid-cols-2 lg:grid-cols-4"
      >
        <Selector
          etiqueta="Estado"
          value={estado}
          onChange={(e) =>
            filtrar(() => setEstado(e.target.value as FiltrosJustificaciones['estado']))
          }
        >
          <option value="ACTIVA">Vigentes</option>
          <option value="ANULADA">Anuladas</option>
          <option value="TODAS">Todas</option>
        </Selector>
        <Campo
          etiqueta="Desde (día justificado)"
          type="date"
          value={desde}
          onChange={(e) => filtrar(() => setDesde(e.target.value))}
        />
        <Campo
          etiqueta="Hasta"
          type="date"
          min={desde || undefined}
          value={hasta}
          onChange={(e) => filtrar(() => setHasta(e.target.value))}
        />
        <div className="col-span-full">
          <BotonesAula
            aulas={aulas}
            valor={aulaId ? `a:${aulaId}` : ''}
            alCambiar={(valor) => filtrar(() => setAulaId(leerValorAula(valor).aulaId))}
            conGrados={false}
          />
        </div>
      </section>
      {lista.error ? <Aviso tipo="error">{lista.error}</Aviso> : null}
      {lista.cargando && !lista.datos ? <Cargando texto="Cargando…" /> : null}
      {lista.datos && lista.datos.filas.length === 0 ? (
        <SinResultados
          alQuitar={
            estado !== 'ACTIVA' || desde || hasta || aulaId
              ? () =>
                  filtrar(() => {
                    setEstado('ACTIVA')
                    setDesde('')
                    setHasta('')
                    setAulaId('')
                  })
              : null
          }
        >
          No hay justificaciones con esos filtros.
        </SinResultados>
      ) : null}
      {lista.datos && lista.datos.filas.length > 0 ? (
        <div className="overflow-x-auto rounded-lg border border-borde bg-superficie">
          <table className="w-full text-sm">
            <thead className="bg-fondo text-left text-xs text-texto-suave uppercase">
              <tr>
                <th scope="col" className="px-3 py-2 font-medium">
                  Estudiante
                </th>
                <th scope="col" className="px-3 py-2 font-medium">
                  Justifica
                </th>
                <th scope="col" className="px-3 py-2 font-medium">
                  Días
                </th>
                <th scope="col" className="px-3 py-2 font-medium">
                  Registro
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-borde">
              {lista.datos.filas.map((j) => (
                <tr key={j.id}>
                  <td className="px-3 py-2">
                    <Link
                      to={`/estudiantes/${j.estudiante.id}`}
                      className="font-medium text-primario hover:underline"
                    >
                      {j.estudiante.apellidos}, {j.estudiante.nombres}
                    </Link>
                    <p className="text-xs text-texto-suave">
                      <span className="font-mono">{j.estudiante.codigo}</span>
                      {j.estudiante.aula ? ` · ${j.estudiante.aula}` : ''}
                    </p>
                  </td>
                  <td className="px-3 py-2">
                    <span className="flex flex-wrap gap-1">
                      <Insignia tono="primario">{ETIQUETA_ALCANCE[j.alcance]}</Insignia>
                      {j.estado === 'ANULADA' ? <Insignia tono="peligro">Anulada</Insignia> : null}
                    </span>
                  </td>
                  <td className="px-3 py-2 text-texto">{resumenFechas(j.fechas, fechaLegible)}</td>
                  <td className="px-3 py-2 text-xs text-texto-suave">
                    Ref.: {j.referencia} · {instanteLegible(j.creada_en)}
                    {j.creada_por ? ` por ${j.creada_por}` : ''}
                    {j.anulada_en ? (
                      <p>
                        Anulada el {instanteLegible(j.anulada_en)}: {j.motivo_anulacion}
                      </p>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
      {total > POR_PAGINA ? (
        <nav className="flex items-center justify-between text-sm" aria-label="Páginas">
          <Boton
            variante="secundario"
            disabled={pagina === 0}
            onClick={() => setPagina((p) => p - 1)}
          >
            Anterior
          </Boton>
          <span className="text-texto-suave">
            Página {pagina + 1} de {Math.ceil(total / POR_PAGINA)} ·{' '}
            {plural(total, 'registro', 'registros')}
          </span>
          <Boton
            variante="secundario"
            disabled={(pagina + 1) * POR_PAGINA >= total}
            onClick={() => setPagina((p) => p + 1)}
          >
            Siguiente
          </Boton>
        </nav>
      ) : null}
    </div>
  )
}
