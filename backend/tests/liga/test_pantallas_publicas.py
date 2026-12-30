"""Pantallas públicas: registro, reglas deterministas, snapshot y API de solo lectura."""

from __future__ import annotations

import os
import re
import threading
import time
from datetime import UTC, datetime
from decimal import Decimal

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.liga import rutas_publicas
from app.liga.db import db_anon
from app.liga.procesos import datos
from app.liga.procesos import pantallas as p

PESOS = {"fundamentals": 0.25, "valuation": 0.25, "financing": 0.25, "catalyst": 0.25}


def _crudo(ticker: str, *, notes: tuple[int, int, int, int] = (600, 600, 600, 600),
           sector: str = "Technology", industria: str = "Software - Application",
           per: float | None = 20.0, cap: float | None = 1_000_000_000,
           price: float | None = 100.0, metricas: dict | None = None,
           scan_sector: str | None = None, nombre: str | None = None) -> tuple[dict, dict]:
    bosquejo = {
        "ticker": ticker, "sector": scan_sector if scan_sector is not None else sector,
        "jev_fundamentals": notes[0], "jev_valuation": notes[1],
        "jev_financing": notes[2], "jev_catalyst": notes[3],
        "jev_fundamentals_conf": 900, "jev_valuation_conf": 800,
        "jev_financing_conf": 700, "jev_catalyst_conf": 600,
    }
    fondo = {
        "nombre": nombre if nombre is not None else f"Empresa {ticker}",
        "sector": sector, "industria": industria,
        "per": per, "price": price, "capitalizacion_usd": cap, "metricas": metricas or {},
    }
    return bosquejo, fondo


def _filas(*crudos: tuple[dict, dict]) -> list[dict]:
    return p.construir_foto([c[0] for c in crudos], {c[0]["ticker"]: c[1] for c in crudos}, PESOS)


def _snapshot(clave: str, *crudos: tuple[dict, dict], **ctx) -> dict:
    filas = _filas(*crudos)
    pantalla = p.REGISTRO_POR_CLAVE[clave]
    return p.evaluar_pantalla(pantalla, p.Contexto(filas=filas, pesos=PESOS, **ctx))


def _tickers(snapshot: dict) -> list[str]:
    return [fila["ticker"] for fila in snapshot["filas_top"]]


def test_registro_declara_las_pantallas_de_la_maqueta_con_slugs_unicos() -> None:
    assert len(p.REGISTRO) == 18
    assert sum(1 for x in p.REGISTRO if x.familia == "sector") == 6
    assert sum(1 for x in p.REGISTRO if x.familia == "combinada") == 7
    assert sum(1 for x in p.REGISTRO if x.familia == "ranking") == 5
    assert len({x.slug_es for x in p.REGISTRO}) == 18
    assert len({x.slug_en for x in p.REGISTRO}) == 18
    claves = {x.clave for x in p.REGISTRO}
    for x in p.REGISTRO:
        assert x.regla_es and x.regla_en and x.orden_es and x.orden_en
        assert len(x.relacionadas) == 3 and set(x.relacionadas) <= claves
        assert x.clave not in x.relacionadas
    assert all(x.disponible for x in p.REGISTRO)
    assert all(x.motivo_es is None and x.motivo_en is None for x in p.REGISTRO)
    assert p.meta_por_slug("low-pe-us-stocks")["slug_es"] == "acciones-per-bajo-eeuu"
    assert p.meta_por_slug("no-existe") is None


def test_nota_combinada_es_media_ponderada_en_escala_1_100() -> None:
    filas = _filas(_crudo("AAA", notes=(900, 900, 900, 900)),
                   _crudo("BBB", notes=(0, 0, 0, 0)),
                   _crudo("CCC", notes=(600, 400, 800, 200)))
    notas = {f["ticker"]: f["nota"] for f in filas}
    assert notas == {"AAA": Decimal("100.00"), "BBB": Decimal("1.00"),
                     "CCC": Decimal("56.00")}
    assert {f["ticker"]: f["pesos"] for f in filas}["AAA"] == PESOS


def test_percentil_de_per_en_el_sector_y_rango_por_capitalizacion() -> None:
    filas = _filas(
        _crudo("AAA", sector="Technology", per=10, cap=300_000_000),
        _crudo("BBB", sector="Technology", per=20, cap=100_000_000),
        _crudo("CCC", sector="Technology", per=30, cap=200_000_000),
        _crudo("DDD", sector="Healthcare", per=5, cap=50_000_000),
        _crudo("EEE", sector="Technology", per=250, cap=400_000_000),
    )
    por = {f["ticker"]: f for f in filas}
    assert por["AAA"]["per_percentil"] == Decimal("0.00")
    assert por["BBB"]["per_percentil"] == Decimal("33.33")
    assert por["CCC"]["per_percentil"] == Decimal("66.67")
    assert por["DDD"]["per_percentil"] == Decimal("0.00")
    assert por["EEE"]["per_percentil"] is None
    assert [por[t]["rango_cap"] for t in ("AAA", "BBB", "CCC", "DDD", "EEE")] == [2, 4, 3, 5, 1]


@pytest.mark.parametrize(("clave", "sector", "industria", "ticker"), [
    ("semiconductores-baratas-sector", "Technology", "Semiconductor Equipment & Materials", "SEMI"),
    ("software-infravalorado-por-per", "Technology", "Software - Infrastructure", "SOFT"),
    ("salud-infravalorada", "Healthcare", "Biotechnology", "SALUD"),
    ("industriales-infravaloradas", "Industrials", "Airlines", "INDUS"),
    ("energia-infravalorada", "Energy", "Oil & Gas E&P", "ENER"),
    ("financieras-infravaloradas", "Financial Services", "Banks - Regional", "FIN"),
])
def test_pantallas_de_sector_comparan_per_con_la_mediana_del_grupo(
        clave: str, sector: str, industria: str, ticker: str) -> None:
    snapshot = _snapshot(
        clave,
        _crudo(ticker, sector=sector, industria=industria, per=10),
        _crudo(f"{ticker}2", sector=sector, industria=industria, per=30),
        _crudo("AJENO", sector="Utilities", industria="Utilities - Regulated", per=1),
    )
    assert _tickers(snapshot) == [ticker]


def test_resumen_sector_expone_la_mediana_exacta_del_grupo_y_las_subnotas() -> None:
    # La mediana del grupo es la que usa la regla (10 y 30 dan 20), no la de las que pasan.
    snapshot = _snapshot(
        "salud-infravalorada",
        _crudo("BARATA", sector="Healthcare", industria="Biotechnology", per=10,
               notes=(800, 700, 600, 500)),
        _crudo("CARA", sector="Healthcare", industria="Biotechnology", per=30),
        _crudo("AJENO", sector="Utilities", industria="Utilities - Regulated", per=1),
    )
    assert snapshot["resumen"]["per_grupo_mediana"] == 20.0
    assert snapshot["filas_top"][0]["metricas"]["nota_catalizador"] == 5.0
    combinada = _snapshot("acciones-per-bajo-eeuu", _crudo("AAA", per=10))
    assert combinada["resumen"]["per_grupo_mediana"] is None


def test_per_menor_que_1_es_dato_invalido_en_listas_medianas_y_percentiles() -> None:
    # La fuente deja PER absurdos (2e-10 visto en produccion): por debajo de 1 no cuentan.
    filas = _filas(
        _crudo("MINIMO", per=1),
        _crudo("OK", per=10),
        _crudo("ABSURDO", per=2e-10),
        _crudo("CERO", per=0.5),
    )
    por = {f["ticker"]: f for f in filas}
    assert por["ABSURDO"]["per"] is None and por["CERO"]["per"] is None
    assert por["ABSURDO"]["per_percentil"] is None and por["OK"]["per_percentil"] is not None

    bajo = _snapshot(
        "acciones-per-bajo-eeuu",
        _crudo("MINIMO", per=1), _crudo("OK", per=10),
        _crudo("ABSURDO", per=2e-10), _crudo("CERO", per=0.5),
    )
    assert _tickers(bajo) == ["MINIMO", "OK"]
    assert bajo["resumen"]["per_mercado_mediana"] == 5.5

    salud = _snapshot(
        "salud-infravalorada",
        _crudo("BARATA", sector="Healthcare", industria="Biotechnology", per=10),
        _crudo("CARO", sector="Healthcare", industria="Biotechnology", per=30),
        _crudo("ABSURDA", sector="Healthcare", industria="Biotechnology", per=0.2),
    )
    assert _tickers(salud) == ["BARATA"]


