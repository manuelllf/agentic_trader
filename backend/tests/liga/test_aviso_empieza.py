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


class _FilaCambios:
    """Dos inscripciones (la actual y la anterior) con sus posiciones."""

    def __init__(self, actual, anterior, antes, ahora):
        self.fila = SimpleNamespace(actual=1, anterior=2) if anterior else SimpleNamespace(
            actual=1, anterior=None)
        self.por_inscripcion = {1: ahora, 2: antes}

    def execute(self, sql, parametros=None):
        if "select i.id as actual" in str(sql):
            return SimpleNamespace(one_or_none=lambda: self.fila)
        tickers = self.por_inscripcion[parametros["i"]]
        return SimpleNamespace(scalars=lambda: SimpleNamespace(all=lambda: list(tickers)))


def test_cambios_de_cartera_entran_y_salen_ordenados():
    db = _FilaCambios(1, 2, {"XOM", "EQNR", "AAA"}, {"XOM", "CVE", "BBB"})
    assert avisos._cambios_de_cartera(db, "u", 9) == (["BBB", "CVE"], ["AAA", "EQNR"])


def test_sin_jornada_anterior_o_sin_cambios_no_hay_cambios():
    assert avisos._cambios_de_cartera(_FilaCambios(1, None, set(), {"A"}), "u", 9) == ([], [])
    iguales = _FilaCambios(1, 2, {"A", "B"}, {"B", "A"})
    assert avisos._cambios_de_cartera(iguales, "u", 9) == ([], [])


def test_nombradas_corta_en_tres_y_cuenta_el_resto():
    assert avisos._nombradas(["A", "B"], "es") == "A, B"
    assert avisos._nombradas(["A", "B", "C", "D", "E"], "es") == "A, B, C y 2 más"
    assert avisos._nombradas(["A", "B", "C", "D"], "en") == "A, B, C and 1 more"


def test_la_cartera_lista_con_cambios_usa_su_propio_texto():
    from app.i18n import translate
    cuerpo = translate("push_cartera_lista_cambios_body", "es", entran="XOM", salen="EQNR",
                       date="21 de diciembre", time="15:00")
    assert cuerpo == ("Entra XOM y sale EQNR. Puedes cambiarla hasta el 21 de diciembre "
                      "a las 15:00.")
