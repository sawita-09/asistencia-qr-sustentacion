/**
 * Las últimas cifras de Inicio de esta pestaña (sessionStorage), para mostrarlas al recargar
 * mientras llegan las nuevas: con el servidor gratuito tardan 2 o 3 s y las tarjetas se veían
 * grises (pedido de la usuaria, 08-12-2026). Solo conteos, nunca nombres; van con la cuenta en
 * la llave y se borran al cerrar sesión o la pestaña (laptop compartida).
 */
const PREFIJO = 'cifras:'

export function leerCifra<T>(llave: string): T | null {
  try {
    const texto = sessionStorage.getItem(PREFIJO + llave)
    return texto ? (JSON.parse(texto) as T) : null
  } catch {
    return null
  }
}

export function guardarCifra(llave: string, valor: unknown): void {
  try {
    if (valor === null || valor === undefined) sessionStorage.removeItem(PREFIJO + llave)
    else sessionStorage.setItem(PREFIJO + llave, JSON.stringify(valor))
  } catch {
    // Sin espacio o sin almacenamiento: solo se pierde el atajo visual.
  }
}

/** Al cerrar sesión: borra las cifras de cualquier cuenta en esta pestaña. */
export function olvidarCifras(): void {
  try {
    for (let i = sessionStorage.length - 1; i >= 0; i--) {
      const nombre = sessionStorage.key(i)
      if (nombre?.startsWith(PREFIJO)) sessionStorage.removeItem(nombre)
    }
  } catch {
    // Sin almacenamiento: no hay nada que borrar.
  }
}