def test_nombres_referencia_lee_la_vista_y_no_las_tablas_del_universo() -> None:
    from app.liga.nombres_empresas import nombres_referencia

    class _DbRefs:
        def __init__(self) -> None:
            self.consultas: list[str] = []

        def execute(self, sql, params=None):  # noqa: ANN001, ANN201
            self.consultas.append(" ".join(str(sql).split()).lower())
            return _Respuesta([("TSMX", "Taiwan Semiconductor Manufacturing")])

    db = _DbRefs()
    assert nombres_referencia(db, ["TSMX"]) == {
        "TSMX": ["Taiwan Semiconductor Manufacturing"]}
    assert db.consultas and all(
        "liga.v_pantallas_nombres_referencia" in c for c in db.consultas)
    assert not any("from universe_ticker" in c or "from nasdaq_snapshot_ticker" in c
                   for c in db.consultas)


def test_per_bajo_incluye_financieras_y_corta_en_70() -> None:
    snapshot = _snapshot(
        "acciones-per-bajo-eeuu",
        _crudo("BAJA", sector="Financial Services", per=12),
        _crudo("TOPE", sector="Technology", per=70),
        _crudo("NEGATIVA", sector="Technology", per=-3),
        _crudo("OK", sector="Technology", per=69.9),
    )
    assert _tickers(snapshot) == ["BAJA", "OK"]
    assert snapshot["resumen"]["total_pasan"] == 2


def test_alta_rentabilidad_y_baja_deuda_con_umbrales_estrictos() -> None:
    metricas = lambda roe, deuda: {"returnOnEquity": roe, "debtToEquity": deuda}  # noqa: E731
    snapshot = _snapshot(
        "alta-rentabilidad-baja-deuda",
        _crudo("PASA", metricas=metricas(0.16, 49.9)),
        _crudo("ROE_IGUAL", metricas=metricas(0.15, 10)),
        _crudo("DEUDA_IGUAL", metricas=metricas(0.30, 50)),
        _crudo("SIN_DATO", metricas={}),
    )
    assert _tickers(snapshot) == ["PASA"]


def test_pequenas_rentables_y_medianas_de_calidad() -> None:
    beneficio = lambda x: {"netIncomeToCommon": x}  # noqa: E731
    pequenas = _snapshot(
        "pequenas-rentables",
        _crudo("P_MIN", cap=300_000_000, metricas=beneficio(1), notes=(900, 900, 900, 900)),
        _crudo("P_MAX", cap=2_000_000_000, metricas=beneficio(1), notes=(500, 500, 500, 500)),
        _crudo("FUERA", cap=2_000_000_001, metricas=beneficio(1)),
        _crudo("PIERDE", cap=1_000_000_000, metricas=beneficio(-1)),
    )
    assert _tickers(pequenas) == ["P_MIN", "P_MAX"]
    medias = _snapshot(
        "medianas-de-calidad",
        _crudo("MED", cap=5_000_000_000, notes=(600, 900, 900, 600)),
        _crudo("MED2", cap=10_000_000_000, notes=(600, 800, 800, 600)),
        _crudo("OTRA", cap=3_000_000_000, notes=(600, 100, 100, 600)),
        _crudo("OTRA2", cap=3_000_000_000, notes=(600, 100, 100, 600)),
    )
    assert _tickers(medias) == ["MED", "MED2"]
    assert _snapshot("medianas-de-calidad",
                     _crudo("BAJA", cap=2_000_000_000, notes=(600, 900, 900, 600)),
                     _crudo("X", cap=3_000_000_000, notes=(600, 100, 100, 600)),
                     _crudo("Y", cap=3_000_000_000, notes=(600, 100, 100, 600)))["filas_top"] == []


def test_per_bajo_y_margen_alto_usa_mediana_de_sector_y_de_foto() -> None:
    margen = lambda x: {"profitMargins": x}  # noqa: E731
    snapshot = _snapshot(
        "per-bajo-margen-alto",
        _crudo("PASA", sector="Technology", per=10, metricas=margen(0.30)),
        _crudo("PAR", sector="Technology", per=30, metricas=margen(0.10)),
        _crudo("CARO", sector="Technology", per=25, metricas=margen(0.30)),
        _crudo("OTRO", sector="Energy", per=100, metricas=margen(0.10)),
    )
    assert _tickers(snapshot) == ["PASA"]


def test_crecimiento_rapido_es_cuartil_superior_y_rentable() -> None:
    def datos(growth: float, net: float) -> dict:
        return {"revenueGrowth": growth, "netIncomeToCommon": net}

    snapshot = _snapshot(
        "crecimiento-rapido-rentable",
        _crudo("ALTO", notes=(500, 900, 900, 900), metricas=datos(0.50, 10)),
        _crudo("ALTO2", notes=(900, 900, 900, 900), metricas=datos(0.40, 10)),
        _crudo("L1", metricas=datos(0.02, 10)),
        _crudo("L2", metricas=datos(0.05, 10)),
        _crudo("L3", metricas=datos(0.10, 10)),
        _crudo("L4", metricas=datos(0.15, 10)),
        _crudo("L5", metricas=datos(0.20, 10)),
        _crudo("L6", metricas=datos(0.25, 10)),
        _crudo("PIERDE", metricas=datos(0.60, -1)),
    )
    assert _tickers(snapshot) == ["ALTO2", "ALTO"]


def test_mucha_caja_y_poca_deuda() -> None:
    caja = lambda c, d: {"totalCash": c, "totalDebt": d}  # noqa: E731
    snapshot = _snapshot(
        "mucho-caja-poca-deuda",
        _crudo("PASA", metricas=caja(200, 100)),
        _crudo("IGUAL", metricas=caja(100, 100)),
        _crudo("NO", metricas=caja(50, 100)),
    )
    assert _tickers(snapshot) == ["PASA"]


def test_subidas_bajadas_y_diff_altas_bajas() -> None:
    previas = {f["ticker"]: f for f in _filas(
        _crudo("SUB", notes=(600, 600, 600, 600)),
        _crudo("BAJ", notes=(800, 800, 800, 800)),
        _crudo("SALE", notes=(500, 500, 500, 500)),
    )}
    actuales = (
        _crudo("SUB", notes=(900, 900, 900, 900)),
        _crudo("BAJ", notes=(300, 300, 300, 300)),
        _crudo("NUEVA", notes=(600, 600, 600, 600)),
    )
    subidas = _snapshot("mayores-subidas-nota-mes", *actuales,
                        prev_por_ticker=previas,
                        prev_miembros={"mayores-subidas-nota-mes": {"SUB", "BAJ", "SALE"}})
    assert _tickers(subidas) == ["SUB"]
    assert subidas["resumen"]["comparadas"] == 2
    assert subidas["resumen"]["subieron"] == 1 and subidas["resumen"]["bajaron"] == 1
    assert subidas["resumen"]["mayor_movimiento"]["ticker"] == "SUB"
    assert subidas["filas_top"][0]["delta"] == 33.0
    assert subidas["filas_top"][0]["nueva"] is None
    assert subidas["entradas"] == [] and subidas["salidas"] == []
    assert subidas["resumen"]["con_anterior"] is False

    bajadas = _snapshot("mayores-bajadas-nota-mes", *actuales,
                        prev_por_ticker=previas,
                        prev_miembros={"mayores-bajadas-nota-mes": {"SUB", "BAJ", "SALE"}})
    assert _tickers(bajadas) == ["BAJ"]
    assert bajadas["filas_top"][0]["delta"] == -55.0

    diff = _snapshot("acciones-per-bajo-eeuu",
                     _crudo("OK", per=20), _crudo("NUEVA", per=30),
                     prev_por_ticker=previas,
                     prev_miembros={"acciones-per-bajo-eeuu": {"OK", "SALE"}})
    assert [f["ticker"] for f in diff["entradas"]] == ["NUEVA"]
    assert [f["ticker"] for f in diff["salidas"]] == ["SALE"]
    assert {f["ticker"]: f["nueva"] for f in diff["filas_top"]} == {"OK": False, "NUEVA": True}
    assert diff["resumen"]["total_entradas"] == 1 and diff["resumen"]["total_salidas"] == 1


