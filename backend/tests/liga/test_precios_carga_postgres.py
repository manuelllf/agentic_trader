"""Cargador global en Postgres real: COPY, trigger de auditoria, ritmo y EXPLAIN con 7M filas."""

from __future__ import annotations

import os
import time
from datetime import date

import pytest

URL = os.environ.get("LIGA_TEST_DATABASE_URL", "")
pytestmark = pytest.mark.skipif(not URL, reason="sin Postgres de prueba")

from sqlalchemy import create_engine, text  # noqa: E402
from sqlalchemy.orm import sessionmaker  # noqa: E402

from app import precios  # noqa: E402
from app.liga import precios_carga as pc  # noqa: E402


@pytest.fixture(scope="module")
def motor():  # noqa: ANN201
    engine = create_engine(URL.replace("postgresql://", "postgresql+psycopg://", 1))
    yield engine
    engine.dispose()


@pytest.fixture(scope="module")
def fabrica(motor):  # noqa: ANN001, ANN202
    return sessionmaker(bind=motor)


@pytest.fixture(autouse=True)
def _limpia(motor):  # noqa: ANN001, ANN202
    yield
    with motor.begin() as cx:
        cx.execute(text("delete from precio_cierre where fuente = 'prueba_carga_e'"))


def test_copy_no_sobreescribe_y_dispara_auditoria(fabrica) -> None:  # noqa: ANN001
    db = fabrica()
    try:
        db.execute(text(
            "insert into precio_cierre (ticker, dia, cierre, dividendo, split, fuente) "
            "values ('AAA', '2026-12-17', 100, 1, 1, 'prueba_carga_e')"))
        db.commit()
        lote = {"AAA": [precios.Cierre(date(2026, 12, 17), 999.0, dividendo=9.0),
                        precios.Cierre(date(2026, 12, 18), 101.0)]}
        por_dia = {"AAA": {date(2026, 12, 17): precios.Cierre(date(2026, 12, 17), 100.0, 1.0)}}
        pc._escribir_lote(db, lote, por_dia, date(2026, 12, 18), False)
        filas = db.execute(text(
            "select dia, cierre, dividendo, created_at is not null as creada "
            "from precio_cierre where ticker = 'AAA' order by dia")).all()
    finally:
        db.close()
    assert [(str(f.dia), float(f.cierre), float(f.dividendo), f.creada) for f in filas] == [
        ("2026-12-17", 100.0, 1.0, True), ("2026-12-18", 101.0, 0.0, True)]


def test_ritmo_de_escritura(fabrica) -> None:  # noqa: ANN001
    dias = []
    dia = date(2021, 12, 20)
    while len(dias) < 1000:
        if dia.weekday() < 5:
            dias.append(dia)
        dia = __import__("datetime").timedelta(days=1) + dia
    lote = {f"T{i:03d}": [precios.Cierre(d, 100.0) for d in dias] for i in range(200)}
    db = fabrica()
    try:
        inicio = time.monotonic()
        pc._escribir_lote(db, lote, {}, dias[-1], False)
        ritmo = 200_000 / (time.monotonic() - inicio)
    finally:
        db.close()
    print(f"ritmo COPY: {ritmo:,.0f} filas/s")
    assert ritmo > 1000


def _explicar(motor, sql: str, params: dict) -> str:  # noqa: ANN001, ANN202
    with motor.connect() as cx:
        return "\n".join(str(f[0]) for f in cx.execute(text(f"explain {sql}"), params))


def test_extracto_sobre_7_millones_usa_indice(fabrica, motor) -> None:  # noqa: ANN001
    with motor.begin() as cx:
        cx.execute(text(
            "insert into precio_cierre (ticker, dia, cierre, dividendo, split, fuente) "
            "select 'T' || lpad(g::text, 5, '0'), d::date, 100, 0, 1, 'prueba_carga_e' "
            "from generate_series(1, 5700) g "
            "cross join generate_series(date '2021-12-20', date '2026-12-18', interval '1 day') d "
            "where extract(isodow from d) < 6"))
        total = cx.execute(text(
            "select count(*) from precio_cierre where fuente = 'prueba_carga_e'")).scalar()
        cx.execute(text("analyze precio_cierre"))
    assert total >= 7_000_000
    consultas = [
        ("select ticker, dia, cierre, dividendo, split, fuente from precio_cierre "
         "where ticker in ('T00001', 'T00002') and dia >= '2026-01-01' and dia <= '2026-12-18' "
         "order by ticker, dia", {}),
        ("select ticker, min(dia) as primero, max(dia) as ultimo from precio_cierre "
         "where ticker in ('T00001', 'T00002') group by ticker", {}),
        ("select ticker from precio_cierre where dia = '2026-12-18' "
         "and ticker = any(array['T00001', 'T00002'])", {}),
        ("select max(dia) from precio_cierre where ticker = 'T00001' "
         "and dia between '2021-12-20' and '2026-12-18'", {}),
        ("select ticker, dia, split from precio_cierre where ticker in ('T00001', 'T00002') "
         "and dia >= '2021-12-18'", {}),
        ("select count(distinct ticker) from precio_cierre where dia = '2026-12-18' "
         "and ticker in ('T00001', 'T00002')", {}),
    ]
    for sql, params in consultas:
        plan = _explicar(motor, sql, params)
        assert "Seq Scan" not in plan, plan
        assert "Index" in plan, plan
    with motor.connect() as cx:
        disparadores = [str(f[0]) for f in cx.execute(text(
            "select tgname from pg_trigger where tgrelid = 'precio_cierre'::regclass "
            "and not tgisinternal order by tgname"))]
    assert disparadores == ["tocar_auditoria"]


