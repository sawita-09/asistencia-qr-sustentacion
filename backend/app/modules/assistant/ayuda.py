"""Preguntas sobre el sistema: «¿para qué sirve…?», «¿cómo uso…?» (pedido de la responsable,
04-12-2026).

El asistente responde con lo que YA dice la ayuda (frontend/src/ayuda/capitulos, exportado a
ayuda_capitulos.json con scripts/exportar_ayuda_asistente.py): para qué sirve la pantalla y sus
pasos. Nada se inventa. El capítulo se busca por parecido entre la pregunta y el título, los
sinónimos y la descripción de cada capítulo (palabras y fragmentos de 4 letras, que toleran
errores de tipeo).
"""

import json
import math
import re
from collections import Counter
from dataclasses import dataclass
from functools import cache
from pathlib import Path
from typing import TYPE_CHECKING

from app.modules.assistant.extraer import normalizar

if TYPE_CHECKING:
    from app.modules.assistant.clasificador import Clasificador

ARCHIVO = Path(__file__).with_name("ayuda_capitulos.json")

# Capítulos de familia que el personal también usa: «Mi familia» está en su menú (N-117).
FAMILIA_DEL_PERSONAL = frozenset({"mi-familia", "asistencia-hijo", "avisos-celular"})
# Los de familia que se leen sin perfil de apoderado, en la guía pública /ayuda/familias
# (frontend/src/ayuda/indice.ts, «publico»).
FAMILIA_PUBLICOS = frozenset({"registro-familia", "mi-familia", "avisos-celular"})
# Palabras con las que alguien habla de su propia familia. Sin ellas, una pantalla de familia no
# es la respuesta: «¿cómo justifico una falta?» elegía «Asistencia de mi hijo» (10-12-2026).
_SU_FAMILIA = re.compile(
    r"\b(?:hij[oa]s?|mi familia|apoderad[oa]s?|vincul\w*|padre|madre|papa|mama|mi nin[oa]"
    r"|mis nin[oa]s|familiar(?:es)?|celular|avisos?|notificaci\w*)\b"
)


def habla_de_su_familia(frase: str) -> bool:
    """Si la duda es sobre la familia de quien pregunta (sus hijos, vincularse, sus avisos)."""
    return _SU_FAMILIA.search(normalizar(frase)) is not None


