"""Procedencia del alta: limpieza de valores y llamadas a las funciones SQL de anotación."""

from __future__ import annotations

import json
import re
from typing import Any

from pydantic import BaseModel, model_validator
from sqlalchemy import text
from sqlalchemy.orm import Session

_PLATAFORMAS = {"web", "ios", "android"}
_IDIOMAS = {"es", "en"}
_RUTA = re.compile(r"^/[a-z0-9/_-]{0,119}$")
_REFERENTE = re.compile(r"^[a-z0-9.-]{1,100}$")
_UTM = re.compile(r"^[a-z0-9._-]{1,60}$")


class ProcedenciaIn(BaseModel):
    """Origen declarado por el cliente; lo raro se descarta en `limpiar`, nunca es un error."""

    plataforma: str | None = None
    idioma: str | None = None
    ruta: str | None = None
    referente: str | None = None
    utm_source: str | None = None
    utm_medium: str | None = None
    utm_campaign: str | None = None

    @model_validator(mode="before")
    @classmethod
    def _solo_texto(cls, valor: Any) -> Any:
        if not isinstance(valor, dict):
            return {}
        return {k: (v if isinstance(v, str) else None) for k, v in valor.items()}


def _texto(valor: object) -> str | None:
    return valor.strip().lower() if isinstance(valor, str) else None


def limpiar(datos: ProcedenciaIn | dict[str, Any] | None) -> dict[str, str] | None:
    """Deja solo los valores que pasan las reglas de la tabla; sin plataforma válida, nada."""
    if datos is None:
        return None
    bruto = datos.model_dump() if isinstance(datos, ProcedenciaIn) else datos
    if not isinstance(bruto, dict):
        return None
    plataforma = _texto(bruto.get("plataforma"))
    if plataforma not in _PLATAFORMAS:
        return None
    limpio: dict[str, str] = {"plataforma": plataforma}
    idioma = _texto(bruto.get("idioma"))
    if idioma in _IDIOMAS:
        limpio["idioma"] = idioma
    ruta = _texto(bruto.get("ruta"))
    if ruta is not None and _RUTA.fullmatch(ruta):
        limpio["ruta"] = ruta
    referente = _texto(bruto.get("referente"))
    if referente is not None and _REFERENTE.fullmatch(referente):
        limpio["referente"] = referente
    for campo in ("utm_source", "utm_medium", "utm_campaign"):
        valor = _texto(bruto.get(campo))
        if valor is not None and _UTM.fullmatch(valor):
            limpio[campo] = valor
    return limpio


def anotar_usuario(db: Session, payload: dict[str, str]) -> None:
    """Anota la procedencia de la cuenta de la sesión (la SQL usa `auth.uid()`)."""
    db.execute(text("select liga.anotar_procedencia(cast(:p as jsonb))"),
               {"p": json.dumps(payload)})


def anotar_sistema(uid: str, payload: dict[str, str]) -> None:
    """Anota tras el alta por correo, como sistema y con el id que devuelve el proveedor."""
    # Import tardío, como en `_vigilar_pico`: las pruebas lo sustituyen en `procesos.comun`.
    from app.liga.procesos.comun import fabrica_sistema

    db = fabrica_sistema()
    try:
        db.execute(text("select liga.anotar_procedencia_de(cast(:uid as uuid), "
                        "cast(:p as jsonb))"),
                   {"uid": uid, "p": json.dumps(payload)})
        db.commit()
    finally:
        db.close()
