"""GET /fichas/{id}/dia: intradia de la estrategia segun quien mira, sin red ni Postgres."""

from __future__ import annotations

from datetime import date, datetime
from decimal import Decimal
from types import SimpleNamespace

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from app import precios
from app.liga import rutas_estrategias as re_
from app.liga import rutas_seguimiento as rs
from app.liga.auth import Identidad, require_usuario
from app.liga.db import db_usuario

UID = "11111111-1111-1111-1111-1111-1111"
OTRO = "99999999-9999-9999-9999-999999999999"
EID = "55555555-5555-5555-5555-555555555555"
AHORA = datetime(2026, 12, 21, 10, 0, tzinfo=rs.TZ_NUEVA_YORK)


class _Resp:
    def __init__(self, filas=None, escalar=None) -> None:  # noqa: ANN001
        self.filas = filas or []
        self.escalar = escalar

    def one_or_none(self):  # noqa: ANN202
        return self.filas[0] if self.filas else None

    def scalar(self):  # noqa: ANN202
        return self.escalar

    def all(self):  # noqa: ANN202
        return list(self.filas)

    def mappings(self):  # noqa: ANN202
        return self


class _Db:
    def __init__(self, fila, pro=False, posiciones=None, jornadas=None, insc=None,
                 vigentes=None) -> None:  # noqa: ANN001
        self.fila = fila
        self.pro = pro
        self.posiciones = posiciones or []
        self.vigentes = vigentes
        self.jornadas = jornadas or []
        self.insc = insc or []
        self.released = False

    def rollback(self) -> None:
        self.released = True

    def execute(self, sql, params=None):  # noqa: ANN001, ANN202
        norm = " ".join(str(sql).split()).lower()
        if "set_config" in norm or "pg_advisory" in norm:
            return _Resp()
        if "es_pro" in norm:
            return _Resp(escalar=self.pro)
        if "n_jornadas" in norm:
            return _Resp(filas=list(self.jornadas))
        if "estado = 'formada'" in norm:
            filas = self.vigentes if self.vigentes is not None else self.posiciones
            return _Resp(filas=list(filas))
        if "dia_base" in norm and "from liga.posiciones p" in norm:
            return _Resp(filas=list(self.posiciones))
        if "inscripcion_id = any" in norm:
            iid = self.jornadas[0]["inscripcion_id"] if self.jornadas else "i1"
            return _Resp(filas=[SimpleNamespace(inscripcion_id=iid, ticker=t, peso=w)
                                for t, w in self.insc])
        if "where inscripcion_id" in norm:
            return _Resp(filas=list(self.insc))
        if "from liga.estrategias e" in norm:
            return _Resp(filas=[self.fila] if self.fila is not None else [])
        raise AssertionError(f"Sin regla para: {norm}")


def _fila(**cambios):  # noqa: ANN202
    base = dict(eid=EID, nombre="E", forma="x", dibujo="x", color1="c", color2="c",
                iniciales="E", casa_clave="valor", visibilidad="privada", dueno=UID,
                estado="activa", receta_id=None, tipo="usuario", cada_dia_1=False,
                alias="yo")
    base.update(cambios)
    return SimpleNamespace(**base)


def _jornada(dia_base, dia_fin):  # noqa: ANN001, ANN202
    return {"jornada_id": "j1", "jornada_numero": 1, "dia_base": dia_base,
            "dia_fin": dia_fin, "estado_jornada": "cerrada", "foto_id": 7,
            "scan_run_id": 1, "jornada_total": 1, "inscripcion_id": "i1",
            "receta_id": "r1", "n_pasan": 2}


def _cliente(db, con_sesion=True):  # noqa: ANN001, ANN202
    app = FastAPI()
    app.include_router(re_.router, prefix="/liga")
    if con_sesion:
        app.dependency_overrides[require_usuario] = lambda: Identidad(UID, "aal1", {"sub": UID})
    app.dependency_overrides[db_usuario] = lambda: db
    return TestClient(app, raise_server_exceptions=False)


@pytest.fixture
def entorno(monkeypatch):  # noqa: ANN001
    monkeypatch.setattr(rs, "_ahora_ny", lambda: AHORA)
    monkeypatch.setattr(rs, "_hoy_ny", lambda: date(2026, 12, 21))
    monkeypatch.setattr(rs, "_splits_por_ticker", lambda tickers, desde: {})