# Cómo llama el personal a cada pantalla, además de su título.
SINONIMOS: dict[str, str] = {
    "acceso": "ingresar entrar contraseña clave olvide mi contraseña recuperar cuenta login credenciales incorrectas no puedo entrar no me deja ingresar sesion cerrada ingresar con mi correo",
    "inicio": "inicio pantalla principal resumen de hoy numeros del inicio cifras de inicio cajas de inicio numeros del inicio resumen del dia al entrar pantalla de inicio al entrar al sistema numeritos al entrar",
    "avisos": "avisos campana notificaciones campanita",
    "avisos-celular": "avisos en el celular notificaciones push telefono",
    "escaner": "escaner escanear qr camara lector marcar ingreso pasar carnet camara no abre no lee el qr lectura en azul sin conexion fuera de horario suspension activa al escanear registrar salida con el qr modo ingreso salida lector usb se fue el internet en el escaner lecturas en espera la camara no prende leer el qr desde el celular",
    "registro-manual": "registro manual a mano sin carnet sin escaner marcar manualmente olvido el carnet marcar sin qr buscar por nombre marcar ingreso a mano marcar salida sin qr registro a un alumno sin carnet registrar a un estudiante sin carnet no trajo carnet",
    "movimientos": "movimientos salidas retornos permiso salida anticipada retiro se retira temprano se fue antes salio al medico regreso volvio permiso de salida salio un rato y volvio salidas antes de hora permanencia se queda despues del horario se queda mas tiempo quedarse despues de clases permiso para quedarse taller despues de la salida movimientos",
    "pendientes-salida": "pendientes de salida no marcaron salida no registraron su salida pendientes de salida",
    "cierre-dia": "cierre del dia cerrar el dia cerrar asistencia deshacer el cierre olvide cerrar el dia cierre pendiente les pone falta boton cerrar el dia reabrir llega despues del cierre confirmar el cierre del aula cierre del dia",
    "cierre-mensual": "cierre mensual cerrar el mes dias abiertos no me deja cerrar el mes reabrir el mes mes cerrado cierre mensual",
    "corregir-asistencia": "corregir asistencia cambiar marca error editar asistencia cambiar tardanza a puntual cambiar la hora de ingreso anular un ingreso me equivoque de alumno motivo de la correccion corregir la asistencia de un dia pasado pide motivo corregir la hora de entrada que se marco mal le puse tardanza a alguien que llego temprano",
    "justificaciones": "justificaciones justificar falta justificada justificante varios dias de golpe rango de fechas los padres justifican anular justificacion constancia certificado los padres pueden justificar",
    "suspensiones": "suspensiones suspender suspendidos suspension levantar suspension excepcion de suspension asistencia durante la suspension suspendieron a un alumno dias donde registro la suspension",
    "casos-revision": "casos en revision lecturas dudosas escaner dudas manda a revision lecturas raras casos en revision casos en revisión",
    "alertas": "alertas de asistencia que significa esto falto en promedio lo habitual es rachas patrones faltan juntos dia de la semana seguimiento cada cuanto se calculan revisar alerta descartar alerta nivel alto alerta de patron",
    "riesgo": "riesgo estimado prediccion del riesgo probabilidad de faltar riesgo alto riesgo medio riesgo bajo factores que pesan datos simulados modelo regresion logistica se puede confiar por que sale en riesgo",
    "reporte-mensual": "reporte mensual excel del mes registro auxiliar letras excel del mes preliminar borrador plantilla de los auxiliares imprimir el reporte que significa la J la U la F la T igual a la plantilla de los auxiliares",
    "relacion-diaria": "relacion diaria lista del dia presenciales presentes asistencia del dia lista de hoy con horas de ingreso para direccion imprimir la lista del dia horas de ingreso para direccion relacion diaria relación diaria",
    "estadisticas": "estadisticas porcentajes graficos comparar aulas grados asistencia de un periodo porcentaje de asistencia por aula",
    "actividad": "actividad quien hizo que historial de acciones del personal cuanto registro cada auxiliar que hizo cada uno actividad del personal",
    "auditoria": "auditoria registro de cambios quien cambio buscar lo que se hizo ayer",
    "estudiantes": "estudiantes alumnos lista registrar estudiante matricula nuevo alumno dar de baja retiro del colegio traslado registrar un alumno nuevo no encuentro a un estudiante en la lista buscar alumno",
    "estudiantes-sin-aula": "estudiantes sin aula sin seccion sale sin aula asignar aula un alumno me sale sin aula",
    "ficha-estudiante": "ficha del estudiante datos del alumno calendario del estudiante que hay en la ficha calendario de asistencia del alumno corregir el grado datos del alumno que informacion sale en la ficha actualizar los datos de un estudiante cambiar de seccion cambiar de aula editar datos",
    "importar-nominas": "importar nomina siagie pdf cargar alumnos subir lista error al subir el pdf cargar un aula entera de golpe nomina del siagie",
    "carnets": "carnets qr imprimir credencial fotocheck perdio su carnet reimprimir carnet tamaño de impresion pdf de los carnets activar carnet tamaño de los carnets el pdf de carnets sale cortado al imprimir",
    "solicitudes-apoderados": "solicitudes apoderados padres vincular aprobar familia aprobar al papa vincular a la mama rechazar solicitud autorizacion escrita rechazar una solicitud de apoderado aceptar a la mama",
    "personal": "personal cuentas docentes invitar usuario auxiliares invitar a un nuevo auxiliar crear cuenta desactivar cuenta roles del sistema agregar el rol de tutor invitar a un docente invitar a un profesor nuevo docente cuenta para un docente invitacion crear otra persona agregar una persona crear cuenta de personal nuevo usuario roles del personal cambiar el rol dar permiso de auxiliar desactivar una cuenta no le llego la invitacion",
    "asignacion-docente": "asignacion docente tutor tutoria cursos aulas del docente el profe no ve su aula no me aparece mi aula soy profe poner de tutor a alguien tutor de un aula asignacion docente darle aulas a un profesor asignar aulas al docente el docente no ve a sus alumnos el profe no ve su aula hacer tutor a un docente cambio de profesor a mitad de año",
    "ficha-personal": "mi cuenta mis datos perfil",
    "incidencias": "incidencias reportar problema reporte de docente avisar a los auxiliares un alumno se escapo de clase lo que mandan los profes reportes de los docentes",
    "calendario": "calendario feriados dias no laborables vacaciones dias sin clases dia feriado marcar feriado dia no laborable aniversario no hay clases vacaciones de medio año aniversario del colegio no hay clases el viernes no vienen el jueves por una actividad fumigacion vacaciones de medio año vacaciones de octubre semana sin clases quitar un feriado borrar un feriado puse feriado por error dia no laborable clases el sabado recuperacion suspendieron las clases por lluvia",
    "horarios": "horario hora de entrada tolerancia hora de salida excepcion de horario jornada corta cambiar la hora de entrada entran mas tarde por un desfile solo ese dia por que les pone tardanza donde se configura la hora de entrada solo un grado salga mas temprano solo primero salga antes que un grado salga primero que un grado entre antes un grado sale antes horario de un solo grado horario por grado horario distinto para un aula horario de un grado solo ese grado sale temprano hora de entrada hora de ingreso cambiar el horario horario de verano tolerancia minutos para ser puntual limite para marcar con qr hora limite qr tiempo para marcar la salida fin de salida salen a las 12 entran a las 10 por un desfile abre mas tarde por una actuacion a todos les sale tardanza nueva version del horario",
    "bloqueos": "bloqueos bloquear dias bloqueo bloquear el registro simulacro de sismo simulacro nacional que nadie marque durante la formacion registro bloqueado habilitacion habilitar el registro abrir el registro otra vez ampliar el tiempo para marcar marcar despues de la hora dar mas tiempo para escanear solo por hoy",
    "anios-aulas": "año escolar años aulas secciones crear aula crear las aulas agregar una seccion nueva activar el año crear el año escolar inicio y fin del año fecha de inicio del año fecha de fin del año corregir fechas del año crear una seccion nueva falta un aula agregar un aula secciones por grado desactivar un aula inhabilitar un aula pasar al año siguiente año nuevo cerrar el año",
    "institucion": "institucion colegio datos del colegio logo datos del colegio datos de la institucion nombre de la ie codigo modular dre ugel gestion publica turno ubicacion encabezado del reporte nombre del director",
    "configuracion": "configuracion ajustes dias de conservacion de los datos configuracion del sistema por donde empiezo a configurar dejar listo el sistema preparar el sistema para el primer dia de clases que falta configurar orden para configurar",
    "tareas-automaticas": "tareas automaticas cierre automatico procesos el dia se cierra solo a que hora se cierra el cierre automatico no se hizo se cierra solito tareas automaticas por grado tareas automaticas por aula cierre automatico de un grado salida automatica por grado no les sale falta a los que no vinieron el dia no se cerro solo que corra ya cambiar la hora del cierre automatico desactivar el cierre automatico puso falta a todos",
    "asistente": "asistente ia chat preguntas inteligencia artificial guarda lo que escribo mis preguntas",
    "mi-familia": "mi familia mis hijos agregar a mi hijo añadir a mi hija vincularme con un estudiante vincular a mi hijo soy apoderado mi hijo estudia aqui agregar estudiante a mi cuenta solicitud de vinculacion retirar mi solicitud mis datos de apoderado",
    "asistencia-hijo": "asistencia de mi hijo asistencia de mi hija calendario de mi hijo faltas de mi hijo como va mi hijo ver la asistencia de mi hijo si mi hija llego",
    "registro-familia": "registro de familia crear cuenta de padre como se registra un padre como se registra la mama cuenta para los papas crear cuenta nueva registrarse los apoderados se registran cuenta de apoderado",
}

