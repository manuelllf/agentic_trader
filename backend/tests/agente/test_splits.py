"""Splits 10:1: la serie comparada no salta, la posición se ajusta una sola vez."""

from __future__ import annotations

from datetime import date, datetime, timedelta
from decimal import Decimal
from zoneinfo import ZoneInfo

import pytest
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.agente import herramientas, libro, memoria, tareas, tesis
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
        sesion_agente: Session, monkeypatch: pytest.MonkeyPatch) -> None:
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

    monkeypatch.setattr(herramientas, "_descargar", _falso(barras))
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


def test_price_y_screen_con_split_guardado(
        sesion_agente: Session, monkeypatch: pytest.MonkeyPatch) -> None:
    s = sesion_agente
    monkeypatch.setattr(herramientas, "_descargar", _falso({}))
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


def test_herramienta_valuation_usa_el_ultimo_cierre(
        sesion_agente: Session, monkeypatch: pytest.MonkeyPatch) -> None:
    s = sesion_agente
    monkeypatch.setattr(herramientas, "_descargar", _falso({}))
    _cierres(s, "AAA", [(D1, "800"), (D2, "81")])
    _split(s, "AAA", D2, "10")
    r = ejecutar(s, "valuation",
                 {"ticker": "AAA", "scenarios": [{"name": "base", "eps": 8.1, "pe": 20}]},
                 Contexto(hoy=D2))
    assert r["price"] == 81.0


HOY_SPLITS = date(2026, 12, 18)


def _serie_split(hoy: date, n: int, pre: list[str],
                 post: list[str]) -> tuple[list[date], list[str]]:
    """n cierres seguidos acabados hoy-2; el último de `pre` precede al primero de `post`."""
    assert len(pre) + len(post) == n
    ultimo = hoy - timedelta(days=2)
    dias = [ultimo - timedelta(days=n - 1 - i) for i in range(n)]
    return dias, pre + post


def test_price_repara_un_split_25_1_ausente_con_barra_reciente(
        sesion_agente: Session, monkeypatch: pytest.MonkeyPatch) -> None:
    s = sesion_agente
    dias, cierres = _serie_split(HOY_SPLITS, 210, ["4194.31"] * 200,
                                 ["176.19", "170", "165", "160", "158", "156", "155", "154",
                                  "153.5", "153"])
    dia_split = dias[200]
    _cierres(s, "BKNG", list(zip(dias, cierres, strict=True)))
    barras = {"BKNG": [
        _barra(d, c, split="25" if d == dia_split else "1")
        for d, c in zip(dias, cierres, strict=True)]}
    llamadas: list = []
    monkeypatch.setattr(herramientas, "_descargar", _falso(barras, llamadas))

    r = ejecutar(s, "price", {"ticker": "BKNG"}, Contexto(hoy=HOY_SPLITS))["companies"][0]

    # Descarga una vez desde el primer cierre guardado y guarda el split oficial.
    assert llamadas == [(["BKNG"], dias[0])]
    fila = s.execute(text("select ratio from agente.splits where ticker = 'BKNG' and fecha = :f"),
                     {"f": dia_split}).one()
    assert fila.ratio == Decimal("25")
    # Los precios guardados siguen sin ajustar, tal como se negociaron.
    guardado = s.execute(text("select cierre from agente.precios where ticker = 'BKNG' "
                              "and fecha = :f"), {"f": dias[0]}).scalar_one()
    assert guardado == Decimal("4194.31")
    # Las cifras van ya en las unidades del último cierre (153, no 4194).
    ajustados = [4194.31 / 25] * 200 + [float(c) for c in cierres[200:]]
    assert r["last_close"] == 153.0
    assert r["ma200"] == round(sum(ajustados[-200:]) / 200, 2)
    assert r["drawdown_from_1y_high"] == round(153.0 / 176.19 - 1, 4)
    assert r["change_1d"] == round(153.0 / 153.5 - 1, 4)
    assert r["volatility_annual"] is not None and r["volatility_annual"] < 1.0
    assert "warning" not in r

    # Una segunda llamada no vuelve a descargar.
    ejecutar(s, "price", {"ticker": "BKNG"}, Contexto(hoy=HOY_SPLITS))
    assert llamadas == [(["BKNG"], dias[0])]


def test_price_repara_un_split_3_2_ausente(
        sesion_agente: Session, monkeypatch: pytest.MonkeyPatch) -> None:
    s = sesion_agente
    dias, cierres = _serie_split(HOY_SPLITS, 60, ["150"] * 55,
                                 ["100", "98", "95", "92", "90"])
    dia_split = dias[55]
    _cierres(s, "TR82", list(zip(dias, cierres, strict=True)))
    barras = {"TR82": [
        _barra(d, c, split="1.5" if d == dia_split else "1")
        for d, c in zip(dias, cierres, strict=True)]}
    llamadas: list = []
    monkeypatch.setattr(herramientas, "_descargar", _falso(barras, llamadas))

    r = ejecutar(s, "price", {"ticker": "TR82"}, Contexto(hoy=HOY_SPLITS))["companies"][0]

    assert llamadas == [(["TR82"], dias[0])]
    fila = s.execute(text("select ratio from agente.splits where ticker = 'TR82' and fecha = :f"),
                     {"f": dia_split}).one()
    assert fila.ratio == Decimal("1.5")
    assert r["last_close"] == 90.0
    assert r["ma50"] == round((100 * 45 + 100 + 98 + 95 + 92 + 90) / 50, 2)
    assert r["drawdown_from_1y_high"] == round(90.0 / 100.0 - 1, 4)


