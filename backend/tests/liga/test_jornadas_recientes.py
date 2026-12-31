"""Las últimas jornadas cerradas para la tarjeta: una consulta, signos en orden de tabla."""

from __future__ import annotations

import os
from datetime import UTC, date, datetime

import pytest

pytest.importorskip("psycopg")

from sqlalchemy import create_engine, text
from sqlalchemy.orm import Session

from app.liga import db as liga_db
from app.liga import rutas_publicas as rp
from app.liga.rutas_publicas import jornadas_recientes

URL = os.environ.get("LIGA_TEST_DATABASE_URL")
pytestmark = pytest.mark.skipif(not URL, reason="Sin BD de pruebas (LIGA_TEST_DATABASE_URL)")
TEMPORADA = 9001


@pytest.fixture
def mundo(monkeypatch):
    engine = create_engine(URL.replace("postgresql://", "postgresql+psycopg://", 1))
    conn = engine.connect()
    trans = conn.begin()

    def fabrica():
        conn.execute(text("set local role none"))
        return Session(bind=conn, join_transaction_mode="create_savepoint", autoflush=False,
                       expire_on_commit=False)

    monkeypatch.setattr(liga_db, "SessionLocal", fabrica)
    try:
        yield fabrica
    finally:
        trans.rollback()
        conn.close()
        engine.dispose()


def _estrategia(db: Session, nombre: str, casa: str) -> str:
    return str(db.execute(text("""
        insert into liga.estrategias (nombre, forma, dibujo, color1, color2, tipo, casa_clave)
        values (:n, 'escudo', 'liso', '#111111', '#222222', 'casa', :c) returning id
    """), {"n": nombre, "c": casa}).scalar_one())


def _jornada(db: Session, id_: int, numero: int, estado: str, sp: float) -> None:
    db.execute(text("""
        insert into liga.jornadas (id, temporada_id, numero, dia_base, dia_inicio, dia_fin,
                                   cierre_inscripcion, estado, sp_rentabilidad)
        overriding system value
        values (:i, :t, :n, :b, :d, :f, :c, :e, :sp)
    """), {"i": id_, "t": TEMPORADA, "n": numero, "b": date(2026, 1, 4),
           "d": date(2026, 1, 5), "f": date(2026, 1, 9),
           "c": datetime(2026, 1, 4, tzinfo=UTC), "e": estado, "sp": sp})


def _inscripcion(db: Session, jornada: int, estrategia: str, rentabilidad: float | None,
                 puntos: int | None) -> None:
    ins = db.execute(text("""
        insert into liga.inscripciones (jornada_id, estrategia_id) values (:j, :e) returning id
    """), {"j": jornada, "e": estrategia}).scalar_one()
    if rentabilidad is not None:
        db.execute(text("""
            insert into liga.resultados (inscripcion_id, rentabilidad, puntos) values (:i, :r, :p)
        """), {"i": ins, "r": rentabilidad, "p": puntos})


def test_signos_en_orden_de_tabla_solo_de_jornadas_cerradas(mundo) -> None:
    with mundo() as db:
        db.execute(text("""
            insert into liga.temporadas (id, nombre, n_jornadas, cuenta, estado)
            overriding system value
            values (:t, 'Prueba', 52, false, 'en_juego')
        """), {"t": TEMPORADA})
        a = _estrategia(db, "A", "alpha")
        b = _estrategia(db, "B", "omega")
        c = _estrategia(db, "C", "lambda")
        _jornada(db, 9101, 1, "cerrada", 1.0)
        _jornada(db, 9102, 2, "cerrada", 2.0)
        _jornada(db, 9103, 3, "formada", 2.5)
        _inscripcion(db, 9101, a, 3.0, 3)  # gana al S&P, primera en la tabla
        _inscripcion(db, 9101, b, 0.5, 0)  # pierde
        _inscripcion(db, 9101, c, 1.0, 1)  # empata
        _inscripcion(db, 9102, a, 1.5, 1)
        _inscripcion(db, 9103, a, 9.0, 3)  # en juego: no aparece
        salida = jornadas_recientes(cuantas=10, db=db)
    numeros = [j.numero for j in salida.jornadas]
    assert numeros == [1, 2]
    primera = salida.jornadas[0]
    assert primera.signos == ["+", "0", "-"]
    assert (primera.ganan, primera.total) == (1, 3)
    assert salida.jornadas[1].signos == ["-"]
    assert salida.jornadas[1].ganan == 0
    assert [j.sp for j in salida.jornadas] == [1.0, 2.0]


