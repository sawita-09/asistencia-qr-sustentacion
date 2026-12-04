"""Intérprete local: clasificador propio + reglas, sin servicios externos (F17, modelo propio).

Cumple el mismo contrato que InterpreteWorkersAI (modelo.Interprete), así que el servicio del
asistente no cambia: recibe la frase filtrada y devuelve una Interpretacion validada.
- La intención la decide el clasificador entrenado (clasificador.py).
- La fecha, el aula, el grado, el indicador y el tema, las reglas (extraer.py).
- Una pregunta que continúa otra («¿y ayer?», «¿y en 2B?») repite la intención anterior y solo
  cambia lo que la nueva dice.
- Si el clasificador no está seguro (probabilidad bajo el umbral), «no entendí»: el asistente
  ofrece los botones en vez de adivinar.
"""

import re

from pydantic import ValidationError

from app.modules.assistant import extraer
from app.modules.assistant.clasificador import Clasificador, cargar, preparar
from app.modules.assistant.intenciones import RELEVANTES, Intencion, Interpretacion

_CONTINUACION = re.compile(
    r"^(?:y|e|o|solo|solamente|tambien|ahora|igual|lo mismo|y si|pero)\b(?!\s+(?:gracias|chau))"
)
# Lo que una pregunta corta puede cambiar de la anterior.
_CAMBIABLES = ("cuando", "aula", "grado", "indicador")
# «¿y quiénes llegaron tarde?» es una pregunta nueva (no repite la intención), aunque conserva
# el aula, el grado y la fecha de la anterior si no dice otros.
_PREGUNTA_NUEVA = re.compile(
    r"\b(?:quien|quienes|cuantos|cuantas|cual|cuales|como|donde|hay|lista|ranking|vino|vinieron"
    r"|faltaron|llegaron|marcaron)\b"
)


class InterpreteLocal:
    def __init__(self, clasificador: Clasificador | None = None, umbral: float | None = None):
        self._clasificador = clasificador or cargar()
        self._umbral = self._clasificador.umbral if umbral is None else umbral

    async def interpretar(
        self, frase: str, anterior: Interpretacion | None = None, con_estudiante: bool = False
    ) -> Interpretacion | None:
        return self.interpretar_sincrono(frase, anterior, con_estudiante)

    def interpretar_sincrono(
        self, frase: str, anterior: Interpretacion | None = None, con_estudiante: bool = False
    ) -> Interpretacion | None:
        texto = extraer.normalizar(frase)
        hallados = extraer.parametros(texto)
        prediccion = self._clasificador.predecir(preparar(frase, con_estudiante))

        continua = anterior is not None and _continua(texto)
        if anterior is not None and continua and not _PREGUNTA_NUEVA.search(texto):
            datos = anterior.model_dump(exclude_none=True)
            nuevos = {
                "cuando": hallados.cuando,
                "aula": hallados.aula,
                "grado": hallados.grado,
                "indicador": hallados.indicador,
            }
            for clave in _CAMBIABLES:
                if nuevos[clave] is not None:
                    datos[clave] = nuevos[clave]
            # Otra aula reemplaza al grado anterior, y al revés.
            if hallados.aula is not None:
                datos.pop("grado", None)
            if hallados.grado is not None:
                datos.pop("aula", None)
            return _validar(datos)

        if prediccion.probabilidad < self._umbral:
            return Interpretacion(intencion=Intencion.NO_ENTENDIDA)
        intencion = Intencion(prediccion.intencion)
        datos = {
            "intencion": intencion.value,
            "cuando": hallados.cuando,
            "aula": hallados.aula,
            "grado": hallados.grado,
            "indicador": hallados.indicador,
            "tema": hallados.tema if intencion is Intencion.AYUDA else None,
        }
        if anterior is not None and continua:
            # Pregunta nueva que sigue a otra: lo que no dice lo toma de la anterior.
            if hallados.aula is None and hallados.grado is None:
                datos["aula"], datos["grado"] = anterior.aula, anterior.grado
            if hallados.cuando is None:
                datos["cuando"] = anterior.cuando
        relevantes = RELEVANTES[intencion] | {"intencion"}
        return _validar({k: v for k, v in datos.items() if k in relevantes})


def _continua(texto: str) -> bool:
    return bool(_CONTINUACION.match(texto)) and len(texto.split()) <= 8


def _validar(datos: dict[str, object]) -> Interpretacion | None:
    try:
        return Interpretacion.model_validate(
            {k: (v.value if hasattr(v, "value") else v) for k, v in datos.items() if v is not None}
        )
    except ValidationError:
        return None
