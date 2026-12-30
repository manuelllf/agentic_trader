"""Endpoints de Seguimiento con sesión falsa y base en memoria, sin red, precios ni Postgres."""

from __future__ import annotations

import re
import sys
import types
from datetime import date, datetime, time, timedelta
from decimal import Decimal
from types import SimpleNamespace

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from app import precios
from app.liga import rutas
from app.liga import rutas_seguimiento as rs
from app.liga.auth import Identidad, require_usuario
from app.liga.db import db_usuario
from app.liga.procesos import diario

UID = "11111111-1111-1111-1111-111111111111"
CARTERA = "22222222-2222-2222-2222-222222222222"
COMPRA = "33333333-3333-3333-3333-333333333333"
LISTA = "44444444-4444-4444-4444-444444444444"
ESTRATEGIA = "55555555-5555-5555-5555-555555555555"


class _Resp:
    def __init__(self, filas: list) -> None:
        self.filas = filas

    def one(self):  # noqa: ANN201
        return self.filas[0]

    def one_or_none(self):  # noqa: ANN201
        return self.filas[0] if self.filas else None

    def all(self) -> list:
        return list(self.filas)

    def scalar_one(self):  # noqa: ANN201
        return self.filas[0]


class _Db:
    def __init__(self) -> None:
        self.llamadas: list[tuple[str, object]] = []
        self.reglas: list[tuple[str, object]] = []
        self.commits = 0
        self.released = False

    def rollback(self) -> None:
        self.released = True

    def poner(self, fragmento: str, valor: object) -> None:
        self.reglas.insert(0, (fragmento.lower(), valor))

    def execute(self, sql, params=None):  # noqa: ANN001, ANN201
        norm = " ".join(str(sql).split()).lower()
        self.llamadas.append((norm, params))
        if "pg_advisory_xact_lock" in norm or "set_config" in norm:
            return _Resp([])
        for fragmento, valor in self.reglas:
            if fragmento in norm:
                resultado = valor(norm, params) if callable(valor) else valor
                if isinstance(resultado, list | tuple):
                    return _Resp(list(resultado))
                if resultado is None:
                    return _Resp([])
                return _Resp([resultado])
        raise AssertionError(f"Sin regla para: {norm} params={params}")

    def commit(self) -> None:
        self.commits += 1


@pytest.fixture
def entorno(monkeypatch):  # noqa: ANN001
    manana = datetime(2026, 12, 18, 10, 0, tzinfo=rs.TZ_NUEVA_YORK)
    monkeypatch.setattr(rs, "_ahora_ny", lambda: manana)
    todos = {"NVDA", "AAPL", "MSFT", "SPY", "KO"}
    monkeypatch.setattr(rs, "_tickers_validos",
                        lambda db, tickers=None: todos
                        if tickers is None else todos & set(tickers))
    monkeypatch.setattr(rs, "_splits_por_ticker", lambda tickers, desde: {})
    monkeypatch.setattr(rs, "_leer_cierres", lambda tickers, desde, hasta: {})
    monkeypatch.setattr(rs.diario, "vivo_tickers", lambda tickers: {})
    monkeypatch.setattr(rs.diario, "cotizaciones_en_cache", lambda tickers: {})
    monkeypatch.setattr(rs.diario, "lanzar_cotizaciones", lambda tickers: None)
    monkeypatch.setattr(rs, "_nombres_empresas", lambda tickers: {})
    monkeypatch.setattr(rs, "_es_ticker_valido",
                        lambda db, t: str(t).upper() in {"NVDA", "AAPL", "MSFT", "SPY", "KO"})
    monkeypatch.setattr(rs, "_SPLITS_DESCARGA_FONDO", False)


@pytest.fixture
def cliente(entorno, monkeypatch):  # noqa: ANN001
    db = _Db()
    db.poner("select ticker, acciones, fecha, tipo from liga.compras", [])
    from contextlib import contextmanager

    @contextmanager
    def escritura_falsa(ident):  # noqa: ANN001, ANN202
        yield db
        db.commit()

    monkeypatch.setattr(rs, "_escritura", lambda ident: escritura_falsa(ident))
    app = FastAPI()
    app.include_router(rutas.router)
    app.dependency_overrides[require_usuario] = lambda: Identidad(UID, "aal1", {})
    app.dependency_overrides[db_usuario] = lambda: db
    with TestClient(app) as c:
        yield c, db


def _fila(**datos):  # noqa: ANN202
    return SimpleNamespace(**datos)


def _reglas_pendiente(db: _Db, posiciones: list, *, pendiente: object = None,
                      vigente: object = None) -> None:
    db.poner("select ticker, acciones, fecha, tipo from liga.compras", posiciones)
    db.poner("select ticker, tipo, acciones, fecha from liga.compras", [])
    db.poner("select ticker, sum(acciones) as acciones from liga.compras", posiciones)
    db.poner("select posiciones from liga.carteras_versiones", vigente)
    db.poner("and vigente_desde = :objetivo", pendiente)
    db.poner("insert into liga.carteras_versiones", [])
    db.poner("update liga.carteras_versiones", [])
    db.poner("pg_advisory_xact_lock", [])


def _cartera_propia(db: _Db, *, estrategia_id: str | None = None) -> None:
    db.poner("from liga.carteras_propias where id = cast(:id as uuid)",
             [_fila(id=CARTERA, nombre="Mi cartera", estrategia_id=estrategia_id)])


def _importacion(monkeypatch):  # noqa: ANN001, ANN202
    import app.liga as liga_pkg

    try:
        from app.liga import importacion as mod
    except ImportError:
        mod = types.ModuleType("app.liga.importacion")
        mod.MAX_BYTES = 2_000_000
        monkeypatch.setitem(sys.modules, "app.liga.importacion", mod)
        monkeypatch.setattr(liga_pkg, "importacion", mod, raising=False)
    return mod


def test_crea_cartera_sin_version_vacia(cliente) -> None:  # noqa: ANN001
    c, db = cliente
    db.poner("select count(*) from liga.carteras_propias", 0)
    db.poner("insert into liga.carteras_propias", _fila(id=CARTERA))

    respuesta = c.post("/liga/yo/seguimiento/carteras", json={"nombre": "  Mi cartera  "})
    assert respuesta.status_code == 201
    assert respuesta.json() == {"id": CARTERA}
    insert = next(p for s, p in db.llamadas if "insert into liga.carteras_propias" in s)
    assert insert["nombre"] == "Mi cartera"
    assert insert["e"] is None
    # Sin fila vacia: tapaba la primera compra real con la misma vigente_desde.
    assert not any("insert into liga.carteras_versiones" in s for s, _ in db.llamadas)


def test_resumen_forma_con_vivo_una_llamada(cliente, monkeypatch) -> None:  # noqa: ANN001
    c, db = cliente
    db.poner("from liga.carteras_propias where usuario_id", [
        _fila(id=CARTERA, nombre="Mi cartera", estrategia_id=None)])
    db.poner("from liga.compras p join liga.carteras_propias c", [
        _fila(cartera_id=CARTERA, ticker="NVDA", acciones=Decimal("10"), fecha=date(2026, 12, 15))])
    db.poner("from liga.listas_seguimiento where usuario_id", [
        _fila(id=LISTA, nombre="Tech")])
    db.poner("from liga.listas_items i join liga.listas_seguimiento l", [
        _fila(lista_id=LISTA, ticker="NVDA"), _fila(lista_id=LISTA, ticker="AAPL")])
    db.poner("select distinct on (cartera_id)", [
        _fila(cartera_id=CARTERA, vigente_desde=date(2026, 12, 15),
              posiciones=[{"ticker": "NVDA", "acciones": "10"}])])
    llamadas_vivo = []

    def en_cache(tickers):  # noqa: ANN001, ANN202
        llamadas_vivo.append(list(tickers))
        d17, d18 = date(2026, 12, 17), date(2026, 12, 18)
        return {"NVDA": [precios.Cierre(d17, 100.2469), precios.Cierre(d18, 101.5)],
                "AAPL": [precios.Cierre(d17, 202.0202), precios.Cierre(d18, 200.0)],
                "SPY": [precios.Cierre(d17, 100.0), precios.Cierre(d18, 100.0)]}

    monkeypatch.setattr(diario, "cotizaciones_en_cache", en_cache)
    monkeypatch.setattr(diario, "lanzar_cotizaciones", lambda tickers: None)
    llamadas_cierres = []

    def cierres_falsos(tickers, desde, hasta):  # noqa: ANN001, ANN202
        llamadas_cierres.append((list(tickers), desde, hasta))
        return {}

    monkeypatch.setattr(rs, "_leer_cierres", cierres_falsos)
    monkeypatch.setattr(rs, "_calcular_series_para",
                        lambda *a, **k: ({"c": ["0.0000", "5.0000"],
                                          "s": ["0.0000", "2.5000"], "e": []}, [], []))
    respuesta = c.get("/liga/yo/seguimiento")
    assert respuesta.status_code == 200
    datos = respuesta.json()
    assert datos == {
        "carteras": [{"id": CARTERA, "nombre": "Mi cartera", "estrategia_id": None,
                      "empresas": 1, "valor": "1015", "dif": "2.5000",
                      "rentabilidad": "5.0000", "dia_pct": "1.2500",
                      "dia_fecha": "2026-12-18", "dia_usd": "12.53",
                      "contra_estrategia": False,
                      "posiciones": [{"ticker": "NVDA", "nombre": None,
                                       "precio": "101.5", "hoy_pct": "1.2500"}]}],
        "listas": [{"id": LISTA, "nombre": "Tech", "empresas": 2, "items": ["NVDA", "AAPL"],
                    "precios": [
                        {"ticker": "NVDA", "nombre": None, "precio": "101.5",
                         "hoy_pct": "1.2500"},
                        {"ticker": "AAPL", "nombre": None, "precio": "200",
                         "hoy_pct": "-1.0000"},
                    ]}],
        "hora_consulta": "10:00",
        "cotizaciones_pendientes": False,
    }
    assert re.fullmatch(r"([01]\d|2[0-3]):[0-5]\d", datos["hora_consulta"])
    assert llamadas_vivo == [["AAPL", "NVDA", "SPY"]]
    # Una sola precarga de cierres (cartera + SPY); F2 ya no lee versiones para la curva.
    assert llamadas_cierres == [(["NVDA", "SPY"], date(2026, 12, 15), date(2026, 12, 18))]
    assert sum("distinct on (cartera_id)" in s for s, _ in db.llamadas) == 0


def test_resumen_cae_a_cierres_sin_vivo(
        cliente, monkeypatch) -> None:  # noqa: ANN001
    c, db = cliente
    db.poner("from liga.carteras_propias where usuario_id", [
        _fila(id=CARTERA, nombre="Mi cartera", estrategia_id=None)])
    db.poner("from liga.compras p join liga.carteras_propias c", [
        _fila(cartera_id=CARTERA, ticker="NVDA", acciones=Decimal("10"), fecha=date(2026, 12, 15))])
    db.poner("from liga.listas_seguimiento where usuario_id", [])
    db.poner("select distinct on (cartera_id)", [
        _fila(cartera_id=CARTERA, vigente_desde=date(2026, 12, 15),
              posiciones=[{"ticker": "NVDA", "acciones": "10"}])])
    monkeypatch.setattr(diario, "vivo_tickers", lambda tickers: {})
    llamadas_cierres = []

    def cierres(tickers, desde, hasta):  # noqa: ANN001, ANN202
        llamadas_cierres.append(tickers)
        return {"NVDA": [
            precios.Cierre(date(2026, 12, 17), 90),
            precios.Cierre(date(2026, 12, 18), 100),
        ]}

    monkeypatch.setattr(rs, "_leer_cierres", cierres)
    monkeypatch.setattr(rs, "_series_para",
                        lambda *a: {"c": ["5.0000"], "s": ["2.5000"], "e": []})
    respuesta = c.get("/liga/yo/seguimiento")
    assert respuesta.status_code == 200
    datos = respuesta.json()
    assert datos["carteras"][0]["valor"] == "1000"
    assert datos["hora_consulta"] == "10:00"
    assert re.fullmatch(r"([01]\d|2[0-3]):[0-5]\d", datos["hora_consulta"])
    # Una lectura para el precio vivo y una sola precarga para todas las series.
    assert llamadas_cierres == [["NVDA", "SPY"], ["NVDA", "SPY"]]
    filas, hora = rs._filas_vivas(None, ["NVDA"])
    assert filas["NVDA"]["precio"] == Decimal("100")
    assert filas["NVDA"]["hoy_pct"] == Decimal("11.1111")
    assert hora == "10:00"


def test_filas_vivas_sin_tickers_devuelve_hora_none() -> None:
    assert rs._filas_vivas(None, []) == ({}, None)


def test_nombre_vacio_422_traducido_sin_tocar_base(cliente) -> None:  # noqa: ANN001
    c, db = cliente
    respuesta = c.post("/liga/yo/seguimiento/carteras", json={"nombre": "   "})
    assert respuesta.status_code == 422
    assert respuesta.json()["detail"] == "Escribe un nombre para guardar."
    assert not db.llamadas


def test_limite_de_carteras_422(cliente) -> None:  # noqa: ANN001
    c, db = cliente
    db.poner("select count(*) from liga.carteras_propias", 3)
    respuesta = c.post("/liga/yo/seguimiento/carteras", json={"nombre": "Otra"})
    assert respuesta.status_code == 422
    assert respuesta.json()["detail"] == "Has alcanzado el límite de elementos de seguimiento."
    assert not any("insert into liga.carteras_propias" in s for s, _ in db.llamadas)


def test_compra_cuenta_bajo_candado(cliente) -> None:  # noqa: ANN001
    c, db = cliente
    _cartera_propia(db)
    db.poner("select count(*) from liga.compras", 0)
    db.poner("insert into liga.compras", _fila(id=COMPRA))
    _reglas_pendiente(db, [_fila(ticker="NVDA", acciones=Decimal("10"), fecha=date(2026, 12, 15))])

    respuesta = c.post(f"/liga/yo/seguimiento/carteras/{CARTERA}/compras", json={
        "ticker": "NVDA", "acciones": "10", "precio": "100", "fecha": "2026-12-15"})
    assert respuesta.status_code == 201
    sqls = [s for s, _ in db.llamadas]
    candado = next(i for i, s in enumerate(sqls) if "pg_advisory_xact_lock" in s)
    cuenta = next(i for i, s in enumerate(sqls) if "select count(*) from liga.compras" in s)
    assert candado < cuenta


def test_importar_lee_hashes_y_cupo_bajo_candado(cliente, monkeypatch) -> None:  # noqa: ANN001
    c, db = cliente
    mod = _importacion(monkeypatch)
    monkeypatch.setattr(mod, "huella_fila",
                        lambda ticker, acciones, precio, fecha:
                        f"{ticker}|{acciones}|{precio}|{fecha}")
    _cartera_propia(db)
    db.poner("select p.hash_fila from liga.compras p", [])
    db.poner("select count(*) from liga.compras", 0)
    db.poner("insert into liga.compras", [])
    _reglas_pendiente(db, [_fila(ticker="NVDA", acciones=Decimal("10"), fecha=date(2026, 12, 15))])

    respuesta = c.post("/liga/yo/seguimiento/importar", json={
        "nombre": "X", "cartera_id": CARTERA,
        "filas": [{"fila": 1, "ticker": "NVDA", "acciones": "10", "precio": "100",
                   "fecha": "2026-12-15"}],
    })
    assert respuesta.status_code == 200, respuesta.text
    sqls = [s for s, _ in db.llamadas]
    candado = next(i for i, s in enumerate(sqls) if "pg_advisory_xact_lock" in s)
    hashes = next(i for i, s in enumerate(sqls) if "p.hash_fila" in s)
    cupo = next(i for i, s in enumerate(sqls) if "select count(*) from liga.compras" in s)
    assert candado < hashes
    assert candado < cupo


def test_compra_valida_y_pendiente(cliente) -> None:  # noqa: ANN001
    c, db = cliente
    _cartera_propia(db)
    db.poner("select count(*) from liga.compras", 0)
    db.poner("insert into liga.compras", _fila(id=COMPRA))
    _reglas_pendiente(db, [_fila(ticker="NVDA", acciones=Decimal("10"), fecha=date(2026, 12, 15))])

    respuesta = c.post(f"/liga/yo/seguimiento/carteras/{CARTERA}/compras", json={
        "ticker": " nvda ", "acciones": "10", "precio": "100.5", "fecha": "2026-12-15"})
    assert respuesta.status_code == 201
    assert respuesta.json() == {"id": COMPRA}
    insert = next(p for s, p in db.llamadas if "insert into liga.compras" in s)
    assert insert["ticker"] == "NVDA"
    assert insert["acciones"] == Decimal("10")
    assert insert["precio"] == Decimal("100.5")
    assert insert["fecha"] == date(2026, 12, 15)
    versiones = [p for s, p in db.llamadas if "insert into liga.carteras_versiones" in s]
    assert len(versiones) == 1
    assert versiones[0]["fecha"] == date(2026, 12, 21)
    # Lotes crudos: el split se aplica al leer la curva, no al guardar.
    assert versiones[0]["pos"] == (
        '[{"acciones":"10","lotes":[{"acciones":"10","fecha":"2026-12-15"}],'
        '"ticker":"NVDA"}]')


@pytest.mark.parametrize(("cuerpo", "detalle"), [
    ({"ticker": "ZZZZ", "acciones": "1", "precio": "1", "fecha": "2026-12-15"},
     "Esa empresa no está en el catálogo."),
    ({"ticker": "NVDA", "acciones": "0", "precio": "1", "fecha": "2026-12-15"},
     "Las acciones y el precio tienen que ser mayores que cero."),
    ({"ticker": "NVDA", "acciones": "1", "precio": "-2", "fecha": "2026-12-15"},
     "Las acciones y el precio tienen que ser mayores que cero."),
    ({"ticker": "NVDA", "acciones": "1", "precio": "1", "fecha": "2026-12-19"},
     "Elige un día de lunes a viernes, desde 1970 y que no sea futuro."),
])
def test_compra_validaciones_422(cliente, cuerpo, detalle) -> None:  # noqa: ANN001
    c, db = cliente
    _cartera_propia(db)
    respuesta = c.post(f"/liga/yo/seguimiento/carteras/{CARTERA}/compras", json=cuerpo)
    assert respuesta.status_code == 422
    assert respuesta.json()["detail"] == detalle
    assert not any("insert into liga.compras" in s for s, _ in db.llamadas)


def test_detalle_precio_medio_y_porcentajes(cliente, monkeypatch) -> None:  # noqa: ANN001
    c, db = cliente
    _cartera_propia(db)
    db.poner("from liga.compras where cartera_id", [
        _fila(id="c1", ticker="NVDA", acciones=Decimal("5"), precio=Decimal("100"),
              fecha=date(2026, 12, 1), origen="manual"),
        _fila(id="c2", ticker="NVDA", acciones=Decimal("15"), precio=Decimal("120"),
              fecha=date(2026, 12, 2), origen="manual"),
    ])
    db.poner("select vigente_desde, posiciones from liga.carteras_versiones", [
        _fila(vigente_desde=date(2026, 12, 15),
              posiciones=[{"ticker": "NVDA", "acciones": "20"}])])
    monkeypatch.setattr(rs, "_filas_vivas", lambda db_, tickers: (
        {"NVDA": {"precio": Decimal("126.5"), "hoy_pct": Decimal("2.1")}}, "11:30"))
    monkeypatch.setattr(rs, "_calcular_series_para", lambda *a, **k: (
        {"c": ["1.0000"], "s": ["0.5000"], "e": []}, [], []))

    respuesta = c.get(f"/liga/yo/seguimiento/carteras/{CARTERA}")
    assert respuesta.status_code == 200
    datos = respuesta.json()
    assert datos["valor"] == "2530"
    assert datos["hora_consulta"] == "11:30"
    posicion = datos["posiciones"][0]
    assert posicion["ticker"] == "NVDA"
    assert posicion["acciones"] == "20"
    assert posicion["precio_medio"] == "115"
    assert posicion["valor"] == "2530"
    assert posicion["hoy_pct"] == "2.1000"
    assert posicion["total_pct"] == "10.0000"
    assert posicion["precio"] == "126.5"
    assert posicion["peso"] == "100.0000"
    assert [compra["id"] for compra in posicion["compras"]] == ["c1", "c2"]
    assert datos["serie"] == {"c": ["1.0000"], "s": ["0.5000"], "e": [],
                              "excluidas": [], "d": [], "t": [], "inicio": None,
                              "ganancia": None}


def test_editar_compra_recalcula_y_actualiza_pendiente(cliente) -> None:  # noqa: ANN001
    c, db = cliente
    _cartera_propia(db)
    db.poner("where id = cast(:m as uuid)", _fila(
        id=COMPRA, ticker="NVDA", tipo="compra", acciones=Decimal("20"),
        precio=Decimal("126.5"), fecha=date(2026, 12, 15)))
    db.poner("and ticker = :ticker", [_fila(
        id=COMPRA, ticker="NVDA", tipo="compra", acciones=Decimal("20"),
        precio=Decimal("126.5"), fecha=date(2026, 12, 15))])
    db.poner("update liga.compras set", _fila(id=COMPRA))
    _reglas_pendiente(db, [_fila(ticker="NVDA", acciones=Decimal("20"), fecha=date(2026, 12, 15))],
                      pendiente=_fila(posiciones=[{"ticker": "NVDA", "acciones": "5"}]))

    respuesta = c.patch(f"/liga/yo/seguimiento/carteras/{CARTERA}/compras/{COMPRA}",
                        json={"precio": "130"})
    assert respuesta.status_code == 200
    assert respuesta.json() == {"ok": True}
    update = next(p for s, p in db.llamadas if "update liga.compras set" in s)
    assert update["precio"] == Decimal("130")
    assert "precio = :precio" in next(s for s, _ in db.llamadas if "update liga.compras set" in s)
    # B1: authenticated no tiene UPDATE en carteras_versiones; siempre se inserta.
    assert not any("update liga.carteras_versiones" in s for s, _ in db.llamadas)
    versiones = [p for s, p in db.llamadas if "insert into liga.carteras_versiones" in s]
    assert len(versiones) == 1
    assert '"acciones":"20"' in versiones[0]["pos"]


def test_borrar_compra_y_compra_ajena_404(cliente) -> None:  # noqa: ANN001
    c, db = cliente
    _cartera_propia(db)
    db.poner("where id = cast(:m as uuid)", _fila(
        id=COMPRA, ticker="NVDA", tipo="compra", acciones=Decimal("5"),
        precio=Decimal("100"), fecha=date(2026, 12, 15)))
    db.poner("and ticker = :ticker", [_fila(
        id=COMPRA, ticker="NVDA", tipo="compra", acciones=Decimal("5"),
        precio=Decimal("100"), fecha=date(2026, 12, 15))])
    db.poner("delete from liga.compras", _fila(id=COMPRA))
    _reglas_pendiente(db, [_fila(ticker="NVDA", acciones=Decimal("5"), fecha=date(2026, 12, 15))])
    respuesta = c.delete(f"/liga/yo/seguimiento/carteras/{CARTERA}/compras/{COMPRA}")
    assert respuesta.status_code == 200
    assert respuesta.json() == {"ok": True}
    assert any("delete from liga.compras" in s for s, _ in db.llamadas)

    db2 = _Db()
    _cartera_propia(db2)
    db2.poner("where id = cast(:m as uuid)", [])
    db2.poner("update liga.compras set", [])
    app = FastAPI()
    app.include_router(rutas.router)
    app.dependency_overrides[require_usuario] = lambda: Identidad(UID, "aal1", {})
    app.dependency_overrides[db_usuario] = lambda: db2
    with TestClient(app) as otro:
        ajeno = otro.patch(f"/liga/yo/seguimiento/carteras/{CARTERA}/compras/{COMPRA}",
                           json={"precio": "99"})
    assert ajeno.status_code == 404
    assert not any("carteras_versiones" in s for s, _ in db2.llamadas)


