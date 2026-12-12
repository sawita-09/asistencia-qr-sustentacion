"""Preguntas sobre el sistema: el asistente explica cada pantalla con lo que dice la ayuda."""

import importlib.util
import json
from datetime import date
from pathlib import Path

import pytest

from app.modules.assistant.ayuda import ARCHIVO, buscador, es_pregunta_sobre_el_sistema
from app.modules.assistant.servicio import Asistente
from tests.assistant.test_servicio import A5A, A5B, ConsultasFalsas, ModeloFalso, contexto

SCRIPT = Path(__file__).parents[2] / "scripts" / "exportar_ayuda_asistente.py"
CAPITULOS_FRONTEND = Path(__file__).parents[3] / "frontend" / "src" / "ayuda" / "capitulos"


@pytest.mark.skipif(not CAPITULOS_FRONTEND.is_dir(), reason="sin el frontend al lado")
def test_lo_que_explica_el_asistente_esta_al_dia_con_la_ayuda() -> None:
    """Si cambia un capítulo, hay que volver a correr scripts/exportar_ayuda_asistente.py."""
    spec = importlib.util.spec_from_file_location("exportar", SCRIPT)
    assert spec is not None and spec.loader is not None
    modulo = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(modulo)
    assert modulo.exportar() == json.loads(ARCHIVO.read_text(encoding="utf-8"))


def test_todos_los_capitulos_del_personal_tienen_para_que_y_pasos() -> None:
    capitulos = buscador().capitulos
    assert len(capitulos) >= 35
    assert all(c.para_que and c.pasos for c in capitulos)
    assert {c.id for c in capitulos if c.recorrido} >= {"escaner", "inicio", "cierre-dia"}


@pytest.mark.parametrize(
    ("frase", "capitulo"),
    [
        ("para que es la relacion diaria?", "relacion-diaria"),
        ("cual es la relacion diaria de presenciales", "relacion-diaria"),
        ("para que sirve alertas de asistencia", "alertas"),
        ("como uso el escaner", "escaner"),
        ("como registro a un alumno sin carnet", "registro-manual"),
        ("como cierro el mes", "cierre-mensual"),
        ("donde veo las estadisticas", "estadisticas"),
        ("como importo la nomina del siagie", "importar-nominas"),
        ("como apruebo a un apoderado", "solicitudes-apoderados"),
        ("como invito a un docente", "personal"),
        ("como cambio mi contraseña", "acceso"),
        ("explicame el reporte mensual", "reporte-mensual"),
    ],
)
def test_encuentra_la_pantalla(frase: str, capitulo: str) -> None:
    encontrado = buscador().buscar(frase)
    assert encontrado is not None
    assert encontrado.id == capitulo


@pytest.mark.parametrize(
    "frase", ["para que sirve la relacion diaria", "¿Qué es el cierre del día?", "como uso esto"]
)
def test_reconoce_preguntas_sobre_el_sistema(frase: str) -> None:
    assert es_pregunta_sobre_el_sistema(frase)


@pytest.mark.parametrize("frase", ["hay alertas", "cuantos faltaron hoy", "quienes faltaron"])
def test_no_confunde_preguntas_de_datos(frase: str) -> None:
    assert not es_pregunta_sobre_el_sistema(frase)


async def _responder(frase: str, respuesta: dict[str, str], roles: set[str] | None = None):  # type: ignore[no-untyped-def]
    consultas = ConsultasFalsas()
    resultado = await Asistente(ModeloFalso(respuesta)).responder(frase, contexto(roles), consultas)
    return resultado, consultas


async def test_para_que_sirve_explica_aunque_el_modelo_vea_datos() -> None:
    # Prueba de la responsable (04-12-2026): daba la lista de alertas.
    r, consultas = await _responder(
        "para que sirve alertas de asistencia", {"intencion": "alertas"}
    )
    assert r.intencion is not None and r.intencion.value == "ayuda"
    assert r.texto.startswith("«Alertas de asistencia»: ")
    assert r.lineas and r.lineas[0].startswith("1. ")
    assert consultas.llamadas == []


