#!/usr/bin/env bash
# Vacía la demostración de la SUSTENTACIÓN en la nube para volver a sembrarla (09-12-2026: pasar
# de 137 a ~650 estudiantes). Borra TODAS las cuentas de Auth y TODOS los datos, y vuelve a
# aplicar las migraciones. Después: nube_sembrar.sh.
#
# Uso:  CONFIRMAR=<ref> bash supabase/demo/nube_vaciar.sh <ref>
#   - Se niega si la carpeta no está enlazada a ese mismo proyecto (supabase link), si CONFIRMAR
#     no repite la referencia o si es el piloto (pkhm…). NUNCA contra producción.
#   - Claves en ~/.config/asistencia-qr/sustentacion.env (600). Nunca se imprimen.
set -euo pipefail

REF="${1:?Falta la referencia del proyecto de la demostración}"
RAIZ="$(cd "$(dirname "$0")/../.." && pwd)"
CLAVES="${CLAVES:-$HOME/.config/asistencia-qr/sustentacion.env}"

[[ "$REF" != pkhm* ]] || { echo "Ese es el PILOTO: no se toca."; exit 1; }
[[ "${CONFIRMAR:-}" == "$REF" ]] || { echo "Escribe CONFIRMAR=$REF delante para confirmar."; exit 1; }
ENLAZADO="$(cat "$RAIZ/supabase/.temp/project-ref" 2>/dev/null || true)"
[[ "$ENLAZADO" == "$REF" ]] || { echo "La carpeta está enlazada a «$ENLAZADO», no a $REF."; exit 1; }
[[ "$(stat -c '%a' "$CLAVES")" == 600 ]] || { echo "$CLAVES debe tener permisos 600."; exit 1; }
set -a; . "$CLAVES"; set +a
: "${SUPABASE_SECRET_KEY:?}"

echo "== Borrando las cuentas de Auth de $REF…"
while :; do
  IDS="$(curl -sS "https://$REF.supabase.co/auth/v1/admin/users?per_page=200" \
    -H "apikey: $SUPABASE_SECRET_KEY" -H "Authorization: Bearer $SUPABASE_SECRET_KEY" \
    | node -e 'let d="";process.stdin.on("data",c=>d+=c).on("end",()=>{const j=JSON.parse(d);if(!Array.isArray(j.users)){console.error("respuesta inesperada");process.exit(1)}console.log(j.users.map(u=>u.id).join(" "))})')"
  [[ -n "$IDS" ]] || break
  for id in $IDS; do
    curl -sS -o /dev/null -w '' -X DELETE "https://$REF.supabase.co/auth/v1/admin/users/$id" \
      -H "apikey: $SUPABASE_SECRET_KEY" -H "Authorization: Bearer $SUPABASE_SECRET_KEY"
  done
done

echo "== Reaplicando las migraciones (borra todos los datos)…"
cd "$RAIZ"
npx supabase db reset --linked --no-seed --yes
echo "== Listo. Ahora: CORREO_BASE=… bash supabase/demo/nube_sembrar.sh $REF"