def _posiciones(dia_base):  # noqa: ANN001, ANN202
    return [SimpleNamespace(ticker="AAPL", peso=Decimal(50), dia_base=dia_base),
            SimpleNamespace(ticker="MSFT", peso=Decimal(50), dia_base=dia_base)]


def _curva_falsa(monkeypatch):  # noqa: ANN001, ANN202
    llamadas = []

    def curva(db, eid, sesion, vivo, precargadas, ahora=None):  # noqa: ANN001, ANN202
        llamadas.append((eid, sesion))
        return (["09:30", "10:00"], [Decimal(0), Decimal("1.5")],
                [Decimal(0), Decimal("0.5")])

    monkeypatch.setattr(rs, "_curva_intradia_estrategia", curva)
    return llamadas


def test_duena_ve_el_intradia(entorno, monkeypatch) -> None:  # noqa: ANN001
    llamadas = _curva_falsa(monkeypatch)
    db = _Db(_fila(), posiciones=_posiciones(date(2026, 12, 17)))
    r = _cliente(db).get(f"/liga/fichas/{EID}/dia")
    assert r.status_code == 200, r.text
    assert r.json() == {"d": ["2026-12-21", "2026-12-21"], "t": ["09:30", "10:00"],
                        "e": ["0.0000", "1.5000"], "s": ["0.0000", "0.5000"]}
    assert llamadas == [(EID, date(2026, 12, 21))]


def test_ajena_publicada_ve_el_intradia(entorno, monkeypatch) -> None:  # noqa: ANN001
    _curva_falsa(monkeypatch)
    db = _Db(_fila(tipo="usuario", visibilidad="publicada", dueno=OTRO),
             posiciones=_posiciones(date(2026, 12, 17)))
    r = _cliente(db).get(f"/liga/fichas/{EID}/dia")
    assert r.status_code == 200 and r.json()["e"] == ["0.0000", "1.5000"]


def test_casa_pro_ve_el_intradia(entorno, monkeypatch) -> None:  # noqa: ANN001
    _curva_falsa(monkeypatch)
    db = _Db(_fila(tipo="casa", dueno=OTRO), pro=True,
             posiciones=_posiciones(date(2026, 12, 17)))
    r = _cliente(db).get(f"/liga/fichas/{EID}/dia")
    assert r.status_code == 200 and r.json()["e"] == ["0.0000", "1.5000"]


def test_casa_sin_pro_solo_ultima_sesion_cerrada(entorno, monkeypatch) -> None:  # noqa: ANN001
    def prohibida(*a, **k):  # noqa: ANN001, ANN202
        raise AssertionError("no debe pedir el intradia")

    monkeypatch.setattr(rs, "_curva_intradia_estrategia", prohibida)
    monkeypatch.setattr(rs, "_leer_cierres", lambda tickers, desde, hasta: {
        "AAPL": [precios.Cierre(date(2026, 12, 14), 100),
                 precios.Cierre(date(2026, 12, 15), 110),
                 precios.Cierre(date(2026, 12, 16), 121)],
        "MSFT": [precios.Cierre(date(2026, 12, 14), 100),
                 precios.Cierre(date(2026, 12, 15), 100),
                 precios.Cierre(date(2026, 12, 16), 100)],
        "SPY": [precios.Cierre(date(2026, 12, 14), 100),
                precios.Cierre(date(2026, 12, 15), 100),
                precios.Cierre(date(2026, 12, 16), 100)]})
    db = _Db(_fila(tipo="casa", dueno=OTRO), pro=False,
             posiciones=_posiciones(date(2026, 12, 14)),
             jornadas=[_jornada(date(2026, 12, 14), date(2026, 12, 16))],
             insc=[("AAPL", Decimal(50)), ("MSFT", Decimal(50))])
    r = _cliente(db).get(f"/liga/fichas/{EID}/dia")
    assert r.status_code == 200, r.text
    assert r.json() == {"d": ["2026-12-15", "2026-12-16"], "t": ["09:30", "16:00"],
                        "e": ["5.0000", "10.5000"], "s": ["0.0000", "0.0000"]}


def test_privada_ajena_no_ve_nada(entorno, monkeypatch) -> None:  # noqa: ANN001
    def prohibida(*a, **k):  # noqa: ANN001, ANN202
        raise AssertionError("no debe pedir el intradia")

    monkeypatch.setattr(rs, "_curva_intradia_estrategia", prohibida)
    db = _Db(_fila(tipo="usuario", visibilidad="privada", dueno=OTRO))
    r = _cliente(db).get(f"/liga/fichas/{EID}/dia")
    assert r.status_code == 200
    assert r.json() == {"d": [], "t": [], "e": [], "s": []}