def test_price_no_inventa_split_ante_un_movimiento_real(
        sesion_agente: Session, monkeypatch: pytest.MonkeyPatch) -> None:
    s = sesion_agente
    datos: dict[str, list[Barra]] = {}
    for ticker, ultimo in (("REALU", "186"), ("REALD", "45")):
        dias, cierres = _serie_split(HOY_SPLITS, 30, ["100"] * 29, [ultimo])
        _cierres(s, ticker, list(zip(dias, cierres, strict=True)))
        datos[ticker] = [_barra(d, c) for d, c in zip(dias, cierres, strict=True)]
    llamadas: list = []
    monkeypatch.setattr(herramientas, "_descargar", _falso(datos, llamadas))
    ctx = Contexto(hoy=HOY_SPLITS)

    # Dos rondas: una descarga de comprobación por ticker y ninguna más.
    for _ in range(2):
        r = ejecutar(s, "price", {"tickers": ["REALU", "REALD"]}, ctx)["companies"]
    assert sorted(llamadas) == sorted([(["REALU"], llamadas[0][1]), (["REALD"], llamadas[1][1])])
    assert len(llamadas) == 2
    assert s.execute(text("select count(*) from agente.splits "
                          "where ticker in ('REALU', 'REALD')")).scalar_one() == 0
    assert r[0]["change_1d"] == 0.86 and r[1]["change_1d"] == -0.55
    assert "warning" not in r[0] and "warning" not in r[1]


def test_price_avisa_si_no_puede_comprobar_los_splits(
        sesion_agente: Session, monkeypatch: pytest.MonkeyPatch) -> None:
    s = sesion_agente
    dias, cierres = _serie_split(HOY_SPLITS, 30, ["1000"] * 25,
                                 ["40", "40.5", "41", "41.5", "42"])
    _cierres(s, "FALLA", list(zip(dias, cierres, strict=True)))

    def roto(tickers: list[str], desde: date) -> dict[str, list[Barra]]:
        raise RuntimeError("sin red")

    monkeypatch.setattr(herramientas, "_descargar", roto)
    r = ejecutar(s, "price", {"ticker": "FALLA"}, Contexto(hoy=HOY_SPLITS))["companies"][0]

    assert "error" not in r
    assert r["last_close"] == 42.0
    assert "split" in r["warning"].lower()
    n = s.execute(text("select count(*) from agente.splits where ticker = 'FALLA'")).scalar_one()
    assert n == 0


def test_price_tras_revertir_el_savepoint_vuelve_a_descargar(
        sesion_agente: Session, monkeypatch: pytest.MonkeyPatch) -> None:
    s = sesion_agente
    dias, cierres = _serie_split(HOY_SPLITS, 210, ["4194.31"] * 200,
                                 ["176.19", "170", "165", "160", "158", "156", "155", "154",
                                  "153.5", "153"])
    dia_split = dias[200]
    _cierres(s, "RBK", list(zip(dias, cierres, strict=True)))
    barras = {"RBK": [
        _barra(d, c, split="25" if d == dia_split else "1")
        for d, c in zip(dias, cierres, strict=True)]}
    llamadas: list = []
    monkeypatch.setattr(herramientas, "_descargar", _falso(barras, llamadas))

    # El ciclo deshace el savepoint tras llamar a price: la marca no debe sobrevivir.
    with pytest.raises(RuntimeError, match="rollback"), s.begin_nested():
        ejecutar(s, "price", {"ticker": "RBK"}, Contexto(hoy=HOY_SPLITS))
        raise RuntimeError("rollback")
    n = s.execute(text("select count(*) from agente.splits where ticker = 'RBK'")).scalar_one()
    assert n == 0
    assert len(llamadas) == 1

    # Sin marca superviviente: descarga otra vez y las cifras salen ajustadas.
    r = ejecutar(s, "price", {"ticker": "RBK"}, Contexto(hoy=HOY_SPLITS))["companies"][0]
    assert len(llamadas) == 2
    assert "warning" not in r
    fila = s.execute(text("select ratio from agente.splits where ticker = 'RBK' and fecha = :f"),
                     {"f": dia_split}).one()
    assert fila.ratio == Decimal("25")
    ajustados = [4194.31 / 25] * 200 + [float(c) for c in cierres[200:]]
    assert r["ma200"] == round(sum(ajustados[-200:]) / 200, 2)