_ABREVIATURAS = (
    (re.compile(r"\b(?:xq|pq|porq|porke|xk|porque)\b"), "por que"),
    (re.compile(r"\b(?:q|k|ke)\b"), "que"),
)


def normalizar_consulta(frase: str) -> str:
    """Minúsculas, sin tildes y con «q», «xq» escritos completos."""
    texto = normalizar(frase).lstrip("¿¡ ")
    for patron, completo in _ABREVIATURAS:
        texto = patron.sub(completo, texto)
    return texto


# Un problema o una duda de uso («no me deja…», «me sale…», «se puede…», «en qué parte…»).
_PROBLEMA = re.compile(
    r"\b(?:no me deja|me sale|le sale|me dice|me da error|da error|no lee|no abre|no funciona"
    r"|no carga|no prende|no aparece|no me aparece|no encuentro|me equivoque|sale cortado"
    r"|se configura|donde (?:actualizo|configuro|se configura)|que informacion|que info"
    r"|^puedo\b|^podemos\b|no puedo|cuando (?:debo|se|hay que|tengo que)"
    r"|que hago|que pasa|se puede|en que parte|en donde|donde (?:veo"
    r"|descargo|anoto|hago|registro|esta|encuentro|cambio|pongo|reviso)|que boton|cada cuanto"
    r"|que diferencia|cual es la diferencia"
    r"|por que (?:me|el|la|al|a|les|le|los|las|lo|sale|se|no|un|una|hay)|por que\s*\??$"
    r"|como (?:lo |la |le |los |las )?(?:pongo|registro|hago|cambio|marco|anoto|cargo|rechazo"
    r"|acepto|apruebo|doy|quito|agrego|vinculo|desvinculo|recupero|reinicio|bajo|subo|lleno"
    r"|reviso|envio|mando|imprimo|descargo|anulo|creo|activo|desactivo)"
    r"|que significa|que significan|que son|que es|que hay en|para que)\b"
)
# Preguntas de datos: aunque digan «se puede…», piden cifras o listas.
_PIDE_DATOS = re.compile(r"\b(?:cuantos|cuantas|quienes|que alumnos|que estudiantes)\b")