def test_listas_crear_item_duplicado_y_borrar(cliente) -> None:  # noqa: ANN001
    c, db = cliente
    db.poner("select count(*) from liga.listas_seguimiento", 0)
    db.poner("insert into liga.listas_seguimiento", _fila(id=LISTA))
    creada = c.post("/liga/yo/seguimiento/listas", json={"nombre": "Tech"})
    assert creada.status_code == 201
    assert creada.json() == {"id": LISTA}

    db.poner("from liga.listas_seguimiento where id = cast(:id as uuid)",
             [_fila(id=LISTA, nombre="Tech")])
    db.poner("from liga.listas_items where lista_id = cast(:id as uuid) and ticker",
             [])
    db.poner("select count(*) from liga.listas_items", 0)
    db.poner("insert into liga.listas_items", [])
    anadida = c.post(f"/liga/yo/seguimiento/listas/{LISTA}/items", json={"ticker": "nvda"})
    assert anadida.status_code == 201
    assert anadida.json() == {"ok": True}
    insert = next(p for s, p in db.llamadas if "insert into liga.listas_items" in s)
    assert insert["ticker"] == "NVDA"

    db.poner("from liga.listas_items where lista_id = cast(:id as uuid) and ticker",
             _fila(id="item-1"))
    duplicada = c.post(f"/liga/yo/seguimiento/listas/{LISTA}/items", json={"ticker": "NVDA"})
    assert duplicada.status_code == 422
    assert duplicada.json()["detail"] == "Esa empresa ya está en la lista."

    db.poner("delete from liga.listas_items", _fila(id="item-1"))
    borrada = c.delete(f"/liga/yo/seguimiento/listas/{LISTA}/items/NVDA")
    assert borrada.status_code == 200
    assert borrada.json() == {"ok": True}


def test_previsualizar_pasa_el_dict_y_limita_tamano(cliente, monkeypatch) -> None:  # noqa: ANN001
    c, db = cliente
    mod = _importacion(monkeypatch)
    capturado = {}

    def previsualizar(nombre, contenido, validos, nombres=None, **k):  # noqa: ANN001, ANN202
        capturado.update(nombre=nombre, contenido=contenido, validos=validos, nombres=nombres)
        return {"separador": ";", "codificacion": "utf-8-sig", "filas_ok": [],
                "filas_error": [], "duplicadas": [], "error": "cabecera"}

    monkeypatch.setattr(mod, "previsualizar", previsualizar)
    monkeypatch.setattr(rs, "_cargar_snapshot_importacion",
                        lambda: ({"NVDA", "AAPL", "MSFT", "SPY"}, {}))
    monkeypatch.setattr(mod, "MAX_BYTES", 1000, raising=False)
    respuesta = c.post("/liga/yo/seguimiento/importar/previsualizar",
                       files={"fichero": ("ops.csv", b"empresa;acciones\nNVDA;1\n", "text/csv")})
    assert respuesta.status_code == 200
    assert respuesta.json()["error"] == "cabecera"
    assert capturado["nombre"] == "ops.csv"
    assert capturado["contenido"] == b"empresa;acciones\nNVDA;1\n"
    assert capturado["validos"] == {"NVDA", "AAPL", "MSFT", "SPY"}

    monkeypatch.setattr(mod, "MAX_BYTES", 5, raising=False)
    grande = c.post("/liga/yo/seguimiento/importar/previsualizar",
                    files={"fichero": ("ops.csv", b"123456", "text/csv")})
    assert grande.status_code == 422
    assert grande.json()["detail"] == "El fichero supera el máximo de 2 MB."


def test_importar_crea_cartera_y_rechaza_duplicadas(cliente, monkeypatch) -> None:  # noqa: ANN001
    c, db = cliente
    mod = _importacion(monkeypatch)

    def huella(ticker, acciones, precio, fecha):  # noqa: ANN001, ANN202
        return f"{ticker}|{acciones}|{precio}|{fecha}"

    monkeypatch.setattr(mod, "huella_fila", huella)
    db.poner("select p.hash_fila from liga.compras p",
             [_fila(hash_fila="NVDA|10|100|2026-12-15")])
    db.poner("select count(*) from liga.carteras_propias", 0)
    db.poner("insert into liga.carteras_propias", _fila(id=CARTERA))
    db.poner("insert into liga.compras", [])
    _reglas_pendiente(db, [_fila(ticker="AAPL", acciones=Decimal("5"), fecha=date(2026, 12, 15))])

    respuesta = c.post("/liga/yo/seguimiento/importar", json={
        "nombre": "Importada",
        "filas": [
            {"fila": 2, "ticker": "NVDA", "acciones": "10", "precio": "100",
             "fecha": "2026-12-15"},
            {"fila": 3, "ticker": "AAPL", "acciones": "5", "precio": "200",
             "fecha": "2026-12-16"},
            {"fila": 4, "ticker": "ZZZZ", "acciones": "2", "precio": "300",
             "fecha": "2026-12-16"},
            {"fila": 5, "ticker": "AAPL", "acciones": "5", "precio": "200",
             "fecha": "2026-12-16"},
        ],
    })
    assert respuesta.status_code == 200
    # B15: la segunda AAPL identica es una compra real y entra tambien.
    assert respuesta.json() == {
        "cartera_id": CARTERA,
        "importadas": 2,
        "omitidas": [],
        "rechazadas": [
            {"fila": 2, "motivo": "duplicada", "contenido": "NVDA · 10 · 100 · 2026-12-15"},
            {"fila": 4, "motivo": "ticker_desconocido", "contenido": "ZZZZ · 2 · 300 · 2026-12-16"},
        ],
    }
    assert db.commits == 1
    insert_cartera = next(p for s, p in db.llamadas if "insert into liga.carteras_propias" in s)
    assert insert_cartera["nombre"] == "Importada"
    compras = next(p for s, p in db.llamadas
                   if "insert into liga.compras" in s and "values (cast(:c as uuid), :ticker," in s)
    assert isinstance(compras, list) and len(compras) == 2
    assert compras[0]["ticker"] == "AAPL"
    assert compras[0]["huella"] == "AAPL|5|200|2026-12-16"
    versiones = [p for s, p in db.llamadas if "insert into liga.carteras_versiones" in s]
    assert len(versiones) == 1
    assert versiones[0]["pos"] == (
        '[{"acciones":"5","lotes":[{"acciones":"5","fecha":"2026-12-15"}],'
        '"ticker":"AAPL"}]')


def test_importar_en_cartera_existente_f5(cliente, monkeypatch) -> None:  # noqa: ANN001
    c, db = cliente
    mod = _importacion(monkeypatch)
    monkeypatch.setattr(mod, "huella_fila",
                        lambda ticker, acciones, precio, fecha:
                        f"{ticker}|{acciones}|{precio}|{fecha}")
    _cartera_propia(db)
    db.poner("select p.hash_fila from liga.compras p", [])
    db.poner("select count(*) from liga.compras", 998)
    db.poner("insert into liga.compras", [])
    _reglas_pendiente(db, [_fila(ticker="NVDA", acciones=Decimal("10"), fecha=date(2026, 12, 15))])

    respuesta = c.post("/liga/yo/seguimiento/importar", json={
        "nombre": "Ignorado",
        "cartera_id": CARTERA,
        "filas": [
            {"fila": 1, "ticker": "NVDA", "acciones": "10", "precio": "100",
             "fecha": "2026-12-15"},
            {"fila": 2, "ticker": "AAPL", "acciones": "5", "precio": "200",
             "fecha": "2026-12-16"},
            {"fila": 3, "ticker": "MSFT", "acciones": "1", "precio": "50",
             "fecha": "2026-12-16"},
        ],
    })
    assert respuesta.status_code == 200
    datos = respuesta.json()
    assert datos["cartera_id"] == CARTERA
    assert datos["importadas"] == 2
    assert datos["rechazadas"] == [
        {"fila": 3, "motivo": "limite", "contenido": "MSFT · 1 · 50 · 2026-12-16"}]
    assert not any("insert into liga.carteras_propias" in s for s, _ in db.llamadas)
    compras = next(p for s, p in db.llamadas if "insert into liga.compras" in s)
    assert all(fila["c"] == CARTERA for fila in compras)


def test_detalle_curva_desde_la_primera_compra(cliente, monkeypatch) -> None:  # noqa: ANN001
    c, db = cliente
    _cartera_propia(db)
    db.poner("from liga.compras where cartera_id", [
        _fila(id="c1", ticker="NVDA", acciones=Decimal("10"), precio=Decimal("100"),
              fecha=date(2026, 12, 15), origen="manual")])
    db.poner("select vigente_desde, posiciones from liga.carteras_versiones", [])
    monkeypatch.setattr(rs, "_splits_por_ticker", lambda *a: {})
    monkeypatch.setattr(rs.diario, "vivo_tickers", lambda tickers: {})
    monkeypatch.setattr(rs, "_leer_cierres",
                        lambda tickers, desde, hasta: {
                            t: [precios.Cierre(date(2026, 12, 17), 100.0)] for t in tickers})
    monkeypatch.setattr(rs, "_nombres_empresas", lambda tickers: {})
    respuesta = c.get(f"/liga/yo/seguimiento/carteras/{CARTERA}")
    assert respuesta.status_code == 200
    # F2: la curva nace en la primera compra (15-dic), no en la version del lunes.
    assert respuesta.json()["serie"]["inicio"] == "2026-12-17"


def test_p7_redondeo_al_enviar() -> None:
    assert rs._fmt(Decimal("1414.40002441406250000000")) == "1414.400024"
    assert rs._fmt_importe(Decimal("1015.005")) == "1015.01"
    assert rs._fmt_precio(Decimal("101.50006")) == "101.5001"
    assert rs._fmt(Decimal("0.0004")) == "0.0004"


def test_importar_cero_validas_no_crea_cartera(cliente) -> None:  # noqa: ANN001
    c, db = cliente
    respuesta = c.post("/liga/yo/seguimiento/importar", json={
        "nombre": "Importada",
        "filas": [{"fila": 1, "ticker": "ZZZZ", "acciones": "1", "precio": "2",
                   "fecha": "2026-12-15"}],
    })
    assert respuesta.status_code == 200
    assert respuesta.json() == {
        "cartera_id": None,
        "importadas": 0,
        "omitidas": [],
        "rechazadas": [{"fila": 1, "motivo": "ticker_desconocido",
                        "contenido": "ZZZZ · 1 · 2 · 2026-12-15"}],
    }
    assert not db.llamadas
    assert db.commits == 0


def test_serie_alineada_y_semana_cartera_joven(cliente, monkeypatch) -> None:  # noqa: ANN001
    c, db = cliente
    monkeypatch.setattr(rs, "_filas_vivas", lambda db_, tickers: ({}, None))
    _cartera_propia(db, estrategia_id=ESTRATEGIA)
    # La estrategia es suya: la visibilidad real da "directo" (antes salía del fallo sin regla).
    db.poner("from liga.estrategias e where e.id",
             [_fila(dueno=UID, tipo="usuario", visibilidad="privada")])
    db.poner("select liga.es_pro()", [False])
    db.poner("from liga.compras where cartera_id", [
        _fila(id="c1", ticker="NVDA", acciones=Decimal("10"), precio=Decimal("100"),
              fecha=date(2026, 12, 10), origen="manual")])
    dias = [date(2026, 12, 10 + i) for i in range(7)]
    monkeypatch.setattr(rs, "_serie_cartera", lambda *a: (
        dias, [Decimal(i) for i in range(7)], []))
    monkeypatch.setattr(rs, "_serie_referencia", lambda *a: (
        [Decimal(i) / Decimal(2) for i in range(7)], [Decimal(i) * Decimal(2) for i in range(7)]))

    total = c.get(f"/liga/yo/seguimiento/carteras/{CARTERA}/serie?per=total")
    assert total.status_code == 200
    datos = total.json()
    assert datos["c"] == [f"{i}.0000" for i in range(7)]
    assert datos["s"] == [f"{i * 0.5:.4f}" for i in range(7)]
    assert datos["e"] == [f"{i * 2}.0000" for i in range(7)]
    assert datos["d"] == [d.isoformat() for d in dias]
    assert datos["inicio"] == dias[0].isoformat()

    semana = c.get(f"/liga/yo/seguimiento/carteras/{CARTERA}/serie?per=semana")
    assert semana.status_code == 200
    datos_semana = semana.json()
    # Cartera mas joven que una semana: la curva entera desde la primera compra.
    assert len(datos_semana["c"]) == 7
    assert datos_semana["c"][0] == "0.0000"
    assert datos_semana["c"][-1] == "6.0000"
    assert datos_semana["s"][-1] == "3.0000"
    assert datos_semana["e"][-1] == "12.0000"


def test_ventanas_semana_y_mes_por_calendario(cliente, monkeypatch) -> None:  # noqa: ANN001
    c, db = cliente
    monkeypatch.setattr(rs, "_filas_vivas", lambda db_, tickers: ({}, None))
    _cartera_propia(db, estrategia_id=None)
    db.poner("from liga.compras where cartera_id", [
        _fila(id="c1", ticker="NVDA", acciones=Decimal("10"), precio=Decimal("100"),
              fecha=date(2025, 11, 20), origen="manual")])
    dias = [date(2025, 11, 20) + timedelta(days=i) for i in range(35)]
    monkeypatch.setattr(rs, "_serie_cartera", lambda *a: (
        dias, [Decimal(i) for i in range(35)], []))
    monkeypatch.setattr(rs, "_serie_referencia", lambda *a: (
        [Decimal(i) / Decimal(2) for i in range(35)], []))

    mes = c.get(f"/liga/yo/seguimiento/carteras/{CARTERA}/serie?per=mes").json()
    # Ultima sesion 24-dic: la base del mes es el cierre del 24-nov, rebasado a cero.
    assert mes["d"][0] == "2025-11-24"
    assert mes["c"][0] == "0.0000"
    esperado = ((Decimal(1) + Decimal(34) / 100) / (Decimal(1) + Decimal(4) / 100)
                - Decimal(1)) * Decimal(100)
    assert Decimal(mes["c"][-1]) == esperado.quantize(Decimal("0.0001"))
    assert mes["s"][0] == "0.0000"

    semana = c.get(f"/liga/yo/seguimiento/carteras/{CARTERA}/serie?per=semana").json()
    assert semana["d"][0] == "2025-12-17"
    assert semana["c"][0] == "0.0000"
    assert len(semana["c"]) == 8


def test_objetivo_ventana_fechas_limite() -> None:
    assert rs._objetivo_ventana(date(2025, 12, 24), "semana") == date(2025, 12, 17)
    assert rs._objetivo_ventana(date(2025, 12, 24), "mes") == date(2025, 11, 24)
    assert rs._objetivo_ventana(date(2025, 3, 31), "mes") == date(2025, 2, 28)
    assert rs._objetivo_ventana(date(2024, 2, 29), "ano") == date(2023, 2, 28)


def test_serie_sin_estrategia_devuelve_e_vacio(cliente, monkeypatch) -> None:  # noqa: ANN001
    c, db = cliente
    monkeypatch.setattr(rs, "_filas_vivas", lambda db_, tickers: ({}, None))
    monkeypatch.setattr(rs, "_leer_cierres", lambda *a: {})
    _cartera_propia(db, estrategia_id=None)
    db.poner("from liga.compras where cartera_id", [
        _fila(id="c1", ticker="NVDA", acciones=Decimal("10"), precio=Decimal("100"),
              fecha=date(2026, 12, 10), origen="manual")])
    dias = [date(2026, 12, 10), date(2026, 12, 11)]
    monkeypatch.setattr(rs, "_serie_cartera", lambda *a: (dias, [Decimal(0), Decimal(1)], []))
    monkeypatch.setattr(rs, "_serie_referencia", lambda *a: (
        [Decimal(0), Decimal(2)], [Decimal(5), Decimal(6)]))

    respuesta = c.get(f"/liga/yo/seguimiento/carteras/{CARTERA}/serie")
    assert respuesta.status_code == 200
    assert respuesta.json() == {"c": ["0.0000", "1.0000"],
                                "s": ["0.0000", "2.0000"], "e": [], "excluidas": [],
                                "d": ["2026-12-10", "2026-12-11"], "t": [],
                                "inicio": "2026-12-10", "ganancia": None}


def test_b4_split_ajusta_acciones_y_precio_medio(cliente, monkeypatch) -> None:  # noqa: ANN001
    c, db = cliente
    _cartera_propia(db)
    db.poner("from liga.compras where cartera_id", [
        _fila(id="c1", ticker="NVDA", acciones=Decimal("10"), precio=Decimal("481.68"),
              fecha=date(2024, 1, 2), origen="manual"),
    ])
    db.poner("select vigente_desde, posiciones from liga.carteras_versiones", [
        _fila(vigente_desde=date(2026, 12, 15),
              posiciones=[{"ticker": "NVDA", "acciones": "100"}])])
    monkeypatch.setattr(rs, "_filas_vivas", lambda db_, tickers: (
        {"NVDA": {"precio": Decimal("180"), "hoy_pct": Decimal("0")}}, "11:30"))
    monkeypatch.setattr(rs, "_series_para", lambda *a, **k: {
        "c": [], "s": [], "e": [], "excluidas": []})
    monkeypatch.setattr(rs, "_splits_por_ticker", lambda tickers, desde: {
        "NVDA": [(date(2024, 6, 10), Decimal("10"))]})
    datos = c.get(f"/liga/yo/seguimiento/carteras/{CARTERA}").json()
    posicion = datos["posiciones"][0]
    assert posicion["acciones"] == "100"
    assert posicion["precio_medio"] == "48.168"
    assert posicion["valor"] == "18000"
    assert Decimal(posicion["total_pct"]) > Decimal("270")
    assert posicion["compras"][0]["acciones_ajustadas"] == "100"


def test_b22_ticker_sin_cierres_no_vacia_la_curva(monkeypatch) -> None:  # noqa: ANN001
    from app import precios as precios_mod

    def cierres(db_, tickers, desde, hasta):  # noqa: ANN001, ANN202
        return {
            "SPY": [precios_mod.Cierre(date(2026, 12, 10), 100),
                    precios_mod.Cierre(date(2026, 12, 11), 101)],
            "NVDA": [precios_mod.Cierre(date(2026, 12, 10), 100),
                     precios_mod.Cierre(date(2026, 12, 11), 110)],
            "LLY": [],
        }

    monkeypatch.setattr(rs, "_cierres", cierres)
    dias, valores, excluidas = rs._serie_cartera(
        None, date(2026, 12, 10),
        [{"ticker": "NVDA", "acciones": "10"}, {"ticker": "LLY", "acciones": "5"}],
        date(2026, 12, 11))
    assert dias and excluidas == ["LLY"]
    assert valores[-1] == Decimal("10.000000000000000000000000000")


def test_b25_b26_fecha_y_numero_absurdos_422(cliente) -> None:  # noqa: ANN001
    c, db = cliente
    _cartera_propia(db)
    for cuerpo in (
        {"ticker": "NVDA", "acciones": "10000000000000", "precio": "1", "fecha": "2026-12-15"},
        {"ticker": "NVDA", "acciones": "0.0000001", "precio": "1", "fecha": "2026-12-15"},
        {"ticker": "NVDA", "acciones": "1", "precio": "1", "fecha": "0001-01-01"},
        {"ticker": "NVDA", "acciones": "1", "precio": "1", "fecha": "2026-12-13"},
    ):
        respuesta = c.post(f"/liga/yo/seguimiento/carteras/{CARTERA}/compras", json=cuerpo)
        assert respuesta.status_code == 422, cuerpo
    assert not any("insert into liga.compras" in s for s, _ in db.llamadas)


def test_b27_crear_cartera_toma_candado_por_usuario(cliente) -> None:  # noqa: ANN001
    c, db = cliente
    db.poner("select count(*) from liga.carteras_propias", 0)
    db.poner("insert into liga.carteras_propias", _fila(id=CARTERA))
    db.poner("insert into liga.carteras_versiones", [])
    respuesta = c.post("/liga/yo/seguimiento/carteras", json={"nombre": "Una"})
    assert respuesta.status_code == 201
    assert any("pg_advisory_xact_lock" in s for s, _ in db.llamadas)


def test_b28_hoy_pct_nulo_si_el_cierre_no_es_de_hoy(monkeypatch) -> None:  # noqa: ANN001
    monkeypatch.setattr(diario, "vivo_tickers", lambda tickers: {
        "NVDA": {"precio": Decimal("100"), "hoy_pct": Decimal("5"),
                 "dia": date(2026, 12, 17)}})
    filas, _hora = rs._filas_vivas(None, ["NVDA"])
    assert filas["NVDA"]["precio"] == Decimal("100")
    assert filas["NVDA"]["hoy_pct"] is None


def test_b19_b21_resumen_incluye_precios_de_listas_y_sin_divisa(cliente, monkeypatch) -> None:  # noqa: ANN001
    c, db = cliente
    db.poner("from liga.carteras_propias where usuario_id", [
        _fila(id=CARTERA, nombre="Mi cartera", estrategia_id=None)])
    db.poner("from liga.compras p join liga.carteras_propias c", [
        _fila(cartera_id=CARTERA, ticker="NVDA", acciones=Decimal("10"), fecha=date(2026, 12, 15))])
    db.poner("from liga.listas_seguimiento where usuario_id", [
        _fila(id=LISTA, nombre="Tech")])
    db.poner("from liga.listas_items i join liga.listas_seguimiento l", [
        _fila(lista_id=LISTA, ticker="KO")])
    db.poner("select distinct on (cartera_id)", [
        _fila(cartera_id=CARTERA, vigente_desde=date(2026, 12, 15),
              posiciones=[{"ticker": "NVDA", "acciones": "10"}])])
    pedidos = []

    def en_cache(tickers):  # noqa: ANN001, ANN202
        pedidos.append(list(tickers))
        d17, d18 = date(2026, 12, 17), date(2026, 12, 18)
        return {"NVDA": [precios.Cierre(d17, 99.0099), precios.Cierre(d18, 100.0)],
                "KO": [precios.Cierre(d17, 61.2245), precios.Cierre(d18, 60.0)],
                "SPY": [precios.Cierre(d17, 100.0), precios.Cierre(d18, 100.0)]}

    monkeypatch.setattr(diario, "cotizaciones_en_cache", en_cache)
    monkeypatch.setattr(diario, "lanzar_cotizaciones", lambda tickers: None)
    monkeypatch.setattr(rs, "_series_para", lambda *a: {"c": [], "s": [], "e": [], "excluidas": []})
    monkeypatch.setattr(rs, "_leer_cierres", lambda *a: {})
    monkeypatch.setattr(rs, "_nombres_empresas",
                        lambda tickers: {"KO": "Coca-Cola", "NVDA": "Nvidia"})
    datos = c.get("/liga/yo/seguimiento").json()
    assert pedidos == [["KO", "NVDA", "SPY"]]
    assert datos["carteras"][0]["posiciones"] == [
        {"ticker": "NVDA", "nombre": "Nvidia", "precio": "100", "hoy_pct": "1.0000"}]
    lista = datos["listas"][0]
    assert lista["precios"] == [
        {"ticker": "KO", "nombre": "Coca-Cola", "precio": "60", "hoy_pct": "-2.0000"}]


def test_p3_previsualizar_es_sincrona_y_una_sola_exploracion(monkeypatch) -> None:  # noqa: ANN001
    import inspect
    import io

    from fastapi import UploadFile

    mod = _importacion(monkeypatch)
    capturado = {}

    def lenta(nombre, contenido, validos, nombres=None, **k):  # noqa: ANN001, ANN202
        capturado.update(validos=validos, nombres=nombres)
        return {"filas_ok": [], "filas_error": [], "duplicadas": [], "ya_importadas": [],
                "error": None}

    monkeypatch.setattr(mod, "previsualizar", lenta)
    exploraciones = []
    monkeypatch.setattr(
        rs, "_cargar_snapshot_importacion",
        lambda: exploraciones.append(1) or ({"NVDA"}, {}))
    # Sincrona: FastAPI la corre en el pool de hilos y la sesion de usuario ni se abre al parsear.
    assert not inspect.iscoroutinefunction(rs.previsualizar_importacion)
    fichero = UploadFile(filename="ops.xlsx", file=io.BytesIO(b"datos"))
    resultado = rs.previsualizar_importacion(
        fichero=fichero, cartera_id=None, ident=None, db=_Db())
    assert resultado["filas_ok"] == []
    assert exploraciones == [1]
    assert capturado["validos"] == {"NVDA"}


def test_b14_previsualizar_avisa_de_ya_importadas(cliente, monkeypatch) -> None:  # noqa: ANN001
    c, db = cliente
    mod = _importacion(monkeypatch)

    def previsualizar(nombre, contenido, validos, nombres=None, **k):  # noqa: ANN001, ANN202
        return {"separador": ",", "codificacion": "utf-8-sig",
                "filas_ok": [{"fila": 2, "ticker": "NVDA", "acciones": "10",
                              "precio": "100", "fecha": "2026-12-15"}],
                "filas_error": [], "duplicadas": [], "ya_importadas": [], "error": None}

    monkeypatch.setattr(mod, "previsualizar", previsualizar)
    monkeypatch.setattr(rs, "_cargar_snapshot_importacion",
                        lambda: ({"NVDA", "AAPL", "MSFT", "SPY"}, {}))
    monkeypatch.setattr(mod, "huella_fila", lambda *a: "huella-nvda")
    db.poner("select p.hash_fila from liga.compras p", [_fila(hash_fila="huella-nvda")])
    respuesta = c.post("/liga/yo/seguimiento/importar/previsualizar",
                       files={"fichero": ("ops.csv", b"a,b\n1,2\n", "text/csv")})
    assert respuesta.status_code == 200
    assert respuesta.json()["ya_importadas"] == [2]