def test_price_recomprueba_al_dia_siguiente_un_split_tras_la_ultima_barra(
        sesion_agente: Session, monkeypatch: pytest.MonkeyPatch) -> None:
    s = sesion_agente
    ultimo = date(2026, 12, 15)
    dias = [ultimo - timedelta(days=59 - i) for i in range(60)]
    _cierres(s, "RNEW", [(d, "4000") for d in dias])
    base = [_barra(d, "4000") for d in dias]
    nueva = _barra(date(2026, 12, 16), "200", split="20")
    hay_nueva = [False]
    llamadas: list = []

    def descargar(tickers: list[str], desde: date) -> dict[str, list[Barra]]:
        llamadas.append((list(tickers), desde))
        return {"RNEW": base + ([nueva] if hay_nueva[0] else [])}

    monkeypatch.setattr(herramientas, "_descargar", descargar)

    r1 = ejecutar(s, "price", {"ticker": "RNEW"}, Contexto(hoy=date(2026, 12, 16)))["companies"][0]
    assert r1["last_close"] == 4000.0 and r1["last_date"] == "2026-12-15"
    assert len(llamadas) == 1

    # Al día siguiente el split ya existe en Yahoo: en el mismo proceso hay que verlo.
    hay_nueva[0] = True
    r2 = ejecutar(s, "price", {"ticker": "RNEW"}, Contexto(hoy=date(2026, 12, 17)))["companies"][0]
    assert len(llamadas) == 2
    fila = s.execute(text("select ratio from agente.splits where ticker = 'RNEW' and fecha = :f"),
                     {"f": date(2026, 12, 16)}).one()
    assert fila.ratio == Decimal("20")
    assert r2["last_close"] == 200.0 and r2["last_date"] == "2026-12-16"
    assert r2["change_1d"] == 0.0

    # El mismo día de mercado no se descarga otra vez.
    ejecutar(s, "price", {"ticker": "RNEW"}, Contexto(hoy=date(2026, 12, 17)))
    assert len(llamadas) == 2


def _conteos(s: Session, ticker: str) -> tuple[int, int, int]:
    s.flush()
    return (
        s.execute(text("select count(*) from agente.precios where ticker = :t"),
                  {"t": ticker}).scalar_one(),
        s.execute(text("select count(*) from agente.splits where ticker = :t"),
                  {"t": ticker}).scalar_one(),
        s.execute(text("select count(*) from agente.eventos where ticker = :t "
                       "and tipo = 'splits_comprobados'"), {"t": ticker}).scalar_one(),
    )


def test_solo_lectura_reciente_no_escribe_y_ajusta_en_memoria(
        sesion_agente: Session, monkeypatch: pytest.MonkeyPatch) -> None:
    s = sesion_agente
    dias, cierres = _serie_split(HOY_SPLITS, 60, ["4000"] * 50, ["200"] * 10)
    _cierres(s, "ROREC", list(zip(dias, cierres, strict=True)))
    barras = {"ROREC": [
        _barra(d, c, split="20" if d == dias[50] else "1")
        for d, c in zip(dias, cierres, strict=True)]}
    monkeypatch.setattr(herramientas, "_descargar", _falso(barras))
    antes = _conteos(s, "ROREC")

    r = ejecutar(s, "price", {"ticker": "ROREC"},
                 Contexto(hoy=HOY_SPLITS, solo_lectura=True))["companies"][0]

    assert _conteos(s, "ROREC") == antes
    assert "warning" not in r
    assert r["ma50"] == 200.0
    assert r["volatility_annual"] is not None and r["volatility_annual"] < 1.0


def test_solo_lectura_sin_descarga_avisa_y_no_escribe(
        sesion_agente: Session, monkeypatch: pytest.MonkeyPatch) -> None:
    s = sesion_agente
    dias, cierres = _serie_split(HOY_SPLITS, 30, ["100"] * 30, [])
    _cierres(s, "ROFALLA", list(zip(dias, cierres, strict=True)))

    def descargar(tickers: list[str], desde: date) -> dict[str, list[Barra]]:
        raise RuntimeError("sin red")

    monkeypatch.setattr(herramientas, "_descargar", descargar)
    antes = _conteos(s, "ROFALLA")

    r = ejecutar(s, "price", {"ticker": "ROFALLA"},
                 Contexto(hoy=HOY_SPLITS, solo_lectura=True))["companies"][0]

    assert "could not verify splits" in r["warning"]
    assert _conteos(s, "ROFALLA") == antes


