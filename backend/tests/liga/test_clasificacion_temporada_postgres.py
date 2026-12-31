"""La clasificación de una temporada solo compone rondas de esa temporada."""

from __future__ import annotations

import os
import uuid
from datetime import date
from decimal import Decimal

import pytest
from sqlalchemy import create_engine, text
from sqlalchemy.orm import sessionmaker

from app.liga import comparativa
from app.liga import rutas_publicas as rp

URL = os.environ.get("LIGA_TEST_DATABASE_URL", "")
pytestmark = pytest.mark.skipif(not URL, reason="Sin BD de pruebas (LIGA_TEST_DATABASE_URL)")


def _engine():
    u = ("postgresql+psycopg://" + URL.removeprefix("postgresql://")
         if URL.startswith("postgresql://") else URL)
    return create_engine(u, pool_pre_ping=True)


def _temporada(db, nombre, cuenta):
    return db.execute(text(
        "insert into liga.temporadas (nombre, n_jornadas, cuenta) "
        "values (:n, 12, :c) returning id"
    ), {"n": nombre, "c": cuenta}).scalar_one()


def _jornada(db, temporada, numero, base, inicio, fin, estado, sp):
    return db.execute(text(
        "insert into liga.jornadas (temporada_id, numero, dia_base, dia_inicio, dia_fin, "
        "cierre_inscripcion, estado, sp_rentabilidad) "
        f"values (:t, {numero}, '{base}', '{inicio}', '{fin}', '{base}', '{estado}', {sp}) "
        "returning id"
    ), {"t": temporada}).scalar_one()


def _estrategia(db, nombre, clave):
    eid = uuid.uuid4()
    db.execute(text(
        "insert into liga.estrategias (id, tipo, casa_clave, nombre, forma, dibujo, color1, "
        "color2, iniciales, visibilidad, estado) "
        "values (:e, 'casa', :k, :n, 'circulo', 'liso', '#000000', '#ffffff', 'XX', "
        "'privada', 'jugando')"
    ), {"e": eid, "k": clave, "n": nombre})
    return str(eid)


def _resultado(db, jornada, estrategia, estado, rent):
    iid = db.execute(text(
        "insert into liga.inscripciones (jornada_id, estrategia_id, estado) "
        f"values (:j, cast(:e as uuid), '{estado}') returning id"
    ), {"j": jornada, "e": estrategia}).scalar_one()
    if estado == "cerrada":
        db.execute(text(
            "insert into liga.resultados (inscripcion_id, rentabilidad, puntos) "
            "values (:i, :r, 3)"
        ), {"i": iid, "r": rent})
    return iid


def test_clasificacion_cerrada_y_viva_solo_cuentan_su_temporada() -> None:
    eng = _engine()
    fabrica = sessionmaker(bind=eng)
    with fabrica() as db:
        try:
            t1 = _temporada(db, "PreTempoClasif", False)
            t2 = _temporada(db, "TempoDosClasif", True)
            j1 = _jornada(db, t1, 1, "2032-01-02", "2032-01-05", "2032-01-09", "cerrada", "1.0")
            j2 = _jornada(db, t2, 1, "2032-01-09", "2032-01-12", "2032-01-16", "cerrada", "2.0")
            j3 = _jornada(db, t2, 2, "2032-01-16", "2032-01-19", "2032-01-23", "formada", "null")
            a = _estrategia(db, "Clasif A", "alpha")
            b = _estrategia(db, "Clasif B", "omega")
            _resultado(db, j1, a, "cerrada", "5.0345")
            _resultado(db, j1, b, "cerrada", "-45.4122")
            _resultado(db, j2, a, "cerrada", "10")
            _resultado(db, j2, b, "cerrada", "20")
            ia = _resultado(db, j3, a, "formada", None)
            ib = _resultado(db, j3, b, "formada", None)

            temp1 = rp.TemporadaOut(id=t1, nombre="PreTempoClasif", cuenta=False,
                                    estado="cerrada", n_jornadas=12)
            datos1 = rp._canonica_cerrada(db, temp1)
            assert [f.nombre for f in datos1.filas] == ["Clasif A", "Clasif B"]
            fa, fb = datos1.filas
            assert fa.jornadas == 1 and fa.dif_sp == Decimal("4.0345")
            assert fa.acumulado["rentabilidad"] == Decimal("5.0345")
            assert fa.acumulado["sp500"] == Decimal("1.0000")
            assert fa.serie == (Decimal(0), Decimal("5.0345"))
            assert fb.acumulado["rentabilidad"] == Decimal("-45.4122")
            assert datos1.sp_temporada == Decimal("1.0000")

            temp2 = rp.TemporadaOut(id=t2, nombre="TempoDosClasif", cuenta=True,
                                    estado="en_juego", n_jornadas=12)
            datos2 = rp._canonica_cerrada(db, temp2)
            assert [f.nombre for f in datos2.filas] == ["Clasif B", "Clasif A"]
            fb2, fa2 = datos2.filas
            assert fb2.jornadas == 1 and fb2.dif_sp == Decimal("18.0000")
            assert fb2.acumulado["rentabilidad"] == Decimal("20.0000")
            assert fb2.acumulado["sp500"] == Decimal("2.0000")
            assert fa2.acumulado["rentabilidad"] == Decimal("10.0000")
            assert datos2.sp_temporada == Decimal("2.0000")

            # Sin temporada sigue el historial completo (ficha, Mías, detalle MCP).
            completo = comparativa.retornos_acumulados(db, [a])[a]
            assert completo["rentabilidad"] == Decimal("15.5380")
            por_t1 = comparativa.retornos_acumulados(db, [a], temporada_id=t1)[a]
            assert por_t1["rentabilidad"] == Decimal("5.0345")

            jornada3 = db.execute(text(
                "select id, numero, dia_base from liga.jornadas where id = :j"
            ), {"j": j3}).one()
            vivo = {"dia": date(2032, 1, 16), "sp": Decimal("0"), "por_inscripcion": {
                ia: {"rentabilidad": Decimal("0")}, ib: {"rentabilidad": Decimal("0")}}}
            datos_viva = rp._canonica_viva(db, temp2, jornada3, vivo)
            assert [f.nombre for f in datos_viva.filas] == ["Clasif B", "Clasif A"]
            vb, va = datos_viva.filas
            assert va.jornadas == 2 and va.dif_sp == Decimal("8.0000")
            assert va.acumulado["rentabilidad"] == Decimal("10.0000")
            assert va.acumulado["periodos"] == 2
            assert va.serie == (Decimal(0), Decimal("10.0000"), Decimal("10.0000"))
            assert vb.acumulado["rentabilidad"] == Decimal("20.0000")
            assert datos_viva.jornada_provisional == 2
            assert datos_viva.sp_temporada == Decimal("2.0000")
        finally:
            db.rollback()
