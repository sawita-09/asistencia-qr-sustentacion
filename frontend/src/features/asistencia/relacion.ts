/** Exportación de la relación diaria a CSV (RF-ASI-11, N-07, RNF-17). */
import { ETIQUETA_CLASIFICACION, type RelacionDiaria } from '../../types/asistencia'
import { ABREVIATURA_TIPO_DOCUMENTO } from '../../types/estudiantes'
import { fechaLegible, horaCorta, instanteLegible } from '../organizacion/formato'

/** Celda CSV como texto: comillas dobladas y sin fórmulas (RNF-17). */
export function celdaCsv(valor: string | number | null | undefined): string {
  let texto = valor === null || valor === undefined ? '' : String(valor)
  if (/^[=+\-@\t\r]/.test(texto)) texto = `'${texto}`
  return `"${texto.replace(/"/g, '""')}"`
}

export function textoIngreso(ingreso: { hora: string | null; origen: string } | null): string {
  if (!ingreso) return ''
  const hora = ingreso.hora ? horaCorta(ingreso.hora) : 'sin hora'
  return `${hora} (${ingreso.origen === 'QR' ? 'QR' : 'manual'})`
}

export function textoSalida(
  salida: { hora: string | null; tipo: string; hora_programada?: string | null } | null,
): string {
  if (!salida) return ''
  // F10d: la salida automática no tiene hora observada; se distingue siempre (RF-SAL-07).
  if (salida.tipo === 'SALIDA_AUTOMATICA') {
    return `automática ${horaCorta(salida.hora_programada)} (sin confirmar)`
  }
  return `${salida.hora ? horaCorta(salida.hora) : 'sin hora'}${salida.tipo === 'SALIDA_MANUAL' ? ' (manual)' : ''}`
}

/** Relación diaria en CSV con la fecha y hora de generación. */
export function relacionACsv(relacion: RelacionDiaria, conDocumento: boolean): string {
  const cabecera = [
    'ID',
    ...(conDocumento ? ['Tipo doc.', 'N.º documento'] : []),
    'Apellidos',
    'Nombres',
    'Grado',
    'Sección',
    'Estado',
    'Ingreso',
    'Salida',
  ]
  const filas = relacion.filas.map((f) => [
    f.codigo,
    ...(conDocumento
      ? [
          f.documento ? (ABREVIATURA_TIPO_DOCUMENTO[f.documento.tipo] ?? f.documento.tipo) : '',
          f.documento?.numero ?? '',
        ]
      : []),
    f.apellidos,
    f.nombres,
    f.grado,
    f.seccion,
    ETIQUETA_CLASIFICACION[f.estado] ?? f.estado,
    textoIngreso(f.ingreso),
    textoSalida(f.salida),
  ])
  const titulo = [
    `Relación diaria del ${fechaLegible(relacion.fecha)} — generada el ${instanteLegible(relacion.generado_en)}`,
  ]
  return [titulo, cabecera, ...filas].map((f) => f.map(celdaCsv).join(';')).join('\r\n')
}
