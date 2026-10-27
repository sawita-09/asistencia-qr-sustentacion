/** Cámara con @zxing/browser: lectura continua y liberación al desmontar (Base §13). */
import { BrowserCodeReader, BrowserQRCodeReader, type IScannerControls } from '@zxing/browser'
import { useEffect, useRef, useState, type RefObject } from 'react'

export type Camara = { deviceId: string; label: string }
/** Trasera (`environment`) o frontal (`user`), sin elegir lentes (N-184). */
export type LadoCamara = 'environment' | 'user'

/**
 * Cámaras del equipo. Se vuelve a leer cuando `permiso` cambia: antes del permiso
 * los navegadores de celular no dan nombres ni, a veces, identificadores (N-184).
 */
export function useCamarasDisponibles(permiso = false): Camara[] {
  const [camaras, setCamaras] = useState<Camara[]>([])
  useEffect(() => {
    let vigente = true
    BrowserCodeReader.listVideoInputDevices()
      .then((lista) => {
        if (vigente) {
          setCamaras(
            lista.map((d, i) => ({ deviceId: d.deviceId, label: d.label || `Cámara ${i + 1}` })),
          )
        }
      })
      .catch(() => {})
    return () => {
      vigente = false
    }
  }, [permiso])
  return camaras
}

type Opciones = {
  activa: boolean
  facingMode: LadoCamara
  video: RefObject<HTMLVideoElement | null>
  alLeer: (texto: string) => void
  alFallar: (mensaje: string) => void
  /** La cámara ya está encendida: el navegador concedió el permiso. */
  alEncender?: () => void
}

/** Decodifica QR del vídeo mientras `activa`; al desactivar o desmontar detiene la cámara. */
export function useCamara({ activa, facingMode, video, alLeer, alFallar, alEncender }: Opciones) {
  const callbacks = useRef({ alLeer, alFallar, alEncender })
  useEffect(() => {
    callbacks.current = { alLeer, alFallar, alEncender }
  })

  useEffect(() => {
    if (!activa || !video.current) return
    let controles: IScannerControls | null = null
    let cancelado = false
    const lector = new BrowserQRCodeReader(undefined, { delayBetweenScanAttempts: 250 })
    lector
      .decodeFromConstraints({ video: { facingMode } }, video.current, (resultado) => {
        if (resultado) callbacks.current.alLeer(resultado.getText())
      })
      .then((c) => {
        if (cancelado) c.stop()
        else {
          controles = c
          callbacks.current.alEncender?.()
        }
      })
      .catch(() => {
        callbacks.current.alFallar(
          'No se pudo usar la cámara. Revisa el permiso del navegador o usa el lector USB.',
        )
      })
    return () => {
      cancelado = true
      controles?.stop()
    }
  }, [activa, facingMode, video])
}
