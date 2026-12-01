"""Prueba de concepto del asistente (F17-B1): compara modelos de Cloudflare Workers AI.

Manda cada frase de prueba (ficticia, ya filtrada) con las instrucciones fijas y mide si la
intención y los parámetros coinciden con lo esperado, el tiempo y las neuronas gastadas.

No va en la CI: gasta cupo de Workers AI. Uso, desde backend/:

    uv run python scripts/probar_modelos_asistente.py ~/.config/asistencia-qr/workers-ai.env \\
        @cf/meta/llama-4-scout-17b-16e-instruct @cf/openai/gpt-oss-20b

Con --frases frases_variantes.json usa otro archivo de tests/assistant/. El archivo de
credenciales tiene CLOUDFLARE_ACCOUNT_ID y CLOUDFLARE_AI_TOKEN; nunca se imprime.
"""

import json
import re
import sys
import time
from pathlib import Path
from statistics import median
from typing import Any

import httpx
from pydantic import ValidationError

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from app.modules.assistant.intenciones import INSTRUCCIONES, Interpretacion

FRASES = Path(__file__).resolve().parents[1] / "tests" / "assistant" / "frases_prueba.json"


def leer_credenciales(ruta: str) -> tuple[str, str]:
    valores: dict[str, str] = {}
    for linea in Path(ruta).expanduser().read_text(encoding="utf-8").splitlines():
        linea = linea.strip()
        if linea and not linea.startswith("#"):
            clave, _, valor = linea.partition("=")
            valores[clave.strip()] = valor.strip()
    return valores["CLOUDFLARE_ACCOUNT_ID"], valores["CLOUDFLARE_AI_TOKEN"]


def texto_de(resultado: dict[str, Any]) -> tuple[str, str]:
    if "choices" in resultado:
        mensaje = resultado["choices"][0]["message"]
        return mensaje.get("content") or "", str(resultado.get("model", ""))
    respuesta = resultado.get("response")
    if isinstance(respuesta, dict):
        return json.dumps(respuesta), "(sin campo model)"
    return str(respuesta or ""), "(sin campo model)"


def extraer_json(texto: str) -> dict[str, Any] | None:
    coincide = re.search(r"\{.*\}", texto, re.DOTALL)
    if not coincide:
        return None
    try:
        valor = json.loads(coincide.group(0))
    except json.JSONDecodeError:
        return None
    return valor if isinstance(valor, dict) else None


def probar(modelo: str, cuenta: str, token: str, frases: list[dict[str, Any]]) -> None:
    url = f"https://api.cloudflare.com/client/v4/accounts/{cuenta}/ai/run/{modelo}"
    aciertos_intencion = aciertos_completos = invalidas = 0
    tiempos: list[float] = []
    neuronas = 0.0
    servidos: set[str] = set()
    fallos: list[str] = []
    with httpx.Client(timeout=90, headers={"Authorization": f"Bearer {token}"}) as cliente:
        for caso in frases:
            cuerpo = {
                "messages": [
                    {"role": "system", "content": INSTRUCCIONES},
                    {"role": "user", "content": caso["frase"]},
                ],
                "max_tokens": 700,
                "temperature": 0,
            }
            inicio = time.monotonic()
            respuesta = cliente.post(url, json=cuerpo)
            tiempos.append(time.monotonic() - inicio)
            if respuesta.status_code != 200:
                invalidas += 1
                fallos.append(f"  HTTP {respuesta.status_code} · {caso['frase']}")
                continue
            resultado = respuesta.json()["result"]
            neuronas += float(resultado.get("usage", {}).get("neurons") or 0)
            texto, servido = texto_de(resultado)
            servidos.add(servido)
            bruto = extraer_json(texto)
            try:
                interpretacion = Interpretacion.model_validate(bruto)
            except ValidationError:
                invalidas += 1
                fallos.append(f"  NO VALIDA · {caso['frase']!r} → {texto.strip()[:120]!r}")
                continue
            if interpretacion.intencion.value not in caso["acepta"]:
                fallos.append(
                    f"  INTENCIÓN · {caso['frase']!r} → {interpretacion.intencion.value} "
                    f"(esperada {'/'.join(caso['acepta'])})"
                )
                continue
            aciertos_intencion += 1
            obtenidos = interpretacion.model_dump(mode="json")
            distintos = {
                clave: (esperado, obtenidos.get(clave))
                for clave, esperado in caso["parametros"].items()
                if obtenidos.get(clave) != esperado
            }
            if distintos:
                fallos.append(f"  PARÁMETRO · {caso['frase']!r} → {distintos}")
            else:
                aciertos_completos += 1
    total = len(frases)
    print(f"\n== {modelo} (servido como: {', '.join(sorted(servidos))})")
    print(
        f"   intención: {aciertos_intencion}/{total} ({100 * aciertos_intencion / total:.0f} %)"
        f" · completo: {aciertos_completos}/{total} ({100 * aciertos_completos / total:.0f} %)"
        f" · no válidas: {invalidas}"
    )
    print(
        f"   tiempo mediano {median(tiempos):.2f} s · máximo {max(tiempos):.2f} s"
        f" · neuronas {neuronas:.1f} en total, {neuronas / total:.2f} por pregunta"
        f" → {int(10000 / max(neuronas / total, 0.01))} preguntas/día con el cupo gratuito"
    )
    for fallo in fallos:
        print(fallo)


def main() -> None:
    if len(sys.argv) < 3:
        sys.exit("Uso: probar_modelos_asistente.py <archivo de credenciales> <modelo> [...]")
    argumentos = sys.argv[1:]
    archivo = FRASES
    if "--frases" in argumentos:
        posicion = argumentos.index("--frases")
        archivo = FRASES.with_name(argumentos[posicion + 1])
        del argumentos[posicion : posicion + 2]
    cuenta, token = leer_credenciales(argumentos[0])
    frases = json.loads(archivo.read_text(encoding="utf-8"))
    for modelo in argumentos[1:]:
        probar(modelo, cuenta, token, frases)


if __name__ == "__main__":
    main()
