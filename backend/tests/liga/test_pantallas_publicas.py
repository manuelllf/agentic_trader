"""Pantallas públicas: registro, reglas deterministas, snapshot y API de solo lectura."""

from __future__ import annotations

import os
from datetime import UTC, datetime
from decimal import Decimal

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.liga import rutas_publicas
from app.liga.db import db_anon
from app.liga.procesos import pantallas as p

PESOS = {"fundamentals": 0.25, "valuation": 0.25, "financing": 0.25, "catalyst": 0.25}


def _crudo(ticker: str, *, notes: tuple[int, int, int, int] = (600, 600, 600, 600),
           sector: str = "Technology", industria: str = "Software - Application",
           per: float | None = 20.0, cap: float | None = 1_000_000_000,
           price: float | None = 100.0, metricas: dict | None = None,
           scan_sector: str | None = None) -> tuple[dict, dict]:
    bosquejo = {
        "ticker": ticker, "sector": scan_sector if scan_sector is not None else sector,
        "jev_fundamentals": notes[0], "jev_valuation": notes[1],
        "jev_financing": notes[2], "jev_catalyst": notes[3],
        "jev_fundamentals_conf": 900, "jev_valuation_conf": 800,
        "jev_financing_conf": 700, "jev_catalyst_conf": 600,
    }
    fondo = {
        "nombre": f"Empresa {ticker}", "sector": sector, "industria": industria,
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
    assert subidas["filas_top"][0]["nueva"] is False
    assert [f["ticker"] for f in subidas["salidas"]] == ["BAJ", "SALE"]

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
               "per_mercado_mediana": 16.3, "per_vs_mercado_pct": -14.1,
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

    detalle = cliente.get("/liga/publico/pantallas/acciones-per-bajo-eeuu")
    assert detalle.status_code == 200
    cuerpo = detalle.json()
    assert cuerpo["pantalla"]["clave"] == "acciones-per-bajo-eeuu"
    snap_out = cuerpo["snapshot"]
    assert snap_out["scan_fecha"] == "2026-11-30"
    assert len(snap_out["filas"]) == 25
    assert snap_out["resumen"]["total_puntuadas"] == 100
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
    rid = cx.execute(
        "insert into scan_runs (scan_at, cadence, decide, foto_id) values "
        "(%s, 'jev/full', true, %s) returning id", (fin, fid)).fetchone()[0]
    for i, ticker in enumerate(tickers):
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
        assert "total_puntuadas" in resultado["por_clave"]["acciones-per-bajo-eeuu"]["resumen"]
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
