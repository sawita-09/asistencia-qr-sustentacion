import { describe, expect, test } from 'vitest'

import {
  ESTUDIANTE_VACIO,
  limpiarEstudiante,
  normalizarTelefono,
  validarEstudiante,
  validarPerfil,
} from './reglas'

const HIJO = {
  ...ESTUDIANTE_VACIO,
  estudiante: '70000001',
  fecha_nacimiento: '2012-05-01',
  grado: 1,
  seccion: 'a',
}

describe('reglas de familia', () => {
  test('el celular admite espacios, guiones y el prefijo +51 (N-110)', () => {
    expect(normalizarTelefono('+51 987-654-321')).toBe('987654321')
    expect(normalizarTelefono('987 654 321')).toBe('987654321')
  })

  test('validarEstudiante pide los cuatro datos y el parentesco (N-99, N-111)', () => {
    expect(validarEstudiante(HIJO)).toBeNull()
    expect(validarEstudiante({ ...HIJO, estudiante: ' ' })).toMatch(/DNI/)
    expect(validarEstudiante({ ...HIJO, fecha_nacimiento: '' })).toMatch(/nacimiento/)
    expect(validarEstudiante({ ...HIJO, grado: 0 })).toMatch(/grado/)
    expect(validarEstudiante({ ...HIJO, seccion: 'ABCD' })).toMatch(/sección/)
    expect(validarEstudiante({ ...HIJO, parentesco: 'OTRO', parentesco_otro: 'x' })).toMatch(
      /parentesco/,
    )
  })

  test('validarPerfil: DNI de 8 dígitos o CE, y celular que empieza con 9 (N-109, N-110)', () => {
    const perfil = {
      tipo_documento: 'DNI' as const,
      numero_documento: '41234567',
      telefono: '987654321',
    }
    expect(validarPerfil(perfil)).toBeNull()
    expect(validarPerfil({ ...perfil, numero_documento: '4123456' })).toMatch(/DNI/)
    expect(
      validarPerfil({ ...perfil, tipo_documento: 'CE', numero_documento: '001234567' }),
    ).toBeNull()
    expect(validarPerfil({ ...perfil, telefono: '887654321' })).toMatch(/celular/)
  })

  test('limpiarEstudiante pone la sección en mayúscula y descarta el texto de «Otro»', () => {
    expect(limpiarEstudiante({ ...HIJO, parentesco_otro: 'Madrina' })).toMatchObject({
      seccion: 'A',
      parentesco_otro: null,
    })
  })
})
