"""Pool de 1: ninguna ruta retiene una conexion mientras abre otra.

Con guardon, abrir el sistema con el usuario retenido o abrir otra sesion de
usuario con una abierta queda registrado; la respuesta debe ser la misma que
sin guardon (pool grande). Las rutas se enumeran desde los routers: una ruta
nueva sin caso hace fallar el test.
"""

from __future__ import annotations

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.liga import actualizacion, estrategias, rendimiento
from app.liga import db as liga_db
from app.liga import hoja_empresa as hoja
from app.liga import rutas_estrategias as re_
from app.liga import rutas_seguimiento as rs
from app.liga.auth import Identidad, require_usuario
from app.liga.db import db_usuario
from app.liga.estrategias import Contexto
from app.liga.motor.catalogo import EmpresaFoto
from app.liga.motor.seleccion import NotasJev
from app.liga.procesos import diario
from app.supabase_auth import identidad_opcional

UID = "11111111-1111-1111-1111-1111-1111"
CARTERA = "22222222-2222-2222-2222-222222222222"
COMPRA = "33333333-3333-3333-3333-333333333333"
LISTA = "44444444-4444-4444-4444-4444-4444"


class _FilaFalsa:
    _mapping: dict = {}

    def __getattr__(self, nombre):  # noqa: ANN001, ANN202
        return None


class _RespFalsa:
    def all(self):  # noqa: ANN202
        return []

    def one(self):  # noqa: ANN202
        return _FilaFalsa()

    def one_or_none(self):  # noqa: ANN202
        return _FilaFalsa()

    def first(self):  # noqa: ANN202
        return _FilaFalsa()

    def scalar(self):  # noqa: ANN202
        return 1

    def scalar_one(self):  # noqa: ANN202
        return 0

    def scalars(self):  # noqa: ANN202
        return self

    def mappings(self):  # noqa: ANN202
        return self


class _UsuarioFalso:
    def __init__(self) -> None:
        self.activa = False

    def execute(self, sql, params=None):  # noqa: ANN001, ANN202
        self.activa = True
        return _RespFalsa()

    def rollback(self) -> None:
        self.activa = False

    def commit(self) -> None:
        self.activa = False

    def close(self) -> None:
        self.activa = False


class _SesionSistemaFalsa:
    def __init__(self, fabrica) -> None:  # noqa: ANN001
        self._fabrica = fabrica

    def execute(self, sql, params=None):  # noqa: ANN001, ANN202
        return _RespFalsa()

    def commit(self) -> None:
        pass

    def rollback(self) -> None:
        pass

    def close(self) -> None:
        self._fabrica.abiertas = max(0, self._fabrica.abiertas - 1)


class _FabricaFalsa:
    """Pool de 1 simulado: anota si se pide sistema con el usuario retenido o ya abierto."""

    def __init__(self, usuario, vigilar: bool) -> None:  # noqa: FBT001
        self._usuario = usuario
        self._vigilar = vigilar
        self.abiertas = 0
        self.incidencias: list[str] = []

    def __call__(self):  # noqa: ANN202
        if self._vigilar and self._usuario.activa:
            self.incidencias.append("sistema con usuario retenido")
        if self._vigilar and self.abiertas > 0:
            self.incidencias.append("sistema anidado")
        self.abiertas += 1
        return _SesionSistemaFalsa(self)


class _RespUsuario:
    def scalar_one(self):  # noqa: ANN202
        return 1

    def scalar(self):  # noqa: ANN202
        return 1

    def mappings(self):  # noqa: ANN202
        return self

    def one_or_none(self):  # noqa: ANN202
        return _FilaFalsa()

    def one(self):  # noqa: ANN202
        return _FilaFalsa()

    def first(self):  # noqa: ANN202
        return _FilaFalsa()

    def all(self):  # noqa: ANN202
        return []


class _SesionUsuarioFalsa:
    def __init__(self, fabrica) -> None:  # noqa: ANN001
        self._fabrica = fabrica
        self.info: dict = {}

    def execute(self, sql, params=None):  # noqa: ANN001, ANN202
        return _RespUsuario()

    def begin(self) -> None:
        pass

    def connection(self):  # noqa: ANN202
        return None

    def commit(self) -> None:
        pass

    def rollback(self) -> None:
        pass

    def close(self) -> None:
        self._fabrica.abiertas = max(0, self._fabrica.abiertas - 1)


class _FabricaUsuarioFalsa:
    """Anota si se abre otra sesion de usuario con una ya retenida o abierta."""

    def __init__(self, usuario, vigilar: bool) -> None:  # noqa: FBT001
        self._usuario = usuario
        self._vigilar = vigilar
        self.abiertas = 0
        self.incidencias: list[str] = []

    def __call__(self):  # noqa: ANN202
        if self._vigilar and self._usuario.activa:
            self.incidencias.append("usuario con la dependencia retenida")
        if self._vigilar and self.abiertas > 0:
            self.incidencias.append("usuario anidado")
        self.abiertas += 1
        return _SesionUsuarioFalsa(self)


