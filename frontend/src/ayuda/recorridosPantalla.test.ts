// @vitest-environment node
/// <reference types="node" />
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { describe, expect, test } from 'vitest'

import { CAPITULOS } from './indice'
import { RECORRIDOS_PANTALLA, recorridoDePantalla } from './recorridosPantalla'

const FEATURES = fileURLToPath(new URL('../features/', import.meta.url))

/** Anclas `data-ayuda="…"` escritas en las pantallas (código, no pruebas). */
function anclasEnPantallas(): Map<string, number> {
  const conteo = new Map<string, number>()
  const recorrer = (carpeta: string) => {
    for (const nombre of readdirSync(carpeta)) {
      const ruta = join(carpeta, nombre)
      if (statSync(ruta).isDirectory()) recorrer(ruta)
      else if (nombre.endsWith('.tsx') && !nombre.includes('.test.')) {
        for (const m of readFileSync(ruta, 'utf8').matchAll(/(?:data-ayuda|ancla)="([^"]+)"/g)) {
          conteo.set(m[1]!, (conteo.get(m[1]!) ?? 0) + 1)
        }
      }
    }
  }
  recorrer(FEATURES)
  return conteo
}

describe('recorridos por pantalla (N-188, nivel 2)', () => {
  const clave = CAPITULOS.filter((c) => c.clave).map((c) => c.id)

  test('hay uno por cada pantalla clave y ninguno más', () => {
    expect(Object.keys(RECORRIDOS_PANTALLA).sort()).toEqual([...clave].sort())
  })

  test('entre 4 y 6 pasos, cortos, con anclas de la propia pantalla', () => {
    for (const [id, pasos] of Object.entries(RECORRIDOS_PANTALLA)) {
      expect(pasos.length, `${id}: pasos`).toBeGreaterThanOrEqual(4)
      expect(pasos.length, `${id}: pasos`).toBeLessThanOrEqual(6)
      for (const p of pasos) {
        expect(p.ancla, `${id}: ancla de la pantalla`).toMatch(
          new RegExp(`^pantalla:${id}:[a-z-]+$`),
        )
        expect(p.titulo.length, `${id}: título`).toBeGreaterThan(0)
        expect(p.texto.length, `${id}: texto`).toBeGreaterThan(40)
        expect(p.texto.length, `${id}: texto corto`).toBeLessThanOrEqual(230)
        expect(p.menu, `${id}: no usa el menú lateral`).toBeFalsy()
      }
    }
  })

  test('cada ancla está escrita exactamente una vez en el código de las pantallas', () => {
    const escritas = anclasEnPantallas()
    for (const [id, pasos] of Object.entries(RECORRIDOS_PANTALLA)) {
      for (const p of pasos) {
        expect(escritas.get(p.ancla), `${id}: «${p.ancla}» en una pantalla`).toBe(1)
      }
    }
    // Y ninguna ancla de pantalla queda huérfana (sin paso que la use).
    const usadas = new Set(
      Object.values(RECORRIDOS_PANTALLA).flatMap((ps) => ps.map((p) => p.ancla)),
    )
    for (const ancla of escritas.keys()) {
      if (ancla.startsWith('pantalla:'))
        expect(usadas.has(ancla), `«${ancla}» tiene paso`).toBe(true)
    }
  })

  test('se resuelve por la dirección, también con parámetros', () => {
    expect(recorridoDePantalla('/asistencia/escaner')).toBe(RECORRIDOS_PANTALLA['escaner'])
    expect(recorridoDePantalla('/estudiantes/abc-1')).toBe(RECORRIDOS_PANTALLA['ficha-estudiante'])
    expect(recorridoDePantalla('/familia')).toBe(RECORRIDOS_PANTALLA['mi-familia'])
    expect(recorridoDePantalla('/organizacion/horarios')).toBeUndefined()
    expect(recorridoDePantalla('/no-existe')).toBeUndefined()
  })
})
