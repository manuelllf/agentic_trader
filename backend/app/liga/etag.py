"""Etiqueta de versión (ETag) para las lecturas de la liga: si el cuerpo no ha cambiado desde la
última vez, el servidor contesta 304 y no vuelve a mandar los datos. La respuesta es privada: cada
cuenta solo la guarda en su navegador o en su app, nunca en una caché compartida."""

from __future__ import annotations

import hashlib

from starlette.types import ASGIApp, Message, Receive, Scope, Send


class EtagLiga:
    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if (scope["type"] != "http" or scope["method"] != "GET"
                or not scope["path"].startswith("/liga/")):
            await self.app(scope, receive, send)
            return
        cabeceras = dict(scope.get("headers", []))
        pedida = cabeceras.get(b"if-none-match", b"").decode("latin-1")
        inicio: dict = {}
        cuerpo: list[bytes] = []

        async def interceptar(mensaje: Message) -> None:
            if mensaje["type"] == "http.response.start":
                inicio.update(mensaje)
                return
            if mensaje["type"] == "http.response.body":
                cuerpo.append(mensaje.get("body", b""))
                if mensaje.get("more_body", False):
                    return
                await enviar_final()

        async def enviar_final() -> None:
            cab_resp = {k.lower(): v for k, v in inicio.get("headers", [])}
            tipo = cab_resp.get(b"content-type", b"")
            if inicio.get("status") != 200 or not tipo.startswith(b"application/json"):
                await send(inicio)
                await send({"type": "http.response.body", "body": b"".join(cuerpo)})
                return
            datos = b"".join(cuerpo)
            etag = '"' + hashlib.sha256(datos).hexdigest()[:32] + '"'
            cabeceras_salida = [(k, v) for k, v in inicio.get("headers", [])
                                if k.lower() not in (b"etag", b"cache-control")]
            # Siempre `no-cache`: la misma URL pública cambia con sesión (UUID visibles o
            # enmascarados) y la copia del navegador no puede tapar el inicio de sesión.
            cabeceras_salida += [(b"etag", etag.encode("latin-1")),
                                 (b"cache-control", b"private, no-cache")]
            if pedida == etag:
                # Sin cuerpo no hay tamaño que anunciar: si se queda, uvicorn corta la conexión.
                sin_tamano = [(k, v) for k, v in cabeceras_salida if k.lower() != b"content-length"]
                await send({"type": "http.response.start", "status": 304, "headers": sin_tamano})
                await send({"type": "http.response.body", "body": b""})
                return
            await send({"type": "http.response.start", "status": 200, "headers": cabeceras_salida})
            await send({"type": "http.response.body", "body": datos})

        await self.app(scope, receive, interceptar)