def test_b20_b21_buscar_solo_ofrece_comprables(cliente, monkeypatch) -> None:  # noqa: ANN001
    c, _db = cliente

    def buscar(termino):  # noqa: ANN001, ANN202
        datos = {
            "spy": [{"ticker": "SPY", "nombre": "SPDR", "corto": "SPDR", "sector": None}],
            "coin": [{"ticker": "COIN", "nombre": "Coinbase", "corto": "Coinbase",
                      "sector": None}],
        }
        return datos.get(termino, [])

    monkeypatch.setattr(rs, "_buscar_en_snapshot", buscar)
    spy = c.get("/liga/yo/seguimiento/empresas/buscar?q=SPY")
    assert spy.status_code == 200
    assert [e["ticker"] for e in spy.json()] == ["SPY"]
    eur = c.get("/liga/yo/seguimiento/empresas/buscar?q=EURUSD")
    assert eur.json() == []


def test_f8_splits_se_descargan_en_una_sola_llamada(monkeypatch) -> None:  # noqa: ANN001
    import time as tiempo

    from app import precios as precios_mod

    llamadas: list[list[str]] = []

    def descargar(tickers, desde):  # noqa: ANN001, ANN202
        llamadas.append(list(tickers))
        return {t: [precios_mod.Cierre(date(2024, 6, 10), 100, split=10.0)] for t in tickers}

    sistema = SimpleNamespace(close=lambda: None)
    monkeypatch.setattr(rs, "fabrica_sistema", lambda: sistema)
    monkeypatch.setattr(rs, "_leer_cierres", lambda *a: {})
    monkeypatch.setattr(rs, "_SPLITS_DESCARGA_FONDO", True)
    monkeypatch.setattr(rs, "_CACHE_SPLITS", {})
    monkeypatch.setattr(rs, "_SPLITS_EN_VUELO", set())
    monkeypatch.setattr(precios_mod, "descargar", descargar)
    monkeypatch.setattr(precios_mod, "guardar", lambda *a: None)
    monkeypatch.setattr(rs, "precios", precios_mod)
    rs._splits_por_ticker(["NVDA", "KO", "AAPL"], date(2024, 1, 2))
    for _ in range(100):
        with rs._CANDADO_SPLITS:
            if not rs._SPLITS_EN_VUELO:
                break
        tiempo.sleep(0.02)
    assert llamadas == [["AAPL", "KO", "NVDA"]]


def test_cache_splits_recuerda_el_inicio_cubierto(monkeypatch) -> None:  # noqa: ANN001
    import time as tiempo

    monkeypatch.setattr(rs, "_SPLITS_DESCARGA_FONDO", False)
    monkeypatch.setattr(rs, "_CACHE_SPLITS", {
        "NVDA": (tiempo.monotonic() + 3600, date(2025, 1, 1),
                 [(date(2025, 6, 10), Decimal("10"))])})
    lecturas = []

    def leer(tickers, desde, hasta):  # noqa: ANN001, ANN202
        lecturas.append((list(tickers), desde))
        return {"NVDA": [precios.Cierre(date(2024, 1, 2), 100),
                         precios.Cierre(date(2024, 6, 10), 50, split=2.0),
                         precios.Cierre(date(2025, 6, 10), 100, split=10.0)]}

    monkeypatch.setattr(rs, "_leer_cierres", leer)
    # Una compra de 2024 no puede vivir de la cache que solo cubre desde 2025.
    eventos = rs._splits_por_ticker(["NVDA"], date(2024, 1, 2))["NVDA"]
    # Se lee con margen atras para que serie[0] <= desde pruebe cobertura de verdad.
    assert lecturas == [(["NVDA"], date(2023, 12, 18))]
    assert eventos == [(date(2024, 6, 10), Decimal("2.0")),
                       (date(2025, 6, 10), Decimal("10.0"))]
    # Y con la cobertura ya en cache, la BD ni se toca.
    lecturas.clear()
    eventos2 = rs._splits_por_ticker(["NVDA"], date(2024, 6, 1))["NVDA"]
    assert lecturas == []
    assert eventos2 == eventos


def test_version_guarda_lotes_crudos_y_ajusta_al_leer(monkeypatch) -> None:  # noqa: ANN001
    monkeypatch.setattr(rs, "_splits_por_ticker", lambda tickers, desde: {
        "NVDA": [(date(2024, 6, 10), Decimal("10"))]})
    posiciones = [{"ticker": "NVDA", "acciones": Decimal("10"),
                   "lotes": [{"acciones": "10", "fecha": "2024-01-02"}]}]
    ajustadas = rs._ajustar_posiciones_version(posiciones, date(2026, 12, 21))
    assert ajustadas[0]["acciones"] == Decimal("100")


def test_insertar_version_usa_clock_timestamp(cliente) -> None:  # noqa: ANN001
    _c, db = cliente
    db.poner("insert into liga.carteras_versiones", [])
    rs._insertar_version(db, CARTERA, date(2026, 12, 21), [])
    assert any("clock_timestamp()" in s for s, _p in db.llamadas)


def test_ajustadas_por_lote_antes_y_despues_del_split(cliente, monkeypatch) -> None:  # noqa: ANN001
    c, db = cliente
    _cartera_propia(db)
    db.poner("from liga.compras where cartera_id", [
        _fila(id="pre", ticker="NVDA", acciones=Decimal("10"), precio=Decimal("480"),
              fecha=date(2024, 1, 2), origen="manual"),
        _fila(id="post", ticker="NVDA", acciones=Decimal("10"), precio=Decimal("180"),
              fecha=date(2026, 12, 1), origen="manual"),
    ])
    db.poner("select vigente_desde, posiciones from liga.carteras_versiones", [
        _fila(vigente_desde=date(2026, 12, 15),
              posiciones=[{"ticker": "NVDA", "acciones": "110"}])])
    monkeypatch.setattr(rs, "_filas_vivas", lambda db_, tickers: (
        {"NVDA": {"precio": Decimal("180"), "hoy_pct": Decimal("0")}}, "11:30"))
    monkeypatch.setattr(rs, "_series_para", lambda *a, **k: {
        "c": [], "s": [], "e": [], "excluidas": []})
    monkeypatch.setattr(rs, "_splits_por_ticker", lambda tickers, desde: {
        "NVDA": [(date(2024, 6, 10), Decimal("10"))]})
    datos = c.get(f"/liga/yo/seguimiento/carteras/{CARTERA}").json()
    por_id = {compra["id"]: compra for compra in datos["posiciones"][0]["compras"]}
    assert por_id["pre"]["acciones_ajustadas"] == "100"
    assert por_id["post"]["acciones_ajustadas"] == "10"
    assert datos["posiciones"][0]["acciones"] == "110"


def test_compra_brk_b_se_guarda_en_forma_del_snapshot(cliente, monkeypatch) -> None:  # noqa: ANN001
    c, db = cliente
    _cartera_propia(db)
    monkeypatch.setattr(rs, "_es_ticker_valido",
                        lambda db_, t: str(t).upper() in {"BRK-B", "SPY"})
    db.poner("select count(*) from liga.compras", 0)
    db.poner("insert into liga.compras", _fila(id=COMPRA))
    _reglas_pendiente(db, [_fila(ticker="BRK-B", acciones=Decimal("1"),
                                 fecha=date(2026, 12, 15))])
    respuesta = c.post(f"/liga/yo/seguimiento/carteras/{CARTERA}/compras", json={
        "ticker": "BRK.B", "acciones": "1", "precio": "400", "fecha": "2026-12-15"})
    assert respuesta.status_code == 201, respuesta.text
    insert = next(p for s, p in db.llamadas if "insert into liga.compras" in s)
    assert insert["ticker"] == "BRK-B"


def test_compra_sin_fecha_en_sabado_usa_el_viernes(cliente, monkeypatch) -> None:  # noqa: ANN001
    c, db = cliente
    _cartera_propia(db)
    sabado = datetime(2026, 12, 19, 10, 0, tzinfo=rs.TZ_NUEVA_YORK)
    monkeypatch.setattr(rs, "_ahora_ny", lambda: sabado)
    db.poner("select count(*) from liga.compras", 0)
    db.poner("insert into liga.compras", _fila(id=COMPRA))
    _reglas_pendiente(db, [_fila(ticker="NVDA", acciones=Decimal("10"),
                                 fecha=date(2026, 12, 18))])
    respuesta = c.post(f"/liga/yo/seguimiento/carteras/{CARTERA}/compras", json={
        "ticker": "NVDA", "acciones": "10", "precio": "100"})
    assert respuesta.status_code == 201, respuesta.text
    insert = next(p for s, p in db.llamadas if "insert into liga.compras" in s)
    assert insert["fecha"] == date(2026, 12, 18)


def test_descarga_splits_un_fallo_no_aborta_el_lote(monkeypatch) -> None:  # noqa: ANN001
    import time as tiempo

    from app import precios as precios_mod

    monkeypatch.setattr(rs, "_CACHE_SPLITS", {})
    monkeypatch.setattr(rs, "_SPLITS_EN_VUELO", set())
    rollbacks = []
    sistema = SimpleNamespace(close=lambda: None, rollback=lambda: rollbacks.append(1))
    monkeypatch.setattr(rs, "fabrica_sistema", lambda: sistema)
    monkeypatch.setattr(precios_mod, "descargar", lambda tickers, desde: {
        t: [precios_mod.Cierre(date(2024, 6, 10), 100, split=10.0)] for t in tickers})

    def guardar(db_, ticker, cierres):  # noqa: ANN001, ANN202
        if ticker == "NVDA":
            raise ValueError("cierre malo")
        return len(cierres)

    monkeypatch.setattr(precios_mod, "guardar", guardar)
    rs._descargar_splits_lote(["NVDA", "KO"], date(2024, 1, 2))
    assert rollbacks == [1]
    assert "NVDA" not in rs._CACHE_SPLITS
    assert rs._CACHE_SPLITS["KO"][1] == date(2024, 1, 2)
    assert rs._CACHE_SPLITS["KO"][0] > tiempo.monotonic()


def test_splits_desde_acotado_tiene_suelo(monkeypatch) -> None:  # noqa: ANN001
    hoy = date(2026, 12, 22)
    monkeypatch.setattr(rs, "_hoy_ny", lambda: hoy)
    assert rs._splits_desde_acotado(date(1970, 1, 1)) == date(2006, 12, 22)
    assert rs._splits_desde_acotado(date(2024, 1, 2)) == date(2024, 1, 2)


def test_cargar_snapshot_hace_una_sola_exploracion(monkeypatch) -> None:  # noqa: ANN001
    filas = [
        _fila(ticker="NVDA", name="Nvidia Corp", sector="Tech", market_cap_usd=100),
        _fila(ticker="KO", name="Coca-Cola Co", sector="Consumo", market_cap_usd=50),
    ]
    llamadas = []

    class _RespSnapshots:
        def scalar(self):  # noqa: ANN201
            return 7

        def all(self):  # noqa: ANN201
            return filas

    class _Sistema:
        def execute(self, sql, params=None):  # noqa: ANN001, ANN202
            llamadas.append(str(sql))
            return _RespSnapshots()

        def close(self):  # noqa: ANN202
            return None

    monkeypatch.setattr(rs, "fabrica_sistema", lambda: _Sistema())
    validos, nombres = rs._cargar_snapshot_importacion()
    assert validos == {"SPY", "NVDA", "KO"}
    assert nombres.get("nvidia corp") == "NVDA"
    assert nombres.get("nvidia") == "NVDA"
    assert nombres.get("spy") == "SPY"
    assert sum("fundamentals_snapshot" in s for s in llamadas) == 1


def test_split_antes_del_primer_cierre_guardado_no_se_da_por_cubierto(monkeypatch) -> None:  # noqa: ANN001
    monkeypatch.setattr(rs, "_SPLITS_DESCARGA_FONDO", False)
    monkeypatch.setattr(rs, "_CACHE_SPLITS", {})
    lanzadas = []
    monkeypatch.setattr(rs, "_lanzar_descarga_splits_lote",
                        lambda tickers, desde: lanzadas.append((list(tickers), desde)))

    def leer(tickers, desde, hasta):  # noqa: ANN001, ANN202
        # La BD solo tiene cierres desde el 11: el split del 10 quedaria fuera sin descargar.
        return {"NVDA": [precios.Cierre(date(2024, 6, 11), 100),
                         precios.Cierre(date(2024, 6, 12), 50, split=2.0)]}

    monkeypatch.setattr(rs, "_leer_cierres", leer)
    rs._splits_por_ticker(["NVDA"], date(2024, 6, 3))
    assert lanzadas == [(["NVDA"], date(2024, 6, 3))]
    cacheado = rs._CACHE_SPLITS.get("NVDA")
    assert cacheado is None or cacheado[1] > date(2024, 6, 3)


def test_sin_cierres_no_se_cachea_cobertura_vacia(monkeypatch) -> None:  # noqa: ANN001
    monkeypatch.setattr(rs, "_SPLITS_DESCARGA_FONDO", False)
    monkeypatch.setattr(rs, "_CACHE_SPLITS", {})
    lecturas = []
    monkeypatch.setattr(rs, "_lanzar_descarga_splits_lote", lambda tickers, desde: None)

    def leer(tickers, desde, hasta):  # noqa: ANN001, ANN202
        lecturas.append(list(tickers))
        return {}

    monkeypatch.setattr(rs, "_leer_cierres", leer)
    rs._splits_por_ticker(["NVDA"], date(2024, 1, 2))
    rs._splits_por_ticker(["NVDA"], date(2024, 1, 2))
    # Lo no descargado (cupo o semaforo) no puede quedar cacheado como cubierto.
    assert lecturas == [["NVDA"], ["NVDA"]]
    cacheado = rs._CACHE_SPLITS.get("NVDA")
    assert cacheado is None or cacheado[1] > date(2024, 1, 2)


def test_tickers_validos_y_valido_resuelven_variantes_brk(monkeypatch) -> None:  # noqa: ANN001
    filas = [_fila(ticker="BRK-B"), _fila(ticker="NVDA")]
    capturado = {}

    class _Resp:
        def scalar(self):  # noqa: ANN202
            return 7

        def all(self):  # noqa: ANN202
            return [f for f in filas if f.ticker in capturado["ts"]]

    class _Sistema:
        def execute(self, sql, params=None):  # noqa: ANN001, ANN202
            capturado["ts"] = list((params or {}).get("ts") or [])
            return _Resp()

        def close(self):  # noqa: ANN202
            return None

    assert rs._tickers_validos(_Sistema(), ["BRK.B", "BRK/B", "ZZZZ"]) == {"BRK-B"}
    assert rs._ticker_valido("BRK.B", {"BRK-B"}) == "BRK-B"
    assert rs._ticker_valido("BRK/B", {"BRK-B"}) == "BRK-B"


def test_buscar_en_snapshot_encuentra_brk_b(monkeypatch) -> None:  # noqa: ANN001
    capturado = {}

    class _Resp:
        def scalar(self):  # noqa: ANN202
            return 7

        def all(self):  # noqa: ANN202
            return []

    class _Sistema:
        def execute(self, sql, params=None):  # noqa: ANN001, ANN202
            capturado.update(params or {})
            return _Resp()

        def close(self):  # noqa: ANN202
            return None

    monkeypatch.setattr(rs, "fabrica_sistema", lambda: _Sistema())
    assert rs._buscar_en_snapshot("BRK.B") == []
    assert "BRK-B" in capturado["exactos"]
    assert rs._buscar_en_snapshot("BRK/B") == []
    assert "BRK-B" in capturado["exactos"]


def test_curva_split_en_el_dia_base_tras_festivo(monkeypatch) -> None:  # noqa: ANN001
    def cierres(db_, tickers, desde, hasta):  # noqa: ANN001, ANN202
        return {
            "SPY": [precios.Cierre(date(2024, 6, 11), 600),
                    precios.Cierre(date(2024, 6, 12), 600)],
            "NVDA": [precios.Cierre(date(2024, 6, 11), 50, split=10.0),
                     precios.Cierre(date(2024, 6, 12), 55)],
            "KO": [precios.Cierre(date(2024, 6, 11), 100),
                   precios.Cierre(date(2024, 6, 12), 100)],
        }

    monkeypatch.setattr(rs, "_cierres", cierres)
    monkeypatch.setattr(rs, "_splits_por_ticker", lambda tickers, desde: {
        "NVDA": [(date(2024, 6, 11), Decimal("10"))], "KO": []})
    posiciones = [
        {"ticker": "NVDA", "acciones": "10",
         "lotes": [{"acciones": "10", "fecha": "2024-06-03"}]},
        {"ticker": "KO", "acciones": "10",
         "lotes": [{"acciones": "10", "fecha": "2024-06-03"}]},
    ]
    # El lunes 10 es festivo: la curva nace el martes 11, dia del split x10.
    _dias, c, _excluidas = rs._serie_cartera(
        _Db(), date(2024, 6, 10), posiciones, date(2024, 6, 12))
    assert abs(c[-1] - Decimal("8.3333")) < Decimal("0.01")


def test_sin_sesion_responde_401() -> None:
    app = FastAPI()
    app.include_router(rutas.router)
    with TestClient(app) as c:
        assert c.get("/liga/yo/seguimiento").status_code == 401


def _mov_fila(id_: str, ticker: str, tipo: str, fecha: date,  # noqa: ANN202
              acciones: str | None = None, precio: str | None = None,
              importe: str | None = None) -> object:
    return _fila(id=id_, ticker=ticker, tipo=tipo,
                 acciones=Decimal(acciones) if acciones else None,
                 precio=Decimal(precio) if precio else None,
                 importe=Decimal(importe) if importe else None,
                 fecha=fecha, origen="manual")


def test_f3_detalle_venta_parcial_dividendo_y_cerrada(cliente, monkeypatch) -> None:  # noqa: ANN001
    c, db = cliente
    _cartera_propia(db)
    db.poner("from liga.compras where cartera_id", [
        _mov_fila("m1", "NVDA", "compra", date(2026, 12, 10), "10", "100"),
        _mov_fila("m2", "NVDA", "dividendo", date(2026, 12, 11), importe="5"),
        _mov_fila("m3", "NVDA", "venta", date(2026, 12, 14), "4", "150"),
        _mov_fila("m4", "KO", "compra", date(2026, 12, 10), "10", "50"),
        _mov_fila("m5", "KO", "venta", date(2026, 12, 14), "10", "60"),
    ])
    monkeypatch.setattr(rs, "_filas_vivas", lambda db_, tickers: (
        {"NVDA": {"precio": Decimal("200"), "hoy_pct": Decimal("0")},
         "KO": {"precio": Decimal("70"), "hoy_pct": Decimal("0")}}, "11:30"))
    monkeypatch.setattr(rs, "_series_para", lambda *a, **k: {
        "c": [], "s": [], "e": [], "excluidas": []})
    datos = c.get(f"/liga/yo/seguimiento/carteras/{CARTERA}").json()
    por_ticker = {p["ticker"]: p for p in datos["posiciones"]}
    nvda = por_ticker["NVDA"]
    assert nvda["acciones"] == "6"
    assert nvda["realizado"] == "200"
    assert nvda["dividendos"] == "5"
    assert nvda["coste_restante"] == "600"
    assert nvda["cerrada"] is False
    assert [m["tipo"] for m in nvda["movimientos"]] == ["compra", "dividendo", "venta"]
    assert nvda["movimientos"][2]["realizado"] == "200"
    ko = por_ticker["KO"]
    assert ko["cerrada"] is True
    assert ko["peso"] is None
    assert ko["acciones"] == "0"
    assert ko["realizado"] == "100"
    # Cerrada: (100 realizado + 0 dividendos) / 500 de coste historico = 20 %.
    assert ko["total_pct"] == "20.0000"


def test_f3_venta_sin_acciones_422(cliente) -> None:  # noqa: ANN001
    c, db = cliente
    _cartera_propia(db)
    db.poner("select count(*) from liga.compras where cartera_id", 0)
    db.poner("and ticker = :ticker", [])
    respuesta = c.post(f"/liga/yo/seguimiento/carteras/{CARTERA}/movimientos", json={
        "tipo": "venta", "ticker": "NVDA", "acciones": "5", "precio": "100",
        "fecha": "2026-12-15"})
    assert respuesta.status_code == 422
    assert not any("insert into liga.compras" in s for s, _ in db.llamadas)


def test_f3_dividendo_sin_precio_ni_acciones(cliente) -> None:  # noqa: ANN001
    c, db = cliente
    _cartera_propia(db)
    db.poner("select count(*) from liga.compras where cartera_id", 0)
    db.poner("insert into liga.compras", _fila(id=COMPRA))
    _reglas_pendiente(db, [])
    respuesta = c.post(f"/liga/yo/seguimiento/carteras/{CARTERA}/movimientos", json={
        "tipo": "dividendo", "ticker": "NVDA", "importe": "12.50", "fecha": "2026-12-15"})
    assert respuesta.status_code == 201
    insercion = next(p for s, p in db.llamadas if "insert into liga.compras" in s)
    assert insercion["tipo"] == "dividendo"
    assert insercion["acciones"] is None and insercion["precio"] is None
    assert insercion["importe"] == Decimal("12.50")


def test_f2_twr_descuenta_las_compras_del_camino(monkeypatch) -> None:  # noqa: ANN001
    def cierres(db_, tickers, desde, hasta):  # noqa: ANN001, ANN202
        return {
            "SPY": [precios.Cierre(date(2026, 12, 10), 100),
                    precios.Cierre(date(2026, 12, 11), 100),
                    precios.Cierre(date(2026, 12, 14), 100)],
            "NVDA": [precios.Cierre(date(2026, 12, 10), 100),
                     precios.Cierre(date(2026, 12, 11), 110),
                     precios.Cierre(date(2026, 12, 14), 121)],
        }
    monkeypatch.setattr(rs, "_cierres", cierres)
    monkeypatch.setattr(rs, "_splits_por_ticker", lambda *a: {})
    posiciones = [{"ticker": "NVDA", "movimientos": [
        {"tipo": "compra", "fecha": date(2026, 12, 10),
         "acciones": Decimal("10"), "precio": Decimal("100"), "importe": None},
        {"tipo": "compra", "fecha": date(2026, 12, 14),
         "acciones": Decimal("10"), "precio": Decimal("110"), "importe": None},
    ]}]
    _dias, valores, _exc = rs._serie_cartera(
        _Db(), date(2026, 12, 10), posiciones, date(2026, 12, 14))
    # Dietz: el segundo tramo rinde (2420-1100-1100)/(1100+1100) = 10 %: 1,1*1,1-1 = 21 %.
    assert valores[0] == Decimal("0")
    assert abs(valores[1] - Decimal("10")) < Decimal("0.0001")
    assert abs(valores[2] - Decimal("21")) < Decimal("0.0001")


def test_f2_referencia_empieza_en_su_fecha_real(monkeypatch) -> None:  # noqa: ANN001
    monkeypatch.setattr(rs, "rendimiento", types.SimpleNamespace(
        datos_ficha=lambda db, eid: {"serie": [
            {"dia": "2026-12-14", "estrategia": "10"},
            {"dia": "2026-12-15", "estrategia": "21"}]}))
    monkeypatch.setattr(rs, "_cierres", lambda *a: {
        "SPY": [precios.Cierre(date(2026, 12, 10), 100),
                precios.Cierre(date(2026, 12, 11), 100),
                precios.Cierre(date(2026, 12, 14), 100),
                precios.Cierre(date(2026, 12, 15), 100)]})
    dias = [date(2026, 12, 10), date(2026, 12, 11), date(2026, 12, 14), date(2026, 12, 15)]
    _s, e = rs._serie_referencia(_Db(), ESTRATEGIA, dias, date(2026, 12, 15))
    assert e[0] is None and e[1] is None
    assert e[2] == Decimal("0")
    assert e[3] == Decimal("10.000000000000000000000000000")


