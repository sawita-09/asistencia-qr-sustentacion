import { Component, useState, type ErrorInfo, type ReactNode } from 'react'
import { useLocation, useNavigate } from 'react-router'

import { Aviso } from './Aviso'
import { Boton } from './Boton'

type Props = {
  /** Cambia con la ruta: si cambia, se vuelve a intentar dibujar el contenido. */
  clave: string
  /** Se llama al pulsar «Ir a Inicio». */
  alIrInicio: () => void
  children: ReactNode
}

type Estado = { fallo: boolean; clave: string }

/**
 * Atrapa una excepción al dibujar el contenido de una pantalla. Sin esto, React desmonta todo y la
 * página queda en blanco; así el menú sigue usable y la persona puede reintentar o salir (12-12-2026).
 */
class LimiteErrorClase extends Component<Props, Estado> {
  override state: Estado = { fallo: false, clave: this.props.clave }

  static getDerivedStateFromError(): Partial<Estado> {
    return { fallo: true }
  }

  /** Al cambiar la ruta (o pedir Inicio otra vez) se vuelve a intentar dibujar el contenido. */
  static getDerivedStateFromProps(props: Props, estado: Estado): Partial<Estado> | null {
    return props.clave !== estado.clave ? { fallo: false, clave: props.clave } : null
  }

  override componentDidCatch(error: unknown, info: ErrorInfo) {
    // Solo a la consola del navegador: no se envía a ningún servicio.
    console.error('Error al mostrar la pantalla', error, info.componentStack)
  }

  private reintentar = () => {
    this.setState({ fallo: false })
  }

  private irInicio = () => {
    // No se reinicia aquí: al cambiar la ruta (o el intento) cambia la clave y se reinicia solo,
    // sin volver a dibujar antes la pantalla que falló.
    this.props.alIrInicio()
  }

  override render() {
    if (!this.state.fallo) return this.props.children
    return (
      <div className="mx-auto max-w-xl space-y-4 py-8">
        <Aviso tipo="error">
          <p className="font-semibold">Algo salió mal al mostrar esta pantalla.</p>
          <p>Puedes volver a intentarlo o ir a Inicio. Si se repite, avisa al administrador.</p>
        </Aviso>
        <div className="flex flex-wrap gap-2">
          <Boton onClick={this.reintentar}>Volver a intentar</Boton>
          <Boton variante="secundario" onClick={this.irInicio}>
            Ir a Inicio
          </Boton>
        </div>
      </div>
    )
  }
}

/** Envuelve el contenido de las rutas dentro de un marco (personal o familia). */
export function LimiteError({ inicio, children }: { inicio: string; children: ReactNode }) {
  const ubicacion = useLocation()
  const navegar = useNavigate()
  // Si la pantalla que falló es Inicio, navegar no cambia la ruta: se cuenta un intento nuevo.
  const [intento, setIntento] = useState(0)
  const alIrInicio = () => {
    if (ubicacion.pathname === inicio) setIntento((n) => n + 1)
    else void navegar(inicio)
  }
  return (
    <LimiteErrorClase clave={`${ubicacion.pathname}#${intento}`} alIrInicio={alIrInicio}>
      {children}
    </LimiteErrorClase>
  )
}
