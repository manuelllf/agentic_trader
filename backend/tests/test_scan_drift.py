"""Alerta de entradas raras entre fotos (`issues`, sin bloquear el escaneo).

La fixture `fixtures/jev_entradas.json` sale de las fotos reales del 28-sep, 30-oct y
30-nov-2026 (174 empresas con `pegRatio` en las tres, más MTH, SIGI y LAD): dentro de la
muestra, `pegRatio` pasa de rho 0,974 (foto1 a foto2) a 0,125 (foto2 a foto3).
"""

from __future__ import annotations

import json
import os
from datetime import UTC, datetime
from pathlib import Path
from uuid import uuid4

import pytest
from sqlalchemy import create_engine, func, select, text
from sqlalchemy.engine import make_url
from sqlalchemy.orm import sessionmaker

from app import (
    models,  # noqa: F401  (registra las tablas)
    scan_drift,
    scan_service,
)
from app.db import Base
from app.models import Foto, FundamentalsSnapshot, ScanRun, ScanRunIssue
from app.scan_drift import alertas_entradas, comparar

_FIXTURE = json.loads(
    (Path(__file__).parent / "fixtures" / "jev_entradas.json").read_text(encoding="utf-8")
)


@pytest.fixture
def db():
    engine = create_engine("sqlite:///:memory:", connect_args={"check_same_thread": False})
    Base.metadata.create_all(engine)
    sesion = sessionmaker(bind=engine)()
    yield sesion
    sesion.close()
    engine.dispose()


def _foto(db, foto_id: int, datos: dict, *, con_titulares: bool) -> Foto:
    foto = Foto(id=foto_id, alcance="nasdaq", estado="completa",
                inicio=datetime(2026, 10, 30, tzinfo=UTC),
                fin=datetime(2026, 10, 30, 1, tzinfo=UTC))
    db.add(foto)
    db.flush()
    for ticker, campos in datos.items():
        metricas = {k: v for k, v in campos.items() if k not in {"forwardPE", "price"}}
        db.add(FundamentalsSnapshot(
            ticker=ticker, foto_id=foto_id, metricas=metricas,
            pe_forward=campos.get("forwardPE"),
            titulares=["titular"] if con_titulares else None))
    db.commit()
    return foto


def test_foto1_a_foto2_sin_alerta():
    assert comparar(_FIXTURE["foto1"], _FIXTURE["foto2"]) == []


def test_foto2_a_foto3_alerta_peg_ratio_con_antes_y_despues():
    alertas = comparar(_FIXTURE["foto2"], _FIXTURE["foto3"])
    del_peg = [a for a in alertas if "pegRatio" in a]
    assert len(del_peg) == 1
    assert "rho" in del_peg[0]
    assert "→" in del_peg[0]  # mediana (y cobertura) antes → después, en el mismo aviso


def test_temporada_normal_de_resultados_sin_alerta():
    antes = {t: dict(c) for t, c in _FIXTURE["foto2"].items()}
    tickers = sorted(antes)
    # Casi todos los trimestres cambian: el crecimiento se reordena del todo (no se vigila).
    crecimiento = sorted(antes[t]["earningsGrowth"] for t in tickers
                          if antes[t]["earningsGrowth"] is not None)
    despues = {}
    for i, t in enumerate(tickers):
        fila = dict(antes[t])
        if fila["earningsGrowth"] is not None:
            fila["earningsGrowth"] = crecimiento[-(i % len(crecimiento)) - 1]
        # Los precios se mueven y el resto apenas respira: nada que avisar.
        if fila["price"] is not None:
            fila["price"] = fila["price"] * (1.05 + (i % 7) * 0.01)
        if fila["pegRatio"] is not None:
            fila["pegRatio"] = fila["pegRatio"] * (1 + ((i % 5) - 2) * 0.01)
        despues[t] = fila
    assert comparar(antes, despues) == []


def test_titulares_casi_vacios_alertan_y_en_situacion_normal_no():
    datos = _FIXTURE["foto2"]
    todos = set(datos)
    casi_vacio = sorted(todos)[:3]
    alertas = comparar(datos, datos, con_titulares_antes=todos,
                       con_titulares_despues=casi_vacio)
    assert any("titulares" in a.lower() for a in alertas)
    # Si ya venía vacío, no se repite la alarma como si fuese nueva.
    assert comparar(datos, datos, con_titulares_antes=casi_vacio,
                    con_titulares_despues=casi_vacio) == []


