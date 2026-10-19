import { Aviso } from '../../components/Aviso'
import type { EstadoComando } from '../../hooks/useComando'

/** Error de un comando: rechazo definitivo, o resultado incierto (reintentar es seguro). */
export function EstadoComandoAviso({ estado }: { estado: EstadoComando }) {
  if (estado.fase === 'verificando') {
    return <Aviso tipo="info">Verificando si la operación se guardó…</Aviso>
  }
  if (estado.fase !== 'error') {
    return null
  }
  return <Aviso tipo={estado.incierto ? 'aviso' : 'error'}>{estado.mensaje}</Aviso>
}