def test_no_existe_404(entorno) -> None:  # noqa: ANN001
    r = _cliente(_Db(None)).get(f"/liga/fichas/{EID}/dia")
    assert r.status_code == 404


def test_sin_sesion_401(entorno) -> None:  # noqa: ANN001
    r = _cliente(_Db(_fila()), con_sesion=False).get(f"/liga/fichas/{EID}/dia")
    assert r.status_code == 401


def test_primer_dia_de_ronda_cae_a_ultima_cerrada(entorno, monkeypatch) -> None:  # noqa: ANN001
    # Sin parche en la curva: la real devuelve None si el dia base es hoy.
    monkeypatch.setattr(rs, "_leer_cierres", lambda tickers, desde, hasta: {
        "AAPL": [precios.Cierre(date(2026, 12, 14), 100),
                 precios.Cierre(date(2026, 12, 15), 110),
                 precios.Cierre(date(2026, 12, 16), 121)],
        "MSFT": [precios.Cierre(date(2026, 12, 14), 100),
                 precios.Cierre(date(2026, 12, 15), 100),
                 precios.Cierre(date(2026, 12, 16), 100)],
        "SPY": [precios.Cierre(date(2026, 12, 14), 100),
                precios.Cierre(date(2026, 12, 15), 100),
                precios.Cierre(date(2026, 12, 16), 100)]})
    db = _Db(_fila(), posiciones=_posiciones(date(2026, 12, 21)),
             jornadas=[_jornada(date(2026, 12, 14), date(2026, 12, 16))],
             insc=[("AAPL", Decimal(50)), ("MSFT", Decimal(50))])
    r = _cliente(db).get(f"/liga/fichas/{EID}/dia")
    assert r.status_code == 200, r.text
    assert r.json()["d"] == ["2026-12-15", "2026-12-16"]
    assert r.json()["e"] == ["5.0000", "10.5000"]


def test_visibilidad_compartida_por_espectador() -> None:  # noqa: ANN001
    """Ronda 7-2: una sola funcion decide directo/cerrado/nada para ficha, dia y cartera."""
    casos = [
        (_fila(), True, "directo"),
        (_fila(tipo="usuario", visibilidad="publicada", dueno=OTRO), False, "directo"),
        (_fila(tipo="usuario", visibilidad="privada", dueno=OTRO), True, "nada"),
        (_fila(tipo="casa", dueno=OTRO), True, "directo"),
        (_fila(tipo="casa", dueno=OTRO), False, "cerrado"),
        (_fila(tipo="casa", casa_clave="omega", dueno=OTRO), False, "cerrado"),
        (_fila(tipo="casa", casa_clave="omega", dueno=UID), False, "directo"),
    ]
    for fila, pro, esperado in casos:
        assert rs._visibilidad_desde_fila(fila, UID, pro) == esperado


def test_entre_rondas_cae_a_ultima_cerrada(entorno, monkeypatch) -> None:  # noqa: ANN001
    """Ronda 7-3: ultima jornada cerrada y sin ronda vigente hoy: dos puntos cerrados."""
    monkeypatch.setattr(rs, "_leer_cierres", lambda tickers, desde, hasta: {
        "AAPL": [precios.Cierre(date(2026, 12, 14), 100),
                 precios.Cierre(date(2026, 12, 15), 110),
                 precios.Cierre(date(2026, 12, 16), 121)],
        "MSFT": [precios.Cierre(date(2026, 12, 14), 100),
                 precios.Cierre(date(2026, 12, 15), 100),
                 precios.Cierre(date(2026, 12, 16), 100)],
        "SPY": [precios.Cierre(date(2026, 12, 14), 100),
                precios.Cierre(date(2026, 12, 15), 100),
                precios.Cierre(date(2026, 12, 16), 100)]})
    db = _Db(_fila(), posiciones=_posiciones(date(2026, 12, 14)), vigentes=[],
             jornadas=[_jornada(date(2026, 12, 14), date(2026, 12, 16))],
             insc=[("AAPL", Decimal(50)), ("MSFT", Decimal(50))])
    r = _cliente(db).get(f"/liga/fichas/{EID}/dia")
    assert r.status_code == 200, r.text
    assert r.json()["d"] == ["2026-12-15", "2026-12-16"]
    assert r.json()["e"] == ["5.0000", "10.5000"]


