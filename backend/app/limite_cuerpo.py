"""Tope al tamaño del cuerpo de una petición, antes de leerlo y validarlo. Corta por la
cabecera de longitud si la trae y, si no, contando los bytes que llegan."""

from __future__ import annotations

import json

from starlette.types import ASGIApp, Message, Receive, Scope, Send

MENSAJE = "La petición es demasiado grande."


class _Excedido(Exception):
    pass


def _casa_por_segmento(ruta: str, prefijo: str) -> bool:
    # "/blog" casa con "/blog" y "/blog/...", pero no con "/blogx".
    base = prefijo.rstrip("/")
    return not base or ruta == base or ruta.startswith(base + "/")


class CuerpoAcotado:
    def __init__(self, app: ASGIApp, maximo: int, prefijo: str = "/",
                 prefijos: tuple[str, ...] | None = None,
                 rutas: dict[str, int] | None = None) -> None:
        self.app, self.maximo = app, maximo
        self.prefijos = tuple(prefijos) if prefijos else (prefijo,)
        self.rutas = rutas or {}

    def _limite_para(self, ruta: str) -> int | None:
        limite = self.maximo if any(
            _casa_por_segmento(ruta, p) for p in self.prefijos) else None
        mejor = -1
        for prefijo_ruta, maximo_ruta in self.rutas.items():
            if _casa_por_segmento(ruta, prefijo_ruta) and len(prefijo_ruta) > mejor:
                limite, mejor = maximo_ruta, len(prefijo_ruta)
        return limite

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        limite = self._limite_para(scope["path"]) if scope["type"] == "http" else None
        if limite is None:
            await self.app(scope, receive, send)
            return
        declarado = dict(scope["headers"]).get(b"content-length")
        if declarado is not None and declarado.isdigit() and int(declarado) > limite:
            await self._rechazar(send)
            return

        leidos = 0
        empezo = False

        async def contando() -> Message:
            nonlocal leidos
            mensaje = await receive()
            if mensaje["type"] == "http.request":
                leidos += len(mensaje.get("body", b""))
                if leidos > limite:
                    raise _Excedido
            return mensaje

        async def vigilando(mensaje: Message) -> None:
            nonlocal empezo
            empezo = True
            await send(mensaje)

        try:
            await self.app(scope, contando, vigilando)
        except _Excedido:
            if empezo:
                raise
            await self._rechazar(send)

    async def _rechazar(self, send: Send) -> None:
        cuerpo = json.dumps({"detail": MENSAJE}).encode()
        await send({"type": "http.response.start", "status": 413,
                    "headers": [(b"content-type", b"application/json"),
                                (b"content-length", str(len(cuerpo)).encode())]})
        await send({"type": "http.response.body", "body": cuerpo})
