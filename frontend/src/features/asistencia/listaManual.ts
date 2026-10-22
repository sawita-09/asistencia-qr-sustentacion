/** Reglas puras de la lista del registro manual (solo presentación; la clasificación la decide el servidor). */
import type { FilaRelacion } from '../../types/asistencia'

export type ModoManual = 'INGRESO' | 'SALIDA'
export type Mostrar = 'PENDIENTES' | 'REGISTRADOS' | 'TODOS'

/** ¿La fila ya tiene lo que este modo registra? (ingreso, o salida). */
export function yaRegistrado(fila: FilaRelacion, modo: ModoManual): boolean {
  return modo === 'INGRESO'
    ? fila.ingreso !== null || esPresenciaFijada(fila)
    : fila.salida !== null
}

/** Presencia regularizada a mano: cuenta como ingreso aunque no haya hecho. */
function esPresenciaFijada(fila: FilaRelacion): boolean {
  return (
    fila.origen === 'REGULARIZACION' &&
    ['PUNTUAL', 'TARDANZA', 'TARDANZA_JUSTIFICADA'].includes(fila.estado)
  )
}

/**
 * ¿Se le puede registrar algo en este modo? La salida exige ingreso previo y que
 * el estudiante no esté fuera con una salida temporal (N-51: primero su retorno).
 */
export function admiteRegistro(fila: FilaRelacion, modo: ModoManual): boolean {
  if (fila.estado === 'NO_LECTIVO') return false
  if (modo === 'INGRESO') return !yaRegistrado(fila, 'INGRESO')
  return (
    yaRegistrado(fila, 'INGRESO') && fila.salida === null && fila.permanencia !== 'FUERA_TEMPORAL'
  )
}

function normalizar(texto: string): string {
  return texto
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .trim()
}

export function filtrarFilas(
  filas: FilaRelacion[],
  opciones: { modo: ModoManual; mostrar: Mostrar; texto: string },
): FilaRelacion[] {
  const buscado = normalizar(opciones.texto)
  return filas.filter((f) => {
    if (f.estado === 'NO_LECTIVO') return opciones.mostrar === 'TODOS'
    if (opciones.mostrar === 'PENDIENTES' && !admiteRegistro(f, opciones.modo)) return false
    if (opciones.mostrar === 'REGISTRADOS' && !yaRegistrado(f, opciones.modo)) return false
    if (!buscado) return true
    return [`${f.apellidos} ${f.nombres}`, f.codigo, f.documento?.numero ?? ''].some((t) =>
      normalizar(t).includes(buscado),
    )
  })
}

export type GrupoAula = { aula_id: string; aula: string; filas: FilaRelacion[] }

/** Agrupa por aula (en orden de grado y sección) y ordena a los estudiantes alfabéticamente. */
export function agruparPorAula(filas: FilaRelacion[]): GrupoAula[] {
  const grupos = new Map<string, GrupoAula & { grado: number; seccion: string }>()
  for (const f of filas) {
    const grupo = grupos.get(f.aula_id) ?? {
      aula_id: f.aula_id,
      aula: f.aula,
      grado: f.grado,
      seccion: f.seccion,
      filas: [],
    }
    grupo.filas.push(f)
    grupos.set(f.aula_id, grupo)
  }
  const orden = new Intl.Collator('es', { sensitivity: 'base' })
  return [...grupos.values()]
    .sort((a, b) => a.grado - b.grado || orden.compare(a.seccion, b.seccion))
    .map(({ aula_id, aula, filas: lista }) => ({
      aula_id,
      aula,
      filas: [...lista].sort(
        (a, b) => orden.compare(a.apellidos, b.apellidos) || orden.compare(a.nombres, b.nombres),
      ),
    }))
}

const HORA_LIMA = new Intl.DateTimeFormat('en-GB', {
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
  timeZone: 'America/Lima',
})

/** Hora actual en Lima (HH:MM): la que observa quien marca «salida ahora». */
export function horaActualLima(ahora: Date = new Date()): string {
  return HORA_LIMA.format(ahora)
}
