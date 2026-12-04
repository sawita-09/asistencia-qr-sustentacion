"""Lo que el asistente devuelve a la pantalla (Base §6.17, RF-ASE-04 y 05)."""

from typing import Literal
from uuid import UUID

from pydantic import BaseModel, Field

from app.modules.assistant.intenciones import Intencion

TipoRespuesta = Literal[
    "respuesta",  # con datos o con un atajo a la pantalla
    "elegir_estudiante",  # varios coinciden, o hace falta elegirlo con el buscador
    "no_entendida",
    "no_permitida",
    "sin_permiso",  # su rol no puede consultar eso (la base respondió 403)
    "sin_servicio",  # Cloudflare no responde o se agotó el cupo: botones
]

# Botones que funcionan sin el modelo (RF-ASE-08). Con el registro de uso (F17-B2) serán las
# frecuentes de cada cuenta (RF-ASE-11).
SUGERENCIAS = (
    "¿Cuántos faltaron hoy?",
    "¿Quiénes llegaron tarde hoy?",
    "¿Quiénes no han marcado todavía?",
    "¿Hay alertas nuevas?",
    "¿Cómo justifico una falta?",
)


class Atajo(BaseModel):
    """Abre una pantalla con los datos ya puestos. Nunca guarda nada: lo hace la persona."""

    texto: str
    ruta: str


class Candidato(BaseModel):
    id: UUID
    nombre: str


class Respuesta(BaseModel):
    tipo: TipoRespuesta
    intencion: Intencion | None = None
    # Lo que se entendió (cuándo, aula, grado, indicador, tema): se registra para las preguntas
    # frecuentes (RF-ASE-09, 11). Nunca el estudiante ni la frase.
    parametros: dict[str, object] = Field(default_factory=dict)
    texto: str
    lineas: list[str] = Field(default_factory=list)
    atajos: list[Atajo] = Field(default_factory=list)
    candidatos: list[Candidato] = Field(default_factory=list)
    sugerencias: list[str] = Field(default_factory=lambda: list(SUGERENCIAS))
