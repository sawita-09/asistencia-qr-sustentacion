import { tieneAlgunRol, useCuenta } from '../auth/contexto'
import { servicioOrganizacion } from '../services/organizacion'
import type { AsignacionDocente } from '../types/organizacion'
import { useConsulta } from './useConsulta'

export type AulaDocente = { id: string; nombre: string }
export type MisAulas = {
  /** Aulas de tutoría: ve el historial, el calendario, las alertas y los apoderados. */
  tutoria: AulaDocente[]
  /** Aulas donde solo dicta un curso: ve la asistencia de hoy (Base §5, «Hoy, asignación»). */
  curso: AulaDocente[]
}

/**
 * Separa las aulas vigentes de la docente en tutoría y curso (pedido de la responsable,
 * 05-12-2026: «¿cómo diferencia el aula en que es tutora de la que solo ve el día?»). Si es
 * tutora de un aula donde también dicta, cuenta como tutoría. `null` para el administrador y
 * el auxiliar (no tienen ese límite) y mientras carga. Es una guía de la interfaz: el servidor
 * aplica el ámbito.
 */
export function separarAulas(asignaciones: readonly AsignacionDocente[]): MisAulas {
  const vigentes = asignaciones.filter((a) => a.vigente || a.vigente_al_empezar)
  const porNombre = (x: AulaDocente, y: AulaDocente) => x.nombre.localeCompare(y.nombre, 'es')
  const unicas = (lista: AulaDocente[]) =>
    lista.filter((a, i) => lista.findIndex((b) => b.id === a.id) === i).sort(porNombre)
  const tutoria = unicas(
    vigentes
      .filter((a) => a.tipo === 'TUTORIA')
      .map((a) => ({ id: a.aula.id, nombre: a.aula.nombre })),
  )
  const curso = unicas(
    vigentes
      .filter((a) => a.tipo !== 'TUTORIA' && !tutoria.some((t) => t.id === a.aula.id))
      .map((a) => ({ id: a.aula.id, nombre: a.aula.nombre })),
  )
  return { tutoria, curso }
}

export function useMisAulas(): MisAulas | null {
  const cuenta = useCuenta()
  const soloDocente = !tieneAlgunRol(cuenta.roles, ['ADMIN', 'AUXILIAR'])
  const consulta = useConsulta(`mis-aulas:${cuenta.id}:${soloDocente}`, async (senal) =>
    soloDocente ? separarAulas(await servicioOrganizacion.misAsignacionesDocentes(senal)) : null,
  )
  return soloDocente ? (consulta.datos ?? null) : null
}

/** «1.º A · tu tutoría», «2.º A · solo hoy» en las listas de aulas de la docente. */
export function marcaAula(aulaId: string, misAulas: MisAulas | null): string {
  if (!misAulas) return ''
  if (misAulas.tutoria.some((a) => a.id === aulaId)) return ' · tu tutoría'
  if (misAulas.curso.some((a) => a.id === aulaId)) return ' · solo hoy'
  return ''
}
