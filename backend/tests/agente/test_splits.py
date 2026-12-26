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