def test_tras_cerrar_la_temporada_la_tarjeta_sigue_con_la_anterior(mundo) -> None:
    # Estado real del 31-dic-2026: la pretemporada cerrada y la temporada 1 programada.
    rp.olvidar_todo()
    try:
        with mundo() as db:
            db.execute(text("""
                insert into liga.temporadas (id, nombre, n_jornadas, cuenta, estado)
                overriding system value values (9001, 'Pretemporada', 10, false, 'cerrada')
            """))
            db.execute(text("""
                insert into liga.temporadas (id, nombre, n_jornadas, cuenta, estado)
                overriding system value values (9002, 'Temporada 1', 52, true, 'programada')
            """))
            a = _estrategia(db, "A", "alpha")
            for numero in (9, 10):
                db.execute(text("""
                    insert into liga.jornadas (id, temporada_id, numero, dia_base, dia_inicio,
                                               dia_fin, cierre_inscripcion, estado, sp_rentabilidad)
                    overriding system value
                    values (:i, 9001, :n, :b, :d, :f, :c, 'cerrada', 1.0)
                """), {"i": 9200 + numero, "n": numero, "b": date(2026, 12, 24),
                       "d": date(2026, 12, 28), "f": date(2026, 12, 31),
                       "c": datetime(2026, 12, 24, tzinfo=UTC)})
                _inscripcion(db, 9200 + numero, a, 2.0, 3)
            db.execute(text("""
                insert into liga.jornadas (id, temporada_id, numero, dia_base, dia_inicio, dia_fin,
                                           cierre_inscripcion, estado, sp_rentabilidad)
                overriding system value
                values (9301, 9002, 1, :b, :d, :f, :c, 'programada', null)
            """), {"b": date(2026, 12, 31), "d": date(2027, 1, 4), "f": date(2027, 1, 8),
                    "c": datetime(2026, 12, 31, tzinfo=UTC)})
            salida = jornadas_recientes(cuantas=10, db=db)
        assert [j.numero for j in salida.jornadas] == [9, 10]
        assert salida.jornadas[0].signos == ["+"]
    finally:
        rp.olvidar_todo()


@pytest.mark.parametrize("cuenta", [False, True])
def test_la_clasificacion_de_una_temporada_cerrada_no_se_vacia(mundo, cuenta) -> None:
    # La pretemporada no cuenta para el premio, pero su tabla final se sigue enseñando.
    with mundo() as db:
        db.execute(text("""
            insert into liga.temporadas (id, nombre, n_jornadas, cuenta, estado)
            overriding system value values (:t, 'Prueba', 2, :c, 'cerrada')
        """), {"t": TEMPORADA, "c": cuenta})
        a, b = _estrategia(db, "A", "alpha"), _estrategia(db, "B", "omega")
        db.execute(text("update liga.estrategias set estado = 'apuntada' "
                        "where id::text = any(:ids)"), {"ids": [a, b]})
        _jornada(db, 9101, 1, "cerrada", 1.0)
        _inscripcion(db, 9101, a, 0.5, 0)
        _inscripcion(db, 9101, b, 3.0, 3)
        temporada = rp.TemporadaOut(id=TEMPORADA, nombre="Prueba", cuenta=cuenta,
                                    estado="cerrada", n_jornadas=2)
        db.execute(text("set local role anon"))
        datos = rp._canonica_cerrada(db, temporada)
    assert [(f.nombre, f.jornadas, float(f.dif_sp)) for f in datos.filas] == [
        ("B", 1, 2.0), ("A", 1, -0.5)]
    assert float(datos.sp_temporada) == 1.0
