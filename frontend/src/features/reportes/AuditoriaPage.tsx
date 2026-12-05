import { ScrollText } from 'lucide-react'
import { useState } from 'react'

import { useCuenta } from '../../auth/contexto'
import { Aviso } from '../../components/Aviso'
import { Boton } from '../../components/Boton'
import { Campo } from '../../components/Campo'
import { Cargando } from '../../components/Cargando'
import { Selector } from '../../components/Selector'
import { useConsulta } from '../../hooks/useConsulta'
import { plural } from '../../lib/plural'
import { servicioPersonal } from '../../services/personal'
import { servicioReportes } from '../../services/reportes'
import { TEMAS } from '../auditoria/acciones'
import { ListaAuditoria } from '../auditoria/ListaAuditoria'
import { hoyIso } from '../organizacion/formato'

const POR_PAGINA = 25
/** Valor del selector de persona para «Procesos automáticos». */
const SISTEMA = 'sistema'

/**
 * Consulta de auditoría (RF-AUD-01, N-176): quién hizo qué, sobre qué, cuándo,
 * con qué motivo y qué cambió, en palabras. El administrador ve toda la
 * institución y filtra por persona; el auxiliar, solo lo suyo (lo decide el
 * servidor: la pantalla solo oculta el filtro).
 */
export function AuditoriaPage() {
  const cuenta = useCuenta()
  const esAdmin = cuenta.roles.includes('ADMIN')
  const [desde, setDesde] = useState(hoyIso())
  const [hasta, setHasta] = useState(hoyIso())
  const [tema, setTema] = useState('')
  const [persona, setPersona] = useState('')
  const [pagina, setPagina] = useState(0)
  const filtros = {
    desde,
    hasta,
    temas: TEMAS.find((t) => t.id === tema)?.prefijos,
    actor_id: persona && persona !== SISTEMA ? persona : undefined,
    sistema: persona === SISTEMA,
    limite: POR_PAGINA,
    desplazamiento: pagina * POR_PAGINA,
  }
  const datos = useConsulta(`auditoria:${JSON.stringify(filtros)}`, (senal) =>
    desde && hasta ? servicioReportes.auditoria(filtros, senal) : Promise.resolve(null),
  )
  // Para el filtro por persona (solo el administrador; la lista del personal es suya).
  const personal = useConsulta(`auditoria:personal:${esAdmin}`, async (senal) => {
    if (!esAdmin) return []
    const pagina = await servicioPersonal.listar({ limite: 100, desplazamiento: 0 }, senal)
    return [...pagina.filas].sort((a, b) =>
      `${a.apellidos} ${a.nombres}`.localeCompare(`${b.apellidos} ${b.nombres}`, 'es'),
    )
  })
  const total = datos.datos?.total ?? 0

  function filtrar(cambio: () => void) {
    cambio()
    setPagina(0)
  }

  return (
    <div className="mx-auto flex max-w-pagina flex-col gap-5">
      <div>
        <h1 className="flex items-center gap-2 text-2xl font-semibold text-texto">
          <ScrollText className="size-6" aria-hidden="true" />
          Auditoría
        </h1>
        <p className="mt-1 text-sm text-texto-suave">
          Cada cambio registrado: quién lo hizo, sobre qué, cuándo, con qué motivo y qué valores
          cambiaron.
          {esAdmin ? null : ' Ves solo lo que tú registraste.'}
        </p>
      </div>
      <section
        aria-label="Filtros"
        className={`grid gap-3 rounded-lg border border-borde bg-superficie p-4 sm:grid-cols-2 ${
          esAdmin ? 'lg:grid-cols-4' : 'lg:grid-cols-3'
        }`}
      >
        <Campo
          etiqueta="Desde"
          type="date"
          value={desde}
          onChange={(e) => filtrar(() => setDesde(e.target.value))}
        />
        <Campo
          etiqueta="Hasta"
          type="date"
          min={desde}
          value={hasta}
          onChange={(e) => filtrar(() => setHasta(e.target.value))}
        />
        <Selector
          etiqueta="Tema"
          value={tema}
          onChange={(e) => filtrar(() => setTema(e.target.value))}
        >
          <option value="">Todos los temas</option>
          {TEMAS.map((t) => (
            <option key={t.id} value={t.id}>
              {t.etiqueta}
            </option>
          ))}
        </Selector>
        {esAdmin ? (
          <Selector
            etiqueta="Persona"
            value={persona}
            onChange={(e) => filtrar(() => setPersona(e.target.value))}
          >
            <option value="">Todas las personas</option>
            <option value={SISTEMA}>Procesos automáticos</option>
            {(personal.datos ?? []).map((p) => (
              <option key={p.id} value={p.id}>
                {p.apellidos}, {p.nombres}
              </option>
            ))}
          </Selector>
        ) : null}
      </section>
      {personal.error ? <Aviso tipo="error">{personal.error}</Aviso> : null}
      {datos.error ? <Aviso tipo="error">{datos.error}</Aviso> : null}
      {datos.cargando && !datos.datos ? <Cargando texto="Cargando…" /> : null}
      {datos.datos && datos.datos.filas.length === 0 ? (
        <p className="text-sm text-texto-suave">No hay registros con esos filtros.</p>
      ) : null}
      {datos.datos && datos.datos.filas.length > 0 ? (
        <ListaAuditoria filas={datos.datos.filas} />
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
