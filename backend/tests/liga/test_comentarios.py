"""POST /liga/yo/comentarios con sesión falsa y base en memoria, sin red ni Postgres."""

from __future__ import annotations

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.liga import rutas
from app.liga.auth import Identidad, require_usuario
from app.liga.db import db_usuario


class _Db:
    def __init__(self) -> None:
        self.llamadas: list[tuple[str, dict]] = []

    def execute(self, sql, params):  # noqa: ANN001, ANN202
        self.llamadas.append((" ".join(str(sql).split()).lower(), params))


@pytest.fixture
def cliente():  # noqa: ANN201
    db = _Db()
    app = FastAPI()
    app.include_router(rutas.router)
    app.dependency_overrides[require_usuario] = lambda: Identidad(
        "11111111-1111-1111-1111-111111111111", "aal1", {})
    app.dependency_overrides[db_usuario] = lambda: db
    with TestClient(app) as c:
        yield c, db


def test_guarda_el_comentario_recortado(cliente) -> None:  # noqa: ANN001
    c, db = cliente
    respuesta = c.post("/liga/yo/comentarios", json={"texto": "  algo que mejorar  "})
    assert respuesta.status_code == 201
    assert respuesta.json() == {"ok": True}
    assert len(db.llamadas) == 1
    sql, params = db.llamadas[0]
    assert "insert into liga.comentarios" in sql
    assert params == {"u": "11111111-1111-1111-1111-111111111111",
                      "texto": "algo que mejorar"}


@pytest.mark.parametrize("texto", ["", "   ", "x" * 2001])
def test_rechaza_texto_vacio_o_largo_sin_tocar_la_base(cliente, texto) -> None:  # noqa: ANN001
    c, db = cliente
    respuesta = c.post("/liga/yo/comentarios", json={"texto": texto})
    assert respuesta.status_code == 422
    assert isinstance(respuesta.json()["detail"], str)
    assert not db.llamadas


def test_sin_sesion_responde_401() -> None:
    app = FastAPI()
    app.include_router(rutas.router)
    with TestClient(app) as c:
        assert c.post("/liga/yo/comentarios", json={"texto": "hola"}).status_code == 401
