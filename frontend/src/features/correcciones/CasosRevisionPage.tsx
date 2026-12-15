import { Inbox } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router'

import { Aviso } from '../../components/Aviso'
import { BarraFiltros } from '../../components/BarraFiltros'
import { Boton } from '../../components/Boton'
import { Cargando } from '../../components/Cargando'
import { Insignia } from '../../components/Insignia'
import { Selector } from '../../components/Selector'
import { useConsulta } from '../../hooks/useConsulta'
import { plural } from '../../lib/plural'
import { servicioCorrecciones } from '../../services/correcciones'
import {
  ETIQUETA_ESTADO_CASO,
  ETIQUETA_TIPO_CASO,
  type CasoRevision,
  type EstadoCaso,
  type TipoCaso,
} from '../../types/correcciones'
import { fechaLegible, instanteLegible } from '../organizacion/formato'
import { DialogoResolverCaso } from './DialogoResolverCaso'
import { describirCaso } from './reglas'

const POR_PAGINA = 20

const TONO: Record<EstadoCaso, 'aviso' | 'exito' | 'neutro'> = {
  ABIERTO: 'aviso',
  RESUELTO: 'exito',
  DESCARTADO: 'neutro',
}

/**
 * Bandeja de casos en revisión (RF-REV-01): situaciones que el sistema no
 * resuelve solo. Se atienden con las pantallas de corrección y se cierran con
 * una resolución auditada. ADMIN y AUXILIAR.
 */
