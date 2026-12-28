"""Sesión de Vennett: el JWT de Supabase Auth, verificado con el JWKS público del proyecto (ES256).

Solo cuentan tokens con firma válida, `aud=authenticated`, emitidos por este proyecto y sin caducar.
Los claims de rol del token no protegen nada: quien use esta identidad consulta el rol en su base.
Lo comparten la liga, las salas y el servicio del agente.
"""

from __future__ import annotations

import threading
from dataclasses import dataclass
from typing import Any

import jwt
from fastapi import Header, HTTPException, Request

from app.config import settings

_ALGORITMOS = ["ES256"]
_MARGEN_S = 30  # desfase de reloj tolerado entre Supabase y Railway
# (metodos, ruta, es_prefijo): unico acceso permitido a tokens OAuth con client_id.
_REGLAS_CLIENTE: tuple[tuple[frozenset[str], str, bool], ...] = (
    (frozenset({"GET", "HEAD"}), "/liga/mcp/", True),
    (frozenset({"POST"}), "/liga/mcp/borradores", False),
)


@dataclass(frozen=True)
class Identidad:
    uid: str
    aal: str
    claims: dict[str, Any]


_jwks: jwt.PyJWKClient | None = None
_jwks_lock = threading.Lock()


def _emisor() -> str:
    if not settings.supabase_url:
        raise HTTPException(503, "Las cuentas de usuario todavía no están activas.")
    return settings.supabase_url.rstrip("/") + "/auth/v1"


def _cliente_jwks() -> jwt.PyJWKClient:
    global _jwks
    with _jwks_lock:
        if _jwks is None:
            _jwks = jwt.PyJWKClient(_emisor() + "/.well-known/jwks.json",
                                    cache_keys=True, lifespan=3600, timeout=5,
                                    # Un `kid` desconocido fuerza recarga: sin ventana, tokens
                                    # inventados harían una descarga a Supabase por petición.
                                    cooldown_duration=60)
        return _jwks


def verificar(token: str) -> Identidad:
    emisor = _emisor()
    try:
        clave = _cliente_jwks().get_signing_key_from_jwt(token).key
    except jwt.PyJWKClientConnectionError as e:
        raise HTTPException(503, "No se pudo comprobar la sesión. Prueba en un momento.") from e
    except jwt.PyJWTError as e:
        raise HTTPException(401, "Sesión no válida. Vuelve a entrar.") from e
    try:
        claims = jwt.decode(token, clave, algorithms=_ALGORITMOS, audience="authenticated",
                            issuer=emisor, leeway=_MARGEN_S,
                            options={"require": ["exp", "sub", "aud", "iss"]})
    except jwt.ExpiredSignatureError as e:
        raise HTTPException(401, "La sesión ha caducado. Vuelve a entrar.") from e
    except jwt.PyJWTError as e:
        raise HTTPException(401, "Sesión no válida. Vuelve a entrar.") from e
    if claims.get("role") != "authenticated":
        raise HTTPException(401, "Sesión no válida. Vuelve a entrar.")
    return Identidad(uid=claims["sub"], aal=claims.get("aal", "aal1"), claims=claims)


def _ruta_cliente_permitida(metodo: str, ruta: str) -> bool:
    if ".." in ruta.split("/"):
        return False
    m = metodo.upper()
    return any(
        m in metodos and (ruta.startswith(patron) if es_prefijo else ruta == patron)
        for metodos, patron, es_prefijo in _REGLAS_CLIENTE
    )


def rechazar_token_de_cliente(ident: Identidad, request: Request | None = None) -> None:
    """Los tokens OAuth (`client_id`) solo pasan por las rutas permitidas en `_REGLAS_CLIENTE`."""
    if ident.claims.get("client_id") is None:
        return
    if request is not None and _ruta_cliente_permitida(request.method, request.url.path):
        return
    raise HTTPException(403, "No tienes permiso para acceder a este recurso con esta sesión.")


def identidad_opcional(
    authorization: str = Header(default=""),
    request: Request = None,  # type: ignore[assignment]
) -> Identidad | None:
    """Sin cabecera, anónimo; con un token malo, 401 (nunca se degrada a anónimo en silencio)."""
    token = authorization.removeprefix("Bearer ").strip()
    if not token:
        return None
    ident = verificar(token)
    rechazar_token_de_cliente(ident, request)
    return ident
