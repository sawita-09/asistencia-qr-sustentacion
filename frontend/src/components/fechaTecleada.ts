/**
 * Fechas escritas con el teclado (W20). Mientras se teclea el año en un campo de fecha, el
 * navegador entrega valores intermedios («0002-11-10», «0020-11-10», «0202-11-10») y cada uno
 * llegaba a la pantalla como si fuera la fecha elegida: se consultaba el año 2, salía un error
 * y la lista parpadeaba. Aquí el campo guarda lo que se está tecleando como **borrador** y solo
 * entrega fechas completas y dentro del rango del campo (`min` y `max`).
 */
import { useState, type ChangeEvent, type FocusEvent, type InputHTMLAttributes } from 'react'

export const ANIO_MINIMO = 1900
export const ANIO_MAXIMO = 2100

type Limite = InputHTMLAttributes<HTMLInputElement>['min']

function limite(valor: Limite): string | null {
  return typeof valor === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(valor) ? valor : null
}

/** ¿«aaaa-mm-dd» ya terminó de teclearse? El año de cuatro cifras lo decide. */
export function fechaCompleta(valor: string): boolean {
  const partes = /^(\d{4,6})-\d{2}-\d{2}$/.exec(valor)
  if (!partes) return false
  const anio = Number(partes[1])
  return anio >= ANIO_MINIMO && anio <= ANIO_MAXIMO
}

/** ¿La fecha completa respeta el rango del campo? Sin límites, siempre. */
export function fechaEnRango(valor: string, min?: Limite, max?: Limite): boolean {
  const desde = limite(min)
  const hasta = limite(max)
  return (desde === null || valor >= desde) && (hasta === null || valor <= hasta)
}

const diaMesAnio = (iso: string) => iso.split('-').reverse().join('/')

/** Texto para quien escribió una fecha fuera del rango del campo. */
export function mensajeFueraDeRango(min?: Limite, max?: Limite): string {
  const desde = limite(min)
  const hasta = limite(max)
  if (desde && hasta)
    return `Elige una fecha entre el ${diaMesAnio(desde)} y el ${diaMesAnio(hasta)}.`
  if (hasta) return `Elige una fecha hasta el ${diaMesAnio(hasta)}.`
  if (desde) return `Elige una fecha desde el ${diaMesAnio(desde)}.`
  return 'Esa fecha no es válida.'
}

type Entrada = Pick<
  InputHTMLAttributes<HTMLInputElement>,
  'value' | 'onChange' | 'onBlur' | 'min' | 'max' | 'required'
>
type Salida = {
  /** Propiedades que reemplazan a las del campo; vacío si no aplica. */
  props: Pick<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange' | 'onBlur'>
  /** Mensaje mientras el borrador es una fecha completa fuera del rango. */
  error: string | null
}

/**
 * Para un `<input type="date">` controlado. Entrega al dueño del campo:
 * - una fecha completa y dentro del rango, al instante;
 * - el vacío, al instante, salvo que el campo sea `required` (ahí vaciarlo no tiene sentido).
 * Lo demás queda como borrador a la vista y, al salir del campo, se vuelve al último valor bueno.
 */
export function useFechaTecleada(activo: boolean, entrada: Entrada): Salida {
  const { value, onChange, onBlur, min, max, required } = entrada
  const [borrador, setBorrador] = useState<string | null>(null)
  // Si el dueño cambia el valor por su cuenta («Hoy», limpiar filtros), el borrador ya no vale.
  const [visto, setVisto] = useState(value)
  if (value !== visto) {
    setVisto(value)
    setBorrador(null)
  }

  if (!activo || typeof value !== 'string' || !onChange) return { props: {}, error: null }

  const fueraDeRango =
    borrador !== null && fechaCompleta(borrador) && !fechaEnRango(borrador, min, max)
  return {
    props: {
      value: borrador ?? value,
      onChange: (evento: ChangeEvent<HTMLInputElement>) => {
        const escrito = evento.target.value
        const entregable =
          escrito === '' ? !required : fechaCompleta(escrito) && fechaEnRango(escrito, min, max)
        if (entregable) {
          setBorrador(null)
          onChange(evento)
        } else {
          setBorrador(escrito)
        }
      },
      onBlur: (evento: FocusEvent<HTMLInputElement>) => {
        setBorrador(null)
        onBlur?.(evento)
      },
    },
    error: fueraDeRango ? mensajeFueraDeRango(min, max) : null,
  }
}
