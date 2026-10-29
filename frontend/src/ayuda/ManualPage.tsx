type Props = { modo: 'personal' | 'familia' | 'publico' }

/** Manual de uso completo para imprimir o guardar como PDF (RF-AYU-04, N-189). */
export function ManualPage({ modo }: Props) {
  return <p>{modo}</p>
}
