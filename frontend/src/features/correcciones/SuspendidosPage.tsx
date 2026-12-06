import { Ban, Plus } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router'

import { Aviso } from '../../components/Aviso'
import { BarraFiltros } from '../../components/BarraFiltros'
import { Boton } from '../../components/Boton'
import { Campo } from '../../components/Campo'
import { Cargando } from '../../components/Cargando'
import { useConsulta } from '../../hooks/useConsulta'
import { coincideTexto } from '../../lib/buscar'
import { plural } from '../../lib/plural'
import { servicioCorrecciones } from '../../services/correcciones'
import type { EstudianteResumen } from '../../types/estudiantes'
import { DialogoElegirEstudiante } from '../estudiantes/DialogoElegirEstudiante'
import { fechaLegible, hoyIso } from '../organizacion/formato'
import { DialogoSuspender } from './PanelSuspensiones'
import { SinResultados } from '../../components/SinResultados'
import { BotonesAula } from '../../components/BotonesAula'
import { aulasPorNombre, leerValorAula } from '../../lib/filtroAula'

/**
 * Suspensiones que rigen un día en toda la institución (N-180; desde el menú y desde la caja
 * «Suspendidos hoy» de Inicio, W15), con filtro por aula. «Registrar suspensión» deja elegir al
 * estudiante por aula. Para levantarla o autorizar una excepción, se abre su ficha.
 * Administrador y auxiliar.
 */
export function SuspendidosPage() {
  const [fecha, setFecha] = useState(hoyIso())
  const lista = useConsulta(`suspendidos:${fecha}`, (senal) =>
    fecha ? servicioCorrecciones.suspensionesVigentes(fecha, senal) : Promise.resolve(null),
  )
  const todas = lista.datos?.filas ?? []
  const [aula, setAula] = useState('')
  const aulas = [...new Set(todas.map((s) => s.estudiante.aula).filter((a): a is string => !!a))]
  aulas.sort((a, b) => a.localeCompare(b, 'es'))
  const [buscar, setBuscar] = useState('')
  const filas = todas.filter(
    (s) =>
      (!aula || s.estudiante.aula === aula) &&
      coincideTexto(buscar, s.estudiante.apellidos, s.estudiante.nombres, s.estudiante.codigo),
  )
  const hayFiltros = Boolean(aula || buscar || fecha !== hoyIso())
  const [eligiendo, setEligiendo] = useState(false)
  const [suspendiendo, setSuspendiendo] = useState<EstudianteResumen | null>(null)
  const [mensaje, setMensaje] = useState<{ texto: string; caso: boolean } | null>(null)

  function quitarFiltros() {
    setBuscar('')
    setAula('')
    setFecha(hoyIso())
  }

  return (
    <div className="mx-auto flex max-w-pagina flex-col gap-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-semibold text-texto">
            <Ban className="size-6" aria-hidden="true" />
            Suspensiones
          </h1>
          <p className="mt-1 text-sm text-texto-suave">
            Estudiantes con una suspensión que rige ese día. Para levantarla o autorizar una
            excepción, abre la ficha del estudiante.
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
          Registrar suspensión
        </Boton>
      </div>
      {mensaje ? (
        <Aviso tipo="exito">
          {mensaje.texto}
          {mensaje.caso
            ? ' Ya había asistencia registrada en esas fechas: no se cambió y se abrió un caso en revisión.'
            : ''}
        </Aviso>
      ) : null}
      <DialogoElegirEstudiante
        titulo="¿A quién suspendes?"
        abierto={eligiendo}
        alCerrar={() => setEligiendo(false)}
        alElegir={(e) => {
          setEligiendo(false)
          setSuspendiendo(e)
        }}
      />
      {suspendiendo ? (
        <DialogoSuspender
          key={suspendiendo.id}
          estudiante={suspendiendo}
          abierto
          alCerrar={() => setSuspendiendo(null)}
          alCompletar={(resultado) => {
            setMensaje({
              texto: `Suspensión registrada para ${suspendiendo.apellidos}, ${suspendiendo.nombres}.`,
              caso: Boolean(resultado.caso_revision_id),
            })
            setSuspendiendo(null)
            lista.recargar()
          }}
        />
      ) : null}
      <BarraFiltros
        buscar={{ valor: buscar, alCambiar: setBuscar }}
        hayFiltros={hayFiltros}
        alQuitar={quitarFiltros}
        resumen={
          lista.datos
            ? `${filas.length === todas.length ? '' : `Mostrando ${filas.length} de `}${plural(todas.length, 'estudiante suspendido', 'estudiantes suspendidos')} el ${fechaLegible(fecha)}.`
            : null
        }
      >
        <Campo
          etiqueta="Fecha"
          type="date"
          required
          value={fecha}
          onChange={(e) => {
            setFecha(e.target.value)
            setAula('')
          }}
        />
        <div className="col-span-full">
          <BotonesAula
            aulas={aulasPorNombre(aulas)}
            valor={aula ? `a:${aula}` : ''}
            alCambiar={(valor) => setAula(leerValorAula(valor).aulaId)}
            conGrados={false}
          />
        </div>
      </BarraFiltros>
      {lista.error ? <Aviso tipo="error">{lista.error}</Aviso> : null}
      {lista.cargando && !lista.datos ? <Cargando texto="Cargando…" /> : null}
      {lista.datos && filas.length === 0 ? (
        <SinResultados alQuitar={buscar || aula ? quitarFiltros : null}>
          {buscar
            ? 'Nadie coincide con la búsqueda.'
            : aula
              ? `Nadie de ${aula} está suspendido el ${fechaLegible(fecha)}.`
              : `Nadie está suspendido el ${fechaLegible(fecha)}.`}
        </SinResultados>
      ) : null}
      {filas.length > 0 ? (
        <div className="overflow-x-auto rounded-lg border border-borde bg-superficie">
          <table className="w-full text-sm">
            <thead className="bg-fondo text-left text-xs text-texto-suave uppercase">
              <tr>
                <th scope="col" className="px-3 py-2 font-medium">
                  Estudiante
                </th>
                <th scope="col" className="px-3 py-2 font-medium">
                  Aula
                </th>
                <th scope="col" className="px-3 py-2 font-medium">
                  Suspensión
                </th>
                <th scope="col" className="px-3 py-2 font-medium">
                  Referencia
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-borde">
              {filas.map((s) => (
                <tr key={s.id}>
                  <td className="px-3 py-2">
                    <Link
                      to={`/estudiantes/${s.estudiante.id}`}
                      className="font-medium text-primario hover:underline"
                    >
                      {s.estudiante.apellidos}, {s.estudiante.nombres}
                    </Link>
                    <p className="font-mono text-xs text-texto-suave">{s.estudiante.codigo}</p>
                  </td>
                  <td className="px-3 py-2">{s.estudiante.aula ?? '—'}</td>
                  <td className="px-3 py-2 text-texto">
                    Del {fechaLegible(s.desde)} al {fechaLegible(s.hasta_efectivo)}
                    {s.excepciones.length > 0 ? (
                      <p className="text-xs text-texto-suave">
                        Puede ingresar: {s.excepciones.map((x) => fechaLegible(x.fecha)).join(', ')}
                      </p>
                    ) : null}
                  </td>
                  <td className="px-3 py-2 text-texto-suave">{s.referencia}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
    </div>
  )
}
