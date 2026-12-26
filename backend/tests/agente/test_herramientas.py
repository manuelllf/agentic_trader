"""Herramientas del agente: caminos importantes y fallos que protegen datos."""

from __future__ import annotations

import json
from datetime import date, timedelta
from decimal import Decimal

from sqlalchemy import text

from app.agente import datos, herramientas, libro, vigia
from app.agente.herramientas import Contexto, ejecutar

HOY = date(2026, 6, 30)
RUPTURA = "Si el margen operativo cae por debajo del 10% en dos trimestres seguidos."


def _barras(n: int, ultimo: str = "120") -> list[datos.Barra]:
    out = []
    for i in range(n):
        dia = HOY - timedelta(days=n - 1 - i)
        c = Decimal(ultimo) - Decimal(n - 1 - i) * Decimal("0.1")
        out.append(datos.Barra(dia, c, c, c, c, 1000, Decimal("0"), Decimal("1")))
    return out


def _sembrar(s, ticker: str, barras: list[datos.Barra]) -> None:
    libro.guardar_precios(s, ticker, [
        (b.dia, b.apertura, b.maximo, b.minimo, b.cierre, b.volumen) for b in barras])


def test_price_con_precios_sembrados(sesion_agente, monkeypatch):
    monkeypatch.setattr(herramientas, "_descargar", lambda tickers, desde: {})
    _sembrar(sesion_agente, "AAA", _barras(260))
    r = ejecutar(sesion_agente, "price", {"ticker": " aaa "}, Contexto(hoy=HOY))["companies"][0]
    assert r["ticker"] == "AAA"
    assert r["last_close"] == 120.0
    assert r["last_date"] == HOY.isoformat()
    assert r["change_1d"] == round(120 / 119.9 - 1, 4)
    assert r["ma50"] is not None and r["ma200"] is not None
    assert -1 < r["drawdown_from_1y_high"] <= 0


def test_price_sin_filas_usa_el_descargador(sesion_agente, monkeypatch):
    llamadas = []

    def falso(tickers, desde):
        llamadas.append((tickers, desde))
        return {"BBB": _barras(30, "50")}

    monkeypatch.setattr(herramientas, "_descargar", falso)
    r = ejecutar(sesion_agente, "price", {"ticker": "BBB"}, Contexto(hoy=HOY))
    assert llamadas == [(["BBB"], HOY - timedelta(days=400))]
    assert r["companies"][0]["last_close"] == 50.0
    n = sesion_agente.execute(
        text("select count(*) from agente.precios where ticker = 'BBB'")).scalar_one()
    assert n == 30


def test_valuation_usa_el_ultimo_cierre_guardado(sesion_agente, monkeypatch):
    monkeypatch.setattr(herramientas, "_descargar", lambda tickers, desde: {})
    _sembrar(sesion_agente, "AAA", _barras(5, "100"))
    r = ejecutar(sesion_agente, "valuation",
                 {"ticker": "AAA", "scenarios": [{"name": "base", "eps": 10, "pe": 20}],
                  "target_margin": 0.25}, Contexto(hoy=HOY))
    assert (r["price"], r["price_date"]) == (100.0, HOY.isoformat())
    assert r["expected_value_today"] == 124.18
    assert r["price_for_target_margin"] == round(124.18 * 0.75, 2)


def test_valuation_con_escenarios_rotos_devuelve_error(sesion_agente, monkeypatch):
    monkeypatch.setattr(herramientas, "_descargar", lambda tickers, desde: {})
    _sembrar(sesion_agente, "AAA", _barras(5, "100"))
    r = ejecutar(sesion_agente, "valuation", {"ticker": "AAA", "scenarios": [{"eps": 1}]},
                 Contexto(hoy=HOY))
    assert r["error"].startswith("ValueError")


def test_fundamentals_corta_si_yahoo_no_contesta(sesion_agente, monkeypatch):
    import threading

    from app.agente.config import ajustes
    suelta = threading.Event()
    monkeypatch.setattr(ajustes, "timeout_yahoo_s", 0.2)

    def colgado(ticker):
        suelta.wait(5)
        return {}
    try:
        r = ejecutar(sesion_agente, "fundamentals", {"ticker": "AAA"},
                     Contexto(hoy=HOY, fundamentales=colgado))
    finally:
        suelta.set()
    # En un lote, la empresa que no contesta lleva su error y no tumba a las demás.
    assert r["companies"][0]["error"].startswith("TimeoutError")


def test_solo_lectura_bloquea_las_que_escriben(sesion_agente):
    ctx = Contexto(hoy=HOY, solo_lectura=True)
    r = ejecutar(sesion_agente, "watch", {"ticker": "AAA", "reason": "r"}, ctx)
    assert r == {"error": "read-only run: tools that write are disabled"}
    assert "error" not in ejecutar(sesion_agente, "watchlist", {}, ctx)


def test_portfolio_con_libro_vacio(sesion_agente):
    libro.abrir_libro(sesion_agente, HOY)
    r = ejecutar(sesion_agente, "portfolio", {}, Contexto(hoy=HOY))
    assert r["cash"] == 5000.0 and r["positions"] == [] and r["mode"] == "normal"
    assert r["limits"]["max_posiciones"] == 5


def test_fundamentals_marca_dato_externo(sesion_agente):
    ctx = Contexto(hoy=HOY, fundamentales=lambda t: {"shortName": t, "trailingPE": 12.5})
    r = ejecutar(sesion_agente, "fundamentals", {"ticker": "CCC"}, ctx)
    assert r["external_data"] is True and r["source"] == "yahoo"
    assert r["companies"][0]["trailingPE"] == 12.5


def test_price_y_fundamentals_por_lotes(sesion_agente, monkeypatch):
    from app.agente.models import Fundamentales

    monkeypatch.setattr(herramientas, "_descargar", lambda tickers, desde: {})
    _sembrar(sesion_agente, "AAA", _barras(30, "50"))
    _sembrar(sesion_agente, "BBB", _barras(30, "80"))
    sesion_agente.add(Fundamentales(ticker="AAA", fecha_ny=HOY, datos={"forwardPE": 11.0}))
    leidas: list[str] = []
    ctx = Contexto(hoy=HOY, fundamentales=lambda t: leidas.append(t) or {"forwardPE": 30.0})
    precios = ejecutar(sesion_agente, "price", {"tickers": ["aaa", "BBB", "AAA"]}, ctx)
    assert [c["last_close"] for c in precios["companies"]] == [50.0, 80.0]
    f = ejecutar(sesion_agente, "fundamentals", {"tickers": ["AAA", "BBB"]}, ctx)["companies"]
    # AAA sale de la carga del día; BBB no estaba guardada y se pide a la fuente.
    assert (f[0]["forwardPE"], f[0]["data_date"]) == (11.0, HOY.isoformat())
    assert f[1]["forwardPE"] == 30.0 and leidas == ["BBB"]
    demasiadas = {"tickers": [f"T{i}" for i in range(21)]}
    assert ejecutar(sesion_agente, "price", demasiadas, ctx) == {
        "error": "at most 20 tickers per call"}
    assert "invalid tickers" in ejecutar(sesion_agente, "price", {"tickers": ["A;B"]}, ctx)["error"]