_CASOS = {
    ("GET", "/yo/seguimiento"): lambda: "/yo/seguimiento",
    ("POST", "/yo/seguimiento/carteras"): lambda: (
        "/yo/seguimiento/carteras", {"json": {"nombre": "X"}}),
    ("PATCH", "/yo/seguimiento/carteras/{id}"): lambda: (
        f"/yo/seguimiento/carteras/{CARTERA}", {"json": {"nombre": "Y"}}),
    ("DELETE", "/yo/seguimiento/carteras/{id}"): lambda: (
        f"/yo/seguimiento/carteras/{CARTERA}", {}),
    ("GET", "/yo/seguimiento/carteras/{id}"): lambda: (
        f"/yo/seguimiento/carteras/{CARTERA}", {}),
    ("GET", "/yo/seguimiento/carteras/{id}/serie"): lambda: (
        f"/yo/seguimiento/carteras/{CARTERA}/serie?per=total", {}),
    ("GET", "/yo/seguimiento/carteras/{id}/serie?per=dia"): lambda: (
        f"/yo/seguimiento/carteras/{CARTERA}/serie?per=dia", {}),
    ("GET", "/yo/seguimiento/carteras/{id}/coincidencias"): lambda: (
        f"/yo/seguimiento/carteras/{CARTERA}/coincidencias", {}),
    ("POST", "/yo/seguimiento/carteras/{id}/compras"): lambda: (
        f"/yo/seguimiento/carteras/{CARTERA}/compras",
        {"json": {"ticker": "NVDA", "acciones": "1", "precio": "100",
                  "fecha": "2026-12-15"}}),
    ("PATCH", "/yo/seguimiento/carteras/{id}/compras/{compra_id}"): lambda: (
        f"/yo/seguimiento/carteras/{CARTERA}/compras/{COMPRA}",
        {"json": {"precio": "101"}}),
    ("DELETE", "/yo/seguimiento/carteras/{id}/compras/{compra_id}"): lambda: (
        f"/yo/seguimiento/carteras/{CARTERA}/compras/{COMPRA}", {}),
    ("POST", "/yo/seguimiento/carteras/{id}/movimientos"): lambda: (
        f"/yo/seguimiento/carteras/{CARTERA}/movimientos",
        {"json": {"tipo": "venta", "ticker": "NVDA", "acciones": "1",
                  "precio": "100", "fecha": "2026-12-15"}}),
    ("PATCH", "/yo/seguimiento/carteras/{id}/movimientos/{mov_id}"): lambda: (
        f"/yo/seguimiento/carteras/{CARTERA}/movimientos/{COMPRA}",
        {"json": {"precio": "101"}}),
    ("DELETE", "/yo/seguimiento/carteras/{id}/movimientos/{mov_id}"): lambda: (
        f"/yo/seguimiento/carteras/{CARTERA}/movimientos/{COMPRA}", {}),
    ("POST", "/yo/seguimiento/listas"): lambda: (
        "/yo/seguimiento/listas", {"json": {"nombre": "L"}}),
    ("PATCH", "/yo/seguimiento/listas/{id}"): lambda: (
        f"/yo/seguimiento/listas/{LISTA}", {"json": {"nombre": "M"}}),
    ("DELETE", "/yo/seguimiento/listas/{id}"): lambda: (
        f"/yo/seguimiento/listas/{LISTA}", {}),
    ("POST", "/yo/seguimiento/listas/{id}/items"): lambda: (
        f"/yo/seguimiento/listas/{LISTA}/items", {"json": {"ticker": "NVDA"}}),
    ("DELETE", "/yo/seguimiento/listas/{id}/items/{ticker}"): lambda: (
        f"/yo/seguimiento/listas/{LISTA}/items/NVDA", {}),
    ("GET", "/yo/seguimiento/empresas/buscar"): lambda: (
        "/yo/seguimiento/empresas/buscar?q=nv", {}),
    ("POST", "/yo/seguimiento/importar/previsualizar"): lambda: (
        "/yo/seguimiento/importar/previsualizar",
        {"files": {"fichero": ("x.csv", b"ticker,acciones,precio,fecha\n"
                                      b"NVDA,1,100,2026-12-15\n", "text/csv")}}),
    ("POST", "/yo/seguimiento/importar"): lambda: (
        "/yo/seguimiento/importar",
        {"json": {"nombre": "Imp", "filas": [
            {"ticker": "NVDA", "acciones": "1", "precio": "100", "fecha": "2026-12-15"}]}}),
    ("GET", "/yo/seguimiento/empresas/{ticker}"): lambda: (
        "/yo/seguimiento/empresas/NVDA", {}),
    ("GET", "/yo/seguimiento/empresas/{ticker}/serie"): lambda: (
        "/yo/seguimiento/empresas/NVDA/serie?per=dia", {}),
    ("GET", "/yo/seguimiento/empresas/{ticker}/serie?per=total"): lambda: (
        "/yo/seguimiento/empresas/NVDA/serie?per=total", {}),
    ("GET", "/liga/fichas/{id}/dia"): lambda: (
        f"/liga/fichas/{LISTA}/dia", {}),
    ("POST", "/seleccion/actualizar"): lambda: (
        "/liga/seleccion/actualizar",
        {"json": {"reglas": [{"clave": "barata", "params": {"per": 8}}],
                  "pesos": {"negocio": 25, "precio": 25, "deuda": 25, "pronto": 25,
                            "pregunta": 0},
                  "n_empresas": 5, "reparto": "igual", "max_por_sector": 2}}),
}


