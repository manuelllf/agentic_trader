"""La temporada visible: hasta que la primera jornada de la nueva temporada empieza
(9:30 de Nueva York de su dia_inicio), se enseña la temporada cerrada anterior."""

from __future__ import annotations

import time
from datetime import UTC, date, datetime
from datetime import time as hora
from decimal import Decimal
from types import SimpleNamespace
from zoneinfo import ZoneInfo

from app.liga import rutas_publicas as rp
from app.liga.procesos import diario

NY = ZoneInfo("America/New_York")
S1, S2 = 1, 2


def _ny(anio: int, mes: int, dia: int, h: int = 12, m: int = 0, s: int = 0) -> datetime:
    return datetime(anio, mes, dia, h, m, s, tzinfo=NY)


def _fila(id_: int, nombre: str, estado: str, n: int, **extras) -> SimpleNamespace:
    datos = {"id": id_, "nombre": nombre, "cuenta": True, "estado": estado, "n_jornadas": n,
             "ultima_tid": None, "formada_tid": None, "formada_inicio": None,
             "proxima_tid": None, "proxima_inicio": None, **extras}
    return SimpleNamespace(**datos, _mapping=datos)


class _Resultado:
    def __init__(self, filas):
        self.filas = filas

    def all(self):
        return self.filas

    def one_or_none(self):
        # Replica el orden antiguo en SQL para que el fallo se vea antes del arreglo.
        def clave(f):
            orden = {"en_juego": 0, "programada": 1}.get(f.estado, 2)
            return (orden, -f.id if f.estado == "cerrada" else f.id)
        return sorted(self.filas, key=clave)[0] if self.filas else None


class _Db:
    def __init__(self, filas):
        self.info: dict = {}
        self.filas = filas
        self.llamadas = 0

    def execute(self, _clausula, _params=None):
        self.llamadas += 1
        return _Resultado(self.filas)


def _mundo(ultima=None, formada=None, proxima=None, estados=("cerrada", "programada")):
    extras = {"ultima_tid": ultima[0] if ultima else None,
              "formada_tid": formada[0] if formada else None,
              "formada_inicio": formada[1] if formada else None,
              "proxima_tid": proxima[0] if proxima else None,
              "proxima_inicio": proxima[1] if proxima else None}
    return [_fila(S1, "Pretemporada", estados[0], 10, **extras),
            _fila(S2, "Temporada 1", estados[1], 52, **extras)]


def test_antes_de_que_empiece_manda_la_cerrada():
    # (b) sin formada: la programada aun no empieza y manda la cerrada.
    db = _Db(_mundo(ultima=(S1, date(2026, 12, 28)), proxima=(S2, date(2027, 1, 4))))
    assert rp._temporada(db, None, ahora=_ny(2026, 12, 31)).id == S1


def test_formada_sin_empezar_manda_la_cerrada():
    # (c) la ronda 1 de la nueva ya esta formada, pero todavia no ha empezado.
    db = _Db(_mundo(ultima=(S1, date(2026, 12, 28)), formada=(S2, date(2027, 1, 4)),
                    estados=("cerrada", "en_juego")))
    assert rp._temporada(db, None, ahora=_ny(2027, 1, 2)).id == S1
    assert rp._temporada(_Db(db.filas), None, ahora=_ny(2027, 1, 4, 8, 0)).id == S1


def test_al_empezar_cambia_a_la_nueva():
    # (d) a las 9:30 de Nueva York del dia_inicio ya manda la nueva.
    mundo = _mundo(ultima=(S1, date(2026, 12, 28)), formada=(S2, date(2027, 1, 4)),
                   estados=("cerrada", "en_juego"))
    assert rp._temporada(_Db(mundo), None, ahora=_ny(2027, 1, 4, 9, 29)).id == S1
    assert rp._temporada(_Db(mundo), None, ahora=_ny(2027, 1, 4, 9, 30)).id == S2
    assert rp._temporada(_Db(mundo), None, ahora=_ny(2027, 1, 5)).id == S2