export function CasosRevisionPage() {
  const [estado, setEstado] = useState<EstadoCaso | 'TODOS'>('ABIERTO')
  const [tipo, setTipo] = useState<TipoCaso | ''>('')
  const [pagina, setPagina] = useState(0)
  const [resolviendo, setResolviendo] = useState<CasoRevision | null>(null)
  const [mensaje, setMensaje] = useState<string | null>(null)

  const filtros = {
    estado,
    tipo: tipo || undefined,
    limite: POR_PAGINA,
    desplazamiento: pagina * POR_PAGINA,
  }
  const bandeja = useConsulta(`casos:${JSON.stringify(filtros)}`, (senal) =>
    servicioCorrecciones.casos(filtros, senal),
  )
  const total = bandeja.datos?.total ?? 0
  // Una página que no es la primera puede quedar vacía (otra persona cerró sus casos): se ofrece
  // volver a la primera en vez de decir que no hay casos.
  const paginaVacia =
    pagina > 0 && !bandeja.cargando && bandeja.datos !== null && bandeja.datos.filas.length === 0

  return (
    <div className="mx-auto flex max-w-pagina flex-col gap-5">
      <div>
        <h1 className="flex items-center gap-2 text-2xl font-semibold text-texto">
          <Inbox className="size-6" aria-hidden="true" />
          Registros por revisar
          {bandeja.datos && bandeja.datos.abiertos > 0 ? (
            <Insignia tono="aviso">
              {plural(bandeja.datos.abiertos, 'abierto', 'abiertos')}
            </Insignia>
          ) : null}
        </h1>
        <p className="mt-1 text-sm text-texto-suave">
          Casos que una persona debe revisar: el sistema no los cambia solo. Revisa cada uno,
          corrige lo que haga falta (por ejemplo, en Corregir asistencia o deshaciendo un cierre) y
          ciérralo explicando qué se hizo.
        </p>
      </div>

      <BarraFiltros
        hayFiltros={estado !== 'ABIERTO' || Boolean(tipo)}
        alQuitar={() => {
          setEstado('ABIERTO')
          setTipo('')
          setPagina(0)
        }}
        resumen={bandeja.datos ? `${plural(total, 'caso', 'casos')} con estos filtros.` : null}
      >
        <Selector
          etiqueta="Estado"
          value={estado}
          onChange={(e) => {
            setEstado(e.target.value as EstadoCaso | 'TODOS')
            setPagina(0)
          }}
        >
          <option value="ABIERTO">Abiertos</option>
          <option value="RESUELTO">Resueltos</option>
          <option value="DESCARTADO">Descartados</option>
          <option value="TODOS">Todos</option>
        </Selector>
        <Selector
          etiqueta="Tipo"
          value={tipo}
          onChange={(e) => {
            setTipo(e.target.value as TipoCaso | '')
            setPagina(0)
          }}
        >
          <option value="">Todos los tipos</option>
          {(Object.keys(ETIQUETA_TIPO_CASO) as TipoCaso[]).map((t) => (
            <option key={t} value={t}>
              {ETIQUETA_TIPO_CASO[t]}
            </option>
          ))}
        </Selector>
      </BarraFiltros>

      {mensaje ? <Aviso tipo="exito">{mensaje}</Aviso> : null}
      {bandeja.error ? <Aviso tipo="error">{bandeja.error}</Aviso> : null}
      {bandeja.cargando && !bandeja.datos ? <Cargando texto="Cargando casos…" /> : null}
      {paginaVacia ? (
        <p className="flex flex-wrap items-center gap-3 rounded-lg border border-borde bg-superficie p-4 text-sm text-texto-suave">
          No quedan casos en esta página.
          <Boton variante="secundario" onClick={() => setPagina(0)}>
            Ir a la primera página
          </Boton>
        </p>
      ) : null}
      {bandeja.datos && bandeja.datos.filas.length === 0 && !paginaVacia ? (
        <p className="rounded-lg border border-borde bg-superficie p-4 text-sm text-texto-suave">
          {estado === 'ABIERTO' ? 'No hay casos pendientes de revisión.' : 'No hay casos.'}
        </p>
      ) : null}
      {bandeja.datos && bandeja.datos.filas.length > 0 ? (
        <ul className="flex flex-col gap-3">
          {bandeja.datos.filas.map((c) => (
            <li
              key={c.id}
              className="flex flex-col gap-2 rounded-lg border border-borde bg-superficie p-4 text-sm"
            >
              <div className="flex flex-wrap items-center gap-2">
                <Insignia tono={TONO[c.estado]}>{ETIQUETA_ESTADO_CASO[c.estado]}</Insignia>
                <span className="font-semibold text-texto">{ETIQUETA_TIPO_CASO[c.tipo]}</span>
                <span className="text-xs text-texto-suave">
                  abierto {instanteLegible(c.creado_en)}
                  {c.creado_por ? ` · ${c.creado_por}` : ''}
                </span>
              </div>
              {c.estudiante ? (
                <p>
                  <Link
                    to={`/estudiantes/${c.estudiante.id}`}
                    className="font-medium text-primario hover:underline"
                  >
                    {c.estudiante.apellidos}, {c.estudiante.nombres}
                  </Link>{' '}
                  <span className="text-texto-suave">
                    · {c.estudiante.codigo}
                    {c.aula ? ` · ${c.aula}` : ''}
                  </span>
                </p>
              ) : c.aula ? (
                <p className="text-texto">{c.aula}</p>
              ) : null}
              <p className="text-texto">{describirCaso(c, fechaLegible)}</p>
              {c.resuelto_en ? (
                <p className="text-xs text-texto-suave">
                  {ETIQUETA_ESTADO_CASO[c.estado]} el {instanteLegible(c.resuelto_en)}
                  {c.resuelto_por ? ` por ${c.resuelto_por}` : ''}: {c.resolucion}
                </p>
              ) : null}
              {c.estado === 'ABIERTO' ? (
                <div className="flex justify-end">
                  <Boton variante="secundario" onClick={() => setResolviendo(c)}>
                    Cerrar caso
                  </Boton>
                </div>
              ) : null}
            </li>
          ))}
        </ul>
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
            Página {pagina + 1} de {Math.ceil(total / POR_PAGINA)}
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

      {resolviendo ? (
        <DialogoResolverCaso
          caso={resolviendo}
          alCerrar={() => setResolviendo(null)}
          alCompletar={(c) => {
            setMensaje(`Caso ${ETIQUETA_ESTADO_CASO[c.estado].toLowerCase()}.`)
            // Era el último caso de una página que no es la primera: con el filtro «Abiertos» esa
            // página queda vacía, así que se pasa a la anterior (antes decía «No hay casos
            // pendientes» aunque quedaran otros; revisión del 12-12-2026).
            if (estado === 'ABIERTO' && pagina > 0 && bandeja.datos?.filas.length === 1)
              setPagina((p) => p - 1)
            else bandeja.recargar()
          }}
        />
      ) : null}
    </div>
  )
}