def test_solo_lectura_vieja_descarga_en_memoria_sin_escribir(
        sesion_agente: Session, monkeypatch: pytest.MonkeyPatch) -> None:
    s = sesion_agente
    viejos = [HOY_SPLITS - timedelta(days=40 - i) for i in range(30)]
    _cierres(s, "ROVIEJA", [(d, "4000") for d in viejos])
    dias, cierres = _serie_split(HOY_SPLITS, 60, ["4000"] * 50, ["200"] * 10)
    barras = {"ROVIEJA": [
        _barra(d, c, split="20" if d == dias[50] else "1")
        for d, c in zip(dias, cierres, strict=True)]}
    monkeypatch.setattr(herramientas, "_descargar", _falso(barras))
    antes = _conteos(s, "ROVIEJA")

    r = ejecutar(s, "price", {"ticker": "ROVIEJA"},
                 Contexto(hoy=HOY_SPLITS, solo_lectura=True))["companies"][0]

    assert _conteos(s, "ROVIEJA") == antes
    assert "warning" not in r
    assert r["last_close"] == 200.0
    assert r["ma50"] == 200.0


def test_dos_llamadas_concurrentes_no_duplican_el_evento(
        sesion_agente: Session, monkeypatch: pytest.MonkeyPatch) -> None:
    import threading
    import time

    from app.agente import base as base_agente

    s = sesion_agente
    dias, cierres = _serie_split(HOY_SPLITS, 30, ["4000"] * 25, ["200"] * 5)
    _cierres(s, "CONCL", list(zip(dias, cierres, strict=True)))
    s.commit()
    barras = {"CONCL": [
        _barra(d, c, split="20" if d == dias[25] else "1")
        for d, c in zip(dias, cierres, strict=True)]}

    def descargar(tickers: list[str], desde: date) -> dict[str, list[Barra]]:
        time.sleep(0.3)
        return {t: barras[t] for t in tickers if t in barras}

    monkeypatch.setattr(herramientas, "_descargar", descargar)
    errores: list[Exception] = []

    def trabajo() -> None:
        sx = Session(base_agente.motor(), autoflush=False, info={"agente": True})
        try:
            ejecutar(sx, "price", {"ticker": "CONCL"}, Contexto(hoy=HOY_SPLITS))
            sx.commit()
        except Exception as e:  # noqa: BLE001 - el test recoge el fallo del hilo
            errores.append(e)
            sx.rollback()
        finally:
            sx.close()

    hilos = [threading.Thread(target=trabajo) for _ in range(2)]
    for h in hilos:
        h.start()
    for h in hilos:
        h.join(60)

    assert not errores
    n = s.execute(text(
        "select count(*) from agente.eventos where ticker = 'CONCL' "
        "and tipo = 'splits_comprobados'")).scalar_one()
    assert n == 1
def _px_sp(ticker: str, precio: str, previo: str | None = None) -> libro.PrecioApertura:
    p = Decimal(precio)
    return libro.PrecioApertura(ticker, Decimal(previo) if previo else p, p)


def _orden_sp(s: Session, ticker: str, lado: str, *, acciones: str | None = None,
              importe: str | None = None) -> int:
    d = Decision(fecha_ny=D1, tipo="operar", propuesta={}, razonamiento="r", modelo="m")
    s.add(d)
    s.flush()
    libro.crear_orden(s, d.id, ticker, lado, D1,
                      acciones=Decimal(acciones) if acciones else None,
                      importe=Decimal(importe) if importe else None)
    return d.id


def _ejecutar_sp(s: Session, ticker: str, precio: str, previo: str | None = None):
    ahora = datetime(D2.year, D2.month, D2.day, 9, 30, tzinfo=NY)
    return libro.ejecutar_pendientes(s, D2, {ticker: _px_sp(ticker, precio, previo)}, ahora, False)


def test_compra_por_acciones_tras_split_10_1(sesion_agente: Session) -> None:
    s = sesion_agente
    libro.abrir_libro(s, D1)
    _orden_sp(s, "SPLA", "compra", acciones="1")
    _split(s, "SPLA", D2, "10")
    res = _ejecutar_sp(s, "SPLA", "80", "800")
    assert [e for _, e in res] == ["ejecutada"]
    assert libro.estado_posiciones(s)["SPLA"] == (Decimal("10"), Decimal("80.1"))
    assert libro.caja(s) == Decimal("4199")
    # Ejecutar dos veces no duplica el fill.
    assert _ejecutar_sp(s, "SPLA", "80", "800") == []
    assert libro.estado_posiciones(s)["SPLA"][0] == Decimal("10")


def test_compra_por_acciones_tras_reverse_1_10(sesion_agente: Session) -> None:
    s = sesion_agente
    libro.abrir_libro(s, D1)
    _orden_sp(s, "SPLB", "compra", acciones="10")
    _split(s, "SPLB", D2, "0.1")
    res = _ejecutar_sp(s, "SPLB", "100", "100")
    assert [e for _, e in res] == ["ejecutada"]
    assert libro.estado_posiciones(s)["SPLB"] == (Decimal("1"), Decimal("101"))
    assert libro.caja(s) == Decimal("4899")


