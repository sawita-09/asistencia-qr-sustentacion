import type {
  MedioRegla,
  OperacionRegla,
  ReglaOperativa,
  ReglasOperativas,
} from '../types/reglasOperativas'
import { solicitar } from './api'

export type DatosRegla = {
  operacion: OperacionRegla
  medio: MedioRegla
  alcance: 'INSTITUCION' | 'GRADO' | 'AULA'
  grado: number | null
  aula_id: string | null
  /** Nulo = desde ahora. */
  desde: string | null
  hasta: string | null
  motivo: string
}

const conOperacion = (operationId: string, datos: object) => ({
  cuerpo: { operation_id: operationId, ...datos },
})

/** Contratos: backend/app/modules/operational_rules/router.py. Gestionar: solo ADMIN. */
export const servicioReglas = {
  listar: (senal?: AbortSignal) =>
    solicitar<ReglasOperativas>('GET', '/bloqueos-y-habilitaciones', { senal }),
  bloquear: (operationId: string, datos: DatosRegla) =>
    solicitar<ReglaOperativa>('POST', '/bloqueos', conOperacion(operationId, datos)),
  terminarBloqueo: (operationId: string, id: string, motivo: string) =>
    solicitar<ReglaOperativa>(
      'POST',
      `/bloqueos/${encodeURIComponent(id)}/terminar`,
      conOperacion(operationId, { motivo }),
    ),
  habilitar: (operationId: string, datos: DatosRegla) =>
    solicitar<ReglaOperativa>('POST', '/habilitaciones', conOperacion(operationId, datos)),
  anularHabilitacion: (operationId: string, id: string, motivo: string) =>
    solicitar<ReglaOperativa>(
      'POST',
      `/habilitaciones/${encodeURIComponent(id)}/anular`,
      conOperacion(operationId, { motivo }),
    ),
}
