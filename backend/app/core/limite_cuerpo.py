"""Tope del cuerpo de la petición, aplicado ANTES de que FastAPI lo reciba completo.

FastAPI lee y separa todo el formulario (multipart) antes de llamar a la ruta y a sus
dependencias: el tope de 5 MiB de la importación (RF-IMP-07) solo se miraba después de recibir
el archivo entero. Este middleware ASGI corta antes:

- si la cabecera `Content-Length` ya dice que el cuerpo pasa del tope, responde 413 sin leer
  nada;
- si no la trae (envío por trozos) o miente, cuenta los bytes a medida que llegan y, al pasar
  del tope, deja de entregarlos, descarta la respuesta de la aplicación y responde 413.

Solo se aplica a los prefijos indicados (hoy, la importación de nóminas).
"""

from starlette.requests import Request
from starlette.types import ASGIApp, Message, Receive, Scope, Send

from app.core.errors import respuesta_error

CODIGO = "archivo_demasiado_grande"


class _CuerpoDemasiadoGrandeError(Exception):
    pass


class LimiteCuerpoMiddleware:
    def __init__(self, app: ASGIApp, *, prefijo: str, maximo: int, mensaje: str) -> None:
        self.app = app
        self.prefijo = prefijo
        self.maximo = maximo
        self.mensaje = mensaje

    async def _rechazar(self, scope: Scope, receive: Receive, send: Send) -> None:
        respuesta = respuesta_error(Request(scope), 413, CODIGO, self.mensaje)
        await respuesta(scope, receive, send)

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http" or not str(scope["path"]).startswith(self.prefijo):
            await self.app(scope, receive, send)
            return

        largo = dict(scope["headers"]).get(b"content-length", b"")
        if largo.isdigit() and int(largo) > self.maximo:
            await self._rechazar(scope, receive, send)
            return

        recibido = 0
        excedido = False
        iniciada = False

        async def recibir() -> Message:
            nonlocal recibido, excedido
            if excedido:
                return {"type": "http.disconnect"}
            mensaje = await receive()
            if mensaje["type"] == "http.request":
                recibido += len(mensaje.get("body", b""))
                if recibido > self.maximo:
                    excedido = True
                    raise _CuerpoDemasiadoGrandeError
            return mensaje

        async def enviar(mensaje: Message) -> None:
            nonlocal iniciada
            if excedido and not iniciada:
                # La respuesta de la aplicación (p. ej. 400 al leer el formulario) pasa a 413.
                return
            iniciada = True
            await send(mensaje)

        try:
            await self.app(scope, recibir, enviar)
        except _CuerpoDemasiadoGrandeError:
            pass
        except Exception:
            if not excedido:
                raise
        if excedido and not iniciada:
            await self._rechazar(scope, receive, send)
