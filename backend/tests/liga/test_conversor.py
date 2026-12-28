"""Conversor de idea a reglas: descarta lo que no existe, no redacta texto para la persona y
respeta los topes. Proveedor simulado, nunca IA real. Contra el Postgres de pruebas; se salta sin
`LIGA_TEST_DATABASE_URL`."""

from __future__ import annotations

import json
import os
import uuid
from datetime import UTC, datetime, timedelta

import pytest

psycopg = pytest.importorskip("psycopg")

from fastapi import HTTPException  # noqa: E402
from sqlalchemy import create_engine  # noqa: E402
from sqlalchemy.orm import sessionmaker  # noqa: E402

import app.db as app_db  # noqa: E402
import app.llm as app_llm  # noqa: E402
from app.liga import db as liga_db  # noqa: E402
from app.liga.ia import propuesta  # noqa: E402

URL = os.environ.get("LIGA_TEST_DATABASE_URL")
pytestmark = pytest.mark.skipif(not URL, reason="Sin BD de pruebas (LIGA_TEST_DATABASE_URL)")

_NADA = json.dumps({"reglas": [], "sin_aplicar": []})


class _FakeLLM:
    def __init__(self, contenido: str) -> None:
        self._contenido = contenido

    def chat(self, system: str, user: str, *, temperature: float = 0.0, top_p=None) -> str:  # noqa: ANN001
        return self._contenido


def _responder(monkeypatch, contenido: str) -> None:  # noqa: ANN001
    monkeypatch.setattr(app_llm, "get_llm", lambda **kwargs: _FakeLLM(contenido))


@pytest.fixture
def entorno(monkeypatch):  # noqa: ANN001, ANN201
    from app.config import settings

    motor = create_engine(URL.replace("postgresql://", "postgresql+psycopg://", 1))
    fabrica_sesion = sessionmaker(bind=motor)
    monkeypatch.setattr(app_db, "SessionLocal", fabrica_sesion)
    monkeypatch.setattr(app_db, "SessionLocalSistema", fabrica_sesion)
    monkeypatch.setattr(liga_db, "SessionLocal", fabrica_sesion)
    monkeypatch.setattr(settings, "enable_llm", True)

    cx = psycopg.connect(URL, autocommit=True)
    cx.execute("insert into liga.ajustes (clave, valor) values ('ia.conversor.activo', 'true')")

    fin = datetime.now(UTC) - timedelta(hours=1)
    fid = cx.execute(
        "insert into foto (alcance, inicio, fin, estado) values "
        "('nasdaq', %s, %s, 'completa') returning id",
        (fin - timedelta(hours=1), fin)).fetchone()[0]
    cx.execute(
        "insert into fundamentals_snapshot (ticker, captured_at, sector, industry, name, "
        "price, market_cap_usd, pe_trailing, high_52w, foto_id) values "
        "(%s, %s, %s, %s, %s, 180, 3e12, 30, 200, %s)",
        ("AAPL", fin, "Technology", "Consumer Electronics", "Apple Inc", fid))

    uid = uuid.uuid4()
    cx.execute("insert into auth.users (id, email, email_confirmed_at) values (%s, %s, now())",
              (uid, f"{uid.hex[:12]}@prueba.local"))

    try:
        yield cx, str(uid)
    finally:
        # `liga.auditoria` es de solo añadir (disparador `solo_anadir`): limpiar de pruebas
        # necesita saltárselo, nunca en producción.
        cx.execute("set session_replication_role = replica")
        cx.execute("delete from liga.auditoria where actor_id = %s", (uid,))
        cx.execute("set session_replication_role = origin")
        cx.execute("delete from llm_call where stage = 'liga_conversor'")
        cx.execute("delete from liga.estrategias where dueno_id = %s", (uid,))
        cx.execute("delete from fundamentals_snapshot where foto_id = %s", (fid,))
        cx.execute("delete from foto where id = %s", (fid,))
        cx.execute("delete from auth.users where id = %s", (uid,))
        cx.execute("delete from liga.ajustes where clave = 'ia.conversor.activo'")
        cx.close()
        motor.dispose()


def test_descarta_reglas_invalidas_y_conserva_las_validas(entorno, monkeypatch) -> None:  # noqa: ANN001
    _cx, uid = entorno
    _responder(monkeypatch, json.dumps({"reglas": [
        {"clave": "tamano", "params": {"desde": 10000}},
        {"clave": "no_existe", "params": {}},
        {"clave": "tamano", "params": {"desde": 10000}},
    ], "sin_aplicar": ["texto que la persona no escribió"]}))
    sugerencia, usos = propuesta.proponer(uid, "empresas grandes")
    assert (usos.mes, usos.quedan) == (1, 149)
    assert [r.clave for r in sugerencia.reglas] == ["tamano"]
    assert sugerencia.sin_aplicar == []


def _estrategia_de(cx, uid: str) -> str:  # noqa: ANN001
    return str(cx.execute(
        "insert into liga.estrategias (dueno_id, nombre, forma, dibujo, color1, color2) "
        "values (%s, 'Mía', 'escudo', 'liso', '#0B6E68', '#FFFFFF') returning id",
        (uuid.UUID(uid),)).fetchone()[0])


def test_gratis_y_pro_tienen_20_usos_por_estrategia(entorno, monkeypatch) -> None:  # noqa: ANN001
    cx, uid = entorno
    _responder(monkeypatch, _NADA)
    propia, otra = _estrategia_de(cx, uid), _estrategia_de(cx, uid)
    for _ in range(20):
        propuesta.proponer(uid, "algo", propia)
    with pytest.raises(HTTPException) as exc:
        propuesta.proponer(uid, "algo", propia)
    assert exc.value.status_code == 429 and "esta estrategia" in exc.value.detail
    _, usos = propuesta.proponer(uid, "algo", otra)           # otra estrategia, otro tope
    assert usos.quedan == 19

    cx.execute("insert into liga.planes_usuario (usuario_id, plan, origen) "
               "values (%s, 'pro', 'demo')", (uuid.UUID(uid),))
    with pytest.raises(HTTPException) as exc:
        propuesta.proponer(uid, "algo", propia)
    assert exc.value.status_code == 429 and "esta estrategia" in exc.value.detail
    _, usos = propuesta.proponer(uid, "algo", otra)
    assert usos.quedan == 18


def test_el_tope_del_mes_vale_para_toda_la_cuenta_y_una_estrategia_ajena_no_cuenta(  # noqa: ANN001
        entorno, monkeypatch) -> None:
    _cx, uid = entorno
    _responder(monkeypatch, _NADA)
    ajena = str(uuid.uuid4())
    for _ in range(150):
        propuesta.proponer(uid, "algo", ajena)                # sin estrategia propia: solo el mes
    with pytest.raises(HTTPException) as exc:
        propuesta.proponer(uid, "algo", ajena)
    assert exc.value.status_code == 429 and "este mes" in exc.value.detail


def test_interruptor_apagado_da_503(entorno, monkeypatch) -> None:  # noqa: ANN001
    cx, uid = entorno
    cx.execute("update liga.ajustes set valor = 'false' where clave = 'ia.conversor.activo'")
    _responder(monkeypatch, _NADA)
    with pytest.raises(HTTPException) as exc:
        propuesta.proponer(uid, "algo")
    assert exc.value.status_code == 503
