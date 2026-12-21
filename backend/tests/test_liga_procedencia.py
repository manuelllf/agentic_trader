"""`POST /liga/yo/procedencia` con sesión y BD simuladas: limpia valores, jamás devuelve error."""

import json
import uuid

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.liga import db as liga_db
from app.liga.auth import require_usuario
from app.liga.rutas import router
from app.supabase_auth import Identidad


class _DbFalsa:
    def __init__(self) -> None:
        self.ejecuciones: list = []

    def execute(self, sentencia, params=None):  # noqa: ANN001, ANN202
        self.ejecuciones.append((str(sentencia), params))


def _cliente(con_sesion: bool = True):  # noqa: ANN001, ANN202
    app = FastAPI()
    app.include_router(router)
    db = _DbFalsa()
    if con_sesion:
        uid = str(uuid.uuid4())
        app.dependency_overrides[require_usuario] = lambda: Identidad(
            uid=uid, aal="aal1", claims={"sub": uid})

        def dar_db():
            yield db

        app.dependency_overrides[liga_db.db_usuario] = dar_db
    return TestClient(app), db


def test_anota_la_procedencia_limpia() -> None:
    client, db = _cliente()
    respuesta = client.post("/liga/yo/procedencia", json={
        "plataforma": "WEB", "idioma": "ES", "ruta": "/screener",
        "referente": "WWW.GOOGLE.COM", "utm_source": "LinkedIn"})
    assert respuesta.status_code == 200, respuesta.text
    assert respuesta.json() == {"ok": True}
    assert len(db.ejecuciones) == 1
    sentencia, params = db.ejecuciones[0]
    assert "anotar_procedencia" in sentencia
    assert json.loads(params["p"]) == {
        "plataforma": "web", "idioma": "es", "ruta": "/screener",
        "referente": "www.google.com", "utm_source": "linkedin"}


def test_descarta_los_campos_basura_y_guarda_los_validos() -> None:
    client, db = _cliente()
    respuesta = client.post("/liga/yo/procedencia", json={
        "plataforma": "ios", "idioma": "fr", "utm_source": "NO VALE",
        "ruta": "/ok", "referente": "https://x.com/ruta"})
    assert respuesta.status_code == 200, respuesta.text
    assert respuesta.json() == {"ok": True}
    assert len(db.ejecuciones) == 1
    assert json.loads(db.ejecuciones[0][1]["p"]) == {"plataforma": "ios", "ruta": "/ok"}


@pytest.mark.parametrize("cuerpo", [
    {},
    {"plataforma": "tv", "utm_source": "linkedin"},
    {"plataforma": 7, "utm_source": "linkedin"},
    {"utm_source": "linkedin"},
])
def test_sin_plataforma_valida_no_anota_pero_tampoco_falla(cuerpo: dict) -> None:
    client, db = _cliente()
    respuesta = client.post("/liga/yo/procedencia", json=cuerpo)
    assert respuesta.status_code == 200, respuesta.text
    assert respuesta.json() == {"ok": True}
    assert db.ejecuciones == []


def test_sin_sesion_responde_401() -> None:
    client, _db = _cliente(con_sesion=False)
    respuesta = client.post("/liga/yo/procedencia", json={"plataforma": "web"})
    assert respuesta.status_code == 401
