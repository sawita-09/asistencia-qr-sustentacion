/**
 * Validación previa de los formularios de familia. La regla real la aplica el
 * servidor (N-99 a N-112); aquí solo se evita enviar lo que de seguro se rechazará.
 */
import type { DatosEstudiante, PerfilApoderado } from '../../types/familia'

export const ESTUDIANTE_VACIO: DatosEstudiante = {
  estudiante: '',
  fecha_nacimiento: '',
  grado: 0,
  seccion: '',
  parentesco: 'MADRE',
  parentesco_otro: null,
}

export const PERFIL_VACIO: Omit<PerfilApoderado, 'privacidad_version'> = {
  tipo_documento: 'DNI',
  numero_documento: '',
  telefono: '',
}

/** Quita espacios, puntos y guiones del celular y el prefijo +51. */
export function normalizarTelefono(valor: string): string {
  const digitos = valor.replace(/\D/g, '')
  return digitos.length === 11 && digitos.startsWith('51') ? digitos.slice(2) : digitos
}

export function validarEstudiante(datos: DatosEstudiante): string | null {
  if (!datos.estudiante.trim())
    return 'Indica el DNI, carné de extranjería, código o ID del carnet del estudiante.'
  if (!datos.fecha_nacimiento) return 'Indica la fecha de nacimiento del estudiante.'
  if (!datos.grado) return 'Elige el grado.'
  if (!/^[A-Za-z0-9]{1,3}$/.test(datos.seccion.trim())) return 'Indica la sección (por ejemplo, A).'
  if (datos.parentesco === 'OTRO' && (datos.parentesco_otro ?? '').trim().length < 3)
    return 'Indica el parentesco (al menos 3 caracteres).'
  return null
}

export function validarPerfil(perfil: Omit<PerfilApoderado, 'privacidad_version'>): string | null {
  const numero = perfil.numero_documento.trim()
  if (perfil.tipo_documento === 'DNI' && !/^\d{8}$/.test(numero))
    return 'Tu DNI debe tener 8 dígitos.'
  if (perfil.tipo_documento === 'CE' && !/^[0-9A-Za-z]{9,12}$/.test(numero))
    return 'Tu carné de extranjería debe tener de 9 a 12 letras o dígitos.'
  if (!/^9\d{8}$/.test(normalizarTelefono(perfil.telefono)))
    return 'Tu celular debe tener 9 dígitos y empezar con 9.'
  return null
}

/** Datos del estudiante listos para enviar. */
export function limpiarEstudiante(datos: DatosEstudiante): DatosEstudiante {
  return {
    ...datos,
    estudiante: datos.estudiante.trim(),
    seccion: datos.seccion.trim().toUpperCase(),
    parentesco_otro: datos.parentesco === 'OTRO' ? (datos.parentesco_otro ?? '').trim() : null,
  }
}
