"""`historial_desde` oculta las jornadas anteriores sin borrar filas de `liga.resultados`."""

from __future__ import annotations

import os
import uuid
from datetime import date

import pytest
from sqlalchemy import create_engine, text
from sqlalchemy.orm import sessionmaker

from app.liga import comparativa

URL = os.environ.get("LIGA_TEST_DATABASE_URL", "")
pytestmark = pytest.mark.skipif(not URL, reason="Sin BD de pruebas (LIGA_TEST_DATABASE_URL)")


def _engine():
    u = ("postgresql+psycopg://" + URL.removeprefix("postgresql://")
         if URL.startswith("postgresql://") else URL)
    return create_engine(u, pool_pre_ping=True)


def test_historial_desde_filtra_clasificacion_y_comparativa() -> None:
    eng = _engine()
    fabrica = sessionmaker(bind=eng)
    with fabrica() as db:
        temp = db.execute(text(
            "insert into liga.temporadas (nombre, n_jornadas, cuenta) "
            "values ('HistDesde', 12, true) returning id"
        )).scalar_one()
        j1 = db.execute(text(
            "insert into liga.jornadas (temporada_id, numero, dia_base, dia_inicio, dia_fin, "
            "cierre_inscripcion, estado, sp_rentabilidad) "
            "values (:t, 1, '2031-11-27', '2031-11-30', '2031-12-04', '2031-11-27', "
            "'cerrada', 1.0) returning id"
        ), {"t": temp}).scalar_one()
        j2 = db.execute(text(
            "insert into liga.jornadas (temporada_id, numero, dia_base, dia_inicio, dia_fin, "
            "cierre_inscripcion, estado, sp_rentabilidad) "
            "values (:t, 2, '2031-12-04', '2031-12-07', '2031-12-11', '2031-12-04', "
            "'cerrada', 0.5) returning id"
        ), {"t": temp}).scalar_one()
        eid = db.execute(text(
            "select id from liga.estrategias where casa_clave = 'alpha'"
        )).scalar()
        if eid is None:
            eid = uuid.uuid4()
            db.execute(text(
                "insert into liga.estrategias (id, tipo, casa_clave, nombre, forma, dibujo, "
                "color1, color2, iniciales, visibilidad, estado, historial_desde) "
                "values (:e, 'casa', 'alpha', 'Alpha', 'escudo', 'liso', '#000000', '#ffffff', "
                "'AL', 'privada', 'jugando', :d)"
            ), {"e": eid, "d": date(2031, 12, 4)})
        else:
            db.execute(text(
                "update liga.estrategias set historial_desde = :d where id = :e"
            ), {"e": eid, "d": date(2031, 12, 4)})
        i1 = db.execute(text(
            "insert into liga.inscripciones (jornada_id, estrategia_id, estado) "
            "values (:j, :e, 'cerrada') returning id"
        ), {"j": j1, "e": eid}).scalar_one()
        i2 = db.execute(text(
            "insert into liga.inscripciones (jornada_id, estrategia_id, estado) "
            "values (:j, :e, 'cerrada') returning id"
        ), {"j": j2, "e": eid}).scalar_one()
        db.execute(text(
            "insert into liga.resultados (inscripcion_id, rentabilidad, puntos) values (:i, 5.0, 3)"
        ), {"i": i1})
        db.execute(text(
            "insert into liga.resultados (inscripcion_id, rentabilidad, puntos) "
            "values (:i, -2.0, 0)"
        ), {"i": i2})

        clas = db.execute(text(
            "select puntos, jornadas, ganadas, perdidas from liga.v_clasificacion "
            "where estrategia_id = :e and temporada_id = :t"
        ), {"e": eid, "t": temp}).one()
        assert (clas.puntos, clas.jornadas, clas.ganadas, clas.perdidas) == (0, 1, 0, 1)

        periodos = comparativa.periodos_cerrados(db, [str(eid)])[str(eid)]
        assert [p["numero"] for p in periodos if p["temporada_id"] == temp] == [2]
        db.rollback()
