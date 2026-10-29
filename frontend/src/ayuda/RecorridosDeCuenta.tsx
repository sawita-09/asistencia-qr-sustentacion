import type { CuentaActual } from '../types/acceso'

type Props = {
  cuenta: CuentaActual
  /** Pantalla de inicio del tipo de cuenta: el recorrido solo empieza ahí. */
  rutaInicio: '/' | '/familia'
  alNecesitarMenu?: (abierto: boolean) => void
}

/** Lanza los recorridos pendientes de la cuenta al primer ingreso (N-188). */
export function RecorridosDeCuenta(_props: Props) {
  return null
}