# «¿Para qué sirve…?», «¿cómo uso…?»: preguntas sobre el sistema, no sobre los datos.
EXPLICAR = re.compile(
    r"^(?:y )?(?:para que (?:sirve|sirven|es|son|se usa)|que (?:es|son|hace|significa)"
    r"|como (?:funciona|funcionan|uso|se usa|usar|hago|se hace|lleno|reviso|realizo|creo|registro"
    r"|agrego|pongo|cambio|configuro|anulo|elimino|borro|edito|corrijo|justifico|imprimo"
    r"|descargo|apruebo|invito|asigno|importo|subo|cierro|abro|genero|activo|desactivo"
    r"|suspendo|levanto|marco|escaneo|reporto|veo|saco|puedo|se puede|podria|debo)"
    r"|en que consiste|explicame|explica|ensename|enseñame|donde (?:veo|esta|encuentro)"
    r"|ayudame (?:con|a usar)|como puedo (?:usar|ver))\b"
)
_RELLENO = re.compile(
    r"\b(?:para|que|sirve|sirven|es|son|se|usa|como|funciona|uso|usar|hago|hace|la|el|los|las"
    r"|de|del|en|un|una|me|mi|explicame|pantalla|opcion|modulo|sistema|donde|veo|esta|y|a|al"
    r"|lo|por|favor|paso)\b"
)
MINIMO = 0.18
# Si ya se sabe que es una pregunta de ayuda, basta un parecido menor: se elige la pantalla más
# parecida antes que responder algo genérico (medido con 181 frases de ayuda: 130 → 147 bien).
MINIMO_AYUDA = 0.08
# Sin «para qué sirve…», solo si se parece mucho («relación de presenciales»): las frases ajenas
# al colegio quedan por debajo (0,26 la más alta con las de prueba).
MINIMO_SIN_PREGUNTA = 0.3


@dataclass(frozen=True)
class Capitulo:
    id: str
    titulo: str
    roles: tuple[str, ...] | None  # None = todo el personal; () = solo familia
    rutas: tuple[str, ...]
    para_que: str
    quien: str
    pasos: tuple[str, ...]
    recorrido: bool
    preguntas: tuple[str, ...] = ()
    respuestas: tuple[str, ...] = ()

    @property
    def de_familia(self) -> bool:
        return self.roles == ()

    def lo_usa(self, roles: frozenset[str]) -> bool:
        if self.de_familia:
            # «Mi familia» está en el menú de todo el personal: quien también es madre, padre o
            # apoderado agrega ahí a su hijo (N-117). Crear una cuenta de familia, en cambio, no.
            return self.id in FAMILIA_DEL_PERSONAL
        return self.roles is None or bool(set(self.roles) & roles)

    @property
    def pantalla(self) -> str | None:
        """La ruta para abrirla (sin parámetros como «:id»)."""
        return next((r for r in self.rutas if ":" not in r), None)