async def test_si_no_entiende_pero_nombra_una_pantalla_la_explica() -> None:
    r, _ = await _responder(
        "cual es la relacion diaria de presenciales", {"intencion": "no_entendida"}
    )
    # Con el nombre viejo («relación diaria») encuentra la pantalla y la nombra como hoy
    # (nombres más simples, 05-12-2026).
    assert r.texto.startswith("«Asistencia del día»: ")
    assert [a.texto for a in r.atajos] == ["Abrir «Asistencia del día»", "Leer en la ayuda"]


async def test_lo_ajeno_sigue_sin_entenderse() -> None:
    r, _ = await _responder("cuentame un chiste", {"intencion": "no_entendida"})
    assert r.tipo == "no_entendida"


async def test_con_recorrido_guiado_ofrece_mostrarlo_en_la_pantalla() -> None:
    r, _ = await _responder("como uso el escaner", {"intencion": "ayuda"})
    assert ("Mostrarme en la pantalla", "/asistencia/escaner?recorrido=1") in [
        (a.texto, a.ruta) for a in r.atajos
    ]


async def test_si_el_rol_no_usa_la_pantalla_lo_dice_sin_pasos() -> None:
    r, _ = await _responder("como uso el escaner", {"intencion": "ayuda"}, roles={"DOCENTE"})
    assert "tu cuenta no tiene ese permiso" in r.texto
    assert not any(linea[:2].rstrip(".").isdigit() for linea in r.lineas)  # sin pasos
    assert [a.ruta for a in r.atajos] == ["/ayuda/escaner"]


async def test_la_ficha_de_un_estudiante_se_abre_con_un_boton() -> None:
    # «cual es la ficha de Figueroa?» respondía «No puedo responder eso» (04-12-2026).
    r, consultas = await _responder(
        "cual es la ficha de Ana Quispe?", {"intencion": "estudiante_ficha"}
    )
    assert r.texto.startswith("Ficha de Quispe Rojas, Ana Lucía")
    assert [(a.texto, a.ruta) for a in r.atajos] == [
        ("Abrir la ficha", "/estudiantes/00000000-0000-0000-0000-000000000001")
    ]
    assert consultas.llamadas == []


async def test_la_ficha_con_varios_parecidos_pide_elegir() -> None:
    r, _ = await _responder("busca a Garcia", {"intencion": "estudiante_ficha"})
    assert r.tipo == "elegir_estudiante"
    assert len(r.candidatos) == 2


async def test_como_abro_la_ficha_de_alguien_no_explica_la_pantalla() -> None:
    r, _ = await _responder("como abro la ficha de Ana Quispe?", {"intencion": "estudiante_ficha"})
    assert r.atajos[0].texto == "Abrir la ficha"


# Prueba de la responsable (04-12-2026, tarde): respondían «Eso se ve en…» o explicaban otra cosa.
async def test_que_aulas_no_cerraron_el_dia() -> None:
    r, consultas = await _responder(
        "que aulas no estan cerradas?", {"intencion": "cierres_pendientes"}
    )
    assert r.texto.startswith("Hoy, ")
    assert "1 aula sin cerrar el día de 2" in r.texto
    assert r.lineas == ["5.º A"]
    assert consultas.llamadas[0][0] == "relacion"


async def test_esta_cerrada_un_aula() -> None:
    r, _ = await _responder(
        "esta cerrada el aula de 4B?", {"intencion": "cierres_pendientes", "aula": "4B"}
    )
    assert r.texto.endswith("el día ya está cerrado.")


async def test_a_que_hora_termina_el_dia() -> None:
    r, _ = await _responder("a que hora termina el dia de clases?", {"intencion": "horario"})
    assert r.texto == "Horario general de hoy:"
    assert "Entrada: 07:30 (puntual hasta las 07:40)" in r.lineas
    assert "Salida: 13:00 (se puede marcar hasta las 14:00)" in r.lineas