def test_mas_usadas_en_estrategias_ordena_por_veces_y_estrategias() -> None:
    snapshot = _snapshot(
        "mas-usadas-estrategias-vennett",
        _crudo("AAA"), _crudo("BBB"), _crudo("CCC"), _crudo("FUERA"),
        posiciones={"AAA": (5, 2), "BBB": (3, 1), "CCC": (5, 1)},
        posiciones_resumen={"posiciones_filas": 13, "posiciones_empresas": 3,
                            "posiciones_inscripciones": 4},
    )
    assert _tickers(snapshot) == ["AAA", "CCC", "BBB"]
    assert snapshot["filas_top"][0]["metricas"]["veces"] == 5
    assert snapshot["resumen"]["posiciones_filas"] == 13


def test_sp500_filtra_por_componentes_y_ordena_por_nota() -> None:
    crudos = [
        _crudo("AAA", notes=(600, 600, 600, 600)),
        _crudo("BBB", notes=(400, 400, 400, 400)),
        _crudo("CCC", notes=(900, 900, 900, 900)),
    ]
    ganadoras = _snapshot("mejores-sp500", *crudos, componentes_sp500={"AAA", "BBB"})
    assert _tickers(ganadoras) == ["AAA", "BBB"]
    perdedoras = _snapshot("peores-sp500", *crudos, componentes_sp500={"AAA", "BBB"})
    assert _tickers(perdedoras) == ["BBB", "AAA"]
    assert _tickers(_snapshot("mejores-sp500", *crudos)) == []


def test_parsear_holdings_spy_acepta_punto_y_descarta_caja() -> None:
    import io

    from openpyxl import Workbook

    from app.liga.procesos.componentes import parsear_holdings

    libro = Workbook()
    hoja = libro.active
    hoja.append(["Fund Name:", "State Street SPY"])
    hoja.append(["Holdings:", "As of 17-Dec-2026"])
    hoja.append([])
    hoja.append(["Name", "Ticker", "Identifier", "SEDOL", "Weight", "Sector"])
    hoja.append(["BRK B", "BRK.B", "084670702", "BH5990", "1.5", "-"])
    hoja.append(["US DOLLAR", "-", None, None, "0.26", "-"])
    hoja.append(["APPLE INC", "AAPL", "037833100", "2046251", "7.7", "-"])
    buf = io.BytesIO()
    libro.save(buf)
    fecha, filas = parsear_holdings(buf.getvalue())
    assert fecha.isoformat() == "2026-12-17"
    assert [f["ticker_fuente"] for f in filas] == ["BRK.B", "AAPL"]


def test_mapeo_componentes_formato_y_clases_dobles() -> None:
    from app.liga.procesos.componentes import mapear_ticker

    assert mapear_ticker("BF.B") == "BF-B"
    assert mapear_ticker("BRK.B") == "BRK-B"
    assert mapear_ticker("GOOG") == "GOOGL"
    assert mapear_ticker("FOX") == "FOXA"
    assert mapear_ticker("NWS") == "NWSA"
    assert mapear_ticker("aapl") == "AAPL"


def test_screener_deja_fuera_fondos_spac_y_trusts_patrimoniales() -> None:
    fuera = [
        ("TWN", "Taiwan Fund, Inc.", "Closed-End Fund - Foreign"),
        ("BSTZ", "BlackRock Science and Technology Term Trust, Inc.", "Closed-End Fund - Equity"),
        ("STK", "Columbia Seligman Premium Technology Growth Fund, Inc.",
         "Closed-End Fund - Equity"),
        ("RMT", "Royce Micro-Cap Trust, Inc.", "Closed-End Fund - Equity"),
        ("CAF", "Morgan Stanley China A Share Fund, Inc.", "Closed-End Fund - Foreign"),
        ("SWZ", "Total Return Securities Fund", "Closed-End Fund - Equity"),
        ("EMF", "Templeton Emerging Markets Fund, Inc.", "Closed-End Fund - Foreign"),
        ("BTX", "BlackRock Technology and Private Equity Term Trust", "Closed-End Fund - Equity"),
        ("GLQ", "Clough Global Equity Fund", "Closed-End Fund - Equity"),
        ("CGO", "Calamos Global Total Return Fund", "Closed-End Fund - Equity"),
        ("CHW", "Calamos Global Dynamic Income Fund", "Closed-End Fund - Equity"),
        ("AEF", "27762", "Closed-End Fund - Bond"),
        ("UTG", "53270", "Closed-End Fund - Equity"),
        ("NXG", "733085", "Closed-End Fund - Equity"),
        ("PCF", "High Income Securities Fund", "Closed-End Fund - Bond"),
        ("NAZ", "Nuveen Arizona Quality Municipal Income Fund", "Closed-End Fund - Bond"),
        ("NCO", "Southern Cross Acquisition I Corp.", "Shell Companies"),
        ("CEPO", "Cantor Equity Partners I", "Shell Companies"),
        ("TBCV", "Thunder Bridge Capital Partners IV Corp.", "Shell Companies"),
        ("AAC", "Ares Acquisition Corporation", "Shell Companies"),
        ("AESP", "Empresa pantalla AESP", "Shell Companies"),
        ("ALIS", "Empresa pantalla ALIS", "Shell Companies"),
        ("AMAC", "Empresa pantalla AMAC", "Shell Companies"),
        ("PBT", "Permian Basin Royalty Trust", "Oil & Gas E&P"),
    ]
    dentro = [
        ("BLK", "BlackRock, Inc.", "Asset Management"),
        ("BX", "Blackstone Inc.", "Asset Management"),
        ("KKR", "KKR & Co. Inc.", "Asset Management"),
        ("TROW", "T. Rowe Price Group, Inc.", "Asset Management"),
        ("BEN", "Franklin Resources, Inc.", "Asset Management"),
        ("DLR", "Digital Realty Trust, Inc.", "REIT - Industrial"),
        ("O", "Realty Income Corporation", "REIT - Retail"),
        ("FRT", "Federal Realty Investment Trust", "REIT - Retail"),
        ("NTRS", "Northern Trust Corporation", "Banks - Diversified"),
        ("WT", "WisdomTree, Inc.", "Asset Management"),
    ]
    crudos = [_crudo(t, nombre=n, sector="Financial Services", industria=i)
              for t, n, i in fuera]
    crudos += [_crudo(t, nombre=n,
                      sector=("Real Estate" if i.startswith("REIT") else "Financial Services"),
                      industria=i, metricas={"floatShares": 1000}) for t, n, i in dentro]
    # Respaldo por nombre cuando la industria no dice nada.
    crudos.append(_crudo("BSTZAM", nombre="BlackRock Science and Technology Term Trust, Inc.",
                         industria="Asset Management"))
    crudos.append(_crudo("FONDOGEST", nombre="DNP Select Income Fund, Inc.",
                         industria="Asset Management"))
    crudos.append(_crudo("SOLONOMBREF", nombre="High Income Securities Fund", industria=""))
    crudos.append(_crudo("SOLONOMBRES", nombre="Southern Cross Acquisition I Corp.", industria=""))
    tickers = {f["ticker"] for f in _filas(*crudos)}
    for ticker, _n, _i in fuera:
        assert ticker not in tickers, ticker
    assert "SOLONOMBREF" not in tickers and "SOLONOMBRES" not in tickers
    assert "BSTZAM" not in tickers and "FONDOGEST" not in tickers
    for ticker, _n, _i in dentro:
        assert ticker in tickers, ticker