def _esperada():
    from app.liga.hoja_empresa import _ultima_sesion_cerrada
    return _ultima_sesion_cerrada()


def test_candado_muerto_al_salir_y_mantener_despues(fabrica, monkeypatch) -> None:  # noqa: ANN001
    """4-1: tras cargar no queda ningun candado advisory vivo y mantener puede correr."""

    from app import precios as _precios

    def falso(tickers, desde, hilos=None):  # noqa: ANN001, ANN202
        db = fabrica()
        db.close()
        return {t: [_precios.Cierre(_esperada(), 100.0)] for t in tickers}

    monkeypatch.setattr(_precios, "descargar", falso)
    tickers = [f"R8T{i:03d}" for i in range(120)]
    pc.cargar(fabrica, tickers=tickers, tanda=40, hoy=_esperada(), dormir=lambda s: None)
    db = fabrica()
    try:
        vivos = db.execute(text(
            "select count(*) from pg_locks where locktype = 'advisory' and granted")).scalar()
    finally:
        db.close()
    assert vivos == 0
    resultado = pc.mantener(fabrica, dormir=lambda s: None)
    assert resultado["tickers"] >= 0


def test_excepcion_a_media_tanda_no_confirma_nada(fabrica, monkeypatch) -> None:  # noqa: ANN001
    """4-1: si la escritura revienta antes del commit, la tanda entera se deshace."""
    import pytest as _pytest

    from app import precios as _precios

    original = _precios.guardar_lote

    def revienta(db, filas):  # noqa: ANN001, ANN202
        original(db, filas)
        raise RuntimeError("corte a mitad")

    monkeypatch.setattr(_precios, "guardar_lote", revienta)
    monkeypatch.setattr(_precios, "descargar", lambda tickers, desde, hilos=None: {
        t: [_precios.Cierre(_esperada(), 100.0)] for t in tickers})
    tickers = [f"R8X{i:03d}" for i in range(60)]
    with _pytest.raises(RuntimeError):
        pc.cargar(fabrica, tickers=tickers, tanda=50, hoy=_esperada(), dormir=lambda s: None)
    db = fabrica()
    try:
        n = db.execute(text(
            "select count(*) from precio_cierre where ticker like 'R8X%'")).scalar()
    finally:
        db.close()
    assert n == 0


def test_completos_y_memoria_en_pg(fabrica, monkeypatch) -> None:  # noqa: ANN001
    """R2-1/2 en Postgres real: el registro de completos se guarda con las filas y
    el mantenimiento no recuerda al ticker que fallo una noche."""
    from app import precios as _precios

    def filas(tickers, desde, hilos=None):  # noqa: ANN001, ANN202
        return {t: [_precios.Cierre(_esperada(), 100.0)] for t in tickers}

    monkeypatch.setattr(_precios, "descargar", filas)
    pc.cargar(fabrica, tickers=["R2C001"], hoy=_esperada(), dormir=lambda s: None)
    db = fabrica()
    try:
        completos = db.execute(text(
            "select valor from liga.ajustes where clave = 'precios.completos'")).scalar()
        assert completos["tickers"]["R2C001"]
    finally:
        db.close()
    llamadas = []
    monkeypatch.setattr(_precios, "descargar",
                        lambda ts, desde, hilos=None: llamadas.append(list(ts)) or {})
    informe = pc.cargar(fabrica, tickers=["R2C001"], hoy=_esperada(), dormir=lambda s: None)
    assert informe.ya_cargados == 1
    assert llamadas == []
    resultado = pc.mantener(fabrica, dormir=lambda s: None)
    assert resultado["parados"] == 0
    db = fabrica()
    try:
        sin_datos = db.execute(text(
            "select valor from liga.ajustes where clave = 'precios.sin_datos'")).scalar()
        assert not (sin_datos or {}).get("tickers", {}).get("R2C001")
    finally:
        db.close()