def test_omega_duena_ve_su_dia(entorno, monkeypatch) -> None:  # noqa: ANN001
    """Ronda 7-9: Omega para su duena sigue el intradia de su ronda vigente."""
    llamadas = _curva_falsa(monkeypatch)
    db = _Db(_fila(tipo="casa", casa_clave="omega", dueno=UID),
             posiciones=_posiciones(date(2026, 12, 17)))
    r = _cliente(db).get(f"/liga/fichas/{EID}/dia")
    assert r.status_code == 200, r.text
    assert r.json()["e"] == ["0.0000", "1.5000"]
    assert llamadas == [(EID, date(2026, 12, 21))]


def test_omega_ajeno_sin_pro_ve_lo_cerrado(entorno, monkeypatch) -> None:  # noqa: ANN001
    """Ronda 7-9: Omega sin Pro ve los dos puntos de su ultima sesion cerrada."""
    def prohibida(*a, **k):  # noqa: ANN001, ANN202
        raise AssertionError("no debe pedir el intradia")

    monkeypatch.setattr(rs, "_curva_intradia_estrategia", prohibida)
    vistos = []

    def omega_falso(eid, solo_cerradas=False):  # noqa: ANN001, ANN202
        vistos.append(solo_cerradas)
        return [], {"serie": [
            {"dia": date(2026, 12, 15), "estrategia": Decimal(5), "sp500": Decimal(0)},
            {"dia": date(2026, 12, 16), "estrategia": Decimal("10.5000"),
             "sp500": Decimal(0)}]}

    monkeypatch.setattr(re_.omega, "datos_ficha", omega_falso)
    db = _Db(_fila(tipo="casa", casa_clave="omega", dueno=OTRO), pro=False)
    r = _cliente(db).get(f"/liga/fichas/{EID}/dia")
    assert r.status_code == 200, r.text
    assert r.json() == {"d": ["2026-12-15", "2026-12-16"], "t": ["09:30", "16:00"],
                        "e": ["5.0000", "10.5000"], "s": ["0.0000", "0.0000"]}
    assert vistos == [True]


def test_omega_duena_usa_su_curva_intradia(entorno, monkeypatch) -> None:  # noqa: ANN001
    """Ronda 8-2: Omega no tiene filas en liga.posiciones: su dia sale de omega_operaciones
    por el mismo camino que su ficha, no de la precarga de posiciones de la liga."""
    llamadas = []

    def curva_omega(db, eid, sesion, vivo, ahora=None):  # noqa: ANN001, ANN202
        llamadas.append((eid, sesion))
        return (["09:30", "10:00"], [Decimal(0), Decimal("2.5")],
                [Decimal(0), Decimal("0.5")])

    monkeypatch.setattr(rs, "_curva_intradia_omega", curva_omega)
    db = _Db(_fila(tipo="casa", casa_clave="omega", dueno=UID), posiciones=[])
    r = _cliente(db).get(f"/liga/fichas/{EID}/dia")
    assert r.status_code == 200, r.text
    assert r.json()["e"] == ["0.0000", "2.5000"]
    assert llamadas == [(EID, date(2026, 12, 21))]


