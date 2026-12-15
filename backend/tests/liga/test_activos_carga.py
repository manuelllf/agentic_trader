"""Carga histórica del catálogo: tandas, pausas, reintentos, idempotencia, dry-run e informe. Yahoo
va siempre simulado (nunca sale a la red)."""

from __future__ import annotations

from datetime import date

import pandas as pd
import pytest
from sqlalchemy import func, select

from app import precios
from app.liga import activos_carga
from app.liga.activos_carga import FilaInforme, cargar, formatear
from app.models import PrecioCierre
from app.precios import Cierre

HOY = date(2026, 12, 15)
DESDE = date(2016, 12, 15)


def _serie(desde: date, n: int = 3) -> list[Cierre]:
    return [Cierre(date(desde.year, desde.month, desde.day + i), 10.0 + i) for i in range(n)]


class YahooFalso:
    """Sustituto de `precios.descargar`: apunta cada petición y deja fallar tickers a voluntad."""

    def __init__(self, fallan: dict[str, int] | None = None, sin_historia: set | None = None):
        self.peticiones: list[tuple[list[str], date]] = []
        self.fallan = dict(fallan or {})       # ticker → cuántas veces no llega
        self.sin_historia = sin_historia or set()

    def __call__(self, tickers: list[str], desde: date) -> dict[str, list[Cierre]]:
        self.peticiones.append((list(tickers), desde))
        salida = {}
        for t in tickers:
            if t in self.sin_historia:
                continue
            if self.fallan.get(t, 0) > 0:
                self.fallan[t] -= 1
                continue
            salida[t] = _serie(desde)
        return salida


@pytest.fixture
def yahoo(monkeypatch) -> YahooFalso:  # noqa: ANN001
    falso = YahooFalso()
    monkeypatch.setattr(precios, "descargar", falso)
    return falso


@pytest.fixture
def pausas() -> list[float]:
    return []


def _cargar(activos_datos, pausas, tickers=None, **kw):  # noqa: ANN001, ANN202
    return cargar(activos_datos.fabrica, tickers=tickers, hoy=HOY, dormir=pausas.append, **kw)


def _filas_guardadas(activos_datos) -> dict[str, int]:  # noqa: ANN001
    with activos_datos.fabrica() as db:
        return dict(db.execute(select(PrecioCierre.ticker, func.count())
                               .group_by(PrecioCierre.ticker)).all())


def test_baja_el_catalogo_en_tandas_con_pausa_entre_ellas(activos_datos, yahoo, pausas) -> None:  # noqa: ANN001
    activos_datos.foto([(f"T{i:02d}", f"Empresa {i}", 1000.0 - i, "USD") for i in range(25)])
    informe = _cargar(activos_datos, pausas, tanda=10, pausa_s=7.0)
    assert [len(t) for t, _ in yahoo.peticiones] == [10, 10, 7]      # 25 empresas + SPY + EUR/USD
    assert {d for _, d in yahoo.peticiones} == {DESDE}
    assert pausas == [7.0, 7.0]
    assert [f.ticker for f in informe][-2:] == ["SPY", "EURUSD=X"]
    assert all(f.estado == "cargado" and f.descargadas == 3 and f.en_bd == 3 for f in informe)
    assert len(_filas_guardadas(activos_datos)) == 27


def test_reintenta_solo_lo_que_no_llego_y_espera_mas_cada_vez(activos_datos, yahoo, pausas) -> None:  # noqa: ANN001
    yahoo.fallan = {"AAA": 2}
    activos_datos.foto([("AAA", "Alfa", 300.0, "USD"), ("BBB", "Beta", 200.0, "USD")])
    informe = _cargar(activos_datos, pausas, tanda=10, pausa_s=3.0, reintentos=3)
    assert [t for t, _ in yahoo.peticiones] == [["AAA", "BBB", "SPY", "EURUSD=X"], ["AAA"],
                                               ["AAA"]]
    assert pausas == [3.0, 6.0]
    assert {f.ticker: f.estado for f in informe}["AAA"] == "cargado"