def test_pocas_empresas_en_comun_no_producen_falsa_alerta():
    antes = {f"T{i:02d}": {"pegRatio": float(i)} for i in range(12)}
    despues = {f"T{i:02d}": {"pegRatio": float(11 - i)} for i in range(12)}
    assert comparar(antes, despues) == []


def test_primer_escaneo_sin_foto_previa_no_falla(db):
    foto = _foto(db, 1, _FIXTURE["foto1"], con_titulares=True)
    assert alertas_entradas(db, foto.id) == []
    assert alertas_entradas(db, 9999) == []


def test_wrapper_foto2_foto3_contra_la_base(db):
    _foto(db, 1, _FIXTURE["foto2"], con_titulares=True)
    foto3 = _foto(db, 2, _FIXTURE["foto3"], con_titulares=True)
    alertas = alertas_entradas(db, foto3.id)
    assert any("pegRatio" in a for a in alertas)


URL_PG = os.environ.get("SCAN_DRIFT_TEST_DATABASE_URL")


@pytest.mark.skipif(not URL_PG, reason="Sin Postgres desechable (SCAN_DRIFT_TEST_DATABASE_URL)")
def test_en_postgres_un_chequeo_roto_no_aborta_la_transaccion_del_escaneo(monkeypatch):
    """El fallo real (consulta que no existe) no debe dejar la sesión envenenada ni
    descartar el trabajo sin guardar del escaneo: savepoint, no rollback a lo bruto."""
    admin = create_engine(URL_PG, isolation_level="AUTOCOMMIT")
    nombre = f"drift_{uuid4().hex[:12]}"
    motor = None
    try:
        with admin.connect() as conn:
            conn.execute(text(f'CREATE DATABASE "{nombre}"'))
        motor = create_engine(make_url(URL_PG).set(database=nombre))
        Foto.__table__.create(motor)
        FundamentalsSnapshot.__table__.create(motor)
        sesion = sessionmaker(bind=motor)()
        _foto(sesion, 1, _FIXTURE["foto2"], con_titulares=True)
        _foto(sesion, 2, _FIXTURE["foto3"], con_titulares=True)
        # Trabajo del escaneo aún sin guardar, en la misma sesión.
        sesion.add(Foto(id=3, alcance="nasdaq", estado="capturando"))
        sesion.flush()

        def roto(db_, foto_id):
            db_.execute(text("select * from tabla_que_no_existe"))
            return []

        monkeypatch.setattr(scan_drift, "alertas_entradas", roto)
        issues: list[str] = []
        scan_service._anotar_alertas_entradas(sesion, 2, issues)
        assert issues == []
        # Sin aislamiento, esto explotaría con InFailedSqlTransaction (transacción abortada).
        assert sesion.scalar(select(func.count(Foto.id))) == 3
        sesion.commit()
        sesion.close()

        sesion2 = sessionmaker(bind=motor)()
        assert sesion2.scalar(select(func.count(Foto.id))) == 3
        monkeypatch.undo()  # el chequeo roto ya dio lo suyo; ahora el de verdad
        issues2: list[str] = []
        scan_service._anotar_alertas_entradas(sesion2, 2, issues2)
        assert any("pegRatio" in t for t in issues2)
        sesion2.close()
    finally:
        if motor is not None:
            motor.dispose()
        with admin.connect() as conn:
            conn.execute(text(f'DROP DATABASE IF EXISTS "{nombre}" WITH (FORCE)'))
        admin.dispose()


_ACTUALES = {"AAA": 1.0, "BBB": 2.0, "CCC": 3.0, "DDD": 4.0, "EEE": 5.0, "FFF": 6.0}
_ANTERIORES = {t: 7.0 - v for t, v in _ACTUALES.items()}


