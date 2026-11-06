import { useState } from 'react'

import { Aviso } from '../../components/Aviso'
import { Boton } from '../../components/Boton'
import { Cargando } from '../../components/Cargando'
import { useConsulta } from '../../hooks/useConsulta'
import { plural } from '../../lib/plural'
import { servicioReportes, type FiltrosAuditoria } from '../../services/reportes'
import { ListaAuditoria } from './ListaAuditoria'

const POR_PAGINA = 25

type Fijos = Omit<FiltrosAuditoria, 'desde' | 'hasta' | 'limite' | 'desplazamiento'>

/**
 * Auditoría paginada con filtros fijos (una persona, una cuenta, un tema), para
 * la ficha del personal. El servidor sigue decidiendo qué puede ver cada uno.
 */
export function HistorialAuditoria({
  desde,
  hasta,
  filtros,
  vacio,
}: {
  desde: string
  hasta: string
  filtros: Fijos
  vacio: string
}) {
  const [pagina, setPagina] = useState(0)
  const consulta: FiltrosAuditoria = {
    desde,
    hasta,
    ...filtros,
    limite: POR_PAGINA,
    desplazamiento: pagina * POR_PAGINA,
  }
  const clave = JSON.stringify(consulta)
  // Al cambiar el periodo, vuelve a la primera página.
  const [claveFiltros, setClaveFiltros] = useState(`${desde}:${hasta}`)
  if (claveFiltros !== `${desde}:${hasta}`) {
    setClaveFiltros(`${desde}:${hasta}`)
    setPagina(0)
  }
  const datos = useConsulta(`historial-auditoria:${clave}`, (senal) =>
    desde && hasta ? servicioReportes.auditoria(consulta, senal) : Promise.resolve(null),
  )
  const total = datos.datos?.total ?? 0

  if (datos.error) return <Aviso tipo="error">{datos.error}</Aviso>
  if (datos.cargando && !datos.datos) return <Cargando texto="Cargando…" />
  if (!datos.datos) return null
  if (datos.datos.filas.length === 0) return <p className="text-sm text-texto-suave">{vacio}</p>
  return (
    <div className="flex flex-col gap-3">
      <ListaAuditoria filas={datos.datos.filas} />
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
