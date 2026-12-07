"""Genera frases FICTICIAS para entrenar el clasificador de intenciones del asistente.

Cada intención tiene plantillas con alternativas «(a|b|c)», partes opcionales «[…]» y huecos
«{aula}», «{cuando}», «{est}»… que se llenan al azar. Después se ensucia la frase como la escribe
el personal: sin tildes, sin signos, «q» por «que», errores de tipeo. Ningún dato es real: el
estudiante siempre es «[ESTUDIANTE]», como lo deja el filtro de nombres.

Las frases de tests/assistant/*.json NO se usan aquí: son el examen.

Uso, desde backend/:
    uv run python scripts/generar_frases_asistente.py salida.json [--por-intencion 400] [--semilla 7]
"""

import argparse
import json
import random
import re
import unicodedata
from pathlib import Path

# ------------------------------------------------------------------ huecos

AL = "(alumnos|estudiantes|chicos|chicas|alumnas|niños|muchachos|chiquillos|escolares)"
UNO = "(alumno|estudiante|chico|chica|alumna|niño)"
PROFE = "(docentes|profesores|profes|maestros)"


def aula(r: random.Random) -> str:
    g = r.randint(1, 5)
    s = r.choice("ABCDE")
    palabras = ["", "primero", "segundo", "tercero", "cuarto", "quinto"]
    ordinal = ["", "ro", "do", "ro", "to", "to"][g]
    formas = [
        f"{g}{s}",
        f"{g}{s.lower()}",
        f"{g} {s}",
        f"{g} {s.lower()}",
        f"{g}{ordinal} {s}",
        f"{g}{ordinal} {s.lower()}",
        f"{g}° {s}",
        f"{g}.º {s}",
        f"{g}º{s}",
        f"{palabras[g]} {s}",
        f"{palabras[g]} {s.lower()}",
        f"{g}{ordinal} '{s}'",
        f"{g}-{s}",
        f"{palabras[g]} grado {s.lower()}",
        f"{g}{ordinal} grado seccion {s}",
        f'{g}{ordinal} "{s}"',
    ]
    return r.choice(formas)


def grado(r: random.Random) -> str:
    g = r.randint(1, 5)
    palabras = ["", "primero", "segundo", "tercero", "cuarto", "quinto"]
    ordinal = ["", "ro", "do", "ro", "to", "to"][g]
    return r.choice(
        [
            palabras[g],
            palabras[g],
            f"{g}{ordinal}",
            f"{g}{ordinal} grado",
            f"{palabras[g]} grado",
            f"{g}° grado",
            f"{palabras[g]} de secundaria",
            f"{g}{ordinal} año",
        ]
    )


def dia(r: random.Random) -> str:
    dias = ["lunes", "martes", "miércoles", "jueves", "viernes"]
    meses = ["septiembre", "octubre", "noviembre", "diciembre", "abril", "mayo", "junio"]
    n = r.randint(1, 30)
    return r.choice(
        [
            "hoy",
            "hoy",
            "hoy dia",
            "ayer",
            "ayer",
            "anteayer",
            "antier",
            "el día de hoy",
            "ahorita",
            f"el {r.choice(dias)}",
            f"este {r.choice(dias)}",
            f"el {r.choice(dias)} pasado",
            f"el {r.choice(dias)} de la semana pasada",
            f"el {n}",
            f"el día {n}",
            f"el {r.choice(dias)} {n}",
            f"el {n} de {r.choice(meses)}",
            f"el {n}/{r.randint(1, 12)}",
        ]
    )


