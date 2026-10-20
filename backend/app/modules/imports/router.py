"""Rutas de importación de nóminas PDF (Base §6.4, RF-IMP-01 a 11).

El PDF se procesa en memoria y nunca se guarda (RF-IMP-07): ni en disco ni en la
base, que solo recibe su huella SHA-256. La confirmación vuelve a recibir el
archivo y lo vuelve a leer, de modo que las filas que se aplican salen del PDF y
no de datos editables por el navegador. Las reglas las decide SQL.
"""

import asyncio
import hashlib
import json
import logging
from dataclasses import asdict
from typing import Annotated, Any
from uuid import UUID

from fastapi import APIRouter, Depends, File, Form, UploadFile
from pydantic import TypeAdapter, ValidationError

from app.core.errors import ApiError
from app.core.security import RequestId, Token
from app.core.supabase import SupabaseClient, get_supabase
from app.modules.imports.lector import Nomina, NominaRechazadaError, leer_nomina
from app.modules.imports.schemas import FilaElegida, ResultadoImportacion, VistaPrevia

router = APIRouter(tags=["importación"])
Cliente = Annotated[SupabaseClient, Depends(get_supabase)]
logger = logging.getLogger(__name__)

MAX_BYTES = 5 * 1024 * 1024
PLAZO_SEGUNDOS = 30.0
_seleccion = TypeAdapter(list[FilaElegida])


async def _leer(archivo: UploadFile, request_id: str) -> tuple[Nomina, str]:
    contenido = await archivo.read(MAX_BYTES + 1)
    await archivo.close()
    if len(contenido) > MAX_BYTES:
        raise ApiError(413, "archivo_demasiado_grande", "El archivo supera los 5 MiB.")
    try:
        # El hilo no se puede interrumpir: si vence el plazo se responde y el
        # resultado se descarta (el contenido sigue solo en memoria).
        nomina = await asyncio.wait_for(asyncio.to_thread(leer_nomina, contenido), PLAZO_SEGUNDOS)
    except NominaRechazadaError as exc:
        raise ApiError(422, exc.codigo, exc.mensaje) from exc
    except TimeoutError as exc:
        logger.warning("Lectura de nómina demorada (request_id=%s)", request_id)
        raise ApiError(422, "lectura_demorada", "La nómina tardó demasiado en leerse.") from exc
    huella = hashlib.sha256(contenido).hexdigest()
    del contenido
    return nomina, huella


def _json(valor: Any) -> Any:
    """Fechas como texto ISO para la API de datos."""
    return json.loads(json.dumps(valor, default=lambda v: v.isoformat()))


def _parametros_nomina(nomina: Nomina) -> dict[str, Any]:
    return {
        "p_encabezado": _json(asdict(nomina.encabezado)),
        "p_filas": _json([asdict(f) for f in nomina.filas]),
    }


def _resumen(nomina: Nomina) -> dict[str, int]:
    return {
        **asdict(nomina.resumen),
        "repetidas": nomina.filas_repetidas,
        "paginas": nomina.paginas,
    }


@router.post("/importaciones/vista-previa")
async def previsualizar(
    cliente: Cliente,
    token: Token,
    request_id: RequestId,
    aula_id: Annotated[UUID, Form()],
    archivo: Annotated[UploadFile, File()],
) -> VistaPrevia:
    nomina, huella = await _leer(archivo, request_id)
    vista = await cliente.rpc(
        "importacion_previsualizar",
        {"p_aula_id": str(aula_id), **_parametros_nomina(nomina)},
        token,
        request_id,
    )
    return VistaPrevia.model_validate(
        {
            **vista,
            "huella": huella,
            "encabezado": asdict(nomina.encabezado),
            "resumen": _resumen(nomina),
        }
    )


@router.post("/importaciones", status_code=201)
async def confirmar(
    cliente: Cliente,
    token: Token,
    request_id: RequestId,
    operation_id: Annotated[UUID, Form()],
    aula_id: Annotated[UUID, Form()],
    seleccion: Annotated[str, Form(max_length=100_000)],
    archivo: Annotated[UploadFile, File()],
) -> ResultadoImportacion:
    try:
        elegidas = _seleccion.validate_json(seleccion)
    except ValidationError as exc:
        raise ApiError(
            422,
            "datos_invalidos",
            "La selección de filas no es válida.",
            [{"campo": "seleccion", "mensaje": "Lista de {orden, fecha_efectiva}."}],
        ) from exc
    nomina, huella = await _leer(archivo, request_id)
    resultado = await cliente.rpc(
        "importacion_confirmar",
        {
            "p_operation_id": str(operation_id),
            "p_aula_id": str(aula_id),
            "p_huella": huella,
            "p_resumen": _resumen(nomina),
            "p_seleccion": _json([e.model_dump() for e in elegidas]),
            **_parametros_nomina(nomina),
        },
        token,
        request_id,
    )
    return ResultadoImportacion.model_validate(resultado)