def test_en_plena_temporada_y_el_findemanda_la_suya():
    # (a) y (f): la formada empezada manda la suya, y el fin de semana tambien.
    en_curso = _mundo(ultima=(S1, date(2026, 12, 25)), formada=(S1, date(2026, 12, 28)),
                      estados=("en_juego", "programada"))
    assert rp._temporada(_Db(en_curso), None, ahora=_ny(2026, 12, 29)).id == S1
    fin_de_semana = _mundo(ultima=(S1, date(2026, 12, 25)), formada=(S1, date(2026, 12, 28)),
                           estados=("en_juego", "programada"))
    assert rp._temporada(_Db(fin_de_semana), None, ahora=_ny(2026, 12, 26)).id == S1


def test_sin_temporada_anterior_manda_la_programada():
    # (e) sin ninguna cerrada, manda la proxima como antes.
    db = _Db(_mundo(proxima=(S2, date(2027, 1, 4)), estados=("programada", "programada")))
    db.filas = db.filas[1:]
    assert rp._temporada(db, None, ahora=_ny(2026, 12, 31)).id == S2


def test_la_cache_caduca_al_empezar_no_a_los_30s():
    from sqlalchemy import create_engine, text
    from sqlalchemy.orm import sessionmaker

    rp.olvidar_todo()
    motor = create_engine("sqlite://")
    with motor.begin() as cx:
        cx.execute(text("attach database ':memory:' as liga"))
        cx.execute(text("create table liga.temporadas (id integer, nombre text, cuenta integer,"
                        " estado text, n_jornadas integer)"))
        cx.execute(text("create table liga.jornadas (id integer, temporada_id integer,"
                        " numero integer, dia_inicio text, dia_fin text, estado text)"))
        cx.execute(text("insert into liga.temporadas values (1, 'Pretemporada', 1, 'cerrada', 10)"))
        cx.execute(text("insert into liga.temporadas values (2, 'Temporada 1', 1, 'en_juego', 52)"))
        cx.execute(text("insert into liga.jornadas values (10, 1, 10, '2026-12-28', '2026-12-31',"
                        " 'cerrada')"))
        cx.execute(text("insert into liga.jornadas values (11, 2, 1, '2027-01-04', '2027-01-08',"
                        " 'formada')"))
    fabrica = sessionmaker(bind=motor)
    antes = time.monotonic()
    with fabrica() as db:
        assert rp._temporada(db, None, ahora=_ny(2027, 1, 4, 9, 29, 50)).id == S1
    expira = rp._cache_temporada_activa[0]
    # Quedan 10 s hasta las 9:30: la copia no puede vivir los 30 s de siempre.
    assert antes + 9 <= expira <= antes + 16
    rp.olvidar_todo()
    motor.dispose()


def test_jornada_empezada_usa_nueva_york():
    assert rp._jornada_empezada(date(2027, 1, 4), _ny(2027, 1, 4, 9, 29)) is False
    assert rp._jornada_empezada(date(2027, 1, 4), _ny(2027, 1, 4, 9, 30)) is True
    assert rp._jornada_empezada(date(2027, 1, 4), _ny(2027, 1, 3, 23, 59)) is False
    assert rp._jornada_empezada("2027-01-04", _ny(2027, 1, 5)) is True


def _detalle_db(filas):
    class Db:
        def __init__(self):
            self.info = {}
            self.llamadas = 0

        def execute(self, _c, _p=None):
            self.llamadas += 1
            return _Resultado(filas)

    return Db()


def _fila_detalle(iid: int, rent):
    datos = {"iid": iid, "eid": f"e{iid}", "nombre": f"E{iid}", "forma": "circulo",
             "dibujo": "liso", "color1": "#111111", "color2": "#222222", "iniciales": None,
             "casa_clave": None, "alias": None, "rentabilidad": rent}
    return SimpleNamespace(**datos, _mapping=datos)