def _rasgos(texto: str) -> Counter[str]:
    palabras = [p for p in re.findall(r"[a-zñ0-9]+", texto) if len(p) > 1]
    cuenta: Counter[str] = Counter(f"w:{p}" for p in palabras)
    for palabra in palabras:
        relleno = f" {palabra} "
        cuenta.update(f"c:{relleno[i : i + 4]}" for i in range(len(relleno) - 3))
    return cuenta


class Buscador:
    def __init__(self, capitulos: list[Capitulo]) -> None:
        self.capitulos = capitulos
        documentos = []
        for c in capitulos:
            # El título y los sinónimos pesan más que la descripción.
            texto = normalizar(
                f"{c.titulo} {c.titulo} {c.titulo} {SINONIMOS.get(c.id, '')} "
                f"{SINONIMOS.get(c.id, '')} {c.id.replace('-', ' ')} {c.para_que} "
                + " ".join(c.pasos)
                + " "
                # Las preguntas frecuentes de la ayuda: los problemas como los cuenta la gente.
                + " ".join(c.preguntas)
            )
            documentos.append(_rasgos(texto))
        aparece: Counter[str] = Counter()
        for documento in documentos:
            aparece.update(documento.keys())
        total = len(documentos)
        self._idf = {r: math.log((1 + total) / (1 + n)) + 1 for r, n in aparece.items()}
        self._vectores = [self.vector(d) for d in documentos]

    def vector(self, cuenta: Counter[str]) -> dict[str, float]:
        valores = {r: (1 + math.log(n)) * self._idf[r] for r, n in cuenta.items() if r in self._idf}
        norma = math.sqrt(sum(v * v for v in valores.values())) or 1.0
        return {r: v / norma for r, v in valores.items()}

    def buscar(self, frase: str, minimo: float = MINIMO) -> Capitulo | None:
        consulta = _RELLENO.sub(" ", normalizar_consulta(frase))
        vector = self.vector(_rasgos(consulta))
        if not vector:
            return None
        puntajes = [
            sum(v * documento.get(r, 0.0) for r, v in vector.items())
            for documento in self._vectores
        ]
        mejor = max(range(len(puntajes)), key=puntajes.__getitem__)
        return self.capitulos[mejor] if puntajes[mejor] >= minimo else None


# Desde cuánto una pregunta frecuente de la pantalla responde la duda («¿cómo hago que solo 1.º
# salga antes?» → «¿Cómo hago que solo un grado… salga más temprano un día?»).
MINIMO_PREGUNTA_FRECUENTE = 0.35


def pregunta_frecuente(capitulo: Capitulo, frase: str) -> tuple[str, str] | None:
    """La pregunta frecuente de la pantalla que más se parece a la duda, con su respuesta."""
    pares = [(p, r) for p, r in zip(capitulo.preguntas, capitulo.respuestas, strict=False) if r]
    if not pares:
        return None
    b = buscador()
    # Sin las palabras del nombre de la pantalla: «¿para qué sirve Alertas de asistencia?» no es
    # la pregunta frecuente «¿Se vuelve a abrir una alerta ya revisada?».
    del_titulo = _rasgos(normalizar(f"{capitulo.titulo} {capitulo.id.replace('-', ' ')}"))
    consulta = {
        r: v
        for r, v in b.vector(_rasgos(_RELLENO.sub(" ", normalizar_consulta(frase)))).items()
        if r not in del_titulo
    }
    if not consulta:
        return None

    def parecido(par: tuple[str, str]) -> float:
        documento = b.vector(_rasgos(normalizar(par[0])))
        return sum(v * documento.get(r, 0.0) for r, v in consulta.items())

    mejor = max(pares, key=parecido)
    return mejor if parecido(mejor) >= MINIMO_PREGUNTA_FRECUENTE else None