def test_venta_total_tras_split_deja_cero(sesion_agente: Session) -> None:
    s = sesion_agente
    libro.abrir_libro(s, D1)
    dec = _orden_sp(s, "SPLC", "compra", acciones="5")
    ahora_d1 = datetime(D1.year, D1.month, D1.day, 9, 30, tzinfo=NY)
    libro.ejecutar_pendientes(s, D1, {"SPLC": _px_sp("SPLC", "150")}, ahora_d1, False)
    libro.crear_orden(s, dec, "SPLC", "venta", D1, acciones=Decimal("5"))
    _split(s, "SPLC", D2, "10")
    assert libro.estado_posiciones(s)["SPLC"][0] == Decimal("50")
    res = _ejecutar_sp(s, "SPLC", "15", "150")
    assert [e for _, e in res] == ["ejecutada"]
    assert libro.estado_posiciones(s) == {}
    assert libro.caja(s) == Decimal("4998")


def test_compra_tras_reverse_split_queda_en_fraccion(sesion_agente: Session) -> None:
    s = sesion_agente
    libro.abrir_libro(s, D1)
    _orden_sp(s, "SPLD", "compra", acciones="5")
    _split(s, "SPLD", D2, "0.5")
    res = _ejecutar_sp(s, "SPLD", "200", "200")
    assert [e for _, e in res] == ["ejecutada"]
    assert libro.estado_posiciones(s)["SPLD"] == (Decimal("2.5"), Decimal("200.4"))


def test_compra_por_importe_no_se_ajusta_dos_veces(sesion_agente: Session) -> None:
    s = sesion_agente
    libro.abrir_libro(s, D1)
    _orden_sp(s, "SPLG", "compra", importe="800")
    _split(s, "SPLG", D2, "10")
    res = _ejecutar_sp(s, "SPLG", "80", "800")
    assert [e for _, e in res] == ["ejecutada"]
    assert libro.estado_posiciones(s)["SPLG"][0] == Decimal("9.9875")


def test_split_sin_orden_pendiente_no_toca_nada(sesion_agente: Session) -> None:
    s = sesion_agente
    libro.abrir_libro(s, D1)
    _split(s, "SPLE", D2, "10")
    assert _ejecutar_sp(s, "SPLE", "80", "800") == []
    assert libro.estado_posiciones(s) == {}
    assert libro.caja(s) == Decimal("5000")


def test_split_registrado_despues_de_ejecutar_no_reescribe_el_fill(sesion_agente: Session) -> None:
    s = sesion_agente
    libro.abrir_libro(s, D1)
    _orden_sp(s, "SPLF", "compra", acciones="1")
    # El split ocurre en D2 pero su fila llega tras ejecutar: el fill queda como se ejecutó.
    res = _ejecutar_sp(s, "SPLF", "80", "800")
    assert [e for _, e in res] == ["ejecutada"]
    _split(s, "SPLF", D2, "10")
    assert libro.estado_posiciones(s)["SPLF"] == (Decimal("1"), Decimal("80.8"))


def _comprar_y_vender(s: Session, ticker: str, compradas: str, vendidas: str,
                      ratio: str) -> list[tuple[int, str]]:
    libro.abrir_libro(s, D1)
    dec = _orden_sp(s, ticker, "compra", acciones=compradas)
    ahora_d1 = datetime(D1.year, D1.month, D1.day, 9, 30, tzinfo=NY)
    libro.ejecutar_pendientes(s, D1, {ticker: _px_sp(ticker, "30")}, ahora_d1, False)
    libro.crear_orden(s, dec, ticker, "venta", D1, acciones=Decimal(vendidas))
    _split(s, ticker, D2, ratio)
    return _ejecutar_sp(s, ticker, "100", "100")


def _fill_venta(s: Session, ticker: str) -> Decimal:
    s.flush()
    return s.execute(text(
        "select e.acciones from agente.ejecutadas e join agente.ordenes o on o.id = e.orden_id "
        "where o.ticker = :t and o.lado = 'venta'"), {"t": ticker}).scalar_one()


@pytest.mark.parametrize("ratio", ["0.333333", "0.666667", "1.5", "0.142857", "10"])
def test_venta_total_tras_split_no_deja_residuo(sesion_agente: Session, ratio: str) -> None:
    s = sesion_agente
    res = _comprar_y_vender(s, "ODD", "9", "9", ratio)
    assert [e for _, e in res] == ["ejecutada"]
    # Todo lo que había al decidir se vende entero: la posición queda exactamente a cero.
    assert _fill_venta(s, "ODD") == Decimal("9") * Decimal(ratio)
    assert "ODD" not in libro.estado_posiciones(s)


@pytest.mark.parametrize("ratio", ["0.333333", "0.666667", "1.5", "0.142857", "10"])
def test_venta_parcial_tras_split_no_se_vuelve_total(sesion_agente: Session, ratio: str) -> None:
    s = sesion_agente
    res = _comprar_y_vender(s, "ODDP", "9", "8", ratio)
    assert [e for _, e in res] == ["ejecutada"]
    factor = Decimal(ratio)
    pedidas = (Decimal("8") * factor).quantize(Decimal("0.0001"), rounding="ROUND_DOWN")
    assert _fill_venta(s, "ODDP") == pedidas
    assert libro.estado_posiciones(s)["ODDP"][0] == Decimal("9") * factor - pedidas > 0


