"""Refresco de `agente.universo` desde la última foto de fundamentales de Vennett."""

from __future__ import annotations

from datetime import date, timedelta
from decimal import Decimal
from types import SimpleNamespace

from sqlalchemy import text

from app.agente import tareas, universo_foto
from app.agente.config import ajustes
from app.agente.models import Ejecucion, Universo

HOY = date(2026, 12, 1)


class _Resultado:
    def __init__(self, *, first=None, scalar=None, rows=None):
        self._first = first
        self._scalar = scalar
        self._rows = rows if rows is not None else []

    def first(self):
        return self._first

    def scalar_one(self):
        return self._scalar

    def all(self):
        return self._rows


class _SesionFalsa:
    def __init__(self, respuestas):
        self.respuestas = respuestas
        self.consultas = []

    def execute(self, sentencia, params=None):
        sql = str(sentencia)
        self.consultas.append((sql, params or {}))
        for clave, resultado in self.respuestas:
            if clave in sql:
                return resultado
        raise AssertionError(f"consulta inesperada: {sql}")


def test_leer_foto_sin_escaneo_valido_devuelve_none():
    s = _SesionFalsa([("from public.scan_runs", _Resultado(first=None))])
    assert universo_foto.leer_foto(s) is None
    sql, _ = s.consultas[0]
    assert "decide = true" in sql and "error is null" in sql
    assert "foto_id is not null" in sql and "order by id desc limit 1" in sql


def test_leer_foto_sin_empresas_en_la_foto_devuelve_none():
    scan = SimpleNamespace(id=1, foto_id=7, fecha=HOY)
    s = _SesionFalsa([
        ("from public.scan_runs", _Resultado(first=scan)),
        ("select count(*) from public.fundamentals_snapshot", _Resultado(scalar=0)),
    ])
    assert universo_foto.leer_foto(s) is None
    assert s.consultas[1][1] == {"f": 7}


def test_leer_foto_mapea_columnas_y_metricas():
    scan = SimpleNamespace(id=3, foto_id=42, fecha=HOY)
    filas = [
        SimpleNamespace(ticker="AAA", name="Alpha", sector="Technology",
                        industry="Software", market_cap_usd=123, pe_trailing=15.5,
                        metricas={"operatingMargins": 0.2}),
        SimpleNamespace(ticker="BBB", name="Beta", sector=None, industry=None,
                        market_cap_usd=None, pe_trailing=None,
                        metricas='{"revenueGrowth": 0.1}'),
        SimpleNamespace(ticker="CCC", name=None, sector="Energy", industry="Oil & Gas",
                        market_cap_usd=10, pe_trailing=8, metricas="no es json"),
    ]
    s = _SesionFalsa([
        ("from public.scan_runs", _Resultado(first=scan)),
        ("select count(*) from public.fundamentals_snapshot", _Resultado(scalar=3)),
        ("from public.fundamentals_snapshot s", _Resultado(rows=filas)),
    ])
    resultado = universo_foto.leer_foto(s)
    assert resultado is not None
    foto_id, fecha, mapped = resultado
    assert (foto_id, fecha) == (42, HOY)
    assert mapped == [
        {"ticker": "AAA", "nombre": "Alpha", "sector": "Technology", "industria": "Software",
         "capitalizacion_usd": 123, "per_trailing": 15.5,
         "metricas": {"operatingMargins": 0.2}},
        {"ticker": "BBB", "nombre": "Beta", "sector": None, "industria": None,
         "capitalizacion_usd": None, "per_trailing": None,
         "metricas": {"revenueGrowth": 0.1}},
        {"ticker": "CCC", "nombre": "CCC", "sector": "Energy", "industria": "Oil & Gas",
         "capitalizacion_usd": 10, "per_trailing": 8, "metricas": {}},
    ]
    sql, params = s.consultas[2]
    assert "distinct on (s.ticker)" in sql and "order by s.ticker, s.id desc" in sql
    assert params == {"f": 42}


def test_refrescar_si_hay_foto_nueva_sin_lectura_configurada(monkeypatch):
    monkeypatch.setattr(ajustes, "lectura_url", "")
    assert universo_foto.refrescar_si_hay_foto_nueva(None) == {"estado": "sin_lectura"}


def test_refrescar_si_hay_foto_nueva_nunca_lanza_si_leer_falla():
    def roto():
        raise RuntimeError("x" * 500)

    r = universo_foto.refrescar_si_hay_foto_nueva(None, roto)
    assert r["estado"] == "error"
    assert r["error"].startswith("xxx")
    assert len(r["error"]) == 200


