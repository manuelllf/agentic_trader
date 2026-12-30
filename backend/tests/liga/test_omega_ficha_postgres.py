"""La ficha de Omega lee operaciones y cierres de una vez, con el mismo resultado que día a día."""

from __future__ import annotations

import os
from datetime import UTC, date, datetime
from decimal import Decimal

import pytest

from app.liga.motor.calendario import dias_de_bolsa
from app.liga.procesos import comun, omega

URL = os.environ.get("LIGA_TEST_DATABASE_URL")
pytestmark = pytest.mark.skipif(not URL, reason="sin LIGA_TEST_DATABASE_URL")

J1, J2 = (date(2026, 10, 1), date(2026, 10, 30)), (date(2026, 10, 30), date(2026, 11, 30))


@pytest.fixture
def temporada(monkeypatch):
    pytest.importorskip("psycopg")
    from sqlalchemy import create_engine, text
    from sqlalchemy.orm import sessionmaker

    motor = create_engine(URL.replace("postgresql://", "postgresql+psycopg://", 1))
    conexion = motor.connect()
    transaccion = conexion.begin()
    db = sessionmaker(bind=conexion, join_transaction_mode="create_savepoint")()
    try:
        db.execute(text("set session_replication_role = replica"))
        tid = db.execute(text(
            "insert into liga.temporadas (nombre, n_jornadas, cuenta, estado) "
            "values ('Omega', 12, true, 'en_juego') returning id")).scalar_one()
        eid = db.execute(text(
            "insert into liga.estrategias (nombre, tipo, dueno_id, estado, forma, dibujo, "
            "color1, color2) values ('Omega prueba', 'usuario', gen_random_uuid(), 'jugando', "
            "'escudo', 'liso', '#0B6E68', '#FFFFFF') returning id::text")).scalar_one()
        ids = []
        for n, (base, fin) in enumerate((J1, J2), 1):
            jid = db.execute(text(
                "insert into liga.jornadas (temporada_id, numero, dia_base, dia_inicio, dia_fin, "
                "cierre_inscripcion, estado, sp_rentabilidad) "
                "values (:t, :n, :b, cast(:b as date) + 1, :f, :c, 'cerrada', 1.0) returning id"),
                {"t": tid, "n": n, "b": base, "f": fin, "c": datetime.now(UTC)}).scalar_one()
            db.execute(text("insert into liga.inscripciones (jornada_id, estrategia_id, estado) "
                            "values (:j, :e, 'cerrada')"), {"j": jid, "e": eid})
            ids.append(jid)
        # Una que pasa de jornada, una cerrada dentro y una que nace en la segunda.
        for j, n, t, ed, ep, sd, sp in (
                (ids[0], 1, "ZZA", date(2026, 10, 5), 104, None, None),
                (ids[0], 2, "ZZB", date(2026, 10, 6), 105, date(2026, 10, 20), 119),
                (ids[1], 2, "ZZC", date(2026, 11, 3), 133, None, None)):
            db.execute(text(
                "insert into liga.omega_operaciones (jornada_id, numero, ticker, entrada_dia, "
                "entrada_precio, salida_dia, salida_precio, motivo) values "
                "(:j, :n, :t, :ed, :ep, :sd, :sp, :m)"),
                {"j": j, "n": n, "t": t, "ed": ed, "ep": ep, "sd": sd, "sp": sp,
                 "m": "objetivo" if sd else None})
        dias = dias_de_bolsa(J1[0], J2[1])
        for t in ("SPY", "ZZA", "ZZB", "ZZC"):
            db.execute(text("delete from precio_cierre where ticker = :t"), {"t": t})
            for i, d in enumerate(dias):
                db.execute(text(
                    "insert into precio_cierre (ticker, dia, cierre, dividendo, split, fuente) "
                    "values (:t, :d, :c, :v, 1, 'prueba')"),
                    {"t": t, "d": d, "c": 100 + i, "v": 1 if i == 15 else 0})
        db.commit()
        monkeypatch.setattr(comun, "fabrica_sistema", lambda: sessionmaker(
            bind=conexion, join_transaction_mode="create_savepoint")())
        yield db, conexion, eid, ids
    finally:
        db.close()
        transaccion.rollback()
        conexion.close()
        motor.dispose()


def test_la_ficha_de_omega_no_consulta_por_dia_y_da_lo_mismo(temporada) -> None:
    from sqlalchemy import event

    from app.liga.models import Jornada

    db, conexion, eid, ids = temporada
    sentencias: list[str] = []

    def contar(_c, _cur, sql, *_):  # noqa: ANN001, ANN002, ANN202
        if sql.lstrip().lower().startswith("select"):
            sentencias.append(sql)

    event.listen(conexion, "before_cursor_execute", contar)
    cartera, salida = omega.datos_ficha(eid, solo_cerradas=True)
    event.remove(conexion, "before_cursor_execute", contar)
    assert len(sentencias) <= 5
    assert [(c["ticker"], c["salida_dia"]) for c in cartera] == [("ZZA", None), ("ZZC", None)]

    # La referencia es la función que usa el cierre oficial, día a día.
    factor = Decimal(1)
    for jid in ids:
        j = db.get(Jornada, jid)
        r, sin = omega.rentabilidad(db, j, j.dia_fin)
        assert sin == []
        factor *= 1 + r / 100
    assert float(salida["serie"][-1]["estrategia"]) == pytest.approx(
        float((factor - 1) * 100), abs=0.01)
    assert len(salida["serie"]) == len(dias_de_bolsa(J1[0], J2[1]))
    for jid in ids:
        j = db.get(Jornada, jid)
        assert omega._operaciones_de(db, [j])[jid] == omega.operaciones(db, j)
