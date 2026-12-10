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
from app.modules.assistant.ayuda import (
    MINIMO,
    MINIMO_AYUDA,
    apunta_a_una_pantalla,
    es_duda_clara,
    es_pregunta_sobre_el_sistema,
    normalizar_consulta,
)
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


# Parecido (coseno de los rasgos) desde el que una frase corregida reemplaza al modelo.
PARECIDO_MINIMO = 0.8


class InterpreteLocal:
    def __init__(self, clasificador: Clasificador | None = None, umbral: float | None = None):
        self._clasificador = clasificador or cargar()
        self._umbral = self._clasificador.umbral if umbral is None else umbral
        self._ejemplos: list[tuple[dict[str, float], Intencion]] = []
        self._firma_ejemplos: tuple[tuple[str, str], ...] = ()

    def usar_ejemplos(self, ejemplos: list[tuple[str, str]]) -> bool:
        """Frases corregidas por el administrador (RF-ASE-15): aprendizaje sin reentrenar.
        Devuelve True si cambiaron (para olvidar lo ya interpretado)."""
        firma = tuple(sorted(ejemplos))
        if firma == self._firma_ejemplos:
            return False
        vectores: list[tuple[dict[str, float], Intencion]] = []
        for frase, intencion in firma:
            try:
                tipo = Intencion(intencion)
            except ValueError:
                continue  # una intención que el sistema ya no tiene
            vectores.append((self._clasificador.vector(preparar(frase)), tipo))
        self._ejemplos = vectores
        self._firma_ejemplos = firma
        return True

    def _corregida(self, texto_preparado: str) -> Intencion | None:
        if not self._ejemplos:
            return None
        vector = self._clasificador.vector(texto_preparado)
        mejor, intencion = 0.0, None
        for ejemplo, tipo in self._ejemplos:
            parecido = sum(v * ejemplo.get(r, 0.0) for r, v in vector.items())
            if parecido > mejor:
                mejor, intencion = parecido, tipo
        return intencion if mejor >= PARECIDO_MINIMO else None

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
        lista = _LISTA_DE.get(anterior.intencion) if anterior is not None else None
        if (
            anterior is not None
            and continua
            and lista is not None
            and _QUIENES_SON.match(normalizar_consulta(frase))
        ):
            # «¿Cuántos faltaron hoy?» → «¿y quiénes son?»: la lista con los mismos datos.
            return _validar({**anterior.model_dump(exclude_none=True), "intencion": lista.value})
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

        corregida = self._corregida(preparar(frase, con_estudiante))
        if corregida is not None:
            intencion = corregida
        elif (
            # «¿Cómo cambio el horario?»: pregunta sobre una pantalla, sin un estudiante nombrado.
            "[estudiante]" not in texto
            and es_pregunta_sobre_el_sistema(frase)
            # Si el modelo no la entendió basta un parecido de ayuda; si vio datos, se exige más.
            and apunta_a_una_pantalla(
                frase, MINIMO_AYUDA if es_duda_clara(frase) else _minimo(prediccion.intencion)
            )
        ):
            intencion = Intencion.AYUDA
        elif prediccion.probabilidad < self._umbral:
            return Interpretacion(intencion=Intencion.NO_ENTENDIDA)
        else:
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
        reglas = normalizar_consulta(frase)  # «q», «xq» escritos completos
        # Patrones (F18) y riesgo (F19): sus palabras propias mandan sobre el modelo, salvo una
        # corrección del administrador o una duda sobre cómo se usa la pantalla.
        if corregida is None:
            propia = _patron_o_riesgo(reglas, intencion)
            if propia is not None and propia is not intencion:
                intencion = propia
                datos["intencion"] = intencion.value
            propia = _por_reglas(reglas, intencion, hallados.cuando)
            if propia is not None and propia is not intencion:
                intencion = propia
                datos["intencion"] = intencion.value
                datos["tema"] = hallados.tema if intencion is Intencion.AYUDA else None
        # «¿Qué aula/salón falta más?» compara aulas, no personas.
        if intencion in (
            Intencion.RANKING_FALTAS,
            Intencion.FALTAS_POR_MES,
        ) and _COMPARA_AULAS.search(reglas):
            intencion = Intencion.ESTADISTICAS
            datos["intencion"] = intencion.value
            datos["indicador"] = hallados.indicador
        # «¿Qué mes faltó más?» compara meses; «¿qué estudiantes faltaron más el mes pasado?»
        # pide personas. Se decide por lo que pregunta, no solo por el modelo.
        if intencion is Intencion.FALTAS_POR_MES and not _COMPARA_MESES.search(reglas):
            if _PIDE_PERSONAS.search(reglas):
                intencion = Intencion.RANKING_FALTAS
                datos["intencion"] = intencion.value
                datos["cuando"] = hallados.cuando
        elif (
            intencion is Intencion.RANKING_FALTAS
            and _COMPARA_MESES.search(reglas)
            and (not _PIDE_PERSONAS.search(reglas) or "[estudiante]" in reglas)
        ):
            intencion = Intencion.FALTAS_POR_MES
            datos["intencion"] = intencion.value
        # «¿El estudiante Alvarado del 2A tiene faltas en octubre?»: si se nombra a un estudiante,
        # la pregunta es sobre él, no sobre el aula (prueba de la responsable, 04-12-2026).
        if "[estudiante]" in texto and intencion in _GENERALES:
            intencion = (
                Intencion.ESTUDIANTE_DIA if _un_dia(hallados.cuando) else Intencion.ESTUDIANTE_MES
            )
            datos["intencion"] = intencion.value
            datos["cuando"] = hallados.cuando
            datos["indicador"] = hallados.indicador
        # «¿Tiene asistencia hoy?» no es el resumen del mes: con un solo día es ese día.
        if intencion is Intencion.ESTUDIANTE_MES and _un_dia(hallados.cuando):
            intencion = Intencion.ESTUDIANTE_DIA
            datos["intencion"] = intencion.value
        relevantes = RELEVANTES[intencion] | {"intencion"}
        return _validar({k: v for k, v in datos.items() if k in relevantes})


