import {
  Bot,
  ClipboardCheck,
  FilePenLine,
  GraduationCap,
  LockKeyhole,
  Settings2,
  Siren,
  TriangleAlert,
  UserCog,
  Users,
  type LucideIcon,
} from 'lucide-react'

/**
 * Diccionario de la auditoría (N-176): cada código de acción como una frase
 * para un director, agrupada por tema. La frase va después del nombre de
 * quien actuó («Luis Benites registró el ingreso manual de…»).
 *
 * Una prueba lee las migraciones y falla si aparece un código sin frase o sin
 * tema: al agregar una acción nueva en SQL, agrégala aquí.
 */

export type TemaAuditoria = {
  id: string
  etiqueta: string
  /** Lo que va antes del punto en el código de la acción (es lo que filtra la RPC). */
  prefijos: readonly string[]
  icono: LucideIcon
  /** Clases de los tokens de color (siempre acompañadas del texto del tema). */
  clase: string
}

export const TEMAS: readonly TemaAuditoria[] = [
  {
    id: 'asistencia',
    etiqueta: 'Asistencia',
    prefijos: ['asistencia', 'movimiento', 'permanencia', 'salida_automatica', 'estado_diario'],
    icono: ClipboardCheck,
    clase: 'bg-exito-suave text-exito',
  },
  {
    id: 'correcciones',
    etiqueta: 'Justificaciones y casos',
    prefijos: ['justificacion', 'caso_revision'],
    icono: FilePenLine,
    clase: 'bg-aviso-suave text-aviso',
  },
  {
    id: 'cierres',
    etiqueta: 'Cierres',
    prefijos: ['cierre_diario', 'cierre_mensual'],
    icono: LockKeyhole,
    clase: 'bg-primario-suave text-primario',
  },
  {
    id: 'estudiantes',
    etiqueta: 'Estudiantes y carnets',
    prefijos: ['estudiante', 'importacion', 'credencial', 'suspension'],
    icono: GraduationCap,
    clase: 'bg-rol-auxiliar-suave text-rol-auxiliar',
  },
  {
    id: 'personal',
    etiqueta: 'Personal y sesiones',
    prefijos: ['personal', 'sesion', 'asignacion_docente'],
    icono: UserCog,
    clase: 'bg-rol-docente-suave text-rol-docente',
  },
  {
    id: 'familias',
    etiqueta: 'Familias',
    prefijos: ['familia', 'vinculo', 'apoderado'],
    icono: Users,
    clase: 'bg-dia-feriado text-dia-feriado-texto',
  },
  {
    id: 'alertas',
    etiqueta: 'Alertas de asistencia',
    prefijos: ['alerta'],
    icono: Siren,
    clase: 'bg-peligro-suave text-peligro',
  },
  {
    id: 'asistente',
    etiqueta: 'Asistente IA',
    prefijos: ['asistente'],
    icono: Bot,
    clase: 'bg-info-suave text-info',
  },
  {
    id: 'incidencias',
    etiqueta: 'Incidencias',
    prefijos: ['incidencia'],
    icono: TriangleAlert,
    clase: 'bg-peligro-suave text-peligro',
  },
  {
    id: 'organizacion',
    etiqueta: 'Organización y configuración',
    prefijos: [
      'anio',
      'aula',
      'calendario',
      'horario',
      'bloqueo',
      'habilitacion',
      'institucion',
      'tarea',
    ],
    icono: Settings2,
    clase: 'bg-fondo text-texto-suave',
  },
]

/**
 * `sobre`: cómo se une la frase con el objeto («de Aguilar, Ana»). Vacío: solo
 * un espacio («invitó a» + nombre ya lo lleva en la frase). Sin `sobre`, el
 * objeto va después de un punto medio.
 */
export type Accion = { frase: string; sobre?: string }

const DE = 'de'