def test_asset_management_sin_float_ni_ebitda_queda_fuera() -> None:
    # Señal verificada en producción: la mayoría de los fondos cerrados guardados son
    # Asset Management sin floatShares ni ebitda; las gestoras operativas sí tienen float.
    crudos = [
        _crudo("BBN", nombre="BlackRock Taxable Municipal Bond Trust",
               sector="Financial Services", industria="Asset Management", metricas={}),
        _crudo("BDJ", nombre="BlackRock Enhanced Equity Dividend Trust",
               sector="Financial Services", industria="Asset Management",
               metricas={"floatShares": "", "ebitda": None}),
        _crudo("GAB", nombre="Gabelli Equity Trust Inc.", sector="Financial Services",
               industria="Asset Management", metricas={}),
        _crudo("ARCC", nombre="Ares Capital Corporation", sector="Financial Services",
               industria="Asset Management", metricas={}),
        _crudo("BLK", nombre="BlackRock, Inc.", sector="Financial Services",
               industria="Asset Management", metricas={"floatShares": 150_000_000}),
        _crudo("NTRS", nombre="Northern Trust Corporation", sector="Financial Services",
               industria="Banks - Diversified", metricas={"floatShares": 200_000_000}),
        _crudo("AMCONEBITDA", nombre="Gestora Con EBITDA", sector="Financial Services",
               industria="Asset Management", metricas={"ebitda": 10}),
        _crudo("SINFLOTANTE", nombre="Empresa Sin Flotante", industria="Software - Application",
               metricas={}),
        _crudo("CONFLOATSTR", nombre="Gestora En Cadena", sector="Financial Services",
               industria="Asset Management", metricas='{"floatShares": 100}'),
        _crudo("CONEBITDASTR", nombre="Gestora En Cadena Dos", sector="Financial Services",
               industria="Asset Management", metricas='{"ebitda": 100}'),
    ]
    tickers = {f["ticker"] for f in _filas(*crudos)}
    for fuera in ("BBN", "BDJ", "GAB", "ARCC"):
        assert fuera not in tickers, fuera
    for dentro in ("BLK", "NTRS", "AMCONEBITDA", "SINFLOTANTE", "CONFLOATSTR", "CONEBITDASTR"):
        assert dentro in tickers, dentro


def test_asset_management_sin_nombre_legible_queda_fuera_aunque_tenga_float_y_ebitda() -> None:
    # CET en producción: nombre guardado "11017", industria Asset Management y con
    # floatShares y ebitda; sin nombre legible no hay gestora enseñable, es un fondo.
    con_datos = {"floatShares": 1000, "ebitda": 10}
    crudos = [
        _crudo("CET", nombre="11017", sector="Financial Services",
               industria="Asset Management", metricas=con_datos),
        _crudo("AEF", nombre="27762", sector="Financial Services",
               industria="Asset Management", metricas=con_datos),
        _crudo("SINNOMBRE", nombre="", sector="Financial Services",
               industria="Asset Management", metricas=con_datos),
        _crudo("BLK", nombre="BlackRock, Inc.", sector="Financial Services",
               industria="Asset Management", metricas=con_datos),
        _crudo("NUMSOFTWARE", nombre="11017", industria="Software - Application",
               metricas=con_datos),
    ]
    tickers = {f["ticker"] for f in _filas(*crudos)}
    for fuera in ("CET", "AEF", "SINNOMBRE"):
        assert fuera not in tickers, fuera
    for dentro in ("BLK", "NUMSOFTWARE"):
        assert dentro in tickers, dentro
    assert p._fuera_del_screener(
        None, "Financial Services", "Asset Management", con_datos) is True
    assert p._fuera_del_screener(
        "11017", "Financial Services", "Asset Management", con_datos) is True
    assert p._fuera_del_screener(
        "BlackRock, Inc.", "Financial Services", "Asset Management", con_datos) is False


def test_la_exclusion_saca_fondos_de_filas_recuentos_y_mediana() -> None:
    snapshot = _snapshot(
        "financieras-infravaloradas",
        _crudo("FINBARATA", sector="Financial Services", industria="Banks - Regional", per=10),
        _crudo("FINCARA", sector="Financial Services", industria="Banks - Regional", per=30),
        _crudo("FONDOX", sector="Financial Services", industria="Closed-End Fund - Equity",
               nombre="Fondo Cerrado X", per=2),
    )
    assert _tickers(snapshot) == ["FINBARATA"]
    assert snapshot["resumen"]["total_puntuadas"] == 2
    assert snapshot["resumen"]["total_pasan"] == 1


def test_margen_y_crecimiento_no_fiables_cuentan_como_ausentes() -> None:
    filas = _filas(
        _crudo("MARGENLOCURA", metricas={"profitMargins": 60.4691, "netIncomeToCommon": -1}),
        _crudo("MARGENINCOHERENTE", metricas={"profitMargins": 0.30, "netIncomeToCommon": -1}),
        _crudo("MARGENOK", metricas={"profitMargins": 0.30, "netIncomeToCommon": 1}),
        _crudo("MARGEN100", metricas={"profitMargins": 1.0, "netIncomeToCommon": 1}),
        _crudo("CRECLOCURA", metricas={"revenueGrowth": 57.236, "netIncomeToCommon": 1}),
        _crudo("CRECOK", metricas={"revenueGrowth": 0.50, "netIncomeToCommon": 1}),
        _crudo("CREC1000", metricas={"revenueGrowth": 10.0, "netIncomeToCommon": 1}),
    )
    por = {f["ticker"]: f for f in filas}
    assert por["MARGENLOCURA"]["margen_neto"] is None
    assert por["MARGENINCOHERENTE"]["margen_neto"] is None
    assert por["MARGENOK"]["margen_neto"] == Decimal("0.300000")
    assert por["MARGEN100"]["margen_neto"] == Decimal("1.000000")
    assert por["CRECLOCURA"]["crecimiento_ventas"] is None
    assert por["CRECOK"]["crecimiento_ventas"] == Decimal("0.500000")
    assert por["CREC1000"]["crecimiento_ventas"] == Decimal("10.000000")
    # El margen loco no alimenta la mediana ni pasa el filtro de margen alto.
    snapshot = _snapshot(
        "per-bajo-margen-alto",
        _crudo("PASA", per=10, metricas={"profitMargins": 0.30, "netIncomeToCommon": 1}),
        _crudo("PAR", per=30, metricas={"profitMargins": 0.10, "netIncomeToCommon": 1}),
        _crudo("LOCURA", per=12, metricas={"profitMargins": 60.0, "netIncomeToCommon": -1}),
    )
    assert _tickers(snapshot) == ["PASA"]


def test_per_mayor_de_200_no_se_ensena_en_filas_ni_salidas() -> None:
    filas = _filas(_crudo("CARISIMO", per=250), _crudo("NORMAL", per=20))
    por = {f["ticker"]: f for f in filas}
    assert por["CARISIMO"]["per"] is None
    assert por["NORMAL"]["per"] == 20.0
    previas = {f["ticker"]: f for f in _filas(_crudo("SALE", per=300))}
    diff = _snapshot("acciones-per-bajo-eeuu", _crudo("OK", per=20),
                     prev_por_ticker=previas,
                     prev_miembros={"acciones-per-bajo-eeuu": {"SALE"}})
    assert diff["salidas"][0]["per"] is None


def test_deuda_negativa_no_pasa_como_poca_deuda() -> None:
    metricas = lambda roe, deuda: {"returnOnEquity": roe, "debtToEquity": deuda}  # noqa: E731
    snapshot = _snapshot(
        "alta-rentabilidad-baja-deuda",
        _crudo("PASA", metricas=metricas(0.30, 49.9)),
        _crudo("SINDEUDA", metricas=metricas(0.30, 0)),
        _crudo("DEUDANEG", metricas=metricas(0.30, -50)),
    )
    assert _tickers(snapshot) == ["PASA", "SINDEUDA"]


