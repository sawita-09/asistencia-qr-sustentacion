import { useConsulta } from '../../hooks/useConsulta'
import { servicioAlertas } from '../../services/alertas'
import type { Alerta, BandejaAlertas, CifrasDia, CifrasJuntos } from '../../types/alertas'
import { TIPOS_PATRON } from '../../types/alertas'

/** Fecha (aaaa-mm-dd) → qué patrón la marca, para el calendario de la ficha (F18, RF-PAT-04). */
export type MarcasPatron = Record<string, string>

function agregar(marcas: MarcasPatron, fecha: string, texto: string) {
  const previo = marcas[fecha]
  if (!previo) {
    marcas[fecha] = texto
    return
  }
  // Los textos siguientes van en minúscula; se compara sin mayúsculas para no repetirlos.
  const repetido = previo.split('; ').some((t) => t.toLowerCase() === texto.toLowerCase())
  if (!repetido) marcas[fecha] = `${previo}; ${texto.charAt(0).toLowerCase()}${texto.slice(1)}`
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
 * Alertas abiertas de un estudiante, para su ficha: las usan el bloque de alertas y las marcas
 * del calendario con una sola petición. Con `activo` en falso (quien no ve alertas) no se llama
 * a la API. El servidor decide qué ve cada rol: al tutor no le llega «faltan juntos».
 */
export function useAlertasEstudiante(estudianteId: string, activo: boolean) {
  return useConsulta(`alertas-estudiante:${estudianteId}:${activo}`, (senal) =>
    activo
      ? servicioAlertas.listar(
          { estado: 'ABIERTA', estudiante_id: estudianteId, limite: 20, desplazamiento: 0 },
          senal,
        )
      : Promise.resolve<BandejaAlertas>({
          total: 0,
          abiertas: 0,
          limite: 20,
          desplazamiento: 0,
          filas: [],
        }),
  )
}

/**
 * Marcas del calendario a partir de las alertas abiertas: pide el detalle (con cifras) de cada
 * patrón, que suelen ser uno o dos. Se recalculan cuando cambian las alertas (p. ej. al revisar).
 */
export function useMarcasPatron(filas: Alerta[] | null | undefined): MarcasPatron {
  const patrones = (filas ?? []).filter((a) => TIPOS_PATRON.includes(a.tipo))
  const clave = patrones.map((a) => `${a.id}:${a.actualizaciones}`).join(',')
  const consulta = useConsulta(`marcas-patron:${clave}`, async (senal) => {
    if (patrones.length === 0) return {}
    const detalles = await Promise.all(patrones.map((a) => servicioAlertas.detalle(a.id, senal)))
    return marcasDePatrones(detalles)
  })
  return consulta.datos ?? {}
}
