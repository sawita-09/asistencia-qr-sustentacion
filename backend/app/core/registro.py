"""Registro (logs) sin datos sensibles (RNF-16, D04).

En producción cada línea es un objeto JSON con `request_id`. Las peticiones se
registran con método, ruta **sin la consulta** (una búsqueda puede llevar un
documento), estado y duración; nunca cabeceras, tokens ni cuerpos.
"""

import json
import logging
import time
from contextvars import ContextVar
from typing import Literal

request_id_actual: ContextVar[str] = ContextVar("request_id_actual", default="")

_CAMPOS_EXTRA = ("metodo", "ruta", "estado", "duracion_ms")


class FormatoJson(logging.Formatter):
    def format(self, record: logging.LogRecord) -> str:
        datos: dict[str, object] = {
            "instante": time.strftime("%Y-%m-%dT%H:%M:%S", time.gmtime(record.created))
            + f".{int(record.msecs):03d}Z",
            "nivel": record.levelname,
            "origen": record.name,
            "mensaje": record.getMessage(),
            "request_id": getattr(record, "request_id", "") or request_id_actual.get(),
        }
        for campo in _CAMPOS_EXTRA:
            if hasattr(record, campo):
                datos[campo] = getattr(record, campo)
        if record.exc_info and record.exc_info[0] is not None:
            datos["excepcion"] = record.exc_info[0].__name__
        return json.dumps(datos, ensure_ascii=False)


def configurar_registro(nivel: str, formato: Literal["texto", "json"]) -> None:
    """Texto legible en local; JSON en producción (también para los mensajes de Uvicorn)."""
    if formato == "texto":
        logging.basicConfig(level=nivel)
        return
    manejador = logging.StreamHandler()
    manejador.setFormatter(FormatoJson())
    raiz = logging.getLogger()
    raiz.handlers[:] = [manejador]
    raiz.setLevel(nivel)
    for nombre in ("uvicorn", "uvicorn.error"):
        registro = logging.getLogger(nombre)
        registro.handlers[:] = []
        registro.propagate = True
    # El acceso de Uvicorn imprime la URL con su consulta (una búsqueda puede llevar un
    # documento): se apaga; lo reemplaza el registro propio de cada petición, sin consulta.
    logging.getLogger("uvicorn.access").disabled = True
    # httpx registra cada llamada a Supabase (con su URL): solo advertencias.
    logging.getLogger("httpx").setLevel(logging.WARNING)
