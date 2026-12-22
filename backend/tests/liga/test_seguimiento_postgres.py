"""Seguimiento contra Postgres real con el rol authenticated (B1 y B27).

Sin esto, B1 pasaba invisible: la base simulada acepta el UPDATE que en producción
deniega el grant de la migración 085 (solo SELECT e INSERT en carteras_versiones).
"""

from __future__ import annotations

import os
import threading
import time
import uuid

import pytest

URL = os.environ.get("LIGA_TEST_DATABASE_URL")
pytestmark = pytest.mark.skipif(not URL, reason="Sin BD de pruebas (LIGA_TEST_DATABASE_URL)")

EMISOR = "https://proyecto.supabase.co"


@pytest.fixture
def api(monkeypatch):  # noqa: ANN001, ANN201
    psycopg = pytest.importorskip("psycopg")
    import jwt
    from cryptography.hazmat.primitives.asymmetric import ec
    from fastapi import FastAPI
    from sqlalchemy import create_engine
    from sqlalchemy.orm import sessionmaker

    import app.db as app_db
    from app import supabase_auth
    from app.liga import db as liga_db
    from app.liga import rutas_seguimiento as rs
    from app.liga.procesos import diario
    from app.liga.rutas import router

    key = ec.generate_private_key(ec.SECP256R1())

    class JWKS:
        def get_signing_key_from_jwt(self, _token):  # noqa: ANN001, ANN202
            return type("SigningKey", (), {"key": key.public_key()})()

    monkeypatch.setattr(supabase_auth.settings, "supabase_url", EMISOR)
    monkeypatch.setattr(supabase_auth, "_cliente_jwks", lambda: JWKS())
    engine = create_engine(URL.replace("postgresql://", "postgresql+psycopg://", 1))
    factory = sessionmaker(bind=engine)
    monkeypatch.setattr(liga_db, "SessionLocal", factory)
    monkeypatch.setattr(app_db, "SessionLocal", factory)
    reales = {"_tickers_validos": rs._tickers_validos,
              "_es_ticker_valido": rs._es_ticker_valido,
              "_nombres_empresas": rs._nombres_empresas}
    monkeypatch.setattr(rs, "_tickers_validos",
                        lambda db, tickers=None: {"NVDA", "KO", "SPY"}
                        if tickers is None else {"NVDA", "KO", "SPY"} & set(tickers))
    monkeypatch.setattr(rs, "_es_ticker_valido",
                        lambda db, t: str(t).upper() in {"NVDA", "KO", "SPY"})
    monkeypatch.setattr(rs, "_splits_por_ticker", lambda tickers, desde: {})
    monkeypatch.setattr(rs, "_SPLITS_DESCARGA_FONDO", False)
    monkeypatch.setattr(rs, "_nombres_empresas", lambda tickers: {})
    monkeypatch.setattr(rs, "_leer_cierres", lambda *a: {})
    monkeypatch.setattr(diario, "vivo_tickers", lambda tickers: {})

    def headers(uid: str) -> dict[str, str]:
        now = int(time.time())
        claims = {"sub": uid, "aud": "authenticated", "role": "authenticated",
                  "iss": EMISOR + "/auth/v1", "exp": now + 3600, "iat": now, "aal": "aal1"}
        token = jwt.encode(claims, key, algorithm="ES256")
        return {"Authorization": f"Bearer {token}"}

    app = FastAPI()
    app.include_router(router)
    cx = psycopg.connect(URL, autocommit=True)
    created: list[uuid.UUID] = []

    def user() -> str:
        uid = uuid.uuid4()
        cx.execute("insert into auth.users (id, email, email_confirmed_at) "
                   "values (%s, %s, now())", (uid, f"{uid.hex[:12]}@prueba.local"))
        created.append(uid)
        return str(uid)

    try:
        yield app, headers, user, cx, reales
    finally:
        for uid in created:
            cx.execute("delete from auth.users where id = %s", (uid,))
        cx.close()
        engine.dispose()


def test_b1_segunda_compra_del_mismo_dia_no_falla(api) -> None:  # noqa: ANN001
    from fastapi.testclient import TestClient

    app, headers, user, _cx, _reales = api
    uid = user()
    with TestClient(app, raise_server_exceptions=False) as c:
        creada = c.post("/liga/yo/seguimiento/carteras", json={"nombre": "Real"},
                        headers=headers(uid))
        assert creada.status_code == 201, creada.text
        cartera_id = creada.json()["id"]
        for ticker in ("NVDA", "KO"):
            anadida = c.post(f"/liga/yo/seguimiento/carteras/{cartera_id}/compras", json={
                "ticker": ticker, "acciones": "10", "precio": "100",
                "fecha": "2026-12-15"}, headers=headers(uid))
            assert anadida.status_code == 201, anadida.text
        detalle = c.get(f"/liga/yo/seguimiento/carteras/{cartera_id}", headers=headers(uid))
        assert detalle.status_code == 200, detalle.text
        assert {p["ticker"] for p in detalle.json()["posiciones"]} == {"NVDA", "KO"}