def test_subidas_bajadas_y_mas_usadas_sin_entradas_salidas_ni_nueva() -> None:
    previas = {f["ticker"]: f for f in _filas(
        _crudo("SUB", notes=(600, 600, 600, 600)),
        _crudo("BAJ", notes=(800, 800, 800, 800)),
    )}
    actuales = (
        _crudo("SUB", notes=(900, 900, 900, 900)),
        _crudo("BAJ", notes=(300, 300, 300, 300)),
    )
    for clave in ("mayores-subidas-nota-mes", "mayores-bajadas-nota-mes"):
        snap = _snapshot(clave, *actuales, prev_por_ticker=previas,
                         prev_miembros={clave: {"SUB", "BAJ", "SALE"}})
        assert snap["entradas"] == [] and snap["salidas"] == []
        assert snap["resumen"]["total_entradas"] == 0
        assert snap["resumen"]["total_salidas"] == 0
        assert snap["resumen"]["con_anterior"] is False
        assert all(f["nueva"] is None for f in snap["filas_top"])
        assert snap["resumen"]["comparadas"] == 2
    usadas = _snapshot(
        "mas-usadas-estrategias-vennett", _crudo("AAA"),
        posiciones={"AAA": (5, 2)}, prev_por_ticker=previas,
        prev_miembros={"mas-usadas-estrategias-vennett": {"AAA", "OTRA"}})
    assert usadas["entradas"] == [] and usadas["salidas"] == []
    assert usadas["resumen"]["con_anterior"] is False
    assert all(f["nueva"] is None for f in usadas["filas_top"])


def test_nombre_numerico_o_vacio_no_llega_a_la_fila() -> None:
    filas = _filas(_crudo("AEF", nombre="27762"), _crudo("NCDL", nombre=""),
                   _crudo("OKNOM", nombre="Empresa Real SA"))
    por = {f["ticker"]: f for f in filas}
    assert por["AEF"]["nombre"] is None
    assert por["NCDL"]["nombre"] is None
    assert por["OKNOM"]["nombre"] == "Empresa Real SA"


def test_las_reglas_declaran_la_exclusion_sin_jev_y_sin_erratas_en() -> None:
    for pantalla in p.REGISTRO:
        assert "fondos" in pantalla.regla_es.casefold()
        assert "trusts" in pantalla.regla_es.casefold()
        assert "pantalla" in pantalla.regla_es.casefold()
        assert "funds" in pantalla.regla_en.casefold()
        assert "trusts" in pantalla.regla_en.casefold()
        assert "shell companies" in pantalla.regla_en.casefold()
        textos = " ".join([pantalla.regla_es, pantalla.regla_en,
                           pantalla.orden_es, pantalla.orden_en]).casefold()
        assert "jev" not in textos
    assert "at most 200" in p.REGISTRO_POR_CLAVE["industriales-infravaloradas"].regla_en
    assert "at most 200" in p.REGISTRO_POR_CLAVE["financieras-infravaloradas"].regla_en
    assert "at 200" not in p.REGISTRO_POR_CLAVE["industriales-infravaloradas"].regla_en


# ---- API pública de solo lectura ----------------------------------------------------------------

class _Respuesta:
    def __init__(self, filas: list) -> None:
        self.filas = filas

    def all(self) -> list:
        return list(self.filas)

    def one_or_none(self):  # noqa: ANN201
        return self.filas[0] if self.filas else None

    def mappings(self):  # noqa: ANN201
        return self


class _Db:
    def __init__(self, vigente: dict | None = None) -> None:
        self.vigente = vigente
        self.consultas: list[str] = []

    def execute(self, sql, params=None):  # noqa: ANN001, ANN201
        norm = " ".join(str(sql).split()).lower()
        self.consultas.append(norm)
        if "from liga.v_pantallas_escaneos" in norm:
            if "scan_at < :t" in norm:
                return _Respuesta([])
            return _Respuesta([self.vigente] if self.vigente else [])
        if "from liga.v_pantallas_escaneadas" in norm or (
                "from liga.v_pantallas_fundamentales" in norm):
            return _Respuesta([])
        raise AssertionError(f"SQL inesperado: {norm}")


def _cliente(db: _Db):  # noqa: ANN201
    app = FastAPI()
    app.include_router(rutas_publicas.router, prefix="/liga")
    app.dependency_overrides[db_anon] = lambda: db
    app.dependency_overrides[rutas_publicas.exigir_visible] = lambda: None
    return TestClient(app)


def test_indice_sin_vigente_declara_disponibilidad_y_fecha_nula() -> None:
    cliente = _cliente(_Db())
    r = cliente.get("/liga/publico/pantallas")
    assert r.status_code == 200
    cuerpo = r.json()
    assert cuerpo["ultimo_escaneo"] is None
    assert len(cuerpo["pantallas"]) == 18
    assert all(item["tiene_snapshot"] is False for item in cuerpo["pantallas"])
    assert all(item["scan_fecha"] is None for item in cuerpo["pantallas"])
    assert all(item["disponible"] for item in cuerpo["pantallas"])


def test_indice_con_vigente_sin_notas_usa_su_fecha_y_sin_snapshot() -> None:
    scan_at = datetime(2026, 11, 30, 23, 0, tzinfo=UTC)
    db = _Db(vigente={"id": 10, "scan_at": scan_at, "foto_id": 1})
    cliente = _cliente(db)
    indice = cliente.get("/liga/publico/pantallas").json()
    assert indice["ultimo_escaneo"] == "2026-11-30"
    assert all(item["tiene_snapshot"] is False for item in indice["pantallas"])
    assert all(item["scan_fecha"] is None for item in indice["pantallas"])

    detalle = cliente.get("/liga/publico/pantallas/acciones-per-bajo-eeuu")
    assert detalle.status_code == 200
    assert detalle.json()["snapshot"] is None


def test_indice_y_detalle_usan_calculo_y_cortan_filas_publicas(monkeypatch) -> None:  # noqa: ANN001
    scan_at = datetime(2026, 11, 30, 23, 0, tzinfo=UTC)
    fila = {
        "ticker": "AAA", "nombre": "Alfa", "sector": "Technology", "nota": 70.0,
        "nota_previa": 60.0, "delta": 10.0, "nueva": True, "per": 12.5,
        "per_percentil": 10.0, "metricas": {"per": 12.5},
    }
    filas = [{**fila, "ticker": f"T{i:02d}"} for i in range(30)]
    resumen = {"total_puntuadas": 100, "total_pasan": 30, "per_mediana": 14.0,
               "per_mercado_mediana": 16.3, "per_vs_mercado_pct": -14.1, "per_grupo_mediana": 21.5,
               "total_entradas": 2, "total_salidas": 1, "componentes_sp500": 500}
    snap = {
        "clave": "acciones-per-bajo-eeuu", "slug_es": "acciones-per-bajo-eeuu",
        "slug_en": "low-pe-us-stocks", "resumen": resumen, "miembros": [],
        "filas_top": filas, "entradas": [fila],
        "salidas": [{**fila, "nota_previa": None, "delta": None, "nueva": None}],
    }
    monkeypatch.setattr(p, "calcular_pantallas", lambda db: {
        "scan_run_id": 10, "scan_at": scan_at,
        "por_clave": {"acciones-per-bajo-eeuu": snap}})
    db = _Db(vigente={"id": 10, "scan_at": scan_at, "foto_id": 1})
    cliente = _cliente(db)
    indice = cliente.get("/liga/publico/pantallas").json()
    assert indice["ultimo_escaneo"] == "2026-11-30"
    item = next(x for x in indice["pantallas"] if x["clave"] == "acciones-per-bajo-eeuu")
    assert item["tiene_snapshot"] is True and item["scan_fecha"] == "2026-11-30"
    otro = next(x for x in indice["pantallas"] if x["clave"] == "mejores-sp500")
    assert otro["tiene_snapshot"] is False and otro["scan_fecha"] is None
    assert item["regla_es"] and item["regla_en"]
    assert item["resumen"]["total_pasan"] == 30 and item["resumen"]["per_grupo_mediana"] == 21.5
    assert item["primera_fila"]["ticker"] == "T00"
    assert item["segunda_fila"]["ticker"] == "T01"
    assert otro["resumen"] is None and otro["primera_fila"] is None and otro["segunda_fila"] is None

    detalle = cliente.get("/liga/publico/pantallas/acciones-per-bajo-eeuu")
    assert detalle.status_code == 200
    cuerpo = detalle.json()
    assert cuerpo["pantalla"]["clave"] == "acciones-per-bajo-eeuu"
    snap_out = cuerpo["snapshot"]
    assert snap_out["scan_fecha"] == "2026-11-30"
    assert len(snap_out["filas"]) == 25
    assert snap_out["resumen"]["total_puntuadas"] == 100
    assert snap_out["resumen"]["per_grupo_mediana"] == 21.5
    assert "componentes_sp500" not in snap_out["resumen"]
    assert snap_out["entradas"][0]["ticker"] == "AAA" and len(snap_out["salidas"]) == 1


