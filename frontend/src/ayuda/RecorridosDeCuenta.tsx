import { useCallback, useEffect, useState } from 'react'
import { useLocation } from 'react-router'

import type { CuentaActual } from '../types/acceso'
import { RecorridoGuiado } from './RecorridoGuiado'
import {
  EVENTO_RELANZAR,
  RECORRIDOS,
  marcarVisto,
  recorridosPendientes,
  type RecorridoId,
} from './recorridos'

type Props = {
  cuenta: CuentaActual
  /** Pantalla de inicio del tipo de cuenta: el recorrido solo empieza ahí. */
  rutaInicio: '/' | '/familia'
  alNecesitarMenu?: (abierto: boolean, ancla?: string) => void
}

/**
 * Lanza los recorridos pendientes de la cuenta al primer ingreso (N-188): solo en Inicio
 * (si entra por un enlace directo, espera a que llegue), uno tras otro, y guarda «visto»
 * en el equipo al terminar o al cerrar (no insiste).
 */
export function RecorridosDeCuenta({ cuenta, rutaInicio, alNecesitarMenu }: Props) {
  const { pathname } = useLocation()
  const enInicio = pathname === rutaInicio
  // La cola se calcula al llegar a Inicio (también si se entró por otra pantalla y después
  // se navegó a Inicio): se ajusta durante el render, como el menú del celular.
  const [cola, setCola] = useState<RecorridoId[]>(() =>
    enInicio ? recorridosPendientes(cuenta) : [],
  )
  const [estabaEnInicio, setEstabaEnInicio] = useState(enInicio)
  if (estabaEnInicio !== enInicio) {
    setEstabaEnInicio(enInicio)
    if (enInicio) setCola(recorridosPendientes(cuenta))
  }

  useEffect(() => {
    const relanzar = () => setCola(recorridosPendientes(cuenta))
    window.addEventListener(EVENTO_RELANZAR, relanzar)
    return () => window.removeEventListener(EVENTO_RELANZAR, relanzar)
  }, [cuenta])

  const actual = enInicio ? cola[0] : undefined
  const siguiente = useCallback(() => {
    if (!actual) return
    marcarVisto(actual)
    alNecesitarMenu?.(false)
    setCola((c) => c.slice(1))
  }, [actual, alNecesitarMenu])

  if (!actual) return null
  return (
    <RecorridoGuiado
      key={actual}
      pasos={RECORRIDOS[actual]}
      alTerminar={siguiente}
      alCerrar={siguiente}
      alNecesitarMenu={alNecesitarMenu}
    />
  )
}
