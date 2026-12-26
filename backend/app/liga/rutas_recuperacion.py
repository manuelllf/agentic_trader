"""Ruta de la recuperación 2FA (E1): solicitar, cancelar y ejecutar.

Ninguna usa `require_usuario` a propósito: pedirán `aal1` también cuando E4 exija `aal2` en
la puerta general, porque la recuperación nace de una sesión de solo contraseña.
"""

from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel

from app.i18n import translate
from app.liga import recuperacion
from app.liga.auth import Identidad, identidad_opcional

router = APIRouter(prefix="/recuperacion", tags=["recuperacion"])


def require_aal1(ident: Identidad | None = Depends(identidad_opcional)) -> Identidad:
    """Sesión `aal1` de una cuenta (sin exigir el segundo factor). Un token MCP nunca llega:
    `identidad_opcional` ya lo rechaza fuera de sus rutas permitidas."""
    if ident is None:
        raise HTTPException(401, "Entra en tu cuenta para seguir.")
    if ident.claims.get("client_id") is not None:
        raise HTTPException(403, "No tienes permiso para acceder a este recurso con esta sesión.")
    if ident.aal != "aal1":
        raise HTTPException(409, translate("api_error_recuperacion_sesion"))
    return ident


class SolicitarOut(BaseModel):
    lista_en: str


class TokenIn(BaseModel):
    token: str | None = None


class EjecutarIn(BaseModel):
    token: str


@router.post("/solicitar", response_model=SolicitarOut)
def solicitar(ident: Identidad = Depends(require_aal1)) -> SolicitarOut:
    return SolicitarOut(**recuperacion.solicitar(ident))


@router.post("/cancelar")
def cancelar(body: TokenIn, ident: Identidad | None = Depends(identidad_opcional)) -> dict:
    """Siempre la misma respuesta, exista el token o no: no revela nada."""
    recuperacion.cancelar(body.token, ident)
    return {"ok": True}


@router.post("/ejecutar")
def ejecutar(body: EjecutarIn, ident: Identidad = Depends(require_aal1)) -> dict:
    recuperacion.ejecutar(ident, body.token)
    return {"ok": True}