def test_card_write_dos_veces_sube_version_y_deja_evento(sesion_agente):
    ctx = Contexto(hoy=HOY)
    uno = {"tesis": "uno", "ruptura": RUPTURA}
    dos = {"tesis": "dos", "ruptura": RUPTURA}
    r1 = ejecutar(sesion_agente, "card_write",
                  {"ticker": "DDD", "content": uno, "certainty": "conjetura"}, ctx)
    r2 = ejecutar(sesion_agente, "card_write",
                  {"ticker": "DDD", "content": dos, "certainty": "confirmada"}, ctx)
    assert (r1["version"], r2["version"]) == (1, 2)
    lectura = ejecutar(sesion_agente, "card_read", {"ticker": "DDD"}, ctx)
    assert lectura["content"] == dos and lectura["version"] == 2
    ev = sesion_agente.execute(text(
        "select origen, datos from agente.eventos where tipo = 'ficha_reescrita' "
        "and ticker = 'DDD'")).all()
    assert len(ev) == 1 and ev[0].origen == "memoria"
    assert ev[0].datos["version"] == 1 and ev[0].datos["contenido"] == uno


def test_card_write_rechaza_ruptura_corta_y_no_escribe_ficha(sesion_agente):
    ctx = Contexto(hoy=HOY)
    r = ejecutar(sesion_agente, "card_write",
                 {"ticker": "GGG", "content": {"tesis": "t", "ruptura": "cae mucho"},
                  "certainty": "conjetura"}, ctx)
    assert r["error"].startswith("ValueError")
    assert "at least 40 characters" in r["error"]
    assert ejecutar(sesion_agente, "card_read", {"ticker": "GGG"}, ctx)["exists"] is False
    n = sesion_agente.execute(text(
        "select count(*) from agente.fichas where ticker = 'GGG'")).scalar_one()
    assert n == 0


def _con_precios(monkeypatch, tickers_con_datos):
    """Yahoo falso: solo devuelve barras para los tickers indicados."""
    def falso(tickers, desde):
        return {t: [1] for t in tickers if t in tickers_con_datos}
    monkeypatch.setattr(herramientas, "_descargar", falso)


def test_watch_rechaza_un_ticker_sin_precios(sesion_agente, monkeypatch):
    _con_precios(monkeypatch, {"EEE"})
    ctx = Contexto(hoy=HOY)
    r = ejecutar(sesion_agente, "watch", {"ticker": "ZZZQ", "reason": "inventado"}, ctx)
    assert r["error"].startswith("ValueError") and "ZZZQ" in r["error"]
    lista = ejecutar(sesion_agente, "watchlist", {}, ctx)["watching"]
    assert all(x["ticker"] != "ZZZQ" for x in lista)


def test_watch_con_niveles_legibles_por_el_vigia(sesion_agente, monkeypatch):
    _con_precios(monkeypatch, {"EEE"})
    ctx = Contexto(hoy=HOY)
    niveles = [{"price": 95.5, "direction": "down", "reason": "rompe soporte"},
               {"price": 130, "direction": "up", "reason": "objetivo"}]
    r = ejecutar(sesion_agente, "watch",
                 {"ticker": "EEE", "reason": "vigilar", "levels": niveles}, ctx)
    assert r["watching"] is True
    lista = ejecutar(sesion_agente, "watchlist", {}, ctx)["watching"]
    guardado = next(x for x in lista if x["ticker"] == "EEE")
    leidos = vigia.niveles_desde_json("EEE", guardado["levels"])
    assert [(n.precio, n.direccion, n.motivo) for n in leidos] == [
        (Decimal("95.5"), "abajo", "rompe soporte"), (Decimal("130"), "arriba", "objetivo")]
    ejecutar(sesion_agente, "unwatch", {"ticker": "EEE", "reason": "ya no"}, ctx)
    lista = ejecutar(sesion_agente, "watchlist", {}, ctx)["watching"]
    assert all(x["ticker"] != "EEE" for x in lista)


def test_watch_acepta_el_precio_en_espanol(sesion_agente, monkeypatch):
    _con_precios(monkeypatch, {"EEE"})
    ctx = Contexto(hoy=HOY)
    niveles = [{"precio": 95.5, "direccion": "abajo", "motivo": "rompe soporte"}]
    r = ejecutar(sesion_agente, "watch",
                 {"ticker": "EEE", "reason": "vigilar", "levels": niveles}, ctx)
    assert r["watching"] is True
    lista = ejecutar(sesion_agente, "watchlist", {}, ctx)["watching"]
    guardado = next(x for x in lista if x["ticker"] == "EEE")
    leidos = vigia.niveles_desde_json("EEE", guardado["levels"])
    assert [(n.precio, n.direccion, n.motivo) for n in leidos] == [
        (Decimal("95.5"), "abajo", "rompe soporte")]


def test_watch_acepta_la_direccion_en_espanol_con_precio_en_ingles(
        sesion_agente, monkeypatch):
    _con_precios(monkeypatch, {"EEE"})
    ctx = Contexto(hoy=HOY)
    niveles = [{"price": 130, "direccion": "arriba", "motivo": "objetivo"}]
    r = ejecutar(sesion_agente, "watch",
                 {"ticker": "EEE", "reason": "vigilar", "levels": niveles}, ctx)
    assert r["watching"] is True
    lista = ejecutar(sesion_agente, "watchlist", {}, ctx)["watching"]
    guardado = next(x for x in lista if x["ticker"] == "EEE")
    leidos = vigia.niveles_desde_json("EEE", guardado["levels"])
    assert [(n.precio, n.direccion) for n in leidos] == [(Decimal("130"), "arriba")]


def test_unwatch_rechaza_una_posicion_abierta(sesion_agente, monkeypatch):
    from datetime import datetime
    from zoneinfo import ZoneInfo

    from app.agente.models import Decision, Ejecutada

    s = sesion_agente
    libro.abrir_libro(s, HOY)
    d = Decision(fecha_ny=HOY, tipo="operar", propuesta={}, razonamiento="r", modelo="m")
    s.add(d)
    s.flush()
    o = libro.crear_orden(s, d.id, "AAA", "compra", HOY, acciones=Decimal("10"))
    s.add(Ejecutada(orden_id=o.id,
                    ejecutada_en=datetime(2026, 6, 30, 9, 35, tzinfo=ZoneInfo("America/New_York")),
                    acciones=Decimal("10"), precio=Decimal("100"), comision=Decimal("1")))
    o.estado = "ejecutada"
    s.flush()
    _con_precios(monkeypatch, {"AAA"})
    ctx = Contexto(hoy=HOY)
    assert ejecutar(s, "watch", {"ticker": "AAA", "reason": "m"}, ctx)["watching"] is True
    r = ejecutar(s, "unwatch", {"ticker": "AAA", "reason": "ya no"}, ctx)
    assert r["error"].startswith("ValueError")
    assert "current position" in r["error"]
    hasta = s.execute(text(
        "select hasta from agente.seguimiento where ticker = 'AAA'")).scalar_one()
    assert hasta is None


