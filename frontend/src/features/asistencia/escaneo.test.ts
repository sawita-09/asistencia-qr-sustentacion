import { describe, expect, test } from 'vitest'

import type { HechoResumen, ResultadoAsistencia } from '../../types/asistencia'
import {
  describirResultado,
  esRepeticion,
  normalizarToken,
  procesarTecla,
  TECLADO_VACIO,
  tonoDeResultado,
} from './escaneo'

const TOKEN = 'ABCDEFGHIJKLMNOPQRSTUVWXY'

function resultado(
  cambios: Partial<HechoResumen>,
  r: ResultadoAsistencia['resultado'] = 'CONFIRMADO',
): ResultadoAsistencia {
  return {
    resultado: r,
    fecha: '2026-10-20',
    estudiante: {
      id: 'e',
      codigo: 'EST-000001',
      apellidos: 'Quispe',
      nombres: 'Ana',
      aula: null,
      proxima_aula: null,
    },
    hecho: {
      id: 'h',
      tipo: 'INGRESO',
      origen: 'QR',
      fecha: '2026-10-20',
      hora_observada: '07:31:00',
      registrada_en: '2026-10-20T12:31:00Z',
      clasificacion: 'PUNTUAL',
      motivo_codigo: null,
      nota: null,
      motivo: null,
      aula_id: 'a',
      aula: '1.º A',
      ...cambios,
    },
    estado: null,
  }
}

describe('lector USB (procesarTecla)', () => {
  test('acumula las teclas rápidas y entrega el token con Enter', () => {
    let estado = TECLADO_VACIO
    let t = 0
    for (const c of TOKEN.toLowerCase()) {
      estado = procesarTecla(estado, c, (t += 20)).estado
    }
    const { token } = procesarTecla(estado, 'Enter', t + 20)
    expect(token).toBe(TOKEN)
  })

  test('una pausa larga entre teclas (escritura humana) reinicia el buffer', () => {
    let estado = procesarTecla(TECLADO_VACIO, 'A', 0).estado
    estado = procesarTecla(estado, 'B', 1_000).estado
    expect(estado.buffer).toBe('B')
  })

  test('Enter con un buffer corto no entrega nada', () => {
    const estado = procesarTecla(TECLADO_VACIO, 'A', 0).estado
    expect(procesarTecla(estado, 'Enter', 10).token).toBeNull()
  })

  test('ignora teclas que no son letras ni dígitos', () => {
    const estado = procesarTecla(TECLADO_VACIO, 'Shift', 0).estado
    expect(estado.buffer).toBe('')
  })
})

describe('normalizarToken y repeticiones', () => {
  test('acepta solo tokens alfanuméricos de 20 a 64 caracteres', () => {
    expect(normalizarToken(` ${TOKEN.toLowerCase()} `)).toBe(TOKEN)
    expect(normalizarToken('https://ejemplo.pe/x')).toBeNull()
    expect(normalizarToken('CORTO')).toBeNull()
  })

  test('el mismo carnet en pocos segundos se ignora; después no', () => {
    const ultimos = new Map<string, number>([[TOKEN, 1_000]])
    expect(esRepeticion(TOKEN, 2_000, ultimos)).toBe(true)
    expect(esRepeticion(TOKEN, 6_000, ultimos)).toBe(false)
    expect(esRepeticion('OTRO', 1_100, ultimos)).toBe(false)
  })
})

describe('descripción del resultado (RF-ASI-02)', () => {
  test('puntual, tardanza, duplicado, manual y salida', () => {
    expect(describirResultado(resultado({}))).toBe('Puntual (07:31)')
    expect(describirResultado(resultado({ clasificacion: 'TARDANZA' }))).toBe('Tardanza (07:31)')
    expect(describirResultado(resultado({}, 'DUPLICADO'))).toBe(
      'Duplicado: ingreso ya registrado a las 07:31.',
    )
    expect(describirResultado(resultado({}, 'YA_REGISTRADO_MANUALMENTE'))).toBe(
      'Ya registrado manualmente: sin cambios.',
    )
    expect(
      describirResultado(
        resultado({ tipo: 'SALIDA_REGULAR', clasificacion: null, hora_observada: '14:50:00' }),
      ),
    ).toBe('Salida registrada (14:50)')
    expect(tonoDeResultado(resultado({}))).toBe('exito')
    expect(tonoDeResultado(resultado({ clasificacion: 'TARDANZA' }))).toBe('aviso')
    expect(tonoDeResultado(resultado({}, 'DUPLICADO'))).toBe('aviso')
  })

  test('advertencia al reemplazar un «Ausente» y presencia regularizada sin hecho (§7.5)', () => {
    const conAdvertencia = { ...resultado({}), advertencia: 'REEMPLAZA_AUSENTE_MANUAL' }
    expect(describirResultado(conAdvertencia)).toBe(
      'Puntual (07:31) Tenía un «Ausente» manual: se reemplazó por este ingreso.',
    )
    expect(tonoDeResultado(conAdvertencia)).toBe('aviso')

    const sinHecho = { ...resultado({}, 'YA_REGISTRADO_MANUALMENTE'), hecho: null }
    expect(describirResultado(sinHecho)).toBe('Ya registrado manualmente: sin cambios.')
    expect(tonoDeResultado(sinHecho)).toBe('aviso')
  })

  test('un ingreso rechazado por suspensión se muestra como rechazo, sin hecho', () => {
    const rechazado = {
      ...resultado({}, 'RECHAZADO'),
      hecho: null,
      rechazo: { codigo: 'suspension_activa', mensaje: 'Estudiante con suspensión activa' },
    }
    expect(describirResultado(rechazado)).toBe('Rechazado: Estudiante con suspensión activa.')
    expect(tonoDeResultado(rechazado)).toBe('peligro')
  })

  test('un ingreso manual sin hora conocida no muestra una hora inventada', () => {
    expect(describirResultado(resultado({ origen: 'MANUAL', hora_observada: null }))).toBe(
      'Puntual',
    )
  })
})
