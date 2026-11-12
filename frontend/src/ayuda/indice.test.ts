// @vitest-environment node
/// <reference types="node" />
import { readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

import { describe, expect, test } from 'vitest'

import type { CuentaActual } from '../types/acceso'
import { CAPITULOS, GRUPOS_AYUDA, capituloDeRuta, capitulosVisibles } from './indice'

const APP = fileURLToPath(new URL('../App.tsx', import.meta.url))
const CARPETA = fileURLToPath(new URL('./capitulos/', import.meta.url))
const CAPTURAS = fileURLToPath(new URL('../../public/capturas/', import.meta.url))

/** Archivos PNG de `public/capturas/` (ninguno si la carpeta aún no existe). */
function capturasExistentes(): string[] {
  try {
    return readdirSync(CAPTURAS).filter((a) => a.endsWith('.png'))
  } catch {
    return []
  }
}

/** Secciones fijas de todo capítulo (F15b, N-187). */
const SECCIONES = ['## Para qué sirve', '## Quién puede usarla', '## Paso a paso']

/** Rutas declaradas en `App.tsx`, salvo la comodín y las de la propia ayuda. */
function rutasDeLaAplicacion(): string[] {
  const app = readFileSync(APP, 'utf8')
  const rutas = [...app.matchAll(/path="([^"]+)"/g)].map((m) => m[1]!)
  // Inicio se declara como `<Route index>`.
  if (/<Route index /.test(app)) rutas.push('/')
  return rutas.filter((r) => r !== '*' && !/^\/(familia\/)?ayuda/.test(r))
}

function cuenta(datos: Partial<CuentaActual>): CuentaActual {
  return {
    id: 'c1',
    tipo: 'PERSONAL',
    nombres: 'Ana',
    apellidos: 'Prueba',
    correo: null,
    roles: [],
    apoderado: false,
    sesion_vence_en: '2026-10-28T12:00:00Z',
    ...datos,
  }
}

describe('índice de la ayuda (RF-AYU-01)', () => {
  const rutas = rutasDeLaAplicacion()

  test('App.tsx declara rutas', () => {
    expect(rutas.length).toBeGreaterThan(40)
  })

  test('toda ruta de la aplicación tiene exactamente un capítulo', () => {
    const sinCapitulo = rutas.filter(
      (r) => CAPITULOS.filter((c) => c.rutas.includes(r)).length !== 1,
    )
    expect(sinCapitulo).toEqual([])
  })

  test('todo capítulo apunta a rutas que existen', () => {
    const inexistentes = CAPITULOS.flatMap((c) => c.rutas.filter((r) => !rutas.includes(r)))
    expect(inexistentes).toEqual([])
  })

  test('cada capítulo tiene su archivo Markdown con título y nada sobra en la carpeta', () => {
    const archivos = readdirSync(CARPETA).filter((a) => a.endsWith('.md'))
    expect(archivos.sort()).toEqual(CAPITULOS.map((c) => `${c.id}.md`).sort())
    for (const c of CAPITULOS) {
      const texto = readFileSync(`${CARPETA}${c.id}.md`, 'utf8')
      expect(texto.startsWith(`# ${c.titulo}\n`), `${c.id}.md empieza con "# ${c.titulo}"`).toBe(
        true,
      )
      expect(texto.trim().split('\n').length, `${c.id}.md tiene contenido`).toBeGreaterThan(3)
    }
  })

  test('todo capítulo tiene las secciones fijas, en orden, y un mínimo de contenido (F15b)', () => {
    for (const c of CAPITULOS) {
      const texto = readFileSync(`${CARPETA}${c.id}.md`, 'utf8')
      let posicion = -1
      for (const seccion of SECCIONES) {
        const donde = texto.indexOf(`\n${seccion}\n`)
        expect(donde, `${c.id}.md tiene «${seccion}» después de la anterior`).toBeGreaterThan(
          posicion,
        )
        posicion = donde
      }
      const palabras = texto.split(/\s+/).filter((p) => p.length > 0).length
      expect(palabras, `${c.id}.md tiene al menos 120 palabras`).toBeGreaterThanOrEqual(120)
    }
  })

  test('las pantallas clave llevan su captura (y existe); las demás, ninguna (F15b)', () => {
    const existentes = new Set(capturasExistentes())
    for (const c of CAPITULOS) {
      const texto = readFileSync(`${CARPETA}${c.id}.md`, 'utf8')
      const imagenes = [...texto.matchAll(/!\[([^\]]*)\]\(([^)\s]+)\)/g)]
      if (!c.clave) {
        expect(imagenes, `${c.id}.md no lleva imágenes`).toEqual([])
        continue
      }
      expect(imagenes.length, `${c.id}.md lleva al menos una captura`).toBeGreaterThan(0)
      for (const imagen of imagenes) {
        const alt = imagen[1]!
        const src = imagen[2]!
        expect(alt, `${c.id}.md: texto alternativo`).not.toBe('')
        expect(src, `${c.id}.md: captura propia`).toMatch(
          new RegExp(`^/capturas/${c.id}(-[a-z]+)?\\.png$`),
        )
        expect(
          existentes.has(src.slice('/capturas/'.length)),
          `${src} existe en public/capturas`,
        ).toBe(true)
      }
    }
  })

  test('identificadores únicos y grupos conocidos', () => {
    expect(new Set(CAPITULOS.map((c) => c.id)).size).toBe(CAPITULOS.length)
    for (const c of CAPITULOS) expect(GRUPOS_AYUDA).toContain(c.grupo)
    for (const c of CAPITULOS) expect(c.id).toMatch(/^[a-z0-9-]+$/)
  })

  test('los capítulos públicos son también de familia', () => {
    expect(CAPITULOS.filter((c) => c.publico && !c.familia)).toEqual([])
  })
})