def test_news_sin_buscador_y_con_buscador_sin_duplicar(sesion_agente):
    assert ejecutar(sesion_agente, "news", {"query": "x"}, Contexto(hoy=HOY)) == {
        "error": "web search not configured"}
    resultados = [{"title": "Sube", "url": "https://www.ejemplo.com/a", "description": "d" * 700}]
    frescuras: list[str] = []
    ctx = Contexto(hoy=HOY, buscar=lambda q, f: frescuras.append(f) or resultados)
    r1 = ejecutar(sesion_agente, "news", {"query": "x"}, ctx)
    r2 = ejecutar(sesion_agente, "news", {"query": "x"}, ctx)
    assert r1["external_data"] is True and len(r1["results"]) == 1 and r1["cached"] is False
    assert r2["external_data"] is True and len(r2["results"]) == 1 and r2["cached"] is True
    assert r2["freshness"] == "month" and r2["results"][0]["published"] is None
    assert len(r2["results"][0]["summary"]) == 240
    ejecutar(sesion_agente, "news", {"query": "x", "freshness": "week"}, ctx)
    assert frescuras == ["month", "week"]
    mal = ejecutar(sesion_agente, "news", {"query": "x", "freshness": "hoy"}, ctx)
    assert "freshness must be one of" in mal["error"] and len(frescuras) == 2
    fila = sesion_agente.execute(text(
        "select fuente, length(resumen) as n from agente.noticias "
        "where url = 'https://www.ejemplo.com/a'")).all()
    assert len(fila) == 1 and fila[0].fuente == "www.ejemplo.com" and fila[0].n == 500


def test_ejecutar_nunca_lanza(sesion_agente, monkeypatch):
    ctx = Contexto(hoy=HOY)
    assert "error" in ejecutar(sesion_agente, "no_existe", {}, ctx)
    assert "error" in ejecutar(sesion_agente, "price", {"ticker": "A B;C"}, ctx)
    assert "missing" in ejecutar(sesion_agente, "price", {}, ctx)["error"]

    def roto(tickers, desde):
        raise RuntimeError("sin red")

    monkeypatch.setattr(herramientas, "_descargar", roto)
    r = ejecutar(sesion_agente, "price", {"ticker": "ZZZ"}, ctx)
    assert r == {"error": "RuntimeError: sin red"}
    # La sesión sigue utilizable tras el fallo.
    assert sesion_agente.execute(text("select 1")).scalar_one() == 1


def test_salida_se_recorta_a_4000(sesion_agente):
    ctx = Contexto(hoy=HOY)
    ejecutar(sesion_agente, "card_write",
             {"ticker": "FFF", "content": {"tesis": "x" * 6000, "ruptura": RUPTURA},
              "certainty": "conjetura"}, ctx)
    r = ejecutar(sesion_agente, "card_read", {"ticker": "FFF"}, ctx)
    assert r["truncated"] is True and len(r["data"]) == 4000
    assert len(json.dumps(r)) < 4100
    assert "card_write" in herramientas.describir()
    assert "[WRITES]" in herramientas.describir()


def test_salida_no_pierde_el_aviso_al_recortar_el_texto(sesion_agente):
    ctx = Contexto(hoy=HOY, leer_pagina=lambda u: {
        "url": u, "texto": "x" * 20000, "recortado": True,
        "no_confiable": True, "aviso": "AVISO VISIBLE"})
    r = ejecutar(sesion_agente, "read_page", {"url": "https://www.ejemplo.com/larga"}, ctx)
    assert r["notice"] == "AVISO VISIBLE"
    assert r["untrusted"] is True and r["external_data"] is True
    assert list(r)[:3] == ["external_data", "untrusted", "notice"]
    assert len(json.dumps(r)) <= herramientas._TOPES_SALIDA["read_page"]
    assert r["truncated"] is True and 0 < len(r["text"]) < 20000


def test_screen_mira_solo_la_lista_de_seguimiento(sesion_agente):
    from app.agente.models import Seguimiento

    sesion_agente.add_all([Seguimiento(ticker="AAA", motivo="m"),
                           Seguimiento(ticker="BBB", motivo="m")])
    sesion_agente.flush()
    _sembrar(sesion_agente, "AAA", _barras(260))
    _sembrar(sesion_agente, "BBB", _barras(260))
    _sembrar(sesion_agente, "ZZZ", _barras(260))  # precios guardados pero no seguida: no entra
    ctx = Contexto(hoy=HOY)
    r = ejecutar(sesion_agente, "screen", {"sort": "rsi"}, ctx)
    assert r["universe"] == 2 and r["shown"] == 2
    assert sorted(x.split()[0] for x in r["rows"]) == ["AAA", "BBB"]
    # Los precios salen siempre; sin carga del día, los fundamentales van como n/a.
    assert all("n/a" not in " ".join(x.split()[:5]) for x in r["rows"])
    assert r["fundamentals_date"] is None
    assert r["fundamentals_date_oldest"] is None
    assert r["stale_fundamentals_tickers"] == []
    assert "error" in ejecutar(sesion_agente, "screen", {"sort": "precio"}, ctx)


def test_screen_ordena_por_tramos_conocidos_primero(sesion_agente):
    from app.agente.models import Ficha, Seguimiento

    sesion_agente.add_all([
        Seguimiento(ticker="AAA", motivo="m"),
        Seguimiento(ticker="BBB", motivo="m"),
        Seguimiento(ticker="MMM", motivo="m", niveles=[
            {"precio": "105", "direccion": "arriba", "motivo": "ruptura"}]),
        Seguimiento(ticker="ZZZ", motivo="m"),
        Ficha(ticker="ZZZ", contenido={"tesis": "t"}),
    ])
    sesion_agente.flush()
    for t in ("AAA", "BBB", "MMM", "ZZZ"):
        _sembrar(sesion_agente, t, _barras(260))
    r = ejecutar(sesion_agente, "screen", {}, Contexto(hoy=HOY))
    assert [x.split()[0] for x in r["rows"]] == ["ZZZ", "MMM", "AAA", "BBB"]


