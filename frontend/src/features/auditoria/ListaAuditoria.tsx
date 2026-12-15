import { Bot } from 'lucide-react'
import type { ReactNode } from 'react'

import type { FilaAuditoria } from '../../types/reportes'
import { instanteLegible } from '../organizacion/formato'
import { describirAccion, type TemaAuditoria } from './acciones'
import { listarCambios, type Cambio } from './cambios'

/**
 * Registros de auditoría para un director (N-176): quién en negrita, qué hizo
 * en una frase y sobre qué; el motivo; «antes → después» como lista de
 * cambios; y los datos técnicos (código, entidad, request_id, JSON) plegados
 * para el CIST. La usan la pantalla de Auditoría y la ficha del personal.
 */
export function ListaAuditoria({ filas }: { filas: readonly FilaAuditoria[] }) {
  return (
    <ul className="flex flex-col gap-2">
      {filas.map((f) => (
        <Registro key={f.id} fila={f} />
      ))}
    </ul>
  )
}

function Registro({ fila }: { fila: FilaAuditoria }) {
  const accion = describirAccion(fila.accion)
  const sistema = fila.tipo_actor === 'SISTEMA'
  const cambios = listarCambios(fila.antes, fila.despues)
  const esModificacion = fila.antes != null && fila.despues != null
  const idFrase = `auditoria-${fila.id}`

  return (
    <li
      aria-labelledby={idFrase}
      className="flex flex-col gap-1.5 rounded-lg border border-borde bg-superficie p-3 text-sm"
    >
      <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1">
        <p id={idFrase} className="min-w-0 flex-1 text-texto">
          {sistema ? (
            <Bot
              className="mr-1 inline size-4 align-text-bottom text-texto-suave"
              aria-hidden="true"
            />
          ) : null}
          <strong className="font-semibold">
            {sistema ? 'Proceso automático' : (fila.actor ?? 'Cuenta borrada')}
          </strong>{' '}
          {accion.frase}
          {fila.objeto ? (
            <>
              {accion.sobre === undefined ? ' · ' : accion.sobre ? ` ${accion.sobre} ` : ' '}
              <span className="font-medium">{fila.objeto}</span>
            </>
          ) : null}
        </p>
        {accion.tema ? <InsigniaTema tema={accion.tema} /> : null}
      </div>
      <p className="text-xs text-texto-suave">
        <time dateTime={fila.ocurrido_en}>{instanteLegible(fila.ocurrido_en)}</time>
      </p>
      {fila.motivo ? (
        <p className="text-texto">
          <span className="font-medium">Motivo:</span> {fila.motivo}
        </p>
      ) : null}
      {cambios.length > 0 && esModificacion ? <ListaCambios cambios={cambios} comparar /> : null}
      {cambios.length > 0 && !esModificacion ? (
        <details>
          <summary className="cursor-pointer text-xs text-primario">
            {fila.despues != null ? 'Ver los datos registrados' : 'Ver los datos que tenía'}
          </summary>
          <ListaCambios cambios={cambios} comparar={false} />
        </details>
      ) : null}
      <details className="text-xs text-texto-suave">
        <summary className="cursor-pointer text-primario">Datos técnicos</summary>
        <dl className="mt-2 grid grid-cols-[minmax(0,1fr)] gap-1">
          <Dato titulo="Acción">
            <span className="font-mono">{fila.accion}</span>
          </Dato>
          {sistema && fila.actor ? <Dato titulo="Proceso">{fila.actor}</Dato> : null}
          <Dato titulo="Entidad">
            {fila.entidad}
            {fila.entidad_id ? <span className="font-mono"> · {fila.entidad_id}</span> : null}
          </Dato>
          {fila.request_id ? (
            <Dato titulo="Código de seguimiento">
              <span className="font-mono">{fila.request_id}</span>
            </Dato>
          ) : null}
          <Json titulo="Antes" valor={fila.antes} />
          <Json titulo="Después" valor={fila.despues} />
        </dl>
      </details>
    </li>
  )
}

function InsigniaTema({ tema }: { tema: TemaAuditoria }) {
  const Icono = tema.icono
  return (
    <span
      className={`inline-flex shrink-0 items-center gap-1 rounded px-2 py-0.5 text-xs font-medium ${tema.clase}`}
    >
      <Icono className="size-3.5" aria-hidden="true" />
      {tema.etiqueta}
    </span>
  )
}

function ListaCambios({ cambios, comparar }: { cambios: readonly Cambio[]; comparar: boolean }) {
  return (
    <ul
      aria-label="Cambios"
      className="mt-1 flex flex-col gap-0.5 rounded bg-fondo px-3 py-2 text-texto"
    >
      {/* Dos campos pueden tener la misma etiqueta («inicio» y «desde» → «Desde»): la posición
          desempata la clave (la lista no se reordena). */}
      {cambios.map((c, i) => (
        <li key={`${i}-${c.campo}`} aria-label={c.campo}>
          <span className="font-medium">{c.campo}:</span>{' '}
          {comparar ? (
            <>
              <span className="text-texto-suave">{c.antes ?? '(vacío)'}</span> →{' '}
              {c.despues ?? '(vacío)'}
            </>
          ) : (
            (c.despues ?? c.antes)
          )}
        </li>
      ))}
    </ul>
  )
}

function Dato({ titulo, children }: { titulo: string; children: ReactNode }) {
  return (
    <div>
      <dt className="inline font-medium">{titulo}: </dt>
      <dd className="inline break-words">{children}</dd>
    </div>
  )
}

function Json({ titulo, valor }: { titulo: string; valor: unknown }) {
  return (
    <div>
      <dt className="font-medium">{titulo}</dt>
      <dd>
        <pre className="overflow-x-auto rounded bg-fondo p-2">
          {JSON.stringify(valor, null, 2) ?? '—'}
        </pre>
      </dd>
    </div>
  )
}
