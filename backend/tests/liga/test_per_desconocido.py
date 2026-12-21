"""Un PER positivo menor de 1 es un dato absurdo de la fuente: se trata como desconocido."""

from decimal import Decimal

from app.agente import herramientas as agente_h
from app.liga import mercado_stats as stats
from app.liga.motor.catalogo import CATALOGO, EmpresaFoto
from app.liga.motor.mensajes import presentar
from app.per import PER_MINIMO_CONOCIDO, per_conocido


def test_per_conocido_anula_solo_el_absurdo_positivo():
    assert PER_MINIMO_CONOCIDO == 1
    assert per_conocido(0.000006) is None
    assert per_conocido(Decimal("0.5")) is None
    assert per_conocido(1) == 1
    assert per_conocido(12.5) == 12.5
    assert per_conocido(-3) == -3
    assert per_conocido(0) == 0
    assert per_conocido(None) is None


def test_barata_no_pasa_con_per_absurdo_y_lo_explica():
    regla = CATALOGO["barata"]
    motivo = regla.evaluar(EmpresaFoto("AZUL", per=0.000006), {"per": 25})
    assert motivo is not None
    assert presentar(motivo, "es") == "no sabemos su PER"
    assert presentar(motivo, "en") == "we don't know its P/E"
    assert regla.evaluar(EmpresaFoto("OK", per=12), {"per": 25}) is None
    negativo = regla.evaluar(EmpresaFoto("NEG", per=-3), {"per": 25})
    assert presentar(negativo, "es") == "tiene un PER negativo: pierde dinero"


def test_mercado_stats_excluye_el_per_absurdo_de_mediana_y_valor():
    empresas = [EmpresaFoto("A", precio=10, per=0.000006),
                EmpresaFoto("B", precio=10, per=10),
                EmpresaFoto("C", precio=10, per=20)]
    assert stats.metricas(empresas)["per"] == 15
    assert stats.valor_regla(empresas[0], "barata") is None


def test_agente_anula_el_per_absurdo_de_yahoo_y_guardados():
    limpio = agente_h._enriquecer_fundamentales(
        {"trailingPE": 0.000006, "forwardPE": 0.5, "totalCash": 1, "freeCashflow": 1})
    assert limpio["trailingPE"] is None
    assert limpio["forwardPE"] is None
    fila = agente_h._fila_screen(
        {"ticker": "AZUL", "last_close": 1.0, "change_1m": 0.0, "rsi14": 50.0,
         "drawdown_from_1y_high": 0.0},
        {"forwardPE": 0.000006})
    assert "n/a" in fila.split()
