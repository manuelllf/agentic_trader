"""Rutas públicas de la calculadora de activos: contrato JSON, errores con código, límite por IP,
interruptor del admin y que ninguna visita sale a Yahoo. SQLite en memoria."""

from __future__ import annotations

import itertools
from datetime import date

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from app import precios
from app.liga import gestion, rutas_activos, rutas_publicas
from app.liga.activos_catalogo import AJUSTE
from app.precios import Cierre

BASE = "/liga/publico/activos"
CALCULO = {"ticker": "AAA", "compra": "2026-01-02", "venta": "2026-01-07", "importe": "1000",
           "moneda": "EUR"}
_IPS = itertools.count(1)

CLAVES_TRAMO = {"ticker", "nombre", "primer_dia", "ultimo_dato", "compra", "venta",
                "importe_final", "ganancia", "rentabilidad", "rentabilidad_sin_dividendos",
                "rentabilidad_usd", "dividendos_importe"}


@pytest.fixture
def ajustes(monkeypatch) -> dict:  # noqa: ANN001
    """Los interruptores del admin sin BD: lo que no está, su valor por defecto."""
    valores: dict = {}
    monkeypatch.setattr(gestion, "_ajuste_booleano",
                        lambda clave, por_defecto: valores.get(clave, por_defecto))
    return valores


@pytest.fixture
def cliente(activos_datos, ajustes) -> TestClient:  # noqa: ANN001
    app = FastAPI()
    app.include_router(rutas_publicas.router, prefix="/liga")
    return TestClient(app)


@pytest.fixture
def ip() -> dict:
    """Una IP distinta por prueba: el contador del límite vive en el proceso."""
    return {"x-forwarded-for": f"203.0.113.{next(_IPS)}"}


def test_el_contrato_del_calculo(cliente, activos_datos, ip) -> None:  # noqa: ANN001
    activos_datos.todo()
    r = cliente.get(f"{BASE}/calculo", params=CALCULO, headers=ip)
    assert r.status_code == 200
    cuerpo = r.json()
    assert set(cuerpo) == {"moneda", "importe", "activo", "referencia", "diferencia", "cambio",
                           "ultimo_dato"}
    assert set(cuerpo["activo"]) == set(cuerpo["referencia"]) == CLAVES_TRAMO
    assert set(cuerpo["activo"]["compra"]) == {"fecha_pedida", "dia", "precio"}
    assert set(cuerpo["cambio"]) == {"ticker", "compra", "venta", "variacion"}
    assert set(cuerpo["cambio"]["compra"]) == {"dia", "tasa"}
    assert cuerpo["activo"]["compra"] == {"fecha_pedida": "2026-01-02", "dia": "2026-01-02",
                                          "precio": 100.0}
    assert cuerpo["ultimo_dato"] == "2026-01-07" and cuerpo["importe"] == 1000.0
    assert cuerpo["referencia"]["ticker"] == "SPY"


def test_en_dolares_el_cambio_es_nulo_y_la_moneda_admite_minusculas(
        cliente, activos_datos, ip) -> None:  # noqa: ANN001
    activos_datos.todo()
    r = cliente.get(f"{BASE}/calculo", params={**CALCULO, "moneda": "usd", "ticker": "aaa"},
                    headers=ip)
    assert r.status_code == 200
    assert r.json()["cambio"] is None and r.json()["moneda"] == "USD"


@pytest.mark.parametrize(("cambios", "campos"), [
    ({"importe": "0"}, ["importe"]),
    ({"importe": "mucho"}, ["importe"]),
    ({"moneda": "GBP"}, ["moneda"]),
    ({"compra": "2026-13-45", "venta": "ayer"}, ["compra", "venta"]),
    ({"ticker": "a;b"}, ["ticker"]),
    ({"ticker": None, "importe": None}, ["importe", "ticker"]),
])
def test_entrada_invalida_un_unico_formato_de_error(
        cliente, activos_datos, ip, cambios, campos) -> None:  # noqa: ANN001
    activos_datos.todo()
    params = {k: v for k, v in {**CALCULO, **cambios}.items() if v is not None}
    r = cliente.get(f"{BASE}/calculo", params=params, headers=ip)
    assert r.status_code == 422
    assert r.json() == {"detail": {"codigo": "entrada_invalida", "campos": campos}}


@pytest.mark.parametrize(("cambios", "detalle"), [
    ({"ticker": "ZZZ"}, {"codigo": "ticker_fuera_del_catalogo", "ticker": "ZZZ"}),
    ({"compra": "2026-01-07", "venta": "2026-01-02"}, {"codigo": "compra_no_anterior_a_venta"}),
    ({"venta": "2026-12-16"}, {"codigo": "fecha_futura", "campo": "venta"}),
    ({"compra": "2025-12-01"}, {"codigo": "fecha_anterior_a_los_datos", "ticker": "AAA",
                                "campo": "compra", "primer_dia": "2026-01-02"}),
])
def test_errores_de_negocio_con_codigo_estable(
        cliente, activos_datos, ip, cambios, detalle) -> None:  # noqa: ANN001
    activos_datos.todo()
    r = cliente.get(f"{BASE}/calculo", params={**CALCULO, **cambios}, headers=ip)
    assert (r.status_code, r.json()) == (422, {"detail": detalle})


