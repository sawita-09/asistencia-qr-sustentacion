"""Un estudiante recién matriculado se tapa en la siguiente pregunta (privacidad, N-242)."""

from typing import Any
from uuid import uuid4

from app.modules.assistant.filtro import EstudianteNombre, IndiceNombres, filtrar
from app.modules.assistant.fuentes import NombresEnMemoria


class ClienteFalso:
    def __init__(self) -> None:
        self.nombres: list[dict[str, Any]] = []
        self.llamadas = 0

    async def rpc_servicio(self, nombre: str, parametros: dict[str, Any], request_id: str) -> Any:
        assert nombre == "asistente_nombres"
        self.llamadas += 1
        return list(self.nombres)


async def test_un_estudiante_nuevo_se_tapa_en_la_siguiente_pregunta() -> None:
    cliente = ClienteFalso()
    memoria = NombresEnMemoria()
    cliente.nombres = [{"id": str(uuid4()), "apellidos": "Quispe Mamani", "nombres": "Ana"}]
    await memoria.obtener(cliente, "r1")  # type: ignore[arg-type]

    cliente.nombres.append(
        {"id": str(uuid4()), "apellidos": "Huarcaya Llontop", "nombres": "Teodora"}
    )
    nombres = await memoria.obtener(cliente, "r2")  # type: ignore[arg-type]
    indice = IndiceNombres(EstudianteNombre(n.id, n.apellidos, n.nombres) for n in nombres)

    filtrada = filtrar("cuantas faltas tiene Teodora Huarcaya Llontop este mes", indice)
    assert filtrada.texto == "cuantas faltas tiene [ESTUDIANTE] este mes"
    assert cliente.llamadas == 2