def test_f7_coincidencias_tres_listas(cliente, monkeypatch) -> None:  # noqa: ANN001
    c, db = cliente
    _cartera_propia(db, estrategia_id=ESTRATEGIA)
    db.poner("from liga.compras where cartera_id", [
        _mov_fila("m1", "NVDA", "compra", date(2026, 12, 10), "10", "100"),
        _mov_fila("m2", "KO", "compra", date(2026, 12, 10), "10", "50"),
    ])
    db.poner("from liga.posiciones p", [
        _fila(ticker="NVDA", peso=Decimal("60"), estrategia_nombre="Mi estrategia"),
        _fila(ticker="MSFT", peso=Decimal("40"), estrategia_nombre="Mi estrategia")])
    monkeypatch.setattr(rs, "_filas_vivas", lambda db_, tickers: (
        {"NVDA": {"precio": Decimal("200"), "hoy_pct": Decimal("1")},
         "KO": {"precio": Decimal("100"), "hoy_pct": Decimal("0")},
         "MSFT": {"precio": Decimal("300"), "hoy_pct": Decimal("2")}}, "11:30"))
    datos = c.get(f"/liga/yo/seguimiento/carteras/{CARTERA}/coincidencias").json()
    assert datos["estrategia_id"] == ESTRATEGIA
    assert datos["estrategia_nombre"] == "Mi estrategia"
    assert [f["ticker"] for f in datos["compartidas"]] == ["NVDA"]
    assert datos["compartidas"][0]["peso_cartera"] == "66.6667"
    assert datos["compartidas"][0]["peso_estrategia"] == "60.0000"
    assert [f["ticker"] for f in datos["solo_tuya"]] == ["KO"]
    assert [f["ticker"] for f in datos["solo_estrategia"]] == ["MSFT"]
    assert datos["solo_estrategia"][0]["precio"] == "300"


def _reglas_mov(db: _Db, movs: list) -> None:  # noqa: ANN001
    _cartera_propia(db)
    db.poner("select count(*) from liga.compras where cartera_id", len(movs))
    db.poner("and ticker = :ticker", movs)
    db.poner("where id = cast(:m as uuid)", movs)
    db.poner("insert into liga.compras", _fila(id=COMPRA))
    db.poner("update liga.compras set", [])
    db.poner("delete from liga.compras", [_fila(id=COMPRA)])
    _reglas_pendiente(db, movs)


def test_f3_segunda_venta_el_mismo_dia_no_cabe(cliente) -> None:  # noqa: ANN001
    c, db = cliente
    dia = date(2026, 12, 10)
    _reglas_mov(db, [
        _mov_fila("m1", "NVDA", "compra", dia, "10", "100"),
        _mov_fila("m2", "NVDA", "venta", dia, "6", "100"),
    ])
    respuesta = c.post(f"/liga/yo/seguimiento/carteras/{CARTERA}/movimientos", json={
        "tipo": "venta", "ticker": "NVDA", "acciones": "5", "precio": "100",
        "fecha": "2026-12-10"})
    assert respuesta.status_code == 422
    assert not any("insert into liga.compras" in s for s, _ in db.llamadas)


def test_f3_venta_antes_de_la_compra_422(cliente) -> None:  # noqa: ANN001
    c, db = cliente
    _reglas_mov(db, [_mov_fila("m1", "NVDA", "compra", date(2026, 12, 10), "10", "100")])
    respuesta = c.post(f"/liga/yo/seguimiento/carteras/{CARTERA}/movimientos", json={
        "tipo": "venta", "ticker": "NVDA", "acciones": "5", "precio": "100",
        "fecha": "2026-12-09"})
    assert respuesta.status_code == 422


def test_f3_editar_compra_no_deja_venta_huerfana(cliente) -> None:  # noqa: ANN001
    c, db = cliente
    _reglas_mov(db, [
        _mov_fila(COMPRA, "NVDA", "compra", date(2026, 12, 10), "10", "100"),
        _mov_fila("m2", "NVDA", "venta", date(2026, 12, 14), "8", "100"),
    ])
    respuesta = c.patch(f"/liga/yo/seguimiento/carteras/{CARTERA}/compras/{COMPRA}",
                        json={"acciones": "5"})
    assert respuesta.status_code == 422
    assert not any(s.startswith("update liga.compras") for s, _ in db.llamadas)


def test_f3_borrar_compra_no_deja_venta_huerfana(cliente) -> None:  # noqa: ANN001
    c, db = cliente
    _reglas_mov(db, [
        _mov_fila(COMPRA, "NVDA", "compra", date(2026, 12, 10), "10", "100"),
        _mov_fila("m2", "NVDA", "venta", date(2026, 12, 14), "8", "100"),
    ])
    respuesta = c.delete(f"/liga/yo/seguimiento/carteras/{CARTERA}/compras/{COMPRA}")
    assert respuesta.status_code == 422
    assert not any(s.startswith("delete from liga.compras") for s, _ in db.llamadas)


def test_f3_patch_compras_sobre_dividendo_es_404(cliente) -> None:  # noqa: ANN001
    c, db = cliente
    _reglas_mov(db, [_mov_fila(COMPRA, "NVDA", "dividendo", date(2026, 12, 10),
                               importe="5")])
    respuesta = c.patch(f"/liga/yo/seguimiento/carteras/{CARTERA}/compras/{COMPRA}",
                        json={"acciones": "5"})
    assert respuesta.status_code == 404


def test_f3_borrar_compras_sobre_venta_es_404(cliente) -> None:  # noqa: ANN001
    c, db = cliente
    _reglas_mov(db, [_mov_fila(COMPRA, "NVDA", "venta", date(2026, 12, 10), "5", "100")])
    respuesta = c.delete(f"/liga/yo/seguimiento/carteras/{CARTERA}/compras/{COMPRA}")
    assert respuesta.status_code == 404


def test_f3_editar_venta_a_antes_de_la_compra_422(cliente) -> None:  # noqa: ANN001
    c, db = cliente
    _reglas_mov(db, [
        _mov_fila("m1", "NVDA", "compra", date(2026, 12, 10), "10", "100"),
        _mov_fila(COMPRA, "NVDA", "venta", date(2026, 12, 14), "8", "100"),
    ])
    respuesta = c.patch(f"/liga/yo/seguimiento/carteras/{CARTERA}/movimientos/{COMPRA}",
                        json={"fecha": "2026-12-09"})
    assert respuesta.status_code == 422


def _huellas_simples(monkeypatch, mod) -> None:  # noqa: ANN001
    monkeypatch.setattr(mod, "huella_movimiento",
                        lambda tipo, t, a, p, f: f"{tipo}|{t}|{a}|{p}|{f}")
    monkeypatch.setattr(mod, "huella_fila", lambda t, a, p, f: f"compra|{t}|{a}|{p}|{f}")


def test_rev6_confirmar_no_inserta_venta_huerfana_tras_duplicada(cliente, monkeypatch) -> None:  # noqa: ANN001
    c, db = cliente
    mod = _importacion(monkeypatch)
    _huellas_simples(monkeypatch, mod)
    _cartera_propia(db)
    db.poner("select p.hash_fila from liga.compras p",
             [_fila(hash_fila="compra|NVDA|10|100|2026-12-10")])
    db.poner("select count(*) from liga.compras where cartera_id", 0)
    db.poner("insert into liga.compras", [])
    _reglas_pendiente(db, [])
    respuesta = c.post("/liga/yo/seguimiento/importar", json={
        "nombre": "Ignorado", "cartera_id": CARTERA,
        "filas": [
            {"fila": 1, "ticker": "NVDA", "tipo": "compra", "acciones": "10",
             "precio": "100", "fecha": "2026-12-10"},
            {"fila": 2, "ticker": "NVDA", "tipo": "venta", "acciones": "10",
             "precio": "100", "fecha": "2026-12-11"},
        ]})
    assert respuesta.status_code == 200
    datos = respuesta.json()
    assert datos["importadas"] == 0
    motivos = {r["fila"]: r["motivo"] for r in datos["rechazadas"]}
    assert motivos == {1: "duplicada", 2: "venta_supera"}


def test_rev6_previa_con_cartera_acepta_venta_con_respaldo(cliente, monkeypatch) -> None:  # noqa: ANN001
    c, db = cliente
    _importacion(monkeypatch)
    monkeypatch.setattr(rs, "_cargar_snapshot_importacion",
                        lambda: ({"NVDA"}, {}))
    _cartera_propia(db)
    db.poner("select ticker, tipo, acciones, fecha from liga.compras", [
        _fila(ticker="NVDA", tipo="compra", acciones=Decimal("10"),
              fecha=date(2026, 12, 10))])
    db.poner("select p.hash_fila from liga.compras p", [])
    contenido = b"ticker,tipo,acciones,precio,fecha\nNVDA,Sell,8,100,2026-12-11\n"
    respuesta = c.post("/liga/yo/seguimiento/importar/previsualizar",
                       files={"fichero": ("v.csv", contenido, "text/csv")},
                       data={"cartera_id": CARTERA})
    assert respuesta.status_code == 200
    datos = respuesta.json()
    assert [f["tipo"] for f in datos["filas_ok"]] == ["venta"]
    assert datos["filas_error"] == []


def test_rev6_previa_con_cartera_aplica_splits(cliente, monkeypatch) -> None:  # noqa: ANN001
    c, db = cliente
    _importacion(monkeypatch)
    monkeypatch.setattr(rs, "_cargar_snapshot_importacion",
                        lambda: ({"NVDA"}, {}))
    monkeypatch.setattr(rs, "_splits_por_ticker",
                        lambda tickers, desde: {"NVDA": [(date(2026, 12, 11), Decimal(2))]})
    _cartera_propia(db)
    db.poner("select ticker, tipo, acciones, fecha from liga.compras", [
        _fila(ticker="NVDA", tipo="compra", acciones=Decimal("10"),
              fecha=date(2026, 12, 10))])
    db.poner("select p.hash_fila from liga.compras p", [])
    contenido = b"ticker,tipo,acciones,precio,fecha\nNVDA,Sell,15,60,2026-12-14\n"
    respuesta = c.post("/liga/yo/seguimiento/importar/previsualizar",
                       files={"fichero": ("v.csv", contenido, "text/csv")},
                       data={"cartera_id": CARTERA})
    assert respuesta.status_code == 200
    assert len(respuesta.json()["filas_ok"]) == 1


def test_rev_minor_pendiente_venta_post_split_fifo(cliente, monkeypatch) -> None:  # noqa: ANN001
    _c, db = cliente
    monkeypatch.setattr(rs, "_splits_por_ticker",
                        lambda tickers, desde: {"NVDA": [(date(2026, 12, 11), Decimal(2))]})
    _reglas_pendiente(db, [
        _fila(ticker="NVDA", tipo="compra", acciones=Decimal("10"), fecha=date(2026, 12, 10)),
        _fila(ticker="NVDA", tipo="venta", acciones=Decimal("15"), fecha=date(2026, 12, 15)),
    ])
    rs._actualizar_pendiente(db, CARTERA)
    versiones = [p for s, p in db.llamadas if "insert into liga.carteras_versiones" in s]
    assert len(versiones) == 1
    # 10 pre-split son 20 tras el 2:1; vender 15 deja 5 posteriores = 2,5 crudas.
    assert '"acciones":"2.5"' in versiones[0]["pos"]


def test_rev3_importar_venta_que_deja_negativa_una_posterior(cliente, monkeypatch) -> None:  # noqa: ANN001
    c, db = cliente
    mod = _importacion(monkeypatch)
    _huellas_simples(monkeypatch, mod)
    _cartera_propia(db)
    db.poner("select p.hash_fila from liga.compras p", [])
    db.poner("select count(*) from liga.compras where cartera_id", 0)
    db.poner("insert into liga.compras", [])
    _reglas_pendiente(db, [])
    db.poner("select ticker, tipo, acciones, fecha from liga.compras", [
        _fila(ticker="NVDA", tipo="compra", acciones=Decimal("10"), fecha=date(2026, 12, 2)),
        _fila(ticker="NVDA", tipo="venta", acciones=Decimal("10"), fecha=date(2026, 12, 10)),
    ])
    respuesta = c.post("/liga/yo/seguimiento/importar", json={
        "cartera_id": CARTERA,
        "filas": [{"fila": 1, "ticker": "NVDA", "tipo": "venta", "acciones": "10",
                   "precio": "100", "fecha": "2026-12-04"}]})
    assert respuesta.status_code == 200, respuesta.text
    datos = respuesta.json()
    assert datos["importadas"] == 0, datos
    assert datos["rechazadas"][0]["motivo"] == "venta_supera", datos


def test_rev5_hesion_ordena_compras_antes_que_ventas_el_mismo_dia(cliente) -> None:  # noqa: ANN001
    _c, _db = cliente
    dia = date(2026, 12, 10)
    venta = _fila(id="v1", ticker="NVDA", tipo="venta", acciones=Decimal("8"),
                  precio=Decimal("120"), fecha=dia, origen="manual", importe=None)
    compra = _fila(id="c1", ticker="NVDA", tipo="compra", acciones=Decimal("10"),
                   precio=Decimal("100"), fecha=dia, origen="manual", importe=None)
    posiciones = rs._hesion_cartera(None, [venta, compra])
    pos = posiciones[0]
    # La compra se procesa primero aunque la venta se creo antes: quedan 2 a coste 100.
    assert pos["acciones"] == Decimal("2")
    assert pos["precio_medio"] == Decimal("100")
    assert pos["movimientos"][1]["realizado"] == Decimal("160")


def test_rev4_editar_precio_compra_con_venta_posterior_pasa(cliente) -> None:  # noqa: ANN001
    c, db = cliente
    _reglas_mov(db, [
        _mov_fila(COMPRA, "NVDA", "compra", date(2026, 12, 10), "10", "100"),
        _mov_fila("m2", "NVDA", "venta", date(2026, 12, 14), "8", "100"),
    ])
    db.poner("update liga.compras set", [_fila(id=COMPRA)])
    respuesta = c.patch(f"/liga/yo/seguimiento/carteras/{CARTERA}/compras/{COMPRA}",
                        json={"precio": "90"})
    assert respuesta.status_code == 200, respuesta.text


def test_rev_hesion_venta_lleva_cantidad_ajustada(cliente, monkeypatch) -> None:  # noqa: ANN001
    _c, _db = cliente
    monkeypatch.setattr(rs, "_splits_por_ticker",
                        lambda tickers, desde: {"NVDA": [(date(2026, 12, 11), Decimal(2))]})
    compra = _fila(id="c1", ticker="NVDA", tipo="compra", acciones=Decimal("10"),
                   precio=Decimal("100"), fecha=date(2026, 12, 10), origen="manual", importe=None)
    venta = _fila(id="v1", ticker="NVDA", tipo="venta", acciones=Decimal("5"),
                  precio=Decimal("100"), fecha=date(2026, 12, 10), origen="manual", importe=None)
    posiciones = rs._hesion_cartera(None, [compra, venta])
    # La venta va antes del split del 11: sus 5 acciones ya ajustadas son 10.
    assert posiciones[0]["ajustadas"]["v1"] == Decimal("10")


def test_rev_previa_sin_cartera_aplica_splits(cliente, monkeypatch) -> None:  # noqa: ANN001
    c, db = cliente
    _importacion(monkeypatch)
    monkeypatch.setattr(rs, "_cargar_snapshot_importacion",
                        lambda: ({"NVDA"}, {}))
    monkeypatch.setattr(rs, "_splits_por_ticker",
                        lambda tickers, desde: {"NVDA": [(date(2026, 12, 11), Decimal(2))]})
    db.poner("select p.hash_fila from liga.compras p", [])
    contenido = (b"ticker,tipo,acciones,precio,fecha\n"
                 b"NVDA,Buy,10,100,2026-12-10\nNVDA,Sell,15,60,2026-12-14\n")
    respuesta = c.post("/liga/yo/seguimiento/importar/previsualizar",
                       files={"fichero": ("v.csv", contenido, "text/csv")})
    assert respuesta.status_code == 200, respuesta.text
    datos = respuesta.json()
    assert [f["tipo"] for f in datos["filas_ok"]] == ["compra", "venta"], datos
    assert datos["filas_error"] == [], datos


def test_rev_previa_cartera_id_invalido_es_422(cliente, monkeypatch) -> None:  # noqa: ANN001
    c, _db = cliente
    _importacion(monkeypatch)
    monkeypatch.setattr(rs, "_cargar_snapshot_importacion",
                        lambda: ({"NVDA"}, {}))
    contenido = b"ticker,tipo,acciones,precio,fecha\nNVDA,Buy,10,100,2026-12-10\n"
    respuesta = c.post("/liga/yo/seguimiento/importar/previsualizar",
                       files={"fichero": ("v.csv", contenido, "text/csv")},
                       data={"cartera_id": "basura"})
    assert respuesta.status_code == 422, respuesta.text


def test_rev_minor_dividendo_rechazado_muestra_importe(cliente, monkeypatch) -> None:  # noqa: ANN001
    c, db = cliente
    mod = _importacion(monkeypatch)
    _huellas_simples(monkeypatch, mod)
    db.poner("select p.hash_fila from liga.compras p",
             [_fila(hash_fila="dividendo|NVDA||7.50|2026-12-10")])
    db.poner("select count(*) from liga.carteras_propias", 0)
    db.poner("insert into liga.carteras_propias", _fila(id=CARTERA))
    db.poner("insert into liga.compras", [])
    _reglas_pendiente(db, [])
    respuesta = c.post("/liga/yo/seguimiento/importar", json={
        "nombre": "Nueva",
        "filas": [{"fila": 1, "ticker": "NVDA", "tipo": "dividendo",
                   "importe": "7.50", "fecha": "2026-12-10"}]})
    assert respuesta.status_code == 200
    rechazada = respuesta.json()["rechazadas"][0]
    assert rechazada["motivo"] == "duplicada"
    assert "7.50" in rechazada["contenido"]


def test_fin1_cascada_no_la_tapa_una_negativa_de_otro_ticker(cliente, monkeypatch) -> None:  # noqa: ANN001
    c, db = cliente
    mod = _importacion(monkeypatch)
    _huellas_simples(monkeypatch, mod)
    # Los splits solo llegan si se piden para el NVDA ya existente, no solo lo importado.
    monkeypatch.setattr(rs, "_splits_por_ticker",
                        lambda tickers, desde: {"NVDA": [(date(2024, 6, 10), Decimal("10"))]}
                        if "NVDA" in tickers else {})
    _cartera_propia(db)
    db.poner("select p.hash_fila from liga.compras p", [])
    db.poner("select count(*) from liga.compras where cartera_id", 0)
    db.poner("insert into liga.compras", [])
    _reglas_pendiente(db, [])
    existentes = [
        _fila(ticker="AAPL", tipo="compra", acciones=Decimal("10"), fecha=date(2024, 1, 2)),
        _fila(ticker="AAPL", tipo="venta", acciones=Decimal("10"), fecha=date(2024, 1, 10)),
        _fila(ticker="NVDA", tipo="compra", acciones=Decimal("1"), fecha=date(2024, 6, 3)),
        _fila(ticker="NVDA", tipo="venta", acciones=Decimal("10"), fecha=date(2024, 6, 14)),
    ]
    db.poner("select ticker, tipo, acciones, fecha from liga.compras", existentes)
    respuesta = c.post("/liga/yo/seguimiento/importar", json={
        "cartera_id": CARTERA,
        "filas": [{"fila": 1, "ticker": "AAPL", "tipo": "venta", "acciones": "5",
                   "precio": "100", "fecha": "2024-01-05"}]})
    assert respuesta.status_code == 200, respuesta.text
    datos = respuesta.json()
    assert datos["importadas"] == 0, datos
    assert datos["rechazadas"][0]["motivo"] == "venta_supera", datos
    previos = [{"ticker": e.ticker, "tipo": e.tipo, "fecha": e.fecha,
                "acciones": e.acciones} for e in existentes]
    assert not rs._hay_negativos(previos, {"NVDA": [(date(2024, 6, 10), Decimal("10"))]})


def test_fin1_filtrar_negativas_independientes_por_ticker() -> None:
    existentes = [
        {"ticker": "AAPL", "tipo": "compra", "acciones": Decimal("10"), "fecha": date(2024, 1, 2)},
        {"ticker": "AAPL", "tipo": "venta", "acciones": Decimal("10"), "fecha": date(2024, 1, 10)},
        {"ticker": "NVDA", "tipo": "compra", "acciones": Decimal("1"), "fecha": date(2024, 6, 3)},
        {"ticker": "NVDA", "tipo": "venta", "acciones": Decimal("10"), "fecha": date(2024, 6, 14)},
    ]
    propuestas = [{"fila": 7, "ticker": "AAPL", "tipo": "venta",
                   "acciones": Decimal("5"), "fecha": date(2024, 1, 5)}]
    # Sin splits de NVDA su venta ya nace negativa y no debe tapar la cascada de AAPL.
    assert rs._filtrar_ventas_invalidas(existentes, propuestas, {}) == {7}


def test_fin2_fila_repetida_no_tumba_la_compra(cliente, monkeypatch) -> None:  # noqa: ANN001
    c, db = cliente
    mod = _importacion(monkeypatch)
    _huellas_simples(monkeypatch, mod)
    _cartera_propia(db)
    db.poner("select p.hash_fila from liga.compras p", [])
    db.poner("select count(*) from liga.compras where cartera_id", 0)
    db.poner("insert into liga.compras", [])
    _reglas_pendiente(db, [])
    db.poner("select ticker, tipo, acciones, fecha from liga.compras", [])
    respuesta = c.post("/liga/yo/seguimiento/importar", json={
        "cartera_id": CARTERA,
        "filas": [
            {"fila": 1, "ticker": "AAPL", "tipo": "compra", "acciones": "10",
             "precio": "100", "fecha": "2025-01-02"},
            {"fila": 1, "ticker": "AAPL", "tipo": "venta", "acciones": "20",
             "precio": "100", "fecha": "2025-01-03"},
            {"fila": 2, "ticker": "AAPL", "tipo": "venta", "acciones": "5",
             "precio": "100", "fecha": "2025-01-06"},
        ]})
    assert respuesta.status_code == 200, respuesta.text
    datos = respuesta.json()
    assert datos["importadas"] == 2, datos
    assert [r["motivo"] for r in datos["rechazadas"]] == ["venta_supera"], datos
    insertadas = [p for s, p in db.llamadas if "insert into liga.compras" in s]
    params = insertadas[0] if insertadas else []
    movs = [{"ticker": p["ticker"], "tipo": p["tipo"], "fecha": p["fecha"],
             "acciones": p["acciones"]} for p in params]
    assert not rs._hay_negativos(movs, {})


def test_diaria_cartera_casos_trabajados() -> None:
    hoy = date(2026, 12, 18)
    ayer = date(2026, 12, 17)
    base_movs = {
        "AAPL": [{"tipo": "compra", "acciones": Decimal("10"), "fecha": ayer}],
        "MSFT": [{"tipo": "compra", "acciones": Decimal("10"), "fecha": ayer}],
    }
    vivo = {
        "AAPL": {"precio": Decimal("110"), "hoy_pct": Decimal("10")},
        "MSFT": {"precio": Decimal("95"), "hoy_pct": Decimal("-5")},
    }
    # Caso 1: pesos previos 1000 y 1000 -> +2,5 %
    pct, fecha, por_pos = rs._diaria_cartera(base_movs, vivo, {}, hoy, [], [], {})
    assert (pct, fecha) == ("2.5000", hoy)
    assert por_pos == {"AAPL": "10.0000", "MSFT": "-5.0000"}

    # Caso 2: +100 acciones compradas hoy no alteran la ponderacion del cierre previo.
    con_hoy = {
        "AAPL": [*base_movs["AAPL"], {"tipo": "compra", "acciones": Decimal("100"), "fecha": hoy}],
        "MSFT": base_movs["MSFT"],
    }
    pct2, fecha2, _ = rs._diaria_cartera(con_hoy, vivo, {}, hoy, [], [], {})
    assert (pct2, fecha2) == ("2.5000", hoy)

    # Caso 3: B con precio y sin barra hoy cuenta como 0 % -> +5 %
    vivo_sin_b = {
        "AAPL": {"precio": Decimal("110"), "hoy_pct": Decimal("10")},
        "MSFT": {"precio": Decimal("100"), "hoy_pct": None},
    }
    pct3, fecha3, por_pos3 = rs._diaria_cartera(base_movs, vivo_sin_b, {}, hoy, [], [], {})
    assert (pct3, fecha3) == ("5.0000", hoy)
    assert por_pos3["MSFT"] == "0.0000"

    # Caso 4: sin barra hoy usa el ultimo paso sin redondear de la curva total (0, 10, 4.5 -> -5 %).
    dias = [date(2026, 12, 15), date(2026, 12, 16), date(2026, 12, 17)]
    niveles = [Decimal("0"), Decimal("10"), Decimal("4.5")]
    cierres = {
        "AAPL": [
            precios.Cierre(dias[0], 100.0),
            precios.Cierre(dias[1], 110.0),
            precios.Cierre(dias[2], 103.5, dividendo=1.0),
        ],
        "MSFT": [
            precios.Cierre(dias[0], 100.0),
            precios.Cierre(dias[1], 110.0),
            precios.Cierre(dias[2], 104.5),
        ],
    }
    pct4, fecha4, por_pos4 = rs._diaria_cartera(base_movs, {}, {}, hoy, dias, niveles, cierres)
    assert (pct4, fecha4) == ("-5.0000", date(2026, 12, 17))
    # Dividendo incluido: (103.5 + 1.0) / 110 - 1 = -5 %.
    assert por_pos4["AAPL"] == "-5.0000"
    assert por_pos4["MSFT"] == "-5.0000"

    # Caso 5: todo comprado hoy devuelve None.
    solo_hoy = {"AAPL": [{"tipo": "compra", "acciones": Decimal("5"), "fecha": hoy}]}
    pct5, fecha5, _ = rs._diaria_cartera(solo_hoy, vivo, {}, hoy, [hoy], [Decimal("0")], {})
    assert (pct5, fecha5) == (None, None)