def test_f8_snapshot_completo_valida_busca_y_nombra(api, monkeypatch) -> None:  # noqa: ANN001
    from fastapi.testclient import TestClient

    from app.liga import rutas_seguimiento as rs

    app, headers, user, cx, reales = api
    monkeypatch.setattr(rs, "_tickers_validos", reales["_tickers_validos"])
    monkeypatch.setattr(rs, "_es_ticker_valido", reales["_es_ticker_valido"])
    monkeypatch.setattr(rs, "_nombres_empresas", reales["_nombres_empresas"])
    uid = user()
    foto_id = cx.execute(
        "insert into public.foto (alcance, estado, fin) "
        "values ('global', 'completa', now()) returning id").fetchone()[0]
    try:
        for ticker, nombre, moneda in (
                ("COIN", "Coinbase Global Inc", "USD"),
                ("ZZZZ", "Zeta Sin Capital", "USD"),
                ("EURUSD=X", "Euro Dollar", "EUR")):
            cx.execute(
                "insert into public.fundamentals_snapshot "
                "(ticker, captured_at, name, currency, market_cap_usd, foto_id, sector) "
                "values (%s, now(), %s, %s, 1000, %s, 'Finanzas')",
                (ticker, nombre, moneda, foto_id))
        # Solo se pregunta por los tickers pedidos, no se cargan los 5692.
        assert rs._tickers_validos(None, ["COIN", "EURUSD=X", "SPY", "NOPE"]) == {"COIN", "SPY"}
        assert rs._es_ticker_valido(None, "ZZZZ")
        assert not rs._es_ticker_valido(None, "EURUSD=X")
        with TestClient(app, raise_server_exceptions=False) as c:
            cab = headers(uid)
            creada = c.post("/liga/yo/seguimiento/carteras", json={"nombre": "Completa"},
                            headers=cab)
            assert creada.status_code == 201, creada.text
            cartera_id = creada.json()["id"]
            # COIN no está en el top 100 del catálogo viejo: con F8 entra.
            anadida = c.post(f"/liga/yo/seguimiento/carteras/{cartera_id}/compras", json={
                "ticker": "COIN", "acciones": "2", "precio": "150",
                "fecha": "2026-12-15"}, headers=cab)
            assert anadida.status_code == 201, anadida.text
            rechazada = c.post(f"/liga/yo/seguimiento/carteras/{cartera_id}/compras", json={
                "ticker": "EURUSD=X", "acciones": "2", "precio": "1",
                "fecha": "2026-12-15"}, headers=cab)
            assert rechazada.status_code == 422, rechazada.text
            busqueda = c.get("/liga/yo/seguimiento/empresas/buscar?q=spy", headers=cab)
            assert [e["ticker"] for e in busqueda.json()] == ["SPY"]
            busqueda = c.get("/liga/yo/seguimiento/empresas/buscar?q=coin", headers=cab)
            assert [e["ticker"] for e in busqueda.json()] == ["COIN"]
            assert busqueda.json()[0]["nombre"]
            detalle = c.get(f"/liga/yo/seguimiento/carteras/{cartera_id}", headers=cab)
            assert detalle.json()["posiciones"][0]["nombre"]
    finally:
        cx.execute("delete from public.fundamentals_snapshot where foto_id = %s", (foto_id,))
        cx.execute("delete from public.foto where id = %s", (foto_id,))


def test_b27_ocho_creaciones_a_la_vez_dejan_tres(api) -> None:  # noqa: ANN001
    from fastapi.testclient import TestClient

    app, headers, user, _cx, _reales = api
    uid = user()
    cabeceras = headers(uid)
    codigos: list[int] = []

    def crear() -> None:
        with TestClient(app, raise_server_exceptions=False) as c:
            r = c.post("/liga/yo/seguimiento/carteras", json={"nombre": "A la vez"},
                       headers=cabeceras)
            codigos.append(r.status_code)

    hilos = [threading.Thread(target=crear) for _ in range(8)]
    for hilo in hilos:
        hilo.start()
    for hilo in hilos:
        hilo.join()
    assert codigos.count(201) == 3, codigos
    assert codigos.count(422) == 5, codigos
