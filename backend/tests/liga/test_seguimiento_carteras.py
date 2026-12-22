"""Endpoints de Seguimiento con sesión falsa y base en memoria, sin red, precios ni Postgres."""

from __future__ import annotations

import re
import sys
import types
from datetime import date, datetime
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

    def poner(self, fragmento: str, valor: object) -> None:
        self.reglas.insert(0, (fragmento.lower(), valor))

    def execute(self, sql, params=None):  # noqa: ANN001, ANN201
        norm = " ".join(str(sql).split()).lower()
        self.llamadas.append((norm, params))
        if "pg_advisory_xact_lock" in norm:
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
    monkeypatch.setattr(rs, "_nombres_empresas", lambda tickers: {})
    monkeypatch.setattr(rs, "_es_ticker_valido",
                        lambda db, t: str(t).upper() in {"NVDA", "AAPL", "MSFT", "SPY", "KO"})
    monkeypatch.setattr(rs, "_SPLITS_DESCARGA_FONDO", False)


@pytest.fixture
def cliente(entorno):  # noqa: ANN001
    db = _Db()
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

    def vivo_tickers(tickers):  # noqa: ANN001, ANN202
        llamadas_vivo.append(tickers)
        return {"NVDA": {"precio": Decimal("101.5"), "hoy_pct": Decimal("1.25"),
                         "dia": date(2026, 12, 18)},
                "AAPL": {"precio": Decimal("200"), "hoy_pct": Decimal("-1"),
                         "dia": date(2026, 12, 18)}}

    monkeypatch.setattr(diario, "vivo_tickers", vivo_tickers)
    llamadas_cierres = []

    def cierres_falsos(tickers, desde, hasta):  # noqa: ANN001, ANN202
        llamadas_cierres.append((list(tickers), desde, hasta))
        return {}

    monkeypatch.setattr(rs, "_leer_cierres", cierres_falsos)
    monkeypatch.setattr(rs, "_series_para",
                        lambda *a: {"c": ["5.0000"], "s": ["2.5000"], "e": []})
    respuesta = c.get("/liga/yo/seguimiento")
    assert respuesta.status_code == 200
    datos = respuesta.json()
    assert datos == {
        "carteras": [{"id": CARTERA, "nombre": "Mi cartera", "estrategia_id": None,
                      "empresas": 1, "valor": "1015", "dif": "2.5000",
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
    }
    assert re.fullmatch(r"([01]\d|2[0-3]):[0-5]\d", datos["hora_consulta"])
    assert llamadas_vivo == [["AAPL", "NVDA"]]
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
    assert llamadas_cierres == [["NVDA"], ["NVDA", "SPY"]]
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
    monkeypatch.setattr(rs, "_series_para", lambda *a, **k: {
        "c": ["1.0000"], "s": ["0.5000"], "e": []})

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
                              "excluidas": [], "d": [], "inicio": None}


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


def test_serie_alineada_y_semana_ultimas_cinco(cliente, monkeypatch) -> None:  # noqa: ANN001
    c, db = cliente
    _cartera_propia(db, estrategia_id=ESTRATEGIA)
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
    # Semana: base en el cierre anterior a las ultimas cinco sesiones y vuelta a cero.
    assert datos_semana["c"][0] == "0.0000"
    assert Decimal(datos_semana["c"][-1]) == Decimal("4.9505")
    assert datos_semana["s"][0] == "0.0000"
    assert datos_semana["e"][0] == "0.0000"
    assert Decimal(datos_semana["c"][-1]) - Decimal(datos_semana["s"][-1]) > 0


def test_serie_sin_estrategia_devuelve_e_vacio(cliente, monkeypatch) -> None:  # noqa: ANN001
    c, db = cliente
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
                                "d": ["2026-12-10", "2026-12-11"], "inicio": "2026-12-10"}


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
    monkeypatch.setattr(diario, "vivo_tickers",
                        lambda tickers: pedidos.append(list(tickers)) or {
                            "NVDA": {"precio": Decimal("100"), "hoy_pct": Decimal("1"),
                                     "dia": date(2026, 12, 18)},
                            "KO": {"precio": Decimal("60"), "hoy_pct": Decimal("-2"),
                                   "dia": date(2026, 12, 18)},
                        })
    monkeypatch.setattr(rs, "_series_para", lambda *a: {"c": [], "s": [], "e": [], "excluidas": []})
    monkeypatch.setattr(rs, "_leer_cierres", lambda *a: {})
    monkeypatch.setattr(rs, "_nombres_empresas",
                        lambda tickers: {"KO": "Coca-Cola", "NVDA": "Nvidia"})
    datos = c.get("/liga/yo/seguimiento").json()
    assert pedidos == [["KO", "NVDA"]]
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

    monkeypatch.setattr(rs, "fabrica_sistema", lambda: _Sistema())
    assert rs._tickers_validos(None, ["BRK.B", "BRK/B", "ZZZZ"]) == {"BRK-B"}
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