def test_diaria_resumen_y_detalle_coinciden(cliente, monkeypatch) -> None:  # noqa: ANN001
    c, db = cliente
    d1, d2, d3 = date(2026, 12, 15), date(2026, 12, 16), date(2026, 12, 17)
    compras_res = [_fila(cartera_id=CARTERA, id=COMPRA, ticker="AAPL", tipo="compra",
                         acciones=Decimal("10"), precio=Decimal("100"), importe=None,
                         fecha=d1, origen="manual")]
    db.poner("from liga.carteras_propias where usuario_id", [
        _fila(id=CARTERA, nombre="Mi cartera", estrategia_id=None)])
    db.poner("from liga.carteras_propias where id = cast(:id as uuid)", [
        _fila(id=CARTERA, nombre="Mi cartera", estrategia_id=None)])
    db.poner("from liga.compras p join liga.carteras_propias c", compras_res)
    db.poner("from liga.compras where cartera_id = cast(:c as uuid)", compras_res)
    db.poner("from liga.listas_seguimiento", [])
    cierres = {
        "AAPL": [precios.Cierre(d1, 100.0), precios.Cierre(d2, 110.0), precios.Cierre(d3, 104.5)],
        "SPY": [precios.Cierre(d1, 100.0), precios.Cierre(d2, 100.0), precios.Cierre(d3, 100.0)],
    }
    monkeypatch.setattr(rs, "_leer_cierres", lambda ts, desde, hasta: {
        t: cierres[t] for t in ts if t in cierres})
    monkeypatch.setattr(rs, "_filas_vivas", lambda db_, ts, **_kw: (
        {"AAPL": {"precio": Decimal("104.5"), "hoy_pct": None}}, "10:00"))
    r_res = c.get("/liga/yo/seguimiento")
    r_det = c.get(f"/liga/yo/seguimiento/carteras/{CARTERA}")
    assert r_res.status_code == 200, r_res.text
    assert r_det.status_code == 200, r_det.text
    cartera_res = r_res.json()["carteras"][0]
    det = r_det.json()
    assert cartera_res["dia_pct"] == det["dia_pct"] == "-5.0000"
    assert cartera_res["dia_fecha"] == det["dia_fecha"] == "2026-12-17"
    assert det["posiciones"][0]["dia_pct"] == "-5.0000"
    assert det["posiciones"][0]["hoy_pct"] is None


def test_diaria_cartera_split_el_mismo_dia_no_cambia_el_peso() -> None:
    hoy, ayer = date(2026, 12, 18), date(2026, 12, 17)
    movs = {
        "AAPL": [{"tipo": "compra", "acciones": Decimal("1"), "fecha": ayer}],
        "MSFT": [{"tipo": "compra", "acciones": Decimal("10"), "fecha": ayer}],
    }
    vivo = {
        "AAPL": {"precio": Decimal("110"), "hoy_pct": Decimal("10")},
        "MSFT": {"precio": Decimal("95"), "hoy_pct": Decimal("-5")},
    }
    pct, fecha, _ = rs._diaria_cartera(
        movs, vivo, {"AAPL": [(hoy, Decimal("10"))]}, hoy, [], [], {})
    assert (pct, fecha) == ("2.5000", hoy)


def test_diaria_previo_es_sesion_anterior_no_ayer() -> None:
    # 25-dic-2026 es festivo: el cierre previo del lunes 28 es el jueves 24, no el 27.
    hoy = date(2026, 12, 28)
    movs = {
        "AAPL": [{"tipo": "compra", "acciones": Decimal("10"), "fecha": date(2026, 12, 23)}],
        "MSFT": [{"tipo": "compra", "acciones": Decimal("10"), "fecha": date(2026, 12, 25)}],
    }
    vivo = {"AAPL": {"precio": Decimal("110"), "hoy_pct": Decimal("10")},
            "MSFT": {"precio": Decimal("95"), "hoy_pct": Decimal("-5")}}
    pct, fecha, _ = rs._diaria_cartera(movs, vivo, {}, hoy, [], [], {})
    # Al cierre del 24 solo existia AAPL: +10 %, no la media con la compra fechada el 25.
    assert (pct, fecha) == ("10.0000", hoy)


def test_diaria_barra_de_compra_de_hoy_manda_el_dia() -> None:
    hoy = date(2026, 12, 18)
    movs = {
        "AAPL": [{"tipo": "compra", "acciones": Decimal("10"), "fecha": date(2026, 12, 16)}],
        "MSFT": [{"tipo": "compra", "acciones": Decimal("10"), "fecha": hoy}],
    }
    vivo = {"AAPL": {"precio": Decimal("100"), "hoy_pct": None},
            "MSFT": {"precio": Decimal("50"), "hoy_pct": Decimal("1")}}
    pct, fecha, _ = rs._diaria_cartera(movs, vivo, {}, hoy, [], [], {})
    # Hay barra de hoy en una posicion abierta hoy: manda hoy, y lo previo no se movio.
    assert (pct, fecha) == ("0.0000", hoy)


def test_diaria_split_de_hoy_sin_barra_no_convierte_el_precio() -> None:
    hoy, previa = date(2026, 12, 18), date(2026, 12, 17)
    movs = {
        "AAPL": [{"tipo": "compra", "acciones": Decimal("1"), "fecha": date(2026, 12, 16)}],
        "MSFT": [{"tipo": "compra", "acciones": Decimal("10"), "fecha": date(2026, 12, 16)}],
    }
    # Sin barra hoy, el precio de AAPL es el cierre previo (1000, unidades de ayer).
    vivo = {"AAPL": {"precio": Decimal("1000"), "hoy_pct": None, "dia": previa},
            "MSFT": {"precio": Decimal("110"), "hoy_pct": Decimal("10"), "dia": hoy}}
    pct, fecha, _ = rs._diaria_cartera(
        movs, vivo, {"AAPL": [(hoy, Decimal("10"))]}, hoy, [], [], {})
    # Pesos previos 1000 y 1000, retornos 0 y +10: +5 %, sin inflar AAPL con el split.
    assert (pct, fecha) == ("5.0000", hoy)


def test_diaria_sin_por_posicion_no_reparte_en_cierre() -> None:
    hoy = date(2026, 12, 18)
    movs = {"AAPL": [{"tipo": "compra", "acciones": Decimal("10"), "fecha": date(2026, 12, 17)}]}
    dias = [date(2026, 12, 15), date(2026, 12, 16), date(2026, 12, 17)]
    niveles = [Decimal("0"), Decimal("10"), Decimal("4.5")]
    cierres = {"AAPL": [precios.Cierre(dias[0], 100.0), precios.Cierre(dias[1], 110.0),
                        precios.Cierre(dias[2], 103.5, dividendo=1.0)]}
    pct, fecha, por_pos = rs._diaria_cartera(
        movs, {}, {}, hoy, dias, niveles, cierres, con_por_pos=False)
    assert (pct, fecha) == ("-5.0000", date(2026, 12, 17))
    assert por_pos == {}


def test_serie_dia_festivo_entre_semana(cliente, monkeypatch) -> None:  # noqa: ANN001
    c, db = cliente
    _cartera_propia(db, estrategia_id=None)
    db.poner("from liga.compras where cartera_id = cast(:c as uuid)", [
        _fila(id="c1", cartera_id=CARTERA, ticker="AAPL", tipo="compra",
              acciones=Decimal("10"), precio=Decimal("100"), importe=None,
              fecha=date(2026, 12, 23), origen="manual"),
        _fila(id="c2", cartera_id=CARTERA, ticker="MSFT", tipo="compra",
              acciones=Decimal("10"), precio=Decimal("100"), importe=None,
              fecha=date(2026, 12, 25), origen="manual")])
    dias = [date(2026, 12, 23), date(2026, 12, 24)]
    cierres = {t: [precios.Cierre(d, 100.0) for d in dias] for t in ("AAPL", "MSFT", "SPY")}
    monkeypatch.setattr(rs, "_leer_cierres", lambda ts, desde, hasta: {
        t: cierres[t] for t in ts if t in cierres})
    vivo = {"AAPL": {"precio": Decimal("110"), "hoy_pct": Decimal("10")},
            "MSFT": {"precio": Decimal("95"), "hoy_pct": Decimal("-5")},
            "SPY": {"precio": Decimal("103"), "hoy_pct": Decimal("3")}}
    monkeypatch.setattr(rs, "_filas_vivas", lambda db_, ts: (vivo, "10:00"))
    monkeypatch.setattr(rs, "_ahora_ny",
                        lambda: datetime(2026, 12, 28, 10, 0, tzinfo=rs.TZ_NUEVA_YORK))
    sesiones_pedidas = []

    def intradia(tickers, sesion, ahora=None):  # noqa: ANN001, ANN202
        sesiones_pedidas.append(sesion)
        return {"AAPL": {"09:35": 105.0}, "MSFT": {"09:35": 90.0}, "SPY": {"09:35": 101.0}}

    monkeypatch.setattr(rs.diario, "intradia", intradia)
    datos = c.get(f"/liga/yo/seguimiento/carteras/{CARTERA}/serie?per=dia").json()
    assert sesiones_pedidas == [date(2026, 12, 28)]
    # Al cierre previo (24-dic) solo pesaba AAPL: la curva y la diaria cierran en +10 %.
    assert datos["t"] == ["09:30", "09:35", "10:00"]
    assert datos["c"] == ["0.0000", "5.0000", "10.0000"]
    assert datos["s"] == ["0.0000", "1.0000", "1.0000"]
    assert datos["d"] == ["2026-12-28"] * 3


def test_curva_dia_casos_trabajados() -> None:
    pesos = {"AAPL": Decimal(10), "MSFT": Decimal(10)}
    previo = {"AAPL": Decimal(100), "MSFT": Decimal(100)}
    barras = {"AAPL": {"10:00": Decimal(102), "16:00": Decimal(110)},
              "MSFT": {"16:00": Decimal(95)}}
    spy = {"10:00": Decimal(101), "16:00": Decimal(103)}
    c, s, t = rs._curva_intradia(pesos, previo, {}, barras, spy, Decimal(100),
                                 Decimal(0), Decimal("2.5000"), "16:00", "16:00")
    assert t == ["09:30", "10:00", "16:00"]
    assert c[0] == Decimal(0)
    # A las 10:00, B sin barra usa su cierre previo: (102 + 100) / 200 - 1 = +1 %.
    assert c[1] == Decimal("1.0")
    # A las 16:00 la curva cierra en la diaria compartida: +2,5 %.
    assert c[-1] == Decimal("2.5000")
    assert s[1] == Decimal("1.0") and s[-1] == Decimal("3.0")


def test_curva_dia_split_y_dividendo_ex() -> None:
    # Split 10 hoy: 1 accion previa de 1000 pasa a 10 de 100 en unidades de hoy.
    c, s, t = rs._curva_intradia(
        {"AAPL": Decimal(10)}, {"AAPL": Decimal(100)}, {"AAPL": Decimal(5)},
        {"AAPL": {"10:00": Decimal(110)}}, {}, None, Decimal(0), None, None, "16:00")
    assert t == ["09:30", "10:00"]
    # (110 + 5 de dividendo ex) / 100 - 1 = +15 %.
    assert c[-1] == Decimal("15.0")
    assert s == [Decimal(0), None]


def test_curva_dia_sin_barras_dos_puntos() -> None:
    c, s, t = rs._curva_intradia(
        {"AAPL": Decimal(10)}, {"AAPL": Decimal(100)}, {},
        {"AAPL": {}}, {}, Decimal(100), Decimal(0), Decimal("2.5000"), None, "16:00")
    assert c == [Decimal(0), Decimal("2.5000")]
    # Sin barras ni retorno diario conocido, el SPY queda vacio: nunca un cero falso.
    assert s == [Decimal(0), None]
    assert t == ["09:30", "16:00"]
    c2, s2, _t2 = rs._curva_intradia(
        {"AAPL": Decimal(10)}, {"AAPL": Decimal(100)}, {},
        {"AAPL": {}}, {}, Decimal(100), Decimal(0), Decimal("2.5000"), None, "16:00",
        spy_retorno_vivo=Decimal(3))
    assert c2 == c
    assert s2 == [Decimal(0), Decimal(3)]


def _dia_setup(cliente, monkeypatch, *, con_hoy_extra: bool = False):  # noqa: ANN001, ANN202
    c, db = cliente
    _cartera_propia(db, estrategia_id=None)
    compras = [
        _fila(id="c1", cartera_id=CARTERA, ticker="AAPL", tipo="compra",
              acciones=Decimal("10"), precio=Decimal("100"), importe=None,
              fecha=date(2026, 12, 15), origen="manual"),
        _fila(id="c2", cartera_id=CARTERA, ticker="MSFT", tipo="compra",
              acciones=Decimal("10"), precio=Decimal("100"), importe=None,
              fecha=date(2026, 12, 15), origen="manual")]
    if con_hoy_extra:
        compras.append(_fila(id="c3", cartera_id=CARTERA, ticker="AAPL", tipo="compra",
                             acciones=Decimal("100"), precio=Decimal("105"), importe=None,
                             fecha=date(2026, 12, 18), origen="manual"))
    db.poner("from liga.compras where cartera_id = cast(:c as uuid)", compras)
    dias = [date(2026, 12, 15), date(2026, 12, 16), date(2026, 12, 17)]
    cierres = {
        "AAPL": [precios.Cierre(d, 100.0) for d in dias],
        "MSFT": [precios.Cierre(d, 100.0) for d in dias],
        "SPY": [precios.Cierre(d, 100.0) for d in dias],
    }
    monkeypatch.setattr(rs, "_leer_cierres", lambda ts, desde, hasta: {
        t: cierres[t] for t in ts if t in cierres})
    vivo = {"AAPL": {"precio": Decimal("110"), "hoy_pct": Decimal("10"), "dividendo": None},
            "MSFT": {"precio": Decimal("95"), "hoy_pct": Decimal("-5"), "dividendo": None},
            "SPY": {"precio": Decimal("103"), "hoy_pct": Decimal("3"), "dividendo": None}}
    monkeypatch.setattr(rs, "_filas_vivas", lambda db_, ts, **_kw: (vivo, "10:00"))
    return c, db, vivo


def test_serie_dia_minuto_final_iguala_a_la_diaria(cliente, monkeypatch) -> None:  # noqa: ANN001
    c, _db, _vivo = _dia_setup(cliente, monkeypatch, con_hoy_extra=True)
    detalle = c.get(f"/liga/yo/seguimiento/carteras/{CARTERA}").json()
    assert detalle["dia_pct"] == "2.5000"
    pedidos = []

    def intradia(tickers, sesion, ahora=None):  # noqa: ANN001, ANN202
        pedidos.append((list(tickers), sesion))
        return {"AAPL": {"09:35": 101.0}, "MSFT": {"09:35": 100.0}, "SPY": {"09:35": 100.5}}

    monkeypatch.setattr(rs.diario, "intradia", intradia)
    datos = c.get(f"/liga/yo/seguimiento/carteras/{CARTERA}/serie?per=dia").json()
    # Una sola descarga agrupada, solo lo abierto al cierre previo mas el SPY.
    assert pedidos == [(["AAPL", "MSFT", "SPY"], date(2026, 12, 18))]
    assert datos["e"] == []
    assert datos["d"] == ["2026-12-18"] * len(datos["c"])
    assert len(datos["t"]) == len(datos["c"]) == len(datos["s"])
    # Lo comprado hoy no pesa: a las 09:35 la curva vale +0,5 % con las 10 acciones previas.
    assert datos["t"] == ["09:30", "09:35", "10:00"]
    assert datos["c"] == ["0.0000", "0.5000", "2.5000"]
    assert datos["c"][-1] == detalle["dia_pct"]
    assert datos["s"] == ["0.0000", "0.5000", "0.5000"]


def test_serie_dia_proveedor_caido_dos_puntos(cliente, monkeypatch) -> None:  # noqa: ANN001
    c, _db, _vivo = _dia_setup(cliente, monkeypatch)
    monkeypatch.setattr(rs.diario, "intradia", lambda tickers, sesion, ahora=None: {})
    datos = c.get(f"/liga/yo/seguimiento/carteras/{CARTERA}/serie?per=dia").json()
    assert datos["c"] == ["0.0000", "2.5000"]
    assert datos["t"] == ["09:30", "10:00"]
    # Sin intradia, el SPY usa su retorno diario vivo de la sesion: +3 %, nunca un cero falso.
    assert datos["s"] == ["0.0000", "3.0000"]
    assert datos["d"] == ["2026-12-18", "2026-12-18"]


def test_serie_dia_mercado_cerrado_ultima_sesion(cliente, monkeypatch) -> None:  # noqa: ANN001
    c, db, vivo = _dia_setup(cliente, monkeypatch)
    # Sabado 19-dic al mediodia de Nueva York: la sesion con datos es la del viernes 18.
    monkeypatch.setattr(rs, "_ahora_ny",
                        lambda: datetime(2026, 12, 19, 12, 0, tzinfo=rs.TZ_NUEVA_YORK))
    dias = [date(2026, 12, 15), date(2026, 12, 16), date(2026, 12, 17), date(2026, 12, 18)]
    cierres = {
        "AAPL": [precios.Cierre(d, 110.0 if d.day == 18 else 100.0) for d in dias],
        "MSFT": [precios.Cierre(d, 95.0 if d.day == 18 else 100.0) for d in dias],
        "SPY": [precios.Cierre(d, 103.0 if d.day == 18 else 100.0) for d in dias],
    }
    monkeypatch.setattr(rs, "_leer_cierres", lambda ts, desde, hasta: {
        t: cierres[t] for t in ts if t in cierres})
    for dato in vivo.values():
        dato["hoy_pct"] = None
    sesiones_pedidas = []

    def intradia(tickers, sesion, ahora=None):  # noqa: ANN001, ANN202
        sesiones_pedidas.append(sesion)
        return {"AAPL": {"15:55": 110.0}, "MSFT": {"15:55": 95.0}, "SPY": {"15:55": 103.0}}

    monkeypatch.setattr(rs.diario, "intradia", intradia)
    datos = c.get(f"/liga/yo/seguimiento/carteras/{CARTERA}/serie?per=dia").json()
    assert sesiones_pedidas == [date(2026, 12, 18)]
    assert datos["d"] == ["2026-12-18"] * len(datos["c"])
    assert datos["t"] == ["09:30", "15:55"]
    assert datos["c"] == ["0.0000", "2.5000"]
    assert datos["s"] == ["0.0000", "3.0000"]
    assert datos["inicio"] == "2026-12-18"


def test_serie_dia_recien_abierto_sin_precio_de_hoy(cliente, monkeypatch) -> None:  # noqa: ANN001
    c, _db, vivo = _dia_setup(cliente, monkeypatch)
    # Lunes 21-dic a las 09:31: el SPY ya cotiza hoy, las posiciones aun no.
    monkeypatch.setattr(rs, "_ahora_ny",
                        lambda: datetime(2026, 12, 21, 9, 31, tzinfo=rs.TZ_NUEVA_YORK))
    dias = [date(2026, 12, 15), date(2026, 12, 16), date(2026, 12, 17), date(2026, 12, 18)]
    finales = {"AAPL": 110.0, "MSFT": 95.0, "SPY": 103.0}
    cierres = {t: [precios.Cierre(d, fin if d.day == 18 else 100.0) for d in dias]
               for t, fin in finales.items()}
    monkeypatch.setattr(rs, "_leer_cierres", lambda ts, desde, hasta: {
        t: cierres[t] for t in ts if t in cierres})
    vivo["AAPL"]["hoy_pct"] = vivo["MSFT"]["hoy_pct"] = None
    barras = {date(2026, 12, 18): {"AAPL": {"15:55": 110.0}, "MSFT": {"15:55": 95.0},
                                   "SPY": {"15:55": 103.0}},
              date(2026, 12, 21): {"SPY": {"09:30": 102.0}}}
    monkeypatch.setattr(rs.diario, "intradia",
                        lambda tickers, sesion, ahora=None: barras[sesion])
    detalle = c.get(f"/liga/yo/seguimiento/carteras/{CARTERA}").json()
    datos = c.get(f"/liga/yo/seguimiento/carteras/{CARTERA}/serie?per=dia").json()
    # Cartera, S&P 500 y horas son de la misma sesion: la ultima completa.
    assert detalle["dia_fecha"] == datos["inicio"] == "2026-12-18"
    assert datos["d"] == ["2026-12-18"] * 2
    assert datos["t"] == ["09:30", "15:55"]
    assert datos["c"] == ["0.0000", detalle["dia_pct"]] == ["0.0000", "2.5000"]
    assert datos["s"] == ["0.0000", "3.0000"]


def test_ventana_ano_cartera_de_seis_semanas(cliente, monkeypatch) -> None:  # noqa: ANN001
    c, db = cliente
    monkeypatch.setattr(rs, "_filas_vivas", lambda db_, tickers: ({}, None))
    _cartera_propia(db, estrategia_id=None)
    db.poner("from liga.compras where cartera_id", [
        _fila(id="c1", ticker="NVDA", acciones=Decimal("10"), precio=Decimal("100"),
              fecha=date(2025, 11, 12), origen="manual")])
    dias = [date(2025, 11, 12) + timedelta(days=i) for i in range(43)]
    monkeypatch.setattr(rs, "_serie_cartera", lambda *a: (
        dias, [Decimal(i) for i in range(43)], []))
    monkeypatch.setattr(rs, "_serie_referencia", lambda *a: (
        [Decimal(i) / Decimal(2) for i in range(43)], []))
    datos = c.get(f"/liga/yo/seguimiento/carteras/{CARTERA}/serie?per=ano").json()
    # Seis semanas de cartera: el ano devuelve la curva entera desde la primera compra.
    assert len(datos["c"]) == 43
    assert datos["d"][0] == "2025-11-12"
    assert datos["d"][-1] == "2025-12-24"
    assert datos["c"][-1] == "42.0000"
    assert datos["t"] == []


def test_intradia_cache_agrupada_y_tiempos(monkeypatch) -> None:  # noqa: ANN001
    desde = diario.precios
    pedidos = []

    def descargar_intradia(tickers, sesion):  # noqa: ANN001, ANN202
        pedidos.append((list(tickers), sesion))
        return {t: {"10:00": 101.0} for t in tickers}

    monkeypatch.setattr(desde, "descargar_intradia", descargar_intradia)
    diario.olvidar_vivo()
    reloj = [1000.0]
    abierto = datetime(2026, 12, 18, 10, 0, tzinfo=diario.calendario.TZ_NUEVA_YORK)
    sesion = date(2026, 12, 18)
    diario.intradia(["AAPL", "MSFT", "SPY"], sesion, ahora=abierto, reloj=lambda: reloj[0])
    diario.intradia(["AAPL", "MSFT"], sesion, ahora=abierto, reloj=lambda: reloj[0])
    assert pedidos == [(["AAPL", "MSFT", "SPY"], sesion)]
    reloj[0] += 61
    diario.intradia(["AAPL"], sesion, ahora=abierto, reloj=lambda: reloj[0])
    assert len(pedidos) == 2
    cerrado = datetime(2026, 12, 18, 17, 0, tzinfo=diario.calendario.TZ_NUEVA_YORK)
    reloj[0] += 100000
    diario.intradia(["AAPL"], sesion, ahora=cerrado, reloj=lambda: reloj[0])
    diario.intradia(["AAPL"], sesion, ahora=cerrado, reloj=lambda: reloj[0] + 100000)
    assert len(pedidos) == 3
    diario.intradia(["AAPL"], date(2026, 12, 21), ahora=cerrado, reloj=lambda: reloj[0])
    assert len(pedidos) == 4


def test_intradia_proveedor_roto_no_lanza(monkeypatch) -> None:  # noqa: ANN001
    def roto(tickers, sesion):  # noqa: ANN001, ANN202
        raise RuntimeError("sin red")

    monkeypatch.setattr(diario.precios, "descargar_intradia", roto)
    diario.olvidar_vivo()
    assert diario.intradia(["AAPL"], date(2026, 12, 18)) == {}