def test_detalle_sin_snapshot_y_slug_desconocido_404() -> None:
    db = _Db()
    cliente = _cliente(db)
    r = cliente.get("/liga/publico/pantallas/top-rated-sp500-stocks")
    assert r.status_code == 200
    assert r.json()["snapshot"] is None and r.json()["pantalla"]["disponible"] is True

    r = cliente.get("/liga/publico/pantallas/no-existe")
    assert r.status_code == 404


# ---- Egreso: una descarga por escaneo, SQL recortado y un solo vuelo -----------------------------

CLAVES_METRICAS_ESPERADAS = {
    "returnOnEquity", "debtToEquity", "totalCash", "totalDebt", "netIncomeToCommon",
    "profitMargins", "revenueGrowth", "floatShares", "ebitda",
}


def _limpiar_caches() -> None:
    for nombre in ("_CACHE", "_CACHE_FOTOS"):
        cache = getattr(p, nombre, None)
        if cache is not None:
            cache.clear()


class _RespCont:
    def __init__(self, filas: list, escalar=None) -> None:  # noqa: ANN001
        self.filas = filas
        self._escalar = escalar

    def all(self) -> list:  # noqa: ANN201
        return list(self.filas)

    def mappings(self):  # noqa: ANN201
        return self

    def scalars(self):  # noqa: ANN201
        return self

    def one_or_none(self):  # noqa: ANN201
        return self.filas[0] if self.filas else None

    def scalar(self):  # noqa: ANN201
        return self._escalar


def _metricas_completas() -> dict:
    return {
        "returnOnEquity": 0.2, "debtToEquity": 10, "totalCash": 300, "totalDebt": 100,
        "netIncomeToCommon": 1000, "profitMargins": 0.3, "revenueGrowth": 0.2,
        "floatShares": 1000, "ebitda": 10, "textoLargo": "x" * 500, "otraClaveNoUsada": 42,
    }


class _DbContador:
    """BD falsa que cuenta las descargas pesadas y recorta `metricas` como haría Postgres."""

    def __init__(self, *, dormir: float = 0.0) -> None:
        self.scan_at = datetime(2026, 12, 20, 22, 0, tzinfo=UTC)
        self.vigente = {"id": 10, "scan_at": self.scan_at, "foto_id": 1}
        self.previo = {"id": 9, "scan_at": datetime(2026, 12, 13, 22, 0, tzinfo=UTC),
                       "foto_id": 2}
        self.escaneadas = [
            {"ticker": t, "sector": "Technology", "jev_fundamentals": 600,
             "jev_fundamentals_conf": 900, "jev_valuation": 600, "jev_valuation_conf": 800,
             "jev_financing": 600, "jev_financing_conf": 700, "jev_catalyst": 600,
             "jev_catalyst_conf": 600}
            for t in ("AAA", "BBB")
        ]
        self.consultas: list[str] = []
        self.n_escaneadas = 0
        self.n_crudas = 0
        self.dormir = dormir
        self._lock = threading.Lock()

    def execute(self, sql, params=None):  # noqa: ANN001, ANN201
        texto = str(sql)
        norm = " ".join(texto.split()).lower()
        es_escaneada = "from liga.v_pantallas_escaneadas" in norm
        with self._lock:
            self.consultas.append(norm)
            if es_escaneada:
                self.n_escaneadas += 1
            if "from liga.v_pantallas_fundamentales" in norm and "jsonb_build_object" in norm:
                self.n_crudas += 1
        if es_escaneada:
            if self.dormir:
                time.sleep(self.dormir)
            return _RespCont([dict(f) for f in self.escaneadas])
        if "count(distinct ticker) from liga.v_pantallas_fundamentales" in norm:
            return _RespCont([], escalar=2)
        if "from liga.v_pantallas_fundamentales" in norm:
            es_cruda = "jsonb_build_object" in norm
            if es_cruda:
                pedidas = re.findall(r"metricas->'([^']+)'", texto)
                filas = []
                for ticker, per in (("AAA", 10), ("BBB", 30)):
                    completas = _metricas_completas()
                    filas.append({
                        "ticker": ticker, "name": f"Empresa {ticker}", "sector": "Technology",
                        "industry": "Software - Application", "pe_trailing": per, "price": 100,
                        "metricas": ({k: v for k, v in completas.items() if k in pedidas}
                                     if pedidas else completas),
                    })
                return _RespCont(filas)
            return _RespCont([{"ticker": t, "name": f"Empresa {t}", "sector": "Technology",
                               "industry": "Software - Application", "pe_trailing": 10,
                               "price": 100, "market_cap_usd": 1_000_000_000,
                               "metricas": _metricas_completas()}
                              for t in ("AAA", "BBB")])
        if "from liga.v_pantallas_escaneos" in norm:
            if "scan_at < :t" in norm:
                return _RespCont([self.previo])
            return _RespCont([self.vigente])
        if "liga.v_pantallas_nombres_referencia" in norm:
            return _RespCont([])
        if "from liga.jornadas" in norm or "from liga.componentes_sp500" in norm:
            return _RespCont([], escalar=None)
        raise AssertionError(f"SQL inesperado: {norm}")


def test_solo_se_descargan_las_claves_de_metricas_que_usa_la_foto() -> None:
    db = _DbContador()
    fondos = p._cargar_fundamentales(db, 1)
    assert set(fondos["AAA"]["metricas"]) <= CLAVES_METRICAS_ESPERADAS
    assert fondos["AAA"]["metricas"]["returnOnEquity"] == 0.2
    assert fondos["AAA"]["capitalizacion_usd"] == 1_000_000_000


def test_las_claves_seleccionadas_bastan_para_la_foto_y_todas_sus_reglas() -> None:
    from app.liga.procesos import datos as procesos_datos

    assert set(p.CLAVES_METRICAS) == CLAVES_METRICAS_ESPERADAS
    candidatas = set(procesos_datos._METRICAS) | {
        "dividendRate", "freeCashflow", "averageVolume", "52WeekChange", "SandP52WeekChange",
        "payoutRatio", "heldPercentInsiders", "shortPercentOfFloat", "totalRevenue",
        "forwardEps", "pegRatio", "fiveYearAvgDividendYield", "earningsGrowth",
        "heldPercentInstitutions", "grossMargins", "floatShares", "ebitda", "textoLargo",
    }
    completas = {clave: 0.37 for clave in candidatas}
    crudos = [
        _crudo("AAA", metricas=dict(completas)),
        _crudo("GEST", nombre="Gestora SA", sector="Financial Services",
               industria="Asset Management", metricas={"floatShares": 1000}),
        _crudo("FONDOAM", nombre="Fondo SA", sector="Financial Services",
               industria="Asset Management", metricas={}),
    ]
    escaneadas = [c[0] for c in crudos]

    def foto(metricas_por_ticker: dict) -> list[dict]:
        fondos = {t: {**c[1], "metricas": metricas_por_ticker[t]}
                  for c, t in zip(crudos, ("AAA", "GEST", "FONDOAM"), strict=True)}
        return p.construir_foto(escaneadas, fondos, PESOS)

    con_todo = foto({t: dict(completas) if t == "AAA" else
                     ({"floatShares": 1000} if t == "GEST" else {})
                     for t in ("AAA", "GEST", "FONDOAM")})
    recortado = foto({t: {k: v for k, v in m.items() if k in CLAVES_METRICAS_ESPERADAS}
                      for t, m in (("AAA", completas), ("GEST", {"floatShares": 1000}),
                                   ("FONDOAM", {}))})
    assert recortado == con_todo
    assert {f["ticker"] for f in con_todo} == {"AAA", "GEST"}