def _universo(s) -> None:
    from app.agente.models import Seguimiento, Universo

    base = date(2026, 9, 28)
    s.add_all([
        Universo(ticker="NVDA", nombre="NVIDIA Corporation", sector="Technology",
                 industria="Semiconductors", capitalizacion_usd=5_500_000_000_000,
                 fuente_fecha=base),
        Universo(ticker="TSM", nombre="Taiwan Semiconductor", sector="Technology",
                 industria="Semiconductors", capitalizacion_usd=1_000_000_000_000,
                 fuente_fecha=base),
        Universo(ticker="MSFT", nombre="Microsoft Corporation", sector="Technology",
                 industria="Software - Infrastructure", capitalizacion_usd=3_800_000_000_000,
                 fuente_fecha=base),
        Universo(ticker="META", nombre="Meta Platforms, Inc.", sector="Communication Services",
                 industria="Internet Content & Information", capitalizacion_usd=1_800_000_000_000,
                 fuente_fecha=base),
        Universo(ticker="NOIND", nombre="Sin Industria", fuente_fecha=base),
        Seguimiento(ticker="NVDA", motivo="m"),
    ])
    s.flush()


def test_search_universe_busca_por_nombre_sector_e_industria(sesion_agente):
    _universo(sesion_agente)
    ctx = Contexto(hoy=HOY)

    def buscar(**a):
        return ejecutar(sesion_agente, "search_universe", a, ctx)

    assert [x["ticker"] for x in buscar(query="nvid")["results"]] == ["NVDA"]
    assert [x["ticker"] for x in buscar(query="MSF")["results"]] == ["MSFT"]  # por ticker
    # La industria separa lo que el sector junta: NVDA y MSFT son Technology, no lo mismo.
    assert [x["ticker"] for x in buscar(industry="semicond")["results"]] == ["NVDA", "TSM"]
    assert [x["ticker"] for x in buscar(sector="technology")["results"]] == ["NVDA", "MSFT", "TSM"]
    solo_software = buscar(sector="technology", industry="software")["results"]
    assert [x["ticker"] for x in solo_software] == ["MSFT"]
    r = buscar(industry="semicond", limit=1)
    assert (r["matches"], r["shown"], r["as_of"]) == (2, 1, "2026-09-28")
    nvda = r["results"][0]
    assert (nvda["watching"], nvda["market_cap_usd_bn"]) == (True, 5500.0)
    assert nvda["industry"] == "Semiconductors"
    assert buscar(industry="semicond")["results"][1]["watching"] is False


def test_search_universe_los_comodines_no_son_comodines(sesion_agente):
    _universo(sesion_agente)
    r = ejecutar(sesion_agente, "search_universe", {"query": "%"}, Contexto(hoy=HOY))
    assert (r["matches"], r["results"]) == (0, [])


def test_search_universe_sin_argumentos_lista_sectores_e_industrias(sesion_agente):
    _universo(sesion_agente)
    r = ejecutar(sesion_agente, "search_universe", {}, Contexto(hoy=HOY))
    assert r["sectors"]["Technology"] == ["Semiconductors (2)", "Software - Infrastructure (1)"]
    assert r["sectors"]["Communication Services"] == ["Internet Content & Information (1)"]


def test_los_parametros_opcionales_los_dice_la_descripcion(sesion_agente):
    ctx = Contexto(hoy=HOY)
    # `query` es opcional en search_universe pero obligatoria en news.
    assert "missing parameters: query" in ejecutar(sesion_agente, "news", {}, ctx)["error"]
    assert "error" not in ejecutar(sesion_agente, "search_universe", {}, ctx)


def test_screen_no_presenta_como_actual_un_cierre_viejo(sesion_agente):
    from app.agente.models import Seguimiento

    sesion_agente.add_all([Seguimiento(ticker="AAA", motivo="m"),
                           Seguimiento(ticker="OLD", motivo="m")])
    sesion_agente.flush()
    _sembrar(sesion_agente, "AAA", _barras(260))
    # Sus cierres acaban hace 20 días: su precio ya no sirve para decidir.
    _sembrar(sesion_agente, "OLD", [b for b in _barras(260) if b.dia <= HOY - timedelta(days=20)])
    r = ejecutar(sesion_agente, "screen", {}, Contexto(hoy=HOY))
    assert [x.split()[0] for x in r["rows"]] == ["AAA"]
    assert r["stale_close"] == [f"OLD (último cierre {(HOY - timedelta(days=20)).isoformat()})"]


def test_screen_devuelve_las_102_con_sus_fundamentales_en_una_sola_respuesta(sesion_agente):
    from app.agente.models import Fundamentales, Seguimiento

    tickers = [f"T{i:03d}XY" for i in range(102)]
    sesion_agente.add_all([Seguimiento(ticker=t, motivo="m") for t in tickers])
    # Valores largos a propósito: es el peor caso de tamaño de la respuesta.
    completos = {"forwardPE": 123.456, "operatingMargins": -0.98765, "revenueGrowth": -0.98765,
                 "debtToEquity": 1234.567, "next_earnings_date": "2027-01-27 00:00:00",
                 "dividendYield_pct": 12.34, "marketCap": 1_000_000_000,
                 "freeCashflow": -123_000_000}
    sesion_agente.add_all([Fundamentales(ticker=t, fecha_ny=HOY, datos=completos) for t in tickers])
    sesion_agente.flush()
    for t in tickers:
        _sembrar(sesion_agente, t, _barras(260))
    r = ejecutar(sesion_agente, "screen", {}, Contexto(hoy=HOY))
    assert "truncated" not in r
    assert r["universe"] == 102 and r["shown"] == 102 and len(r["rows"]) == 102
    assert r["without_price_history"] == [] and r["fundamentals_date"] == HOY.isoformat()
    campos = r["rows"][0].split()
    assert len(campos) == len(r["columns"].split())
    assert campos[5:] == ["123.5", "-98.8", "-98.8", "1234.6", "2027-01-27", "12.3", "-12.3"]