async def test_que_significa_la_j_aunque_el_modelo_vea_datos() -> None:
    r, consultas = await _responder(
        "xq me sale J para un estudiante?", {"intencion": "sin_registro"}
    )
    assert r.texto.startswith("J es falta justificada")
    assert any(a.ruta == "/asistencia/justificaciones" for a in r.atajos)
    assert consultas.llamadas == []


async def test_por_que_no_puedo_escanear_explica_el_escaner() -> None:
    r, _ = await _responder("porque no puedo scanear", {"intencion": "sin_registro"})
    assert r.texto.startswith("«Escáner QR»")


async def test_quienes_estan_fuera_o_sin_salida() -> None:
    r, consultas = await _responder(
        "algun estudiante se quedo despues de clases?", {"intencion": "salidas_fuera"}
    )
    assert "1 estudiante fuera sin volver y 1 estudiante sin salida registrada" in r.texto
    assert r.lineas[0].endswith("fuera (volvía a las 11:00)")
    assert consultas.llamadas[0][0] == "salidas"


async def test_casos_en_revision_sin_abiertos() -> None:
    r, _ = await _responder("hay casos en revision?", {"intencion": "casos_revision"})
    assert r.texto == "No hay casos en revisión abiertos."


@pytest.mark.parametrize(
    ("frase", "pantalla"),
    [
        # Del examen reservado (no se entrenó con él): uno que acierta, para que no se pierda.
        ("el lector no reconoce el codigo del carnet", "escaner"),
    ],
)
def test_el_modelo_de_pantallas_entiende_problemas_sin_nombrar_la_pantalla(
    frase: str, pantalla: str
) -> None:
    from app.modules.assistant.ayuda import pantalla_probable

    capitulo, _ = pantalla_probable(frase)
    assert capitulo is not None and capitulo.id == pantalla


def _con_aulas() -> object:
    """El contexto con el aula en cada nombre, como en el sistema («— 4.º B»)."""
    from dataclasses import replace

    from tests.assistant.test_servicio import JUAN, ROSA

    base = contexto()
    nombres = dict(base.nombres)
    nombres[JUAN.id] = f"{JUAN.apellidos}, {JUAN.nombres} — 4.º B"
    nombres[ROSA.id] = f"{ROSA.apellidos}, {ROSA.nombres} — 5.º A"
    return replace(base, nombres=nombres)


async def test_el_aula_dicha_elige_entre_los_que_se_llaman_igual() -> None:
    # «el estudiante Alvarado del aula 2A…» respondía por toda el aula (04-12-2026).
    from tests.assistant.test_servicio import ROSA

    r = await Asistente(ModeloFalso({"intencion": "estudiante_ficha"})).responder(
        "la ficha de Garcia del aula 5A",
        _con_aulas(),
        ConsultasFalsas(),  # type: ignore[arg-type]
    )
    assert r.atajos[0].ruta == f"/estudiantes/{ROSA.id}"


async def test_en_que_aula_esta_un_estudiante() -> None:
    r = await Asistente(ModeloFalso({"intencion": "estudiante_ficha"})).responder(
        "en que aula esta Garcia Torres?",
        _con_aulas(),
        ConsultasFalsas(),  # type: ignore[arg-type]
    )
    assert r.texto == "García Torres, Juan está en 4.º B."


# Preguntas sobre el personal (pedido de la responsable, 04-12-2026).
async def test_quien_es_el_tutor_de_un_aula() -> None:
    r, _ = await _responder(
        "quien es la tutora de 5A", {"intencion": "docentes_aula", "aula": "5A"}
    )
    assert r.texto == "5.º A: tutoría de Ramírez Vega, Rosa."


async def test_que_aulas_tiene_un_docente() -> None:
    r, _ = await _responder("que aulas tiene la profe Ramirez", {"intencion": "aulas_docente"})
    assert r.texto == "Ramírez Vega, Rosa: tutoría de 5.º A; curso en 4.º B."


async def test_quienes_son_los_auxiliares_y_quien_no_activo() -> None:
    r, _ = await _responder("quienes son los auxiliares", {"intencion": "personal"})
    assert r.texto == "Personal con cuenta activa: 1 auxiliar."
    assert r.lineas == ["Mendoza Ríos, Jorge (auxiliar)"]
    r, _ = await _responder("quien no activo su cuenta", {"intencion": "personal"})
    assert r.texto == "1 persona sin activar su cuenta."