_DIA_SEMANA = r"(?:lunes|martes|miercoles|jueves|viernes)"
_FALTA_O_TARDE = r"(?:falt\w*|ausent\w*|tard\w*|no (?:viene|vienen|va|van))"
_PATRON = re.compile(
    r"\bpatron\w*\b"
    r"|\b(?:suele|suelen|siempre|concentrad\w*|cada|todos los|seguido)\b.*\b" + _DIA_SEMANA + r"\b"
    r"|\b" + _DIA_SEMANA + r"\b.*\b(?:siempre|suele|suelen|seguido)\b"
    r"|\b" + _FALTA_O_TARDE + r"\b.*\bjunt[oa]s\b|\bjunt[oa]s\b.*\b" + _FALTA_O_TARDE + r"\b"
    r"|\bcon quien\w* falta\w*\b"
)
_RIESGO = re.compile(
    r"\briesgo\b|\bpodri\w* (?:acumular|seguir faltando|faltar|dejar)\b"
    # «¿a quién debería vigilar porque puede faltar mucho?» (examen de IA, 07-12-2026)
    r"|\bpued\w* (?:faltar|seguir faltando|dejar de venir)\b|\bvigilar\b"
    r"|\bprobab\w* (?:de )?(?:que )?(?:falte|falten|siga|sigan)\b|\bprediccion\b|\bpronostico\b"
    r"|\[estudiante\].*\bsale (?:alto|medio|bajo)\b|\bsale (?:alto|medio|bajo)\b.*\[estudiante\]"
)
# «¿Qué significa riesgo medio?», «¿por qué dice datos simulados?»: dudas de uso (ayuda).
_USO = re.compile(
    r"\b(?:que significa|significa|quiere decir|(?:para|pa) que sirve|que hago"
    r"|datos simulados|se puede confiar"
    r"|confiable|por que no aparece|como (?:leo|uso|funciona|interpreto|se calcula|calcula|reviso"
    r"|descarto|veo|marco|se usa))\b"
)
# Las intenciones que se confunden con patrones o riesgo (las demás no se tocan).
_CONFUNDIBLES = frozenset(
    {
        Intencion.ALERTAS,
        Intencion.AYUDA,
        Intencion.NO_ENTENDIDA,
        Intencion.FALTAS_CUANTAS,
        Intencion.FALTAS_QUIENES,
        Intencion.TARDANZAS_QUIENES,
        Intencion.RANKING_FALTAS,
        Intencion.ESTADISTICAS,
        Intencion.ESTUDIANTE_MES,
        Intencion.ESTUDIANTE_DIAS,
        Intencion.PATRONES,
        Intencion.RIESGO,
    }
)


def _patron_o_riesgo(reglas: str, intencion: Intencion) -> Intencion | None:
    """«¿Quiénes suelen faltar los martes?» → patrones; «¿quiénes podrían acumular faltas?» →
    riesgo; «¿qué significa riesgo medio?» → ayuda. None si la frase no decide."""
    if intencion not in _CONFUNDIBLES:
        return None
    if "[estudiante]" not in reglas and _USO.search(reglas):
        return Intencion.AYUDA if intencion in (Intencion.PATRONES, Intencion.RIESGO) else None
    if _RIESGO.search(reglas) and intencion is not Intencion.ALERTAS:
        return Intencion.RIESGO
    if _PATRON.search(reglas) and intencion is not Intencion.ALERTAS:
        return Intencion.PATRONES
    return None


