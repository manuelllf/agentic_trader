"""Configuración que la app lee al arrancar (`/liga/app/config`): versión mínima y el interruptor de
avisos. Es pública, sin sesión, porque la app la pide antes de que nadie entre."""

from __future__ import annotations

from fastapi import APIRouter, Depends
from pydantic import BaseModel

from app.liga.db import db_anon

router = APIRouter(tags=["liga-app"])

# Subir este número obliga a actualizar: la app muestra la pantalla «actualizar» por debajo.
VERSION_MINIMA = "1.0.0"


class Interruptores(BaseModel):
    avisos: bool = True


class AppConfigOut(BaseModel):
    version_minima: str
    interruptores: Interruptores


@router.get("/app/config", response_model=AppConfigOut, dependencies=[Depends(db_anon)])
def app_config() -> AppConfigOut:
    return AppConfigOut(version_minima=VERSION_MINIMA, interruptores=Interruptores())