export const ACCIONES: Record<string, Accion> = {
  // Año escolar
  'anio.crear': { frase: 'creó el año escolar' },
  'anio.activar': { frase: 'activó el año escolar' },
  'anio.actualizar_fechas': { frase: 'cambió las fechas del año escolar' },
  'anio.en_cierre': { frase: 'pasó a «en cierre» el año escolar' },
  'anio.cerrar': { frase: 'cerró el año escolar' },
  'anio.reabrir': { frase: 'reabrió el año escolar' },
  'anio.exportar': { frase: 'exportó los reportes definitivos del año escolar' },
  'anio.limpiar': {
    frase: 'limpió el año escolar (registros borrados e instantáneas sin nombres)',
  },
  // Aulas, calendario, horarios, bloqueos, institución y tareas
  'aula.crear': { frase: 'creó el aula', sobre: '' },
  'aula.cambiar_estado': { frase: 'cambió el estado del aula', sobre: '' },
  'calendario.excepcion_crear': { frase: 'agregó un día especial al calendario' },
  'calendario.excepcion_eliminar': { frase: 'quitó un día especial del calendario' },
  'horario.version_crear': { frase: 'cambió el horario' },
  'horario.excepcion_crear': { frase: 'creó un horario especial para un día' },
  'horario.excepcion_eliminar': { frase: 'quitó un horario especial' },
  'bloqueo.crear': { frase: 'bloqueó una operación (ingreso, salida o retorno)' },
  'bloqueo.terminar': { frase: 'terminó un bloqueo de operaciones' },
  'habilitacion.crear': { frase: 'amplió el horario con una habilitación excepcional' },
  'habilitacion.anular': { frase: 'anuló una habilitación excepcional de horario' },
  'institucion.actualizar': { frase: 'actualizó los datos de la institución' },
  'institucion.conservacion': { frase: 'cambió la política de conservación de los años cerrados' },
  'tarea.configurar': { frase: 'configuró una tarea automática' },
  'tarea.ejecutar_ahora': { frase: 'ejecutó en ese momento una tarea automática' },
  // Personal, sesiones y asignaciones docentes
  'personal.primer_administrador': { frase: 'creó la primera cuenta de administrador' },
  'personal.registrar': { frase: 'invitó a', sobre: '' },
  'personal.reenviar_invitacion': { frase: 'reenvió la invitación a', sobre: '' },
  'personal.cancelar_invitacion': { frase: 'canceló la invitación de', sobre: '' },
  'personal.actualizar_datos': { frase: 'corrigió los nombres de', sobre: '' },
  'personal.actualizar_roles': { frase: 'cambió los roles de', sobre: '' },
  'personal.cambiar_estado': { frase: 'activó o desactivó la cuenta de', sobre: '' },
  'sesion.inicio': { frase: 'inició sesión' },
  'sesion.cierre': { frase: 'cerró sesión' },
  'asignacion_docente.crear': { frase: 'asignó un aula a un docente' },
  'asignacion_docente.terminar': { frase: 'terminó la asignación de un docente' },
  'asignacion_docente.anular': { frase: 'anuló una asignación docente registrada por error' },
  // Asistencia y movimientos
  'asistencia.ingreso': { frase: 'registró el ingreso con QR', sobre: DE },
  'asistencia.ingreso_manual': { frase: 'registró el ingreso manual', sobre: DE },
  'asistencia.ingreso_rechazado': {
    frase: 'intentó registrar un ingreso que fue rechazado',
    sobre: DE,
  },
  'asistencia.confirmar_presencia': {
    frase: 'confirmó la presencia (sin hora de ingreso)',
    sobre: DE,
  },
  'asistencia.salida': { frase: 'registró la salida', sobre: DE },
  'asistencia.confirmar_salida_automatica': { frase: 'confirmó la salida automática', sobre: DE },
  'asistencia.anular_ingreso': { frase: 'anuló el ingreso', sobre: DE },
  'asistencia.anular_hecho': { frase: 'anuló un registro ligado al ingreso anulado', sobre: DE },
  'asistencia.regularizar': { frase: 'corrigió la asistencia', sobre: DE },
  'movimiento.salida_anticipada': { frase: 'registró una salida anticipada', sobre: DE },
  'movimiento.salida_temporal': { frase: 'registró una salida temporal', sobre: DE },
  'movimiento.retorno': { frase: 'registró el retorno', sobre: DE },
  'movimiento.reingreso': { frase: 'registró el reingreso', sobre: DE },
  'movimiento.convertir_definitiva': {
    frase: 'convirtió en definitiva la salida temporal',
    sobre: DE,
  },
  'movimiento.anular': { frase: 'anuló un movimiento', sobre: DE },
  'permanencia.crear': { frase: 'registró una permanencia después de la salida' },
  'permanencia.quitar_estudiante': { frase: 'quitó a un estudiante de una permanencia' },
  'permanencia.anular': { frase: 'anuló una permanencia' },
  'salida_automatica.aula': { frase: 'registró la salida automática de un aula' },
  'estado_diario.recalcular_sin_asignacion': {
    frase: 'recalculó los días sin aula (mantenimiento)',
  },
  'estado_diario.recalcular_aula_vigente': {
    frase: 'pasó al aula vigente los días de un cambio de aula (mantenimiento)',
  },
  // Justificaciones y casos
  'justificacion.registrar': { frase: 'registró una justificación', sobre: 'para' },
  'justificacion.anular': { frase: 'anuló una justificación', sobre: DE },
  'caso_revision.abrir': { frase: 'abrió un caso en revisión', sobre: DE },
  'caso_revision.resolver': { frase: 'resolvió un caso en revisión', sobre: DE },
  // Cierres
  'cierre_diario.ejecutar': { frase: 'cerró el ingreso del día' },
  'cierre_diario.automatico': { frase: 'cerró el ingreso del día automáticamente' },
  'cierre_diario.deshacer': { frase: 'deshizo un cierre del día' },
  'cierre_mensual.ejecutar': { frase: 'cerró el mes' },
  'cierre_mensual.reabrir': { frase: 'reabrió el mes' },
  // Estudiantes, importación, carnets y suspensiones
  'estudiante.registrar': { frase: 'registró al estudiante', sobre: '' },
  'estudiante.incorporar': { frase: 'incorporó a un aula a', sobre: '' },
  'estudiante.cambiar_aula': { frase: 'cambió de aula a', sobre: '' },
  'estudiante.corregir_grado': { frase: 'corrigió el grado registrado por error de', sobre: '' },
  'estudiante.terminar_asignacion': { frase: 'terminó la asignación de aula', sobre: DE },
  'estudiante.corregir_datos': { frase: 'corrigió los datos', sobre: DE },
  'estudiante.documento_agregar': { frase: 'agregó un documento de identidad', sobre: 'a' },
  'estudiante.documento_corregir': { frase: 'corrigió el documento de identidad', sobre: DE },
  'importacion.confirmar': { frase: 'importó una nómina' },
  'importacion.compensar': { frase: 'deshizo (compensó) una nómina importada' },
  'credencial.emitir': { frase: 'emitió el carnet', sobre: DE },
  'credencial.reponer': { frase: 'repuso el carnet', sobre: DE },
  'suspension.registrar': { frase: 'registró una suspensión', sobre: DE },
  'suspension.levantar': { frase: 'levantó la suspensión', sobre: DE },
  'suspension.excepcion': { frase: 'autorizó una excepción a la suspensión', sobre: DE },
  // Familias y vínculos
  'familia.registrar': { frase: 'creó su cuenta de familia' },
  'familia.solicitar_vinculo': { frase: 'pidió vincularse con', sobre: '' },
  'familia.retirar_vinculo': { frase: 'retiró su solicitud de vínculo con', sobre: '' },
  'familia.avisos_activar': { frase: 'activó los avisos en un celular' },
  'familia.avisos_baja': { frase: 'desactivó los avisos de un celular' },
  'familia.borrar': { frase: 'borró la cuenta de familia de', sobre: '' },
  'familia.borrar_usuario_huerfano': { frase: 'borró un registro de familia que no se terminó' },
  'familia.reemplazar_sin_confirmar': { frase: 'reemplazó un registro de familia sin confirmar' },
  'vinculo.aprobar': { frase: 'aprobó el vínculo de un apoderado con', sobre: '' },
  'vinculo.rechazar': { frase: 'rechazó el vínculo de un apoderado con', sobre: '' },
  'vinculo.revocar': { frase: 'revocó el vínculo de un apoderado con', sobre: '' },
  'apoderado.telefono_cambiar': { frase: 'cambió su celular de apoderado' },
  'apoderado.datos_corregir': { frase: 'corrigió el nombre o el documento de un apoderado' },
  // Incidencias
  'incidencia.crear': { frase: 'reportó una incidencia', sobre: 'en' },
  'incidencia.editar': { frase: 'editó una incidencia', sobre: DE },
  'incidencia.anadir_nota': { frase: 'añadió una nota a una incidencia', sobre: DE },
  'incidencia.asumir': { frase: 'asumió una incidencia', sobre: DE },
  'incidencia.reasignar': { frase: 'reasignó una incidencia', sobre: DE },
  'incidencia.resolver': { frase: 'resolvió una incidencia', sobre: DE },
  'incidencia.cancelar': { frase: 'canceló una incidencia', sobre: DE },
  // Alertas de asistencia (F14)
  'alerta.revisar': { frase: 'marcó como revisada una alerta de asistencia', sobre: DE },
  'alerta.descartar': { frase: 'descartó una alerta de asistencia', sobre: DE },
  'alerta.recalcular': { frase: 'recalculó las alertas de asistencia' },
  'alerta.configurar': { frase: 'cambió el interruptor', sobre: DE },
  // Asistente IA (N-242): la auditoría no copia la frase.
  'asistente.corregir': { frase: 'corrigió lo que entendió el asistente en una pregunta' },
  'asistente.descargar_frases': { frase: 'descargó las frases corregidas del asistente' },
}

const TEMA_POR_PREFIJO = new Map(TEMAS.flatMap((t) => t.prefijos.map((p) => [p, t] as const)))

export function temaDeAccion(accion: string): TemaAuditoria | null {
  return TEMA_POR_PREFIJO.get(accion.split('.')[0] ?? '') ?? null
}

export type AccionDescrita = Accion & { tema: TemaAuditoria | null; conocida: boolean }

/** Una acción sin frase (de una fase nueva) se muestra con su código, nunca se oculta. */
export function describirAccion(accion: string): AccionDescrita {
  const conocida = ACCIONES[accion]
  return conocida
    ? { ...conocida, tema: temaDeAccion(accion), conocida: true }
    : { frase: `realizó una acción («${accion}»)`, tema: temaDeAccion(accion), conocida: false }
}
