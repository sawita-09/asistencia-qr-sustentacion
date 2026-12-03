#!/usr/bin/env bash
# Pila local de DEMOSTRACIÓN con datos ficticios realistas: la misma pila efímera de las pruebas
# de punta a punta (supabase/e2e/entorno_e2e.sh) sembrada con supabase/demo/semilla_demo.sql.
#
# Uso:   bash supabase/demo/entorno_demo.sh                       # hoy, demo a las 09:00 de Lima
#        FECHA_DEMO=2026-11-10 HORA_DEMO=09:30 bash supabase/demo/entorno_demo.sh
#        bash supabase/demo/entorno_demo.sh apagar
# Sitio: http://127.0.0.1:5174 · correo capturado (Mailpit): http://127.0.0.1:54364
# Cuentas (ficticias): admin@demo.local / AdminE2E2026 · auxiliar@demo.local / AuxiliarE2E2026 ·
# docente@demo.local / DocenteE2E2026 · familia@demo.local / FamiliaE2E2026. Los tokens de los
# carnets tecleables quedan en $TRABAJO/entorno.env (E2E_TOKEN_QR…); ver semilla_demo.sql.
# Comparte los contenedores con la pila e2e: al levantar una, la base de la otra se reinicia.
#
# La asistencia de la historia es SIMULADA con perfiles de estudiante (F18-B1): la genera
# backend/scripts/simulacion_asistencia.py (semilla fija, reproducible) y su fragmento SQL va
# delante de semilla_demo.sql. La verdad de cada estudiante queda en la tabla simulacion.verdad
# de esta base y en $TRABAJO/verdad_simulada.json (se borra al apagar). SEMILLA_SIMULACION
# cambia la semilla del generador.
set -euo pipefail
RAIZ="$(cd "$(dirname "$0")/../.." && pwd)"
export NOMINA_PY="$RAIZ/supabase/demo/nomina_demo.py"
export DOMINIO_CORREO="${DOMINIO_CORREO:-demo.local}"
export TRABAJO="${TRABAJO:-/tmp/asistencia-qr-demo}"
# Una sola fecha para el generador y la semilla (la de Lima si no se indica).
export FECHA_DEMO="${FECHA_DEMO:-$(TZ=America/Lima date +%F)}" HORA_DEMO="${HORA_DEMO:-}"
SEMILLA="$TRABAJO/semilla_simulada.sql"
VERDAD="$TRABAJO/verdad_simulada.json"
if [[ "${1:-}" == "apagar" ]]; then
  rm -f "$SEMILLA" "$VERDAD"
else
  # Datos ficticios, pero solo legibles por la usuaria y borrados al apagar (regla 3.1).
  mkdir -p "$TRABAJO"
  (umask 077; : > "$SEMILLA"; : > "$VERDAD")
  (cd "$RAIZ/backend" && uv run --quiet python scripts/simulacion_asistencia.py demo --fecha "$FECHA_DEMO" \
    ${SEMILLA_SIMULACION:+--semilla "$SEMILLA_SIMULACION"} --verdad "$VERDAD") > "$SEMILLA"
  cat "$RAIZ/supabase/demo/semilla_demo.sql" >> "$SEMILLA"
  export SEMILLA
fi
exec bash "$RAIZ/supabase/e2e/entorno_e2e.sh" "$@"
