"""Dispositivos de la app nativa (`/liga/dispositivos`): el token de Expo Push de cada instalación.

Todo se hace con la identidad de la cuenta (`db_usuario`), así que la RLS de `liga.dispositivos`
decide: una cuenta nunca ve ni toca el token de otra. El tope de 5 por cuenta lo aplica la base."""

from __future__ import annotations

from datetime import datetime
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Response
from pydantic import BaseModel, Field
from sqlalchemy import text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.liga.auth import Identidad, require_usuario
from app.liga.db import db_usuario

router = APIRouter(tags=["liga-app"])

_SQLSTATE_TOPE = "23514"        # check_violation: el tope de dispositivos (ver 074)
_SQLSTATE_EN_USO = "23505"      # unique_violation: el token ya lo tiene otra cuenta


class DispositivoIn(BaseModel):
    plataforma: Literal["ios", "android"]
    token: str = Field(min_length=12, max_length=200, pattern=r"^ExponentPushToken\[.+\]$")


class DispositivoOut(BaseModel):
    plataforma: str
    ultimo_visto: datetime


@router.post("/dispositivos", response_model=DispositivoOut, status_code=201)
def registrar(body: DispositivoIn, response: Response,
              ident: Identidad = Depends(require_usuario),
              db: Session = Depends(db_usuario)) -> DispositivoOut:
    """Alta del token, o puesta al día si ya era de esta cuenta. Si el token es de otra cuenta
    (el móvil cambió de manos sin cerrar sesión), 409: la app lo quita al cerrar sesión."""
    existente = db.execute(text(
        "select plataforma, ultimo_visto from liga.dispositivos where token = :t"),
        {"t": body.token}).first()
    if existente is not None:
        # Un token es de una sola plataforma: aquí solo se pone al día la fecha de uso.
        fila = db.execute(text(
            "update liga.dispositivos set ultimo_visto = now() where token = :t "
            "returning plataforma, ultimo_visto"), {"t": body.token}).one()
        response.status_code = 200
        return DispositivoOut(plataforma=fila.plataforma, ultimo_visto=fila.ultimo_visto)
    try:
        with db.begin_nested():
            fila = db.execute(text(
                "insert into liga.dispositivos (usuario_id, plataforma, token) "
                "values (:u, :p, :t) returning plataforma, ultimo_visto"),
                {"u": ident.uid, "p": body.plataforma, "t": body.token}).one()
    except IntegrityError as e:
        estado = getattr(e.orig, "sqlstate", None)
        if estado == _SQLSTATE_TOPE:
            raise HTTPException(
                409, "Ya tienes el máximo de dispositivos. Quita uno para seguir.",
            ) from e
        if estado == _SQLSTATE_EN_USO:
            raise HTTPException(409, "Este dispositivo ya está vinculado a otra cuenta.") from e
        raise
    return DispositivoOut(plataforma=fila.plataforma, ultimo_visto=fila.ultimo_visto)


@router.delete("/dispositivos/{token}", status_code=204)
def dar_de_baja(token: str, _ident: Identidad = Depends(require_usuario),
                db: Session = Depends(db_usuario)) -> Response:
    """Idempotente: si el token no es de la cuenta (o ya no existe), no cambia nada."""
    db.execute(text("delete from liga.dispositivos where token = :t"), {"t": token})
    return Response(status_code=204)