def _universo_screen(s) -> None:
    from app.agente.models import Universo

    fecha = HOY - timedelta(days=2)
    s.add_all([
        Universo(ticker="AAA", nombre="Tech One", sector="Technology",
                 industria="Semiconductors", capitalizacion_usd=1_000_000_000_000,
                 per_trailing=Decimal("20"), fuente_fecha=fecha,
                 metricas={"operatingMargins": 0.30, "revenueGrowth": 0.15,
                           "returnOnEquity": 0.25, "debtToEquity": 40.0}),
        Universo(ticker="BBB", nombre="Tech Two", sector="Technology",
                 industria="Software", capitalizacion_usd=500_000_000_000,
                 per_trailing=Decimal("40"), fuente_fecha=fecha,
                 metricas={"operatingMargins": 0.10, "revenueGrowth": 0.05,
                           "returnOnEquity": 0.12, "debtToEquity": 80.0}),
        Universo(ticker="CCC", nombre="Energy One", sector="Energy",
                 industria="Oil & Gas", capitalizacion_usd=200_000_000_000,
                 per_trailing=Decimal("10"), fuente_fecha=fecha,
                 metricas={"operatingMargins": "n/d", "revenueGrowth": 0.20,
                           "returnOnEquity": 0.18, "debtToEquity": 35.5}),
        Universo(ticker="DDD", nombre="Energy Two", sector="Energy",
                 industria="Oil & Gas", capitalizacion_usd=100_000_000_000,
                 fuente_fecha=fecha),
        Universo(ticker="EEE", nombre="Tech Three", sector="Technology",
                 industria="Semiconductors", per_trailing=Decimal("15"),
                 fuente_fecha=fecha,
                 metricas={"operatingMargins": -0.05, "revenueGrowth": -0.10,
                           "returnOnEquity": 0.05, "debtToEquity": 120.0}),
    ])
    s.flush()


def test_screen_universe_ordena_por_pe_y_formatea_lineas(sesion_agente):
    _universo_screen(sesion_agente)
    r = ejecutar(sesion_agente, "screen_universe", {"sort": "pe_bajo"}, Contexto(hoy=HOY))
    assert r["photo_date"] == (HOY - timedelta(days=2)).isoformat()
    assert (r["universe"], r["matched"], r["shown"]) == (5, 5, 5)
    assert len(r["columns"].split()) == 8
    assert all(len(x.split()) == 8 for x in r["rows"])
    assert [x.split()[0] for x in r["rows"]] == ["CCC", "EEE", "AAA", "BBB", "DDD"]
    fila = {x.split()[0]: x for x in r["rows"]}
    assert fila["AAA"] == "AAA 1000.0 20.0 +0 +30.0 +15.0 +25.0 40.0"
    assert fila["BBB"] == "BBB 500.0 40.0 +100 +10.0 +5.0 +12.0 80.0"
    assert fila["CCC"] == "CCC 200.0 10.0 +0 n/a +20.0 +18.0 35.5"
    assert fila["DDD"] == "DDD 100.0 n/a n/a n/a n/a n/a n/a"
    assert fila["EEE"] == "EEE n/a 15.0 -25 -5.0 -10.0 +5.0 120.0"
    assert "stale" not in r["note"]


def test_screen_universe_filtra_sector_industria_cap_y_metricas(sesion_agente):
    _universo_screen(sesion_agente)
    ctx = Contexto(hoy=HOY)

    def tickers(**a):
        a.setdefault("sort", "pe_bajo")
        r = ejecutar(sesion_agente, "screen_universe", a, ctx)
        return sorted(x.split()[0] for x in r["rows"])

    assert tickers(sector="tech") == ["AAA", "BBB", "EEE"]
    assert tickers(industry="semi") == ["AAA", "EEE"]
    assert tickers(min_market_cap_bn=500) == ["AAA", "BBB"]
    assert tickers(max_pe_ratio_sector=0.8) == ["EEE"]
    assert tickers(min_operating_margin_pct=15) == ["AAA"]
    assert tickers(min_revenue_growth_pct=12) == ["AAA", "CCC"]
    assert tickers(max_debt_to_equity=50) == ["AAA", "CCC"]


def test_screen_universe_ordena_por_crecimiento_margen_tamano_y_limita(sesion_agente):
    _universo_screen(sesion_agente)
    ctx = Contexto(hoy=HOY)

    def tickers(**a):
        return [x.split()[0] for x in
                ejecutar(sesion_agente, "screen_universe", a, ctx)["rows"]]

    assert tickers(sort="crecimiento") == ["CCC", "AAA", "BBB", "EEE", "DDD"]
    assert tickers(sort="margen") == ["AAA", "BBB", "EEE", "CCC", "DDD"]
    assert tickers(sort="tamano") == ["AAA", "BBB", "CCC", "DDD", "EEE"]
    r = ejecutar(sesion_agente, "screen_universe", {"limit": 2, "sort": "pe_bajo"}, ctx)
    assert (r["matched"], r["shown"], len(r["rows"])) == (5, 2, 2)


def test_screen_universe_copia_vacia_avisa_y_errores_de_parametros(sesion_agente):
    ctx = Contexto(hoy=HOY)
    r = ejecutar(sesion_agente, "screen_universe", {"sort": "pe_bajo"}, ctx)
    assert (r["photo_date"], r["universe"], r["matched"], r["shown"], r["rows"]) == (
        None, 0, 0, 0, [])
    assert "empty" in r["note"].lower()
    mal = ejecutar(sesion_agente, "screen_universe", {"sort": "precio"}, ctx)
    assert mal["error"].startswith("ValueError") and "sort must be one of" in mal["error"]
    mal_num = ejecutar(sesion_agente, "screen_universe",
                         {"sort": "pe_bajo", "min_market_cap_bn": "mucho"}, ctx)
    assert mal_num["error"].startswith("ValueError")
    assert "min_market_cap_bn must be a number" in mal_num["error"]


def test_screen_universe_avisa_si_la_foto_es_vieja(sesion_agente):
    from app.agente.models import Universo

    sesion_agente.add(Universo(
        ticker="VIEJO", nombre="Old Co", sector="Technology",
        fuente_fecha=HOY - timedelta(days=20), per_trailing=Decimal("10"),
        capitalizacion_usd=1_000_000_000))
    sesion_agente.flush()
    r = ejecutar(sesion_agente, "screen_universe", {"sort": "pe_bajo"}, Contexto(hoy=HOY))
    assert r["photo_date"] == (HOY - timedelta(days=20)).isoformat()
    assert "20 days old" in r["note"] and "stale" in r["note"]


def test_screen_universe_parametros_son_opcionales_en_esquema():
    esq = next(e["function"] for e in herramientas.esquemas_nativos()
               if e["function"]["name"] == "screen_universe")
    assert esq["parameters"]["required"] == ["sort"]


def test_descripciones_sin_ejemplos_de_sector_ni_de_empresa():
    cat = herramientas.CATALOGO
    sector = ("string, optional, partial match; call search_universe with no arguments "
              "to see the names")
    assert cat["search_universe"].parametros["sector"] == sector
    assert cat["search_universe"].parametros["industry"] == sector
    assert cat["screen_universe"].parametros["sector"] == sector
    assert cat["screen_universe"].parametros["industry"] == sector
    for h in cat.values():
        texto = h.descripcion + " " + " ".join(h.parametros.values())
        assert "Technology" not in texto and "Semiconductors" not in texto
        assert "ASML" not in texto
    assert "(company name or ticker plus the topic)" in cat["news"].descripcion
    assert cat["screen_universe"].parametros["sort"] == (
        "string, choose the order that fits your search: pe_bajo (lowest P/E first) | "
        "crecimiento (highest revenue growth first) | margen (highest operating margin first) | "
        "tamano (biggest market cap first)")


