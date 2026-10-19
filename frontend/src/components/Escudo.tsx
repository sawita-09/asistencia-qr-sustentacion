export function Escudo({ className = 'size-16' }: { className?: string }) {
  return (
    <img
      src="/images/logo-alfonso-ugarte.png"
      alt="Escudo de la I. E. N.º 88021 «Alfonso Ugarte»"
      className={`object-contain ${className}`}
    />
  )
}
