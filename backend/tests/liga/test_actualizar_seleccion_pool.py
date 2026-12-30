"""POST /seleccion/actualizar con pool de 6: doce a la vez, una conexión cada vez."""

from __future__ import annotations

import os
import time
import uuid
from concurrent.futures import ThreadPoolExecutor

import psycopg
import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

import app.db as app_db
from app.liga import actualizacion, estrategias
from app.liga import db as liga_db
from app.liga import rutas_estrategias as re_
from app.liga.auth import Identidad
from app.liga.estrategias import Contexto
from app.liga.motor.catalogo import EmpresaFoto
from app.liga.motor.seleccion import NotasJev
from app.supabase_auth import identidad_opcional

URL = os.environ.get("LIGA_TEST_DATABASE_URL")
pytestmark = pytest.mark.skipif(not URL, reason="Sin BD de pruebas (LIGA_TEST_DATABASE_URL)")

CUERPO = {
    "reglas": [{"clave": "barata", "params": {"per": 8}}],
    "pesos": {"negocio": 25, "precio": 25, "deuda": 25, "pronto": 25, "pregunta": 0},
    "n_empresas": 5, "reparto": "igual", "max_por_sector": 2,
}


@pytest.fixture
def entorno(monkeypatch):  # noqa: ANN001, ANN201
    motor = create_engine(URL.replace("postgresql://", "postgresql+psycopg://", 1),
                          pool_size=6, max_overflow=0, pool_timeout=2)
    fabrica = sessionmaker(bind=motor)
    monkeypatch.setattr(liga_db, "SessionLocal", fabrica)
    monkeypatch.setattr(app_db, "SessionLocal", fabrica)
    empresas = tuple(EmpresaFoto(f"T{i}", precio=10, market_cap_usd=1e9, per=5,
                                 sector="Technology") for i in range(3))
    notas = {e.ticker: NotasJev(5, 5, 5, 5) for e in empresas}
    monkeypatch.setattr(estrategias, "contexto_de_referencia",
                        lambda: Contexto(1, 1, False, empresas, notas))
    monkeypatch.setattr(actualizacion, "_trabajo", lambda *a: None)
    uid = uuid.uuid4()
    cx = psycopg.connect(URL, autocommit=True)
    cx.execute("insert into auth.users (id, email, email_confirmed_at) values (%s, %s, now())",
               (uid, f"{uid.hex[:12]}@prueba.local"))
    try:
        yield fabrica, uid
    finally:
        cx.execute("delete from liga.perfiles where id = %s", (uid,))
        cx.execute("delete from auth.users where id = %s", (uid,))
        cx.close()
        motor.dispose()


def test_doce_actualizaciones_a_la_vez_sin_atasco(entorno):  # noqa: ANN001
    _fabrica, uid = entorno
    ident = Identidad(str(uid), "aal1", {"sub": str(uid), "role": "authenticated"})
    app = FastAPI()
    app.include_router(re_.router)
    app.dependency_overrides[identidad_opcional] = lambda: ident
    with TestClient(app, raise_server_exceptions=False) as cliente:
        def una() -> int:
            return cliente.post("/seleccion/actualizar", json=CUERPO).status_code

        t0 = time.monotonic()
        with ThreadPoolExecutor(12) as pool:
            estados = list(pool.map(lambda _: una(), range(12)))
        assert time.monotonic() - t0 < 15
    assert sorted(estados) == [202] + [409] * 11