async def test_ultimo_ingreso_de_alguien_del_personal() -> None:
    r, _ = await _responder(
        "cuando entro por ultima vez la profesora Ramirez", {"intencion": "personal"}
    )
    assert r.texto.startswith("Ramírez Vega, Rosa (docente): último ingreso el 30/11/2026")


async def test_actividad_del_personal() -> None:
    r, _ = await _responder(
        "cuanto registro el auxiliar Mendoza hoy",
        {"intencion": "actividad_personal", "cuando": "hoy"},
    )
    assert r.lineas[0].startswith("Jorge Mendoza Ríos: 120 ingresos con QR")


async def test_sin_permiso_no_se_ve_el_personal() -> None:
    from tests.assistant.test_servicio import ConsultasFalsas as Falsas

    consultas = Falsas()
    consultas.sin_personal = True
    r = await Asistente(ModeloFalso({"intencion": "aulas_docente"})).responder(
        "que aulas tiene la profe Ramirez", contexto({"DOCENTE"}), consultas
    )
    assert r.texto.startswith("Eso lo ve el administrador")
    assert not r.lineas


def test_plurales_del_espanol() -> None:
    from app.modules.assistant.servicio import _cuantas

    assert _cuantas(3, "auxiliar") == "3 auxiliares"
    assert _cuantas(2, "administrador") == "2 administradores"
    assert _cuantas(4, "falta justificada") == "4 faltas justificadas"
    assert _cuantas(1, "docente") == "1 docente"
    assert _cuantas(26, "justificación") == "26 justificaciones"
    assert _cuantas(2, "sesión") == "2 sesiones"


# Las 5 preguntas pedidas por la responsable (04-12-2026, noche).
async def test_que_dias_falto_un_estudiante() -> None:
    r, _ = await _responder(
        "que dias falto Ana Quispe en noviembre",
        {"intencion": "estudiante_dias", "cuando": "mes:11"},
    )
    assert "faltó 1 día" in r.texto
    assert r.lineas == ["jueves 26 de noviembre"]


async def test_cuando_falto_por_ultima_vez() -> None:
    r, _ = await _responder(
        "cuando falto por ultima vez Ana Quispe", {"intencion": "estudiante_ultima"}
    )
    assert r.texto == "Quispe Rojas, Ana Lucía faltó por última vez el jueves 26 de noviembre."


async def test_estudiantes_sin_apoderado() -> None:
    r, consultas = await _responder(
        "que alumnos de 5A no tienen apoderado", {"intencion": "sin_apoderado", "aula": "5A"}
    )
    assert r.texto == "5.º A: 1 estudiante sin apoderado vinculado."
    assert r.lineas == ["Mamani Flores, Luis"]
    assert consultas.llamadas[0][:2] == ("sin_apoderado", "SIN")
    r, consultas = await _responder(
        "quienes tienen solicitud pendiente", {"intencion": "sin_apoderado"}
    )
    assert consultas.llamadas[0][1] == "PENDIENTE"


async def test_quien_cambio_la_asistencia() -> None:
    r, _ = await _responder(
        "quien corrigio la asistencia de Ana Quispe", {"intencion": "quien_cambio"}, roles={"ADMIN"}
    )
    assert "1 cambio en su asistencia" in r.texto
    assert r.lineas == [
        "27/11 09:10: Jorge Mendoza Ríos corrigió la asistencia"
        " — motivo: Llegó con permiso de la dirección"
    ]


async def test_comparar_este_mes_con_el_anterior() -> None:
    r, consultas = await _responder(
        "faltaron mas este mes que el anterior en 5A",
        {"intencion": "comparar_periodos", "cuando": "este_mes", "aula": "5A"},
    )
    assert r.texto.startswith("5.º A: diciembre")
    assert "igual que noviembre" in r.texto
    assert r.texto.endswith("Ojo: el periodo actual todavía no termina.")
    assert [c[1].month for c in consultas.llamadas if c[0] == "estadisticas"] == [12, 11]


