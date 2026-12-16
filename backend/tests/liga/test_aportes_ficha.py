"""Qué sumó o restó cada empresa en la última jornada de la ficha."""
from datetime import date
from decimal import Decimal

from app import precios
from app.liga import rendimiento
from app.precios import Cierre

BASE, D2, FIN = date(2027, 2, 1), date(2027, 2, 3), date(2027, 2, 5)
JORNADA = {"jornada_numero": 6, "jornada_total": 10}
SERIE = {
    precios.REFERENCIA: [Cierre(BASE, 100.0), Cierre(D2, 101.0), Cierre(FIN, 102.0)],
    "AAA": [Cierre(BASE, 10.0), Cierre(D2, 11.0), Cierre(FIN, 12.0)],
    "BBB": [Cierre(BASE, 10.0), Cierre(D2, 9.0), Cierre(FIN, 8.0)],
}
CARTERA = [("AAA", Decimal("50")), ("BBB", Decimal("30"))]


def test_jornada_cerrada_llega_hasta_su_fin():
    r = rendimiento._aportes_ultima([(BASE, FIN, True, CARTERA)], SERIE, FIN, JORNADA)
    assert r["numero"] == 6 and r["total"] == 10 and r["oficial"] is True and r["dia"] == FIN
    assert [f["ticker"] for f in r["filas"]] == ["AAA", "BBB"]
    assert r["filas"][0] == {"ticker": "AAA", "peso": 50.0, "rentabilidad": 20.0, "aporte": 10.0}
    assert r["filas"][1]["aporte"] == -6.0
    assert r["rentabilidad"] == 4.0   # la caja (20 %) rinde 0


def test_jornada_en_curso_llega_hasta_hoy():
    r = rendimiento._aportes_ultima([(BASE, FIN, False, CARTERA)], SERIE, D2, JORNADA)
    assert r["oficial"] is False and r["dia"] == D2
    assert r["filas"][0]["aporte"] == 5.0


def test_sin_precio_o_sin_cartera_no_inventa():
    assert rendimiento._aportes_ultima([(BASE, FIN, True, [])], SERIE, FIN, JORNADA) is None
    sin_bbb = {k: v for k, v in SERIE.items() if k != "BBB"}
    assert rendimiento._aportes_ultima([(BASE, FIN, True, CARTERA)], sin_bbb, FIN, JORNADA) is None
    assert rendimiento._aportes_ultima([(BASE, FIN, True, CARTERA)], {}, FIN, JORNADA) is None