@cache
def buscador() -> Buscador:
    crudos = json.loads(ARCHIVO.read_text(encoding="utf-8"))
    return Buscador(
        [
            Capitulo(
                id=c["id"],
                titulo=c["titulo"],
                roles=None if c["roles"] is None else tuple(c["roles"]),
                rutas=tuple(c["rutas"]),
                para_que=c["para_que"],
                quien=c["quien"],
                pasos=tuple(c["pasos"]),
                recorrido=bool(c["recorrido"]),
                preguntas=tuple(c.get("preguntas", ())),
                respuestas=tuple(c.get("respuestas", ())),
            )
            for c in crudos
        ]
    )


def es_pregunta_sobre_el_sistema(frase: str) -> bool:
    texto = normalizar_consulta(frase)
    if EXPLICAR.match(texto):
        return True
    return bool(_PROBLEMA.search(texto)) and not _PIDE_DATOS.search(texto)


# Lo que significa cada letra de la asistencia (reporte mensual y relación diaria).
LETRAS = {
    "p": "P o «.» es puntual: llegó a tiempo.",
    "t": "T es tardanza: llegó después de la tolerancia.",
    "f": "F es falta: no registró su ingreso y el día ya se cerró.",
    "j": "J es falta justificada: faltó, pero tiene una justificación registrada (oficio,"
    " constancia o certificado) que cubre ese día.",
    "u": "U es tardanza justificada: llegó tarde, pero tiene una justificación registrada para"
    " ese día.",
}
_LETRA = re.compile(
    r"\b(?:sale|salen|significa|significan|aparece|aparecen|pone|ponen|es|son|quiere decir"
    r"|la|una|letra)\s+(?:una\s+|la\s+|letra\s+)?([ptfju])\b"
)


def letra_preguntada(frase: str) -> str | None:
    """«¿por qué me sale J?», «¿qué significa la U?» → la letra (en minúscula)."""
    coincide = _LETRA.search(normalizar_consulta(frase))
    return coincide.group(1) if coincide else None


# Una duda clara («no puedo…», «no me deja…», «¿por qué no…?»): aunque el modelo vea datos, basta
# el parecido de ayuda para buscar la pantalla.
_DUDA_CLARA = re.compile(r"\b(?:no puedo|no me deja|por que no|no funciona|no prende|no lee)\b")


def es_duda_clara(frase: str) -> bool:
    return bool(_DUDA_CLARA.search(normalizar_consulta(frase)))


# ------------------------------------------------------------------ modelo «frase → pantalla»
MODELO_PANTALLAS = Path(__file__).with_name("pantallas_modelo.json")


def preparar_pantalla(frase: str) -> str:
    """El texto que ve el modelo de pantallas (mismo al entrenar y al responder)."""
    from app.modules.assistant.clasificador import preparar

    return preparar(normalizar_consulta(frase))


@cache
def _modelo_pantallas() -> "Clasificador | None":
    from app.modules.assistant.clasificador import Clasificador

    if not MODELO_PANTALLAS.is_file():
        return None
    return Clasificador(json.loads(MODELO_PANTALLAS.read_text(encoding="utf-8")))


def pantalla_probable(frase: str) -> tuple[Capitulo | None, float]:
    """La pantalla que elige el modelo entrenado y su probabilidad (None si no hay modelo)."""
    modelo = _modelo_pantallas()
    if modelo is None:
        return None, 0.0
    prediccion = modelo.predecir(preparar_pantalla(frase))
    capitulo = next((c for c in buscador().capitulos if c.id == prediccion.intencion), None)
    return capitulo, prediccion.probabilidad


# Seguridad del modelo de pantallas desde la que una duda de uso cuenta como ayuda (elegido con
# los bancos de desarrollo: 789 → 794 de 815; el examen de ayuda no se usó).
SEGURIDAD_PANTALLA = 0.5


def apunta_a_una_pantalla(frase: str, minimo_buscador: float) -> bool:
    """Si una duda de uso señala una pantalla: por la letra, el buscador o el modelo."""
    if letra_preguntada(frase) is not None:
        return True
    if buscador().buscar(frase, minimo_buscador) is not None:
        return True
    _, seguridad = pantalla_probable(frase)
    return seguridad >= SEGURIDAD_PANTALLA