async def test_comparar_dos_meses_nombrados() -> None:
    _, consultas = await _responder(
        "compara octubre con noviembre", {"intencion": "comparar_periodos", "cuando": "mes:10"}
    )
    assert sorted(c[1].month for c in consultas.llamadas if c[0] == "estadisticas") == [10, 11]
    # Dos meses ya terminados: sin aviso.
    r, _ = await _responder(
        "compara octubre con noviembre", {"intencion": "comparar_periodos", "cuando": "mes:10"}
    )
    assert "Ojo" not in r.texto


async def test_que_dias_falto_no_cuenta_los_dias_que_vino() -> None:
    # En diciembre solo tiene un día puntual: no es una falta.
    r, _ = await _responder("que dias falto Ana Quispe este mes", {"intencion": "estudiante_dias"})
    assert "no faltó ningún día" in r.texto
    assert r.lineas == []


# La segunda tanda de la lista (04-12-2026, noche).
async def test_permanencias_de_hoy() -> None:
    r, _ = await _responder("quienes tienen permanencia hoy", {"intencion": "permanencias"})
    assert r.texto == "Hoy hay 2 estudiantes con permanencia."
    assert r.lineas[0] == (
        "Quispe Rojas, Ana Lucía — 5.º A: hasta las 15:30 (Ensayo de danza); sigue en el colegio"
    )
    r, _ = await _responder("permanencias de 4B", {"intencion": "permanencias", "aula": "4B"})
    assert r.texto == "Hoy hay 1 estudiante con permanencia."


async def test_meses_sin_cerrar() -> None:
    r, _ = await _responder("que meses faltan cerrar", {"intencion": "meses_abiertos"})
    assert r.texto == "2 meses sin cerrar:"
    assert r.lineas == ["Octubre: 5.º A", "Noviembre: 4.º B, 5.º A"]
    r, _ = await _responder(
        "esta cerrado octubre en 4B",
        {"intencion": "meses_abiertos", "cuando": "mes:10", "aula": "4B"},
    )
    assert r.texto == "Octubre en 4.º B ya está cerrado."


async def test_incidencias_pendientes_de_un_aula() -> None:
    r, _ = await _responder(
        "incidencias pendientes de 4B", {"intencion": "incidencias", "aula": "4B"}
    )
    assert r.texto == "1 incidencia pendiente de 4.º B."
    assert r.lineas == [
        "30/11 — 4.º B, Matemática: pendiente; la reportó Rosa Ramírez Vega (2 estudiantes)"
    ]


async def test_suspendidos_de_un_aula() -> None:
    r, _ = await _responder("hay suspendidos en 4B", {"intencion": "suspensiones", "aula": "4B"})
    assert r.texto.startswith("No hay estudiantes suspendidos")


async def test_dias_de_clase_y_proximo_feriado() -> None:
    r, _ = await _responder(
        "cuantos dias de clase hay este mes", {"intencion": "calendario", "cuando": "este_mes"}
    )
    assert "día" in r.texto and "de clase" in r.texto
    r, _ = await _responder("cuando es el proximo feriado", {"intencion": "calendario"})
    assert (
        r.texto == "El próximo día sin clases es el martes 8 de diciembre (Inmaculada Concepción)."
    )


def test_dos_preguntas_en_una_frase() -> None:
    from app.modules.assistant.servicio import dividir_preguntas

    assert dividir_preguntas("¿cuántos faltaron hoy y quiénes llegaron tarde?") == [
        "cuántos faltaron hoy",
        "quiénes llegaron tarde",
    ]
    assert dividir_preguntas("faltas y tardanzas de 5A") == ["faltas y tardanzas de 5A"]


