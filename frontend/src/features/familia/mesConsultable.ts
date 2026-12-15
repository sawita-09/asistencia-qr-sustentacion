import { ErrorApi } from '../../services/api'
import { moverMes } from './presentacion'

/** Cuántos meses hacia atrás se prueba: vacaciones de enero y febrero, y marzo antes de empezar. */
const MESES_ATRAS = 3

/**
 * Pide el mes del calendario y, si cae fuera del año escolar consultable (`fuera_del_anio`), prueba
 * con los meses anteriores: en vacaciones se ve el último mes del año que terminó (decisión de la
 * responsable, revisión del 12-12-2026). Antes el calendario quedaba en error y sus botones de mes,
 * que están dentro, no aparecían. Devuelve también el mes que de verdad se muestra.
 */
export async function pedirMesConsultable<T>(
  mes: string,
  pedir: (mes: string) => Promise<T>,
): Promise<{ datos: T; mes: string }> {
  let actual = mes
  for (let intento = 0; ; intento += 1) {
    try {
      return { datos: await pedir(actual), mes: actual }
    } catch (error) {
      if (!(error instanceof ErrorApi) || error.codigo !== 'fuera_del_anio') throw error
      if (intento >= MESES_ATRAS) throw error
      actual = moverMes(actual, -1)
    }
  }
}