def test_screen_universe_exige_sort_con_error_claro(sesion_agente):
    _universo_screen(sesion_agente)
    r = ejecutar(sesion_agente, "screen_universe", {"sector": "tech"}, Contexto(hoy=HOY))
    assert r == {"error": "missing parameters: sort"}


def test_card_write_en_exploracion_rechaza_una_posicion(sesion_agente):
    from datetime import datetime
    from zoneinfo import ZoneInfo

    from app.agente.models import Decision, Ejecutada

    s = sesion_agente
    libro.abrir_libro(s, HOY)
    d = Decision(fecha_ny=HOY, tipo="operar", propuesta={}, razonamiento="r", modelo="m")
    s.add(d)
    s.flush()
    o = libro.crear_orden(s, d.id, "AAA", "compra", HOY, acciones=Decimal("10"))
    s.add(Ejecutada(orden_id=o.id,
                    ejecutada_en=datetime(2026, 6, 30, 9, 35, tzinfo=ZoneInfo("America/New_York")),
                    acciones=Decimal("10"), precio=Decimal("100"), comision=Decimal("1")))
    o.estado = "ejecutada"
    s.flush()
    contenido = {"tesis": "t", "ruptura": RUPTURA}
    r = ejecutar(s, "card_write", {"ticker": "AAA", "content": contenido,
                                   "certainty": "conjetura"},
                 Contexto(hoy=HOY, exploracion=True))
    assert r["error"].startswith("ValueError")
    assert "exploration" in r["error"] and "daily review" in r["error"]
    assert ejecutar(s, "card_read", {"ticker": "AAA"}, Contexto(hoy=HOY))["exists"] is False
    # En la revision diaria si vale.
    ok = ejecutar(s, "card_write", {"ticker": "AAA", "content": contenido,
                                    "certainty": "conjetura"}, Contexto(hoy=HOY))
    assert ok["version"] == 1


def test_web_search_almacena_fuente_y_etiqueta_no_confiable(sesion_agente):
    resultados = [{"title": "Informe anual", "url": "https://www.ejemplo.com/web",
                   "description": "d" * 700, "published": "2026-06-01"}]
    ctx = Contexto(hoy=HOY, buscar_web=lambda q, f: resultados)
    r = ejecutar(sesion_agente, "web_search", {"query": "AAA annual report", "ticker": "aaa"}, ctx)
    assert r["external_data"] is True and r["untrusted"] is True
    assert r["results"][0]["source"] == "www.ejemplo.com"
    assert r["results"][0]["summary"] == "d" * 240
    fila = sesion_agente.execute(text(
        "select titulo, tipo, ticker, length(extracto) as n, decision_id "
        "from agente.fuentes where url = 'https://www.ejemplo.com/web'")).one()
    assert (fila.titulo, fila.tipo, fila.ticker, fila.n, fila.decision_id) == (
        "Informe anual", "web", "AAA", 500, None)
    sin = ejecutar(sesion_agente, "web_search", {"query": "x"}, Contexto(hoy=HOY))
    assert sin == {"error": "web search not configured"}


def test_read_page_almacena_y_respeta_el_tope_de_sesion(sesion_agente):
    llamadas = []

    def leer(url):
        llamadas.append(url)
        return {"url": url, "texto": "texto de la pagina " * 10, "recortado": False,
                "no_confiable": True, "aviso": "aviso"}

    ctx = Contexto(hoy=HOY, leer_pagina=leer)
    r = ejecutar(sesion_agente, "read_page",
                 {"url": "https://www.ejemplo.com/a", "ticker": "AAA"}, ctx)
    assert r["external_data"] is True and r["untrusted"] is True
    assert r["text"].startswith("texto de la pagina") and r["notice"] == "aviso"
    fila = sesion_agente.execute(text(
        "select tipo, ticker, titulo from agente.fuentes "
        "where url = 'https://www.ejemplo.com/a'")).one()
    assert (fila.tipo, fila.ticker) == ("web", "AAA")
    assert fila.titulo == "https://www.ejemplo.com/a"
    for _ in range(herramientas.MAX_PAGINAS_SESION - 1):
        ejecutar(sesion_agente, "read_page", {"url": "https://www.ejemplo.com/a"}, ctx)
    de_mas = ejecutar(sesion_agente, "read_page", {"url": "https://www.ejemplo.com/a"}, ctx)
    assert "per-session limit" in de_mas["error"]
    assert len(llamadas) == herramientas.MAX_PAGINAS_SESION
    total = sesion_agente.execute(text("select count(*) from agente.fuentes")).scalar_one()
    assert total == herramientas.MAX_PAGINAS_SESION


def test_sec_solo_se_ofrece_si_esta_configurada_y_almacena(sesion_agente, monkeypatch):
    monkeypatch.delenv("AGENTE_SEC_CONTACTO", raising=False)
    nombres = {e["function"]["name"] for e in herramientas.esquemas_nativos()}
    assert "sec_list" not in nombres and "sec_read" not in nombres
    r = ejecutar(sesion_agente, "sec_list", {"ticker": "AAA"}, Contexto(hoy=HOY))
    assert r == {"error": "SEC filings not configured"}
    monkeypatch.setenv("AGENTE_SEC_CONTACTO", "Prueba prueba@test.invalid")
    nombres = {e["function"]["name"] for e in herramientas.esquemas_nativos()}
    assert {"sec_list", "sec_read"} <= nombres
    listado = [{"ticker": "AAA", "formulario": "10-K", "fecha": "2026-02-01",
                "accesion": "0001-26-000001", "documento": "a.htm",
                "url": "https://www.sec.gov/Archives/edgar/data/1/x/a.htm"},
               {"ticker": "AAA", "formulario": "8-K", "fecha": "2026-03-01",
                "accesion": "0001-26-000002", "documento": None, "url": None}]
    texto = {"url": "https://www.sec.gov/Archives/edgar/data/1/x/a.htm",
             "texto": "filing text " * 100, "recortado": True, "no_confiable": True,
             "aviso": "aviso sec"}
    ctx = Contexto(hoy=HOY, sec_listar=lambda t, n: listado,
                   sec_leer=lambda u: texto)
    r = ejecutar(sesion_agente, "sec_list", {"ticker": "aaa"}, ctx)
    assert r["untrusted"] is True and r["filings"][0]["form"] == "10-K"
    assert r["filings"][0]["accession_number"] == "0001-26-000001"
    r = ejecutar(sesion_agente, "sec_read", {"url": texto["url"], "ticker": "AAA"}, ctx)
    assert r["external_data"] is True and r["untrusted"] is True
    assert r["notice"] == "aviso sec"
    filas = sesion_agente.execute(text(
        "select tipo, ticker, titulo from agente.fuentes order by id")).all()
    assert [(f.tipo, f.ticker) for f in filas] == [("sec", "AAA"), ("sec", "AAA")]
    assert filas[0].titulo == "10-K 2026-02-01"


