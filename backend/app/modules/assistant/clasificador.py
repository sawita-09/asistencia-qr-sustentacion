"""Clasificador de intenciones entrenado por el proyecto (F17, modelo propio).

Reemplaza al modelo de lenguaje externo: la frase no sale del sistema. Es una regresión
logística multiclase sobre rasgos del texto (fragmentos de 2 a 5 letras de cada palabra, que
toleran errores de tipeo, y palabras sueltas y en pares), con pesos TF-IDF. Se entrena en la PC
con scikit-learn (scripts/entrenar_asistente.py) sobre frases ficticias; aquí solo se aplican los
coeficientes exportados, en Python puro, para no cargar scikit-learn en el servidor.

Los rasgos se calculan con la MISMA función al entrenar y al responder (rasgos()).
"""

import json
import math
import re
from collections import Counter
from dataclasses import dataclass
from functools import cache
from itertools import pairwise
from pathlib import Path
from typing import Any

from app.modules.assistant.extraer import normalizar, tapar_aula_y_grado

MODELO = Path(__file__).with_name("clasificador_modelo.json")
ESTUDIANTE = "xestudiante"


def preparar(frase: str, con_estudiante: bool = False) -> str:
    """El texto que ve el clasificador: normalizado, con el estudiante y el aula tapados.
    con_estudiante: la persona ya eligió a uno (ficha abierta); se antepone «xestudiante» como si
    lo hubiera nombrado."""
    texto = normalizar(frase).replace("[estudiante]", f" {ESTUDIANTE} ")
    # [PERSONA] solo aparece en las frases guardadas (ejemplos corregidos): no aporta rasgos.
    texto = texto.replace("[persona]", " ")
    texto = re.sub(r"[¿?¡!.,;:()\"]", " ", texto)
    texto = tapar_aula_y_grado(texto)
    texto = re.sub(r"\d+", "0", texto)
    if con_estudiante and ESTUDIANTE not in texto:
        texto = f"{ESTUDIANTE} {texto}"
    return re.sub(r"\s+", " ", texto).strip()


def rasgos(texto_preparado: str) -> Counter[str]:
    """Cuenta de rasgos: palabras («w:»), pares de palabras («b:») y fragmentos («c:»)."""
    palabras = texto_preparado.split()
    cuenta: Counter[str] = Counter()
    for palabra in palabras:
        cuenta["w:" + palabra] += 1
        relleno = f" {palabra} "
        for n in range(2, 6):
            for i in range(len(relleno) - n + 1):
                cuenta["c:" + relleno[i : i + n]] += 1
    for a, b in pairwise(palabras):
        cuenta[f"b:{a} {b}"] += 1
    return cuenta


@dataclass(frozen=True)
class Prediccion:
    intencion: str
    probabilidad: float
    segunda: str
    probabilidad_segunda: float


class Clasificador:
    def __init__(self, datos: dict[str, Any]) -> None:
        self.clases: list[str] = list(datos["clases"])
        self.intercepto: list[float] = list(datos["intercepto"])
        # rasgo → (idf, coeficientes por clase)
        self.pesos: dict[str, tuple[float, list[float]]] = {
            rasgo: (float(valor[0]), list(valor[1])) for rasgo, valor in datos["rasgos"].items()
        }
        self.umbral: float = float(datos.get("umbral", 0.0))
        self.version: str = str(datos.get("version", ""))

    def vector(self, texto_preparado: str) -> dict[str, float]:
        """TF-IDF normalizado (norma 1) con el vocabulario del modelo: para comparar frases."""
        valores: dict[str, float] = {}
        for rasgo, cuenta in rasgos(texto_preparado).items():
            peso = self.pesos.get(rasgo)
            if peso is not None:
                valores[rasgo] = (1 + math.log(cuenta)) * peso[0]
        norma = math.sqrt(sum(v * v for v in valores.values())) or 1.0
        return {rasgo: v / norma for rasgo, v in valores.items()}

    def probabilidades(self, texto_preparado: str) -> dict[str, float]:
        # TF-IDF como scikit-learn (sublinear_tf, norma L2) y luego softmax de la regresión.
        valores: dict[str, float] = {}
        for rasgo, cuenta in rasgos(texto_preparado).items():
            peso = self.pesos.get(rasgo)
            if peso is not None:
                valores[rasgo] = (1 + math.log(cuenta)) * peso[0]
        norma = math.sqrt(sum(v * v for v in valores.values())) or 1.0
        puntajes = list(self.intercepto)
        for rasgo, valor in valores.items():
            coeficientes = self.pesos[rasgo][1]
            x = valor / norma
            for k, c in enumerate(coeficientes):
                puntajes[k] += c * x
        maximo = max(puntajes)
        exp = [math.exp(p - maximo) for p in puntajes]
        total = sum(exp)
        return {clase: e / total for clase, e in zip(self.clases, exp, strict=True)}

    def predecir(self, texto_preparado: str) -> Prediccion:
        ordenadas = sorted(
            self.probabilidades(texto_preparado).items(), key=lambda par: par[1], reverse=True
        )
        (primera, p1), (segunda, p2) = ordenadas[0], ordenadas[1]
        return Prediccion(primera, p1, segunda, p2)


@cache
def cargar(ruta: Path = MODELO) -> Clasificador:
    return Clasificador(json.loads(ruta.read_text(encoding="utf-8")))
