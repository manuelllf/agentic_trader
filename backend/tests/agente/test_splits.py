"""Splits 10:1: la serie comparada no salta, la posición se ajusta una sola vez."""

from __future__ import annotations

from datetime import date, datetime, timedelta
from decimal import Decimal
from zoneinfo import ZoneInfo

import pytest
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.agente import libro, memoria, tareas, tesis
from app.agente.datos import Barra
from app.agente.herramientas import Contexto, ejecutar
from app.agente.libro import Accion
from app.agente.models import Decision, Ejecutada, Seguimiento, Tesis
from app.agente.reloj import Tarea
from app.config import settings

NY = ZoneInfo("America/New_York")
D0, D1, D2 = date(2026, 11, 16), date(2026, 11, 17), date(2026, 11, 18)


@pytest.fixture(autouse=True)
def _comision_fija(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(settings, "commission_per_share", 0.005)
    monkeypatch.setattr(settings, "commission_min", 1)
    monkeypatch.setattr(settings, "commission_max_pct", 1)


def _barra(dia: date, cierre: str, *, apertura: str | None = None,
           split: str = "1") -> Barra:
    return Barra(dia, Decimal(apertura) if apertura else None, None, None,
                 Decimal(cierre), 1000, Decimal("0"), Decimal(split))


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


def _cierres(s: Session, ticker: str, filas: list[tuple[date, str]]) -> None:
    libro.guardar_precios(s, ticker, [
        (d, None, None, None, Decimal(c), 1000) for d, c in filas])


def _split(s: Session, ticker: str, dia: date, ratio: str) -> None:
    s.execute(text("insert into agente.splits (ticker, fecha, ratio) values (:t, :f, :r)"),
              {"t": ticker, "f": dia, "r": ratio})
    s.flush()


def _eventos(s: Session, tipo: str) -> list:
    s.flush()
    return s.execute(text("select ticker, datos from agente.eventos where tipo = :t "
                          "order by id"), {"t": tipo}).all()


def _decision(s: Session, fecha: date = D1, propuesta: dict | None = None) -> int:
    d = Decision(fecha_ny=fecha, tipo="operar", propuesta=propuesta or {},
                 razonamiento="r", modelo="m")
    s.add(d)
    s.flush()
    return d.id


def _posicion(s: Session, ticker: str, acciones: str, precio: str) -> None:
    libro.abrir_libro(s, D1)
    o = libro.crear_orden(s, _decision(s), ticker, "compra", D1,
                          acciones=Decimal(acciones))
    s.add(Ejecutada(orden_id=o.id,
                    ejecutada_en=datetime(D1.year, D1.month, D1.day, 9, 35, tzinfo=NY),
                    acciones=Decimal(acciones), precio=Decimal(precio),
                    comision=Decimal("1")))
    o.estado = "ejecutada"
    s.flush()


def test_vigilado_sin_posicion_registra_el_split_y_la_serie_no_salta(
        sesion_agente: Session) -> None:
    s = sesion_agente
    _cierres(s, "AAA", [(D0, "900"), (D1, "800")])
    s.execute(text(
        "insert into agente.seguimiento (ticker, motivo, desde, niveles, creado, "
        "creado_por, actualizado_en, actualizado_por) values ('AAA', 'm', :d0, "
        "'[{\"precio\": 82, \"direccion\": \"abajo\", \"motivo\": \"x\"}]'::jsonb, "
        "'2026-11-16T17:00:00Z', 'test', '2026-11-16T17:00:00Z', 'test')"), {"d0": D0})
    s.flush()
    llamadas: list = []
    barras = {"AAA": [_barra(D1, "800"), _barra(D2, "81", split="10")],
              "SPY": [_barra(D2, "500")]}
    tareas.hacer_despertar(s, _ej(s, Tarea.DESPERTAR, D2), D2, _falso(barras, llamadas))

    # La carga normal vuelve al primer cierre guardado: el split pasado se ve y se guarda.
    assert (["AAA"], D0) in llamadas
    n = s.execute(text("select count(*) from agente.splits where ticker = 'AAA' "
                       "and fecha = :f and ratio = 10"), {"f": D2}).scalar_one()
    assert n == 1
    assert _eventos(s, "nivel_cruzado") == []
    assert _eventos(s, "movimiento_fuerte") == []

    r = ejecutar(s, "price", {"ticker": "AAA"}, Contexto(hoy=D2))["companies"][0]
    assert r["last_close"] == 81.0
    assert r["change_1d"] == round(81 / 80 - 1, 4)
    assert r["drawdown_from_1y_high"] == round(81 / 90 - 1, 4)


def test_en_cartera_el_split_se_aplica_una_sola_vez(sesion_agente: Session) -> None:
    s = sesion_agente
    _posicion(s, "AAA", "10", "100")
    _cierres(s, "AAA", [(D1, "100")])
    barras = {"AAA": [_barra(D2, "10.5", apertura="10.2", split="10")],
              "SPY": [_barra(D2, "500")]}
    tareas.hacer_despertar(s, _ej(s, Tarea.DESPERTAR, D2), D2, _falso(barras))

    assert libro.estado_posiciones(s)["AAA"] == (Decimal("100"), Decimal("10.01"))
    assert libro.registrar_acciones(
        s, [Accion("AAA", D2, Decimal("0"), Decimal("10"))]) == 0
    assert libro.estado_posiciones(s)["AAA"][0] == Decimal("100")
    valor = s.execute(text("select valor_posiciones from agente.valor_diario "
                           "where fecha = :f"), {"f": D2}).scalar_one()
    assert valor == Decimal("1050")
    assert _eventos(s, "movimiento_fuerte") == []
    # El día anterior al split la cartera vale como entonces: 10 acciones a 100.
    assert libro.cartera(s, D1).posiciones[0].valor == Decimal("1000")


def test_ejecucion_ajusta_el_cierre_previo_al_hueco(sesion_agente: Session) -> None:
    s = sesion_agente
    libro.abrir_libro(s, D1)
    libro.crear_orden(s, _decision(s), "AAA", "compra", D2, importe=Decimal("1000"))
    barras = {"AAA": [_barra(D1, "800"), _barra(D2, "86", apertura="85", split="10")]}
    tareas.hacer_ejecucion(s, _ej(s, Tarea.EJECUCION, D2), D2,
                           datetime(D2.year, D2.month, D2.day, 9, 35, tzinfo=NY),
                           _falso(barras))
    estado = s.execute(text("select estado from agente.ordenes")).scalar_one()
    assert estado == "rechazada_apertura"
    n = s.execute(text("select count(*) from agente.splits where ticker = 'AAA' "
                       "and fecha = :f"), {"f": D2}).scalar_one()
    assert n == 1


def test_ejecucion_con_split_valora_la_posicion_previa(sesion_agente: Session) -> None:
    s = sesion_agente
    _posicion(s, "AAA", "5", "800")
    libro.crear_orden(s, _decision(s), "AAA", "compra", D2, importe=Decimal("410"))
    barras = {"AAA": [_barra(D1, "800"), _barra(D2, "83", apertura="82", split="10")]}
    tareas.hacer_ejecucion(s, _ej(s, Tarea.EJECUCION, D2), D2,
                           datetime(D2.year, D2.month, D2.day, 9, 35, tzinfo=NY),
                           _falso(barras))
    # Con el split ya registrado, la posición previa vale 50 a 82 y la compra supera el peso
    # máximo; sin registrarlo valdría 5 a 82 y pasaría.
    acc, _cm = libro.estado_posiciones(s)["AAA"]
    assert acc == Decimal("50")
    fila = s.execute(text("select estado, motivo from agente.ordenes "
                          "where estado <> 'ejecutada' order by id desc limit 1")).one()
    assert fila.estado == "rechazada_limites" and "peso_maximo" in fila.motivo


def test_price_y_screen_con_split_guardado(sesion_agente: Session) -> None:
    s = sesion_agente
    filas = [(D2 - timedelta(days=29 - i), "800") for i in range(29)]
    filas[0] = (filas[0][0], "900")
    filas.append((D2, "81"))
    _cierres(s, "AAA", filas)
    _split(s, "AAA", D2, "10")
    s.add(Seguimiento(ticker="AAA", motivo="m"))
    s.flush()
    r = ejecutar(s, "price", {"ticker": "AAA"}, Contexto(hoy=D2))["companies"][0]
    assert r["change_1d"] == round(81 / 80 - 1, 4)
    assert r["drawdown_from_1y_high"] == round(81 / 90 - 1, 4)
    scr = ejecutar(s, "screen", {}, Contexto(hoy=D2))
    fila = next(x for x in scr["rows"] if x.startswith("AAA "))
    assert "-10.0" in fila


def test_memoria_no_cuenta_el_split_como_perdida(sesion_agente: Session) -> None:
    s = sesion_agente
    _cierres(s, "AAA", [(D1, "100"), (D2, "11")])
    _cierres(s, "SPY", [(D1, "500"), (D2, "505")])
    _split(s, "AAA", D2, "10")
    propuesta = {"operaciones": [{"ticker": "AAA", "lado": "compra"}]}
    _decision(s, D1, propuesta)
    op = memoria.decisiones_recientes(s, 5, D2)[0]["operations"][0]
    assert op["return_since_pct"] == 10.0
    assert op["vs_spy_pct"] == 9.0
    # Cerradas: compra de 10 a 100 el D1 y venta de 100 a 11 el D2, ya partido el precio.
    _posicion(s, "AAA", "10", "100")
    venta = libro.crear_orden(s, _decision(s, D2), "AAA", "venta", D2,
                              acciones=Decimal("100"))
    s.add(Ejecutada(orden_id=venta.id,
                    ejecutada_en=datetime(D2.year, D2.month, D2.day, 9, 35, tzinfo=NY),
                    acciones=Decimal("100"), precio=Decimal("11"), comision=Decimal("1")))
    venta.estado = "ejecutada"
    s.flush()
    cerrada = memoria.rendimiento_resumen(s, D2)["closed_trades"][-1]
    assert cerrada["ticker"] == "AAA" and cerrada["shares"] == 100.0
    assert cerrada["avg_buy"] == 10.01 and cerrada["net_return_pct"] == 9.79


def test_tesis_con_split_de_spy(sesion_agente: Session) -> None:
    s = sesion_agente
    t = Tesis(decision_id=_decision(s, D1), ticker="AAA", texto="texto",
              precio_referencia=Decimal("100"), fecha_referencia=D1,
              objetivo=Decimal("120"), invalidacion=Decimal("90"),
              fecha_limite=date(2027, 3, 31), confianza="media", estado="abierta")
    s.add(t)
    s.flush()
    _cierres(s, "AAA", [(D2, "121")])
    _cierres(s, "SPY", [(D1, "500"), (D2, "55")])
    _split(s, "SPY", D2, "10")
    assert tesis.puntuar(s, D2) == 1
    f = s.execute(text("select retorno_ticker, retorno_spy from agente.tesis "
                       "where id = :i"), {"i": t.id}).one()
    assert f.retorno_ticker == Decimal("0.21")
    assert f.retorno_spy == Decimal("0.1")


def test_nivel_guardado_con_fecha_se_ajusta_en_la_watchlist(
        sesion_agente: Session) -> None:
    s = sesion_agente
    _cierres(s, "AAA", [(D1, "800"), (D2, "81")])
    _split(s, "AAA", D2, "10")
    s.add(Seguimiento(ticker="AAA", motivo="m", desde=D1, niveles=[
        {"precio": 820, "direccion": "abajo", "motivo": "x", "fecha": D1.isoformat()}]))
    s.flush()
    # actualizado_en es ahora (la fila nace hoy): manda la fecha del nivel, no la fila.
    fila = ejecutar(s, "watchlist", {}, Contexto(hoy=D2))["watching"][0]
    assert abs(fila["levels"][0]["precio"] - 82.0) < 1e-9


def test_herramienta_valuation_usa_el_ultimo_cierre(sesion_agente: Session) -> None:
    s = sesion_agente
    _cierres(s, "AAA", [(D1, "800"), (D2, "81")])
    _split(s, "AAA", D2, "10")
    r = ejecutar(s, "valuation",
                 {"ticker": "AAA", "scenarios": [{"name": "base", "eps": 8.1, "pe": 20}]},
                 Contexto(hoy=D2))
    assert r["price"] == 81.0