def test_agenda_herramientas_anade_reprioriza_cierra_y_descarta(sesion_agente):
    from app.agente import agenda

    ctx = Contexto(hoy=HOY)
    alta = ejecutar(sesion_agente, "agenda_add",
                    {"question": "¿Sube el margen?", "reason": "margen en mínimos",
                     "closing_criterion": "resultados del trimestre", "priority": 4,
                     "ticker": "aaa"}, ctx)
    assert alta["status"] == "open" and alta["priority"] == 4 and alta["ticker"] == "AAA"
    qid = alta["question_id"]
    dup = ejecutar(sesion_agente, "agenda_add",
                   {"question": "¿Sube el margen?", "reason": "otra vez",
                    "closing_criterion": "resultados", "ticker": "AAA"}, ctx)
    assert "duplicada" in dup["error"]
    rep = ejecutar(sesion_agente, "agenda_reprioritise",
                   {"question_id": qid, "priority": 1}, ctx)
    assert rep["priority"] == 1 and rep["status"] == "open"
    sin_resp = ejecutar(sesion_agente, "agenda_close",
                        {"question_id": qid, "answer": "   "}, ctx)
    assert "respuesta" in sin_resp["error"]
    cerrada = ejecutar(sesion_agente, "agenda_close",
                       {"question_id": qid, "answer": "margin 42%"}, ctx)
    assert cerrada["status"] == "closed"
    otra = ejecutar(sesion_agente, "agenda_add",
                    {"question": "¿Baja la deuda?", "reason": "deuda alta",
                     "closing_criterion": "balance anual"}, ctx)
    otra_id = otra["question_id"]
    desc = ejecutar(sesion_agente, "agenda_drop",
                    {"question_id": otra_id, "reason": "ya no aplica"}, ctx)
    assert desc["status"] == "dropped"
    vista = agenda.listar(sesion_agente)
    assert vista["abiertas"] == []
    estados = {x["id"]: x["estado"] for x in vista["cerradas"]}
    assert estados == {qid: "cerrada", otra_id: "descartada"}
    solo = Contexto(hoy=HOY, solo_lectura=True)
    bloqueada = ejecutar(sesion_agente, "agenda_add",
                         {"question": "Otra", "reason": "r", "closing_criterion": "c"}, solo)
    assert "read-only" in bloqueada["error"]


def test_news_almacena_fuente_de_tipo_noticia_una_sola_vez(sesion_agente):
    resultados = [{"title": "Sube", "url": "https://www.ejemplo.com/n", "description": "d" * 700}]
    ctx = Contexto(hoy=HOY, buscar=lambda q, f: resultados)
    ejecutar(sesion_agente, "news", {"query": "x"}, ctx)
    ejecutar(sesion_agente, "news", {"query": "x"}, ctx)  # en caché: no repite la fuente
    filas = sesion_agente.execute(text(
        "select tipo, titulo, ticker, length(extracto) as n from agente.fuentes "
        "where url = 'https://www.ejemplo.com/n'")).all()
    assert len(filas) == 1
    assert (filas[0].tipo, filas[0].titulo, filas[0].ticker, filas[0].n) == (
        "noticia", "Sube", None, 500)


def test_propose_philosophy_change_sin_sombra_y_activa_al_aprobarse(sesion_agente, monkeypatch):
    desc = herramientas.CATALOGO["propose_philosophy_change"].descripcion
    assert "2 weeks" not in desc and "shadow" not in desc
    assert "becomes your philosophy at once" in desc
    criterio = herramientas.CATALOGO["propose_philosophy_change"].parametros["success_criterion"]
    assert "2 weeks" not in criterio
    monkeypatch.setattr(herramientas.puerta, "proponer", lambda s, h, a: 7)
    r = ejecutar(sesion_agente, "propose_philosophy_change",
                 {"hypothesis": "h", "change": "c", "success_criterion": "s",
                  "stop_rule": "r", "new_philosophy": "p"}, Contexto(hoy=HOY))
    assert r["status"] == ("waiting for the reviewer tonight; if approved, it becomes your "
                           "philosophy at once")


def test_fundamentals_en_vivo_lleva_el_dia_de_descarga_marcado(sesion_agente):
    # En vivo no hay fecha de las cifras de la empresa: data_date es el día de descarga.
    ctx = Contexto(hoy=HOY, fundamentales=lambda t: {"trailingPE": 12.5})
    r = ejecutar(sesion_agente, "fundamentals", {"ticker": "CCC"}, ctx)["companies"][0]
    assert r["data_date"] == HOY.isoformat()
    assert r["fetched_live"] is True


def test_fundamentals_guardados_llevan_su_fecha_sin_marcar_en_vivo(sesion_agente):
    from app.agente.models import Fundamentales

    fecha = HOY - timedelta(days=2)
    sesion_agente.add(Fundamentales(ticker="CCC", fecha_ny=fecha, datos={"forwardPE": 9.0}))
    sesion_agente.flush()
    ctx = Contexto(hoy=HOY, fundamentales=lambda t: {"trailingPE": 12.5})
    r = ejecutar(sesion_agente, "fundamentals", {"ticker": "CCC"}, ctx)["companies"][0]
    assert r["data_date"] == fecha.isoformat()
    assert "fetched_live" not in r


def test_screen_expone_la_fecha_real_mas_vieja_y_sus_tickers(sesion_agente):
    from app.agente.models import Fundamentales, Seguimiento

    viejo = HOY - timedelta(days=3)
    sesion_agente.add_all([Seguimiento(ticker=t, motivo="m") for t in ("AAA", "BBB", "CCC")])
    sesion_agente.add_all([
        Fundamentales(ticker="AAA", fecha_ny=HOY, datos={}),
        Fundamentales(ticker="BBB", fecha_ny=HOY, datos={}),
        Fundamentales(ticker="CCC", fecha_ny=viejo, datos={}),
    ])
    sesion_agente.flush()
    for t in ("AAA", "BBB", "CCC"):
        _sembrar(sesion_agente, t, _barras(260))
    r = ejecutar(sesion_agente, "screen", {}, Contexto(hoy=HOY))
    assert r["fundamentals_date"] == HOY.isoformat()
    assert r["fundamentals_date_oldest"] == viejo.isoformat()
    assert r["stale_fundamentals_tickers"] == ["CCC"]