def test_venta_total_fraccionada_tras_split_tercio_deja_cero(sesion_agente: Session) -> None:
    s = sesion_agente
    res = _comprar_y_vender(s, "ODDF", "9.5", "9.5", "0.333333")
    assert [e for _, e in res] == ["ejecutada"]
    assert _fill_venta(s, "ODDF") == Decimal("9.5") * Decimal("0.333333")
    assert "ODDF" not in libro.estado_posiciones(s)
    # La caja cobra exactamente lo vendido, sin polvo: 5000 - 9.5*30 - 1 + 3.1666635*100 - 1.
    assert libro.caja(s) == Decimal("5000") - Decimal("285") - 1 \
        + Decimal("9.5") * Decimal("0.333333") * 100 - 1


def test_compra_tras_split_tercio_redondea_hacia_abajo_y_no_pasa_de_lo_ajustado(
        sesion_agente: Session) -> None:
    s = sesion_agente
    libro.abrir_libro(s, D1)
    _orden_sp(s, "ODDB", "compra", acciones="9")
    _split(s, "ODDB", D2, "0.333333")
    res = _ejecutar_sp(s, "ODDB", "100", "100")
    assert [e for _, e in res] == ["ejecutada"]
    # 9 * 0.333333 = 2.999997: el fill queda en 2.9999, nunca por encima de lo ajustado.
    assert libro.estado_posiciones(s)["ODDB"][0] == Decimal("2.9999")


D3 = date(2026, 11, 19)


def _ejecutar_dia(s: Session, ticker: str, dia: date, precio: str) -> list[tuple[int, str]]:
    ahora = datetime(dia.year, dia.month, dia.day, 9, 30, tzinfo=NY)
    return libro.ejecutar_pendientes(s, dia, {ticker: _px_sp(ticker, precio)}, ahora, False)


def _comprar_dia(s: Session, ticker: str, acciones: str, precio: str, dia: date) -> None:
    dec = _decision(s, dia)
    libro.crear_orden(s, dec, ticker, "compra", dia, acciones=Decimal(acciones))
    assert [e for _, e in _ejecutar_dia(s, ticker, dia, precio)] == ["ejecutada"]


def test_venta_total_no_vende_lo_comprado_tras_la_decision(sesion_agente: Session) -> None:
    """Repro de los dos revisores: compra 5, venta total decidida (objetivo D3), compra 3 el
    D2; al ejecutar debe vender las 5 decididas y dejar las 3 posteriores."""
    s = sesion_agente
    libro.abrir_libro(s, D1)
    _comprar_dia(s, "REV1", "5", "100", D1)
    assert libro.caja(s) == Decimal("4499")
    dec_venta = _decision(s, D1)
    libro.crear_orden(s, dec_venta, "REV1", "venta", D3, acciones=Decimal("5"))
    _comprar_dia(s, "REV1", "3", "110", D2)
    assert libro.caja(s) == Decimal("4168")
    res = _ejecutar_dia(s, "REV1", D3, "120")
    assert [e for _, e in res] == ["ejecutada"]
    assert _fill_venta(s, "REV1") == Decimal("5")
    assert libro.estado_posiciones(s)["REV1"][0] == Decimal("3")
    assert libro.caja(s) == Decimal("4767")


def test_venta_total_con_split_y_compra_en_medio(sesion_agente: Session) -> None:
    s = sesion_agente
    libro.abrir_libro(s, D1)
    _comprar_dia(s, "REV2", "5", "30", D1)
    dec_venta = _decision(s, D1)
    libro.crear_orden(s, dec_venta, "REV2", "venta", D3, acciones=Decimal("5"))
    _split(s, "REV2", D2, "10")
    _comprar_dia(s, "REV2", "3", "11", D2)  # ya con el split aplicado: 50 + 3
    assert libro.estado_posiciones(s)["REV2"][0] == Decimal("53")
    res = _ejecutar_dia(s, "REV2", D3, "12")
    assert [e for _, e in res] == ["ejecutada"]
    assert _fill_venta(s, "REV2") == Decimal("50")
    assert libro.estado_posiciones(s)["REV2"][0] == Decimal("3")


def test_venta_parcial_no_vende_lo_comprado_en_medio(sesion_agente: Session) -> None:
    s = sesion_agente
    libro.abrir_libro(s, D1)
    _comprar_dia(s, "REV3", "5", "100", D1)
    dec_venta = _decision(s, D1)
    libro.crear_orden(s, dec_venta, "REV3", "venta", D3, acciones=Decimal("2"))
    _comprar_dia(s, "REV3", "3", "110", D2)
    res = _ejecutar_dia(s, "REV3", D3, "120")
    assert [e for _, e in res] == ["ejecutada"]
    assert _fill_venta(s, "REV3") == Decimal("2")
    assert libro.estado_posiciones(s)["REV3"][0] == Decimal("6")
    assert libro.caja(s) == Decimal("4407")