def test_refrescar_reemplaza_universo_en_lotes(sesion_agente):
    s = sesion_agente
    s.add(Universo(ticker="OLD", nombre="Old", fuente_fecha=date(2026, 1, 1)))
    s.flush()
    filas = [{
        "ticker": f"T{i:04d}",
        "nombre": f"Empresa {i}",
        "sector": "Technology",
        "industria": "Software",
        "capitalizacion_usd": i * 1_000_000_000,
        "per_trailing": 10 + i,
        "metricas": {"operatingMargins": 0.1},
    } for i in range(501)]
    assert universo_foto.refrescar(s, filas, HOY) == 501
    assert s.execute(text("select count(*) from agente.universo")).scalar_one() == 501
    viejo = s.execute(text(
        "select count(*) from agente.universo where ticker = 'OLD'")).scalar_one()
    assert viejo == 0
    primera = s.execute(text(
        "select fuente_fecha, per_trailing, metricas from agente.universo where ticker = 'T0000'"
    )).one()
    assert primera.fuente_fecha == HOY
    assert primera.per_trailing == Decimal("10")
    assert primera.metricas == {"operatingMargins": 0.1}


def _fila(ticker: str = "AAA") -> dict:
    return {
        "ticker": ticker,
        "nombre": f"Empresa {ticker}",
        "sector": "Technology",
        "industria": "Software",
        "capitalizacion_usd": 1_000_000_000,
        "per_trailing": Decimal("10"),
        "metricas": {},
    }


def test_refrescar_si_hay_foto_nueva_refresca_y_queda_al_dia(sesion_agente, monkeypatch):
    monkeypatch.setattr(ajustes, "lectura_url", "")
    s = sesion_agente
    llamadas = []

    def leer():
        llamadas.append(1)
        return (7, HOY, [_fila()])

    assert universo_foto.refrescar_si_hay_foto_nueva(s, leer) == {
        "estado": "refrescado", "fecha": HOY.isoformat(), "filas": 1}
    assert llamadas == [1]
    fila = s.execute(text("select ticker, fuente_fecha from agente.universo")).one()
    assert (fila.ticker, fila.fuente_fecha) == ("AAA", HOY)
    assert universo_foto.refrescar_si_hay_foto_nueva(
        s, lambda: (7, HOY - timedelta(days=1), [])) == {
        "estado": "al_dia", "fecha": (HOY - timedelta(days=1)).isoformat()}
    manana = HOY + timedelta(days=1)
    assert universo_foto.refrescar_si_hay_foto_nueva(
        s, lambda: (8, manana, [_fila("BBB")])) == {
        "estado": "refrescado", "fecha": manana.isoformat(), "filas": 1}
    assert s.execute(text("select ticker from agente.universo")).one() == ("BBB",)


def test_refrescar_si_hay_foto_nueva_sin_foto(sesion_agente):
    assert universo_foto.refrescar_si_hay_foto_nueva(sesion_agente, lambda: None) == {
        "estado": "sin_foto"}


def test_refrescar_si_hay_foto_nueva_error_conserva_la_copia(sesion_agente):
    s = sesion_agente
    s.add(Universo(ticker="KEEP", nombre="Keep", fuente_fecha=date(2026, 1, 1)))
    s.flush()
    mala = [_fila("BAD TICKER")]
    r = universo_foto.refrescar_si_hay_foto_nueva(s, lambda: (1, HOY, mala))
    assert r["estado"] == "error" and "error" in r
    assert s.execute(text(
        "select ticker from agente.universo")).scalars().all() == ["KEEP"]
    assert s.execute(text("select 1")).scalar_one() == 1


def test_preparacion_emite_evento_universo_solo_si_refresca_o_falla(sesion_agente, monkeypatch):
    s = sesion_agente
    ej = Ejecucion(tarea="preparacion", fecha_ny=HOY)
    s.add(ej)
    s.flush()

    def preparar(respuesta):
        monkeypatch.setattr(universo_foto, "refrescar_si_hay_foto_nueva",
                            lambda sesion: respuesta)
        tareas.hacer_preparacion(s, ej, HOY)

    preparar({"estado": "al_dia", "fecha": HOY.isoformat()})
    assert s.execute(text(
        "select count(*) from agente.eventos where tipo = 'universo_foto'")).scalar_one() == 0
    preparar({"estado": "refrescado", "fecha": HOY.isoformat(), "filas": 2})
    preparar({"estado": "error", "error": "boom"})
    eventos = s.execute(text(
        "select datos from agente.eventos where tipo = 'universo_foto' order by id")
    ).scalars().all()
    assert eventos == [
        {"estado": "refrescado", "fecha": HOY.isoformat(), "filas": 2},
        {"estado": "error", "error": "boom"},
    ]