def test_detalle_cerrado_trae_la_serie_y_acaba_en_la_oficial(monkeypatch):
    jornada = rp.JornadaOut(id=10, temporada_id=S1, numero=10, dia_inicio=date(2026, 12, 28),
                            dia_fin=date(2026, 12, 31),
                            cierre_inscripcion=datetime(2026, 12, 25, tzinfo=UTC),
                            estado="cerrada", sp_rentabilidad=Decimal("1.0"))
    db = _detalle_db([_fila_detalle(7, Decimal("3.50")), _fila_detalle(8, None)])
    monkeypatch.setattr(
        rp, "_series_cerrada",
        lambda _db, _jid: {7: [Decimal("0"), Decimal("1.25"), Decimal("9.99")]}, raising=False)
    salida = rp._detalle(db, jornada, False, vivo=None)
    # El ultimo punto es el oficial (3.50), no el recalculado (9.99); sin oficial no hay serie.
    assert salida.filas[0].serie == [Decimal("0"), Decimal("1.25"), Decimal("3.50")]
    assert salida.filas[1].serie == []
    assert salida.provisional is False


def test_detalle_cerrado_sin_serie_guardada_conserva_lo_de_hoy(monkeypatch):
    jornada = rp.JornadaOut(id=10, temporada_id=S1, numero=10, dia_inicio=date(2026, 12, 28),
                            dia_fin=date(2026, 12, 31),
                            cierre_inscripcion=datetime(2026, 12, 25, tzinfo=UTC),
                            estado="cerrada", sp_rentabilidad=Decimal("1.0"))
    db = _detalle_db([_fila_detalle(7, Decimal("3.50"))])

    def sin_datos(_db, _jid):
        raise ValueError("sin cierres guardados")

    monkeypatch.setattr(rp, "_series_cerrada", sin_datos, raising=False)
    salida = rp._detalle(db, jornada, False, vivo=None)
    assert salida.filas[0].serie == []
    assert salida.filas[0].rentabilidad == Decimal("3.50")


def test_serie_cerrada_usa_los_cierres_guardados(monkeypatch):
    from contextlib import contextmanager

    llamadas = []

    @contextmanager
    def sesion(_fabrica):
        yield object()

    def calcular(_db, j, dia):
        llamadas.append(dia)
        return {"filas": [
            {"inscripcion_id": 7, "rentabilidad": Decimal("3.5"),
             "serie": [Decimal("0"), Decimal("3.5")]},
            {"inscripcion_id": 8, "rentabilidad": None, "serie": []},
            {"inscripcion_id": 9, "rentabilidad": None, "error": "sin cierre base"},
        ]}

    diario.olvidar_vivo()
    monkeypatch.setattr(diario, "sesion", sesion)
    monkeypatch.setattr(diario, "jornada", lambda _db, _id: SimpleNamespace(
        estado="cerrada", dia_fin=date(2026, 12, 31)))
    monkeypatch.setattr(diario, "calcular", calcular)
    fabrica = lambda: object()  # noqa: E731
    salida = diario.serie_cerrada(10, fabrica)
    assert salida == {7: [Decimal("0"), Decimal("3.5")]}
    assert llamadas == [date(2026, 12, 31)]
    # La segunda vez sale de la copia en memoria, sin recalcular.
    assert diario.serie_cerrada(10, fabrica) == salida
    assert llamadas == [date(2026, 12, 31)]
    diario.olvidar_vivo()


def test_serie_cerrada_solo_para_cerradas(monkeypatch):
    from contextlib import contextmanager

    @contextmanager
    def sesion(_fabrica):
        yield object()

    diario.olvidar_vivo()
    monkeypatch.setattr(diario, "sesion", sesion)
    monkeypatch.setattr(diario, "jornada", lambda _db, _id: SimpleNamespace(estado="formada"))
    monkeypatch.setattr(diario, "calcular",
                        lambda *_a: (_ for _ in ()).throw(AssertionError("no debe calcular")))
    assert diario.serie_cerrada(11, lambda: object()) == {}
    diario.olvidar_vivo()


def test_hora_apertura_coincide_con_el_calendario():
    assert hora(9, 30) == rp.HORA_APERTURA