def test_dos_ventas_pendientes_sobre_la_misma_posicion(sesion_agente: Session) -> None:
    s = sesion_agente
    libro.abrir_libro(s, D1)
    _comprar_dia(s, "REV4", "5", "100", D1)
    dec_total = _decision(s, D1)
    libro.crear_orden(s, dec_total, "REV4", "venta", D3, acciones=Decimal("5"))
    dec_parcial = _decision(s, D1)
    libro.crear_orden(s, dec_parcial, "REV4", "venta", D3, acciones=Decimal("2"))
    _comprar_dia(s, "REV4", "3", "110", D2)
    res = _ejecutar_dia(s, "REV4", D3, "120")
    assert [e for _, e in res] == ["ejecutada", "ejecutada"]
    s.flush()
    fills = s.execute(text(
        "select e.acciones from agente.ejecutadas e join agente.ordenes o on o.id = e.orden_id "
        "where o.ticker = 'REV4' and o.lado = 'venta' order by o.id")).scalars().all()
    assert fills == [Decimal("5"), Decimal("2")]
    assert libro.estado_posiciones(s)["REV4"][0] == Decimal("1")


def test_dos_ventas_totales_pendientes_no_venden_dos_veces(sesion_agente: Session) -> None:
    s = sesion_agente
    libro.abrir_libro(s, D1)
    _comprar_dia(s, "REV5", "5", "100", D1)
    for _ in range(2):
        dec = _decision(s, D1)
        libro.crear_orden(s, dec, "REV5", "venta", D2, acciones=Decimal("5"))
    _ejecutar_dia(s, "REV5", D2, "120")
    s.flush()
    total_vendido = s.execute(text(
        "select coalesce(sum(e.acciones), 0) from agente.ejecutadas e "
        "join agente.ordenes o on o.id = e.orden_id "
        "where o.ticker = 'REV5' and o.lado = 'venta'")).scalar_one()
    assert total_vendido == Decimal("5")
    assert "REV5" not in libro.estado_posiciones(s)


def test_orden_vieja_desde_el_float_del_tool_se_reconoce_total(sesion_agente: Session) -> None:
    """Repro del polvo por float: posición exacta tras tres reverse 1:3, venta decidida con el
    valor que publicaba el tool (`Decimal(str(float(pos)))`, formato anterior ya guardado)."""
    s = sesion_agente
    libro.abrir_libro(s, D1)
    _comprar_dia(s, "REV6", "9", "30", D1)
    dias = [D2, D3, date(2026, 11, 20)]
    for dia in dias:
        _split(s, "REV6", dia, "0.333333")
    s.flush()
    posicion = libro.estado_posiciones(s)["REV6"][0]
    assert posicion == Decimal("9") * Decimal("0.333333") ** 3
    dec_venta = _decision(s, dias[-1])
    libro.crear_orden(s, dec_venta, "REV6", "venta", date(2026, 11, 23),
                      acciones=Decimal(str(float(posicion))))
    res = _ejecutar_dia(s, "REV6", date(2026, 11, 23), "100")
    assert [e for _, e in res] == ["ejecutada"]
    assert _fill_venta(s, "REV6") == posicion
    assert "REV6" not in libro.estado_posiciones(s)


def test_portfolio_publica_las_acciones_exactas_en_texto(sesion_agente: Session) -> None:
    s = sesion_agente
    _posicion(s, "EXA1", "0.333332333334333333", "100")
    _cierres(s, "EXA1", [(D1, "100")])
    r = ejecutar(s, "portfolio", {}, Contexto(hoy=D1))
    pos = r["positions"][0]
    assert pos["shares"] == float(Decimal("0.333332333334333333"))  # el campo de hoy se queda
    assert pos["shares_exact"] == "0.333332333334333333"