async def test_dos_preguntas_se_responden_las_dos() -> None:
    class DosModelos(ModeloFalso):
        async def interpretar(self, frase, anterior=None, con_estudiante=False):  # type: ignore[no-untyped-def]
            from app.modules.assistant.intenciones import Interpretacion

            if "tarde" in frase:
                return Interpretacion(
                    intencion="tardanzas_quienes", cuando=anterior.cuando if anterior else None
                )
            return Interpretacion(intencion="faltas_cuantas", cuando="hoy")

    r = await Asistente(DosModelos()).responder(
        "cuantos faltaron hoy y quienes llegaron tarde", contexto(), ConsultasFalsas()
    )
    assert any(linea.startswith("Además: ") for linea in r.lineas)


# Prueba de la responsable (05-12-2026), con la cuenta de administradora.
@pytest.mark.parametrize(
    ("frase", "capitulo"),
    [
        ("como puedo añadir a mi hijo?", "mi-familia"),
        ("Como puedo agregar a mi hijo?", "mi-familia"),
        ("como puedo vincularme con un estudiante?", "mi-familia"),
        ("como veo la asistencia de mi hijo?", "asistencia-hijo"),
    ],
)
def test_las_preguntas_de_madre_o_padre_van_a_mi_familia(frase: str, capitulo: str) -> None:
    from app.modules.assistant.ayuda import pantalla_probable

    encontrado, _ = pantalla_probable(frase)
    assert encontrado is not None and encontrado.id == capitulo


async def test_el_personal_agrega_a_su_hijo_desde_mi_familia() -> None:
    r, consultas = await _responder("como puedo añadir a mi hijo?", {"intencion": "ayuda"})
    assert r.texto.startswith("«Mi familia»: ")
    assert "está en tu menú, en «Mi familia»" in r.texto
    assert any("Agregar estudiante" in linea for linea in r.lineas)
    assert [a.ruta for a in r.atajos] == [
        "/mi-familia",
        "/apoderados/solicitudes",
        "/ayuda/familias/mi-familia",
    ]
    assert consultas.llamadas == []


async def test_la_cuenta_de_familia_la_crea_la_familia() -> None:
    from app.modules.assistant.servicio import _explicar_pantalla

    registro = next(c for c in buscador().capitulos if c.id == "registro-familia")
    r = _explicar_pantalla(registro, frozenset({"AUXILIAR"}))
    assert "Lo hace la familia desde su celular" in r.texto
    assert [a.ruta for a in r.atajos] == [
        "/apoderados/solicitudes",
        "/ayuda/familias/registro-familia",
    ]
    # «Asistencia de mi hijo» no está en la guía pública: sin «Leer en la ayuda».
    hijo = next(c for c in buscador().capitulos if c.id == "asistencia-hijo")
    assert [a.ruta for a in _explicar_pantalla(hijo, frozenset({"ADMIN"})).atajos] == [
        "/mi-familia"
    ]


async def test_ultima_conexion_de_los_auxiliares() -> None:
    r, _ = await _responder(
        "cuando fue la ultima conexion de el persona auxiliar", {"intencion": "personal"}
    )
    assert r.texto == "Personal con cuenta activa: 1 auxiliar."
    assert r.lineas == ["Mendoza Ríos, Jorge (auxiliar): todavía no activa su cuenta"]
    # Sin preguntar por el ingreso, la lista de siempre.
    r, _ = await _responder("quienes son los docentes", {"intencion": "personal"})
    assert r.lineas == ["Ramírez Vega, Rosa (docente)"]


async def test_el_ultimo_ingreso_se_dice_en_hora_de_lima() -> None:
    r, _ = await _responder(
        "cuando entro por ultima vez la profesora Ramirez", {"intencion": "personal"}
    )
    # 13:05 UTC son las 08:05 en Lima.
    assert r.texto == "Ramírez Vega, Rosa (docente): último ingreso el 30/11/2026 a las 08:05."


