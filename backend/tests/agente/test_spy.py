"""SPY se guarda siempre como referencia, sin llegar a ser empresa vigilada."""

from __future__ import annotations

from datetime import date, timedelta
from decimal import Decimal

import pytest
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.agente import libro, tareas, universo_foto
from app.agente.datos import Barra
from app.agente.models import Decision, Seguimiento, Tesis
from app.agente.reloj import Tarea

D1, D2 = date(2026, 11, 17), date(2026, 11, 18)


def _barra(dia: date, cierre: str) -> Barra:
    return Barra(dia, None, None, None, Decimal(cierre), 1000, Decimal("0"), Decimal("1"))


def _falso(datos: dict[str, list[Barra]], llamadas: list | None = None):
    def descargar(tickers: list[str], desde: date) -> dict[str, list[Barra]]:
        if llamadas is not None:
            llamadas.append((list(tickers), desde))
        return {t: datos[t] for t in tickers if t in datos}
    return descargar


def _ej(s: Session, tarea: Tarea, dia: date):
    ej = tareas.reclamar(s, tarea, dia)
    assert ej is not None
    return ej


def _spy(s: Session) -> list:
    s.flush()
    return s.execute(text(
        "select fecha, cierre from agente.precios where ticker = 'SPY' order by fecha")).all()


def _eventos(s: Session) -> list:
    s.flush()
    return s.execute(text(
        "select origen, tipo, ticker, datos from agente.eventos order by id")).all()


def test_sin_nada_seguido_el_despertar_guarda_spy(sesion_agente: Session) -> None:
    s = sesion_agente
    barras = {"SPY": [_barra(D1, "500"), _barra(D2, "510")]}
    tareas.hacer_despertar(s, _ej(s, Tarea.DESPERTAR, D2), D2, _falso(barras))
    assert [(f.fecha, f.cierre) for f in _spy(s)] == [(D1, Decimal("500")),
                                                      (D2, Decimal("510"))]
    assert tareas.tickers_vigilados(s) == []


def test_sin_nada_seguido_la_preparacion_guarda_spy(
        sesion_agente: Session, monkeypatch: pytest.MonkeyPatch) -> None:
    s = sesion_agente
    monkeypatch.setattr(universo_foto, "refrescar_si_hay_foto_nueva",
                        lambda sesion: {"estado": "sin_foto"})
    barras = {"SPY": [_barra(D1, "500"), _barra(D2, "510")]}
    tareas.hacer_preparacion(s, _ej(s, Tarea.PREPARACION, D2), D2, _falso(barras))
    assert [(f.fecha, f.cierre) for f in _spy(s)] == [(D1, Decimal("500")),
                                                      (D2, Decimal("510"))]
    assert tareas.tickers_vigilados(s) == []


def test_spy_busca_desde_la_primera_decision(sesion_agente: Session) -> None:
    s = sesion_agente
    antigua = D2 - timedelta(days=800)
    s.add(Decision(fecha_ny=antigua, tipo="nada", propuesta={}, razonamiento="r", modelo="m"))
    s.flush()
    llamadas: list = []
    barras = {"SPY": [_barra(antigua, "400"), _barra(D2, "510")]}
    tareas.hacer_despertar(s, _ej(s, Tarea.DESPERTAR, D2), D2, _falso(barras, llamadas))
    desde_spy = next(d for t, d in llamadas if t == ["SPY"])
    assert desde_spy <= antigua
    assert [(f.fecha, f.cierre) for f in _spy(s)] == [(antigua, Decimal("400")),
                                                      (D2, Decimal("510"))]


def test_con_uno_seguido_spy_no_cambia_lo_vigilado(sesion_agente: Session) -> None:
    s = sesion_agente
    s.add(Seguimiento(ticker="AAA", motivo="m"))
    s.flush()
    llamadas: list = []
    barras = {"AAA": [_barra(D1, "100"), _barra(D2, "101")],
              "SPY": [_barra(D1, "500"), _barra(D2, "510")]}
    tareas.hacer_despertar(s, _ej(s, Tarea.DESPERTAR, D2), D2, _falso(barras, llamadas))
    assert tareas.tickers_vigilados(s) == ["AAA"]
    assert (["AAA"], D2 - timedelta(days=400)) in llamadas
    assert ["SPY"] in [t for t, _ in llamadas]
    assert s.execute(text(
        "select count(*) from agente.precios where ticker = 'AAA'")).scalar_one() == 2
    assert [(f.fecha, f.cierre) for f in _spy(s)] == [(D1, Decimal("500")),
                                                      (D2, Decimal("510"))]
    assert not [e for e in _eventos(s) if e.ticker == "SPY"]
    assert not [e for e in _eventos(s)
                if e.tipo == "sin_datos" and "SPY" in (e.datos or {}).get("tickers", [])]


def test_la_tesis_resuelta_lleva_el_retorno_spy(sesion_agente: Session) -> None:
    s = sesion_agente
    d = Decision(fecha_ny=D1, tipo="nada", propuesta={}, razonamiento="r", modelo="m")
    s.add(d)
    s.flush()
    s.add(Tesis(decision_id=d.id, ticker="AAA", texto="texto",
                precio_referencia=Decimal("100"), fecha_referencia=D1,
                objetivo=Decimal("120"), invalidacion=Decimal("90"),
                fecha_limite=date(2027, 3, 31), confianza="media", estado="abierta"))
    libro.guardar_precios(s, "AAA", [(D1, None, None, None, Decimal("100"), 1)])
    barras = {"AAA": [_barra(D1, "100"), _barra(D2, "121")],
              "SPY": [_barra(D1, "500"), _barra(D2, "510")]}
    tareas.hacer_despertar(s, _ej(s, Tarea.DESPERTAR, D2), D2, _falso(barras))
    f = s.execute(text("select estado, retorno_ticker, retorno_spy from agente.tesis")).one()
    assert f.estado == "acertada"
    assert f.retorno_ticker == Decimal("0.21")
    assert f.retorno_spy == Decimal("0.02")


def test_spy_sube_un_10_porciento_sin_alertas(sesion_agente: Session) -> None:
    s = sesion_agente
    s.add(Seguimiento(ticker="AAA", motivo="m"))
    s.flush()
    barras = {"AAA": [_barra(D1, "100"), _barra(D2, "100")],
              "SPY": [_barra(D1, "500"), _barra(D2, "550")]}
    extendido: list = []

    def pedir(tickers, franja, dia):  # noqa: ANN001, ANN202
        extendido.append(list(tickers))
        return {}

    tareas.hacer_despertar(s, _ej(s, Tarea.DESPERTAR, D2), D2, _falso(barras), pedir)
    assert [(f.fecha, f.cierre) for f in _spy(s)] == [(D1, Decimal("500")),
                                                      (D2, Decimal("550"))]
    assert extendido == [["AAA"]]
    ev = _eventos(s)
    assert not [e for e in ev if e.ticker == "SPY"]
    assert not [e for e in ev if e.origen == "vigia" and e.tipo != "ciclo_pendiente"]
    assert next(e for e in ev if e.tipo == "ciclo_pendiente").datos["alerts"] is False
