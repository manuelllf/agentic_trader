"""Ronda 8-4: las puertas reutilizan la sesion ya abierta en la peticion, sin otra conexion."""

from __future__ import annotations

import pytest
from fastapi import HTTPException

from app.liga import auth
from app.liga import db as liga_db
from app.supabase_auth import Identidad

IDENT = Identidad("11111111-1111-1111-1111-1111-1111", "aal2",
                  {"sub": "11111111-1111-1111-1111-1111-1111"})


class _Resp:
    def __init__(self, fila=None, escalar=None):  # noqa: ANN001
        self.fila = fila
        self.escalar = escalar

    def one(self):  # noqa: ANN202
        return self.fila

    def scalar(self):  # noqa: ANN202
        return self.escalar


class _Db:
    def __init__(self, fila=(True, True), escalar=True):  # noqa: ANN001
        self.fila = fila
        self.escalar = escalar
        self.consultas = 0

    def execute(self, sql, params=None):  # noqa: ANN001, ANN202
        self.consultas += 1
        return _Resp(fila=self.fila, escalar=self.escalar)


@pytest.fixture(autouse=True)
def _sin_segunda_sesion(monkeypatch):  # noqa: ANN001, ANN202
    def prohibida(ident):  # noqa: ANN001, ANN202
        raise AssertionError("no debe abrir otra sesion")

    monkeypatch.setattr(liga_db, "sesion_como", prohibida)


def test_require_admin_reusa_la_sesion() -> None:
    db = _Db()
    assert auth.require_admin(IDENT, db) is IDENT
    assert db.consultas == 1


def test_require_admin_codigos_igual_que_hoy() -> None:
    with pytest.raises(HTTPException) as e404:
        auth.require_admin(IDENT, _Db(fila=(False, True)))
    assert e404.value.status_code == 404
    with pytest.raises(HTTPException) as e403:
        auth.require_admin(IDENT, _Db(fila=(True, False)))
    assert e403.value.status_code == 403


def test_require_permiso_reusa_la_sesion() -> None:
    puerta = auth.require_permiso("moderacion.revisar")
    assert puerta(IDENT, _Db()) is IDENT
    with pytest.raises(HTTPException) as e404:
        puerta(IDENT, _Db(escalar=False))
    assert e404.value.status_code == 404


def test_require_jugador_reusa_la_sesion() -> None:
    assert auth.require_jugador(IDENT, _Db()) is IDENT
    with pytest.raises(HTTPException) as e403:
        auth.require_jugador(IDENT, _Db(escalar=False))
    assert e403.value.status_code == 403
