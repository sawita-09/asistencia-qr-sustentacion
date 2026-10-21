/** Cámara con @zxing/browser: lectura continua y liberación al desmontar (Base §13). */
import { BrowserCodeReader, BrowserQRCodeReader, type IScannerControls } from '@zxing/browser'
import { useEffect, useRef, useState, type RefObject } from 'react'

export type Camara = { deviceId: string; label: string }

export function useCamarasDisponibles(): Camara[] {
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
  }, [])
  return camaras
}

type Opciones = {
  activa: boolean
  deviceId: string | null
  video: RefObject<HTMLVideoElement | null>
  alLeer: (texto: string) => void
  alFallar: (mensaje: string) => void
}

/** Decodifica QR del vídeo mientras `activa`; al desactivar o desmontar detiene la cámara. */
export function useCamara({ activa, deviceId, video, alLeer, alFallar }: Opciones) {
  const callbacks = useRef({ alLeer, alFallar })
  useEffect(() => {
    callbacks.current = { alLeer, alFallar }
  })

  useEffect(() => {
    if (!activa || !video.current) return
    let controles: IScannerControls | null = null
    let cancelado = false
    const lector = new BrowserQRCodeReader(undefined, { delayBetweenScanAttempts: 250 })
    lector
      .decodeFromVideoDevice(deviceId ?? undefined, video.current, (resultado) => {
        if (resultado) callbacks.current.alLeer(resultado.getText())
      })
      .then((c) => {
        if (cancelado) c.stop()
        else controles = c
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
  }, [activa, deviceId, video])
}