def test_un_ticker_que_no_llega_tras_los_reintentos_queda_sin_datos(activos_datos, yahoo,
                                                                     pausas) -> None:  # noqa: ANN001
    yahoo.sin_historia = {"BBB"}
    activos_datos.foto([("AAA", "Alfa", 300.0, "USD"), ("BBB", "Beta", 200.0, "USD")])
    informe = {f.ticker: f for f in _cargar(activos_datos, pausas, tanda=10, reintentos=2)}
    assert informe["BBB"] == FilaInforme("BBB", "sin_datos")
    assert informe["AAA"].estado == "cargado"
    assert "BBB" not in _filas_guardadas(activos_datos)
    assert len([p for p in yahoo.peticiones if p[0] == ["BBB"]]) == 1   # y no más de reintentos


def test_se_puede_repetir_sin_duplicar_ni_volver_a_bajar_lo_cargado(activos_datos, yahoo,
                                                                     pausas) -> None:  # noqa: ANN001
    activos_datos.foto([("AAA", "Alfa", 300.0, "USD")])
    activos_datos.cierres("AAA", [Cierre(DESDE, 5.0), Cierre(date(2016, 12, 16), 6.0)])
    informe = {f.ticker: f for f in _cargar(activos_datos, pausas, tanda=10)}
    assert informe["AAA"].estado == "ya_cargado"
    assert ["AAA"] not in [t for t, _ in yahoo.peticiones]
    assert yahoo.peticiones == [(["SPY", "EURUSD=X"], DESDE)]
    antes = _filas_guardadas(activos_datos)
    yahoo.peticiones.clear()
    segunda = _cargar(activos_datos, pausas, tanda=10)
    assert yahoo.peticiones == []
    assert {f.estado for f in segunda} == {"ya_cargado"}
    assert _filas_guardadas(activos_datos) == antes


def test_un_ticker_con_solo_la_semana_de_alta_se_baja_entero(activos_datos, yahoo, pausas) -> None:  # noqa: ANN001
    # La recarga diaria da de alta a un ticker nuevo con una semana: la carga le trae la historia.
    activos_datos.foto([("AAA", "Alfa", 300.0, "USD")])
    activos_datos.cierres("AAA", [Cierre(date(2026, 12, 8), 5.0), Cierre(date(2026, 12, 9), 6.0)])
    informe = {f.ticker: f for f in _cargar(activos_datos, pausas, tanda=10)}
    assert informe["AAA"].estado == "cargado"
    assert yahoo.peticiones[0][0][0] == "AAA"


def test_dry_run_baja_y_cuenta_pero_no_escribe(activos_datos, yahoo, pausas) -> None:  # noqa: ANN001
    activos_datos.foto([("AAA", "Alfa", 300.0, "USD")])
    informe = _cargar(activos_datos, pausas, tanda=10, dry_run=True)
    assert yahoo.peticiones and _filas_guardadas(activos_datos) == {}
    assert all(f.estado == "cargado" and f.descargadas == 3 and f.en_bd is None for f in informe)
    assert informe[0].primer_dia == DESDE and informe[0].ultimo_dia == date(2016, 12, 17)


def test_tickers_a_mano_para_repetir_solo_los_fallidos(activos_datos, yahoo, pausas) -> None:  # noqa: ANN001
    activos_datos.foto([("AAA", "Alfa", 300.0, "USD")])
    informe = _cargar(activos_datos, pausas, tickers=["BBB", "BBB"], tanda=10)
    assert [f.ticker for f in informe] == ["BBB"]
    assert yahoo.peticiones == [(["BBB"], DESDE)]


