import { ETIQUETA_ROL, type RolPersonal } from '../../types/acceso'
import { ETIQUETA_CLASIFICACION } from '../../types/asistencia'
import { ETIQUETA_ORIGEN, ETIQUETA_TIPO_HECHO } from '../../types/correcciones'
import { ETIQUETA_ESTADO_ANIO, ETIQUETA_TIPO_ASIGNACION } from '../../types/organizacion'
import { fechaLegible, instanteLegible } from '../organizacion/formato'

/**
 * «Antes → después» de la auditoría como lista de cambios (N-176). Los datos
 * en bruto (JSON e identificadores) quedan para «Datos técnicos».
 */
export type Cambio = { campo: string; antes: string | null; despues: string | null }

/** Nombres de campo que no se entienden solos. El resto se lee del propio nombre. */
const ETIQUETA_CAMPO: Record<string, string> = {
  clasificacion: 'Clasificación',
  clasificacion_final: 'Clasificación',
  resultado_base: 'Resultado del ingreso',
  inicio: 'Desde',
  fin: 'Hasta',
  desde: 'Desde',
  hasta: 'Hasta',
  anio: 'Año',
  seccion: 'Sección',
  correo: 'Correo',
  codigo: 'Código',
  hora_observada: 'Hora',
  minutos_retraso: 'Minutos de retraso',
  motivo_termino: 'Motivo del término',
  motivo_codigo: 'Motivo',
  motivo_anulacion: 'Motivo de la anulación',
  autoriza: 'Quién autoriza',
  limite_qr: 'Límite del QR',
  tolerancia_minutos: 'Tolerancia (minutos)',
  fecha_nacimiento: 'Fecha de nacimiento',
  numero: 'Número',
  nota: 'Nota',
  observacion: 'Observación',
  parentesco: 'Parentesco',
  verificacion: 'Verificación',
  autorizacion_escrita: 'Autorización escrita del padre, madre o tutor',
  anios_cerrados_conservados: 'Años cerrados que se conservan en línea',
  estudiantes: 'Estudiantes',
  aulas: 'Aulas',
  activacion_pendiente: 'Invitación sin activar',
}

/** Valores con etiqueta propia según el campo (un mismo código cambia de sentido). */
const VALORES_POR_CAMPO: Record<string, Record<string, string>> = {
  clasificacion: ETIQUETA_CLASIFICACION,
  clasificacion_final: ETIQUETA_CLASIFICACION,
  resultado_base: ETIQUETA_CLASIFICACION,
  origen: ETIQUETA_ORIGEN,
  tipo: { ...ETIQUETA_TIPO_HECHO, ...ETIQUETA_TIPO_ASIGNACION },
  roles: ETIQUETA_ROL satisfies Record<RolPersonal, string>,
  rol: ETIQUETA_ROL,
}
const ESTADOS: Record<string, string> = {
  ...ETIQUETA_ESTADO_ANIO,
  ACTIVA: 'Activa',
  INACTIVA: 'Desactivada',
  INHABILITADA: 'Inhabilitada',
}

/** Campos internos que un director no necesita (siguen en «Datos técnicos»). */
function esTecnico(clave: string): boolean {
  return (
    clave === 'id' ||
    clave.endsWith('_id') ||
    /_(en|por)$/.test(clave) ||
    [
      'request_id',
      'operation_id',
      'token_hash',
      'sesion_vence_en',
      'inactividad_segundos',
    ].includes(clave)
  )
}

function etiquetaCampo(clave: string): string {
  const conocida = ETIQUETA_CAMPO[clave]
  if (conocida) return conocida
  const texto = clave.replaceAll('_', ' ')
  return texto.charAt(0).toUpperCase() + texto.slice(1)
}

/** «EN_CIERRE» → «En cierre». */
function codigoLegible(codigo: string): string {
  const texto = codigo.toLowerCase().replaceAll('_', ' ')
  return texto.charAt(0).toUpperCase() + texto.slice(1)
}

function valorLegible(clave: string, valor: unknown): string | null {
  if (valor === null || valor === undefined || valor === '') return null
  if (typeof valor === 'boolean') return valor ? 'Sí' : 'No'
  if (typeof valor === 'number') return String(valor)
  if (Array.isArray(valor)) {
    const partes = valor.map((v) => valorLegible(clave, v)).filter((v): v is string => v !== null)
    return partes.length ? partes.join(', ') : null
  }
  if (typeof valor === 'object') {
    const objeto = valor as Record<string, unknown>
    for (const nombre of ['nombre', 'aula', 'nombres']) {
      if (typeof objeto[nombre] === 'string') {
        return nombre === 'nombres' && typeof objeto.apellidos === 'string'
          ? `${objeto.nombres} ${objeto.apellidos}`
          : (objeto[nombre] as string)
      }
    }
    return null
  }
  const texto = String(valor)
  const propia =
    VALORES_POR_CAMPO[clave]?.[texto] ?? (clave === 'estado' ? ESTADOS[texto] : undefined)
  if (propia) return propia
  if (/^\d{4}-\d{2}-\d{2}$/.test(texto)) return fechaLegible(texto)
  if (/^\d{4}-\d{2}-\d{2}T/.test(texto)) return instanteLegible(texto)
  if (/^\d{2}:\d{2}:\d{2}$/.test(texto)) return texto.slice(0, 5)
  if (/^[A-Z][A-Z0-9_]+$/.test(texto)) return codigoLegible(texto)
  return texto
}

function comoObjeto(valor: unknown): Record<string, unknown> | null {
  return valor !== null && typeof valor === 'object' && !Array.isArray(valor)
    ? (valor as Record<string, unknown>)
    : null
}

/**
 * Una modificación muestra solo lo que cambió; una creación, los datos
 * registrados (sin «antes»); un borrado, los que tenía (sin «después»).
 */
export function listarCambios(antes: unknown, despues: unknown): Cambio[] {
  const a = comoObjeto(antes)
  const d = comoObjeto(despues)
  if (!a && !d) return []
  const claves = [...new Set([...Object.keys(a ?? {}), ...Object.keys(d ?? {})])]
  const cambios: Cambio[] = []
  for (const clave of claves) {
    if (esTecnico(clave)) continue
    const valorAntes = a ? valorLegible(clave, a[clave]) : null
    const valorDespues = d ? valorLegible(clave, d[clave]) : null
    if (valorAntes === valorDespues) continue
    cambios.push({ campo: etiquetaCampo(clave), antes: valorAntes, despues: valorDespues })
  }
  return cambios
}