async def test_que_auxiliar_hizo_un_cambio_ultimamente() -> None:
    r, consultas = await _responder(
        "que auxiliar hizo un cambio ultimamente", {"intencion": "quien_cambio"}, roles={"ADMIN"}
    )
    assert r.texto == (
        "Cambios en la asistencia en los últimos 7 días: 1 cambio (Jorge Mendoza Ríos, 1 cambio)."
    )
    assert r.lineas == [
        "27/11 09:10: Jorge Mendoza Ríos corrigió la asistencia"
        " — motivo: Llegó con permiso de la dirección"
    ]
    assert ("auditoria", date(2026, 11, 24), date(2026, 12, 1)) in consultas.llamadas
    # Sin decir el rol, los cambios de todos.
    r, _ = await _responder(
        "quien hizo cambios esta semana", {"intencion": "quien_cambio"}, roles={"ADMIN"}
    )
    assert r.texto.endswith("2 cambios (Otra Persona, 1 cambio; Jorge Mendoza Ríos, 1 cambio).")
    assert r.lineas[0].startswith("27/11 10:00: Otra Persona corrigió la asistencia")


async def test_un_docente_no_hizo_cambios() -> None:
    r, _ = await _responder(
        "algun docente cambio algo esta semana", {"intencion": "quien_cambio"}, roles={"ADMIN"}
    )
    assert r.texto == (
        "En los últimos 7 días, ningún docente corrigió, justificó ni anuló asistencias."
    )


async def test_la_duda_de_uso_responde_con_su_pregunta_frecuente() -> None:
    # Prueba de la responsable (07-12-2026): «¿cómo hago que solo 1.º salga antes?» daba solo la
    # explicación general de Horarios (y «… entre más tarde mañana», estadísticas).
    for frase in (
        "¿cómo hago para que solo primero salga más temprano hoy?",
        "como hago que segundo entre mas tarde mañana",
    ):
        r, consultas = await _responder(frase, {"intencion": "estadisticas", "cuando": "manana"})
        assert r.intencion is not None and r.intencion.value == "ayuda", frase
        assert r.texto.startswith("¿Cómo cambio el horario de un solo grado"), frase
        assert "Un grado" in r.texto and consultas.llamadas == []


async def test_la_pregunta_general_sigue_con_la_explicacion_de_la_pantalla() -> None:
    r, _ = await _responder("como reviso una alerta", {"intencion": "ayuda"})
    assert r.texto.startswith("«Alertas de asistencia»: ")


async def test_que_puedo_hacer_resume_lo_del_rol() -> None:
    # Prueba de la responsable (07-12-2026): caía en «Docentes y sus aulas».
    r, consultas = await _responder(
        "que cosas puedo hacer?", {"intencion": "ayuda"}, roles={"AUXILIAR"}
    )
    assert r.texto == "Como auxiliar puedes:"
    assert any("Escáner QR" in linea for linea in r.lineas)
    assert consultas.llamadas == []


async def test_como_justifico_una_falta_no_lleva_a_la_pantalla_de_la_familia() -> None:
    # Informe de la IA (10-12-2026): el botón frecuente «¿Cómo justifico una falta?» respondía
    # con «Asistencia de mi hijo». Al personal le toca su pantalla de justificaciones.
    r, _ = await _responder(
        "¿Cómo justifico una falta?", {"intencion": "ayuda", "tema": "justificar"}
    )
    assert "mi hijo" not in r.texto.lower()
    assert "/ayuda/justificaciones" in [a.ruta for a in r.atajos]


async def test_si_habla_de_su_hijo_si_lleva_a_la_pantalla_de_la_familia() -> None:
    r, _ = await _responder("¿cómo veo la asistencia de mi hijo?", {"intencion": "ayuda"})
    assert "mi hijo" in r.texto.lower()


async def test_el_auxiliar_sabe_que_solo_se_miraron_sus_propios_cambios() -> None:
    # La base solo le entrega al auxiliar lo que hizo él: «nadie corrigió» era falso.
    r, _ = await _responder(
        "algun docente cambio algo esta semana", {"intencion": "quien_cambio"}, roles={"AUXILIAR"}
    )
    assert r.texto == "En los últimos 7 días no corregiste, justificaste ni anulaste asistencias."
    assert r.lineas == [
        "Solo se ven tus propios cambios; los de otras personas los ve el administrador."
    ]
    r, _ = await _responder(
        "quien corrigio la asistencia de Ana Quispe",
        {"intencion": "quien_cambio"},
        roles={"AUXILIAR"},
    )
    assert r.lineas[-1].startswith("Solo se ven tus propios cambios")


