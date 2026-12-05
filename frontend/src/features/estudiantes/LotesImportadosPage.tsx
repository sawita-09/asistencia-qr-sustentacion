import { ArrowLeft } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router'

import { Aviso } from '../../components/Aviso'
import { Boton } from '../../components/Boton'
import { Cargando } from '../../components/Cargando'
import { Insignia } from '../../components/Insignia'
import { useConsulta } from '../../hooks/useConsulta'
import { plural } from '../../lib/plural'
import { servicioImportaciones } from '../../services/importaciones'
import type { LoteImportacion, VistaCompensacion } from '../../types/importaciones'
import { DialogoMotivo } from '../organizacion/DialogoMotivo'
import { fechaLegible, instanteLegible } from '../organizacion/formato'
import { SelectorAnio } from '../organizacion/SelectorAnio'
import { useAnioElegido } from '../organizacion/useAnioElegido'
import { motivosBloqueo } from './lotes'

const POR_PAGINA = 20

/**
 * Lotes de importación y su compensación (RF-IMP-09, N-38, N-39). Solo el
 * administrador. Compensar anula las asignaciones del lote (todo o nada): los
 * estudiantes conservan su ID y sus documentos y se pueden volver a importar.
 */
export function LotesImportadosPage() {
  const anios = useAnioElegido()
  const anio = anios.elegido
  const [pagina, setPagina] = useState(0)
  const [elegido, setElegido] = useState<LoteImportacion | null>(null)
  const filtros = anio
    ? { anio_id: anio.id, limite: POR_PAGINA, desplazamiento: pagina * POR_PAGINA }
    : null
  const consulta = useConsulta(filtros ? JSON.stringify(filtros) : 'sin-anio', (senal) =>
    filtros ? servicioImportaciones.listarLotes(filtros, senal) : Promise.resolve(null),
  )
  const datos = consulta.datos
  const hasta = datos ? datos.desplazamiento + datos.filas.length : 0

  return (
    <div className="mx-auto flex max-w-pagina flex-col gap-5">
      <Link
        to="/estudiantes/importar"
        className="inline-flex items-center gap-1 text-sm text-primario hover:underline"
      >
        <ArrowLeft className="size-4" aria-hidden="true" />
        Importar nómina
      </Link>
      <div>
        <h1 className="text-2xl font-semibold text-texto">Lotes importados</h1>
        <p className="mt-1 text-sm text-texto-suave">
          Si una nómina se importó por error (por ejemplo, en otra aula), el administrador puede
          compensar el lote: sus asignaciones quedan anuladas y los estudiantes conservan su ID y
          sus documentos. Si alguna fila ya tiene asistencia, justificaciones, un mes cerrado o un
          movimiento posterior, no se aplica nada.
        </p>
      </div>

      <SelectorAnio
        anios={anios.anios}
        elegido={anio}
        alElegir={(id) => {
          anios.elegir(id)
          setPagina(0)
          setElegido(null)
        }}
        className="max-w-xs"
      />

      {consulta.error ? (
        <div className="flex flex-col items-start gap-3">
          <Aviso tipo="error">{consulta.error}</Aviso>
          <Boton variante="secundario" onClick={consulta.recargar}>
            Reintentar
          </Boton>
        </div>
      ) : (consulta.cargando && !datos) || anios.cargando ? (
        <Cargando texto="Cargando lotes…" />
      ) : !anio || (datos && datos.filas.length === 0) ? (
        <p className="rounded-lg border border-dashed border-borde bg-superficie p-8 text-center text-sm text-texto-suave">
          No hay nóminas importadas en este año.
        </p>
      ) : datos ? (
        <section aria-label="Lotes importados" aria-busy={consulta.cargando}>
          <div className="overflow-x-auto rounded-lg border border-borde bg-superficie">
            <table className="w-full text-sm">
              <thead className="bg-fondo text-left text-xs text-texto-suave uppercase">
                <tr>
                  <th scope="col" className="px-4 py-3 font-medium">
                    Importado
                  </th>
                  <th scope="col" className="px-4 py-3 font-medium">
                    Aula
                  </th>
                  <th scope="col" className="px-4 py-3 font-medium">
                    Filas
                  </th>
                  <th scope="col" className="px-4 py-3 font-medium">
                    Estado
                  </th>
                  <th scope="col" className="px-4 py-3 font-medium">
                    <span className="sr-only">Acción</span>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-borde">
                {datos.filas.map((lote) => (
                  <tr key={lote.id} aria-selected={elegido?.id === lote.id}>
                    <td className="px-4 py-3">
                      {instanteLegible(lote.creado_en)}
                      <span className="block text-xs text-texto-suave">{lote.autor ?? '—'}</span>
                    </td>
                    <td className="px-4 py-3">{lote.aula}</td>
                    <td className="px-4 py-3">
                      {lote.registradas} registradas · {lote.incorporadas} incorporadas ·{' '}
                      {lote.omitidas} omitidas
                    </td>
                    <td className="px-4 py-3">
                      {lote.compensacion ? <Insignia tono="aviso">Compensado</Insignia> : '—'}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <Boton
                        variante="secundario"
                        onClick={() => setElegido(lote)}
                        aria-label={`Revisar el lote de ${lote.aula} del ${instanteLegible(lote.creado_en)}`}
                      >
                        Revisar
                      </Boton>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <nav
            aria-label="Paginación"
            className="mt-3 flex flex-wrap items-center justify-between gap-2 text-sm"
          >
            <p className="text-texto-suave">
              {plural(datos.total, 'lote', 'lotes')} en {anio?.anio}
            </p>
            <div className="flex gap-2">
              <Boton
                variante="secundario"
                disabled={pagina === 0}
                onClick={() => setPagina((p) => p - 1)}
              >
                Anterior
              </Boton>
              <Boton
                variante="secundario"
                disabled={hasta >= datos.total}
                onClick={() => setPagina((p) => p + 1)}
              >
                Siguiente
              </Boton>
            </div>
          </nav>
        </section>
      ) : null}

      {elegido ? (
        <RevisionLote key={elegido.id} lote={elegido} alCompensar={consulta.recargar} />
      ) : null}
    </div>
  )
}

function RevisionLote({ lote, alCompensar }: { lote: LoteImportacion; alCompensar: () => void }) {
  const consulta = useConsulta(`compensacion-${lote.id}`, (senal) =>
    servicioImportaciones.vistaCompensacion(lote.id, senal),
  )
  const [confirmando, setConfirmando] = useState(false)
  const [hecho, setHecho] = useState<VistaCompensacion | null>(null)
  const vista = hecho ?? consulta.datos

  return (
    <section
      aria-label="Revisión del lote"
      className="flex flex-col gap-3 rounded-lg border border-borde bg-superficie p-4"
    >
      <h2 className="text-lg font-semibold text-texto">
        Lote de {lote.aula} · {instanteLegible(lote.creado_en)}
      </h2>
      {consulta.error && !hecho ? (
        <Aviso tipo="error">{consulta.error}</Aviso>
      ) : !vista ? (
        <Cargando texto="Revisando las filas del lote…" />
      ) : (
        <>
          {hecho?.resultado ? (
            <Aviso tipo="exito">
              Lote compensado:{' '}
              {plural(
                hecho.resultado.asignaciones_anuladas ?? 0,
                'asignación anulada',
                'asignaciones anuladas',
              )}{' '}
              y{' '}
              {plural(
                hecho.resultado.dias_recalculados ?? 0,
                'día con la F del cierre quitada',
                'días con la F del cierre quitada',
              )}
              . Los estudiantes conservan su ID y quedan sin aula.
            </Aviso>
          ) : null}
          {vista.compensacion ? (
            <Aviso tipo="aviso">
              Compensado el {instanteLegible(vista.compensacion.creada_en)} por{' '}
              {vista.compensacion.por ?? '—'}. Motivo: {vista.compensacion.motivo}
            </Aviso>
          ) : vista.compensable ? null : vista.filas.length === 0 ? (
            <Aviso tipo="aviso">El lote no aplicó ninguna fila: no hay nada que compensar.</Aviso>
          ) : (
            <Aviso tipo="aviso">
              No se puede compensar: {plural(vista.bloqueadas, 'fila tiene', 'filas tienen')}{' '}
              dependencias. Resuélvelas primero (anular el ingreso o la justificación, reabrir el
              mes…) o corrige a cada estudiante desde su ficha.
            </Aviso>
          )}

          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-left text-xs text-texto-suave uppercase">
                <tr>
                  <th scope="col" className="py-2 pr-3 font-medium">
                    Estudiante
                  </th>
                  <th scope="col" className="py-2 pr-3 font-medium">
                    Fila
                  </th>
                  <th scope="col" className="py-2 pr-3 font-medium">
                    Asignación
                  </th>
                  <th scope="col" className="py-2 font-medium">
                    Dependencias
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-borde">
                {vista.filas.map((fila) => {
                  const d = fila.dependencias
                  const motivos = d ? motivosBloqueo(d) : []
                  return (
                    <tr key={fila.orden}>
                      <td className="py-2 pr-3">
                        <Link
                          to={`/estudiantes/${fila.estudiante.id}`}
                          className="font-medium text-primario hover:underline"
                        >
                          {fila.estudiante.apellidos}, {fila.estudiante.nombres}
                        </Link>
                        <span className="block font-mono text-xs text-texto-suave">
                          {fila.estudiante.codigo}
                        </span>
                      </td>
                      <td className="py-2 pr-3">
                        {fila.resultado === 'REGISTRADA' ? 'Registrado' : 'Incorporado'}
                      </td>
                      <td className="py-2 pr-3">
                        {fila.asignacion
                          ? `${fechaLegible(fila.asignacion.inicio)} – ${fechaLegible(fila.asignacion.fin)}`
                          : 'Anulada'}
                      </td>
                      <td className="py-2">
                        {motivos.length > 0 ? (
                          <span className="flex flex-col gap-1">
                            <Insignia tono="peligro">Bloquea</Insignia>
                            {motivos.map((m) => (
                              <span key={m}>{m}</span>
                            ))}
                          </span>
                        ) : d && d.dias_derivados > 0 ? (
                          `Se quitarán ${d.dias_derivados} F del cierre`
                        ) : (
                          '—'
                        )}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>

          {vista.compensable && !vista.compensacion ? (
            <Boton variante="peligro" className="self-start" onClick={() => setConfirmando(true)}>
              Compensar lote
            </Boton>
          ) : null}
        </>
      )}

      {confirmando && vista ? (
        <DialogoMotivo
          abierto
          peligro
          titulo="Compensar el lote"
          descripcion={`Se ${vista.filas.length === 1 ? 'anulará' : 'anularán'} ${plural(vista.filas.length, 'asignación', 'asignaciones')} de ${lote.aula}. Los estudiantes conservan su ID y sus documentos y quedan sin aula: puedes volver a importar la nómina en el aula correcta. No se puede deshacer.`}
          textoBoton="Compensar lote"
          ejecutar={(operationId, motivo) =>
            servicioImportaciones.compensar(operationId, lote.id, motivo)
          }
          alCerrar={() => setConfirmando(false)}
          alCompletar={(resultado) => {
            setHecho(resultado)
            alCompensar()
          }}
        />
      ) : null}
    </section>
  )
}