def _preparar_escaneo(monkeypatch):
    from test_escaneo_jev import DIMENSIONES, NOTAS, SIMBOLOS
    from test_escaneo_trazas import _FAKE_REPLY, FakeLLM, _stub_common

    _stub_common(monkeypatch, FakeLLM(_FAKE_REPLY), SIMBOLOS)

    from app.screener import fundamentals as fund_mod
    from app.screener.fundamentals import NameData

    def gather(t, db=None, hist=None, ttl_h=None, foto_id=None, **kw):
        datos = NameData(ticker=t, sector="Technology", industry="Software", price=100.0,
                         fundamentals_text="- P/E: 20", technical_text="RSI 55",
                         market_cap=5e9, news=["titular"], foto_id=foto_id,
                         fundamentales_crudos={"pegRatio": _ACTUALES[t]})
        if foto_id is not None and db is not None:
            with fund_mod._FOTO_LOCK:
                db.add(FundamentalsSnapshot(
                    ticker=t, sector="Technology", industry="Software", price=100.0,
                    foto_id=foto_id, metricas={"pegRatio": _ACTUALES[t]},
                    titulares=["titular"]))
                db.commit()
        return datos, None

    monkeypatch.setattr(fund_mod, "gather", gather)
    s = scan_service
    monkeypatch.setattr(s.settings, "scan_full_universe", True)
    monkeypatch.setattr(s.settings, "always_deep_tickers", [])
    monkeypatch.setattr(s.settings, "mid_layer", True)
    monkeypatch.setattr(s.settings, "jev_portfolio_n", 3)
    monkeypatch.setattr(s.settings, "jev_max_por_industria", 3)
    monkeypatch.setattr(s, "_prescore_llm",
                        lambda *a: s.JevProvider(api_key="fake", stage="prescore"))
    monkeypatch.setattr(s.deepseek_mod, "account_balance_usd", lambda *a: None)
    monkeypatch.setattr(s.universe_mod, "tickers_elegibles", lambda db: list(SIMBOLOS))
    from app.agents.scorer import PrescoreResult

    monkeypatch.setattr(
        s.scorer_mod, "prescore_one",
        lambda llm, d, *a, **kw: PrescoreResult(
            ticker=d.ticker, score=NOTAS[d.ticker], confidence=0.9, dimensiones=DIMENSIONES))
    return s


def _foto_previa(db):
    from datetime import timedelta

    hace_dos_dias = datetime.now(UTC) - timedelta(days=2)
    foto = Foto(alcance="nasdaq", estado="completa", inicio=hace_dos_dias,
                fin=hace_dos_dias + timedelta(hours=1))
    db.add(foto)
    db.flush()
    for ticker, peg in _ANTERIORES.items():
        db.add(FundamentalsSnapshot(ticker=ticker, foto_id=foto.id,
                                    metricas={"pegRatio": peg}, titulares=["titular"]))
    db.commit()
    return foto


@pytest.fixture
def db_archivo(tmp_path):
    # La captura corre en hilos con la misma sesión: SQLite en memoria daría a cada
    # conexión su propia base vacía (sin las tablas), así que el arnés usa un fichero.
    engine = create_engine(f"sqlite:///{tmp_path}/escaneo.db",
                           connect_args={"check_same_thread": False})
    Base.metadata.create_all(engine)
    sesion = sessionmaker(bind=engine)()
    yield sesion
    sesion.close()
    engine.dispose()


def test_el_cableado_deja_el_aviso_en_issues(db_archivo, monkeypatch):
    db = db_archivo
    s = _preparar_escaneo(monkeypatch)
    _foto_previa(db)
    monkeypatch.setattr(scan_drift, "_MIN_PARES", 3)  # el arnés usa 6 empresas, no 100
    result = s.run_scan_and_store(db, decide=True, solo_jev=True)
    assert result["prescored"] == 6
    run = db.query(ScanRun).one()
    textos = [i.texto for i in db.query(ScanRunIssue)
              .filter_by(scan_run_id=run.id).order_by(ScanRunIssue.posicion).all()]
    assert any("pegRatio" in t for t in textos)


def test_un_chequeo_roto_deja_el_escaneo_completo_y_guardado(db_archivo, monkeypatch):
    db = db_archivo
    s = _preparar_escaneo(monkeypatch)
    _foto_previa(db)
    monkeypatch.setattr(scan_drift, "_MIN_PARES", 3)

    def roto(db_, foto_id):
        db_.execute(text("select * from tabla_que_no_existe"))
        return []

    monkeypatch.setattr(scan_drift, "alertas_entradas", roto)
    result = s.run_scan_and_store(db, decide=True, solo_jev=True)
    assert result["prescored"] == 6
    run = db.query(ScanRun).one()
    assert db.query(ScanRunIssue).filter_by(scan_run_id=run.id).count() == 0
