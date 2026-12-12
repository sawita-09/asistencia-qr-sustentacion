"""Las consultas del asistente con la forma REAL de las RPC (no la de los falsos del servicio)."""

from typing import Any

from app.modules.assistant.fuentes import ConsultasSupabase


class ClienteFalso:
    def __init__(self, respuestas: dict[str, Any]) -> None:
        self.respuestas = respuestas
        self.llamadas: list[tuple[str, dict[str, Any]]] = []

    async def rpc(
        self, nombre: str, parametros: dict[str, Any], token: str, request_id: str
    ) -> Any:
        self.llamadas.append((nombre, parametros))
        return self.respuestas[nombre]


async def test_la_lista_de_incidencias_toma_los_nombres_de_los_objetos() -> None:
    # api.incidencias_listar devuelve el aula, el autor y el responsable como objetos; se
    # comparaba el objeto con el nombre del aula y nunca coincidía (05-12-2026).
    cliente = ClienteFalso(
        {
            "incidencias_listar": {
                "vista": "TODAS",
                "incidencias": [
                    {
                        "fecha": "2026-12-04",
                        "estado": "PENDIENTE",
                        "aula": {"id": "a1", "nombre": "1.º A"},
                        "curso": "Comunicación",
                        "autor": {"id": "p1", "nombre": "Rosa María Vargas Díaz"},
                        "responsable": None,
                        "estudiantes": [
                            {
                                "estudiante_id": "e1",
                                "apellidos": "Palacios Gonzales",
                                "nombres": "Sebastián",
                            },
                            {"estudiante_id": "e2"},
                        ],
                        "observacion": "no se copia",
                    }
                ],
            }
        }
    )
    lista = await ConsultasSupabase(cliente, "t", "r").incidencias_lista()  # type: ignore[arg-type]
    assert lista == [
        {
            "fecha": "2026-12-04",
            "estado": "PENDIENTE",
            "aula": "1.º A",
            "curso": "Comunicación",
            "autor": "Rosa María Vargas Díaz",
            "autor_id": "p1",
            "responsable": None,
            "estudiantes": 2,
            "nombres": ["Palacios Gonzales, Sebastián"],
        }
    ]


async def test_la_auditoria_pide_solo_asistencia_y_justificaciones() -> None:
    from datetime import date

    cliente = ClienteFalso(
        {"auditoria_consultar": {"total": 0, "limite": 100, "desplazamiento": 0, "filas": []}}
    )
    await ConsultasSupabase(cliente, "t", "r").auditoria(  # type: ignore[arg-type]
        date(2026, 11, 28), date(2026, 12, 5)
    )
    assert cliente.llamadas[0][1]["p_temas"] == ["asistencia", "justificacion"]


async def test_las_rachas_piden_solo_ese_tipo_de_alerta() -> None:
    cliente = ClienteFalso(
        {
            "alertas_listar": {
                "total": 0,
                "abiertas": 0,
                "limite": 50,
                "desplazamiento": 0,
                "filas": [],
            }
        }
    )
    await ConsultasSupabase(cliente, "t", "r").rachas(None)  # type: ignore[arg-type]
    parametros = cliente.llamadas[0][1]
    assert (parametros["p_tipo"], parametros["p_limite"]) == ("RACHA_FALTAS", 50)


class ClienteAuditoria(ClienteFalso):
    """Entrega la auditoría de 100 en 100, como la base."""

    def __init__(self, total: int) -> None:
        super().__init__({})
        self.total = total

    async def rpc(
        self, nombre: str, parametros: dict[str, Any], token: str, request_id: str
    ) -> Any:
        self.llamadas.append((nombre, parametros))
        desde = parametros["p_desplazamiento"]
        filas = [
            {
                "id": n,
                "ocurrido_en": "2026-11-27T14:10:00Z",
                "tipo_actor": "USUARIO",
                "actor": "Alguien",
                "accion": "asistencia.regularizar",
                "entidad": "regularizacion",
                "entidad_id": str(n),
                "motivo": None,
                "antes": {},
                "despues": {},
                "request_id": None,
            }
            for n in range(desde, min(desde + 100, self.total))
        ]
        return {"total": self.total, "limite": 100, "desplazamiento": desde, "filas": filas}


async def test_la_auditoria_sigue_pidiendo_hasta_tener_todas_las_filas() -> None:
    from datetime import date

    cliente = ClienteAuditoria(total=250)
    pagina = await ConsultasSupabase(cliente, "t", "r").auditoria(  # type: ignore[arg-type]
        date(2026, 11, 1), date(2026, 12, 1)
    )
    assert pagina is not None
    assert [ll[1]["p_desplazamiento"] for ll in cliente.llamadas] == [0, 100, 200]
    assert [f.id for f in pagina.filas] == list(range(250))
    assert pagina.total == 250


async def test_la_auditoria_se_detiene_en_el_tope_y_conserva_el_total_real() -> None:
    from datetime import date

    cliente = ClienteAuditoria(total=1500)
    pagina = await ConsultasSupabase(cliente, "t", "r").auditoria(  # type: ignore[arg-type]
        date(2026, 3, 1), date(2026, 12, 1)
    )
    assert pagina is not None
    assert len(cliente.llamadas) == 10
    assert (len(pagina.filas), pagina.total) == (1000, 1500)