def test_dia_usd_casos_trabajados(cliente, monkeypatch) -> None:  # noqa: ANN001
    # A 10 a 110 (+10 %) y B 10 a 95 (-5 %): +100, -50, cartera +50 con dia_pct +2,5.
    # Las 100 acciones de A compradas hoy no cuentan, como en la diaria.
    c, db, _vivo = _dia_setup(cliente, monkeypatch, con_hoy_extra=True)
    detalle = c.get(f"/liga/yo/seguimiento/carteras/{CARTERA}").json()
    assert detalle["dia_pct"] == "2.5000"
    assert detalle["dia_usd"] == "50"
    por_ticker = {p["ticker"]: p for p in detalle["posiciones"]}
    assert por_ticker["AAPL"]["dia_pct"] == "10.0000"
    assert por_ticker["AAPL"]["dia_usd"] == "100"
    assert por_ticker["MSFT"]["dia_pct"] == "-5.0000"
    assert por_ticker["MSFT"]["dia_usd"] == "-50"
    # La serie del detalle (total) ya incluye hoy: valor vivo 13.050 menos compras 12.500.
    assert detalle["serie"]["ganancia"] == "550"
    assert detalle["serie"]["c"][-1] == "2.5000"
    assert detalle["serie"]["d"][-1] == "2026-12-18"
    db.poner("from liga.carteras_propias where usuario_id", [
        _fila(id=CARTERA, nombre="Mi cartera", estrategia_id=None)])
    db.poner("from liga.compras p join liga.carteras_propias c", [
        _fila(id="c1", cartera_id=CARTERA, ticker="AAPL", tipo="compra",
              acciones=Decimal("10"), precio=Decimal("100"), importe=None,
              fecha=date(2026, 12, 15), origen="manual"),
        _fila(id="c2", cartera_id=CARTERA, ticker="MSFT", tipo="compra",
              acciones=Decimal("10"), precio=Decimal("100"), importe=None,
              fecha=date(2026, 12, 15), origen="manual"),
        _fila(id="c3", cartera_id=CARTERA, ticker="AAPL", tipo="compra",
              acciones=Decimal("100"), precio=Decimal("105"), importe=None,
              fecha=date(2026, 12, 18), origen="manual")])
    db.poner("from liga.listas_seguimiento", [])
    resumen = c.get("/liga/yo/seguimiento").json()
    assert resumen["carteras"][0]["dia_usd"] == "50"
    monkeypatch.setattr(rs.diario, "intradia", lambda tickers, sesion, ahora=None: {
        "AAPL": {"09:35": 101.0}, "MSFT": {"09:35": 100.0}, "SPY": {"09:35": 100.5}})
    serie_dia = c.get(f"/liga/yo/seguimiento/carteras/{CARTERA}/serie?per=dia").json()
    assert serie_dia["ganancia"] == "50"
    serie_total = c.get(f"/liga/yo/seguimiento/carteras/{CARTERA}/serie?per=total").json()
    assert serie_total["ganancia"] == "550"
    assert serie_total["c"][-1] == "2.5000"


def test_dia_usd_mercado_cerrado_ultima_sesion(cliente, monkeypatch) -> None:  # noqa: ANN001
    c, db = cliente
    _cartera_propia(db, estrategia_id=None)
    db.poner("from liga.compras where cartera_id = cast(:c as uuid)", [
        _fila(id="c1", cartera_id=CARTERA, ticker="AAPL", tipo="compra",
              acciones=Decimal("10"), precio=Decimal("100"), importe=None,
              fecha=date(2026, 12, 15), origen="manual")])
    dias = [date(2026, 12, 15), date(2026, 12, 16), date(2026, 12, 17)]
    cierres = {
        "AAPL": [precios.Cierre(dias[0], 100.0), precios.Cierre(dias[1], 110.0),
                 precios.Cierre(dias[2], 104.5)],
        "SPY": [precios.Cierre(d, 100.0) for d in dias],
    }
    monkeypatch.setattr(rs, "_leer_cierres", lambda ts, desde, hasta: {
        t: cierres[t] for t in ts if t in cierres})
    monkeypatch.setattr(rs, "_filas_vivas", lambda db_, ts: (
        {"AAPL": {"precio": Decimal("104.5"), "hoy_pct": None}}, "10:00"))
    detalle = c.get(f"/liga/yo/seguimiento/carteras/{CARTERA}").json()
    # Ultima sesion: 10 a 110 el dia previo y -5 % el ultimo: -55 de dinero.
    assert detalle["dia_pct"] == "-5.0000"
    assert detalle["dia_usd"] == "-55"
    assert detalle["posiciones"][0]["dia_usd"] == "-55"


def test_dia_usd_nulo_si_dia_pct_nulo(cliente, monkeypatch) -> None:  # noqa: ANN001
    c, db = cliente
    _cartera_propia(db, estrategia_id=None)
    db.poner("from liga.compras where cartera_id = cast(:c as uuid)", [
        _fila(id="c1", cartera_id=CARTERA, ticker="AAPL", tipo="compra",
              acciones=Decimal("10"), precio=Decimal("100"), importe=None,
              fecha=date(2026, 12, 18), origen="manual")])
    monkeypatch.setattr(rs, "_leer_cierres", lambda ts, desde, hasta: {
        "SPY": [precios.Cierre(date(2026, 12, 17), 100.0)]})
    monkeypatch.setattr(rs, "_filas_vivas", lambda db_, ts: (
        {"AAPL": {"precio": Decimal("110"), "hoy_pct": Decimal("10")}}, "10:00"))
    detalle = c.get(f"/liga/yo/seguimiento/carteras/{CARTERA}").json()
    # Todo comprado hoy: sin cierre previo no hay diaria ni dinero del dia.
    assert detalle["dia_pct"] is None
    assert detalle["dia_usd"] is None
    assert detalle["posiciones"][0]["dia_pct"] == "10.0000"
    assert detalle["posiciones"][0]["dia_usd"] is None


def _pos_ganancia(ticker, movs):  # noqa: ANN001, ANN202
    return {"ticker": ticker, "acciones": "0", "movimientos": [
        {"tipo": t, "fecha": f, "acciones": Decimal(str(a)) if a is not None else None,
         "precio": Decimal(str(p)) if p is not None else None,
         "importe": Decimal(str(p)) if t == "dividendo" else None}
        for t, f, a, p in movs]}


def _serie_ganancia(monkeypatch, posiciones, cierres, per, splits=None):  # noqa: ANN001, ANN202
    monkeypatch.setattr(rs, "_hoy_ny", lambda: date(2026, 12, 21))
    dias = [date(2026, 12, 14) + timedelta(days=i) for i in range(8)]
    con_spy = {**cierres, "SPY": [precios.Cierre(d, 100.0) for d in dias]}
    return rs._series_para(None, dias[0], posiciones, None, per=per,
                           cierres_precargados=con_spy,
                           splits_precargados=splits or {})


def _cierres_dias(valores):  # noqa: ANN001, ANN202
    return [precios.Cierre(date(2026, 12, 14) + timedelta(days=i), v)
            for i, v in enumerate(valores)]


def test_ganancia_semana_compra_tras_la_base(monkeypatch) -> None:  # noqa: ANN001
    # Base 1000, compra 500 mas en la ventana, valor final 1600: +100.
    posiciones = [_pos_ganancia("AAPL", [
        ("compra", date(2026, 12, 14), 10, 100), ("compra", date(2026, 12, 17), 10, 50)])]
    cierres = {"AAPL": _cierres_dias([100, 100, 100, 100, 100, 100, 100, 80])}
    out = _serie_ganancia(monkeypatch, posiciones, cierres, "semana")
    assert out["ganancia"] == "100"


def test_ganancia_semana_venta_en_la_ventana(monkeypatch) -> None:  # noqa: ANN001
    # Base 1000, venta de 300 en la ventana, valor final 800: +100.
    posiciones = [_pos_ganancia("AAPL", [
        ("compra", date(2026, 12, 14), 10, 100), ("venta", date(2026, 12, 17), 2, 150)])]
    cierres = {"AAPL": _cierres_dias([100] * 8)}
    out = _serie_ganancia(monkeypatch, posiciones, cierres, "semana")
    assert out["ganancia"] == "100"


def test_ganancia_semana_dividendo_en_la_ventana(monkeypatch) -> None:  # noqa: ANN001
    # Sin cambios de precio: el dividendo de 10 de la ventana es toda la ganancia.
    posiciones = [_pos_ganancia("AAPL", [
        ("compra", date(2026, 12, 14), 10, 100),
        ("dividendo", date(2026, 12, 17), None, 10)])]
    cierres = {"AAPL": _cierres_dias([100] * 8)}
    out = _serie_ganancia(monkeypatch, posiciones, cierres, "semana")
    assert out["ganancia"] == "10"


def test_ganancia_total_iguala_la_suma_de_resultados(monkeypatch) -> None:  # noqa: ANN001
    posiciones = [
        _pos_ganancia("AAPL", [
            ("compra", date(2026, 12, 14), 10, 100), ("venta", date(2026, 12, 17), 4, 120),
            ("dividendo", date(2026, 12, 18), None, 15),
            ("compra", date(2026, 12, 19), 2, 90)]),
        _pos_ganancia("MSFT", [("compra", date(2026, 12, 14), 5, 20)]),
    ]
    # AAPL: 8 a 110 = 880 - 1180 de compras + 480 de ventas + 15 = +195. MSFT: +50.
    cierres = {"AAPL": _cierres_dias([100, 100, 100, 100, 100, 100, 100, 110]),
               "MSFT": _cierres_dias([20, 20, 20, 20, 20, 20, 20, 30])}
    out = _serie_ganancia(monkeypatch, posiciones, cierres, "total")
    assert out["ganancia"] == "245"


def test_ganancia_split_en_la_ventana(monkeypatch) -> None:  # noqa: ANN001
    posiciones = [_pos_ganancia("AAPL", [("compra", date(2026, 12, 14), 10, 100)])]
    # Split 2:1 el 17: el cierre pasa de 100 a 50 y acaba en 55; 20 a 55 = 1100.
    cierres = {"AAPL": _cierres_dias([100, 100, 100, 50, 50, 50, 50, 55])}
    out = _serie_ganancia(monkeypatch, posiciones, cierres, "semana",
                          splits={"AAPL": [(date(2026, 12, 17), Decimal(2))]})
    assert out["ganancia"] == "100"


def test_ganancia_sin_cierre_base_de_lo_tenido_es_nula(monkeypatch) -> None:  # noqa: ANN001
    posiciones = [_pos_ganancia("AAPL", [("compra", date(2026, 12, 14), 10, 100)])]
    # AAPL sale a bolsa el 17: tenida en la base sin cierre en la base, sin inventar.
    cierres = {"AAPL": [precios.Cierre(date(2026, 12, 17) + timedelta(days=i), 100.0)
                        for i in range(5)]}
    out = _serie_ganancia(monkeypatch, posiciones, cierres, "semana")
    assert out["ganancia"] is None


def test_ganancia_ticker_sin_precio_queda_fuera(monkeypatch) -> None:  # noqa: ANN001
    posiciones = [
        _pos_ganancia("AAPL", [
            ("compra", date(2026, 12, 14), 10, 100), ("compra", date(2026, 12, 17), 10, 50)]),
        _pos_ganancia("MSFT", [("compra", date(2026, 12, 17), 10, 100)]),
    ]
    cierres = {"AAPL": _cierres_dias([100, 100, 100, 100, 100, 100, 100, 80]), "MSFT": []}
    out = _serie_ganancia(monkeypatch, posiciones, cierres, "semana")
    # MSFT no tiene precio: fuera de los dos lados, la ganancia sigue siendo la de AAPL.
    assert out["ganancia"] == "100"
    assert "MSFT" in out["excluidas"]


def _vivo_hoy(precio, hoy_pct, dia, dividendo=None):  # noqa: ANN001, ANN202
    return {"precio": Decimal(str(precio)),
            "hoy_pct": Decimal(str(hoy_pct)) if hoy_pct is not None else None,
            "dia": dia, "dividendo": Decimal(str(dividendo)) if dividendo is not None else None}


def _serie_viva(monkeypatch, posiciones, cierres, vivo, per="total", estrategia_id=None,  # noqa: ANN001, ANN202
                splits=None):
    # Curva guardada hasta el 20-dic; hoy es el 21 con mercado abierto.
    monkeypatch.setattr(rs, "_hoy_ny", lambda: date(2026, 12, 21))
    dias = [date(2026, 12, 14) + timedelta(days=i) for i in range(7)]
    con_spy = dict(cierres)
    if not con_spy.get("SPY"):
        con_spy["SPY"] = [precios.Cierre(d, 100.0) for d in dias]
    return rs._series_para(None, dias[0], posiciones, estrategia_id, per=per,
                           cierres_precargados=con_spy, splits_precargados=splits or {},
                           vivo=vivo)


def _cierres_hasta_20(valores):  # noqa: ANN001, ANN202
    return [precios.Cierre(date(2026, 12, 14) + timedelta(days=i), v)
            for i, v in enumerate(valores)]


def test_hoy_en_total_encadena_c_s_y_ganancia(monkeypatch) -> None:  # noqa: ANN001
    # Caso 1: cierre 110 (+10 %) y vivo 121 (+10 % hoy): ALL cierra en +21 % y gana 210.
    posiciones = [_pos_ganancia("AAPL", [("compra", date(2026, 12, 14), 10, 100)])]
    cierres = {"AAPL": _cierres_hasta_20([100, 102, 104, 106, 108, 109, 110]),
               "SPY": []}
    spy_cierres = [precios.Cierre(date(2026, 12, 14) + timedelta(days=i), 100.0)
                   for i in range(6)] + [precios.Cierre(date(2026, 12, 20), 102.0)]
    cierres["SPY"] = spy_cierres
    vivo = {"AAPL": _vivo_hoy(121, 10, date(2026, 12, 21)),
            "SPY": _vivo_hoy("103.02", 1, date(2026, 12, 21))}
    monkeypatch.setattr(rs, "_hoy_ny", lambda: date(2026, 12, 21))
    dias = [date(2026, 12, 14) + timedelta(days=i) for i in range(7)]
    out = rs._series_para(None, dias[0], posiciones, None, per="total",
                          cierres_precargados=cierres, splits_precargados={}, vivo=vivo)
    assert len(out["c"]) == 8
    assert out["d"][-1] == "2026-12-21"
    assert out["c"][-2] == "10.0000"
    assert out["c"][-1] == "21.0000"
    # SPY guardado +2 % y hoy +1 %: 1,02 x 1,01 - 1 = 3,0200.
    assert out["s"][-1] == "3.0200"
    assert out["ganancia"] == "210"
    semana = rs._series_para(None, dias[0], posiciones, None, per="semana",
                             cierres_precargados=cierres, splits_precargados={}, vivo=vivo)
    assert semana["c"][-1] == "21.0000"
    assert semana["ganancia"] == "210"


def test_hoy_ya_guardado_no_se_cuenta_dos_veces(monkeypatch) -> None:  # noqa: ANN001
    # Caso 2: el cierre de hoy ya esta guardado; el punto de hoy sale una sola vez.
    posiciones = [_pos_ganancia("AAPL", [("compra", date(2026, 12, 14), 10, 100)])]
    cierres = {"AAPL": _cierres_hasta_20([100, 102, 104, 106, 108, 109, 110])
               + [precios.Cierre(date(2026, 12, 21), 121.0)],
               "SPY": [precios.Cierre(date(2026, 12, 14) + timedelta(days=i), 100.0)
                       for i in range(6)]
               + [precios.Cierre(date(2026, 12, 20), 102.0),
                  precios.Cierre(date(2026, 12, 21), 103.02)]}
    vivo = {"AAPL": _vivo_hoy(121, 10, date(2026, 12, 21)),
            "SPY": _vivo_hoy("103.02", 1, date(2026, 12, 21))}
    monkeypatch.setattr(rs, "_hoy_ny", lambda: date(2026, 12, 21))
    dias = [date(2026, 12, 14) + timedelta(days=i) for i in range(7)]
    out = rs._series_para(None, dias[0], posiciones, None, per="total",
                          cierres_precargados=cierres, splits_precargados={}, vivo=vivo)
    assert len(out["c"]) == 8
    assert out["c"][-1] == "21.0000"
    assert out["s"][-1] == "3.0200"
    assert out["ganancia"] == "210"


def test_hoy_sin_barra_viva_no_anade_punto(monkeypatch) -> None:  # noqa: ANN001
    # Caso 3: sin barra de hoy en lo tenido, la salida es la guardada de siempre.
    posiciones = [_pos_ganancia("AAPL", [("compra", date(2026, 12, 14), 10, 100)])]
    cierres = {"AAPL": _cierres_hasta_20([100, 102, 104, 106, 108, 109, 110])}
    vivo = {"AAPL": _vivo_hoy(110, None, date(2026, 12, 20)),
            "SPY": _vivo_hoy(102, None, date(2026, 12, 20))}
    out = _serie_viva(monkeypatch, posiciones, cierres, vivo)
    assert len(out["c"]) == 7
    assert out["d"][-1] == "2026-12-20"
    assert out["c"][-1] == "10.0000"
    assert out["ganancia"] == "100"


def test_hoy_comprado_hoy_suma_en_ganancia_sin_pesar_en_c(monkeypatch) -> None:  # noqa: ANN001
    # Caso 4: 5 de B compradas hoy a 50 y vivas a 55: +25 en ganancia, nada en la curva de hoy.
    posiciones = [
        _pos_ganancia("AAPL", [("compra", date(2026, 12, 14), 10, 100)]),
        _pos_ganancia("MSFT", [("compra", date(2026, 12, 21), 5, 50)]),
    ]
    cierres = {"AAPL": _cierres_hasta_20([100, 102, 104, 106, 108, 109, 110]), "MSFT": []}
    vivo = {"AAPL": _vivo_hoy(121, 10, date(2026, 12, 21)),
            "MSFT": _vivo_hoy(55, 10, date(2026, 12, 21)),
            "SPY": _vivo_hoy("103.02", 1, date(2026, 12, 21))}
    out = _serie_viva(monkeypatch, posiciones, cierres, vivo)
    assert out["c"][-1] == "21.0000"
    assert out["ganancia"] == "235"


def test_hoy_exdividendo_hoy_cero_y_ganancia_como_en_posiciones(monkeypatch) -> None:  # noqa: ANN001
    # Caso 5: ex-div 1 hoy, vivo 109 tras cierre 110: hoy 0 % por la diaria con dividendo.
    # Ganancia: 1090 - 1000 = +90, sin contar el dividendo no anotado, como en posiciones.
    posiciones = [_pos_ganancia("AAPL", [("compra", date(2026, 12, 14), 10, 100)])]
    cierres = {"AAPL": _cierres_hasta_20([100, 102, 104, 106, 108, 109, 110])}
    vivo = {"AAPL": _vivo_hoy(109, 0, date(2026, 12, 21), dividendo=1),
            "SPY": _vivo_hoy(102, 0, date(2026, 12, 21))}
    out = _serie_viva(monkeypatch, posiciones, cierres, vivo)
    assert out["c"][-1] == out["c"][-2] == "10.0000"
    assert out["ganancia"] == "90"


def test_hoy_split_hoy_cero_y_ganancia_igual(monkeypatch) -> None:  # noqa: ANN001
    # Caso 6: split 2:1 hoy, vivo 55 tras cierre 110: hoy 0 % y la ganancia no se mueve.
    posiciones = [_pos_ganancia("AAPL", [("compra", date(2026, 12, 14), 10, 100)])]
    cierres = {"AAPL": _cierres_hasta_20([100, 102, 104, 106, 108, 109, 110])}
    vivo = {"AAPL": _vivo_hoy(55, 0, date(2026, 12, 21)),
            "SPY": _vivo_hoy(102, 0, date(2026, 12, 21))}
    out = _serie_viva(monkeypatch, posiciones, cierres, vivo,
                      splits={"AAPL": [(date(2026, 12, 21), Decimal(2))]})
    assert out["c"][-1] == out["c"][-2] == "10.0000"
    assert out["ganancia"] == "100"


def test_hoy_vendido_todo_ayer_no_anade_punto(monkeypatch) -> None:  # noqa: ANN001
    # Caso 7: venta total en la ultima sesion guardada; hoy no hay nada que encadenar.
    posiciones = [_pos_ganancia("AAPL", [
        ("compra", date(2026, 12, 14), 10, 100), ("venta", date(2026, 12, 20), 10, 110)])]
    cierres = {"AAPL": _cierres_hasta_20([100, 102, 104, 106, 108, 109, 110])}
    vivo = {"AAPL": _vivo_hoy(110, None, date(2026, 12, 20)),
            "SPY": _vivo_hoy(102, None, date(2026, 12, 20))}
    out = _serie_viva(monkeypatch, posiciones, cierres, vivo)
    assert len(out["c"]) == 7
    assert out["c"][-1] == "10.0000"
    assert out["ganancia"] == "100"


def test_hoy_estrategia_sin_precio_vivo_e_vacia(monkeypatch) -> None:  # noqa: ANN001
    # Caso 8: sin precio vivo de la estrategia, su ultimo punto va vacio; c y s si van.
    posiciones = [_pos_ganancia("AAPL", [("compra", date(2026, 12, 14), 10, 100)])]
    cierres = {"AAPL": _cierres_hasta_20([100, 102, 104, 106, 108, 109, 110]),
               "SPY": [precios.Cierre(date(2026, 12, 14) + timedelta(days=i), 100.0)
                       for i in range(6)] + [precios.Cierre(date(2026, 12, 20), 102.0)]}
    vivo = {"AAPL": _vivo_hoy(121, 10, date(2026, 12, 21)),
            "SPY": _vivo_hoy("103.02", 1, date(2026, 12, 21))}
    monkeypatch.setattr(rs, "_serie_referencia", lambda *a, **k: (
        [Decimal(0)] * 6 + [Decimal(2)], [Decimal(i * 3) for i in range(7)]))
    monkeypatch.setattr(rs, "_posiciones_estrategia", lambda db, e: (
        [("AAPL", Decimal(50)), ("NVDA", Decimal(50))], date(2026, 12, 18)))
    monkeypatch.setattr(rs, "_posiciones_vigentes", lambda db, e, sesion: (
        [("AAPL", Decimal(50)), ("NVDA", Decimal(50))], date(2026, 12, 18)))
    monkeypatch.setattr(rs, "_leer_cierres", lambda ts, desde, hasta: {
        "AAPL": [precios.Cierre(date(2026, 12, 18), 110.0)],
        "NVDA": [precios.Cierre(date(2026, 12, 18), 110.0)]})
    monkeypatch.setattr(rs, "_filas_vivas", lambda db_, tickers: (dict(vivo), "10:00"))
    out = _serie_viva(monkeypatch, posiciones, cierres, vivo, estrategia_id="est1")
    assert out["c"][-1] == "21.0000"
    assert out["s"][-1] == "3.0200"
    assert len(out["e"]) == len(out["c"]) == 8
    assert out["e"][-1] == ""


def test_hoy_estrategia_con_precio_vivo_encadena(monkeypatch) -> None:  # noqa: ANN001
    posiciones = [_pos_ganancia("AAPL", [("compra", date(2026, 12, 14), 10, 100)])]
    cierres = {"AAPL": _cierres_hasta_20([100, 102, 104, 106, 108, 109, 110])}
    vivo = {"AAPL": _vivo_hoy(121, 10, date(2026, 12, 21)),
            "NVDA": _vivo_hoy(121, 10, date(2026, 12, 21)),
            "SPY": _vivo_hoy("103.02", 1, date(2026, 12, 21))}
    monkeypatch.setattr(rs, "_serie_referencia", lambda *a, **k: (
        [Decimal(i) for i in range(7)], [Decimal(20)] * 7))
    monkeypatch.setattr(rs, "_posiciones_estrategia", lambda db, e: (
        [("AAPL", Decimal(50)), ("NVDA", Decimal(50))], date(2026, 12, 18)))
    monkeypatch.setattr(rs, "_posiciones_vigentes", lambda db, e, sesion: (
        [("AAPL", Decimal(50)), ("NVDA", Decimal(50))], date(2026, 12, 18)))
    monkeypatch.setattr(rs, "_leer_cierres", lambda ts, desde, hasta: {
        "AAPL": [precios.Cierre(date(2026, 12, 18), 110.0)],
        "NVDA": [precios.Cierre(date(2026, 12, 18), 110.0)]})
    out = _serie_viva(monkeypatch, posiciones, cierres, vivo, estrategia_id="est1")
    # Estrategia guardada en +20 % y hoy +10 % en sus dos tickers: 1,20 x 1,10 - 1 = 32 %.
    assert out["e"][-1] == "32.0000"


