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
    monkeypatch.setattr(rs, "_tickers_validos", lambda db: {"NVDA", "AAPL", "MSFT", "SPY"})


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
    db.poner("select ticker, sum(acciones) as acciones from liga.compras", posiciones)
    db.poner("and vigente_desde = :objetivo", pendiente)
    db.poner("select posiciones from liga.carteras_versiones", vigente)
    db.poner("insert into liga.carteras_versiones", [])
    db.poner("update liga.carteras_versiones", [])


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


def test_crea_cartera_con_version_inicial(cliente) -> None:  # noqa: ANN001
    c, db = cliente
    db.poner("select count(*) from liga.carteras_propias", 0)
    db.poner("insert into liga.carteras_propias", _fila(id=CARTERA))
    db.poner("insert into liga.carteras_versiones", [])

    respuesta = c.post("/liga/yo/seguimiento/carteras", json={"nombre": "  Mi cartera  "})
    assert respuesta.status_code == 201
    assert respuesta.json() == {"id": CARTERA}
    insert = next(p for s, p in db.llamadas if "insert into liga.carteras_propias" in s)
    assert insert["nombre"] == "Mi cartera"
    assert insert["e"] is None
    version = next(p for s, p in db.llamadas if "insert into liga.carteras_versiones" in s)
    assert version == {"c": CARTERA, "fecha": date(2026, 12, 19), "pos": "[]"}


def test_resumen_forma_con_vivo_una_llamada(cliente, monkeypatch) -> None:  # noqa: ANN001
    c, db = cliente
    db.poner("from liga.carteras_propias where usuario_id", [
        _fila(id=CARTERA, nombre="Mi cartera", estrategia_id=None)])
    db.poner("from liga.compras p join liga.carteras_propias c", [
        _fila(cartera_id=CARTERA, ticker="NVDA", acciones=Decimal("10"))])
    db.poner("from liga.listas_seguimiento where usuario_id", [
        _fila(id=LISTA, nombre="Tech")])
    db.poner("from liga.listas_items i join liga.listas_seguimiento l", [
        _fila(lista_id=LISTA, ticker="NVDA"), _fila(lista_id=LISTA, ticker="AAPL")])
    db.poner("select vigente_desde, posiciones from liga.carteras_versiones", [
        _fila(vigente_desde=date(2026, 12, 15),
              posiciones=[{"ticker": "NVDA", "acciones": "10"}])])
    llamadas_vivo = []

    def vivo_tickers(tickers):  # noqa: ANN001, ANN202
        llamadas_vivo.append(tickers)
        return {"NVDA": {"precio": Decimal("101.5"), "hoy_pct": Decimal("1.25"),
                         "dia": date(2026, 12, 18)}}

    monkeypatch.setattr(diario, "vivo_tickers", vivo_tickers)
    monkeypatch.setattr(rs, "_leer_cierres", lambda *_a: (_ for _ in ()).throw(
        AssertionError("no debe leer cierres")))
    monkeypatch.setattr(rs, "_series_para",
                        lambda db_, desde, pos, est, per: {
                            "c": ["5.0000"], "s": ["2.5000"], "e": []})
    respuesta = c.get("/liga/yo/seguimiento")
    assert respuesta.status_code == 200
    datos = respuesta.json()
    assert datos == {
        "carteras": [{"id": CARTERA, "nombre": "Mi cartera", "estrategia_id": None,
                      "empresas": 1, "valor": "1015.0", "dif": "2.5000"}],
        "listas": [{"id": LISTA, "nombre": "Tech", "empresas": 2, "items": ["NVDA", "AAPL"]}],
        "hora_consulta": "10:00",
    }
    assert re.fullmatch(r"([01]\d|2[0-3]):[0-5]\d", datos["hora_consulta"])
    assert llamadas_vivo == [["NVDA"]]


