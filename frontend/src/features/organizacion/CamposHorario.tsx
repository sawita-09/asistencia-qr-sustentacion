import { Campo } from '../../components/Campo'
import type { ValoresHorarioTexto } from './horario'

type Props = {
  valores: ValoresHorarioTexto
  alCambiar: (valores: ValoresHorarioTexto) => void
}

export function CamposHorario({ valores, alCambiar }: Props) {
  const campo = (clave: keyof ValoresHorarioTexto, etiqueta: string, tipo: 'time' | 'number') => (
    <Campo
      etiqueta={etiqueta}
      type={tipo}
      value={valores[clave]}
      onChange={(e) => alCambiar({ ...valores, [clave]: e.target.value })}
      min={tipo === 'number' ? 0 : undefined}
      max={tipo === 'number' ? 180 : undefined}
    />
  )
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      {campo('apertura', 'Apertura', 'time')}
      {campo('entrada', 'Hora de entrada', 'time')}
      {campo('tolerancia_minutos', 'Tolerancia (minutos)', 'number')}
      {campo('limite_qr', 'Límite del ingreso QR', 'time')}
      {campo('salida_regular', 'Salida regular', 'time')}
      {campo('fin_salida', 'Fin de la salida', 'time')}
      <p className="text-xs text-texto-suave sm:col-span-2">
        Regla: apertura ≤ entrada; entrada + tolerancia &lt; límite QR; salida regular &lt; fin de
        salida.
      </p>
    </div>
  )
}
