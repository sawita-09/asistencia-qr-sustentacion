import { assertEquals, assertNotMatch } from '@std/assert'
import { type Aviso, componer, diaMes, TITULO } from './texto.ts'

const base: Omit<Aviso, 'tipo' | 'datos'> = {
  id: 'a1',
  correccion: false,
  estudiante_id: 'e1',
  nombre: 'Ana',
  fecha: '2026-10-23',
}
const texto = (tipo: Aviso['tipo'], datos: Aviso['datos'], correccion = false) =>
  componer({ ...base, tipo, datos, correccion }).cuerpo

Deno.test('fecha corta del día', () => assertEquals(diaMes('2026-10-03'), '03/10'))

Deno.test('ingreso con su clasificación (N-156)', () => {
  assertEquals(
    texto('INGRESO', { registro: 'INGRESO', hora: '07:42', clasificacion: 'TARDANZA' }),
    'Ana ingresó a las 07:42 · Tardanza',
  )
  assertEquals(
    texto('INGRESO', { registro: 'INGRESO', hora: '07:20', clasificacion: 'PUNTUAL' }),
    'Ana ingresó a las 07:20 · Puntual',
  )
  assertEquals(texto('INGRESO', { registro: 'INGRESO', clasificacion: 'PUNTUAL' }), 'Ana ingresó · Puntual')
})

Deno.test('presencia confirmada (N-146)', () => {
  assertEquals(
    texto('INGRESO', { registro: 'PRESENCIA_CONFIRMADA', clasificacion: 'PENDIENTE' }),
    'Ana asistió (puntualidad por confirmar)',
  )
})

Deno.test('ingreso de otro día: corrección con la fecha (N-154)', () => {
  assertEquals(
    texto('INGRESO', { registro: 'INGRESO', hora: '07:30', clasificacion: 'PUNTUAL' }, true),
    'Corrección: Ana ingresó el 23/10 a las 07:30 · Puntual',
  )
})

Deno.test('falta al cierre y correcciones (ejemplos de N-156)', () => {
  assertEquals(texto('CLASIFICACION', { clasificacion: 'FALTA' }), 'Ana: falta del 23/10')
  assertEquals(
    texto('CLASIFICACION', { clasificacion: 'JUSTIFICADA' }, true),
    'Corrección: Ana, falta justificada el 23/10',
  )
  assertEquals(
    texto('CLASIFICACION', { clasificacion: 'SIN_REGISTRO' }, true),
    'Corrección: Ana, aún sin registro el 23/10',
  )
})

Deno.test('movimientos, con la salida automática indicada como tal', () => {
  assertEquals(
    texto('MOVIMIENTO', { movimiento: 'SALIDA_TEMPORAL', hora: '10:15' }),
    'Ana salió temporalmente a las 10:15',
  )
  assertEquals(texto('MOVIMIENTO', { movimiento: 'RETORNO', hora: '11:20' }), 'Ana regresó a las 11:20')
  assertEquals(
    texto('MOVIMIENTO', { movimiento: 'SALIDA_AUTOMATICA', hora: '13:05' }),
    'Ana salió a las 13:05 (salida automática)',
  )
  assertEquals(
    texto('MOVIMIENTO', { movimiento: 'SALIDA_ANTICIPADA', hora: '10:15' }),
    'Ana tuvo una salida anticipada a las 10:15',
  )
})

Deno.test('anulación de un movimiento ya avisado (N-148)', () => {
  assertEquals(
    texto('MOVIMIENTO_ANULADO', { movimiento: 'SALIDA_TEMPORAL', hora: '10:15' }),
    'Corrección: se anuló la salida temporal de Ana de las 10:15 del 23/10',
  )
})

Deno.test('sin nombre de pila no inventa uno', () => {
  assertEquals(
    componer({ ...base, nombre: null, tipo: 'CLASIFICACION', datos: { clasificacion: 'FALTA' } }).cuerpo,
    'Su hijo o hija: falta del 23/10',
  )
})

Deno.test('abre el día del aviso (N-161) y la clasificación del día se reemplaza en el celular', () => {
  const n = componer({ ...base, tipo: 'CLASIFICACION', datos: { clasificacion: 'FALTA' } })
  assertEquals(n.titulo, TITULO)
  assertEquals(n.url, '/familia/estudiantes/e1?fecha=2026-10-23')
  assertEquals(n.etiqueta, 'dia-e1-2026-10-23')
  assertEquals(componer({ ...base, tipo: 'MOVIMIENTO', datos: { movimiento: 'RETORNO' } }).etiqueta, 'aviso-a1')
})

Deno.test('ningún texto lleva códigos internos', () => {
  for (
    const [tipo, datos] of [
      ['INGRESO', { registro: 'INGRESO', hora: '07:00', clasificacion: 'TARDANZA_JUSTIFICADA' }],
      ['CLASIFICACION', { clasificacion: 'PENDIENTE' }],
      ['MOVIMIENTO', { movimiento: 'CONFIRMACION_SALIDA', hora: '13:20' }],
    ] as const
  ) {
    assertNotMatch(texto(tipo, datos), /[A-Z]{3,}_|_[A-Z]{3,}/)
  }
})