def test_screen_con_todos_los_fundamentales_de_hoy_no_marca_ninguno(sesion_agente):
    from app.agente.models import Fundamentales, Seguimiento

    sesion_agente.add_all([Seguimiento(ticker=t, motivo="m") for t in ("AAA", "BBB")])
    sesion_agente.add_all([Fundamentales(ticker=t, fecha_ny=HOY, datos={})
                           for t in ("AAA", "BBB")])
    sesion_agente.flush()
    for t in ("AAA", "BBB"):
        _sembrar(sesion_agente, t, _barras(260))
    r = ejecutar(sesion_agente, "screen", {}, Contexto(hoy=HOY))
    assert r["fundamentals_date"] == HOY.isoformat()
    assert r["fundamentals_date_oldest"] == HOY.isoformat()
    assert r["stale_fundamentals_tickers"] == []


def test_fcf_yield_se_omite_si_las_divisas_difieren():
    base = {"ticker": "TSM", "last_close": 365.0, "change_1m": 0.01, "rsi14": 55.0,
            "drawdown_from_1y_high": -0.05, "next_earnings_date": None}
    # Misma divisa en ambos lados: el rendimiento sale como siempre (5,0%).
    fila = herramientas._fila_screen(
        base, {"freeCashflow": 50e9, "marketCap": 1_000e9,
               "currency": "USD", "financialCurrency": "USD"})
    assert fila.split()[-1] == "5.0"
    # Divisas distintas: el FCF va en la financiera y la capitalizacion en la de
    # cotizacion; el rendimiento se muestra ausente (n/a), nunca cero.
    fila_mezclada = herramientas._fila_screen(
        base, {"freeCashflow": 50e9, "marketCap": 1_000e9,
               "currency": "USD", "financialCurrency": "TWD"})
    assert fila_mezclada.split()[-1] == "n/a"


def test_sin_mezclas_quita_los_ratios_mezclados_sin_tocar_la_bd():
    # Sin tabla de divisas en esta base: la limpieza es pura, por los codigos de divisa.
    datos = {"currency": "USD", "financialCurrency": "KRW", "marketCap": 899e9,
             "freeCashflow": 60_000_000_000_000.0,
             "priceToBook": 3.9, "priceToSalesTrailing12Months": 0.0033,
             "enterpriseValue": 1.2e12, "enterpriseToRevenue": 6.0,
             "bookValue": 32.67, "trailingPE": 6.6}
    out = herramientas._sin_mezclas(dict(datos))
    for campo in ("priceToBook", "priceToSalesTrailing12Months", "enterpriseValue",
                  "enterpriseToRevenue", "enterpriseToEbitda", "bookValue",
                  "revenuePerShare", "totalCashPerShare", "trailingAnnualDividendRate",
                  "trailingAnnualDividendYield"):
        assert campo not in out, campo
    assert out["trailingPE"] == 6.6  # el P/E no mezcla: se queda
    # Misma divisa en ambos lados: no se toca nada.
    iguales = {**datos, "financialCurrency": "USD"}
    assert herramientas._sin_mezclas(dict(iguales)) == iguales
    # Cotizacion fuera de USD: fuera del alcance, como en main tampoco se toca.
    fuera = {**datos, "currency": "KRW", "financialCurrency": "USD"}
    assert herramientas._sin_mezclas(dict(fuera)) == fuera
    # Y su FCF rinde en la pantalla: misma pareja de divisas a ambos lados de la division.
    fila_local = herramientas._fila_screen(
        {"ticker": "X", "last_close": 1.0, "change_1m": 0.0, "rsi14": 50.0,
         "drawdown_from_1y_high": 0.0, "next_earnings_date": None},
        {"freeCashflow": 50.0, "marketCap": 1_000.0,
         "currency": "KRW", "financialCurrency": "KRW"})
    assert fila_local.split()[-1] == "5.0"
    # Sin codigos de divisa (dato viejo): como estaba.
    viejos = {"priceToBook": 3.9, "freeCashflow": 5.0}
    assert herramientas._sin_mezclas(dict(viejos)) == viejos


def test_las_filas_guardadas_tambien_pierden_lo_mezclado(sesion_agente, monkeypatch):
    # Lo que devuelve la preparación guardado no pasaba por `_sin_mezclas` al salir:
    # una fila vieja mezclada llegaba viva a la respuesta.
    mezclado = {"currency": "USD", "financialCurrency": "ARS", "priceToBook": 2.5,
                "priceToSalesTrailing12Months": 0.4, "trailingPE": 9.0,
                "freeCashflow": 100.0, "marketCap": 1_000.0}
    monkeypatch.setattr(herramientas, "_guardados",
                        lambda s, t, h: {"BSAC": (HOY, mezclado)})
    r = ejecutar(sesion_agente, "fundamentals", {"ticker": "BSAC"}, Contexto(hoy=HOY))
    empresa = r["companies"][0]
    assert "priceToBook" not in empresa
    assert "priceToSalesTrailing12Months" not in empresa
    assert empresa["trailingPE"] == 9.0
    # Los codigos de divisa son internos (deciden la mezcla): no salen en la respuesta.
    assert "currency" not in empresa
    assert "financialCurrency" not in empresa


# Las claves que devolvía `main` (antes de que esta rama añadiera currency/financialCurrency
# a `_CAMPOS_YAHOO`): la respuesta de una empresa de EE. UU. no debe crecer claves nuevas.
_CLAVES_MAIN = {"shortName", "sector", "industry", "marketCap", "trailingPE", "forwardPE",
                "priceToBook", "revenueGrowth", "earningsGrowth", "profitMargins",
                "operatingMargins", "debtToEquity", "freeCashflow", "totalCash", "totalDebt",
                "sharesOutstanding", "targetMeanPrice", "recommendationMean",
                "dividendYield_pct", "next_earnings_date",
                "ticker", "data_date", "fetched_live"}


def test_campos_yahoo_son_los_de_main():
    # La descripcion de la herramienta se construye desde `_CAMPOS_YAHOO`: si los codigos
    # de divisa entraran ahi, Alpha leeria dos campos que la respuesta no devuelve.
    assert herramientas._CAMPOS_YAHOO == (
        "shortName", "sector", "industry", "marketCap", "trailingPE", "forwardPE",
        "priceToBook", "revenueGrowth", "earningsGrowth", "profitMargins",
        "operatingMargins", "debtToEquity", "freeCashflow", "totalCash", "totalDebt",
        "sharesOutstanding", "targetMeanPrice", "recommendationMean")


def test_fundamentals_en_vivo_devuelve_las_claves_de_main(sesion_agente):
    datos = {clave: 1.0 for clave in _CLAVES_MAIN - {"ticker", "data_date", "fetched_live"}}
    datos.update({"currency": "USD", "financialCurrency": "USD", "shortName": "AAA"})
    ctx = Contexto(hoy=HOY, fundamentales=lambda t: dict(datos))
    empresa = ejecutar(sesion_agente, "fundamentals", {"ticker": "AAA"}, ctx)["companies"][0]
    assert set(empresa) == _CLAVES_MAIN