def test_el_informe_da_filas_por_ticker_y_primer_dia() -> None:
    texto = formatear([
        FilaInforme("NVDA", "cargado", 2515, date(2016, 12, 15), date(2026, 12, 14), 2515),
        FilaInforme("SPCX", "cargado", 128, date(2026, 6, 12), date(2026, 12, 14), 128),
        FilaInforme("AAPL", "ya_cargado"), FilaInforme("XXX", "sin_datos")], dry_run=False)
    lineas = texto.splitlines()
    assert lineas[0].split() == ["TICKER", "ESTADO", "BAJADAS", "PRIMER", "DÍA", "ÚLTIMO", "EN",
                                 "BD"]
    assert lineas[1].split() == ["NVDA", "cargado", "2515", "2016-12-15", "2026-12-14", "2515"]
    assert lineas[2].split()[:4] == ["SPCX", "cargado", "128", "2026-06-12"]
    assert lineas[-1] == "2 cargados, 1 ya cargados, 1 sin datos: XXX."
    assert formatear([], dry_run=True).endswith("Simulación: no se ha escrito nada. 0 cargados, "
                                                "0 ya cargados, 0 sin datos.")


def test_la_tanda_tiene_que_ser_de_10_a_20() -> None:
    assert activos_carga._argumentos(["--tanda", "20"]).tanda == 20
    for malo in ("9", "21"):
        with pytest.raises(SystemExit):
            activos_carga._argumentos(["--tanda", malo])
    assert 10 <= activos_carga.TANDA <= 20 and activos_carga.ANIOS == 10


def test_main_sale_con_error_si_algun_ticker_se_queda_sin_datos(
        activos_datos, yahoo, capsys) -> None:  # noqa: ANN001
    activos_datos.foto([("AAA", "Alfa", 300.0, "USD")])
    assert activos_carga.main(["--dry-run", "--pausa", "0"]) == 0
    assert "Simulación" in capsys.readouterr().out
    yahoo.sin_historia = {"AAA"}
    assert activos_carga.main(["--dry-run", "--pausa", "0", "--tickers", "aaa"]) == 1
    assert "1 sin datos: AAA" in capsys.readouterr().out


def test_con_yfinance_simulado_baja_diez_anios_con_dividendos_y_splits(
        activos_datos, monkeypatch, pausas) -> None:  # noqa: ANN001
    """De punta a punta por `precios.descargar` de verdad, con `yf.download` falso."""
    import yfinance

    pedidos: list[dict] = []

    def descarga(tickers, **kw):  # noqa: ANN001, ANN202
        pedidos.append({"tickers": list(tickers), **kw})
        dias = pd.to_datetime(["2016-12-15", "2016-12-16", "2016-12-19"])
        cols = pd.MultiIndex.from_product(
            [tickers, ["Close", "Dividends", "Stock Splits"]])
        filas = [[40.0, 0.0, 0.0] * len(tickers), [41.0, 0.5, 0.0] * len(tickers),
                 [21.0, 0.0, 2.0] * len(tickers)]
        return pd.DataFrame(filas, index=dias, columns=cols)

    monkeypatch.setattr(yfinance, "download", descarga)
    activos_datos.foto([("AAA", "Alfa", 300.0, "USD")])
    informe = _cargar(activos_datos, pausas, tanda=10)
    assert pedidos[0]["tickers"] == ["AAA", "SPY", "EURUSD=X"]
    assert pedidos[0]["start"] == DESDE and pedidos[0]["timeout"] == 10
    assert pedidos[0]["actions"] is True and pedidos[0]["auto_adjust"] is False
    assert [f.descargadas for f in informe] == [3, 3, 3]
    with activos_datos.fabrica() as db:
        serie = precios.serie(db, "AAA")
    # Yahoo ya trae los días anteriores al split divididos entre 2: se deshace.
    assert [(c.cierre, c.dividendo, c.split) for c in serie] == [
        (80.0, 0.0, 1.0), (82.0, 1.0, 1.0), (21.0, 0.0, 2.0)]