def test_cada_escaneo_se_descarga_una_sola_vez_aunque_caduque_el_resultado() -> None:
    db = _DbContador()
    _limpiar_caches()
    try:
        primero = p.calcular_pantallas(db)
        p._CACHE.clear()  # caduca solo el resultado, como el TTL: los datos del escaneo quedan
        segundo = p.calcular_pantallas(db)
        assert primero["scan_run_id"] == segundo["scan_run_id"] == 10
        assert primero["por_clave"] == segundo["por_clave"]
        assert db.n_escaneadas == 2
        assert db.n_crudas == 2
    finally:
        _limpiar_caches()


def test_el_calculo_concurrente_comparte_un_solo_vuelo() -> None:
    db = _DbContador(dormir=0.05)
    _limpiar_caches()
    resultados: list[dict] = []
    errores: list[Exception] = []
    barrera = threading.Barrier(8)

    def trabajar() -> None:
        try:
            barrera.wait(timeout=10)
            resultados.append(p.calcular_pantallas(db))
        except Exception as exc:  # noqa: BLE001
            errores.append(exc)

    hilos = [threading.Thread(target=trabajar) for _ in range(8)]
    try:
        for hilo in hilos:
            hilo.start()
        for hilo in hilos:
            hilo.join(timeout=30)
        assert errores == []
        assert len(resultados) == 8
        assert all(r["scan_run_id"] == 10 for r in resultados)
        assert db.n_escaneadas == 2
    finally:
        _limpiar_caches()


def test_la_espera_por_el_vuelo_esta_acotada_y_sirve_la_copia_anterior(
        monkeypatch: pytest.MonkeyPatch) -> None:
    from app.liga.procesos.comun import ProcesoOcupado

    monkeypatch.setattr(p, "_CACHE_ESPERA", 0.2, raising=False)
    db = _DbContador()
    _limpiar_caches()
    try:
        primero = p.calcular_pantallas(db)
        clave = (10, 9)
        p._CACHE[clave] = (0.0, p._CACHE[clave][1])  # caducada: solo vale como copia anterior

        def retener() -> None:
            with p._CACHE_LOCK:
                time.sleep(1.5)

        hilo = threading.Thread(target=retener)
        hilo.start()
        time.sleep(0.1)  # el candado ya lo tiene el otro hilo
        inicio = time.monotonic()
        servido = p.calcular_pantallas(db)
        assert time.monotonic() - inicio < 1.0
        assert servido["por_clave"] == primero["por_clave"]
        hilo.join(timeout=10)
        # Sin copia anterior, el error de servicio existente en vez de esperar sin fin.
        _limpiar_caches()
        hilo = threading.Thread(target=retener)
        hilo.start()
        time.sleep(0.1)
        inicio = time.monotonic()
        with pytest.raises(ProcesoOcupado):
            p.calcular_pantallas(db)
        assert time.monotonic() - inicio < 1.0
        hilo.join(timeout=10)
    finally:
        _limpiar_caches()


def test_con_copia_caducada_nadie_espera_a_quien_la_renueva() -> None:
    db = _DbContador()
    _limpiar_caches()
    try:
        primero = p.calcular_pantallas(db)
        p._CACHE[(10, 9)] = (time.monotonic() - p._CACHE_TTL - 1, p._CACHE[(10, 9)][1])

        def retener() -> None:
            with p._CACHE_LOCK:
                time.sleep(1.0)

        hilo = threading.Thread(target=retener)
        hilo.start()
        time.sleep(0.1)
        inicio = time.monotonic()
        assert p.calcular_pantallas(db)["por_clave"] == primero["por_clave"]
        assert time.monotonic() - inicio < 0.5
        hilo.join(timeout=10)
    finally:
        _limpiar_caches()


def test_mantener_caliente_renueva_antes_de_que_caduque(monkeypatch: pytest.MonkeyPatch) -> None:
    from contextlib import nullcontext

    from app.liga import db as liga_db

    monkeypatch.setattr(liga_db, "sesion_como", lambda _ident: nullcontext(_DbContador()))
    _limpiar_caches()
    try:
        p.mantener_caliente()
        hecha = p._CACHE[(10, 9)][0]
        p.mantener_caliente()
        assert p._CACHE[(10, 9)][0] == hecha  # reciente: no se repite el cálculo
        p._CACHE[(10, 9)] = (time.monotonic() - p._CACHE_TTL + 60, p._CACHE[(10, 9)][1])
        vieja = p._CACHE[(10, 9)][0]
        p.mantener_caliente()
        assert p._CACHE[(10, 9)][0] > vieja
    finally:
        _limpiar_caches()


# ---- Integración contra Postgres (se salta sin LIGA_TEST_DATABASE_URL) ---------------------------

URL = os.environ.get("LIGA_TEST_DATABASE_URL")
pytestmark_db = pytest.mark.skipif(not URL, reason="Sin BD de pruebas (LIGA_TEST_DATABASE_URL)")


@pytestmark_db
def test_calculo_y_lectura_anonima_contra_postgres() -> None:
    psycopg = pytest.importorskip("psycopg")
    from sqlalchemy import create_engine
    from sqlalchemy.orm import sessionmaker

    cx = psycopg.connect(URL, autocommit=True)
    motor = create_engine(URL.replace("postgresql://", "postgresql+psycopg://", 1))
    fabrica = sessionmaker(bind=motor)
    fin = datetime.now(UTC)
    fid = cx.execute(
        "insert into foto (alcance, inicio, fin, estado) values "
        "('nasdaq', %s, %s, 'completa') returning id", (fin, fin)).fetchone()[0]
    tickers = ("ZA1", "ZA2", "ZA3")
    for i, ticker in enumerate(tickers):
        cx.execute(
            "insert into fundamentals_snapshot (ticker, captured_at, sector, industry, name, "
            "price, market_cap_usd, pe_trailing, high_52w, foto_id, metricas) values "
            "(%s, %s, 'Technology', 'Software - Application', %s, 100, %s, %s, 120, %s, %s)",
            (ticker, fin, f"Empresa {ticker}", 2e9 * (i + 1), 10 + i * 20, fid,
             '{"returnOnEquity": 0.2, "debtToEquity": 10, "netIncomeToCommon": 1000000}'))
    # Un fondo: no sale en ninguna lista, pero es una más de la foto.
    cx.execute(
        "insert into fundamentals_snapshot (ticker, captured_at, sector, industry, name, price, "
        "pe_trailing, foto_id, metricas) values ('ZAF', %s, 'Financial Services', "
        "'Closed-End Fund - Equity', 'Fondo ZAF', 10, 5, %s, '{}')", (fin, fid))
    rid = cx.execute(
        "insert into scan_runs (scan_at, cadence, decide, foto_id) values "
        "(%s, 'jev/full', true, %s) returning id", (fin, fid)).fetchone()[0]
    for i, ticker in enumerate((*tickers, "ZAF")):
        cx.execute(
            "insert into scan_audit (scan_at, ticker, scan_run_id, decide, jev_fundamentals, "
            "jev_valuation, jev_financing, jev_catalyst) values (%s, %s, %s, true, %s, %s, %s, %s)",
            (fin, ticker, rid, 600 + i * 100, 500, 700, 400))
    cx.execute(
        "insert into liga.componentes_sp500 (fuente, fecha_corte, ticker_fuente, ticker_universo) "
        "values ('SPY', %s, 'ZA1', 'ZA1')", (fin.date(),))
    try:
        p._CACHE.clear()
        with fabrica() as db:
            resultado = p.calcular_pantallas(db)
        assert resultado["scan_run_id"] == rid
        assert len(resultado["por_clave"]) == 18
        # El mismo total que la portada y las fichas de estilos: la foto entera, fondos incluidos.
        with fabrica() as db:
            de_la_portada = len(datos.cargar_empresas(db, fid))
        assert de_la_portada == 4
        assert {s["resumen"]["total_puntuadas"]
                for s in resultado["por_clave"].values()} == {de_la_portada}
        assert "ZAF" not in resultado["por_clave"]["acciones-per-bajo-eeuu"]["miembros"]
        assert "ZA1" in resultado["por_clave"]["mejores-sp500"]["miembros"]
        with fabrica() as db:
            detalle = rutas_publicas.pantalla_detalle("acciones-per-bajo-eeuu", db=db)
        assert detalle.snapshot is not None
        assert [f.ticker for f in detalle.snapshot.filas] == list(tickers)
        p._CACHE.clear()
        with fabrica() as db:
            cliente = _cliente(db)
            r = cliente.get("/liga/publico/pantallas/acciones-per-bajo-eeuu")
        assert r.status_code == 200
        cuerpo = r.json()
        assert cuerpo["snapshot"] is not None
        assert [f["ticker"] for f in cuerpo["snapshot"]["filas"]] == list(tickers)
    finally:
        p._CACHE.clear()
        cx.execute("delete from liga.componentes_sp500 where fuente = 'SPY' "
                   "and fecha_corte = %s and ticker_universo = 'ZA1'", (fin.date(),))
        cx.execute("delete from scan_audit where scan_run_id = %s", (rid,))
        cx.execute("delete from scan_runs where id = %s", (rid,))
        cx.execute("delete from fundamentals_snapshot where foto_id = %s", (fid,))
        cx.execute("delete from foto where id = %s", (fid,))
        cx.close()
        motor.dispose()