def test_el_limite_por_ip_corta_al_pasar_el_tope_y_no_toca_a_otras_ips(
        cliente, activos_datos, ip) -> None:  # noqa: ANN001
    activos_datos.todo()
    tope = rutas_activos.TOPE_CALCULOS_POR_MINUTO
    assert tope == 30
    for _ in range(tope):
        assert cliente.get(f"{BASE}/calculo", params=CALCULO, headers=ip).status_code == 200
    r = cliente.get(f"{BASE}/calculo", params=CALCULO, headers=ip)
    assert r.status_code == 429
    assert r.json() == {"detail": {"codigo": "demasiadas_peticiones"}}
    assert r.headers["retry-after"] == "60"
    otra = {"x-forwarded-for": f"198.51.100.{next(_IPS)}"}
    assert cliente.get(f"{BASE}/calculo", params=CALCULO, headers=otra).status_code == 200
    # Una IP falsa delante de la real no cambia la clave: vale la última que anotó el proxy.
    falsa = {"x-forwarded-for": f"1.2.3.4, {ip['x-forwarded-for']}"}
    assert cliente.get(f"{BASE}/calculo", params=CALCULO, headers=falsa).status_code == 429


def test_las_peticiones_invalidas_tambien_cuentan_para_el_limite(
        cliente, activos_datos, ip) -> None:  # noqa: ANN001
    for _ in range(rutas_activos.TOPE_CALCULOS_POR_MINUTO):
        cliente.get(f"{BASE}/calculo", params={"ticker": "x"}, headers=ip)
    assert cliente.get(f"{BASE}/calculo", params=CALCULO, headers=ip).status_code == 429


def test_el_catalogo_y_el_ejemplo_tienen_su_propio_limite(cliente, activos_datos, ip) -> None:  # noqa: ANN001
    activos_datos.todo()
    for _ in range(rutas_activos.TOPE_LECTURAS_POR_MINUTO // 2):
        assert cliente.get(f"{BASE}/catalogo", headers=ip).status_code == 200
        assert cliente.get(f"{BASE}/ejemplo", headers=ip).status_code == 200
    # Cada ruta cuenta aparte y no gasta el límite del cálculo.
    assert cliente.get(f"{BASE}/calculo", params=CALCULO, headers=ip).status_code == 200
    assert cliente.get(f"{BASE}/catalogo", headers=ip).status_code == 429


def test_el_catalogo(cliente, activos_datos, ip) -> None:  # noqa: ANN001
    activos_datos.todo()
    r = cliente.get(f"{BASE}/catalogo", headers=ip)
    assert r.json() == {
        "activos": [{"ticker": "AAA", "nombre": "Alfa", "tipo": "empresa",
                     "primer_dia": "2026-01-02"},
                    {"ticker": "SPY", "nombre": "SPDR S&P 500 ETF Trust", "tipo": "referencia",
                     "primer_dia": "2026-01-02"}],
        "ultimo_dato": "2026-01-07"}


def test_el_ejemplo_sin_datos_dice_sin_datos(cliente, activos_datos, ip) -> None:  # noqa: ANN001
    activos_datos.todo()
    r = cliente.get(f"{BASE}/ejemplo", headers=ip)
    assert r.status_code == 200
    assert r.json() == {"estado": "sin_datos", "anios": 5, "resultado": None}


def test_el_ejemplo_con_datos_trae_el_resultado_completo(
        cliente, activos_datos, ip) -> None:  # noqa: ANN001
    ultimo, inicio = date(2026, 12, 14), date(2021, 12, 14)
    activos_datos.foto([("NVDA", "NVIDIA Corporation", 3000.0, "USD")])
    for ticker, (a, b) in {"NVDA": (10.0, 100.0), "SPY": (400.0, 600.0),
                           "EURUSD=X": (1.1, 1.2)}.items():
        activos_datos.cierres(ticker, [Cierre(inicio, a), Cierre(ultimo, b)])
    r = cliente.get(f"{BASE}/ejemplo", params={"moneda": "USD"}, headers=ip).json()
    assert (r["estado"], r["anios"]) == ("ok", 5)
    assert set(r["resultado"]["activo"]) == CLAVES_TRAMO
    assert r["resultado"]["activo"]["rentabilidad"] == 9.0 and r["resultado"]["cambio"] is None
    assert cliente.get(f"{BASE}/ejemplo", params={"moneda": "GBP"}, headers=ip).status_code == 422


def test_apagada_responde_503_en_las_tres_rutas_sin_gastar_limite(
        cliente, activos_datos, ajustes, ip) -> None:  # noqa: ANN001
    activos_datos.todo()
    ajustes[AJUSTE] = False
    for _ in range(rutas_activos.TOPE_CALCULOS_POR_MINUTO + 1):
        for ruta in ("calculo", "catalogo", "ejemplo"):
            r = cliente.get(f"{BASE}/{ruta}", params=CALCULO if ruta == "calculo" else None,
                            headers=ip)
            assert (r.status_code, r.json()) == (503, {"detail": {"codigo": "calculadora_apagada"}})
    ajustes[AJUSTE] = True
    assert cliente.get(f"{BASE}/calculo", params=CALCULO, headers=ip).status_code == 200


def test_con_la_liga_oculta_tambien_responde_503(cliente, ajustes, ip) -> None:  # noqa: ANN001
    ajustes[gestion.CLAVE_LIGA_VISIBLE] = False
    assert cliente.get(f"{BASE}/catalogo", headers=ip).status_code == 503


def test_ninguna_ruta_sale_a_yahoo(cliente, activos_datos, ip, monkeypatch) -> None:  # noqa: ANN001
    import yfinance

    def prohibido(*_a, **_k):  # noqa: ANN002, ANN003, ANN202
        raise AssertionError("una visita no puede llamar a Yahoo")

    monkeypatch.setattr(precios, "descargar", prohibido)
    monkeypatch.setattr(yfinance, "download", prohibido)
    activos_datos.todo()
    assert cliente.get(f"{BASE}/calculo", params=CALCULO, headers=ip).status_code == 200
    assert cliente.get(f"{BASE}/catalogo", headers=ip).status_code == 200
    assert cliente.get(f"{BASE}/ejemplo", headers=ip).status_code == 200
