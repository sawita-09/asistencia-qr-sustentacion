import { useConsulta } from '../../hooks/useConsulta'
import { servicioAlertas } from '../../services/alertas'
import type { Alerta, CifrasDia, CifrasJuntos } from '../../types/alertas'
import { TIPOS_PATRON } from '../../types/alertas'

/** Fecha (aaaa-mm-dd) → qué patrón la marca, para el calendario de la ficha (F18, RF-PAT-04). */
export type MarcasPatron = Record<string, string>

function agregar(marcas: MarcasPatron, fecha: string, texto: string) {
  const previo = marcas[fecha]
  if (!previo) marcas[fecha] = texto
  else if (!previo.split('; ').includes(texto)) {
    marcas[fecha] = `${previo}; ${texto.charAt(0).toLowerCase()}${texto.slice(1)}`
  }
}

/** Junta las fechas de los patrones (con sus cifras) y dice qué patrón marca cada una. */
export function marcasDePatrones(alertas: Alerta[]): MarcasPatron {
  const marcas: MarcasPatron = {}
  for (const a of alertas) {
    if (a.tipo === 'DIA_FALTAS' || a.tipo === 'DIA_TARDANZAS') {
      const c = a.cifras as unknown as CifrasDia | null
      for (const d of c?.dias ?? []) {
        const texto = `${a.tipo === 'DIA_FALTAS' ? 'Falta' : 'Tardanza'} del patrón de los ${d.nombre}`
        for (const f of d.fechas) agregar(marcas, f, texto)
      }
    } else if (a.tipo === 'FALTAN_JUNTOS') {
      const c = a.cifras as unknown as CifrasJuntos | null
      const nombres = new Map((a.companeros ?? []).map((o) => [o.id, o]))
      for (const o of c?.companeros ?? []) {
        const companero = nombres.get(o.estudiante_id)
        const quien = companero ? `${companero.apellidos}, ${companero.nombres}` : 'otro estudiante'
        for (const f of o.fechas) agregar(marcas, f, `Faltó el mismo día que ${quien}`)
      }
    }
  }
  return marcas
}

/**
 * Patrones abiertos del estudiante con sus cifras (el detalle de cada uno; suelen ser uno o
 * dos). El servidor decide qué ve cada rol: al tutor no le llega «faltan juntos».
 */
export function useMarcasPatron(estudianteId: string, activo: boolean): MarcasPatron {
  const consulta = useConsulta(`marcas-patron:${estudianteId}:${activo}`, async (senal) => {
    if (!activo) return {}
    const bandeja = await servicioAlertas.listar(
      { estado: 'ABIERTA', estudiante_id: estudianteId, limite: 20, desplazamiento: 0 },
      senal,
    )
    const patrones = bandeja.filas.filter((a) => TIPOS_PATRON.includes(a.tipo))
    const detalles = await Promise.all(patrones.map((a) => servicioAlertas.detalle(a.id, senal)))
    return marcasDePatrones(detalles)
  })
  return consulta.datos ?? {}
}