async def test_si_la_auditoria_no_entro_completa_la_respuesta_lo_dice() -> None:
    class Recortada(ConsultasFalsas):
        async def auditoria(self, desde: date, hasta: date):  # type: ignore[no-untyped-def]
            pagina = await super().auditoria(desde, hasta)
            assert pagina is not None
            return pagina.model_copy(update={"total": 1500})

    resultado = await Asistente(ModeloFalso({"intencion": "quien_cambio"})).responder(
        "quien corrigio la asistencia de Ana Quispe", contexto(), Recortada()
    )
    assert resultado.lineas[-1].startswith("Se revisaron los 2 cambios más recientes de 1500")


async def test_la_docente_que_solo_dicta_en_un_aula_no_recibe_un_no_hay_falso() -> None:
    # En 4.º B dicta un curso y de 5.º A es tutora: la base solo le da las alertas de su tutoría.
    for intencion in ("alertas", "patrones", "riesgo", "sin_apoderado"):
        r, consultas = await _responder(
            f"{intencion} de 4B", {"intencion": intencion, "aula": "4B"}, roles={"DOCENTE"}
        )
        assert r.texto.startswith("En 4.º B dictas un curso, pero no eres su tutora o tutor")
        assert consultas.llamadas == [("mis_asignaciones",)]
    r, consultas = await _responder(
        "alertas de 5A", {"intencion": "alertas", "aula": "5A"}, roles={"DOCENTE"}
    )
    assert not r.texto.startswith("En 5.º A dictas")
    assert any(ll[0] == "alertas" for ll in consultas.llamadas)
    # Al auxiliar no se le pregunta por sus asignaciones: ve todas las aulas.
    r, consultas = await _responder("alertas de 4B", {"intencion": "alertas", "aula": "4B"})
    assert ("mis_asignaciones",) not in consultas.llamadas


async def test_por_grado_se_pregunta_aula_por_aula_y_no_se_filtra_una_lista_cortada() -> None:
    # Las consultas de alertas y justificaciones no aceptan el grado: antes se pedía toda la
    # secundaria (con tope) y se filtraba después, o el grado se ignoraba.
    quinto = {A5A.id, A5B.id}
    r, consultas = await _responder(
        "quienes tienen faltas seguidas en quinto", {"intencion": "alertas", "grado": "5"}
    )
    assert {ll[1] for ll in consultas.llamadas if ll[0] == "rachas"} == quinto
    assert r.texto.startswith("5.º grado: 1 estudiante con una racha actual")

    r, consultas = await _responder(
        "justificaciones de quinto este mes",
        {"intencion": "justificaciones", "grado": "5", "cuando": "este_mes"},
    )
    assert {ll[3] for ll in consultas.llamadas if ll[0] == "justificaciones"} == quinto

    r, consultas = await _responder("alertas de quinto", {"intencion": "alertas", "grado": "5"})
    assert {ll[2] for ll in consultas.llamadas if ll[0] == "alertas"} == quinto
    assert r.texto.startswith("Necesitan seguimiento en 5.º: 4 alertas abiertas")

    # Sin grado ni aula, una sola consulta a toda la secundaria, como antes.
    r, consultas = await _responder("que alertas hay", {"intencion": "alertas"})
    assert [ll[2] for ll in consultas.llamadas if ll[0] == "alertas"] == [None]


async def test_los_que_estan_fuera_tambien_se_filtran_por_grado() -> None:
    # El que está fuera es de 4.º B: al preguntar por quinto no debe contarse.
    r, _ = await _responder(
        "quienes estan fuera en quinto", {"intencion": "salidas_fuera", "grado": "5"}
    )
    assert "fuera sin volver" not in r.texto
    assert "1 estudiante sin salida registrada" in r.texto
    r, _ = await _responder(
        "quienes estan fuera en cuarto", {"intencion": "salidas_fuera", "grado": "4"}
    )
    assert "1 estudiante fuera sin volver" in r.texto