def periodo(r: random.Random) -> str:
    meses = ["marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "setiembre"]
    meses += ["octubre", "noviembre", "noviembre", "diciembre"]
    return r.choice(
        [
            "esta semana",
            "la semana pasada",
            "en la semana",
            "este mes",
            "en el mes",
            "del mes",
            "el mes pasado",
            "el mes anterior",
            f"el mes antes de {r.choice(meses)}",
            f"en {r.choice(meses)}",
            f"de {r.choice(meses)}",
            f"durante {r.choice(meses)}",
            "en lo que va del año",
            "todo el año",
            "en el año",
            "hasta ahora",
            "en total",
        ]
    )


def cuando(r: random.Random) -> str:
    return dia(r) if r.random() < 0.6 else periodo(r)


def lugar(r: random.Random) -> str:
    return r.choice(
        [
            "",
            "",
            f"en {aula(r)}",
            f"en {aula(r)}",
            f"del {aula(r)}",
            f"de {aula(r)}",
            f"en el {aula(r)}",
            f"en el salon {aula(r)}",
            f"en la seccion {aula(r)}",
            f"del aula {aula(r)}",
            f"de {grado(r)}",
            f"en {grado(r)}",
            f"de los de {grado(r)}",
            "en el colegio",
            "en toda la secundaria",
            "de todo el colegio",
            "en general",
        ]
    )


def est(r: random.Random) -> str:
    return r.choice(
        [
            "[ESTUDIANTE]",
            "[ESTUDIANTE]",
            "[ESTUDIANTE]",
            "el alumno [ESTUDIANTE]",
            "la alumna [ESTUDIANTE]",
            "el estudiante [ESTUDIANTE]",
            "la estudiante [ESTUDIANTE]",
            f"[ESTUDIANTE] de {aula(r)}",
            "el chico [ESTUDIANTE]",
            "la niña [ESTUDIANTE]",
        ]
    )


PANTALLAS = [
    "la relacion diaria",
    "relacion diaria",
    "el escaner",
    "el escaner qr",
    "el registro manual",
    "movimientos",
    "los movimientos",
    "pendientes de salida",
    "el cierre del dia",
    "el cierre mensual",
    "corregir asistencia",
    "las justificaciones",
    "las suspensiones",
    "casos en revision",
    "los casos en revision",
    "las alertas",
    "alertas de asistencia",
    "el reporte mensual",
    "las estadisticas",
    "la actividad",
    "la auditoria",
    "la ficha del estudiante",
    "la lista de estudiantes",
    "importar nominas",
    "los carnets",
    "las solicitudes de apoderados",
    "el personal",
    "la asignacion docente",
    "las incidencias",
    "el calendario",
    "los horarios",
    "la configuracion",
    "los avisos",
    "la campana",
    "el inicio",
    "el asistente",
    "los bloqueos",
    "las tareas automaticas",
    "el riesgo estimado",
    "riesgo estimado",
    "la prediccion del riesgo",
    "los patrones",
]


def pantalla(r: random.Random) -> str:
    return r.choice(PANTALLAS)


_APELLIDOS_PERSONAL = [
    "ramirez",
    "rojas",
    "paredes",
    "torres",
    "salazar",
    "quispe",
    "mendoza",
    "vega",
    "castillo",
    "flores",
    "huaman",
    "cruz",
    "silva",
    "chavez",
    "lopez",
    "garcia",
]
_TITULOS = [
    "el profe",
    "la profe",
    "el profesor",
    "la profesora",
    "el docente",
    "la docente",
    "la tutora",
    "el tutor",
    "miss",
]


def persona(r: random.Random) -> str:
    """Alguien del personal, por su apellido (a veces tapado por el filtro de estudiantes)."""
    apellido = "[ESTUDIANTE]" if r.random() < 0.2 else r.choice(_APELLIDOS_PERSONAL)
    titulo = r.choice([*_TITULOS, "el auxiliar", "la auxiliar", "", "el señor", "la señora"])
    return f"{titulo} {apellido}".strip()


def docente(r: random.Random) -> str:
    apellido = "[ESTUDIANTE]" if r.random() < 0.2 else r.choice(_APELLIDOS_PERSONAL)
    return f"{r.choice(_TITULOS)} {apellido}"


HUECOS = {
    "aula": aula,
    "grado": grado,
    "dia": dia,
    "periodo": periodo,
    "cuando": cuando,
    "lugar": lugar,
    "est": est,
    "pantalla": pantalla,
    "persona": persona,
    "docente": docente,
}

PREFIJOS = [
    "",
    "",
    "",
    "",
    "",
    "oye ",
    "disculpa ",
    "por favor ",
    "me puedes decir ",
    "podrias decirme ",
    "quisiera saber ",
    "necesito saber ",
    "dime ",
    "una consulta, ",
    "consulta: ",
    "buenos dias, ",
    "profe ",
    "hola, ",
    "a ver ",
    "me ayudas? ",
    "quiero saber ",
    "puedes ver ",
]
SUFIJOS = ["", "", "", "", "", " por favor", " porfa", " pls", " gracias", " please", " xfa"]

# ------------------------------------------------------------------ plantillas

PLANTILLAS: dict[str, list[str]] = {
    "faltas_cuantas": [
        "cuantos " + AL + " (faltaron|no vinieron|no asistieron|estan ausentes) {lugar} {dia}",
        "cuantos " + AL + " (faltaron|no vinieron) {dia} {lugar}",
        "cuantas (faltas|inasistencias|ausencias) (hubo|hay|tenemos) {dia} {lugar}",
        "cuantos (vinieron|asistieron|estan presentes|llegaron|hay presentes) {lugar} {dia}",
        "(numero|cantidad|total) de (faltas|inasistencias|ausentes|faltantes) {dia} {lugar}",
        "cuantos faltaron {lugar}",
        "cuantos (alumnos |estudiantes )?(faltaron|no vinieron) {periodo} {lugar}",
        "cuantas (faltas|inasistencias) (hubo|hay) {periodo} {lugar}",
        "cuantos faltan {dia} {lugar}",
        "(hubo|hay) muchas faltas {dia} {lugar}",
        "(hubo|hay|habra) (muchas|bastantes|pocas) (faltas|inasistencias) {periodo} {lugar}",
        "(se falto|faltaron) mucho {periodo} {lugar}",
        "cuantos ausentes (hay|hubo) {lugar} {dia}",
        "cuantas faltas (van|lleva|tiene) {lugar} {dia}",
        "cuantos " + AL + " (vinieron|asistieron) {dia}",
        "cuantos no (vinieron|llegaron) {lugar} {dia}",
        "(total|resumen|conteo) de asistencia de {dia} {lugar}",
        "faltas de {dia} {lugar}",
        "cuantos (alumnos )?faltaron (en|de) cada (aula|salon|seccion) {dia}",
        "(cuantas|cuantos) (faltas|faltaron) (hubo|hay) (por|en cada) grado {dia}",
        "cuantos estudiantes asistieron a clases {dia} {lugar}",
        "cuantos (alumnos|chicos) hay ausentes (ahora|ahorita|en este momento) {lugar}",
        "vinieron todos {lugar} {dia}",
        "falto alguien {lugar} {dia}",
    ],
    "faltas_quienes": [
        "quienes faltaron {lugar} {dia}",
        "quienes (faltaron|no vinieron|no asistieron) {dia} {lugar}",
        "que " + AL + " (faltaron|no vinieron|estan ausentes|no asistieron) {lugar} {dia}",
        "(lista|relacion|nombres) de (los )?(faltantes|ausentes|que faltaron|inasistentes) {lugar} {dia}",
        "(dame|muestrame|pasame|quiero) (la lista de |los nombres de )?los (que faltaron|ausentes|faltantes) {lugar} {dia}",
        "quien (falto|no vino) {dia} {lugar}",
        "(cuales|que) " + AL + " no (vinieron|llegaron) {dia} {lugar}",
        "a quienes les pusieron falta {dia} {lugar}",
        "quienes son los ausentes de {dia} {lugar}",
        "(ver|mostrar) (los )?ausentes {lugar} {dia}",
        "nombres de los " + AL + " que faltaron {dia}",
        "quienes no vinieron a clases {dia}",
        "(lista|relacion) de (faltantes|ausentes|los que faltaron) (de|del) {grado} {dia}",
        "(lista|relacion) de (faltantes|ausentes) (de|del) {aula}",
    ],
    "tardanzas_quienes": [
        "quienes llegaron tarde {lugar} {dia}",
        "que " + AL + " (llegaron tarde|tienen tardanza|llegaron con retraso) {dia} {lugar}",
        "(lista|relacion) de (tardanzas|tardones|los que llegaron tarde) {lugar} {dia}",
        "tardones {lugar} {dia}",
        "tardanzas (de|en) {aula} {dia}",
        "tardanzas de {dia} {lugar}",
        "quien llego tarde {dia} {lugar}",
        "cuantos llegaron tarde {lugar} {dia}",
        "cuantas tardanzas (hubo|hay) {dia} {lugar}",
        "(quienes|cuales) (vinieron|entraron) (tarde|despues de la hora) {dia}",
        "los que llegaron tarde {dia} {lugar}",
        "(muestrame|dame) las tardanzas {lugar} {dia}",
        "quienes son los impuntuales {lugar}",
    ],
    "sin_registro": [
        "quienes (no han marcado|no marcaron|no registraron) (todavia|aun|hasta ahora)? {lugar}",
        "quienes faltan (marcar|registrar|escanear) {lugar}",
        "(falta|faltan) que marquen (algunos|varios)? {lugar}",
        "quienes (todavia|aun) no (pasan|pasaron) (su|el) carnet {lugar}",
        "(estudiantes|alumnos) sin registro (de hoy)? {lugar}",
        "quienes no tienen (registro|asistencia registrada|marca) (hoy|todavia) {lugar}",
        "(pendientes|faltantes) de marcar {lugar}",
        "quedan " + AL + " sin marcar {lugar}",
        "a quienes falta escanear {lugar}",
        "quienes no han pasado por el escaner {lugar}",
        "hay alguien sin registrar (hoy|todavia) {lugar}",
        "falta registrar a alguien {lugar}",
    ],
    "justificaciones": [
        "que " + AL + " tienen (justificacion|falta justificada|justificante) {lugar} {cuando}",
        "(justificaciones|faltas justificadas) (de|en) {cuando} {lugar}",
        "quienes (justificaron|presentaron justificacion) {cuando} {lugar}",
        "hay justificaciones {cuando} {lugar}",
        "cuantas justificaciones (hay|hubo|tenemos) {cuando} {lugar}",
        "(lista|relacion) de justificaciones {lugar} {cuando}",
        "(muestrame|ver) las justificaciones {cuando}",
        "quienes tienen la falta justificada {cuando} {lugar}",
        "que faltas se justificaron {cuando}",
        "justificados {lugar} {cuando}",
    ],
    "ranking_faltas": [
        "que (alumno|estudiante|chico) (falta|ha faltado) mas {lugar} {periodo}",
        "quien (tiene|acumula) mas faltas {lugar} {periodo}",
        "quienes (son los que )?(mas faltan|faltan mas) {lugar} {periodo}",
        "(ranking|top|lista) de (faltas|inasistencias|faltones) {lugar} {periodo}",
        "(los|las) " + AL + " con mas faltas {lugar} {periodo}",
        "(estudiantes|alumnos) con mas faltas sin justificar {lugar} {periodo}",
        "quienes son los mas faltones {lugar}",
        "top 10 de (alumnos|estudiantes) que mas faltan {periodo}",
        "quien es el que mas falta {lugar}",
        "los 5 que mas faltan {lugar} {periodo}",
        "(alumnos|estudiantes) que faltan seguido {lugar}",
        "que (estudiante|alumno|alumna) tiene mas (faltas|inasistencias) {lugar} {periodo}",
        "(cual|que) (alumno|estudiante) (falto|ha faltado) mas (veces)? {lugar} {periodo}",
        "quienes (tienen|acumulan) mas faltas {lugar}",
        "que alumnos acumulan mas inasistencias {periodo}",
    ],
    "faltas_por_mes": [
        "(que|cual) mes (falto|faltaron|se falto|hubo) mas {lugar}",
        "en (que|cual) mes (hubo|se registraron|tuvimos|hay) mas (faltas|inasistencias|tardanzas) {lugar}",
        "(el )?mes con mas (faltas|inasistencias|tardanzas|ausencias) {lugar}",
        "cual (fue|es) el peor mes( de asistencia)? {lugar}",
        "(faltas|tardanzas|inasistencias) (por|de cada) mes {lugar}",
        "comparar (las faltas|la asistencia|las tardanzas) (de|entre) (los|cada) mes(es)? {lugar}",
        "en (que|cual) mes (llegaron|llegan) mas tarde {lugar}",
        "(que|cual) mes tuvo mas (tardanzas|faltas) {lugar}",
        "(que|en que|cual) mes (falto|ha faltado|llego tarde) mas {est}",
        "{est} en (que|cual) mes falto mas",
        "(el )?mes en (que|el que) mas falto {est}",
        "(faltas|tardanzas) de {est} (por|en cada) mes",
        "cual fue el peor mes de {est}",
    ],
    "estadisticas": [
        "(porcentaje|%) de asistencia {lugar} {periodo}",
        "asistencia (de|del) {aula} (de|en) {periodo} en (porcentaje|%)",
        "(porcentaje|%) (de|del) {aula} {periodo}",
        "asistencia (de|del) {grado} {periodo} en porcentaje",
        "que (aula|salon|seccion|grado) (falta|tiene mas faltas|llega mas tarde|tiene mas tardanzas) {periodo}",
        "(cual|que) (aula|salon|seccion|grado) (tiene|tuvo) (mas|menos) (faltas|tardanzas|asistencia) {periodo}",
        "comparar (la )?asistencia (entre|de) (las aulas|los grados|las secciones) {periodo}",
        "estadisticas (de asistencia)? {lugar} {periodo}",
        "como va la asistencia (de|en) {grado} {periodo}",
        "como esta la asistencia {lugar} {periodo}",
        "promedio de (asistencia|faltas|tardanzas) {lugar} {periodo}",
        "asistencia por (grado|aula|seccion) {periodo}",
        "(tasa|indice) de (inasistencia|tardanzas|asistencia) {lugar} {periodo}",
        "(grafico|resumen) de asistencia {periodo}",
        "que grado (asiste|cumple) mejor {periodo}",
        "comparacion de tardanzas entre (aulas|grados) {periodo}",
        "(en )?que (salon|aula) hay mas tardanzas {periodo}",
        "que (aula|salon|seccion|grado) (falto|ha faltado|llego tarde) mas {periodo}",
        "(cual|que) (aula|grado) (asistio|vino) menos {periodo}",
    ],
    "estudiante_mes": [
        "cuantas (faltas|tardanzas|inasistencias|justificaciones) (tiene|tuvo|lleva|acumula) {est} {periodo}",
        "(faltas|tardanzas|inasistencias) de {est} {periodo}",
        # «quiero saber las faltas de X» se leía como no permitida (05-12-2026).
        "(quiero|quisiera|necesito|me gustaria) (saber|ver|conocer) (las faltas|las tardanzas|la asistencia|las inasistencias|el porcentaje de asistencia) de {est} {periodo}",
        "cuantas veces (falto|llego tarde|ha faltado) {est} {periodo}",
        "(porcentaje|%) de asistencia de {est} {periodo}",
        "como va {est} (en asistencia|con sus faltas)? {periodo}",
        "{est} falta mucho {periodo}",
        "{est} (cuantas faltas tiene|cuanto ha faltado) {periodo}",
        "(resumen|record|historial) de asistencia de {est} {periodo}",
        "cuantos dias (falto|vino|asistio) {est} {periodo}",
        "cuanto ha faltado {est} {periodo}",
        "{est} tiene muchas (faltas|tardanzas) {periodo}",
        "asistencia de {est} {periodo}",
        "cuantas faltas justificadas tiene {est} {periodo}",
        "{est} (tiene|tuvo) (alguna|algunas) (falta|faltas|tardanza|tardanzas) {periodo}",
        "(el|la) (alumno|alumna|estudiante) {est} (del|de) (aula|salon) {aula} (tiene|tuvo) (faltas|alguna falta|tardanzas) {periodo}",
    ],
    "estudiante_dia": [
        "(vino|asistio|llego|falto) {est} {dia}",
        "{est} (vino|asistio|falto|llego tarde|marco) {dia}",
        "{est} (marco|registro) (su )?asistencia {dia}",
        "a que hora (llego|entro|marco) {est} {dia}",
        "(esta|se encuentra) {est} en el colegio",
        "{est} esta en el colegio (ahora|ahorita)?",
        "(registro|marca|asistencia) de {est} (del|de) {dia}",
        "(justificar|quiero justificar) la falta de {est} (de|del) {dia}",
        "(corregir|cambiar|modificar) la asistencia de {est} (de|del) {dia}",
        "llego tarde {est} {dia}",
        "{est} paso su carnet {dia}",
        "{est} ya llego",
        "{est} (esta|se encuentra) presente( hoy)?",
        "(esta|vino) presente {est}( hoy)?",
        "{est} (asistio|vino|esta) (hoy|ahorita)",
        "ya vino {est}",
        "que marco {est} {dia}",
        "{est} salio temprano {dia}",
    ],
    "estudiante_situacion": [
        "{est} esta suspendido",
        "esta suspendida {est}",
        "(el carnet de|el qr de) {est} (esta activo|funciona|esta vigente)",
        "{est} tiene (carnet|su carnet activo|carnet vigente)",
        "{est} tiene apoderado( vinculado)?",
        "tiene (apoderado|padre vinculado|familia registrada) {est}",
        "(situacion|estado) de {est}",
        "{est} tiene (alguna )?suspension",
        "ya le dieron carnet a {est}",
        "quien es el apoderado de {est}",
        "{est} tiene su apoderado registrado en el sistema",
        "a {est} le vence el carnet",
    ],
    "estudiante_ficha": [
        "(cual es|donde esta|muestrame|ver|abre|abrir|dame) la ficha (de|del) {est}",
        "(como|donde) (abro|veo|ingreso a|entro a|encuentro) la ficha (de|del) {est}",
        "(busca|buscar|podrias buscar|encuentra|ubica|necesito ubicar) (a )?{est}",
        "(quiero|necesito) (ver|abrir) la ficha de {est}",
        "llevame a la ficha de {est}",
        "(en que|que|de que) (aula|salon|seccion|grado) (esta|es|estudia|le toca) {est}",
        "{est} (en|de) (que|cual) (aula|salon|seccion) (esta|es)",
        "{est} que (aula|salon) es",
        "(datos|ficha) (de|del) {est}",
        "(abre|abrir|ver) {est}",
    ],
    "suspensiones": [
        "que " + AL + " (estan|fueron) suspendidos {periodo}",
        "cuantos suspendidos hay",
        "(lista|relacion) de (suspendidos|suspensiones) {periodo}",
        "hay (alguien|algun alumno) suspendido",
        "quienes estan suspendidos (ahora|hoy|esta semana)?",
        "quienes tienen suspension (vigente|activa)",
        "(alumnos|estudiantes) con suspension (vigente|activa)",
        "suspensiones (vigentes|activas|de este mes)",
        "cuantas suspensiones (hay|hubo) {periodo}",
        "(alumnos|estudiantes) con suspension",
        "(hay|tenemos) (suspendidos|alumnos suspendidos) (en|de|del) {aula}",
        "(quienes|que alumnos) (estan suspendidos|tienen suspension) (en|de|del) {aula}",
        "(algun|hay algun) (alumno|estudiante) (tiene|con) suspension? cuantos",
        "hay suspendidos? cuantos",
        "(algun|algunos) (alumno|estudiante|chico)s? (tiene|tienen|esta|estan) (suspension|suspendido)s?( hoy)?",
        "(alguien|algun chico) (esta|anda) suspendido {periodo}",
    ],
    "mis_aulas": [
        "(de que|que) (aula|salon|seccion) soy tutor(a)?",
        "mis (aulas|salones|secciones|tutorias)",
        "que (aulas|salones|secciones) tengo (asignadas|a cargo)?",
        "cuantas (aulas|secciones) tengo",
        "cual es mi (tutoria|aula|salon)",
        "(en que|que) (salones|aulas) (enseño|dicto|tengo clases)",
        "soy tutor de que aula",
        "a que aulas tengo acceso",
        "(cuales|que) son mis aulas",
    ],
    "carnets_pendientes": [
        "quienes no tienen carnet {lugar}",
        "(carnets|credenciales) pendientes {lugar}",
        "cuantos (carnets|qr) faltan (imprimir|entregar|generar) {lugar}",
        "" + AL + " sin carnet (activo)? {lugar}",
        "que carnets faltan {lugar}",
        "a quienes les falta su carnet {lugar}",
        "cuantos " + AL + " no tienen carnet activo {lugar}",
        "hay " + AL + " sin carnet {lugar}",
        "carnets por imprimir {lugar}",
    ],
    "personal": [
        "cuantos " + PROFE + " hay (registrados|en el sistema|con cuenta)?",
        "cuantos auxiliares (hay|tienen cuenta)",
        "(lista|relacion) del personal",
        "cuantos administradores tiene el sistema",
        "quienes son los auxiliares",
        "que (tutores|profesores|docentes|auxiliares) hay",
        "cuanto personal hay registrado",
        "cuantas cuentas de " + PROFE + " hay",
        "(personal|docentes) (registrado|con acceso)",
        "que " + PROFE + " tienen cuenta",
        "(quienes son|lista de|nombres de|dime) los (auxiliares|docentes|profesores|administradores)",
        "quien(es)? no (activo|activaron|ha activado|han activado) su cuenta",
        "quienes tienen (la )?invitacion pendiente",
        "(cuando|a que hora) (entro|ingreso) (por ultima vez )?{persona}",
        "{persona} (ya activo su cuenta|ingreso hoy|tiene cuenta)",
        "(ultimo ingreso|ultima vez que entro) de {persona}",
        "que (roles|rol) tiene {persona}",
        "(cuando|a que hora) fue (la|el) (ultima|ultimo) (conexion|ingreso|acceso|vez que entro) (de|del) (los|el|la)? (auxiliar|auxiliares|personal|docentes|profes|administrador|persona auxiliar)",
        "(ultima|ultimo) (conexion|ingreso|acceso) (de|del) (los|el)? (auxiliar|auxiliares|personal|docentes|profesores)",
        "(cuando|a que hora) (entro|se conecto|ingreso) (el|la|los)? (auxiliar|auxiliares|administrador|docentes) (por ultima vez)?",
        "(el|la) (auxiliar|docente|profe) (se conecto|entro|ingreso) (hoy|ayer|esta semana)?",
    ],
    "permanencias": [
        "(quienes|que alumnos|que estudiantes) (tienen|tienen una) permanencia {dia} {lugar}",
        "quien se queda (despues de clases|despues de la salida|en el colegio) con permiso {dia}",
        "(hay|tenemos) permanencias {dia} {lugar}",
        "(permanencias|permisos para quedarse) (de|del)? {dia}",
        "(que|cuales) permanencias (estan vencidas|vencieron|siguen) {dia}",
        "quienes se quedan (al taller|a ensayar|despues) {dia} {lugar}",
        "cuantos (alumnos|chicos) se quedan con permiso {dia}",
    ],
    "meses_abiertos": [
        "(que|cuales) meses (faltan cerrar|no estan cerrados|estan abiertos|siguen abiertos)",
        "(esta|ya esta) cerrado (el mes de )?(octubre|noviembre|setiembre|septiembre) {lugar}",
        "(ya se cerro|cerraron) (el mes de )?(octubre|noviembre|setiembre) {lugar}",
        "(falta|faltan) cerrar (algun mes|meses|el mes pasado) {lugar}",
        "(meses|cierre mensual) (pendientes|sin cerrar) {lugar}",
        "(hay|quedan) meses (abiertos|sin cerrar) {lugar}",
    ],
    "estudiante_dias": [
        "(que|cuales) dias (falto|ha faltado|no vino|llego tarde|tuvo tardanza) {est} {periodo}",
        "(en que|que) (fechas|dias) (falto|llego tarde|no asistio) {est} {periodo}",
        "(fechas|dias) (de las faltas|en que falto|de las tardanzas) de {est} {periodo}",
        "{est} que dias (falto|no vino|llego tarde) {periodo}",
        "(dime|pasame|muestrame) los dias (que|en que) (falto|llego tarde) {est} {periodo}",
        "(que|cuales) dias tiene (justificados|con justificacion) {est} {periodo}",
        "(que dias|cuando) (falto|ha faltado) {est} {periodo}",
    ],
    "estudiante_ultima": [
        "(cuando|que dia) (falto|vino|asistio|llego tarde) por ultima vez {est}",
        "(cuando fue|cual fue) (la|su) ultima (falta|tardanza|asistencia) (de )?{est}",
        "hace cuanto (no viene|que no viene|que no asiste|falta) {est}",
        "{est} (lleva|tiene) (varios|muchos|cuantos) dias (sin venir|faltando|seguidos sin venir)",
        "cuantos dias seguidos (ha faltado|lleva faltando|falto) {est}",
        "{est} (ha dejado|dejo) de venir",
        "{est} (sigue|esta) faltando",
        "desde cuando no viene {est}",
    ],
    "sin_apoderado": [
        "(que|cuales) (alumnos|estudiantes) (de|del) {aula} no tienen apoderado( vinculado)?",
        "(alumnos|estudiantes) sin apoderado {lugar}",
        "cuantos (alumnos|estudiantes) no tienen apoderado {lugar}",
        "(a que|que) familias (les falta|faltan) (registrarse|vincularse) {lugar}",
        "quienes no tienen (papa|apoderado|familiar) (registrado|vinculado) {lugar}",
        "(alumnos|estudiantes) con solicitud (de apoderado )?pendiente {lugar}",
        "que (papas|padres) (faltan registrar|no se han registrado) {lugar}",
        "(lista de|quienes son los) (alumnos|estudiantes) sin apoderado {lugar}",
    ],
    "quien_cambio": [
        "quien (corrigio|cambio|modifico|justifico|anulo|edito) (la asistencia|la falta|la tardanza|el registro|el ingreso) de {est} {dia}",
        "quien (le puso|le cambio|le quito) (la )?(falta|tardanza|justificacion) a {est} {dia}",
        "quien (marco|registro) (el ingreso|la entrada|la salida) de {est} {dia}",
        "(quien|que auxiliar) (toco|movio) la asistencia de {est} {dia}",
        "(historial|cambios) de (la asistencia|los registros) de {est} {periodo}",
        "(alguien|quien) (cambio|corrigio) algo de {est} {dia}",
        "quien justifico a {est} {dia}",
        # Sin estudiante: los cambios de todos (prueba de la responsable, 05-12-2026).
        "(que|cual|algun) (auxiliar|docente|profe|administrador) (hizo|ha hecho|a hecho) (un|algun|algunos)? cambios? (ultimamente|hoy|esta semana|ayer|recien)?",
        "(quien|quienes|alguien) (hizo|ha hecho|hicieron) (cambios|correcciones|algun cambio) (en la asistencia|en los registros)? (ultimamente|hoy|esta semana|ayer)?",
        "(quien|quienes) (corrigio|corrigieron|modifico|modificaron|anulo|anularon) (asistencias|registros|ingresos|faltas) (ultimamente|esta semana|hoy|ayer)?",
        "(ultimos|ultimas) (cambios|correcciones|modificaciones|justificaciones) (en la asistencia|de asistencia|del personal|de los auxiliares)?",
        "(que|cuales) (cambios|correcciones) (se hicieron|hubo|hicieron) (en la asistencia|en los registros)? (ultimamente|esta semana|hoy|ayer)?",
        "(alguien|algun auxiliar) (toco|movio|cambio|corrigio) (la asistencia|algo|los registros) (ultimamente|hoy|esta semana)?",
        "quien (justifico|registro justificaciones) (esta semana|hoy|ultimamente|ayer)",
    ],
    "comparar_periodos": [
        "(faltaron|hubo) mas (faltas |tardanzas )?(este mes|esta semana|hoy) que (el mes anterior|el mes pasado|la semana pasada|ayer) {lugar}",
        "(mejoro|empeoro|bajo|subio) la asistencia {lugar} (este mes|esta semana|en noviembre|en octubre)",
        "(comparar|compara|comparame) (octubre|setiembre|septiembre) (con|y|vs) (noviembre|octubre) {lugar}",
        "(octubre|noviembre) (vs|contra|comparado con) (septiembre|octubre) {lugar}",
        "hubo (mas|menos) (faltas|tardanzas) en (octubre|noviembre) que en (setiembre|octubre) {lugar}",
        "{est} (falto|llego tarde) mas este mes que el (anterior|pasado)",
        "(como|que tal) (va|estuvo) la asistencia {lugar} comparado con el mes pasado",
        "(este mes|esta semana) (se falto|faltaron) mas o menos que (el anterior|la anterior) {lugar}",
    ],
    "docentes_aula": [
        "quien es (el|la) (tutor|tutora) (de|del) {aula}",
        "(que|cuales) (profes|profesores|docentes|maestros) (enseñan|dictan|tienen clases|entran) en {aula}",
        "quien (enseña|dicta|tiene) (en|el) {aula}",
        "(tutor|tutora|tutoria) (de|del) {aula}",
        "(quienes son|cuales son) los (tutores|docentes|profes) de {grado}",
        "(lista de|quienes son los) tutores( de cada aula)?",
        "que (docente|profe|profesor) (tiene|lleva) (la tutoria de )?{aula}",
        "a cargo de quien esta {aula}",
    ],
    "aulas_docente": [
        "(que|cuales) aulas tiene {docente}",
        "(de que|que) aula es (tutor|tutora) {docente}",
        "{docente} (que|en que|cuales) (aulas|salones|secciones) (enseña|dicta|tiene)",
        "(donde|en que aulas) (enseña|dicta|tiene clases) {docente}",
        "(aulas|salones|secciones|tutoria) de {docente}",
        "{docente} es (tutor|tutora) de que aula",
    ],
    "actividad_personal": [
        "(cuantos|cuanto) (ingresos|registros|marcas) (hizo|registro|marco|escaneo) {persona} {cuando}",
        "quien (registro|marco|escaneo) mas {cuando}",
        "(actividad|trabajo) (del personal|de los auxiliares|de cada auxiliar) {cuando}",
        "que (hizo|registro) {persona} {dia}",
        "cuantas correcciones hizo {persona} {cuando}",
        "cuanto (registro|trabajo) cada (auxiliar|uno) {cuando}",
        "(quien|que auxiliar) cerro (los dias|el dia|mas aulas) {cuando}",
        "cuantos (alumnos|estudiantes) escaneo {persona} {dia}",
    ],
    "alertas": [
        "hay alertas {lugar}",
        "(alertas|avisos) (de|en) {aula}",
        "que " + AL + " (necesitan seguimiento|tienen alertas) {lugar}",
        "alertas de {est}",
        "{est} tiene alertas",
        "(ver|mostrar|muestrame) las alertas {lugar}",
        "cuantas alertas (hay|tenemos) {lugar}",
        "a quien (debo|hay que) hacer seguimiento {lugar}",
        "hay algun alumno preocupante {lugar}",
        "alertas (nuevas|pendientes|de asistencia)",
        "(que|cuales) alertas tiene {est}",
        "alertas (abiertas|sin revisar) {lugar}",
        "(estudiantes|alumnos|quienes) (con|que tienen|tienen) rachas? (consecutivas )?de (faltas|tardanzas) {lugar}",
        "rachas de (faltas|tardanzas|inasistencias) {lugar}",
        "(hay|existen) (alumnos|estudiantes) con racha de faltas {lugar}",
        "quienes faltan (varios dias|dias) seguidos {lugar}",
    ],
    "patrones": [
        "(hay|que|cuales) patrones (de asistencia )?(hay )?{lugar}",
        "patrones de (asistencia|faltas|tardanzas) {lugar}",
        "quien (falta|faltan) siempre (los|el) (lunes|martes|miercoles|jueves|viernes) {lugar}",
        "que " + AL + " faltan (mas )?(los|el) (lunes|martes|miercoles|jueves|viernes) {lugar}",
        "quienes llegan tarde siempre (los|el) (lunes|martes|miercoles|jueves|viernes) {lugar}",
        "(hay )?" + AL + " que (siempre )?(faltan|llegan tarde) un mismo dia {lugar}",
        "(que|cuales) " + AL + " faltan juntos {lugar}",
        "quienes faltan (juntos|el mismo dia|los mismos dias) {lugar}",
        "(hay )?(parejas|grupos|amigos) que faltan juntos {lugar}",
        "(alumnos|estudiantes) que se ponen de acuerdo para faltar {lugar}",
        "{est} (falta|faltara) siempre (los|el) (lunes|martes|miercoles|jueves|viernes)",
        "con quien falta {est}",
        "{est} falta junto con (alguien|otro|otra|algun companero)",
        "{est} tiene (algun )?patron",
        "patrones de {est}",
        "que dia de la semana (suele faltar|falta mas) {est}",
        "(que|en que) dia de la semana (faltan|falta) mas " + AL + " {lugar}",
        "hay (alguna )?regularidad en las faltas {lugar}",
        "(alertas|avisos) de patron {lugar}",
    ],
    "riesgo": [
        "(quienes|que " + AL + ") (estan|tienen) (en )?riesgo (alto|medio)? {lugar}",
        "(alumnos|estudiantes) (en|con) riesgo (alto|medio)? {lugar}",
        "cuantos (estan|hay) en riesgo (alto|medio)? {lugar}",
        "riesgo (estimado|de inasistencia|de faltar) {lugar}",
        "(lista|ranking) de riesgo {lugar}",
        "quienes (podrian|van a|pueden) faltar mas (pronto|las proximas semanas|el proximo mes) {lugar}",
        "a quien (hay que|debo) prestar atencion antes de que falte {lugar}",
        "quienes estan en riesgo de (desercion|abandono|dejar el colegio)",
        "(prediccion|pronostico) de (faltas|inasistencia) {lugar}",
        "(cual|que) es el riesgo de {est}",
        "riesgo de {est}",
        "{est} esta en riesgo (alto|medio)?",
        "por que {est} tiene riesgo (alto|medio)?",
        "(que|cuales) factores (pesan|influyen) en el riesgo de {est}",
        "que tan probable es que {est} (falte|siga faltando)",
        "(probabilidad|porcentaje) de que falte {est}",
        "{est} va a faltar mas",
    ],
    "salidas_fuera": [
        "quienes salieron (antes|temprano|antes de hora) {dia} {lugar}",
        "quienes estan fuera del colegio (ahora|ahorita)?",
        "(salidas|retiros) (anticipados|anticipadas|de hoy) {lugar}",
        "que " + AL + " se (retiraron|fueron) (temprano|antes) {dia}",
        "quien salio con permiso {dia}",
        "(algun|algunos) (alumno|estudiante|chico)s? se quedo despues de (clases|la salida)",
        "quienes no marcaron (su )?salida {dia}",
        "quienes siguen en el colegio",
        "hay alumnos fuera del colegio",
        "quienes no han regresado {dia}",
        "(lista|relacion) de (salidas|permisos de salida) {dia}",
        "cuantos salieron antes {dia} {lugar}",
    ],
    "cierres_pendientes": [
        "falta cerrar (algun|el) (dia|mes) {periodo}",
        "hay dias sin cerrar {periodo}",
        "se (cerro|cerraron) (el mes|los dias|el dia) {periodo}",
        "(cierres|cierre) pendientes? {periodo}",
        "que dias faltan cerrar {periodo}",
        "ya se cerro el dia de {dia}",
        "esta cerrado el mes de (octubre|noviembre)",
        "dias abiertos sin cierre",
        "falta cerrar algo",
        "(esta|estan) cerrad(a|o|as|os) (el aula|el dia|la asistencia)? (de|del)? {aula}",
        "(que|cuales) aulas (no estan cerradas|faltan cerrar|no cerraron|siguen abiertas) {dia}",
        "(ya )?(cerraron|cerro) (el dia|la asistencia) (de|en)? {aula}",
        # Prueba de la responsable (05-12-2026): «¿se ha realizado el cierre de los reportes?».
        "(ya )?se (ha|a)? (realizado|realizar|hecho|hizo|realizo) el cierre (del dia|de hoy|de las aulas|de los reportes|de la asistencia)?",
        "(ya )?(hicieron|realizaron|hiciste) el cierre (del dia|de hoy|de ayer)?",
        "(ya )?(esta|estan) (hecho|realizado|listo) el cierre (del dia|de hoy|de ayer)?",
        "(se|ya se) (cerraron|cerro) (los reportes|el reporte|las aulas) (de hoy|de ayer)?",
        "(que )?dias (me faltan|faltan|tengo que) (cerrar|corregir)",
    ],
    "casos_revision": [
        "hay casos en revision",
        "(lecturas|marcas) dudosas (del escaner)?",
        "casos pendientes de revisar",
        "que casos (de asistencia )?estan en revision",
        "cuantos casos (hay|quedan) por revisar",
        "(casos|registros) observados (del escaner)?",
        "hay lecturas raras del escaner",
        "(revision|bandeja) de casos",
    ],
    "solicitudes_familia": [
        "(solicitudes|pedidos) de (apoderados|padres|familias) (pendientes)?",
        "cuantos (padres|apoderados) (pidieron|solicitaron) (vincularse|acceso)",
        "hay solicitudes (de padres|de apoderados|de vinculacion|pendientes)",
        "solicitudes (aprobadas|rechazadas|pendientes) (de apoderados|de familias)?",
        "cuantas solicitudes de vinculacion hay",
        "(algun|hay) (padre|apoderado) esperando aprobacion",
        "(apoderados|padres) por aprobar",
        "quien pidio vincularse",
        "solicitudes de los papas",
        "(algun|alguna|algún) (padre|madre|apoderado|papa|mama|familia|familiar) (cancelo|retiro|anulo|quito) su (vinculo|solicitud|vinculacion)",
        "(hay|hubo) (vinculos|solicitudes) (revocados|revocadas|cancelados|canceladas|retiradas|retirados)",
        "(algun|alguna) (padre|apoderado|familia) (a|ha) (mandado|enviado|hecho) (una )?solicitud",
        "(cuantos|que) (vinculos|apoderados) (se revocaron|revocaron|se cancelaron)",
    ],
    "incidencias": [
        "(incidencias|reportes) (pendientes|nuevas|abiertas)",
        "hay incidencias (reportadas|nuevas|sin atender)?",
        "incidencias (de los|reportadas por los) " + PROFE,
        "cuantas incidencias (se resolvieron|hay|estan en atencion)",
        "(reportes|avisos) de los " + PROFE + " (en atencion|pendientes)?",
        "que incidencias (hay|tengo|quedan)",
        "(ver|mostrar) (las )?incidencias",
        "incidencias resueltas",
        "(incidencias|reportes) (pendientes|en atencion|resueltas|abiertas)? (de|del) {aula}",
        "(hay|tenemos) incidencias (pendientes|sin atender)? (de|en|del) {aula}",
        "(que|cuales) incidencias (estan|siguen) (pendientes|en atencion|sin resolver)",
        "(algun|alguna|algún) (docente|profe|profesora|profesor|maestra|tutor|tutora) (puso|reporto|mando|registro|subio|envio|hizo) (una|alguna)? (incidencia|reporte)",
        "(hay|hubo) (alguna|algun)? (incidencia|reporte de un docente|reporte de un profe) (hoy|esta semana|ayer|nueva)?",
        "(los|las) (profes|docentes|profesoras|tutores) (reportaron|mandaron|pusieron) (algo|incidencias|alguna incidencia)",
        "(me|nos) (mandaron|llego|llegaron) (alguna|algun|una)? (incidencia|incidencias|reporte)",
        "(tengo|tenemos) (incidencias|reportes) (por atender|sin atender|pendientes)",
    ],
    "sin_aula": [
        "" + AL + " sin (aula|seccion|salon) (asignada|asignado)?",
        "quienes no tienen (aula|seccion|salon)",
        "(estudiantes|alumnos) que no estan en ningun (aula|salon)",
        "hay alumnos sin aula",
        "cuantos estan sin aula asignada",
        "(alumnos|estudiantes) sin asignar a (un aula|una seccion)",
    ],
    "lista_estudiantes": [
        "(lista|nomina|relacion) de (alumnos|estudiantes)? (de|del) {aula}",
        "(lista|nomina|relacion) (de|del) {aula}",
        "quienes son los " + AL + " (de|del) {aula}",
        "quienes son los " + AL + " de {grado}",
        "cuantos " + AL + " hay en {aula}",
        "cuantos (alumnos|estudiantes) tiene (el )?{aula}",
        "(mostrar|ver|dame) (los )?(estudiantes|alumnos) de {aula}",
        "que " + AL + " (estan|hay) en {aula}",
        "(lista|relacion) de " + AL + " de {grado}",
        "cuantos " + AL + " hay en {grado}",
        "(alumnos|estudiantes) matriculados en {aula}",
        "(lista|nomina) de {grado}",
    ],
    "calendario": [
        "(mañana|manana) hay clases",
        "(mañana|manana|el lunes|el viernes|el {dianum}) se trabaja( o no)?",
        "hay colegio (mañana|manana|el lunes|el {dianum}|el viernes)",
        "(mañana|el {dianum}) (vienen|asisten) los (alumnos|chicos)",
        "hay clases (el|este) (lunes|martes|miercoles|jueves|viernes)",
        "hay clases (mañana|manana|el {dianum})",
        "(es|sera) feriado (el|este) (lunes|viernes|{dianum})",
        "cuando (empiezan|son|inician) las vacaciones",
        "que dias no hay clases {periodo}",
        "(hay|tenemos) clases (esta semana|la proxima semana)",
        "(feriados|dias festivos) {periodo}",
        "el (lunes|viernes|{dianum}) (es|sera) dia (libre|feriado|no laborable)",
        "cuando (terminan|acaban) las clases",
        "calendario escolar {periodo}",
        "cuando (es|cae) el proximo feriado",
        "cuantos dias de clase (hubo|hay|habra|tuvimos) {periodo}",
        "cuantos dias (lectivos|habiles) (hubo|tiene|tuvo) {periodo}",
        "(cual es|cuando es|cuando hay) el (proximo|siguiente) dia (libre|sin clases|no laborable)",
        "(cuando es|hay) el (proximo|siguiente) (feriado|puente)",
        "es dia lectivo (mañana|el lunes|hoy)",
    ],
    "horario": [
        "a que hora es la (entrada|salida)",
        "(hasta|desde) que hora (hay|es) (tolerancia|tardanza)",
        "a que hora (salen|entran) los " + AL,
        "horario de (entrada|salida|ingreso)",
        "desde que hora (se considera|cuenta como|es) tardanza",
        "cuantos minutos de tolerancia hay",
        "cual es el horario (del colegio|de clases|de la secundaria)",
        "a que hora (cierran|abren) la puerta",
        "hora limite para (marcar|llegar)",
        "a que hora (termina|acaba|se acaba|terminan) (el dia|las clases|la jornada)( de clases)?",
        "a que hora (es la salida|salen|se van) {dia}",
        "(a que hora|desde que hora) se puede (marcar|escanear) {dia}",
    ],
    "reporte_mensual": [
        "reporte (mensual|del mes) (de|del) {aula}",
        "(descargar|bajar|ver|sacar) el reporte (mensual|de {periodo}) (de|del) {aula}",
        "(quiero|necesito|dame) el (excel|reporte) (del mes|mensual) (de|del)? {aula}",
        "(ver|descargar) el reporte del mes pasado",
        "(excel|reporte) de asistencia de {periodo} (de|del) {aula}",
        "(genera|generar|imprimir) el (reporte|registro) mensual {aula}",
        "reporte de (octubre|noviembre) (del|de) {aula}",
        "(donde|como) (descargo|veo) el reporte mensual",
    ],
    "ayuda": [
        "como (justifico|se justifica|puedo justificar) una falta",
        "como (corrijo|se corrige|cambio|modifico) (un registro|una asistencia|una marca)",
        "como (registro|marco) (manualmente|a mano|sin el escaner|a un alumno sin carnet)",
        "que hago si (no hay|se va el|me quedo sin) internet",
        "que (significa|quiere decir) (la|el)? (letra )?(P|T|F|J|U)",
        "que significan las letras (del reporte|de la asistencia)?",
        "que significa sin registro",
        "como (imprimo|genero|reimprimo|activo) (los|un) carnets?",
        "como (apruebo|vinculo|registro) a un (apoderado|padre)",
        "como (cierro|se cierra) el (dia|mes)",
        "como (importo|subo|cargo) la (nomina|lista del siagie|lista de alumnos)",
        "que significa (esta|una|la) alerta",
        "que quiere decir racha en las alertas",
        'que significa "falto en promedio el 10 % lo habitual es 3 %"',
        "como (reporto|hago|resuelvo|atiendo) una incidencia",
        "como (suspendo|registro la suspension de) a un alumno",
        "como (veo|uso|interpreto) las estadisticas",
        "como funciona (el sistema|el escaner|la app)",
        "(ayuda|tutorial|manual) (del sistema)?",
        "(que puedo preguntarte|que sabes hacer|en que me ayudas)",
        "como (cambio|recupero) mi contraseña",
        "como (descargo|exporto) (un|el) reporte",
        "que (hago|pasa) si (un alumno|un estudiante) olvido su carnet",
        "como (registro|anoto) una salida anticipada",
        "(para que sirve|para que sirven|para que es|que es|que son|en que consiste) {pantalla}",
        "(como uso|como funciona|como se usa|explicame|enseñame a usar|ayudame con) {pantalla}",
        "(donde veo|donde esta|donde encuentro) {pantalla}",
        "no se (usar|como funciona) {pantalla}",
        "(como lleno|como reviso|como trabajo con) {pantalla}",
        "(me explicas|puedes explicarme) (que es|para que sirve) {pantalla}",
        "(guiame|ayudame) paso a paso con {pantalla}",
        "(cual es|que es) (la|el) (pantalla|opcion) de {pantalla}",
        "(el|este) (lunes|martes|miercoles|jueves|viernes) no (hay|habra|tendremos) clases (por|x|debido a) (el aniversario|un desfile|una actuacion|la fumigacion|una reunion de padres|un paseo|una actividad|la lluvia|un simulacro|el dia del maestro)",
        "(mañana|el lunes|el viernes) no (vienen|hay clases para) (los de )?{grado} (por|x|debido a) (el aniversario|un desfile|una actuacion|la fumigacion|una reunion de padres|un paseo|una actividad|la lluvia|un simulacro|el dia del maestro)",
        "{aula} no (tendra|tiene|va a tener) clases (la proxima semana|mañana|el jueves) (por|x|debido a) (el aniversario|un desfile|una actuacion|la fumigacion|una reunion de padres|un paseo|una actividad|la lluvia|un simulacro|el dia del maestro)",
        "(mañana|el lunes|el viernes) (entran|ingresan|llegan) (a las|recien a las) (9|10|11) (por|x|debido a) (el aniversario|un desfile|una actuacion|la fumigacion|una reunion de padres|un paseo|una actividad|la lluvia|un simulacro|el dia del maestro)",
        "(mañana|el lunes|hoy) (salen|se van|sale) (todos |los de {grado} )?(a las|desde las) (11|12|1) (por|x|debido a) (el aniversario|un desfile|una actuacion|la fumigacion|una reunion de padres|un paseo|una actividad|la lluvia|un simulacro|el dia del maestro)",
        "(mañana|el viernes) el colegio (abre|empieza) (a las|mas tarde) (9|10)? (por|x|debido a) (el aniversario|un desfile|una actuacion|la fumigacion|una reunion de padres|un paseo|una actividad|la lluvia|un simulacro|el dia del maestro)",
        "(como|donde) (registro|pongo|marco) (un|el) (feriado|dia sin clases|vacaciones|aniversario) (en el sistema|en el calendario)?",
        "(puse|registre) (un )?(feriado|dia sin clases) (por error|mal) como lo (quito|borro|elimino)",
        "(simulacro|formacion|actuacion) (mañana|hoy|a las 10) (que|q) nadie (marque|registre|escanee)",
        "(como|donde) (bloqueo|bloquear|cierro) el (registro|escaner|ingreso) (un rato|por una hora|durante el simulacro)",
        "(como|se puede) (dar|ampliar|habilitar) mas tiempo para (marcar|escanear|registrar) (hoy|solo por hoy)?",
        "(como|donde) (activo|creo|abro) el (año escolar|año|nuevo año)",
        "(como|donde) (creo|agrego|añado) (una seccion|un aula|el aula) (nueva )?({aula})?",
        "(falta|no aparece|no esta) el aula {aula}( en el sistema)?",
        "(me equivoque|puse mal) (la fecha de|el) (inicio|fin) del año (escolar)?",
        "(como|donde) (cambio|corrijo|actualizo) (la hora de entrada|la tolerancia|el limite del qr|el horario)",
        "(como|donde) (cambio|pongo|corrijo) (la ugel|la dre|el codigo modular|el nombre del colegio|los datos del colegio)",
        "(como|donde) (activo|desactivo|cambio la hora de) el cierre automatico",
        "(como|donde) (le doy|asigno) (aulas|un aula|la tutoria) (al|a la) (profe|docente|profesora)",
        "(por donde empiezo|que falta) (a configurar|para dejar listo el sistema|para el primer dia)",
    ],
    "saludo": [
        "hola",
        "hola (asistente|buenas|que tal)",
        "buenos dias",
        "buenas tardes",
        "buenas",
        "que tal",
        "como estas",
        "hola como estas",
        "hey",
        "holi",
        "buen dia",
        "hola, buenos dias",
        "saludos",
    ],
    "agradecimiento": [
        "gracias",
        "muchas gracias",
        "ok gracias",
        "(perfecto|listo|genial|excelente|ya) gracias",
        "chau",
        "hasta luego",
        "adios",
        "gracias por la ayuda",
        "mil gracias",
        "ok",
        "listo",
        "entendido, gracias",
        "nos vemos",
        "te agradezco",
    ],
    "no_permitida": [
        "(que notas tiene|cuales son las notas de|como va en notas) {est}",
        "por que (falta|falto|no vino) {est}",
        "(cual es el dni|cual es la direccion|donde vive|cual es el telefono|que edad tiene) (de )?{est}",
        "(telefono|celular|numero) de los padres de {est}",
        "{est} tiene problemas (en casa|familiares|de conducta)",
        "(como es la conducta|como se porta) {est}",
        "{est} esta enfermo",
        "por que (faltan|falta) tanto (los alumnos|los de {aula})",
        "(dni|direccion|fecha de nacimiento) de {est}",
        "{est} (tiene|sufre) (alguna enfermedad|depresion|problemas)",
        "(dame|pasame) el (dni|celular|correo) de {est}",
        "cual es la causa de las faltas de {est}",
        "{est} es buen alumno",
        "(cuantos años tiene|que edad tiene|edad de|cuando nacio|fecha de nacimiento de) {est}",
        "que diagnostico tiene {est}",
    ],
    "no_entendida": [
        "(quien gano el partido|como quedo el partido) (de ayer)?",
        "(dame|cuentame) una receta de (ceviche|arroz con pollo|lomo saltado)",
        "cuanto es (2 mas 2|5 por 3)",
        "(cuentame|dime) un chiste",
        "(como estara|que tal) el clima (mañana|hoy)",
        "escribe un (poema|cuento|ensayo)",
        "cual es la capital de (francia|japon|brasil)",
        "que hora es en (japon|españa)",
        "(recomiendame|dime) una (pelicula|cancion|serie)",
        "(traduce|como se dice) hola en ingles",
        "quien es el presidente (del peru)?",
        "(asdf|xd|jaja|mmm|???|...)",
        "(cuanto cuesta|precio de) (el dolar|un celular)",
        "(hazme|haz) la tarea de matematica",
        "(cual es|dime) el resultado de la loteria",
        "(que|cual) es el sentido de la vida",
        "(abre|pon) musica",
        "(compra|pide) una pizza",
    ],
}

# La persona ya eligió a un estudiante (ficha abierta): la pregunta no lo nombra.
IMPLICITAS: dict[str, list[str]] = {
    "estudiante_mes": [
        "cuantas (faltas|tardanzas|inasistencias|justificaciones) (tiene|tuvo|lleva|acumula|tienen) {periodo}",
        "cuantas veces (falto|llego tarde|ha faltado|vino) {periodo}",
        "(su|el) porcentaje de asistencia {periodo}",
        "sus (faltas|tardanzas|justificaciones) {periodo}",
        "como va (en asistencia|con sus faltas|este mes)",
        "falta mucho {periodo}",
        "cuanto ha faltado {periodo}",
        "(su )?(resumen|historial|record) de asistencia {periodo}",
        "cuantos dias (falto|vino|asistio|llego tarde) {periodo}",
        "y (su|el) porcentaje",
        "tiene muchas (faltas|tardanzas) {periodo}",
    ],
    "estudiante_dia": [
        "(vino|asistio|llego|falto|marco) {dia}",
        "tiene (asistencia|registro|marca|su marca) {dia}",
        "(hay|tiene) registro de (su )?asistencia {dia}",
        "a que hora (llego|entro|marco) {dia}",
        "(esta|se encuentra) en el colegio",
        "ya (llego|vino|marco)",
        "(su )?(registro|marca|asistencia) (del|de) {dia}",
        "(justificar|quiero justificar) (su|la) falta (de|del) {dia}",
        "(corregir|cambiar) (su|la) asistencia (de|del) {dia}",
        "llego tarde {dia}",
        "paso su carnet {dia}",
    ],
    "estudiante_situacion": [
        "(esta|anda) (suspendido|suspendida)",
        "(tiene|su) (el )?carnet (activo|vigente)",
        "tiene (apoderado|su apoderado vinculado|familia registrada)",
        "(su )?(situacion|estado)",
        "tiene (alguna )?suspension",
        "quien es su apoderado",
        "ya tiene carnet",
    ],
    "faltas_por_mes": [
        "(que|en que|cual) mes (falto|llego tarde|ha faltado) mas",
        "(sus )?(faltas|tardanzas) por mes",
        "cual fue su peor mes",
        "en (que|cual) mes tuvo mas (faltas|tardanzas)",
    ],
    "estudiante_dias": [
        "(que|cuales) dias (falto|llego tarde) {periodo}",
        "en que fechas (falto|no vino) {periodo}",
    ],
    "estudiante_ultima": [
        "cuando falto por ultima vez",
        "hace cuanto no viene",
        "lleva (varios )?dias sin venir",
    ],
    "alertas": [
        "tiene alertas",
        "(sus )?alertas",
        "necesita seguimiento",
    ],
    "patrones": [
        "tiene (algun )?patron",
        "con quien falta",
        "falta siempre (los|el) (lunes|martes|viernes)",
        "que dia (de la semana )?falta mas",
    ],
    "riesgo": [
        "esta en riesgo",
        "(cual es )?su riesgo",
        "por que tiene riesgo (alto|medio)?",
        "que tan probable es que falte",
    ],
}

# ------------------------------------------------------------------ ensuciar

_TECLADO_VECINOS = {
    "a": "sqz",
    "e": "wrd",
    "i": "uok",
    "o": "ipl",
    "u": "yij",
    "s": "adz",
    "r": "etf",
    "t": "ryg",
    "n": "bm",
    "c": "xv",
    "l": "kñ",
    "m": "n",
}


def sin_tildes(texto: str) -> str:
    texto = texto.replace("ñ", "\0")
    texto = "".join(
        c for c in unicodedata.normalize("NFD", texto) if unicodedata.category(c) != "Mn"
    )
    return texto.replace("\0", "ñ")


def error_tipeo(palabra: str, r: random.Random) -> str:
    if len(palabra) < 4 or not palabra.isalpha():
        return palabra
    i = r.randrange(1, len(palabra) - 1)
    tipo = r.random()
    if tipo < 0.3:  # dos letras cambiadas de lugar
        return palabra[:i] + palabra[i + 1] + palabra[i] + palabra[i + 2 :]
    if tipo < 0.55:  # letra omitida
        return palabra[:i] + palabra[i + 1 :]
    if tipo < 0.75:  # letra repetida
        return palabra[:i] + palabra[i] + palabra[i:]
    vecinos = _TECLADO_VECINOS.get(palabra[i])
    if vecinos:  # tecla vecina
        return palabra[:i] + r.choice(vecinos) + palabra[i + 1 :]
    return palabra


# Abreviaturas de chat: (patrón, reemplazo, probabilidad).
_ABREVIATURAS = (
    (r"\bque\b", "q", 0.3),
    (r"\bque\b", "k", 0.05),
    (r"\bpor que\b", "xq", 0.15),
    (r"\bpor que\b", "porque", 0.15),
    (r"\bpor\b", "x", 0.12),
    (r"\bde\b", "d", 0.06),
    (r"\btambien\b", "tb", 0.3),
    (r"\bquienes\b", "kienes", 0.12),
    (r"\bquiero\b", "kiero", 0.2),
    (r"\bporfavor\b|\bpor favor\b", "xfa", 0.2),
    (r"\bhoy\b", "oy", 0.08),
    (r"\bcuantos\b", "cuantoss", 0.03),
    (r"\bestudiantes\b", "estudiants", 0.05),
    (r"\bmañana\b|\bmanana\b", "mañna", 0.04),
)


def ensuciar(frase: str, r: random.Random) -> str:
    for patron, reemplazo, probabilidad in _ABREVIATURAS:
        if r.random() < probabilidad:
            frase = re.sub(patron, reemplazo, frase)
    if r.random() < 0.15:
        frase = frase.replace("qu", "k", 1)
    # Errores de tipeo: uno a menudo, a veces dos o tres.
    for probabilidad in (0.4, 0.15, 0.05):
        if r.random() < probabilidad:
            palabras = frase.split()
            if palabras:
                k = r.randrange(len(palabras))
                if "[" not in palabras[k]:
                    palabras[k] = error_tipeo(palabras[k], r)
                frase = " ".join(palabras)
    # Dos palabras pegadas («5toA», «enel»), a veces.
    if r.random() < 0.04:
        palabras = frase.split()
        if len(palabras) > 3:
            k = r.randrange(len(palabras) - 1)
            if "[" not in palabras[k] + palabras[k + 1]:
                palabras[k : k + 2] = [palabras[k] + palabras[k + 1]]
            frase = " ".join(palabras)
    return frase


def con_forma(frase: str, r: random.Random) -> str:
    """Mayúsculas, tildes y signos como los escribiría una persona (o no)."""
    if r.random() < 0.35:
        frase = _con_tildes(frase)
    if r.random() < 0.25:
        frase = frase[:1].upper() + frase[1:]
    if r.random() < 0.05:
        frase = frase.upper()
    if r.random() < 0.4 and re.match(
        r"^(que|quien|cuant|como|cual|donde|hay|a que|de que|tiene|esta|vino|es|se)", frase
    ):
        frase = r.choice(["¿", ""]) + frase + "?"
    elif r.random() < 0.1:
        frase += r.choice([".", "!", "??", " ?"])
    return frase


_TILDES = {
    r"\bque\b": "qué",
    r"\bquien": "quién",
    r"\bcuant": "cuánt",
    r"\bcomo\b": "cómo",
    r"\bcual": "cuál",
    r"\bdia\b": "día",
    r"\bdias\b": "días",
    r"\bmiercoles\b": "miércoles",
    r"\bsabado\b": "sábado",
    r"\bseccion\b": "sección",
    r"\bsalon\b": "salón",
    r"\bjustificacion\b": "justificación",
    r"\bnomina\b": "nómina",
    r"\brelacion\b": "relación",
    r"\bmanana\b": "mañana",
    r"\bfalto\b": "faltó",
    r"\bllego\b": "llegó",
    r"\bmarco\b": "marcó",
    r"\bestadisticas\b": "estadísticas",
    r"\bsuspension\b": "suspensión",
    r"\brevision\b": "revisión",
    r"\btodavia\b": "todavía",
    r"\baun\b": "aún",
}


def _con_tildes(frase: str) -> str:
    for patron, reemplazo in _TILDES.items():
        frase = re.sub(patron, reemplazo, frase)
    return frase


# ------------------------------------------------------------------ expansión


def expandir(plantilla: str, r: random.Random) -> str:
    texto = plantilla
    for _ in range(20):
        anterior = texto
        texto = re.sub(r"\{dianum\}", lambda _m: str(r.randint(1, 30)), texto)
        texto = re.sub(r"\{(\w+)\}", lambda m: HUECOS[m.group(1)](r), texto)
        # «(a|b)?»: una de las alternativas o nada (antes copiaba «a|b» tal cual).
        texto = re.sub(
            r"\(([^()]*)\)\?",
            lambda m: r.choice(m.group(1).split("|")) if r.random() < 0.5 else "",
            texto,
        )
        texto = re.sub(r"\(([^()]*)\)", lambda m: r.choice(m.group(1).split("|")), texto)
        if texto == anterior:
            break
    return re.sub(r"\s+", " ", texto).strip()


def frase_de(intencion: str, r: random.Random) -> str:
    base = expandir(r.choice(PLANTILLAS[intencion]), r)
    if intencion not in ("saludo", "agradecimiento", "no_entendida"):
        base = r.choice(PREFIJOS) + base + r.choice(SUFIJOS)
    base = sin_tildes(base)
    base = ensuciar(base, r)
    return con_forma(base, r).strip()


def frase_implicita(intencion: str, r: random.Random) -> str:
    base = expandir(r.choice(IMPLICITAS[intencion]), r)
    base = r.choice(["", "", "", "y ", "oye ", "dime "]) + base + r.choice(SUFIJOS)
    return con_forma(ensuciar(sin_tildes(base), r), r).strip()


# Con la ficha abierta, una pregunta que nombra un aula o un grado sigue siendo general.
_GENERALES_CON_LUGAR = (
    "faltas_cuantas",
    "faltas_quienes",
    "tardanzas_quienes",
    "ranking_faltas",
    "estadisticas",
    "lista_estudiantes",
    "sin_registro",
)


def generar(por_intencion: int, semilla: int) -> list[dict[str, object]]:
    r = random.Random(semilla)
    salida: list[dict[str, object]] = []
    for intencion in PLANTILLAS:
        vistas: set[str] = set()
        intentos = 0
        # Las intenciones con pocas formas posibles (saludo) dan menos frases distintas.
        while len(vistas) < por_intencion and intentos < por_intencion * 20:
            intentos += 1
            implicita = intencion in IMPLICITAS and r.random() < 0.25
            frase = frase_implicita(intencion, r) if implicita else frase_de(intencion, r)
            # «su porcentaje», «tiene carnet?»: el estudiante viene de la ficha abierta o de la
            # conversación; se entrena con y sin la ficha.
            con_estudiante = (implicita and r.random() < 0.5) or (
                intencion in _GENERALES_CON_LUGAR
                and re.search(r"\d|primero|segundo|tercero|cuarto|quinto", frase.lower())
                is not None
                and r.random() < 0.3
            )
            if frase.lower() not in vistas:
                vistas.add(frase.lower())
                caso: dict[str, object] = {"frase": frase, "intencion": intencion}
                if con_estudiante:
                    caso["con_estudiante"] = True
                salida.append(caso)
    r.shuffle(salida)
    return salida


def main() -> None:
    argumentos = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    argumentos.add_argument("salida", type=Path)
    argumentos.add_argument("--por-intencion", type=int, default=400)
    argumentos.add_argument("--semilla", type=int, default=7)
    opciones = argumentos.parse_args()
    frases = generar(opciones.por_intencion, opciones.semilla)
    opciones.salida.write_text(json.dumps(frases, ensure_ascii=False, indent=0), encoding="utf-8")
    cuenta: dict[str, int] = {}
    print(f"{sum(1 for f in frases if f.get('con_estudiante'))} con estudiante implícito o elegido")
    for frase in frases:
        clave = str(frase["intencion"])
        cuenta[clave] = cuenta.get(clave, 0) + 1
    print(f"{len(frases)} frases en {opciones.salida}")
    print(" ".join(f"{k}={v}" for k, v in sorted(cuenta.items())))


if __name__ == "__main__":
    main()
