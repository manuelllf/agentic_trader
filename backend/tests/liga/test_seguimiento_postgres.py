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
    monkeypatch.setattr(app_db, "SessionLocalSistema", factory)
    reales = {"_tickers_validos": rs._tickers_validos,
              "_es_ticker_valido": rs._es_ticker_valido,
              "_leer_cierres": rs._leer_cierres,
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
    monkeypatch.setattr(diario, "cotizaciones_en_cache", lambda tickers: {})
    monkeypatch.setattr(diario, "lanzar_cotizaciones", lambda tickers: None)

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
        from app.liga.procesos.comun import fabrica_sistema

        sistema = fabrica_sistema()
        try:
            assert rs._tickers_validos(sistema, ["COIN", "EURUSD=X", "SPY", "NOPE"]) == {
                "COIN", "SPY"}
            assert rs._es_ticker_valido(sistema, "ZZZZ")
            assert not rs._es_ticker_valido(sistema, "EURUSD=X")
        finally:
            sistema.close()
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


def test_resumen_detalle_serie_importacion_reales(api, monkeypatch) -> None:  # noqa: ANN001
    from fastapi.testclient import TestClient

    from app.liga import rutas_seguimiento as rs

    app, headers, user, cx, reales = api
    uid = user()
    cab = headers(uid)
    with TestClient(app, raise_server_exceptions=False) as c:
        creada = c.post("/liga/yo/seguimiento/carteras", json={"nombre": "Real"},
                        headers=cab)
        assert creada.status_code == 201, creada.text
        cartera_id = creada.json()["id"]
        for ticker in ("NVDA", "KO"):
            anadida = c.post(f"/liga/yo/seguimiento/carteras/{cartera_id}/compras", json={
                "ticker": ticker, "acciones": "10", "precio": "100",
                "fecha": "2026-12-15"}, headers=cab)
            assert anadida.status_code == 201, anadida.text
        # El resumen por lotes (any sobre uuid) debe responder 200 con datos reales.
        resumen = c.get("/liga/yo/seguimiento", headers=cab)
        assert resumen.status_code == 200, resumen.text
        datos = resumen.json()
        assert datos["carteras"][0]["posiciones"]
        assert {p["ticker"] for p in datos["carteras"][0]["posiciones"]} == {"NVDA", "KO"}
        detalle = c.get(f"/liga/yo/seguimiento/carteras/{cartera_id}", headers=cab)
        assert detalle.status_code == 200, detalle.text
        assert "peso" in detalle.json()["posiciones"][0]
        assert "precio" in detalle.json()["posiciones"][0]
        serie = c.get(f"/liga/yo/seguimiento/carteras/{cartera_id}/serie", headers=cab)
        assert serie.status_code == 200, serie.text
        assert "d" in serie.json() and "inicio" in serie.json()
        # Importar en la cartera existente y repetir: la segunda es duplicada.
        fila = {"fila": 1, "ticker": "NVDA", "acciones": "3", "precio": "120",
                "fecha": "2026-12-16"}
        imp1 = c.post("/liga/yo/seguimiento/importar",
                      json={"nombre": "X", "cartera_id": cartera_id, "filas": [fila]},
                      headers=cab)
        assert imp1.status_code == 200, imp1.text
        assert imp1.json()["cartera_id"] == cartera_id
        assert imp1.json()["importadas"] == 1
        imp2 = c.post("/liga/yo/seguimiento/importar",
                      json={"nombre": "X", "cartera_id": cartera_id, "filas": [fila]},
                      headers=cab)
        assert imp2.status_code == 200, imp2.text
        assert imp2.json()["importadas"] == 0
        assert imp2.json()["rechazadas"][0]["motivo"] == "duplicada"
    # Serie con versión vigente y cierres reales: las fechas llegan en `d`.
    monkeypatch.setattr(rs, "_leer_cierres", reales["_leer_cierres"])
    cx.execute(
        "insert into liga.carteras_versiones (cartera_id, vigente_desde, posiciones) "
        "values (%s, '2026-12-15', %s::jsonb)",
        (cartera_id,
         '[{"ticker": "NVDA", "acciones": "13", '
         '"lotes": [{"acciones": "10", "fecha": "2026-12-15"}, '
         '{"acciones": "3", "fecha": "2026-12-16"}]}]'))
    for ticker, base in (("NVDA", 100), ("SPY", 600)):
        for dia, extra in (("2026-12-15", 0), ("2026-12-16", 1), ("2026-12-17", 2)):
            cx.execute(
                "insert into public.precio_cierre (ticker, dia, cierre, fuente) "
                "values (%s, %s, %s, 'prueba')", (ticker, dia, base + extra))
    try:
        with TestClient(app, raise_server_exceptions=False) as c:
            serie = c.get(f"/liga/yo/seguimiento/carteras/{cartera_id}/serie", headers=cab)
            assert serie.status_code == 200, serie.text
            assert serie.json()["d"] == ["2026-12-15", "2026-12-16", "2026-12-17"]
            assert serie.json()["inicio"] == "2026-12-15"
    finally:
        cx.execute("delete from public.precio_cierre where fuente = 'prueba'")


def test_dos_importaciones_a_la_vez_no_duplican(api) -> None:  # noqa: ANN001
    from fastapi.testclient import TestClient

    app, headers, user, _cx, _reales = api
    uid = user()
    cab = headers(uid)
    # Un solo cliente (y un solo bucle) para los dos hilos: uno por hilo también
    # construye las rutas a la vez en bucles distintos y puede dar 404.
    with TestClient(app, raise_server_exceptions=False) as c:
        creada = c.post("/liga/yo/seguimiento/carteras", json={"nombre": "Carrera"},
                        headers=cab)
        cartera_id = creada.json()["id"]
        fila = {"fila": 1, "ticker": "NVDA", "acciones": "3", "precio": "120",
                "fecha": "2026-12-16"}
        importadas: list[int] = []
        errores: list[str] = []

        def importar() -> None:
            r = c.post("/liga/yo/seguimiento/importar",
                       json={"nombre": "X", "cartera_id": cartera_id, "filas": [fila]},
                       headers=cab)
            if r.status_code != 200:
                errores.append(r.text)
            else:
                importadas.append(r.json()["importadas"])

        hilos = [threading.Thread(target=importar) for _ in range(2)]
        for hilo in hilos:
            hilo.start()
        for hilo in hilos:
            hilo.join()
    assert errores == []
    assert sorted(importadas) == [0, 1]


def test_b27_ocho_creaciones_a_la_vez_dejan_tres(api) -> None:  # noqa: ANN001
    from fastapi.testclient import TestClient

    app, headers, user, _cx, _reales = api
    uid = user()
    cabeceras = headers(uid)
    codigos: list[int] = []

    # Un solo cliente (y un solo bucle) para los ocho hilos, como en el test anterior.
    with TestClient(app, raise_server_exceptions=False) as c:
        def crear() -> None:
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


def test_f3_movimientos_reales_y_curva_twr(api, monkeypatch) -> None:  # noqa: ANN001
    from fastapi.testclient import TestClient

    from app.liga import rutas_seguimiento as rs

    app, headers, user, cx, reales = api
    uid = user()
    cab = headers(uid)
    with TestClient(app, raise_server_exceptions=False) as c:
        creada = c.post("/liga/yo/seguimiento/carteras", json={"nombre": "F3"},
                        headers=cab)
        assert creada.status_code == 201, creada.text
        cartera_id = creada.json()["id"]
        compra = c.post(f"/liga/yo/seguimiento/carteras/{cartera_id}/compras", json={
            "ticker": "NVDA", "acciones": "10", "precio": "100",
            "fecha": "2026-12-15"}, headers=cab)
        assert compra.status_code == 201, compra.text
        dividendo = c.post(f"/liga/yo/seguimiento/carteras/{cartera_id}/movimientos", json={
            "tipo": "dividendo", "ticker": "NVDA", "importe": "5",
            "fecha": "2026-12-16"}, headers=cab)
        assert dividendo.status_code == 201, dividendo.text
        venta = c.post(f"/liga/yo/seguimiento/carteras/{cartera_id}/movimientos", json={
            "tipo": "venta", "ticker": "NVDA", "acciones": "4", "precio": "150",
            "fecha": "2026-12-17"}, headers=cab)
        assert venta.status_code == 201, venta.text
        imposible = c.post(f"/liga/yo/seguimiento/carteras/{cartera_id}/movimientos", json={
            "tipo": "venta", "ticker": "NVDA", "acciones": "99", "precio": "150",
            "fecha": "2026-12-17"}, headers=cab)
        assert imposible.status_code == 422, imposible.text
        detalle = c.get(f"/liga/yo/seguimiento/carteras/{cartera_id}", headers=cab)
        assert detalle.status_code == 200, detalle.text
        posicion = detalle.json()["posiciones"][0]
        assert posicion["acciones"] == "6"
        assert posicion["realizado"] == "200"
        assert posicion["dividendos"] == "5"
        assert posicion["cerrada"] is False
        assert [m["tipo"] for m in posicion["movimientos"]] == [
            "compra", "dividendo", "venta"]
        editado = c.patch(
            f"/liga/yo/seguimiento/carteras/{cartera_id}/movimientos/"
            f"{dividendo.json()['id']}",
            json={"importe": "7"}, headers=cab)
        assert editado.status_code == 200, editado.text
        detalle2 = c.get(f"/liga/yo/seguimiento/carteras/{cartera_id}", headers=cab)
        assert detalle2.json()["posiciones"][0]["dividendos"] == "7"
        borrado = c.delete(
            f"/liga/yo/seguimiento/carteras/{cartera_id}/movimientos/"
            f"{venta.json()['id']}", headers=cab)
        assert borrado.status_code == 200, borrado.text
        detalle3 = c.get(f"/liga/yo/seguimiento/carteras/{cartera_id}", headers=cab)
        assert detalle3.json()["posiciones"][0]["acciones"] == "10"
        assert detalle3.json()["posiciones"][0]["realizado"] == "0"
        sin_est = c.get(f"/liga/yo/seguimiento/carteras/{cartera_id}/coincidencias",
                        headers=cab)
        assert sin_est.status_code == 200, sin_est.text
        assert sin_est.json()["estrategia_id"] is None
        assert sin_est.json()["compartidas"] == []
    # Curva TWR con cierres reales: una segunda compra el 16 no mueve la rentabilidad.
    monkeypatch.setattr(rs, "_leer_cierres", reales["_leer_cierres"])
    with TestClient(app, raise_server_exceptions=False) as c:
        segunda = c.post(f"/liga/yo/seguimiento/carteras/{cartera_id}/compras", json={
            "ticker": "NVDA", "acciones": "5", "precio": "110",
            "fecha": "2026-12-16"}, headers=cab)
        assert segunda.status_code == 201, segunda.text
    for ticker, base in (("NVDA", 100), ("SPY", 600)):
        for dia, extra in (("2026-12-15", 0), ("2026-12-16", 10), ("2026-12-17", 21)):
            cx.execute(
                "insert into public.precio_cierre (ticker, dia, cierre, fuente) "
                "values (%s, %s, %s, 'prueba_f3')",
                (ticker, dia, base + extra if ticker == "NVDA" else base))
    try:
        with TestClient(app, raise_server_exceptions=False) as c:
            serie = c.get(f"/liga/yo/seguimiento/carteras/{cartera_id}/serie",
                          headers=cab)
            assert serie.status_code == 200, serie.text
            cuerpo = serie.json()
            assert cuerpo["d"] == ["2026-12-15", "2026-12-16", "2026-12-17"]
            assert cuerpo["inicio"] == "2026-12-15"
            # Holdings al cierre anterior: +10 % el 16 y +10 % el 17, compuesto 21 %.
            assert abs(float(cuerpo["c"][-1]) - 21.0) < 0.01, cuerpo["c"]
    finally:
        cx.execute("delete from public.precio_cierre where fuente = 'prueba_f3'")


def test_rev4_reales_segunda_venta_patch_y_borrado(api) -> None:  # noqa: ANN001
    from fastapi.testclient import TestClient

    app, headers, user, _cx, _reales = api
    uid = user()
    cab = headers(uid)
    with TestClient(app, raise_server_exceptions=False) as c:
        cartera_id = c.post("/liga/yo/seguimiento/carteras", json={"nombre": "Rev4"},
                            headers=cab).json()["id"]
        compra = c.post(f"/liga/yo/seguimiento/carteras/{cartera_id}/compras", json={
            "ticker": "NVDA", "acciones": "10", "precio": "100", "fecha": "2026-12-15"},
            headers=cab)
        assert compra.status_code == 201, compra.text
        compra_id = compra.json()["id"]
        venta = c.post(f"/liga/yo/seguimiento/carteras/{cartera_id}/movimientos", json={
            "tipo": "venta", "ticker": "NVDA", "acciones": "6", "precio": "100",
            "fecha": "2026-12-15"}, headers=cab)
        assert venta.status_code == 201, venta.text
        segunda = c.post(f"/liga/yo/seguimiento/carteras/{cartera_id}/movimientos", json={
            "tipo": "venta", "ticker": "NVDA", "acciones": "5", "precio": "100",
            "fecha": "2026-12-15"}, headers=cab)
        assert segunda.status_code == 422, segunda.text
        dividendo = c.post(f"/liga/yo/seguimiento/carteras/{cartera_id}/movimientos", json={
            "tipo": "dividendo", "ticker": "NVDA", "importe": "5", "fecha": "2026-12-16"},
            headers=cab)
        assert dividendo.status_code == 201, dividendo.text
        # PATCH /compras sobre un dividendo: 404, nunca 500 por el check de la tabla.
        ajeno = c.patch(
            f"/liga/yo/seguimiento/carteras/{cartera_id}/compras/{dividendo.json()['id']}",
            json={"acciones": "5"}, headers=cab)
        assert ajeno.status_code == 404, ajeno.text
        # Encoger la compra bajo la venta existente: 422 sin tocar la fila.
        encoger = c.patch(f"/liga/yo/seguimiento/carteras/{cartera_id}/compras/{compra_id}",
                          json={"acciones": "5"}, headers=cab)
        assert encoger.status_code == 422, encoger.text
        borrado = c.delete(f"/liga/yo/seguimiento/carteras/{cartera_id}/compras/{compra_id}",
                           headers=cab)
        assert borrado.status_code == 422, borrado.text


def test_rev6_reales_importar_sin_huerfana_y_previa_con_cartera(api, monkeypatch) -> None:  # noqa: ANN001
    from fastapi.testclient import TestClient

    from app.liga import rutas_seguimiento as rs

    app, headers, user, _cx, _reales = api
    monkeypatch.setattr(rs, "_cargar_snapshot_importacion", lambda: ({"NVDA"}, {}))
    uid = user()
    cab = headers(uid)
    with TestClient(app, raise_server_exceptions=False) as c:
        primera = c.post("/liga/yo/seguimiento/importar", json={
            "nombre": "Origen",
            "filas": [{"fila": 1, "ticker": "NVDA", "tipo": "compra", "acciones": "10",
                       "precio": "100", "fecha": "2026-12-10"}]}, headers=cab)
        assert primera.status_code == 200, primera.text
        assert primera.json()["importadas"] == 1, primera.text
        destino = c.post("/liga/yo/seguimiento/carteras", json={"nombre": "Destino"},
                         headers=cab).json()["id"]
        huerfana = c.post("/liga/yo/seguimiento/importar", json={
            "cartera_id": destino,
            "filas": [
                {"fila": 1, "ticker": "NVDA", "tipo": "compra", "acciones": "10",
                 "precio": "100", "fecha": "2026-12-10"},
                {"fila": 2, "ticker": "NVDA", "tipo": "venta", "acciones": "10",
                 "precio": "100", "fecha": "2026-12-11"},
            ]}, headers=cab)
        assert huerfana.status_code == 200, huerfana.text
        datos = huerfana.json()
        assert datos["importadas"] == 0, datos
        assert {r["fila"]: r["motivo"] for r in datos["rechazadas"]} == {
            1: "duplicada", 2: "venta_supera"}, datos
        detalle = c.get(f"/liga/yo/seguimiento/carteras/{destino}", headers=cab)
        assert detalle.json()["posiciones"] == [], detalle.text
        previa = c.post("/liga/yo/seguimiento/importar/previsualizar",
                        files={"fichero": ("v.csv", b"ticker,tipo,acciones,precio,fecha\n"
                                                   b"NVDA,Sell,8,100,2026-12-11\n", "text/csv")},
                        data={"cartera_id": primera.json()["cartera_id"]}, headers=cab)
        assert previa.status_code == 200, previa.text
        assert [f["tipo"] for f in previa.json()["filas_ok"]] == ["venta"], previa.text


def test_rev8_coincidencias_usa_jornada_cerrada_no_programada(api) -> None:  # noqa: ANN001
    from fastapi.testclient import TestClient

    app, headers, user, cx, _reales = api
    uid = user()
    cab = headers(uid)
    temporada = cx.execute(
        "insert into liga.temporadas (nombre, n_jornadas, cuenta) "
        "values ('Rev8', 12, false) returning id").fetchone()[0]
    cerrada = cx.execute(
        "insert into liga.jornadas (temporada_id, numero, dia_base, dia_inicio, dia_fin,"
        " cierre_inscripcion, estado, sp_rentabilidad) values (%s, 1, '2030-01-07',"
        " '2030-01-14', '2030-02-08', '2030-01-14', 'cerrada', 10) returning id",
        (temporada,)).fetchone()[0]
    programada = cx.execute(
        "insert into liga.jornadas (temporada_id, numero, dia_base, dia_inicio, dia_fin,"
        " cierre_inscripcion, estado) values (%s, 2, '2030-02-11', '2030-02-18',"
        " '2030-03-15', '2030-02-18', 'programada') returning id",
        (temporada,)).fetchone()[0]
    estrategia = cx.execute(
        "insert into liga.estrategias (dueno_id, nombre, forma, dibujo, color1, color2, creado_por)"
        " values (%s, 'Rev8', 'circulo', 'liso', '#000000', '#ffffff', %s) returning id",
        (uid, uid)).fetchone()[0]
    receta = cx.execute(
        "insert into liga.recetas (estrategia_id, reglas, catalogo_version, pregunta,"
        " peso_negocio, peso_precio, peso_deuda, peso_pronto, peso_pregunta, n_empresas,"
        " reparto, max_por_sector) values (%s, '[]', 1, null, 30, 20, 20, 0, 0, 5,"
        " 'igual', 2) returning id", (estrategia,)).fetchone()[0]
    cx.execute("update liga.estrategias set receta_id = %s where id = %s",
               (receta, estrategia))
    ins_cerrada = cx.execute(
        "insert into liga.inscripciones (jornada_id, estrategia_id, receta_id, estado)"
        " values (%s, %s, %s, 'formada') returning id",
        (cerrada, estrategia, receta)).fetchone()[0]
    ins_prog = cx.execute(
        "insert into liga.inscripciones (jornada_id, estrategia_id, receta_id, estado)"
        " values (%s, %s, %s, 'inscrita') returning id",
        (programada, estrategia, receta)).fetchone()[0]
    cx.execute("insert into liga.posiciones (inscripcion_id, ticker, peso)"
               " values (%s, 'NVDA', 100)", (ins_cerrada,))
    cx.execute("insert into liga.posiciones (inscripcion_id, ticker, peso)"
               " values (%s, 'MSFT', 100)", (ins_prog,))
    cartera_id = cx.execute(
        "insert into liga.carteras_propias (usuario_id, nombre, estrategia_id)"
        " values (%s, 'Rev8', %s) returning id", (uid, estrategia)).fetchone()[0]
    try:
        with TestClient(app, raise_server_exceptions=False) as c:
            compra = c.post(f"/liga/yo/seguimiento/carteras/{cartera_id}/compras", json={
                "ticker": "NVDA", "acciones": "10", "precio": "100", "fecha": "2026-12-15"},
                headers=cab)
            assert compra.status_code == 201, compra.text
            resp = c.get(f"/liga/yo/seguimiento/carteras/{cartera_id}/coincidencias",
                         headers=cab)
            assert resp.status_code == 200, resp.text
            datos = resp.json()
            assert [f["ticker"] for f in datos["compartidas"]] == ["NVDA"], datos
            assert datos["solo_estrategia"] == [], datos
    finally:
        cx.execute("delete from liga.inscripciones where id in (%s, %s)",
                   (ins_cerrada, ins_prog))
        cx.execute("delete from liga.jornadas where id in (%s, %s)", (cerrada, programada))
        cx.execute("delete from liga.temporadas where id = %s", (temporada,))
        cx.execute("delete from liga.estrategias where id = %s", (estrategia,))


def test_rev3_importar_no_deja_negativa_una_venta_posterior_real(api) -> None:  # noqa: ANN001
    from fastapi.testclient import TestClient

    app, headers, user, _cx, _reales = api
    uid = user()
    cab = headers(uid)
    with TestClient(app, raise_server_exceptions=False) as c:
        cartera_id = c.post("/liga/yo/seguimiento/carteras", json={"nombre": "Rev3"},
                            headers=cab).json()["id"]
        compra = c.post(f"/liga/yo/seguimiento/carteras/{cartera_id}/compras", json={
            "ticker": "NVDA", "acciones": "10", "precio": "100", "fecha": "2026-12-10"},
            headers=cab)
        assert compra.status_code == 201, compra.text
        venta = c.post(f"/liga/yo/seguimiento/carteras/{cartera_id}/movimientos", json={
            "tipo": "venta", "ticker": "NVDA", "acciones": "10", "precio": "100",
            "fecha": "2026-12-16"}, headers=cab)
        assert venta.status_code == 201, venta.text
        imp = c.post("/liga/yo/seguimiento/importar", json={
            "cartera_id": cartera_id,
            "filas": [{"fila": 1, "ticker": "NVDA", "tipo": "venta", "acciones": "10",
                       "precio": "100", "fecha": "2026-12-14"}]}, headers=cab)
        assert imp.status_code == 200, imp.text
        assert imp.json()["importadas"] == 0, imp.text
        assert imp.json()["rechazadas"][0]["motivo"] == "venta_supera", imp.text


def test_rev4_patch_solo_precio_real_con_venta_posterior(api) -> None:  # noqa: ANN001
    from fastapi.testclient import TestClient

    app, headers, user, _cx, _reales = api
    uid = user()
    cab = headers(uid)
    with TestClient(app, raise_server_exceptions=False) as c:
        cartera_id = c.post("/liga/yo/seguimiento/carteras", json={"nombre": "Rev4b"},
                            headers=cab).json()["id"]
        compra = c.post(f"/liga/yo/seguimiento/carteras/{cartera_id}/compras", json={
            "ticker": "NVDA", "acciones": "10", "precio": "100", "fecha": "2026-12-10"},
            headers=cab)
        assert compra.status_code == 201, compra.text
        venta = c.post(f"/liga/yo/seguimiento/carteras/{cartera_id}/movimientos", json={
            "tipo": "venta", "ticker": "NVDA", "acciones": "8", "precio": "120",
            "fecha": "2026-12-15"}, headers=cab)
        assert venta.status_code == 201, venta.text
        editada = c.patch(
            f"/liga/yo/seguimiento/carteras/{cartera_id}/compras/{compra.json()['id']}",
            json={"precio": "90"}, headers=cab)
        assert editada.status_code == 200, editada.text


def test_rev5_pendiente_orden_mismo_dia_real(api) -> None:  # noqa: ANN001
    from fastapi.testclient import TestClient

    app, headers, user, cx, _reales = api
    uid = user()
    cab = headers(uid)
    with TestClient(app, raise_server_exceptions=False) as c:
        cartera_id = c.post("/liga/yo/seguimiento/carteras", json={"nombre": "Rev5"},
                            headers=cab).json()["id"]
        # La venta se creo antes que la compra, mismo dia: aun asi la compra va primero.
        cx.execute(
            "insert into liga.compras (cartera_id, ticker, tipo, acciones, precio, fecha,"
            " origen, creada_en) values (%s, 'NVDA', 'venta', 8, 120, '2026-12-10',"
            " 'manual', now() - interval '1 hour')", (cartera_id,))
        cx.execute(
            "insert into liga.compras (cartera_id, ticker, tipo, acciones, precio, fecha,"
            " origen, creada_en) values (%s, 'NVDA', 'compra', 10, 100, '2026-12-10',"
            " 'manual', now())", (cartera_id,))
        disparo = c.post(f"/liga/yo/seguimiento/carteras/{cartera_id}/compras", json={
            "ticker": "KO", "acciones": "1", "precio": "10", "fecha": "2026-12-17"},
            headers=cab)
        assert disparo.status_code == 201, disparo.text
        version = cx.execute(
            "select posiciones from liga.carteras_versiones where cartera_id = %s"
            " order by creada_en desc limit 1", (cartera_id,)).fetchone()[0]
        nvda = next(p for p in version if p["ticker"] == "NVDA")
        assert nvda["acciones"] == "2", version


def test_resumen_rentabilidad_es_la_total_de_la_ficha(api, monkeypatch) -> None:  # noqa: ANN001
    from fastapi.testclient import TestClient

    from app.liga import rutas_seguimiento as rs

    app, headers, user, cx, reales = api
    monkeypatch.setattr(rs, "_leer_cierres", reales["_leer_cierres"])
    cab = headers(user())

    def cierre(dia: str, nvda: int, dividendo: int = 0) -> None:
        for ticker, precio, extra in (("NVDA", nvda, dividendo), ("SPY", 600, 0)):
            cx.execute(
                "insert into public.precio_cierre (ticker, dia, cierre, dividendo, fuente) "
                "values (%s, %s, %s, %s, 'prueba_rent')", (ticker, dia, precio, extra))

    try:
        with TestClient(app, raise_server_exceptions=False) as c:
            creada = c.post("/liga/yo/seguimiento/carteras", json={"nombre": "Total"},
                            headers=cab)
            assert creada.status_code == 201, creada.text
            cartera_id = creada.json()["id"]
            compra = c.post(f"/liga/yo/seguimiento/carteras/{cartera_id}/compras", json={
                "ticker": "NVDA", "acciones": "10", "precio": "100",
                "fecha": "2026-12-15"}, headers=cab)
            assert compra.status_code == 201, compra.text

            def resumen() -> dict:
                respuesta = c.get("/liga/yo/seguimiento", headers=cab)
                assert respuesta.status_code == 200, respuesta.text
                return respuesta.json()["carteras"][0]

            assert resumen()["rentabilidad"] is None, "sin cierres no hay cifra"
            cierre("2026-12-15", 100)
            assert resumen()["rentabilidad"] is None, "solo la base: aun no hay resultado"
            # Precio plano con 2 de dividendo: la total sube un 2 %.
            cierre("2026-12-16", 100, dividendo=2)
            fila = resumen()
            assert abs(float(fila["rentabilidad"]) - 2.0) < 0.01, fila
            assert fila["contra_estrategia"] is False
            detalle = c.get(f"/liga/yo/seguimiento/carteras/{cartera_id}", headers=cab)
            serie = c.get(f"/liga/yo/seguimiento/carteras/{cartera_id}/serie?per=total",
                          headers=cab)
            assert fila["rentabilidad"] == detalle.json()["serie"]["c"][-1]
            assert fila["rentabilidad"] == serie.json()["c"][-1]
    finally:
        cx.execute("delete from public.precio_cierre where fuente = 'prueba_rent'")


def test_pool_uno_recorre_todas_las_rutas(api, monkeypatch) -> None:  # noqa: ANN001
    """Con una sola conexion en el pool, cada ruta termina y lo escrito queda guardado.

    Recorre los routers de rutas_seguimiento y hoja_empresa enumerados: una ruta
    nueva sin paso en este recorrido hace fallar el test al final.
    """
    from datetime import date

    from fastapi.testclient import TestClient
    from sqlalchemy import create_engine
    from sqlalchemy.orm import sessionmaker
    from sqlalchemy.pool import QueuePool

    import app.db as app_db
    from app.liga import db as liga_db
    from app.liga import hoja_empresa
    from app.liga import rutas_seguimiento as rs
    from app.liga.motor.calendario import dias_de_bolsa

    app, headers, user, cx, reales = api
    monkeypatch.setattr(rs, "_tickers_validos", reales["_tickers_validos"])
    monkeypatch.setattr(rs, "_es_ticker_valido", reales["_es_ticker_valido"])
    monkeypatch.setattr(rs, "_leer_cierres", reales["_leer_cierres"])
    monkeypatch.setattr(rs, "_nombres_empresas", reales["_nombres_empresas"])
    monkeypatch.setattr(hoja_empresa, "_descargar_historia", lambda *a, **k: None)
    monkeypatch.setattr(hoja_empresa.precios, "descargar_mensual", lambda *a, **k: {})
    from app.liga.procesos import diario as diario_mod

    monkeypatch.setattr(diario_mod, "intradia", lambda *a, **k: {})
    engine1 = create_engine(
        URL.replace("postgresql://", "postgresql+psycopg://", 1),
        poolclass=QueuePool, pool_size=1, max_overflow=0, pool_timeout=2)
    factory1 = sessionmaker(bind=engine1)
    engine_sistema1 = create_engine(
        URL.replace("postgresql://", "postgresql+psycopg://", 1),
        poolclass=QueuePool, pool_size=1, max_overflow=0, pool_timeout=2)
    factory_sistema1 = sessionmaker(bind=engine_sistema1)
    monkeypatch.setattr(liga_db, "SessionLocal", factory1)
    monkeypatch.setattr(app_db, "SessionLocal", factory1)
    monkeypatch.setattr(app_db, "SessionLocalSistema", factory_sistema1)
    uid = user()
    cab = headers(uid)
    foto_id = cx.execute(
        "insert into public.foto (alcance, estado, fin) "
        "values ('global', 'completa', now()) returning id").fetchone()[0]
    dias = dias_de_bolsa(date(2021, 12, 20), date.today())
    try:
        for ticker, nombre in (("NVDA", "Nvidia Corp"), ("KO", "Coca-Cola Co")):
            cx.execute(
                "insert into public.fundamentals_snapshot "
                "(ticker, captured_at, name, currency, market_cap_usd, foto_id, sector) "
                "values (%s, now(), %s, 'USD', 1000000000, %s, 'Tech')",
                (ticker, nombre, foto_id))
        with cx.cursor() as cur:
            for ticker in ("NVDA", "KO", "SPY"):
                cur.executemany(
                    "insert into public.precio_cierre (ticker, dia, cierre, fuente) "
                    "values (%s, %s, 100, 'prueba_pool1') on conflict do nothing",
                    [(ticker, d) for d in dias])
        pateadas: set[tuple[str, str]] = set()

        def marca(metodo: str, ruta: str) -> None:
            pateadas.add((metodo, ruta.removeprefix("/yo/seguimiento")))

        with TestClient(app, raise_server_exceptions=False) as c:
            r = c.post("/liga/yo/seguimiento/carteras", json={"nombre": "Pool1"}, headers=cab)
            marca("POST", "/carteras")
            assert r.status_code == 201, r.text
            cartera_id = r.json()["id"]
            assert cx.execute(
                "select count(*) from liga.carteras_propias where id = %s",
                (cartera_id,)).fetchone()[0] == 1

            r = c.post(f"/liga/yo/seguimiento/carteras/{cartera_id}/compras", json={
                "ticker": "NVDA", "acciones": "10", "precio": "100",
                "fecha": "2026-12-15"}, headers=cab)
            marca("POST", "/carteras/{id}/compras")
            assert r.status_code == 201, r.text
            compra_id = r.json()["id"]
            assert cx.execute(
                "select precio from liga.compras where id = %s", (compra_id,)
            ).fetchone()[0] == 100

            r = c.patch(
                f"/liga/yo/seguimiento/carteras/{cartera_id}/compras/{compra_id}",
                json={"precio": "101"}, headers=cab)
            marca("PATCH", "/yo/seguimiento/carteras/{id}/compras/{compra_id}")
            assert r.status_code == 200, r.text
            assert cx.execute(
                "select precio from liga.compras where id = %s", (compra_id,)
            ).fetchone()[0] == 101

            r = c.post(f"/liga/yo/seguimiento/carteras/{cartera_id}/movimientos", json={
                "tipo": "venta", "ticker": "NVDA", "acciones": "4", "precio": "110",
                "fecha": "2026-12-16"}, headers=cab)
            marca("POST", "/yo/seguimiento/carteras/{id}/movimientos")
            assert r.status_code == 201, r.text
            venta_id = r.json()["id"]

            r = c.patch(
                f"/liga/yo/seguimiento/carteras/{cartera_id}/movimientos/{venta_id}",
                json={"precio": "111"}, headers=cab)
            marca("PATCH", "/yo/seguimiento/carteras/{id}/movimientos/{mov_id}")
            assert r.status_code == 200, r.text

            r = c.post(f"/liga/yo/seguimiento/carteras/{cartera_id}/movimientos", json={
                "tipo": "dividendo", "ticker": "NVDA", "importe": "5",
                "fecha": "2026-12-16"}, headers=cab)
            assert r.status_code == 201, r.text
            dividendo_id = r.json()["id"]

            r = c.delete(
                f"/liga/yo/seguimiento/carteras/{cartera_id}/movimientos/{dividendo_id}",
                headers=cab)
            marca("DELETE", "/yo/seguimiento/carteras/{id}/movimientos/{mov_id}")
            assert r.status_code == 200, r.text
            assert cx.execute(
                "select count(*) from liga.compras where id = %s", (dividendo_id,)
            ).fetchone()[0] == 0

            r = c.post(f"/liga/yo/seguimiento/carteras/{cartera_id}/compras", json={
                "ticker": "KO", "acciones": "1", "precio": "50",
                "fecha": "2026-12-15"}, headers=cab)
            assert r.status_code == 201, r.text
            ko_id = r.json()["id"]
            r = c.delete(
                f"/liga/yo/seguimiento/carteras/{cartera_id}/compras/{ko_id}", headers=cab)
            marca("DELETE", "/yo/seguimiento/carteras/{id}/compras/{compra_id}")
            assert r.status_code == 200, r.text
            assert cx.execute(
                "select count(*) from liga.compras where id = %s", (ko_id,)
            ).fetchone()[0] == 0

            for metodo, ruta, url in (
                ("GET", "", "/liga/yo/seguimiento"),
                ("GET", "/carteras/{id}", f"/liga/yo/seguimiento/carteras/{cartera_id}"),
                ("GET", "/carteras/{id}/serie",
                 f"/liga/yo/seguimiento/carteras/{cartera_id}/serie?per=total"),
                ("GET", "/carteras/{id}/serie",
                 f"/liga/yo/seguimiento/carteras/{cartera_id}/serie?per=dia"),
                ("GET", "/carteras/{id}/coincidencias",
                 f"/liga/yo/seguimiento/carteras/{cartera_id}/coincidencias"),
                ("GET", "/empresas/buscar", "/liga/yo/seguimiento/empresas/buscar?q=nv"),
                ("GET", "/empresas/{ticker}", "/liga/yo/seguimiento/empresas/NVDA"),
                ("GET", "/empresas/{ticker}/serie",
                 "/liga/yo/seguimiento/empresas/NVDA/serie?per=dia"),
                ("GET", "/empresas/{ticker}/serie",
                 "/liga/yo/seguimiento/empresas/NVDA/serie?per=total"),
            ):
                r = c.get(url, headers=cab)
                marca(metodo, ruta)
                assert r.status_code == 200, (url, r.text)

            r = c.post("/liga/yo/seguimiento/listas", json={"nombre": "L1"}, headers=cab)
            marca("POST", "/listas")
            assert r.status_code == 201, r.text
            lista_id = r.json()["id"]
            r = c.patch(f"/liga/yo/seguimiento/listas/{lista_id}",
                        json={"nombre": "L2"}, headers=cab)
            marca("PATCH", "/listas/{id}")
            assert r.status_code == 200, r.text
            r = c.post(f"/liga/yo/seguimiento/listas/{lista_id}/items",
                       json={"ticker": "NVDA"}, headers=cab)
            marca("POST", "/listas/{id}/items")
            assert r.status_code == 201, r.text
            assert cx.execute(
                "select count(*) from liga.listas_items where lista_id = %s",
                (lista_id,)).fetchone()[0] == 1
            r = c.delete(f"/liga/yo/seguimiento/listas/{lista_id}/items/NVDA", headers=cab)
            marca("DELETE", "/listas/{id}/items/{ticker}")
            assert r.status_code == 200, r.text
            r = c.delete(f"/liga/yo/seguimiento/listas/{lista_id}", headers=cab)
            marca("DELETE", "/listas/{id}")
            assert r.status_code == 200, r.text

            r = c.post("/liga/yo/seguimiento/importar/previsualizar",
                       files={"fichero": ("x.csv", b"ticker,acciones,precio,fecha\n"
                                                    b"KO,3,50,2026-12-15\n", "text/csv")},
                       headers=cab)
            marca("POST", "/importar/previsualizar")
            assert r.status_code == 200, r.text

            r = c.post("/liga/yo/seguimiento/importar", json={
                "cartera_id": cartera_id,
                "filas": [{"ticker": "KO", "acciones": "3", "precio": "50",
                           "fecha": "2026-12-15"}]}, headers=cab)
            marca("POST", "/importar")
            assert r.status_code == 200 and r.json()["importadas"] == 1, r.text
            assert cx.execute(
                "select count(*) from liga.compras where cartera_id = %s "
                "and origen = 'importada'", (cartera_id,)).fetchone()[0] == 1

            r = c.patch(f"/liga/yo/seguimiento/carteras/{cartera_id}",
                        json={"nombre": "Pool1b"}, headers=cab)
            marca("PATCH", "/carteras/{id}")
            assert r.status_code == 200, r.text
            assert cx.execute(
                "select nombre from liga.carteras_propias where id = %s", (cartera_id,)
            ).fetchone()[0] == "Pool1b"

            r = c.delete(f"/liga/yo/seguimiento/carteras/{cartera_id}", headers=cab)
            marca("DELETE", "/carteras/{id}")
            assert r.status_code == 200, r.text
            assert cx.execute(
                "select count(*) from liga.carteras_propias where id = %s", (cartera_id,)
            ).fetchone()[0] == 0

        enumeradas = set()
        for router in (rs.router, hoja_empresa.router):
            for ruta in router.routes:
                for metodo in getattr(ruta, "methods", set()) or set():
                    if metodo in {"GET", "POST", "PATCH", "DELETE", "PUT"}:
                        enumeradas.add((metodo, ruta.path.removeprefix("/yo/seguimiento")))
        assert enumeradas == pateadas, enumeradas ^ pateadas
    finally:
        cx.execute(
            "delete from public.precio_cierre where fuente = 'prueba_pool1'")
        cx.execute("delete from public.fundamentals_snapshot where foto_id = %s", (foto_id,))
        cx.execute("delete from public.foto where id = %s", (foto_id,))
        engine1.dispose()
        engine_sistema1.dispose()


def test_serie_empresa_sin_historial_guardado(api, monkeypatch) -> None:  # noqa: ANN001
    """Ticker nunca abierto: el previo de 1D sale del vivo; en total, previo nulo."""
    from datetime import date, datetime

    from fastapi.testclient import TestClient

    from app.liga import hoja_empresa
    from app.liga import rutas_seguimiento as rs
    from app.liga.procesos import diario as diario_mod

    app, headers, user, cx, reales = api
    monkeypatch.setattr(rs, "_es_ticker_valido", reales["_es_ticker_valido"])
    monkeypatch.setattr(rs, "_ahora_ny", lambda: datetime(
        2026, 12, 21, 10, 0, tzinfo=rs.TZ_NUEVA_YORK))
    monkeypatch.setattr(rs, "_hoy_ny", lambda: date(2026, 12, 21))
    monkeypatch.setattr(diario_mod, "vivo_tickers", lambda tickers: {
        "POOLX": {"precio": 104.0, "hoy_pct": 4.0, "dia": date(2026, 12, 21),
                  "dividendo": 0.0, "split": 1.0}})
    monkeypatch.setattr(diario_mod, "intradia", lambda tickers, sesion, ahora=None: {
        "POOLX": {"09:35": 101.0}})
    monkeypatch.setattr(hoja_empresa.precios, "descargar_mensual", lambda *a, **k: {})
    cab = headers(user())
    foto_id = cx.execute(
        "insert into public.foto (alcance, estado, fin) "
        "values ('global', 'completa', now()) returning id").fetchone()[0]
    try:
        cx.execute(
            "insert into public.fundamentals_snapshot "
            "(ticker, captured_at, name, currency, market_cap_usd, foto_id, sector) "
            "values ('POOLX', now(), 'Pool X', 'USD', 1000000000, %s, 'Tech')", (foto_id,))
        with TestClient(app, raise_server_exceptions=False) as c:
            r = c.get("/liga/yo/seguimiento/empresas/POOLX/serie?per=dia", headers=cab)
            assert r.status_code == 200, r.text
            datos = r.json()
            assert datos["previo"] == "100"
            assert datos["p"][0] == "100"
            assert datos["p"] == ["100", "101", "104"]
            r = c.get("/liga/yo/seguimiento/empresas/POOLX/serie?per=total", headers=cab)
            assert r.status_code == 200, r.text
            datos = r.json()
            assert datos["previo"] is None
            assert datos["d"] == ["2026-12-21"]
            assert datos["sesion"] == "2026-12-21"
    finally:
        cx.execute(
            "delete from public.fundamentals_snapshot where foto_id = %s", (foto_id,))
        cx.execute("delete from public.foto where id = %s", (foto_id,))


def test_cuarenta_peticiones_concurrentes(api, monkeypatch) -> None:  # noqa: ANN001
    """7 de usuario + 5 de sistema con latencia: 40 peticiones sin 5xx ni datos falsos."""
    import time as tiempo
    from concurrent.futures import ThreadPoolExecutor
    from datetime import date

    from fastapi.testclient import TestClient
    from sqlalchemy import create_engine
    from sqlalchemy.orm import sessionmaker
    from sqlalchemy.pool import QueuePool

    import app.db as app_db
    from app.liga import db as liga_db
    from app.liga import hoja_empresa
    from app.liga import rutas_seguimiento as rs
    from app.liga.procesos import diario as diario_mod

    app, headers, user, cx, reales = api
    monkeypatch.setattr(rs, "_tickers_validos", reales["_tickers_validos"])
    monkeypatch.setattr(rs, "_es_ticker_valido", reales["_es_ticker_valido"])
    monkeypatch.setattr(rs, "_leer_cierres", reales["_leer_cierres"])
    monkeypatch.setattr(rs, "_nombres_empresas", reales["_nombres_empresas"])
    monkeypatch.setattr(hoja_empresa, "_descargar_historia", lambda *a, **k: None)
    monkeypatch.setattr(hoja_empresa.precios, "descargar_mensual", lambda *a, **k: {})
    monkeypatch.setattr(diario_mod, "intradia", lambda *a, **k: {})
    original_foto = rs._foto_completa_id

    def foto_lenta(db):  # noqa: ANN001, ANN202
        tiempo.sleep(0.2)
        return original_foto(db)

    monkeypatch.setattr(rs, "_foto_completa_id", foto_lenta)
    motor_u = create_engine(URL.replace("postgresql://", "postgresql+psycopg://", 1),
                            poolclass=QueuePool, pool_size=7, max_overflow=0,
                            pool_timeout=10)
    motor_s = create_engine(URL.replace("postgresql://", "postgresql+psycopg://", 1),
                            poolclass=QueuePool, pool_size=5, max_overflow=0,
                            pool_timeout=10)
    monkeypatch.setattr(liga_db, "SessionLocal", sessionmaker(bind=motor_u))
    monkeypatch.setattr(app_db, "SessionLocal", sessionmaker(bind=motor_u))
    monkeypatch.setattr(app_db, "SessionLocalSistema", sessionmaker(bind=motor_s))
    uid = user()
    cab = headers(uid)
    foto_id = cx.execute(
        "insert into public.foto (alcance, estado, fin) "
        "values ('global', 'completa', now()) returning id").fetchone()[0]
    try:
        cx.execute(
            "insert into public.fundamentals_snapshot "
            "(ticker, captured_at, name, currency, market_cap_usd, foto_id, sector) "
            "values ('NVDA', now(), 'Nvidia Corp', 'USD', 1000000000, %s, 'Tech')", (foto_id,))
        with cx.cursor() as cur:
            cur.executemany(
                "insert into public.precio_cierre (ticker, dia, cierre, fuente) "
                "values (%s, %s, 100, 'prueba_conc') on conflict do nothing",
                [(t, date(2026, 12, d)) for t in ("NVDA", "SPY") for d in (14, 15, 16, 17, 18)])
        with TestClient(app, raise_server_exceptions=False) as c:
            r = c.post("/liga/yo/seguimiento/carteras", json={"nombre": "Conc"},
                       headers=cab)
            assert r.status_code == 201, r.text
            cartera_id = r.json()["id"]
            r = c.post(f"/liga/yo/seguimiento/carteras/{cartera_id}/compras", json={
                "ticker": "NVDA", "acciones": "10", "precio": "100",
                "fecha": "2026-12-15"}, headers=cab)
            assert r.status_code == 201, r.text
        urls = [
            "/liga/yo/seguimiento/empresas/NVDA",
            "/liga/yo/seguimiento/empresas/buscar?q=nv",
            "/liga/yo/seguimiento",
            f"/liga/yo/seguimiento/carteras/{cartera_id}",
            f"/liga/yo/seguimiento/carteras/{cartera_id}/serie?per=total",
            f"/liga/yo/seguimiento/carteras/{cartera_id}/serie?per=dia",
        ]

        def pide(i):  # noqa: ANN001, ANN202
            with TestClient(app, raise_server_exceptions=False) as c:
                r = c.get(urls[i % len(urls)], headers=cab)
                return i % len(urls), r.status_code, r.text

        with ThreadPoolExecutor(max_workers=40) as pool:
            resultados = list(pool.map(pide, range(40)))
        for indice, estado, texto in resultados:
            assert estado == 200, (urls[indice], texto[:200])
            if indice == 0:
                assert '"ticker":"NVDA"' in texto
            if indice == 2:
                assert cartera_id in texto
    finally:
        cx.execute("delete from public.precio_cierre where fuente = 'prueba_conc'")
        cx.execute(
            "delete from public.fundamentals_snapshot where foto_id = %s", (foto_id,))
        cx.execute("delete from public.foto where id = %s", (foto_id,))
        motor_u.dispose()
        motor_s.dispose()


def test_dos_patch_simultaneos_de_venta_uno_falla(api, monkeypatch) -> None:  # noqa: ANN001
    """Ronda 7-6: dos PATCH a la vez sobre la misma venta: uno valido y el otro 422."""
    import threading
    import time as _tiempo

    from fastapi.testclient import TestClient

    from app.liga import rutas_seguimiento as _rs

    _original = _rs._splits_escritura

    def _lenta(*a, **k):  # noqa: ANN001, ANN202
        _tiempo.sleep(0.3)
        return _original(*a, **k)

    monkeypatch.setattr(_rs, "_splits_escritura", _lenta)

    app, headers, user, cx, _reales = api
    uid = user()
    cab = headers(uid)
    with TestClient(app, raise_server_exceptions=False) as c:
        r = c.post("/liga/yo/seguimiento/carteras", json={"nombre": "Patch"}, headers=cab)
        assert r.status_code == 201, r.text
        cartera_id = r.json()["id"]
        for acciones, fecha in (("6", "2026-12-11"), ("4", "2026-12-15")):
            r = c.post(f"/liga/yo/seguimiento/carteras/{cartera_id}/compras", json={
                "ticker": "NVDA", "acciones": acciones, "precio": "100", "fecha": fecha},
                headers=cab)
            assert r.status_code == 201, r.text
        r = c.post(f"/liga/yo/seguimiento/carteras/{cartera_id}/movimientos", json={
            "tipo": "venta", "ticker": "NVDA", "acciones": "6", "precio": "100",
            "fecha": "2026-12-16"}, headers=cab)
        assert r.status_code == 201, r.text
        venta_id = r.json()["id"]
    barrera = threading.Barrier(2)
    resultados = {}

    def parche(clave, cuerpo):  # noqa: ANN001, ANN202
        with TestClient(app, raise_server_exceptions=False) as c:
            barrera.wait(timeout=10)
            resultados[clave] = c.patch(
                f"/liga/yo/seguimiento/carteras/{cartera_id}/movimientos/{venta_id}",
                json=cuerpo, headers=cab).status_code

    hilos = [threading.Thread(target=parche, args=("acciones", {"acciones": "10"})),
             threading.Thread(target=parche, args=("fecha", {"fecha": "2026-12-14"}))]
    for h in hilos:
        h.start()
    for h in hilos:
        h.join(timeout=30)
    assert sorted(resultados.values()) == [200, 422], resultados
    vendido_antes = cx.execute(
        "select coalesce(sum(acciones), 0) from liga.compras "
        "where cartera_id = %s and tipo = 'venta' and fecha < '2026-12-15'",
        (cartera_id,)).fetchone()[0]
    assert vendido_antes <= 6