def test_cierre_sesion_real_y_horario_de_mercado() -> None:
    assert diario.cierre_sesion(date(2026, 11, 27)) == time(13, 0)
    assert diario.cierre_sesion(date(2026, 12, 24)) == time(13, 0)
    assert diario.cierre_sesion(date(2026, 12, 18)) == time(16, 0)
    assert diario.cierre_sesion(date(2026, 12, 25)) == time(16, 0)
    ny = diario.calendario.TZ_NUEVA_YORK
    assert diario._horario_de_mercado(datetime(2026, 11, 27, 12, 0, tzinfo=ny))
    assert not diario._horario_de_mercado(datetime(2026, 11, 27, 14, 0, tzinfo=ny))
    assert diario._horario_de_mercado(datetime(2026, 12, 18, 15, 0, tzinfo=ny))
    assert not diario._horario_de_mercado(datetime(2026, 12, 18, 17, 0, tzinfo=ny))


def test_serie_dia_jornada_corta_sin_punto_extra(cliente, monkeypatch) -> None:  # noqa: ANN001
    c, db = cliente
    _cartera_propia(db, estrategia_id=None)
    db.poner("from liga.compras where cartera_id = cast(:c as uuid)", [
        _fila(id="c1", cartera_id=CARTERA, ticker="AAPL", tipo="compra",
              acciones=Decimal("10"), precio=Decimal("100"), importe=None,
              fecha=date(2026, 11, 25), origen="manual"),
        _fila(id="c2", cartera_id=CARTERA, ticker="MSFT", tipo="compra",
              acciones=Decimal("10"), precio=Decimal("100"), importe=None,
              fecha=date(2026, 11, 25), origen="manual")])
    dias = [date(2026, 11, 25), date(2026, 11, 26)]
    cierres = {t: [precios.Cierre(d, 100.0) for d in dias] for t in ("AAPL", "MSFT", "SPY")}
    monkeypatch.setattr(rs, "_leer_cierres", lambda ts, desde, hasta: {
        t: cierres[t] for t in ts if t in cierres})
    vivo = {"AAPL": _vivo_hoy(110, 10, date(2026, 11, 27)),
            "MSFT": _vivo_hoy(95, -5, date(2026, 11, 27)),
            "SPY": _vivo_hoy(103, 3, date(2026, 11, 27))}
    monkeypatch.setattr(rs, "_filas_vivas", lambda db_, ts: (vivo, "14:00"))
    # 27-nov-2026 cierra a las 13:00 NY: a las 14:00 la sesion ya termino.
    monkeypatch.setattr(rs, "_ahora_ny",
                        lambda: datetime(2026, 11, 27, 14, 0, tzinfo=rs.TZ_NUEVA_YORK))
    barras = {"AAPL": {"12:55": 110.0}, "MSFT": {"12:55": 95.0}, "SPY": {"12:55": 103.0}}
    monkeypatch.setattr(rs.diario, "intradia", lambda tickers, sesion, ahora=None: barras)
    datos = c.get(f"/liga/yo/seguimiento/carteras/{CARTERA}/serie?per=dia").json()
    assert datos["t"] == ["09:30", "12:55"]
    assert datos["c"] == ["0.0000", "2.5000"]
    assert datos["s"] == ["0.0000", "3.0000"]
    assert datos["d"] == ["2026-11-27"] * 2
    # Sin barras, la hora final es el cierre real de la sesion corta: 13:00.
    barras.clear()
    datos2 = c.get(f"/liga/yo/seguimiento/carteras/{CARTERA}/serie?per=dia").json()
    assert datos2["t"] == ["09:30", "13:00"]
    assert datos2["c"] == ["0.0000", "2.5000"]
    assert datos2["s"] == ["0.0000", "3.0000"]


def test_serie_dia_sin_barras_spy_desde_el_cierre_guardado(cliente, monkeypatch) -> None:  # noqa: ANN001
    c, db, vivo = _dia_setup(cliente, monkeypatch)
    monkeypatch.setattr(rs, "_ahora_ny",
                        lambda: datetime(2026, 12, 19, 12, 0, tzinfo=rs.TZ_NUEVA_YORK))
    dias = [date(2026, 12, 15), date(2026, 12, 16), date(2026, 12, 17), date(2026, 12, 18)]
    cierres = {
        "AAPL": [precios.Cierre(d, 110.0 if d.day == 18 else 100.0) for d in dias],
        "MSFT": [precios.Cierre(d, 95.0 if d.day == 18 else 100.0) for d in dias],
        "SPY": [precios.Cierre(d, 103.0 if d.day == 18 else 100.0) for d in dias],
    }
    monkeypatch.setattr(rs, "_leer_cierres", lambda ts, desde, hasta: {
        t: cierres[t] for t in ts if t in cierres})
    for dato in vivo.values():
        dato["hoy_pct"] = None
    monkeypatch.setattr(rs.diario, "intradia", lambda tickers, sesion, ahora=None: {})
    datos = c.get(f"/liga/yo/seguimiento/carteras/{CARTERA}/serie?per=dia").json()
    # Mercado cerrado: el SPY sale de su cierre guardado del viernes (+3 %), no de un cero.
    assert datos["c"] == ["0.0000", "2.5000"]
    assert datos["s"] == ["0.0000", "3.0000"]
    assert datos["t"] == ["09:30", "16:00"]


def test_serie_dia_sin_barras_spy_desconocido_vacio(cliente, monkeypatch) -> None:  # noqa: ANN001
    c, _db, vivo = _dia_setup(cliente, monkeypatch)
    vivo["SPY"]["hoy_pct"] = None
    monkeypatch.setattr(rs.diario, "intradia", lambda tickers, sesion, ahora=None: {})
    datos = c.get(f"/liga/yo/seguimiento/carteras/{CARTERA}/serie?per=dia").json()
    # Ni retorno vivo ni cierre guardado de hoy para el SPY: vacio, nunca 0,0000 falso.
    assert datos["c"] == ["0.0000", "2.5000"]
    assert datos["s"] == ["0.0000", ""]


def test_serie_dia_suelta_conexion_antes_de_la_red(cliente, monkeypatch) -> None:  # noqa: ANN001
    c, db, vivo = _dia_setup(cliente, monkeypatch)
    estados = []

    def filas(db_, tickers):  # noqa: ANN001, ANN202
        estados.append(("vivo", db_.released))
        return vivo, "10:00"

    monkeypatch.setattr(rs, "_filas_vivas", filas)

    def intradia(tickers, sesion, ahora=None):  # noqa: ANN001, ANN202
        estados.append(("intradia", db.released))
        return {}

    monkeypatch.setattr(rs.diario, "intradia", intradia)
    datos = c.get(f"/liga/yo/seguimiento/carteras/{CARTERA}/serie?per=dia").json()
    assert datos["c"] == ["0.0000", "2.5000"]
    assert estados == [("vivo", True), ("intradia", True)]


def test_detalle_suelta_conexion_antes_de_vivo(cliente, monkeypatch) -> None:  # noqa: ANN001
    c, _db, vivo = _dia_setup(cliente, monkeypatch)
    sueltos = []

    def filas(db_, tickers):  # noqa: ANN001, ANN202
        sueltos.append(db_.released)
        return vivo, "10:00"

    monkeypatch.setattr(rs, "_filas_vivas", filas)
    datos = c.get(f"/liga/yo/seguimiento/carteras/{CARTERA}").json()
    assert datos["dia_pct"] == "2.5000"
    assert sueltos == [True]


def test_resumen_suelta_conexion_antes_de_vivo(cliente, monkeypatch) -> None:  # noqa: ANN001
    c, db = cliente
    db.poner("from liga.carteras_propias where usuario_id", [
        _fila(id=CARTERA, nombre="Mi cartera", estrategia_id=None)])
    db.poner("from liga.compras p join liga.carteras_propias c", [
        _fila(cartera_id=CARTERA, ticker="NVDA", acciones=Decimal("10"),
              fecha=date(2026, 12, 15))])
    db.poner("from liga.listas_seguimiento", [])
    sueltos = []

    def en_cache(tickers):  # noqa: ANN001, ANN202
        sueltos.append(db.released)
        d18 = date(2026, 12, 18)
        return {"NVDA": [precios.Cierre(d18, 101.5)], "SPY": [precios.Cierre(d18, 100.0)]}

    monkeypatch.setattr(diario, "cotizaciones_en_cache", en_cache)
    monkeypatch.setattr(diario, "lanzar_cotizaciones", lambda tickers: None)
    monkeypatch.setattr(rs, "_leer_cierres", lambda *a: {})
    datos = c.get("/liga/yo/seguimiento").json()
    assert datos["carteras"][0]["id"] == CARTERA
    assert sueltos == [True]


def _estrategia_hoy(monkeypatch, est_posiciones, est_cierres, vivo_est):  # noqa: ANN001, ANN202
    # Cartera propia con punto vivo de hoy; lo que manda es el retorno de la estrategia.
    posiciones = [_pos_ganancia("AAPL", [("compra", date(2026, 12, 14), 10, 100)])]
    cierres = {"AAPL": _cierres_hasta_20([100] * 7)}
    vivo = {"AAPL": _vivo_hoy(121, 10, date(2026, 12, 21)),
            "SPY": _vivo_hoy(102, 0, date(2026, 12, 21)), **vivo_est}
    monkeypatch.setattr(rs, "_serie_referencia", lambda *a, **k: (
        [Decimal(0)] * 7, [Decimal(0)] * 7))
    monkeypatch.setattr(rs, "_posiciones_estrategia", lambda db, e: est_posiciones)
    monkeypatch.setattr(rs, "_posiciones_vigentes", lambda db, e, sesion: est_posiciones)
    monkeypatch.setattr(rs, "_leer_cierres", lambda ts, desde, hasta: {
        t: est_cierres[t] for t in ts if t in est_cierres})
    return _serie_viva(monkeypatch, posiciones, cierres, vivo, estrategia_id="est1")


def test_estrategia_hoy_pondera_por_valor_real(monkeypatch) -> None:  # noqa: ANN001
    # A 50 % con previo 1000 (+10 %) y B 50 % con previo 10 (+2 %), base ayer: 6,0000 y no 9,9208.
    out = _estrategia_hoy(
        monkeypatch,
        ([("AAPL", Decimal(50)), ("MSFT", Decimal(50))], date(2026, 12, 18)),
        {"AAPL": [precios.Cierre(date(2026, 12, 18), 1000.0)],
         "MSFT": [precios.Cierre(date(2026, 12, 18), 10.0)]},
        {"AAPL": _vivo_hoy(1100, 10, date(2026, 12, 21)),
         "MSFT": _vivo_hoy("10.2", 2, date(2026, 12, 21))})
    assert out["e"][-1] == "6.0000"


def test_estrategia_hoy_caja_rinde_cero(monkeypatch) -> None:  # noqa: ANN001
    # 40/40 con 20 de caja: la caja no se normaliza, rinde 0 % y el retorno es 4,8000.
    out = _estrategia_hoy(
        monkeypatch,
        ([("AAPL", Decimal(40)), ("MSFT", Decimal(40))], date(2026, 12, 18)),
        {"AAPL": [precios.Cierre(date(2026, 12, 18), 1000.0)],
         "MSFT": [precios.Cierre(date(2026, 12, 18), 10.0)]},
        {"AAPL": _vivo_hoy(1100, 10, date(2026, 12, 21)),
         "MSFT": _vivo_hoy("10.2", 2, date(2026, 12, 21))})
    assert out["e"][-1] == "4.8000"


def test_estrategia_hoy_deriva_desde_la_base(monkeypatch) -> None:  # noqa: ANN001
    # A de 100 en la base a 200 al previo: pesa el doble hoy; 50/50 con A +3 % y B 0 da 2,0000.
    out = _estrategia_hoy(
        monkeypatch,
        ([("AAPL", Decimal(50)), ("MSFT", Decimal(50))], date(2026, 12, 14)),
        {"AAPL": _cierres_dias([100, 120, 140, 160, 200, 200, 200, 200]),
         "MSFT": _cierres_dias([100] * 8)},
        {"AAPL": _vivo_hoy(206, 3, date(2026, 12, 21)),
         "MSFT": _vivo_hoy(100, 0, date(2026, 12, 21))})
    assert out["e"][-1] == "2.0000"


def test_estrategia_hoy_sin_cierre_base_vacia(monkeypatch) -> None:  # noqa: ANN001
    # A un ticker le falta el cierre del dia base: retorno desconocido, vacio y nunca parcial.
    out = _estrategia_hoy(
        monkeypatch,
        ([("AAPL", Decimal(50)), ("NVDA", Decimal(50))], date(2026, 12, 18)),
        {"AAPL": [precios.Cierre(date(2026, 12, 18), 110.0)],
         "NVDA": [precios.Cierre(date(2026, 12, 21), 121.0)]},
        {"NVDA": _vivo_hoy(121, 10, date(2026, 12, 21))})
    assert out["e"][-1] == ""


def test_diaria_usd_nulo_sin_acciones_al_cierre_previo() -> None:
    hoy = date(2026, 12, 18)
    movs = {
        "AAPL": [{"tipo": "compra", "acciones": Decimal("10"), "fecha": date(2026, 12, 15)},
                 {"tipo": "venta", "acciones": Decimal("10"), "fecha": date(2026, 12, 17)}],
        "MSFT": [{"tipo": "compra", "acciones": Decimal("10"), "fecha": date(2026, 12, 15)}],
    }
    vivo = {"AAPL": {"precio": Decimal("110"), "hoy_pct": Decimal("10")},
            "MSFT": {"precio": Decimal("95"), "hoy_pct": Decimal("-5")}}
    _pct, _fecha, por_pos, por_usd, total = rs._calcular_diaria(
        movs, vivo, {}, hoy, [], [], {})
    # Vendida antes del cierre previo: su dia_pct es el del titulo, su dinero es nulo.
    assert por_pos["AAPL"] == "10.0000"
    assert "AAPL" not in por_usd
    assert por_usd["MSFT"] == Decimal("-50")
    assert total == Decimal("-50")


def test_ganancia_primera_compra_hoy_en_todos_los_periodos(cliente, monkeypatch) -> None:  # noqa: ANN001
    c, db = cliente
    _cartera_propia(db, estrategia_id=None)
    db.poner("from liga.compras where cartera_id = cast(:c as uuid)", [
        _fila(id="c1", cartera_id=CARTERA, ticker="MSFT", tipo="compra",
              acciones=Decimal("10"), precio=Decimal("100"), importe=None,
              fecha=date(2026, 12, 18), origen="manual")])
    # Sin cierre de hoy en BD: la curva guardada esta vacia, pero la ganancia es la acumulada.
    monkeypatch.setattr(rs, "_leer_cierres", lambda ts, desde, hasta: {
        "SPY": [precios.Cierre(date(2026, 12, 17), 100.0)]})
    monkeypatch.setattr(rs, "_filas_vivas", lambda db_, ts: (
        {"MSFT": _vivo_hoy(110, 10, date(2026, 12, 18))}, "10:00"))
    detalle = c.get(f"/liga/yo/seguimiento/carteras/{CARTERA}").json()
    assert detalle["serie"]["c"] == []
    assert detalle["serie"]["ganancia"] == "100"
    for per in ("total", "semana", "mes", "ano"):
        datos = c.get(f"/liga/yo/seguimiento/carteras/{CARTERA}/serie?per={per}").json()
        assert datos["c"] == []
        assert datos["ganancia"] == "100"


def _split_hoy_fixture(monkeypatch):  # noqa: ANN001, ANN202
    # AAPL 10 a 100 el 14-dic, hoy 21-dic con split 2:1 a 55 (+0 %); MSFT 10 a 100, hoy 110 (+10 %).
    manana = datetime(2026, 12, 21, 11, 0, tzinfo=rs.TZ_NUEVA_YORK)
    monkeypatch.setattr(rs, "_ahora_ny", lambda: manana)
    dias = [date(2026, 12, 14), date(2026, 12, 15), date(2026, 12, 16),
            date(2026, 12, 17), date(2026, 12, 18)]
    cierres = {
        "AAPL": [precios.Cierre(d, 100 if i == 0 else 110) for i, d in enumerate(dias)],
        "MSFT": [precios.Cierre(d, 100) for d in dias],
        "SPY": [precios.Cierre(d, 100) for d in dias],
    }
    posiciones = [
        {"ticker": "AAPL", "fecha": date(2026, 12, 14), "acciones": Decimal(10),
         "precio": Decimal(100),
         "movimientos": [{"tipo": "compra", "fecha": date(2026, 12, 14),
                          "acciones": Decimal(10), "precio": Decimal(100)}]},
        {"ticker": "MSFT", "fecha": date(2026, 12, 14), "acciones": Decimal(10),
         "precio": Decimal(100),
         "movimientos": [{"tipo": "compra", "fecha": date(2026, 12, 14),
                          "acciones": Decimal(10), "precio": Decimal(100)}]},
    ]
    vivo = {
        "AAPL": {"precio": Decimal(55), "hoy_pct": Decimal(0),
                 "dia": date(2026, 12, 21), "split": Decimal(2)},
        "MSFT": {"precio": Decimal(110), "hoy_pct": Decimal(10),
                 "dia": date(2026, 12, 21)},
    }
    return cierres, posiciones, vivo


def test_split_de_hoy_llega_desde_el_vivo(monkeypatch) -> None:  # noqa: ANN001
    cierres, posiciones, vivo = _split_hoy_fixture(monkeypatch)
    serie, _dias, _niveles = rs._calcular_series_para(
        _Db(), date(2026, 12, 14), posiciones, None, "total", cierres, {},
        cache_estrategia={}, vivo=vivo)
    assert serie["c"][-1] == "10.0000"
    assert serie["ganancia"] == "200"
    # Con la fila de hoy ya guardada el split no se aplica dos veces.
    serie2, _d2, _n2 = rs._calcular_series_para(
        _Db(), date(2026, 12, 14), posiciones, None, "total", cierres,
        {"AAPL": [(date(2026, 12, 21), Decimal(2))]}, cache_estrategia={}, vivo=vivo)
    assert serie2["c"][-1] == "10.0000"
    assert serie2["ganancia"] == "200"


def test_splits_vivos_fusiona_sin_mutar_ni_duplicar() -> None:
    hoy = date(2026, 12, 21)
    guardados = {"AAPL": [(hoy, Decimal(2))], "MSFT": []}
    fusion = rs._splits_vivos(guardados, {
        "AAPL": {"split": Decimal(2)}, "MSFT": {"split": Decimal("0.1")},
        "KO": {"split": Decimal(1)}}, hoy)
    assert fusion["AAPL"] == [(hoy, Decimal(2))]
    assert fusion["MSFT"] == [(hoy, Decimal("0.1"))]
    assert "KO" not in fusion
    assert guardados == {"AAPL": [(hoy, Decimal(2))], "MSFT": []}


def test_retorno_estrategia_con_split_de_hoy_vivo(monkeypatch) -> None:  # noqa: ANN001
    _cierres_f, _pos_f, vivo = _split_hoy_fixture(monkeypatch)
    monkeypatch.setattr(rs, "_leer_cierres", lambda tickers, desde, hasta: {
        "AAPL": [precios.Cierre(date(2026, 12, 18), 110)],
        "MSFT": [precios.Cierre(date(2026, 12, 18), 100)]})
    precargadas = ([("AAPL", Decimal(50)), ("MSFT", Decimal(50))], date(2026, 12, 18))
    retorno = rs._retorno_estrategia_hoy(
        _Db(), "e1", date(2026, 12, 21), vivo, precargadas)
    assert retorno == Decimal("5")


def test_filas_vivas_pasa_el_split_de_hoy(monkeypatch) -> None:  # noqa: ANN001
    manana = datetime(2026, 12, 21, 11, 0, tzinfo=rs.TZ_NUEVA_YORK)
    monkeypatch.setattr(rs, "_ahora_ny", lambda: manana)
    monkeypatch.setattr(rs.diario, "vivo_tickers", lambda tickers: {
        "AAPL": {"precio": Decimal(55), "hoy_pct": Decimal(0),
                 "dia": date(2026, 12, 21), "split": 2.0}})
    salida, _hora = rs._filas_vivas(None, ["AAPL"])
    assert salida["AAPL"]["split"] == Decimal(2)


def test_es_ticker_valido_usa_la_sesion_recibida(monkeypatch) -> None:  # noqa: ANN001
    class _RespMinima:
        def scalar(self):  # noqa: ANN202
            return 7

        def one_or_none(self):  # noqa: ANN202
            return object()

    class _DbMinima:
        def __init__(self) -> None:
            self.llamadas = 0

        def execute(self, sql, params=None):  # noqa: ANN001, ANN202
            self.llamadas += 1
            return _RespMinima()

    def prohibida():  # noqa: ANN202
        raise AssertionError("abrio otra sesion")

    monkeypatch.setattr(rs, "fabrica_sistema", prohibida)
    db = _DbMinima()
    assert rs._es_ticker_valido(db, "NVDA") is True
    assert db.llamadas >= 2

    class _DbRota(_DbMinima):
        def execute(self, sql, params=None):  # noqa: ANN001, ANN202
            raise TimeoutError("pool agotado")

    with pytest.raises(TimeoutError):
        rs._es_ticker_valido(_DbRota(), "NVDA")


def test_intradia_vacia_cerrada_reintenta_en_60s(monkeypatch) -> None:  # noqa: ANN001
    pedidos = []
    respuestas = [{}, {"AAPL": {"10:00": 101.0}}]

    def descargar_intradia(tickers, sesion):  # noqa: ANN001, ANN202
        pedidos.append(list(tickers))
        return respuestas[min(len(pedidos) - 1, 1)]

    monkeypatch.setattr(diario.precios, "descargar_intradia", descargar_intradia)
    diario.olvidar_vivo()
    reloj = [5000.0]
    cerrado = datetime(2026, 12, 18, 17, 0, tzinfo=diario.calendario.TZ_NUEVA_YORK)
    sesion = date(2026, 12, 18)
    assert diario.intradia(["AAPL"], sesion, ahora=cerrado, reloj=lambda: reloj[0]) == {}
    assert diario.intradia(["AAPL"], sesion, ahora=cerrado, reloj=lambda: reloj[0]) == {}
    assert len(pedidos) == 1
    reloj[0] += 61
    assert diario.intradia(["AAPL"], sesion, ahora=cerrado,
                           reloj=lambda: reloj[0]) == {"AAPL": {"10:00": 101.0}}
    assert len(pedidos) == 2


def test_ventana_lustro_cartera_de_seis_semanas(cliente, monkeypatch) -> None:  # noqa: ANN001
    c, db = cliente
    monkeypatch.setattr(rs, "_filas_vivas", lambda db_, tickers: ({}, None))
    _cartera_propia(db, estrategia_id=None)
    db.poner("from liga.compras where cartera_id", [
        _fila(id="c1", ticker="NVDA", acciones=Decimal("10"), precio=Decimal("100"),
              fecha=date(2025, 11, 12), origen="manual")])
    dias = [date(2025, 11, 12) + timedelta(days=i) for i in range(43)]
    monkeypatch.setattr(rs, "_serie_cartera", lambda *a: (
        dias, [Decimal(i) for i in range(43)], []))
    monkeypatch.setattr(rs, "_serie_referencia", lambda *a: (
        [Decimal(i) / Decimal(2) for i in range(43)], []))
    datos = c.get(f"/liga/yo/seguimiento/carteras/{CARTERA}/serie?per=lustro").json()
    assert len(datos["c"]) == 43
    assert datos["c"][-1] == "42.0000"
    assert rs._objetivo_ventana(date(2028, 2, 29), "lustro") == date(2023, 2, 28)


def _estrategia_intradia_mocks(monkeypatch, ahora, barras, vivo):  # noqa: ANN001, ANN202
    monkeypatch.setattr(rs, "_ahora_ny", lambda: ahora)
    monkeypatch.setattr(rs, "_splits_por_ticker", lambda tickers, desde: {})
    monkeypatch.setattr(rs.diario, "intradia",
                        lambda tickers, sesion, ahora_=None: barras)
    monkeypatch.setattr(rs, "_leer_cierres", lambda tickers, desde, hasta: {
        "AAPL": [precios.Cierre(date(2026, 12, 17), 100), precios.Cierre(date(2026, 12, 18), 110)],
        "MSFT": [precios.Cierre(date(2026, 12, 17), 100), precios.Cierre(date(2026, 12, 18), 110)],
        "SPY": [precios.Cierre(date(2026, 12, 17), 100), precios.Cierre(date(2026, 12, 18), 100)]})
    return vivo