def _cliente(usuario, fabrica) -> TestClient:  # noqa: ANN001
    app = FastAPI()
    app.include_router(rs.router)
    app.include_router(hoja.router)
    app.include_router(re_.router, prefix="/liga")
    app.dependency_overrides[require_usuario] = lambda: Identidad(UID, "aal1", {"sub": UID})
    app.dependency_overrides[identidad_opcional] = lambda: Identidad(UID, "aal1", {"sub": UID})
    app.dependency_overrides[db_usuario] = lambda: usuario
    return TestClient(app, raise_server_exceptions=False)


@pytest.fixture
def entorno_pool(monkeypatch):  # noqa: ANN001, ANN202
    sujetador = {"fabrica": None, "fabrica_usuario": None}
    monkeypatch.setattr(rs, "fabrica_sistema", lambda: sujetador["fabrica"]())
    monkeypatch.setattr(hoja, "fabrica_sistema", lambda: sujetador["fabrica"]())
    monkeypatch.setattr(rendimiento, "fabrica_sistema", lambda: sujetador["fabrica"]())
    monkeypatch.setattr(liga_db, "SessionLocal", lambda: sujetador["fabrica_usuario"]())
    empresas = (EmpresaFoto("AAA", precio=10, market_cap_usd=1e9, per=5,
                            sector="Technology"),)
    ctx = Contexto(1, 1, False, empresas, {"AAA": NotasJev(5, 5, 5, 5)})
    monkeypatch.setattr(estrategias, "contexto_de_referencia", lambda: ctx)
    monkeypatch.setattr(actualizacion, "_trabajo", lambda *a: None)
    monkeypatch.setattr(rs.diario, "vivo_tickers", lambda tickers: {})
    monkeypatch.setattr(diario.precios, "descargar_intradia", lambda t, s: {})
    monkeypatch.setattr(rs.precios, "descargar", lambda *a, **k: {})
    monkeypatch.setattr(rs.precios, "descargar_mensual", lambda *a, **k: {})
    monkeypatch.setattr(hoja, "_descargar_historia", lambda *a, **k: None)
    monkeypatch.setattr(rs, "_SPLITS_DESCARGA_FONDO", False)
    return sujetador


def test_rutas_enumeradas_tienen_caso() -> None:
    rutas = set()
    for router in (rs.router, hoja.router):
        for ruta in router.routes:
            for metodo in getattr(ruta, "methods", set()) or set():
                if metodo in {"GET", "POST", "PATCH", "DELETE", "PUT"}:
                    rutas.add((metodo, ruta.path))
    assert rutas - set(_CASOS) == set()
    assert any(ruta.path == "/fichas/{id}/dia" for ruta in re_.router.routes)
    assert any(ruta.path == "/seleccion/actualizar" for ruta in re_.router.routes)
    assert ("POST", "/seleccion/actualizar") in _CASOS


def _normalizar(texto: str) -> str:  # noqa: FBT001
    import re

    return re.sub(r"\d{2}:\d{2}", "HH:MM", texto)


def test_pool_de_uno_misma_respuesta_y_sin_anidar(entorno_pool) -> None:  # noqa: ANN001
    for (metodo, _ruta), construir in sorted(_CASOS.items()):
        resultados = []
        for vigilar in (True, False):
            usuario = _UsuarioFalso()
            fabrica = _FabricaFalsa(usuario, vigilar)
            fabrica_usuario = _FabricaUsuarioFalsa(usuario, vigilar)
            entorno_pool["fabrica"] = fabrica
            entorno_pool["fabrica_usuario"] = fabrica_usuario
            cliente = _cliente(usuario, fabrica)
            destino = construir()
            url, kwargs = destino if isinstance(destino, tuple) else (destino, {})
            respuesta = cliente.request(metodo, url, **kwargs)
            resultados.append((respuesta.status_code, _normalizar(respuesta.text)))
            if vigilar:
                assert fabrica.incidencias == [], (metodo, url, fabrica.incidencias)
                assert fabrica_usuario.incidencias == [], (
                    metodo, url, fabrica_usuario.incidencias)
        assert resultados[0] == resultados[1], (metodo, url, resultados)
