import { describe, expect, it } from 'vitest'

import { posicionDeCaja, seVeEntero } from './posicionRecorrido'

const CAJA = { ancho: 360, alto: 212 }
const PC = { ancho: 1280, alto: 800 }
const CELULAR = { ancho: 360, alto: 640 }

/** La cajita queda entera dentro de la pantalla. */
function dentro(p: { top: number; left: number }, caja = CAJA, vista = PC) {
  return (
    p.top >= 0 &&
    p.left >= 0 &&
    p.top + caja.alto <= vista.alto &&
    p.left + caja.ancho <= vista.ancho
  )
}

describe('posición de la cajita del recorrido', () => {
  it('va debajo del elemento si cabe', () => {
    const p = posicionDeCaja({ top: 100, left: 300, width: 200, height: 40 }, CAJA, PC)!
    expect(p).toEqual({ top: 152, left: 300 })
  })

  it('si no cabe debajo, va encima', () => {
    const p = posicionDeCaja({ top: 600, left: 300, width: 200, height: 150 }, CAJA, PC)!
    expect(p.top).toBe(600 - 12 - 212)
    expect(dentro(p)).toBe(true)
  })

  it('con un elemento más alto que la pantalla (una lista), no se sale: se pega abajo', () => {
    // Antes quedaba en top −253: fuera de la pantalla y sin poder pulsar «Siguiente».
    const p = posicionDeCaja({ top: 60, left: 283, width: 970, height: 1400 }, CAJA, PC)!
    expect(p.top).toBe(800 - 212 - 12)
    expect(dentro(p)).toBe(true)
  })

  it('con un elemento alto y sitio al costado, va al lado y no lo tapa', () => {
    // El calendario de Inicio en una laptop: no cabe ni debajo ni encima, pero sí a la derecha.
    const marco = { top: 172, left: 283, width: 690, height: 520 }
    const vista = { ancho: 1366, alto: 625 }
    const p = posicionDeCaja(marco, CAJA, vista)!
    expect(p).toEqual({ top: 172, left: 283 + 690 + 12 })
    expect(dentro(p, CAJA, vista)).toBe(true)
    // Pegado a la derecha de la pantalla: a su izquierda.
    const q = posicionDeCaja({ top: 172, left: 600, width: 750, height: 520 }, CAJA, vista)!
    expect(q).toEqual({ top: 172, left: 600 - 12 - 360 })
  })

  it('con el elemento cerca del borde de arriba y sin sitio debajo, tampoco se sale', () => {
    const p = posicionDeCaja({ top: 150, left: 283, width: 600, height: 560 }, CAJA, PC)!
    expect(dentro(p)).toBe(true)
  })

  it('no se sale por la derecha ni en un celular angosto', () => {
    const derecha = posicionDeCaja({ top: 10, left: 1200, width: 60, height: 44 }, CAJA, PC)!
    expect(derecha.left).toBe(1280 - 360 - 12)
    const caja = { ancho: 336, alto: 235 }
    for (const marco of [
      { top: 80, left: 10, width: 340, height: 300 },
      { top: 420, left: 10, width: 340, height: 200 },
      { top: -200, left: 10, width: 340, height: 1500 },
      { top: 700, left: 10, width: 340, height: 100 },
    ]) {
      expect(dentro(posicionDeCaja(marco, caja, CELULAR)!, caja, CELULAR)).toBe(true)
    }
  })

  it('sin elemento, la cajita va al centro', () => {
    expect(posicionDeCaja(null, CAJA, PC)).toBeNull()
  })

  it('sabe si el elemento se ve entero', () => {
    expect(seVeEntero({ top: 10, bottom: 300 }, 800)).toBe(true)
    expect(seVeEntero({ top: -5, bottom: 300 }, 800)).toBe(false)
    expect(seVeEntero({ top: 700, bottom: 900 }, 800)).toBe(false)
  })
})
