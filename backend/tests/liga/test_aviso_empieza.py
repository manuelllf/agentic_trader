"""El aviso «empieza la jornada»: una vez por jornada, al abrir la bolsa del primer día."""
from contextlib import contextmanager
from datetime import UTC, date, datetime
from types import SimpleNamespace

import pytest

from app.liga import avisos

APERTURA = datetime(2026, 12, 21, 14, 30, tzinfo=UTC)   # 09:30 en Nueva York


class _Filas:
    def __init__(self, filas):
        self.filas = filas

    def all(self):
        return self.filas

    def first(self):
        return self.filas[0] if self.filas else None


class _Db:
    def __init__(self, ya=False):
        self.ya = ya

    def execute(self, consulta, parametros=None):
        sql = str(consulta)
        if "liga.jornadas" in sql:
            return _Filas([SimpleNamespace(id=9, dia_inicio=date(2026, 12, 21))])
        return _Filas([1] if self.ya else [])

    def commit(self):
        pass


@pytest.fixture
def mundo(monkeypatch):
    anotado = {"avisos": [], "auditoria": [], "estados": []}

    def preparar(ya=False):
        db = _Db(ya)

        @contextmanager
        def sesion(_fabrica):
            yield db

        def duenos(_db, _jornada, estados=("formada", "sin_empresas")):
            anotado["estados"].append(estados)
            return ["uno", "dos"]

        def avisar(_db, dueno, tipo, **kw):
            anotado["avisos"].append((dueno, tipo, kw["datos"]))
            return 1

        monkeypatch.setattr(avisos, "sesion", sesion)
        monkeypatch.setattr(avisos, "_duenos", duenos)
        monkeypatch.setattr(avisos, "avisar", avisar)
        monkeypatch.setattr(avisos, "auditar", lambda _db, accion, objeto, datos, uid:
                            anotado["auditoria"].append((accion, objeto, datos)))
        return anotado

    return preparar


def test_antes_de_abrir_la_bolsa_no_avisa(mundo):
    anotado = mundo()
    assert avisos.job_empieza(ahora=APERTURA.replace(minute=0)) == 0
    assert anotado["avisos"] == []


def test_al_abrir_avisa_a_cada_cuenta_con_cartera_que_juega(mundo):
    anotado = mundo()
    assert avisos.job_empieza(ahora=APERTURA.replace(minute=35)) == 2
    assert [(d, t) for d, t, _ in anotado["avisos"]] == [("uno", "empieza"), ("dos", "empieza")]
    assert anotado["avisos"][0][2] == {"jornada_id": 9}
    assert anotado["estados"] == [("formada",)]
    assert anotado["auditoria"] == [(avisos.ACCION_EMPIEZA, "jornada:9", {"enviados": 2})]


def test_una_sola_vez_por_jornada(mundo):
    anotado = mundo(ya=True)
    assert avisos.job_empieza(ahora=APERTURA.replace(minute=40)) == 0
    assert anotado["avisos"] == []


def test_pasadas_doce_horas_ya_no_avisa(mundo):
    anotado = mundo()
    assert avisos.job_empieza(ahora=APERTURA.replace(day=22, hour=3)) == 0
    assert anotado["avisos"] == []


def test_empieza_sale_por_la_app_y_por_correo():
    assert avisos.PREFERENCIA_APP["empieza"] == "cartera_lista"
    assert "empieza" in avisos._CON_CORREO