def test_resumen_cae_a_cierres_sin_vivo(
        cliente, monkeypatch) -> None:  # noqa: ANN001
    c, db = cliente
    db.poner("from liga.carteras_propias where usuario_id", [
        _fila(id=CARTERA, nombre="Mi cartera", estrategia_id=None)])
    db.poner("from liga.compras p join liga.carteras_propias c", [
        _fila(cartera_id=CARTERA, ticker="NVDA", acciones=Decimal("10"))])
    db.poner("from liga.listas_seguimiento where usuario_id", [])
    db.poner("select vigente_desde, posiciones from liga.carteras_versiones", [
        _fila(vigente_desde=date(2026, 12, 15),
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
                        lambda db_, desde, pos, est, per: {
                            "c": ["5.0000"], "s": ["2.5000"], "e": []})
    respuesta = c.get("/liga/yo/seguimiento")
    assert respuesta.status_code == 200
    datos = respuesta.json()
    assert datos["carteras"][0]["valor"] == "1000"
    assert datos["hora_consulta"] == "10:00"
    assert re.fullmatch(r"([01]\d|2[0-3]):[0-5]\d", datos["hora_consulta"])
    assert llamadas_cierres == [["NVDA"]]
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


def test_compra_valida_y_pendiente(cliente) -> None:  # noqa: ANN001
    c, db = cliente
    _cartera_propia(db)
    db.poner("select count(*) from liga.compras", 0)
    db.poner("insert into liga.compras", _fila(id=COMPRA))
    _reglas_pendiente(db, [_fila(ticker="NVDA", acciones=Decimal("10"))])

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
    assert versiones[0]["pos"] == '[{"acciones":"10","ticker":"NVDA"}]'


@pytest.mark.parametrize(("cuerpo", "detalle"), [
    ({"ticker": "ZZZZ", "acciones": "1", "precio": "1", "fecha": "2026-12-15"},
     "Esa empresa no está en el catálogo."),
    ({"ticker": "NVDA", "acciones": "0", "precio": "1", "fecha": "2026-12-15"},
     "Las acciones y el precio tienen que ser mayores que cero."),
    ({"ticker": "NVDA", "acciones": "1", "precio": "-2", "fecha": "2026-12-15"},
     "Las acciones y el precio tienen que ser mayores que cero."),
    ({"ticker": "NVDA", "acciones": "1", "precio": "1", "fecha": "2026-12-19"},
     "Elige una fecha válida que no sea futura."),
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
    assert datos["valor"] == "2530.0"
    assert datos["hora_consulta"] == "11:30"
    posicion = datos["posiciones"][0]
    assert posicion["ticker"] == "NVDA"
    assert posicion["acciones"] == "20"
    assert posicion["precio_medio"] == "115"
    assert posicion["valor"] == "2530.0"
    assert posicion["hoy_pct"] == "2.1000"
    assert posicion["total_pct"] == "10.0000"
    assert [compra["id"] for compra in posicion["compras"]] == ["c1", "c2"]
    assert datos["serie"] == {"c": ["1.0000"], "s": ["0.5000"], "e": []}


def test_editar_compra_recalcula_y_actualiza_pendiente(cliente) -> None:  # noqa: ANN001
    c, db = cliente
    _cartera_propia(db)
    db.poner("update liga.compras set", _fila(id=COMPRA))
    _reglas_pendiente(db, [_fila(ticker="NVDA", acciones=Decimal("20"))],
                      pendiente=_fila(id="ver-pendiente"))

    respuesta = c.patch(f"/liga/yo/seguimiento/carteras/{CARTERA}/compras/{COMPRA}",
                        json={"precio": "130"})
    assert respuesta.status_code == 200
    assert respuesta.json() == {"ok": True}
    update = next(p for s, p in db.llamadas if "update liga.compras set" in s)
    assert update["precio"] == Decimal("130")
    assert "precio = :precio" in next(s for s, _ in db.llamadas if "update liga.compras set" in s)
    version_update = next(p for s, p in db.llamadas
                          if "update liga.carteras_versiones" in s)
    assert version_update["v"] == "ver-pendiente"
    assert '"acciones":"20"' in version_update["pos"]
    assert not any("insert into liga.carteras_versiones" in s for s, _ in db.llamadas)


def test_borrar_compra_y_compra_ajena_404(cliente) -> None:  # noqa: ANN001
    c, db = cliente
    _cartera_propia(db)
    db.poner("delete from liga.compras", _fila(id=COMPRA))
    _reglas_pendiente(db, [_fila(ticker="NVDA", acciones=Decimal("5"))])
    respuesta = c.delete(f"/liga/yo/seguimiento/carteras/{CARTERA}/compras/{COMPRA}")
    assert respuesta.status_code == 200
    assert respuesta.json() == {"ok": True}
    assert any("delete from liga.compras" in s for s, _ in db.llamadas)

    db2 = _Db()
    _cartera_propia(db2)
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

    def previsualizar(nombre, contenido, validos):  # noqa: ANN001, ANN202
        capturado.update(nombre=nombre, contenido=contenido, validos=validos)
        return {"separador": ";", "codificacion": "utf-8-sig", "filas_ok": [],
                "filas_error": [], "duplicadas": [], "error": "cabecera"}

    monkeypatch.setattr(mod, "previsualizar", previsualizar)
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
    _reglas_pendiente(db, [_fila(ticker="AAPL", acciones=Decimal("5"))])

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
    assert respuesta.json() == {
        "cartera_id": CARTERA,
        "importadas": 1,
        "rechazadas": [
            {"fila": 2, "motivo": "duplicada"},
            {"fila": 4, "motivo": "ticker_desconocido"},
            {"fila": 5, "motivo": "duplicada"},
        ],
    }
    assert db.commits == 1
    insert_cartera = next(p for s, p in db.llamadas if "insert into liga.carteras_propias" in s)
    assert insert_cartera["nombre"] == "Importada"
    compras = next(p for s, p in db.llamadas
                   if "insert into liga.compras" in s and "values (cast(:c as uuid), :ticker," in s)
    assert isinstance(compras, list) and len(compras) == 1
    assert compras[0]["ticker"] == "AAPL"
    assert compras[0]["huella"] == "AAPL|5|200|2026-12-16"
    versiones = [p for s, p in db.llamadas if "insert into liga.carteras_versiones" in s]
    assert len(versiones) == 2
    assert versiones[0]["pos"] == "[]"
    assert versiones[1]["pos"] == '[{"acciones":"5","ticker":"AAPL"}]'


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
        "rechazadas": [{"fila": 1, "motivo": "ticker_desconocido"}],
    }
    assert not db.llamadas
    assert db.commits == 0


def test_serie_alineada_y_semana_ultimas_cinco(cliente, monkeypatch) -> None:  # noqa: ANN001
    c, db = cliente
    _cartera_propia(db, estrategia_id=ESTRATEGIA)
    db.poner("select vigente_desde, posiciones from liga.carteras_versiones", [
        _fila(vigente_desde=date(2026, 12, 10),
              posiciones=[{"ticker": "NVDA", "acciones": "10"}])])
    dias = [date(2026, 12, 10 + i) for i in range(7)]
    monkeypatch.setattr(rs, "_serie_cartera", lambda db_, desde, pos, hasta: (
        dias, [Decimal(i) for i in range(7)]))
    monkeypatch.setattr(rs, "_serie_referencia", lambda db_, est, ds, hasta: (
        [Decimal(i) / Decimal(2) for i in range(7)], [Decimal(i) * Decimal(2) for i in range(7)]))

    total = c.get(f"/liga/yo/seguimiento/carteras/{CARTERA}/serie?per=total")
    assert total.status_code == 200
    datos = total.json()
    assert datos["c"] == [f"{i}.0000" for i in range(7)]
    assert datos["s"] == [f"{i * 0.5:.4f}" for i in range(7)]
    assert datos["e"] == [f"{i * 2}.0000" for i in range(7)]

    semana = c.get(f"/liga/yo/seguimiento/carteras/{CARTERA}/serie?per=semana")
    assert semana.status_code == 200
    datos_semana = semana.json()
    assert datos_semana["c"] == [f"{i}.0000" for i in range(2, 7)]
    assert datos_semana["s"] == [f"{i * 0.5:.4f}" for i in range(2, 7)]
    assert datos_semana["e"] == [f"{i * 2}.0000" for i in range(2, 7)]


def test_serie_sin_estrategia_devuelve_e_vacio(cliente, monkeypatch) -> None:  # noqa: ANN001
    c, db = cliente
    _cartera_propia(db, estrategia_id=None)
    db.poner("select vigente_desde, posiciones from liga.carteras_versiones", [
        _fila(vigente_desde=date(2026, 12, 10),
              posiciones=[{"ticker": "NVDA", "acciones": "10"}])])
    dias = [date(2026, 12, 10), date(2026, 12, 11)]
    monkeypatch.setattr(rs, "_serie_cartera", lambda *a: (dias, [Decimal(0), Decimal(1)]))
    monkeypatch.setattr(rs, "_serie_referencia", lambda *a: (
        [Decimal(0), Decimal(2)], [Decimal(5), Decimal(6)]))

    respuesta = c.get(f"/liga/yo/seguimiento/carteras/{CARTERA}/serie")
    assert respuesta.status_code == 200
    assert respuesta.json() == {"c": ["0.0000", "1.0000"],
                                "s": ["0.0000", "2.0000"], "e": []}


def test_sin_sesion_responde_401() -> None:
    app = FastAPI()
    app.include_router(rutas.router)
    with TestClient(app) as c:
        assert c.get("/liga/yo/seguimiento").status_code == 401