@pytestmark_db
def test_el_nombre_cortado_se_muestra_completo_desde_la_referencia(monkeypatch) -> None:
    """Fila guardada con el `shortName` cortado: las pantallas y `nombres_de_la_foto` muestran
    el nombre completo de `universe_ticker` sin tocar la fila."""
    psycopg = pytest.importorskip("psycopg")
    from sqlalchemy import create_engine
    from sqlalchemy.orm import sessionmaker

    import app.db as app_db
    from app.liga import estrategias

    cx = psycopg.connect(URL, autocommit=True)
    motor = create_engine(URL.replace("postgresql://", "postgresql+psycopg://", 1))
    fabrica = sessionmaker(bind=motor)
    fin = datetime.now(UTC)
    fid = cx.execute(
        "insert into foto (alcance, inicio, fin, estado) values "
        "('nasdaq', %s, %s, 'completa') returning id", (fin, fin)).fetchone()[0]
    cx.execute(
        "insert into fundamentals_snapshot (ticker, captured_at, sector, industry, name, "
        "price, foto_id) values ('TSMX', %s, 'Technology', 'Semiconductors', "
        "'Taiwan Semiconductor Manufactur', 100, %s)", (fin, fid))
    cx.execute(
        "insert into universe_ticker (synced_at, source, ticker, name) values "
        "(%s, 'prueba-nombres', 'TSMX', 'Taiwan Semiconductor Manufacturing')", (fin,))
    try:
        with fabrica() as db:
            assert p._cargar_fundamentales(db, fid)["TSMX"]["nombre"] == (
                "Taiwan Semiconductor Manufacturing")
        monkeypatch.setattr(app_db, "SessionLocal", fabrica)
        monkeypatch.setattr(app_db, "SessionLocalSistema", fabrica)
        assert estrategias.nombres_de_la_foto(["TSMX"]) == {
            "TSMX": "Taiwan Semiconductor Manufacturing"}
    finally:
        cx.execute("delete from universe_ticker where source = 'prueba-nombres'")
        cx.execute("delete from fundamentals_snapshot where foto_id = %s", (fid,))
        cx.execute("delete from foto where id = %s", (fid,))
        cx.close()
        motor.dispose()


@pytestmark_db
def test_cargar_fundamentales_como_anon_no_toca_las_tablas_del_universo() -> None:
    """Como anon (rol de las rutas publicas) la referencia sale de la vista: anon no tiene
    SELECT sobre universe_ticker ni nasdaq_snapshot_ticker y dar 500 era el fallo."""
    psycopg = pytest.importorskip("psycopg")
    from sqlalchemy import create_engine, text
    from sqlalchemy.orm import sessionmaker

    cx = psycopg.connect(URL, autocommit=True)
    motor = create_engine(URL.replace("postgresql://", "postgresql+psycopg://", 1))
    fabrica = sessionmaker(bind=motor)
    fin = datetime.now(UTC)
    fid = cx.execute(
        "insert into foto (alcance, inicio, fin, estado) values "
        "('nasdaq', %s, %s, 'completa') returning id", (fin, fin)).fetchone()[0]
    cx.execute(
        "insert into fundamentals_snapshot (ticker, captured_at, sector, industry, name, "
        "price, foto_id) values ('TSMX', %s, 'Technology', 'Semiconductors', "
        "'Taiwan Semiconductor Manufactur', 100, %s)", (fin, fid))
    cx.execute(
        "insert into universe_ticker (synced_at, source, ticker, name) values "
        "(%s, 'prueba-nombres-anon', 'TSMX', 'Taiwan Semiconductor Manufacturing')", (fin,))
    try:
        with fabrica() as db, db.begin():
            db.execute(text("set local role anon"))
            assert p._cargar_fundamentales(db, fid)["TSMX"]["nombre"] == (
                "Taiwan Semiconductor Manufacturing")
    finally:
        cx.execute("delete from universe_ticker where source = 'prueba-nombres-anon'")
        cx.execute("delete from fundamentals_snapshot where foto_id = %s", (fid,))
        cx.execute("delete from foto where id = %s", (fid,))
        cx.close()
        motor.dispose()


@pytestmark_db
def test_el_segundo_calculo_no_relee_las_filas_del_escaneo() -> None:
    psycopg = pytest.importorskip("psycopg")
    from sqlalchemy import create_engine, event
    from sqlalchemy.orm import sessionmaker

    cx = psycopg.connect(URL, autocommit=True)
    motor = create_engine(URL.replace("postgresql://", "postgresql+psycopg://", 1))
    fabrica = sessionmaker(bind=motor)
    fin = datetime.now(UTC)
    fid = cx.execute(
        "insert into foto (alcance, inicio, fin, estado) values "
        "('nasdaq', %s, %s, 'completa') returning id", (fin, fin)).fetchone()[0]
    metricas = ('{"returnOnEquity": 0.2, "debtToEquity": 10, "netIncomeToCommon": 1000, '
                '"textoLargo": "' + "x" * 500 + '"}')
    cx.execute(
        "insert into fundamentals_snapshot (ticker, captured_at, sector, industry, name, "
        "price, market_cap_usd, pe_trailing, high_52w, foto_id, metricas) values "
        "('ZEG1', %s, 'Technology', 'Software - Application', 'Empresa ZEG1', 100, 2000000000, "
        "10, 120, %s, %s)", (fin, fid, metricas))
    rid = cx.execute(
        "insert into scan_runs (scan_at, cadence, decide, foto_id) values "
        "(%s, 'jev/full', true, %s) returning id", (fin, fid)).fetchone()[0]
    cx.execute(
        "insert into scan_audit (scan_at, ticker, scan_run_id, decide, jev_fundamentals, "
        "jev_valuation, jev_financing, jev_catalyst) values (%s, 'ZEG1', %s, true, 600, 500, "
        "700, 400)", (fin, rid))
    lecturas: list[str] = []

    @event.listens_for(motor, "before_cursor_execute")
    def contar(conn, cursor, statement, parameters, context, executemany) -> None:  # noqa: ANN001
        if "v_pantallas_escaneadas" in statement or "v_pantallas_fundamentales" in statement:
            lecturas.append(statement)

    try:
        _limpiar_caches()
        with fabrica() as db:
            fondos = p._cargar_fundamentales(db, fid)
        assert set(fondos["ZEG1"]["metricas"]) <= CLAVES_METRICAS_ESPERADAS
        lecturas.clear()
        with fabrica() as db:
            primero = p.calcular_pantallas(db)
        assert lecturas
        lecturas.clear()
        p._CACHE.clear()
        with fabrica() as db:
            segundo = p.calcular_pantallas(db)
        assert primero["por_clave"] == segundo["por_clave"]
        # Solo puede salir la capitalización (una columna); las filas del escaneo, no.
        assert lecturas and all("market_cap_usd" in s for s in lecturas)
    finally:
        _limpiar_caches()
        cx.execute("delete from scan_audit where scan_run_id = %s", (rid,))
        cx.execute("delete from scan_runs where id = %s", (rid,))
        cx.execute("delete from fundamentals_snapshot where foto_id = %s", (fid,))
        cx.execute("delete from foto where id = %s", (fid,))
        cx.close()
        motor.dispose()
