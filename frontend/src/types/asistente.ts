/** Contratos: backend/app/modules/assistant (F17, Base §6.17). */
export type TipoRespuesta =
  | 'respuesta'
  | 'elegir_estudiante'
  | 'no_entendida'
  | 'no_permitida'
  | 'sin_permiso'
  | 'sin_servicio'

/** Abre una pantalla con los datos ya puestos: nunca guarda nada (RF-ASE-05). */
export type Atajo = { texto: string; ruta: string }

export type Candidato = { id: string; nombre: string }

export type RespuestaAsistente = {
  tipo: TipoRespuesta
  intencion: string | null
  parametros: Record<string, unknown>
  texto: string
  lineas: string[]
  atajos: Atajo[]
  candidatos: Candidato[]
  sugerencias: string[]
  /** Para «me sirvió»; nulo si no se pudo registrar el uso. */
  uso_id: string | null
}
