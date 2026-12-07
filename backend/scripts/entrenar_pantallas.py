"""Entrena el modelo «frase → pantalla» de la ayuda del asistente y exporta sus coeficientes.

Cuando el asistente ya sabe que la pregunta es de ayuda, este modelo elige la pantalla (uno de
los capítulos de la ayuda), aunque la frase no la nombre («el lector no reconoce el código» →
Escáner). Se entrena con:
- lo que dice cada capítulo (título, para qué sirve, pasos, preguntas frecuentes, sinónimos), y
- las preguntas de ayuda FICTICIAS ya etiquetadas en tests/assistant (los bancos de desarrollo,
  el examen final y las de la responsable). El examen frases_examen_ayuda_2.json NO se usa:
  queda para medir.

Corre en la PC, con scikit-learn solo para entrenar:
    uv run --with scikit-learn python scripts/entrenar_pantallas.py
"""

import json
import sys
from collections import Counter
from datetime import date
from pathlib import Path

from sklearn.feature_extraction import DictVectorizer
from sklearn.feature_extraction.text import TfidfTransformer
from sklearn.linear_model import LogisticRegression

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from app.modules.assistant.ayuda import ARCHIVO, SINONIMOS, preparar_pantalla
from app.modules.assistant.clasificador import Clasificador, rasgos

BASE = Path(__file__).resolve().parents[1]
SALIDA = BASE / "app" / "modules" / "assistant" / "pantallas_modelo.json"
ETIQUETADAS = (
    "frases_desarrollo_ayuda.json",
    "frases_examen_final.json",
    "frases_usuaria.json",
    # Configuración (07-12-2026); frases_config_examen.json NO se usa: es para medir.
    "frases_config_desarrollo.json",
    "frases_config_desarrollo_2.json",
)
EXAMEN = "frases_examen_ayuda_2.json"


def textos_de_entrenamiento() -> tuple[list[str], list[str]]:
    textos: list[str] = []
    etiquetas: list[str] = []
    for capitulo in json.loads(ARCHIVO.read_text(encoding="utf-8")):
        propios = [
            capitulo["titulo"],
            capitulo["para_que"],
            *capitulo["pasos"],
            *capitulo.get("preguntas", []),
        ]
        sinonimos = SINONIMOS.get(capitulo["id"], "").split()
        propios += [" ".join(sinonimos[i : i + 4]) for i in range(0, len(sinonimos), 3)]
        textos += propios
        etiquetas += [capitulo["id"]] * len(propios)
    for nombre in ETIQUETADAS:
        ruta = BASE / "tests" / "assistant" / nombre
        for caso in json.loads(ruta.read_text(encoding="utf-8")):
            if "capitulo" in caso:
                textos.append(caso["frase"])
                etiquetas.append(caso["capitulo"][0])
    return textos, etiquetas


def main() -> None:
    textos, etiquetas = textos_de_entrenamiento()
    cuentas = [rasgos(preparar_pantalla(t)) for t in textos]
    # Los rasgos que aparecen en un solo texto solo agregan tamaño.
    frecuencia: Counter[str] = Counter()
    for cuenta in cuentas:
        frecuencia.update(cuenta.keys())
    filtradas = [{r: v for r, v in c.items() if frecuencia[r] >= 2} for c in cuentas]
    vectorizador = DictVectorizer()
    tfidf = TfidfTransformer(sublinear_tf=True, norm="l2", smooth_idf=True)
    x = tfidf.fit_transform(vectorizador.fit_transform(filtradas))
    # Cada pantalla pesa igual aunque tenga más ejemplos (07-12-2026: con las 200 frases de
    # configuración, «¿cómo cierro el mes?» se iba a Calendario).
    modelo = LogisticRegression(C=10.0, max_iter=3000, class_weight="balanced").fit(x, etiquetas)
    nombres = vectorizador.get_feature_names_out()
    coeficientes = modelo.coef_.T
    exportado = {
        "version": f"{date.today().isoformat()} · {len(textos)} textos"
        f" · {len(modelo.classes_)} pantallas",
        "clases": [str(c) for c in modelo.classes_],
        "intercepto": [round(float(v), 5) for v in modelo.intercept_],
        "umbral": 0.0,
        "rasgos": {
            str(n): [round(float(tfidf.idf_[i]), 5), [round(float(v), 5) for v in coeficientes[i]]]
            for i, n in enumerate(nombres)
        },
    }
    propio = Clasificador(exportado)
    examen = [
        c
        for c in json.loads((BASE / "tests" / "assistant" / EXAMEN).read_text(encoding="utf-8"))
        if "capitulo" in c
    ]
    bien = sum(
        propio.predecir(preparar_pantalla(c["frase"])).intencion in c["capitulo"] for c in examen
    )
    print(f"{len(textos)} textos · {len(modelo.classes_)} pantallas")
    print(f"examen sin entrenar ({EXAMEN}): pantalla correcta {bien}/{len(examen)}")
    SALIDA.write_text(json.dumps(exportado, ensure_ascii=False), encoding="utf-8")
    print(f"modelo en {SALIDA.name} ({SALIDA.stat().st_size / 1e6:.1f} MB)")


if __name__ == "__main__":
    main()