def test_curva_intradia_estrategia_en_sesion(monkeypatch) -> None:  # noqa: ANN001
    # A 50 % y B 50 % iguales al cierre previo; a las 09:35 A va +2 % y B aun no tiene barra.
    ahora = datetime(2026, 12, 21, 10, 5, tzinfo=rs.TZ_NUEVA_YORK)
    vivo = _estrategia_intradia_mocks(monkeypatch, ahora, {"AAPL": {"09:35": 112.2}}, {
        "AAPL": {"precio": Decimal("113.3"), "hoy_pct": Decimal(3),
                 "dia": date(2026, 12, 21)},
        "MSFT": {"precio": Decimal(110), "hoy_pct": Decimal(0),
                 "dia": date(2026, 12, 21)},
        "SPY": {"precio": Decimal(100), "hoy_pct": Decimal(0),
                "dia": date(2026, 12, 21)}})
    precargadas = ([("AAPL", Decimal(50)), ("MSFT", Decimal(50))], date(2026, 12, 17))
    tiempos, valores_e, _valores_s = rs._curva_intradia_estrategia(
        _Db(), "e1", date(2026, 12, 21), vivo, precargadas, ahora)
    assert tiempos[0] == "09:30"
    assert valores_e[tiempos.index("09:35")] == Decimal("1")
    assert tiempos[-1] == "10:05"
    assert valores_e[-1] == Decimal("1.5")


def test_curva_intradia_estrategia_al_cierre(monkeypatch) -> None:  # noqa: ANN001
    # Al cierre A +4 % y B -1 %: 1.5, el retorno de hoy de la diaria.
    ahora = datetime(2026, 12, 21, 17, 0, tzinfo=rs.TZ_NUEVA_YORK)
    vivo = _estrategia_intradia_mocks(
        monkeypatch, ahora,
        {"AAPL": {"15:55": 114.4}, "MSFT": {"15:55": 108.9}, "SPY": {"15:55": 100.0}}, {
            "AAPL": {"precio": Decimal("114.4"), "hoy_pct": Decimal(4),
                     "dia": date(2026, 12, 21)},
            "MSFT": {"precio": Decimal("108.9"), "hoy_pct": Decimal(-1),
                     "dia": date(2026, 12, 21)},
            "SPY": {"precio": Decimal(100), "hoy_pct": Decimal(0),
                    "dia": date(2026, 12, 21)}})
    precargadas = ([("AAPL", Decimal(50)), ("MSFT", Decimal(50))], date(2026, 12, 17))
    tiempos, valores_e, _valores_s = rs._curva_intradia_estrategia(
        _Db(), "e1", date(2026, 12, 21), vivo, precargadas, ahora)
    assert valores_e[-1] == Decimal("1.5")


def test_serie_dia_rellena_e_de_la_estrategia(monkeypatch) -> None:  # noqa: ANN001
    ahora = datetime(2026, 12, 21, 10, 5, tzinfo=rs.TZ_NUEVA_YORK)
    monkeypatch.setattr(rs, "_ahora_ny", lambda: ahora)
    monkeypatch.setattr(rs, "_splits_por_ticker", lambda tickers, desde: {})
    monkeypatch.setattr(rs.diario, "intradia",
                        lambda tickers, sesion, ahora_=None: {"AAPL": {"09:35": 112.2}})
    monkeypatch.setattr(rs, "_leer_cierres", lambda tickers, desde, hasta: {
        "NVDA": [precios.Cierre(date(2026, 12, 17), 100), precios.Cierre(date(2026, 12, 18), 110)],
        "AAPL": [precios.Cierre(date(2026, 12, 17), 100), precios.Cierre(date(2026, 12, 18), 110)],
        "MSFT": [precios.Cierre(date(2026, 12, 17), 100), precios.Cierre(date(2026, 12, 18), 110)],
        "SPY": [precios.Cierre(date(2026, 12, 17), 100), precios.Cierre(date(2026, 12, 18), 100)]})
    vivo = {
        "NVDA": {"precio": Decimal(110), "hoy_pct": Decimal(0), "dia": date(2026, 12, 21)},
        "AAPL": {"precio": Decimal("113.3"), "hoy_pct": Decimal(3), "dia": date(2026, 12, 21)},
        "MSFT": {"precio": Decimal(110), "hoy_pct": Decimal(0), "dia": date(2026, 12, 21)},
        "SPY": {"precio": Decimal(100), "hoy_pct": Decimal(0), "dia": date(2026, 12, 21)}}
    monkeypatch.setattr(rs, "_filas_vivas", lambda db, tickers: (vivo, "10:05"))
    agrupadas = [{"ticker": "NVDA", "acciones": Decimal(10),
                  "movimientos": [{"tipo": "compra", "fecha": date(2026, 12, 17),
                                   "acciones": Decimal(10)}],
                  "splits": []}]
    precargadas = ([("AAPL", Decimal(50)), ("MSFT", Decimal(50))], date(2026, 12, 17))
    serie = rs._serie_dia_cartera(_Db(), agrupadas, "e1",
                                  precargadas_estrategia=precargadas)
    assert len(serie["e"]) == len(serie["t"])
    assert Decimal(serie["e"][0]) == 0
    assert Decimal(serie["e"][-1]) == Decimal("1.5")


def test_hesion_ajusta_las_posiciones_con_el_split_de_hoy(monkeypatch) -> None:  # noqa: ANN001
    monkeypatch.setattr(rs, "_splits_por_ticker", lambda tickers, desde: {})
    compras = [_fila(id="c1", ticker="NVDA", tipo="compra", acciones=Decimal(10),
                     precio=Decimal(100), fecha=date(2026, 12, 14), importe=None,
                     origen="manual")]
    vivo = {"NVDA": {"precio": Decimal(55), "hoy_pct": Decimal(0),
                     "dia": date(2026, 12, 21), "split": Decimal(2)}}
    posiciones = rs._hesion_cartera(_Db(), compras, vivo)
    assert posiciones[0]["acciones"] == Decimal(20)
    assert posiciones[0]["precio_medio"] == Decimal(50)


def test_ganancia_con_split_guardado_hoy_y_cache_vieja(monkeypatch) -> None:  # noqa: ANN001
    # Por la tarde ya hay fila de hoy con split=2, pero la cache de splits es de antes.
    cierres, posiciones, vivo = _split_hoy_fixture(monkeypatch)
    cierres["AAPL"] = [*cierres["AAPL"], precios.Cierre(date(2026, 12, 21), 55.0, split=2.0)]
    cierres["MSFT"] = [*cierres["MSFT"], precios.Cierre(date(2026, 12, 21), 110.0)]
    cierres["SPY"] = [*cierres["SPY"], precios.Cierre(date(2026, 12, 21), 100.0)]
    monkeypatch.setattr(rs, "_ahora_ny", lambda: datetime(
        2026, 12, 21, 17, 0, tzinfo=rs.TZ_NUEVA_YORK))
    serie, _dias, _niveles = rs._calcular_series_para(
        _Db(), date(2026, 12, 14), posiciones, None, "total", cierres, {},
        cache_estrategia={}, vivo={})
    assert serie["ganancia"] == "200"


def test_venta_de_hoy_se_valida_en_unidades_nuevas(monkeypatch) -> None:  # noqa: ANN001
    monkeypatch.setattr(rs, "_splits_por_ticker", lambda tickers, desde: {})
    monkeypatch.setattr(rs, "_leer_cierres", lambda tickers, desde, hasta: {})
    monkeypatch.setattr(rs, "_filas_vivas", lambda db, tickers: (
        {"NVDA": {"precio": Decimal(55), "hoy_pct": Decimal(0),
                  "dia": date(2026, 12, 21), "split": Decimal(2)}}, "10:00"))
    monkeypatch.setattr(rs, "_hoy_ny", lambda: date(2026, 12, 21))
    splits = rs._splits_escritura({"NVDA"}, date(2026, 12, 14))
    movs = [{"id": "c1", "tipo": "compra", "fecha": date(2026, 12, 14),
             "acciones": Decimal(10)},
            {"id": None, "tipo": "venta", "fecha": date(2026, 12, 21),
             "acciones": Decimal(20)}]
    rs._comprobar_sin_negativos(_Db(), "c1", "NVDA", movs, splits)


def test_error_de_bd_no_devuelve_datos_falsos(monkeypatch) -> None:  # noqa: ANN001
    from sqlalchemy.exc import TimeoutError as ErrorPool

    def rota(*a, **k):  # noqa: ANN001, ANN202
        raise ErrorPool("pool agotado")

    monkeypatch.setattr(rs, "fabrica_sistema", rota)
    monkeypatch.setattr(rs, "_SPLITS_DESCARGA_FONDO", False)
    with pytest.raises(ErrorPool):
        rs._buscar_en_snapshot("nv")
    with pytest.raises(ErrorPool):
        rs._cargar_snapshot_importacion()
    with pytest.raises(ErrorPool):
        rs._nombres_empresas(["NVDA"])
    monkeypatch.setattr(rs, "_leer_cierres_por_tandas", rota)
    rs._CACHE_SPLITS.pop("NVDA", None)
    with pytest.raises(ErrorPool):
        rs._splits_por_ticker(["NVDA"], date(2026, 12, 14))
    monkeypatch.setattr(rs, "_cierres", rota)
    with pytest.raises(ErrorPool):
        rs._completar_estrategia(_Db(), {"e1": (["NVDA"], date(2026, 12, 14), None)})


def test_curva_estrategia_deriva_con_dividendos_reinvertidos(monkeypatch) -> None:  # noqa: ANN001
    """Ronda 7-4: A paga 10 de dividendo y cae a 90; su peso a la previa sigue siendo 50 %."""
    from datetime import date as _d
    from datetime import datetime as _dt

    from app import precios
    manana = _d(2026, 12, 21)
    monkeypatch.setattr(rs, "_ahora_ny", lambda: _dt(2026, 12, 21, 15, 0, tzinfo=rs.TZ_NUEVA_YORK))
    monkeypatch.setattr(rs, "_hoy_ny", lambda: manana)
    cierres = {
        "AAA": [precios.Cierre(_d(2026, 12, 16), 100.0),
                precios.Cierre(_d(2026, 12, 17), 90.0, dividendo=10.0),
                precios.Cierre(_d(2026, 12, 18), 90.0)],
        "BBB": [precios.Cierre(_d(2026, 12, 16), 100.0), precios.Cierre(_d(2026, 12, 17), 100.0),
                precios.Cierre(_d(2026, 12, 18), 100.0)],
        "SPY": [precios.Cierre(_d(2026, 12, 16), 100.0), precios.Cierre(_d(2026, 12, 18), 100.0)],
    }
    monkeypatch.setattr(rs, "_leer_cierres", lambda *a, **k: cierres)
    monkeypatch.setattr(rs.diario, "intradia", lambda tickers, dia, ahora=None: {
        "AAA": {"09:35": 91.8}})
    monkeypatch.setattr(rs.diario, "vivo_tickers", lambda tickers: {
        "AAA": {"precio": 91.8, "hoy_pct": 2.0, "dia": manana},
        "BBB": {"precio": 100.0, "hoy_pct": 0.0, "dia": manana},
        "SPY": {"precio": 100.0, "hoy_pct": 0.0, "dia": manana}})
    salida = rs._curva_intradia_estrategia(
        _Db(), "e1", manana, None,
        ([("AAA", Decimal(50)), ("BBB", Decimal(50))], _d(2026, 12, 16)),
        _dt(2026, 12, 21, 15, 0, tzinfo=rs.TZ_NUEVA_YORK))
    assert salida is not None
    assert salida[0][:2] == ["09:30", "09:35"]
    assert salida[1][1] == Decimal("1")


def test_serie_dia_cartera_alinea_por_ultimo_valor_conocido(monkeypatch) -> None:  # noqa: ANN001
    """Ronda 7-5: sin barras de la estrategia, ultimo valor conocido y el diario al final."""
    monkeypatch.setattr(rs, "_ahora_ny", lambda: datetime(
        2026, 12, 21, 17, 0, tzinfo=rs.TZ_NUEVA_YORK))
    monkeypatch.setattr(rs.diario, "intradia",
                        lambda tickers, sesion, ahora=None: {
                            "NVDA": {"09:35": 100.0, "15:55": 104.0}})
    monkeypatch.setattr(rs, "_leer_cierres", lambda tickers, desde, hasta: {
        t: [precios.Cierre(date(2026, 12, 17), 100), precios.Cierre(date(2026, 12, 18), 110)]
        for t in tickers})
    vivo = {
        "NVDA": {"precio": Decimal(110), "hoy_pct": Decimal(0), "dia": date(2026, 12, 21)},
        "AAA": {"precio": Decimal("113.3"), "hoy_pct": Decimal(3), "dia": date(2026, 12, 21)},
        "BBB": {"precio": Decimal(110), "hoy_pct": Decimal(0), "dia": date(2026, 12, 21)},
        "SPY": {"precio": Decimal(100), "hoy_pct": Decimal(0), "dia": date(2026, 12, 21)}}
    monkeypatch.setattr(rs, "_filas_vivas", lambda db, tickers: (vivo, "17:00"))
    agrupadas = [{"ticker": "NVDA", "acciones": Decimal(10),
                  "movimientos": [{"tipo": "compra", "fecha": date(2026, 12, 17),
                                   "acciones": Decimal(10)}],
                  "splits": []}]
    precargadas = ([("AAA", Decimal(50)), ("BBB", Decimal(50))], date(2026, 12, 17))
    serie = rs._serie_dia_cartera(_Db(), agrupadas, "e1",
                                  precargadas_estrategia=precargadas)
    assert serie["t"] == ["09:30", "09:35", "15:55"]
    assert serie["e"] == ["0.0000", "0.0000", "1.5000"]

def _vis_cartera_dia(monkeypatch, fila_est, pro, vigentes):  # noqa: ANN001, ANN202
    """Entorno de la serie dia de una cartera enlazada, con la fila de estrategia dada."""
    from datetime import date as _d
    from datetime import datetime as _dt
    monkeypatch.setattr(rs, "_ahora_ny", lambda: _dt(2026, 12, 21, 10, 0, tzinfo=rs.TZ_NUEVA_YORK))
    monkeypatch.setattr(rs, "_hoy_ny", lambda: _d(2026, 12, 21))
    monkeypatch.setattr(rs, "_leer_cierres", lambda *a, **k: {
        t: [precios.Cierre(_d(2026, 12, 17), 100), precios.Cierre(_d(2026, 12, 18), 100)]
        for t in ("NVDA", "AAA", "BBB", "SPY")})
    monkeypatch.setattr(rs.diario, "intradia", lambda tickers, dia, ahora=None: {
        "NVDA": {"09:35": 101.0}})
    monkeypatch.setattr(rs.diario, "vivo_tickers", lambda tickers: {
        "NVDA": {"precio": 110.0, "hoy_pct": 0.0, "dia": _d(2026, 12, 21)},
        "AAA": {"precio": 113.3, "hoy_pct": 1.5, "dia": _d(2026, 12, 21)},
        "BBB": {"precio": 102.0, "hoy_pct": 0.5, "dia": _d(2026, 12, 21)},
        "SPY": {"precio": 100.0, "hoy_pct": 0.0, "dia": _d(2026, 12, 21)}})
    return fila_est, pro


def _poner_cartera_enlazada(db, monkeypatch, fila_est, pro, vigentes):  # noqa: ANN001, ANN202
    from datetime import date as _d
    _cartera_propia(db, estrategia_id=ESTRATEGIA)
    db.poner("from liga.estrategias e", [fila_est])
    db.poner("liga.es_pro()", pro)
    db.poner("from liga.compras", [_fila(
        id=COMPRA, cartera_id=CARTERA, ticker="NVDA", acciones=Decimal(10),
        precio=Decimal(100), fecha=_d(2026, 12, 14), tipo="compra", importe=Decimal(1000),
        dividendo=None)])
    monkeypatch.setattr(rs, "_posiciones_vigentes", lambda db2, eid, sesion: vigentes)


def test_cartera_dia_e_privada_ajena_vacio(cliente, monkeypatch) -> None:  # noqa: ANN001
    """Ronda 7-2: estrategia privada ajena enlazada: la cartera no inventa su e del dia."""
    from types import SimpleNamespace as _NS
    _, db = cliente
    fila_est = _NS(dueno="99999999-9999-9999-9999-999999999999", tipo="usuario",
                   visibilidad="privada", casa_clave="valor")
    _poner_cartera_enlazada(db, monkeypatch, fila_est, True,
                            ([("AAA", Decimal(50)), ("BBB", Decimal(50))],
                             __import__("datetime").date(2026, 12, 17)))
    _vis_cartera_dia(monkeypatch, fila_est, True, None)
    c, _ = cliente
    r = c.get(f"/liga/yo/seguimiento/carteras/{CARTERA}/serie?per=dia")
    assert r.status_code == 200, r.text
    assert r.json()["e"] == []


def test_cartera_dia_e_casa_sin_pro_no_vivo(cliente, monkeypatch) -> None:  # noqa: ANN001
    """Ronda 7-2: casa sin Pro: el e del dia no es el vivo, es desconocido por punto."""
    from datetime import date as _d
    from types import SimpleNamespace as _NS
    _, db = cliente
    fila_est = _NS(dueno="99999999-9999-9999-9999-999999999999", tipo="casa",
                   visibilidad="privada", casa_clave="valor")
    _poner_cartera_enlazada(db, monkeypatch, fila_est, False,
                            ([("AAA", Decimal(50)), ("BBB", Decimal(50))], _d(2026, 12, 17)))
    _vis_cartera_dia(monkeypatch, fila_est, False, None)
    c, _ = cliente
    r = c.get(f"/liga/yo/seguimiento/carteras/{CARTERA}/serie?per=dia")
    assert r.status_code == 200, r.text
    datos = r.json()
    assert datos["e"] == [""] * len(datos["t"])


def test_cartera_dia_e_casa_pro_vivo(cliente, monkeypatch) -> None:  # noqa: ANN001
    """Ronda 7-2: casa con Pro: el e del dia es el intradia vivo de la estrategia."""
    from datetime import date as _d
    from types import SimpleNamespace as _NS
    _, db = cliente
    fila_est = _NS(dueno="99999999-9999-9999-9999-999999999999", tipo="casa",
                   visibilidad="privada", casa_clave="valor")
    _poner_cartera_enlazada(db, monkeypatch, fila_est, True,
                            ([("AAA", Decimal(50)), ("BBB", Decimal(50))], _d(2026, 12, 17)))
    _vis_cartera_dia(monkeypatch, fila_est, True, None)
    c, _ = cliente
    r = c.get(f"/liga/yo/seguimiento/carteras/{CARTERA}/serie?per=dia")
    assert r.status_code == 200, r.text
    assert r.json()["e"][-1] == "7.6500"


def test_cerrado_precarga_y_completa_solo_cerradas(monkeypatch) -> None:  # noqa: ANN001
    """Ronda 8-5: casa sin Pro pide la hoja solo cerrada; nada de serie plana al 0 %."""
    capturado = {"tickers": None, "datos": None}

    def tickers_ficha(db, eid, solo_cerradas=False):  # noqa: ANN001, ANN202
        capturado["tickers"] = solo_cerradas
        return (["AAA"], date(2026, 12, 14), None)

    def datos_ficha(db, eid, **kwargs):  # noqa: ANN001, ANN202
        capturado["datos"] = kwargs.get("solo_cerradas")
        return {}

    monkeypatch.setattr(rs, "_posiciones_vigentes", lambda db, e, sesion: None)
    monkeypatch.setattr(rs.rendimiento, "tickers_ficha", tickers_ficha)
    monkeypatch.setattr(rs.rendimiento, "datos_ficha", datos_ficha)
    monkeypatch.setattr(rs, "_cierres", lambda db, ts, desde, hasta: {})
    posiciones, tickers = rs._precargar_estrategia_usuario(
        _Db(), [ESTRATEGIA], visibilidad_por_id={ESTRATEGIA: "cerrado"})
    assert capturado["tickers"] is True
    rs._completar_estrategia(_Db(), tickers, visibilidad_por_id={ESTRATEGIA: "cerrado"})
    assert capturado["datos"] is True
    assert posiciones == {ESTRATEGIA: None}


def _visibilidad_que_explota(*_a):  # noqa: ANN002, ANN202
    raise RuntimeError("boom inesperado")


def test_visibilidad_segura_cierra_a_nada_ante_un_error_inesperado(monkeypatch, caplog) -> None:  # noqa: ANN001
    monkeypatch.setattr(rs, "_visibilidad_estrategia", _visibilidad_que_explota)
    with caplog.at_level("ERROR", logger=rs.logger.name):
        resultado = rs._visibilidad_segura(None, "estrategia-secreta-1", "uid-secreto-1")
    assert resultado == "nada"
    assert "estrategia-secreta-1" not in caplog.text
    assert "uid-secreto-1" not in caplog.text
    assert any(r.exc_info and r.exc_info[0] is RuntimeError for r in caplog.records)


def test_visibilidad_segura_propaga_los_errores_de_bd(monkeypatch) -> None:  # noqa: ANN001
    from sqlalchemy.exc import DBAPIError, TimeoutError

    def fallar_bd(*_a):  # noqa: ANN002, ANN202
        raise DBAPIError("SELECT 1", {}, Exception("caida"))

    monkeypatch.setattr(rs, "_visibilidad_estrategia", fallar_bd)
    with pytest.raises(DBAPIError):
        rs._visibilidad_segura(None, ESTRATEGIA, UID)

    def fallar_tiempo(*_a):  # noqa: ANN002, ANN202
        raise TimeoutError("SELECT 1", {}, Exception("sin respuesta"))

    monkeypatch.setattr(rs, "_visibilidad_estrategia", fallar_tiempo)
    with pytest.raises(TimeoutError):
        rs._visibilidad_segura(None, ESTRATEGIA, UID)


def test_la_serie_no_se_cae_si_la_visibilidad_falla(cliente, monkeypatch) -> None:  # noqa: ANN001
    c, db = cliente
    monkeypatch.setattr(rs, "_filas_vivas", lambda db_, tickers: ({}, None))
    monkeypatch.setattr(rs, "_visibilidad_estrategia", _visibilidad_que_explota)
    _cartera_propia(db, estrategia_id=ESTRATEGIA)
    db.poner("from liga.compras where cartera_id", [
        _fila(id="c1", ticker="NVDA", acciones=Decimal("10"), precio=Decimal("100"),
              fecha=date(2026, 12, 10), origen="manual")])
    dias = [date(2026, 12, 10), date(2026, 12, 11)]
    monkeypatch.setattr(rs, "_serie_cartera", lambda *a: (dias, [Decimal(0), Decimal(1)], []))
    monkeypatch.setattr(rs, "_serie_referencia", lambda *a: (
        [Decimal(0), Decimal(2)], [Decimal(5), Decimal(6)]))

    respuesta = c.get(f"/liga/yo/seguimiento/carteras/{CARTERA}/serie?per=total")
    assert respuesta.status_code == 200
    datos = respuesta.json()
    assert datos["c"] == ["0.0000", "1.0000"]
    assert datos["s"] == ["0.0000", "2.0000"]
    # Con "nada" la estrategia enlazada no se enseña: su línea va vacía, sin romper la serie.
    assert datos["e"] == []


def test_el_resumen_no_se_cae_si_la_visibilidad_falla(cliente, monkeypatch) -> None:  # noqa: ANN001
    c, db = cliente
    monkeypatch.setattr(rs, "_visibilidad_estrategia", _visibilidad_que_explota)
    monkeypatch.setattr(rs, "_precargar_estrategia_usuario", lambda *a, **k: ({}, {}))
    monkeypatch.setattr(rs, "_completar_estrategia", lambda *a, **k: {})
    db.poner("from liga.carteras_propias where usuario_id", [
        _fila(id=CARTERA, nombre="Mi cartera", estrategia_id=ESTRATEGIA)])
    db.poner("from liga.compras p join liga.carteras_propias c", [
        _fila(cartera_id=CARTERA, ticker="NVDA", acciones=Decimal("10"), fecha=date(2026, 12, 15))])
    db.poner("from liga.listas_seguimiento where usuario_id", [])
    capturada: dict = {}

    def series_falsas(*_a, **kwargs):  # noqa: ANN002, ANN202
        capturada.update(kwargs)
        return {"c": ["0.0000", "5.0000"], "s": ["0.0000", "2.5000"], "e": []}, [], []

    monkeypatch.setattr(rs, "_calcular_series_para", series_falsas)
    respuesta = c.get("/liga/yo/seguimiento")
    assert respuesta.status_code == 200
    assert capturada["visibilidad"] == "nada"
    assert len(respuesta.json()["carteras"]) == 1