# Segunda prueba de la responsable (05-12-2026, tarde):
# «quiero registrar manualmente a Delgado» es cómo se hace (y dónde), no sus datos;
_HACER_ALGO = re.compile(
    r"^(?:y )?(?:quiero|quisiera|necesito|deseo|voy a|tengo que|debo|me toca|hay que)\s+"
    r"(?:registrar|marcar|anotar|justificar|corregir|suspender|poner|ingresar|hacer|cambiar)\b"
)
# «¿a qué estudiante reportó Rosa María?» es una incidencia, aunque nombre a una persona;
_INCIDENCIA = re.compile(
    r"\breport(?:o|aron|ado|ada|ados|adas)\b|\bincid\w*|\binsid\w*|\binsic\w*|\bindicen\w*"
)
# «¿algún estudiante necesita corregir su asistencia?» son los casos en revisión (pero «¿qué
# hago con los casos…?» o «¿cómo sé…?» son dudas de uso).
_NECESITA_CORRECCION = re.compile(
    r"\b(?:algun\w*|hay|quien\w*|cual\w*|que (?:alumn|estudiant)\w*)\b.*\b(?:necesit\w*"
    r"|requier\w*|tien\w* que|pendient\w*|deb\w*)\b.*\b(?:correg\w*|corrij\w*|correcci\w*)"
)
_DUDA_DE_USO = re.compile(r"^(?:y )?(?:como|que hago|q hago|para que|donde|por que)\b")
# «¿cómo hago que segundo entre más tarde mañana?», «si 1.º sale antes, ¿tengo que cerrar antes?»:
# cambiar el horario de un grado es una duda de uso aunque nombre un día (prueba del 07-12-2026:
# daba estadísticas y cierres pendientes).
_CAMBIAR_HORARIO = re.compile(
    r"\b(?:como hago|como pongo|como cambio|como le hago|puedo hacer|quiero|se puede|tengo que"
    r"|debo|hay que)\b.*\b(?:entr|sal(?:g|e|i)|cierr|cerr)\w*\b.*\b(?:antes|temprano|mas tarde"
    r"|despues|primero)\b"
)


def _por_reglas(reglas: str, intencion: Intencion, cuando: str | None) -> Intencion | None:
    """Lo que las palabras deciden mejor que el modelo. None si la frase no decide."""
    if _HACER_ALGO.match(reglas) and cuando is None:
        # Con un día («quiero justificar la falta del jueves de Ana») es mejor la respuesta con
        # los datos de ese día y el botón para justificarlo.
        return Intencion.AYUDA
    if "[estudiante]" not in reglas and _CAMBIAR_HORARIO.search(reglas):
        return Intencion.AYUDA
    if intencion is not Intencion.AYUDA and _INCIDENCIA.search(reglas):
        return Intencion.INCIDENCIAS
    if (
        "[estudiante]" not in reglas
        and not _DUDA_DE_USO.match(reglas)
        and _NECESITA_CORRECCION.search(reglas)
    ):
        return Intencion.CASOS_REVISION
    return None


_COMPARA_MESES = re.compile(
    r"\b(?:(?:que|cual|en que|en cual|cada|por|peor|mejor) mes(?:es)?|mes(?:es)? con mas)\b"
)
_COMPARA_AULAS = re.compile(
    r"\b(?:que|cual|cuales|en que|en cual) (?:aula|aulas|salon|salones|seccion|secciones|grado)\b"
    r"|\bcompar\w* .*\b(?:entre|aulas|salones|secciones|grados|quintos|cuartos|terceros"
    r"|segundos|primeros)\b"
)
_PIDE_PERSONAS = re.compile(r"\b(?:estudiantes?|alumnos?|alumnas?|quien|quienes|chicos?)\b")


# Preguntas generales que, con un estudiante nombrado, son sobre él.
_GENERALES = frozenset(
    {
        Intencion.FALTAS_CUANTAS,
        Intencion.FALTAS_QUIENES,
        Intencion.TARDANZAS_QUIENES,
        Intencion.RANKING_FALTAS,
        Intencion.ESTADISTICAS,
        Intencion.JUSTIFICACIONES,
        Intencion.SIN_REGISTRO,
    }
)

_LISTA_DE = {
    Intencion.FALTAS_CUANTAS: Intencion.FALTAS_QUIENES,
    Intencion.SUSPENSIONES: Intencion.SUSPENSIONES,
}
_QUIENES_SON = re.compile(
    r"^(?:y|e)?\s*(?:quienes|cuales|que alumnos|que estudiantes)(?: son| fueron)?\s*\??$"
)


def _minimo(prevista: str) -> float:
    """Si el modelo no la entendió basta un parecido de ayuda; si vio datos, se exige más."""
    return MINIMO_AYUDA if prevista == Intencion.NO_ENTENDIDA.value else MINIMO


def _un_dia(cuando: str | None) -> bool:
    return cuando is not None and (
        cuando in ("hoy", "ayer", "anteayer", "manana") or cuando.startswith(("dia:", "fecha:"))
    )


def _continua(texto: str) -> bool:
    # Sin los signos de apertura: «¿y en 2B?» continúa igual que «y en 2B» (10-12-2026).
    texto = texto.lstrip("¿¡ \t\"'«(")
    return bool(_CONTINUACION.match(texto)) and len(texto.split()) <= 8


def _validar(datos: dict[str, object]) -> Interpretacion | None:
    try:
        return Interpretacion.model_validate(
            {k: (v.value if hasattr(v, "value") else v) for k, v in datos.items() if v is not None}
        )
    except ValidationError:
        return None