def test_curva_intradia_omega_desde_operaciones(monkeypatch) -> None:  # noqa: ANN001
    """Ronda 8-2: la curva de Omega pondera sus huecos con la rentabilidad del motor."""
    from types import SimpleNamespace as _NS

    from app import precios as _precios
    from app.liga.motor.omega_huecos import Operacion
    from app.liga.procesos import omega as _omega

    class _RespO:
        def __init__(self, fila):  # noqa: ANN001
            self.fila = fila

        def one_or_none(self):  # noqa: ANN202
            return self.fila

    class _DbO:
        def execute(self, sql, params=None):  # noqa: ANN001, ANN202
            return _RespO(_NS(id=7, dia_base=date(2026, 12, 14), temporada_id=1))

        def close(self) -> None:
            pass

    monkeypatch.setattr(rs, "fabrica_sistema", lambda: _DbO())
    monkeypatch.setattr(rs, "_hoy_ny", lambda: date(2026, 12, 21))
    ops = [Operacion(1, "AAA", date(2026, 12, 14), 100.0, None, None, None, 1),
           Operacion(2, "BBB", date(2026, 12, 14), 100.0, None, None, None, 2)]
    monkeypatch.setattr(_omega, "operaciones", lambda db, j: ops)
    monkeypatch.setattr(_precios, "series", lambda db, tickers, desde, hasta: {
        t: [_precios.Cierre(date(2026, 12, 14), 100.0), _precios.Cierre(date(2026, 12, 18), 100.0)]
        for t in tickers})
    monkeypatch.setattr(rs, "_filas_vivas", lambda db, tickers: ({
        "AAA": {"precio": Decimal(110), "hoy_pct": Decimal(10), "dia": date(2026, 12, 21)},
        "BBB": {"precio": Decimal(100), "hoy_pct": Decimal(0), "dia": date(2026, 12, 21)},
        "SPY": {"precio": Decimal(100), "hoy_pct": Decimal(0),
                "dia": date(2026, 12, 21)}}, "10:00"))
    monkeypatch.setattr(rs.diario, "intradia", lambda tickers, sesion, ahora=None: {
        "AAA": {"09:35": 105.0}})
    salida = rs._curva_intradia_omega(
        _DbO(), EID, date(2026, 12, 21), None, AHORA)
    assert salida is not None
    tiempos, valores, _s = salida
    assert tiempos[0] == "09:30"
    # Hueco AAA a 105 a las 09:35 (media de 5 huecos: +1 %) y retorno del dia al final (+2 %).
    assert valores[tiempos.index("09:35")] == Decimal("1.0000")
    assert valores[-1] == Decimal("2.0000")


def test_el_dia_de_omega_es_el_del_dia_y_no_el_acumulado(monkeypatch) -> None:  # noqa: ANN001
    """Tres huecos usados y dos en caja: 1.073 / 1.060 - 1 = 1.2264 %, calculado a mano."""
    from types import SimpleNamespace as _NS

    from app import precios as _precios
    from app.liga.motor.omega_huecos import Operacion
    from app.liga.procesos import omega as _omega

    class _DbO:
        def execute(self, sql, params=None):  # noqa: ANN001, ANN202
            assert "casa_clave = 'omega'" in str(sql)
            return _NS(one_or_none=lambda: _NS(id=7, dia_base=date(2026, 12, 11), temporada_id=1))

        def close(self) -> None:
            pass

    def d(n: int) -> date:
        return date(2026, 12, n)

    ops = [Operacion(1, "KAA", d(14), 100.0),
           Operacion(2, "KBB", d(15), 50.0, d(17), 60.0, "objetivo"),
           Operacion(3, "KCC", d(16), 200.0)]
    guardados = {"KAA": [(14, 100), (18, 120)], "KBB": [(15, 50), (17, 60), (18, 61)],
                 "KCC": [(16, 200), (18, 180)], "SPY": [(11, 100), (18, 110)]}
    monkeypatch.setattr(rs, "fabrica_sistema", lambda: _DbO())
    monkeypatch.setattr(rs, "_hoy_ny", lambda: d(21))
    monkeypatch.setattr(_omega, "operaciones", lambda db, j: ops)
    monkeypatch.setattr(_precios, "series", lambda db, tickers, desde, hasta: {
        t: [_precios.Cierre(d(n), float(p)) for n, p in guardados[t]] for t in tickers})
    pedidos = []

    def vivas(db, tickers):  # noqa: ANN001, ANN202
        pedidos.append(sorted(tickers))
        todo = {"KAA": "121.5", "KBB": "61", "KCC": "190", "SPY": "112.2"}
        return {t: {"precio": Decimal(todo[t]), "dia": d(21)} for t in tickers}, "10:00"

    monkeypatch.setattr(rs, "_filas_vivas", vivas)
    monkeypatch.setattr(rs.diario, "intradia", lambda tickers, sesion, ahora=None: {
        "SPY": {"09:35": 110.5}})
    otra_empresa = {"MSFT": {"precio": Decimal(1), "dia": d(21)}}
    tiempos, e, s = rs._curva_intradia_omega(_DbO(), EID, d(21), otra_empresa, AHORA)
    assert pedidos == [["KAA", "KBB", "KCC", "SPY"]]
    assert (tiempos[0], e[0], s[0]) == ("09:30", 0, 0)
    assert round(e[-1], 4) == Decimal("1.2264")
    assert round(s[tiempos.index("09:35")], 4) == Decimal("0.4545")
    assert round(s[-1], 4) == Decimal("2.0000")
