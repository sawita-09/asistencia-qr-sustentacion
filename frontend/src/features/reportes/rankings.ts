/**
 * Rankings de estudiantes para las estadísticas (empates: orden alfabético) y
 * la consulta del detalle por estudiante de varias aulas: el servidor solo lo
 * da al consultar un aula. (Se llama `rankings` y no `destacados` porque Windows no distingue
 * mayúsculas en los nombres de archivo y confundía este módulo con `Destacados.tsx`.)
 */
import { useConsulta } from '../../hooks/useConsulta'
import { servicioReportes } from '../../services/reportes'
import type { Conteo } from '../../types/reportes'

export type ConRegistro = { id: string; nombre: string; conteo: Conteo }

const LOTE = 4

export type Grupo = { clave: string; titulo: string; estudiantes: ConRegistro[] }

export const tardanzas = (c: Conteo) => c.tardanzas + c.tardanzas_justificadas
const alfabetico = (a: ConRegistro, b: ConRegistro) =>
  a.nombre.localeCompare(b.nombre, 'es', { sensitivity: 'base' })

/** Mayor % (con días evaluables); luego más puntuales y menos tardanzas. */
export function mejorAsistencia(lista: ConRegistro[]): ConRegistro[] {
  return lista
    .filter((r) => r.conteo.porcentaje !== null)
    .sort(
      (a, b) =>
        (b.conteo.porcentaje ?? 0) - (a.conteo.porcentaje ?? 0) ||
        b.conteo.puntuales - a.conteo.puntuales ||
        tardanzas(a.conteo) - tardanzas(b.conteo) ||
        alfabetico(a, b),
    )
}

/** Más tardanzas (T + U), de mayor a menor; solo quien tiene alguna. */
export function masTardanzas(lista: ConRegistro[]): ConRegistro[] {
  return lista
    .filter((r) => tardanzas(r.conteo) > 0)
    .sort((a, b) => tardanzas(b.conteo) - tardanzas(a.conteo) || alfabetico(a, b))
}

/** Más faltas (F), de mayor a menor; solo quien tiene alguna. Las J no cuentan. */
export function masFaltas(lista: ConRegistro[]): ConRegistro[] {
  return lista
    .filter((r) => r.conteo.faltas > 0)
    .sort((a, b) => b.conteo.faltas - a.conteo.faltas || alfabetico(a, b))
}

/** Sin faltas con días evaluables: primero más puntuales, luego menos tardanzas. */
export function sinFaltas(lista: ConRegistro[]): ConRegistro[] {
  return lista
    .filter((r) => r.conteo.faltas === 0 && r.conteo.porcentaje !== null)
    .sort(
      (a, b) =>
        b.conteo.puntuales - a.conteo.puntuales ||
        tardanzas(a.conteo) - tardanzas(b.conteo) ||
        alfabetico(a, b),
    )
}

export type EstudiantesDeAula = {
  aula_id: string
  aula: string
  grado: number
  estudiantes: ConRegistro[]
}

/** Estadísticas por estudiante de varias aulas (de a 4 consultas a la vez). */
export function useEstudiantesDeAulas(
  aulas: { aula_id: string; aula: string }[] | null,
  desde: string,
  hasta: string,
) {
  const clave = aulas ? aulas.map((a) => a.aula_id).join(',') : ''
  return useConsulta(`destacados:${desde}:${hasta}:${clave}`, async (senal) => {
    if (!aulas || aulas.length === 0) return null
    const resultado: EstudiantesDeAula[] = []
    for (let i = 0; i < aulas.length; i += LOTE) {
      const lote = aulas.slice(i, i + LOTE)
      const respuestas = await Promise.all(
        lote.map((a) =>
          servicioReportes.estadisticas(
            { desde, hasta, alcance: 'AULA', aula_id: a.aula_id },
            senal,
          ),
        ),
      )
      respuestas.forEach((r, k) => {
        const aula = lote[k]!
        resultado.push({
          aula_id: aula.aula_id,
          aula: aula.aula,
          grado: r.grados[0]?.grado ?? Number(aula.aula[0]),
          estudiantes: (r.estudiantes ?? []).map((s) => ({
            id: s.estudiante_id,
            nombre: `${s.apellidos}, ${s.nombres}`,
            conteo: s,
          })),
        })
      })
    }
    return resultado
  })
}