describe('capítulo de una dirección (botón «?»)', () => {
  test('resuelve rutas con parámetros', () => {
    expect(capituloDeRuta('/estudiantes/9f1c')?.id).toBe('ficha-estudiante')
    expect(capituloDeRuta('/estudiantes')?.id).toBe('estudiantes')
    expect(capituloDeRuta('/organizacion/horarios')?.id).toBe('horarios')
    expect(capituloDeRuta('/mi-familia')?.id).toBe('mi-familia')
    expect(capituloDeRuta('/familia')?.id).toBe('mi-familia')
  })

  test('una dirección fija gana a un patrón con parámetro', () => {
    // «Importar nóminas» abría la ayuda y el recorrido de la ficha del estudiante.
    expect(capituloDeRuta('/estudiantes/importar')?.id).toBe('importar-nominas')
    expect(capituloDeRuta('/estudiantes/importar/lotes')?.id).toBe('importar-nominas')
    expect(capituloDeRuta('/estudiantes/importar/')?.id).toBe('importar-nominas')
    // Toda dirección sin parámetros abre su propio capítulo.
    const cruzadas = CAPITULOS.flatMap((c) =>
      c.rutas
        .filter((ruta) => !ruta.includes(':'))
        .filter((ruta) => capituloDeRuta(ruta)?.id !== c.id)
        .map((ruta) => `${ruta} → ${capituloDeRuta(ruta)?.id}`),
    )
    expect(cruzadas).toEqual([])
  })

  test('sin capítulo para direcciones desconocidas', () => {
    expect(capituloDeRuta('/no-existe')).toBeUndefined()
  })
})

describe('capítulos visibles según quién entra', () => {
  test('sin sesión: solo los públicos', () => {
    const ids = capitulosVisibles(null).map((c) => c.id)
    expect(ids).toContain('registro-familia')
    expect(ids).not.toContain('escaner')
  })

  test('familia: solo los suyos', () => {
    const ids = capitulosVisibles(cuenta({ tipo: 'FAMILIA', apoderado: true })).map((c) => c.id)
    expect(ids).toContain('mi-familia')
    expect(ids).not.toContain('inicio')
  })

  test('docente: ni escáner ni personal; sí relación diaria', () => {
    const ids = capitulosVisibles(cuenta({ roles: ['DOCENTE'] })).map((c) => c.id)
    expect(ids).toContain('relacion-diaria')
    expect(ids).toContain('inicio')
    expect(ids).not.toContain('escaner')
    expect(ids).not.toContain('personal')
    expect(ids).not.toContain('mi-familia')
  })

  test('auxiliar con perfil de apoderado ve también Mi familia', () => {
    const ids = capitulosVisibles(cuenta({ roles: ['AUXILIAR'], apoderado: true })).map((c) => c.id)
    expect(ids).toContain('escaner')
    expect(ids).toContain('mi-familia')
    expect(ids).not.toContain('personal')
  })
})
