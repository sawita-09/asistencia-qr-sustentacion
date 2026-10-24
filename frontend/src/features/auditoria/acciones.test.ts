// @vitest-environment node
/// <reference types="node" />
import { readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

import { describe, expect, test } from 'vitest'

import { ACCIONES, describirAccion, TEMAS, temaDeAccion } from './acciones'

const MIGRACIONES = fileURLToPath(new URL('../../../../supabase/migrations/', import.meta.url))
/** Comandos que se auditan con su propio nombre (`app.auditar(p_comando, …)`). */
const TEMAS_DINAMICOS = ['movimiento', 'vinculo']

/** Todos los códigos de acción que alguna migración puede escribir en la auditoría. */
function codigosAuditados(): { codigos: Set<string>; sinReconocer: string[] } {
  const codigos = new Set<string>()
  const sinReconocer: string[] = []
  for (const archivo of readdirSync(MIGRACIONES).filter((a) => a.endsWith('.sql'))) {
    const sql = readFileSync(MIGRACIONES + archivo, 'utf8')
    for (const m of sql.matchAll(/app\.auditar\(\s*'([a-z_]+\.[a-z_]+)'/g)) codigos.add(m[1]!)
    for (const m of sql.matchAll(/app\.auditar\(\s*case([\s\S]*?)\bend\s*,/g)) {
      for (const l of m[1]!.matchAll(/'([a-z_]+\.[a-z_]+)'/g)) codigos.add(l[1]!)
    }
    for (const m of sql.matchAll(
      new RegExp(`'((?:${TEMAS_DINAMICOS.join('|')})\\.[a-z_]+)'`, 'g'),
    )) {
      codigos.add(m[1]!)
    }
    // Cualquier otra forma de invocarla (salvo su propia definición) obliga a revisar esta prueba.
    for (const m of sql.matchAll(
      /app\.auditar\(\s*(?!'|case\b|p_comando\b|p_accion\b|text\b|\))(\S+)/g,
    )) {
      sinReconocer.push(`${archivo}: ${m[1]}`)
    }
  }
  return { codigos, sinReconocer }
}

describe('diccionario de acciones de la auditoría (N-176)', () => {
  const { codigos, sinReconocer } = codigosAuditados()

  test('la lectura de las migraciones encuentra las acciones', () => {
    expect(codigos.size).toBeGreaterThanOrEqual(92)
    expect(sinReconocer).toEqual([])
  })

  test('cada acción que la base puede auditar tiene su frase', () => {
    const faltan = [...codigos].filter((c) => !(c in ACCIONES)).sort()
    expect(faltan).toEqual([])
  })

  test('cada acción pertenece a un solo tema', () => {
    const prefijos = TEMAS.flatMap((t) => t.prefijos)
    expect(new Set(prefijos).size).toBe(prefijos.length)
    const sinTema = [...codigos].filter((c) => temaDeAccion(c) === null).sort()
    expect(sinTema).toEqual([])
  })

  test('una frase empieza en minúscula (va después del nombre de quien actuó)', () => {
    const mal = Object.entries(ACCIONES).filter(([, a]) => !/^[a-záéíóúñ]/.test(a.frase))
    expect(mal).toEqual([])
  })

  test('una acción desconocida se muestra de forma genérica, con su código', () => {
    const d = describirAccion('modulo.algo_nuevo')
    expect(d.conocida).toBe(false)
    expect(d.frase).toBe('realizó una acción («modulo.algo_nuevo»)')
    expect(d.tema).toBeNull()
  })

  test('una acción conocida trae su frase y su tema', () => {
    const d = describirAccion('asistencia.ingreso_manual')
    expect(d.conocida).toBe(true)
    expect(d.frase).toBe('registró el ingreso manual')
    expect(d.tema?.etiqueta).toBe('Asistencia')
    expect(describirAccion('sesion.inicio').tema?.etiqueta).toBe('Personal y sesiones')
  })
})
