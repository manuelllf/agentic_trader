"""La recarga diaria de `liga_diario` incluye el catálogo de la calculadora de activos: cada ticker
desde su último día guardado, sin repetir lo que la liga ya trajo, apagable por el admin y sin
poder romper el cierre de la liga. Yahoo va simulado."""

from __future__ import annotations

from contextlib import contextmanager
from datetime import date
from types import SimpleNamespace

import pytest
from sqlalchemy import func, select

from app import precios
from app.liga import activos_catalogo, gestion
from app.liga.procesos import diario
from app.models import PrecioCierre
from app.precios import Cierre

HOY = date(2026, 12, 15)


@pytest.fixture
def descargas(monkeypatch) -> list[tuple[list[str], date]]:  # noqa: ANN001
    """Yahoo simulado: apunta qué se pidió y devuelve un cierre del día pedido."""
    pedidos: list[tuple[list[str], date]] = []

    def descargar(tickers, desde):  # noqa: ANN001, ANN202
        pedidos.append((list(tickers), desde))
        return {t: [Cierre(desde, 10.0)] for t in tickers}

    monkeypatch.setattr(precios, "descargar", descargar)
    return pedidos


@pytest.fixture
def interruptor(monkeypatch) -> dict:  # noqa: ANN001
    valores: dict = {}
    monkeypatch.setattr(gestion, "_ajuste_booleano",
                        lambda clave, por_defecto: valores.get(clave, por_defecto))
    return valores


def _foto(activos_datos) -> None:  # noqa: ANN001
    activos_datos.foto([("AAA", "Alfa", 300.0, "USD"), ("BBB", "Beta", 200.0, "USD")])


def test_cada_ticker_del_catalogo_sigue_desde_su_ultimo_dia_y_el_nuevo_trae_una_semana(
        activos_datos, descargas, interruptor) -> None:  # noqa: ANN001
    _foto(activos_datos)
    activos_datos.cierres("AAA", [Cierre(date(2026, 12, 10), 9.0)])
    activos_datos.cierres("SPY", [Cierre(date(2026, 12, 11), 9.0)])
    r = diario._recargar_catalogo(activos_datos.fabrica, set(), hoy=HOY)
    assert r == {"activo": True, "tickers": 4, "filas": 4}
    # Los guardados siguen desde su último día; BBB y EUR/USD, sin nada, desde hace 7 días.
    assert sorted(descargas, key=lambda p: p[1]) == [
        (["BBB", "EURUSD=X"], date(2026, 12, 8)), (["AAA"], date(2026, 12, 10)),
        (["SPY"], date(2026, 12, 11))]


def test_lo_que_ya_trajo_la_liga_no_se_vuelve_a_pedir(
        activos_datos, descargas, interruptor) -> None:  # noqa: ANN001
    _foto(activos_datos)
    r = diario._recargar_catalogo(activos_datos.fabrica, {"AAA", "SPY"}, hoy=HOY)
    assert r["tickers"] == 2
    assert [t for tanda, _ in descargas for t in tanda] == ["BBB", "EURUSD=X"]


def test_baja_en_tandas(activos_datos, descargas, interruptor, monkeypatch) -> None:  # noqa: ANN001
    monkeypatch.setattr(diario, "_TANDA_CATALOGO", 2)
    activos_datos.foto([("AAA", "Alfa", 300.0, "USD"), ("BBB", "Beta", 200.0, "USD"),
                        ("CCC", "Gamma", 100.0, "USD")])
    diario._recargar_catalogo(activos_datos.fabrica, set(), hoy=HOY)
    assert [len(t) for t, _ in descargas] == [2, 2, 1]   # 3 empresas, SPY y EUR/USD


def test_apagado_por_el_admin_no_baja_nada(
        activos_datos, descargas, interruptor) -> None:  # noqa: ANN001
    _foto(activos_datos)
    interruptor[activos_catalogo.AJUSTE] = False
    r = diario._recargar_catalogo(activos_datos.fabrica, set(), hoy=HOY)
    assert r == {"activo": False, "tickers": 0, "filas": 0} and descargas == []
    with activos_datos.fabrica() as db:
        assert db.execute(select(func.count()).select_from(PrecioCierre)).scalar() == 0


def test_un_fallo_del_catalogo_no_rompe_el_cierre_de_la_liga(
        activos_datos, interruptor, monkeypatch) -> None:  # noqa: ANN001
    _foto(activos_datos)

    def roto(*_a, **_k):  # noqa: ANN002, ANN003, ANN202
        raise RuntimeError("Yahoo cambió el formato")

    monkeypatch.setattr(precios, "descargar", roto)
    r = diario._recargar_catalogo(activos_datos.fabrica, set(), hoy=HOY)
    assert r == {"activo": True, "tickers": 0, "filas": 0, "error": True}


def test_si_no_se_puede_leer_el_interruptor_tampoco_se_rompe_el_cierre(
        activos_datos, descargas, monkeypatch) -> None:  # noqa: ANN001
    def sin_base(*_a):  # noqa: ANN002, ANN202
        raise RuntimeError("sin conexión a liga.ajustes")

    monkeypatch.setattr(gestion, "_ajuste_booleano", sin_base)
    r = diario._recargar_catalogo(activos_datos.fabrica, set(), hoy=HOY)
    assert r["error"] is True and descargas == []


def test_sin_foto_solo_se_recargan_el_sp_y_el_euro(
        activos_datos, descargas, interruptor) -> None:  # noqa: ANN001
    diario._recargar_catalogo(activos_datos.fabrica, set(), hoy=HOY)
    assert [t for tanda, _ in descargas for t in tanda] == ["SPY", "EURUSD=X"]


def test_el_diario_recarga_primero_la_liga_y_despues_el_catalogo(monkeypatch) -> None:  # noqa: ANN001
    orden: list = []

    @contextmanager
    def sin_candado(*_a):  # noqa: ANN002, ANN202
        yield

    @contextmanager
    def sesion(_fabrica):  # noqa: ANN001, ANN202
        yield SimpleNamespace(commit=lambda: None)

    monkeypatch.setattr(diario, "candado", sin_candado)
    monkeypatch.setattr(diario, "sesion", sesion)
    monkeypatch.setattr(diario.omega, "capturar_alertas", lambda _db: None)
    monkeypatch.setattr(diario, "_inicios", lambda _db: {"AAPL": date(2026, 12, 1)})
    monkeypatch.setattr(diario, "_formadas", lambda _db: [])
    monkeypatch.setattr(precios, "al_dia", lambda _db, inicio: orden.append(("liga", inicio)) or 7)
    monkeypatch.setattr(diario, "_recargar_catalogo",
                        lambda _fabrica, ya: orden.append(("catalogo", ya)) or
                        {"activo": True, "tickers": 3, "filas": 5})
    auditado: list = []
    monkeypatch.setattr(diario, "auditar", lambda *a: auditado.append(a))

    resultado = diario.ejecutar()
    assert orden == [("liga", {"AAPL": date(2026, 12, 1)}), ("catalogo", {"AAPL"})]
    assert resultado == {"tickers": 1, "filas": 7, "omega": [],
                         "catalogo": {"activo": True, "tickers": 3, "filas": 5}}
    assert auditado[0][3]["catalogo"] == resultado["catalogo"]
