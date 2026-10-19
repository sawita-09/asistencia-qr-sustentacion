export function Cargando({ texto = 'Cargando…' }: { texto?: string }) {
  return (
    <div
      role="status"
      className="flex items-center justify-center gap-3 p-8 text-sm text-texto-suave"
    >
      <span
        className="size-5 animate-spin rounded-full border-2 border-primario border-t-transparent"
        aria-hidden="true"
      />
      {texto}
    </div>
  )
}