def test_simulacion_aleatoria_entre_decision_y_ejecucion(sesion_agente: Session) -> None:
    """Semilla fija: compras y ventas (parciales y totales, exactas y desde el float viejo)
    decididas antes de ejecutar, con splits en medio. Cada fill y la caja de cada día deben
    igualar la regla escrita en la tarjeta: lo decidido ajustado por splits, sin pasar de lo
    tenido; lo total es la posición de la decisión ajustada, no la de la ejecución."""
    import random as _random
    from decimal import ROUND_DOWN

    from app.commissions import commission

    s = sesion_agente
    rng = _random.Random(20261226)
    libro.abrir_libro(s, D1)
    ticker, paso = "SIMR", Decimal("0.0001")
    shares, caja = Decimal(0), Decimal(5000)
    pendientes: list[dict] = []
    ventas_creadas = 0
    cobertura = {"total_con_compra_despues": 0, "total_desde_float": 0}

    def q_down(x: Decimal) -> Decimal:
        return x.quantize(paso, rounding=ROUND_DOWN)

    def ejecutar_dia(dia: date, precio: Decimal) -> None:
        nonlocal shares, caja, pendientes
        debidas = [p for p in pendientes if p["objetivo"] <= dia]
        if not debidas:
            return
        orden = sorted((p for p in debidas if p["lado"] == "venta"), key=lambda p: p["id"]) \
            + sorted((p for p in debidas if p["lado"] == "compra"), key=lambda p: p["id"])
        esperados: dict[int, Decimal] = {}
        for p in orden:
            if p["lado"] == "venta":
                es_total = p["decididas"] == p["en_decision"] \
                    or p["decididas"] == Decimal(str(float(p["en_decision"])))
                if es_total and p.get("compra_despues"):
                    cobertura["total_con_compra_despues"] += 1
                if es_total and p.get("desde_float"):
                    cobertura["total_desde_float"] += 1
                objetivo = p["en_decision"] * p["factor"] if es_total \
                    else q_down(p["decididas"] * p["factor"])
                fill = min(shares, objetivo)
                shares -= fill
                caja += fill * precio - commission(fill, precio)
            else:
                fill = q_down(p["decididas"] * p["factor"])
                shares += fill
                caja -= fill * precio + commission(fill, precio)
                for q in pendientes:
                    if q["lado"] == "venta" and q["objetivo"] > dia:
                        q["compra_despues"] = True
            esperados[p["id"]] = fill
        ahora = datetime(dia.year, dia.month, dia.day, 9, 30, tzinfo=NY)
        libro.ejecutar_pendientes(s, dia, {ticker: _px_sp(ticker, str(precio))}, ahora, False)
        s.flush()
        for pid, fill in esperados.items():
            real = s.execute(text(
                "select acciones from agente.ejecutadas where orden_id = :i"),
                {"i": pid}).scalars().first()
            if real is None:
                estado_o, motivo = s.execute(text(
                    "select estado, motivo from agente.ordenes where id = :i"),
                    {"i": pid}).one()
                raise AssertionError(f"sin fill el {dia} orden {pid}: {estado_o} {motivo}")
            assert real == fill, (dia, pid, real, fill)
        pendientes = [p for p in pendientes if p["objetivo"] > dia]
        estado = libro.estado_posiciones(s)
        assert estado.get(ticker, (Decimal(0),))[0] == shares
        assert libro.caja(s) == caja

    for idx in range(10):
        dia = D1 + timedelta(days=idx)
        precio = rng.choice([Decimal("10"), Decimal("25"), Decimal("50"), Decimal("100")])
        if idx and rng.random() < 0.35:
            ratio = rng.choice([Decimal("10"), Decimal("0.5"), Decimal("0.333333"), Decimal("2")])
            _split(s, ticker, dia, str(ratio))
            shares *= ratio
            for p in pendientes:
                p["factor"] *= ratio
        hay_ejecucion_hoy = any(p["objetivo"] <= dia for p in pendientes)
        dec = _decision(s, dia)
        comproy = False
        # Con una venta pendiente de mañana o pasado, hoy hay compra segura: es el hueco
        # «comprar entre la decisión y la ejecución» que la sim debe ejercitar siempre.
        compra_segura = any(p["lado"] == "venta" and p["objetivo"] > dia for p in pendientes)
        if compra_segura or rng.random() < 0.55:
            cant = rng.choice([Decimal("1"), Decimal("2")])
            # Sin pasar del peso máximo que el libro rechaza: la sim compara fills, no límites.
            if (shares + cant) * precio <= (caja + shares * precio) * Decimal("0.2"):
                o = libro.crear_orden(s, dec, ticker, "compra", dia, acciones=cant)
                pendientes.append({"id": o.id, "lado": "compra", "objetivo": dia,
                                   "decididas": cant, "en_decision": None, "factor": Decimal(1)})
                comproy = True
        if shares > 0 and not comproy and not hay_ejecucion_hoy:
            desde_float = False
            if ventas_creadas % 2 == 0:
                cant = Decimal(str(float(shares)))
                desde_float = True
            else:
                cant = q_down(shares * rng.choice(
                    [Decimal("0.25"), Decimal("0.5"), Decimal("0.75")]))
            if cant > 0:
                ventas_creadas += 1
                objetivo = dia + timedelta(days=2)
                o = libro.crear_orden(s, dec, ticker, "venta", objetivo, acciones=cant)
                pendientes.append({"id": o.id, "lado": "venta", "objetivo": objetivo,
                                   "decididas": cant, "en_decision": shares, "factor": Decimal(1),
                                   "desde_float": desde_float})
        ejecutar_dia(dia, precio)
    for extra in range(1, 4):
        ejecutar_dia(D1 + timedelta(days=9 + extra), Decimal("50"))
    # La semilla ejercita de verdad los dos huecos: sin cobertura el pase no valdría nada.
    assert cobertura["total_con_compra_despues"] >= 1, cobertura
    assert cobertura["total_desde_float"] >= 1, cobertura
