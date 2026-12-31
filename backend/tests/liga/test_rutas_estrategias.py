"""API de estrategias (`/liga`) contra el Postgres de pruebas (se salta sin
`LIGA_TEST_DATABASE_URL`). La foto y el escaneo se crean como sistema (psycopg directo, igual que
`test_liga_publico.py`); las peticiones pasan por un JWT verificado como el usuario, para que RLS
decida de verdad quién ve y quién toca qué. Al final se borra todo lo creado."""

from __future__ import annotations

import os
import time
import uuid
from datetime import UTC, datetime, timedelta
from decimal import Decimal

import pytest

from app.liga import rendimiento
from app.liga.motor.catalogo import regla_por_defecto

URL = os.environ.get("LIGA_TEST_DATABASE_URL")
pytestmark = pytest.mark.skipif(not URL, reason="Sin BD de pruebas (LIGA_TEST_DATABASE_URL)")

EMISOR = "https://proyecto.supabase.co"

RECETA_BASICA = {
    "reglas": [regla_por_defecto("sin_tabaco")], "excluidas": [], "pregunta": None,
    "pesos": {"negocio": 50, "precio": 0, "deuda": 0, "pronto": 0, "pregunta": 0},
    "n_empresas": 5, "reparto": "igual", "max_por_sector": 0,
}


@pytest.fixture
def api(monkeypatch):  # noqa: ANN001, ANN201
    psycopg = pytest.importorskip("psycopg")
    import jwt
    from cryptography.hazmat.primitives.asymmetric import ec
    from fastapi import FastAPI
    from fastapi.testclient import TestClient
    from sqlalchemy import create_engine
    from sqlalchemy.orm import sessionmaker

    import app.db as app_db
    from app import supabase_auth
    from app.liga import db as liga_db
    from app.liga.rutas import router

    clave = ec.generate_private_key(ec.SECP256R1())

    class _JWKS:
        def get_signing_key_from_jwt(self, _token):  # noqa: ANN001, ANN202
            return type("Clave", (), {"key": clave.public_key()})()

    monkeypatch.setattr(supabase_auth.settings, "supabase_url", EMISOR)
    monkeypatch.setattr(supabase_auth, "_cliente_jwks", lambda: _JWKS())

    motor = create_engine(URL.replace("postgresql://", "postgresql+psycopg://", 1))
    fabrica_sesion = sessionmaker(bind=motor)
    # `db_usuario`/`db_anon` leen `app.liga.db.SessionLocal`; los servicios de sistema de
    # `estrategias.py` (`fabrica_sistema`) importan `app.db.SessionLocal` en cada llamada: hacen
    # falta los dos parches para que ambos caminos usen la BD de pruebas.
    monkeypatch.setattr(liga_db, "SessionLocal", fabrica_sesion)
    monkeypatch.setattr(app_db, "SessionLocal", fabrica_sesion)
    monkeypatch.setattr(app_db, "SessionLocalSistema", fabrica_sesion)

    def token(uid: str, aal: str = "aal1") -> str:
        ahora = int(time.time())
        claims = {"sub": uid, "aud": "authenticated", "role": "authenticated",
                 "iss": EMISOR + "/auth/v1", "exp": ahora + 3600, "iat": ahora, "aal": aal}
        return jwt.encode(claims, clave, algorithm="ES256")

    def cab(uid: str, aal: str = "aal1") -> dict:
        return {"Authorization": f"Bearer {token(uid, aal)}"}

    from starlette.exceptions import HTTPException as StarletteHTTPException

    from app.main import translated_http_error

    app = FastAPI()
    app.include_router(router)
    # Como en producción: el usuario recibe el texto traducido, no el de la base de datos.
    app.add_exception_handler(StarletteHTTPException, translated_http_error)
    cliente = TestClient(app)

    cx = psycopg.connect(URL, autocommit=True)
    creado: dict[str, list] = {"usuarios": [], "fotos": [], "jornadas": [], "temporadas": []}

    def usuario(pro: bool = False) -> str:
        uid = uuid.uuid4()
        cx.execute("insert into auth.users (id, email, email_confirmed_at) values (%s, %s, now())",
                  (uid, f"{uid.hex[:12]}@prueba.local"))
        creado["usuarios"].append(uid)  # ya se limpia aunque falle lo de abajo
        if pro:
            cx.execute("insert into liga.planes_usuario (usuario_id, plan, origen) "
                      "values (%s, 'pro', 'demo')", (uid,))
        return str(uid)

    def foto_con_escaneo(empresas: list[tuple[str, str, str, tuple[int, int, int, int]]]
                         ) -> tuple[int, int]:
        fin = datetime.now(UTC) - timedelta(hours=1)
        fid = cx.execute(
            "insert into foto (alcance, inicio, fin, estado) values "
            "('nasdaq', %s, %s, 'completa') returning id",
            (fin - timedelta(hours=1), fin)).fetchone()[0]
        for t, sector, industria, _ in empresas:
            cx.execute(
                "insert into fundamentals_snapshot (ticker, captured_at, sector, industry, name, "
                "price, market_cap_usd, pe_trailing, high_52w, foto_id) values "
                "(%s, %s, %s, %s, %s, 50, 1e9, 15, 60, %s)",
                (t, fin, sector, industria, f"Empresa {t}", fid))
        scan_at = fin + timedelta(minutes=15)
        rid = cx.execute(
            "insert into scan_runs (scan_at, cadence, decide, foto_id) values "
            "(%s, 'decisión/full', true, %s) returning id", (scan_at, fid)).fetchone()[0]
        for t, _, _, notas in empresas:
            cx.execute(
                "insert into scan_audit (scan_at, ticker, scan_run_id, decide, jev_fundamentals, "
                "jev_valuation, jev_financing, jev_catalyst) values (%s,%s,%s,true,%s,%s,%s,%s)",
                (scan_at, t, rid, *notas))
        creado["fotos"].append(fid)
        return fid, rid

    def jornada_con_posicion(estrategia_id: str, receta_id: int, ticker: str, peso: str) -> None:
        tid = cx.execute(
            "insert into liga.temporadas (nombre, n_jornadas, cuenta, estado) values "
            "('T. de prueba', 12, true, 'en_juego') returning id").fetchone()[0]
        creado["temporadas"].append(tid)
        hoy = datetime.now(UTC).date()
        jid = cx.execute(
            "insert into liga.jornadas (temporada_id, numero, dia_base, dia_inicio, dia_fin, "
            "cierre_inscripcion, estado) values (%s, 1, %s, %s, %s, %s, 'formada') returning id",
            (tid, hoy - timedelta(days=1), hoy, hoy + timedelta(days=27),
             datetime.now(UTC) - timedelta(days=1))).fetchone()[0]
        creado["jornadas"].append(jid)
        iid = cx.execute(
            "insert into liga.inscripciones (jornada_id, estrategia_id, receta_id, estado) "
            "values (%s, %s, %s, 'formada') returning id", (jid, estrategia_id, receta_id)
        ).fetchone()[0]
        cx.execute("insert into liga.posiciones (inscripcion_id, ticker, peso) values (%s, %s, %s)",
                  (iid, ticker, peso))

    from app.liga.rendimiento import olvidar_ficha

    olvidar_ficha()

    try:
        yield cliente, cab, usuario, foto_con_escaneo, jornada_con_posicion, cx
    finally:
        cx.execute("set session_replication_role = replica")
        for uid in creado["usuarios"]:
            cx.execute("delete from liga.pruebas where usuario_id = %s", (uid,))
            cx.execute("update liga.estrategias set receta_id = null where dueno_id = %s", (uid,))
            cx.execute("delete from liga.recetas where estrategia_id in "
                      "(select id from liga.estrategias where dueno_id = %s)", (uid,))
        cx.execute("set session_replication_role = origin")
        for tid in creado["temporadas"]:
            cx.execute("delete from liga.inscripciones where jornada_id in "
                      "(select id from liga.jornadas where temporada_id = %s)", (tid,))
            cx.execute("delete from liga.jornadas where temporada_id = %s", (tid,))
            cx.execute("delete from liga.temporadas where id = %s", (tid,))
        for uid in creado["usuarios"]:
            cx.execute("delete from liga.estrategias where dueno_id = %s", (uid,))
            cx.execute("delete from liga.planes_usuario where usuario_id = %s", (uid,))
            cx.execute("delete from auth.users where id = %s", (uid,))
        for fid in creado["fotos"]:
            cx.execute("delete from scan_audit where scan_run_id in "
                      "(select id from scan_runs where foto_id = %s)", (fid,))
            cx.execute("delete from scan_runs where foto_id = %s", (fid,))
            cx.execute("delete from fundamentals_snapshot where foto_id = %s", (fid,))
            cx.execute("delete from foto where id = %s", (fid,))
        cx.close()
        motor.dispose()


def _crear(cliente, cab, uid: str, nombre: str = "Foso ancho") -> str:  # noqa: ANN001
    escudo = {"forma": "escudo", "dibujo": "liso", "color1": "#0B6E68", "color2": "#FFFFFF"}
    r = cliente.post("/liga/estrategias", json={"nombre": nombre, "escudo": escudo},
                     headers=cab(uid))
    assert r.status_code == 201, r.text
    return r.json()["id"]


def _receta(cliente, cab, uid: str, eid: str, **cambios) -> dict:  # noqa: ANN001
    body = {**RECETA_BASICA, **cambios}
    return cliente.post(f"/liga/estrategias/{eid}/receta", json=body, headers=cab(uid))


# ---- catálogo ------------------------------------------------------------------------------------


def test_catalogo_es_publico(api) -> None:  # noqa: ANN001
    cliente, *_ = api
    r = cliente.get("/liga/catalogo")
    assert r.status_code == 200
    cuerpo = r.json()
    assert cuerpo["version"] >= 1
    assert any(x["clave"] == "deuda" for x in cuerpo["reglas"])
    assert set(cuerpo["pesos"]["claves"]) == {"negocio", "precio", "deuda", "pronto", "pregunta"}
    reglas = {x["clave"]: x for x in cuerpo["reglas"]}
    crecimiento = next(p for p in reglas["crecen"]["parametros"]
                       if p["nombre"] == "crecimiento_pct")
    assert crecimiento["opcional"] is True and crecimiento["defecto"] == 5
    deuda = next(p for p in reglas["deuda"]["parametros"] if p["nombre"] == "anios")
    assert deuda["opcional"] is False


# ---- crear → receta → apuntar --------------------------------------------------------------------


def test_flujo_crear_receta_apuntar(api) -> None:  # noqa: ANN001
    cliente, cab, usuario, *_ = api
    uid = usuario()
    eid = _crear(cliente, cab, uid)
    assert cliente.get("/liga/estrategias", headers=cab(uid)).json()[0]["id"] == eid

    r = _receta(cliente, cab, uid, eid)
    assert r.status_code == 201, r.text
    receta = r.json()
    assert receta["n_empresas"] == 5 and receta["pesos"]["negocio"] == 50

    ficha = cliente.get(f"/liga/estrategias/{eid}", headers=cab(uid)).json()
    assert ficha["receta_id"] == receta["id"] and ficha["estado"] == "borrador"

    r = cliente.post(f"/liga/estrategias/{eid}/apuntar", headers=cab(uid))
    assert r.status_code == 200 and r.json()["estado"] == "apuntada"

    r = cliente.post(f"/liga/estrategias/{eid}/desapuntar", headers=cab(uid))
    assert r.status_code == 200 and r.json()["estado"] == "borrador"

    r = cliente.post(f"/liga/estrategias/{eid}/cada-dia-1", json={"opcion": "mantener"},
                     headers=cab(uid))
    assert r.status_code == 200 and r.json()["cada_dia_1"] == "mantener"

    # Borrar solo vale con un borrador; una vez apuntada, no.
    cliente.post(f"/liga/estrategias/{eid}/apuntar", headers=cab(uid))
    assert cliente.delete(f"/liga/estrategias/{eid}", headers=cab(uid)).status_code == 409
    cliente.post(f"/liga/estrategias/{eid}/desapuntar", headers=cab(uid))
    assert cliente.delete(f"/liga/estrategias/{eid}", headers=cab(uid)).status_code == 204
    assert cliente.get(f"/liga/estrategias/{eid}", headers=cab(uid)).status_code == 404


# ---- límites de plan y lo que es de Pro ----------------------------------------------------------


def test_hasta_diez_en_juego_para_todos(api) -> None:  # noqa: ANN001
    cliente, cab, usuario, *_ = api
    uid = usuario()
    for i in range(10):
        eid = _crear(cliente, cab, uid, f"E{i}")
        _receta(cliente, cab, uid, eid)
        r = cliente.post(f"/liga/estrategias/{eid}/apuntar", headers=cab(uid))
        assert r.status_code == 200, r.text

    once = _crear(cliente, cab, uid, "Once")
    _receta(cliente, cab, uid, once)
    r = cliente.post(f"/liga/estrategias/{once}/apuntar", headers=cab(uid))
    assert r.status_code == 422 and r.json()["detail"] == "Como mucho 10 estrategias en juego"


def test_la_estrategia_que_opta_al_premio_se_elige_por_la_api(api) -> None:  # noqa: ANN001
    cliente, cab, usuario, *_ = api
    pro = usuario(pro=True)
    primera, segunda, borrador = (_crear(cliente, cab, pro, n) for n in ("Una", "Dos", "Tres"))
    _receta(cliente, cab, pro, primera)
    assert cliente.post(f"/liga/estrategias/{primera}/apuntar",
                        headers=cab(pro)).status_code == 200

    def optan() -> list[str]:
        mias = cliente.get("/liga/estrategias", headers=cab(pro)).json()
        return [e["id"] for e in mias if e["opta_premio"]]

    assert optan() == [primera]
    # Con las dos en juego, la segunda no opta sola: se elige.
    _receta(cliente, cab, pro, segunda)
    assert cliente.post(f"/liga/estrategias/{segunda}/apuntar",
                        headers=cab(pro)).status_code == 200
    assert optan() == [primera]
    r = cliente.post(f"/liga/estrategias/{segunda}/premio", headers=cab(pro))
    assert r.status_code == 200 and optan() == [segunda]
    assert [e["id"] for e in r.json() if e["opta_premio"]] == [segunda]
    r = cliente.post(f"/liga/estrategias/{borrador}/premio", headers=cab(pro))
    assert r.status_code == 403 and "en juego" in r.json()["detail"]
    assert optan() == [segunda]


def test_la_pregunta_propia_y_publicar_son_de_todos(api) -> None:  # noqa: ANN001
    cliente, cab, usuario, *_ = api
    gratis = usuario()
    eid = _crear(cliente, cab, gratis)
    r = _receta(cliente, cab, gratis, eid, pregunta="¿Tiene ventaja?",
               pesos={"negocio": 30, "precio": 0, "deuda": 0, "pronto": 0, "pregunta": 30})
    assert r.status_code == 201, r.text

    r = cliente.patch(f"/liga/estrategias/{eid}", json={"visibilidad": "publicada",
                                                        "declara_posiciones": "no"},
                      headers=cab(gratis))
    assert r.status_code == 200, r.text

    pro = usuario(pro=True)
    eid_pro = _crear(cliente, cab, pro, "Con pregunta")
    r = _receta(cliente, cab, pro, eid_pro, pregunta="¿Tiene ventaja?",
               pesos={"negocio": 30, "precio": 0, "deuda": 0, "pronto": 0, "pregunta": 30})
    assert r.status_code == 201, r.text
    r = cliente.patch(f"/liga/estrategias/{eid_pro}", json={"visibilidad": "publicada",
                                                            "declara_posiciones": "no"},
                      headers=cab(pro))
    assert r.status_code == 200, r.text


def test_preview_exige_cuenta_activa_y_vale_para_la_pregunta_de_cualquiera(api) -> None:  # noqa: ANN001
    cliente, cab, usuario, foto_con_escaneo, _jornada, cx = api
    foto_con_escaneo(_EMPRESAS)
    cuerpo = {
        **RECETA_BASICA,
        "pregunta": "¿Tiene ventaja competitiva?",
        "pesos": {"negocio": 30, "precio": 0, "deuda": 0, "pronto": 0, "pregunta": 30},
    }

    assert cliente.post("/liga/seleccion/preview", json=RECETA_BASICA).status_code == 401

    # A cryptographically valid JWT for a deleted/non-created account is not a player identity.
    sin_perfil = str(uuid.uuid4())
    assert cliente.post("/liga/seleccion/preview", json=RECETA_BASICA,
                        headers=cab(sin_perfil)).status_code == 403

    suspendido = usuario()
    cx.execute("delete from liga.roles_usuario where usuario_id = %s and rol = 'usuario'",
               (suspendido,))
    assert cliente.post("/liga/seleccion/preview", json=RECETA_BASICA,
                        headers=cab(suspendido)).status_code == 403

    for cuenta in (usuario(), usuario(pro=True)):
        r = cliente.post("/liga/seleccion/preview", json=cuerpo, headers=cab(cuenta))
        assert r.status_code == 200, r.text
        vista = r.json()
        assert vista["estado"] == "incompleto" and vista["sin_respuesta"] == len(_EMPRESAS)
        assert vista["seleccionadas"] == 0


# ---- otro no puede leer ni tocar lo que no es suyo (IDOR) ----------------------------------------


def test_otro_usuario_no_lee_ni_toca_mi_borrador(api) -> None:  # noqa: ANN001
    cliente, cab, usuario, *_ = api
    a, b = usuario(), usuario()
    eid = _crear(cliente, cab, a)
    _receta(cliente, cab, a, eid)

    assert cliente.get(f"/liga/estrategias/{eid}", headers=cab(b)).status_code == 404
    assert cliente.patch(f"/liga/estrategias/{eid}", json={"nombre": "Robada"},
                         headers=cab(b)).status_code == 404
    assert cliente.delete(f"/liga/estrategias/{eid}", headers=cab(b)).status_code in (403, 404)
    r = _receta(cliente, cab, b, eid)
    assert r.status_code == 403, r.text
    assert cliente.post(f"/liga/estrategias/{eid}/apuntar", headers=cab(b)).status_code == 404

    # Sigue intacta para su dueña.
    assert cliente.get(f"/liga/estrategias/{eid}", headers=cab(a)).status_code == 200


# ---- exclusiones crean versión nueva -------------------------------------------------------------


def test_excluir_crea_una_version_nueva_de_la_receta(api) -> None:  # noqa: ANN001
    cliente, cab, usuario, *_ = api
    uid = usuario()
    eid = _crear(cliente, cab, uid)
    r1 = _receta(cliente, cab, uid, eid).json()

    r = cliente.post(f"/liga/estrategias/{eid}/exclusiones/zqx", headers=cab(uid))
    assert r.status_code == 200, r.text
    r2 = r.json()
    assert r2["id"] != r1["id"] and r2["excluidas"] == ["ZQX"]

    # Repetir la misma exclusión no crea una tercera versión.
    r = cliente.post(f"/liga/estrategias/{eid}/exclusiones/ZQX", headers=cab(uid))
    assert r.json()["id"] == r2["id"]

    r = cliente.delete(f"/liga/estrategias/{eid}/exclusiones/zqx", headers=cab(uid))
    assert r.status_code == 200
    r3 = r.json()
    assert r3["id"] not in (r1["id"], r2["id"]) and r3["excluidas"] == []


# ---- «ver qué entraría hoy», su histórico, «por qué» y el buscador -------------------------------


_EMPRESAS = [
    ("ZPA", "Technology", "Software - Application", (900, 800, 700, 600)),
    ("ZPB", "Healthcare", "Biotechnology", (850, 750, 650, 550)),
    ("ZPC", "Energy", "Oil & Gas E&P", (800, 700, 600, 500)),
    ("ZPD", "Industrials", "Airlines", (750, 650, 550, 450)),
    ("ZPE", "Utilities", "Utilities - Regulated Electric", (700, 600, 500, 400)),
]


def test_preview_da_las_cuatro_notas_de_cada_elegida(api) -> None:  # noqa: ANN001
    cliente, cab, usuario, foto_con_escaneo, _jornada, _cx = api
    foto_con_escaneo(_EMPRESAS)
    r = cliente.post("/liga/seleccion/preview", json=RECETA_BASICA, headers=cab(usuario()))
    assert r.status_code == 200, r.text
    primera = r.json()["elegidas"][0]
    # Jev puntúa de 0 a 9; la vista las da en la escala de la nota final, de 0 a 100.
    assert primera["ticker"] == "ZPA"
    assert primera["notas"] == {"negocio": 100, "precio": 89, "deuda": 78, "pronto": 67}


def test_prueba_por_que_y_buscador(api) -> None:  # noqa: ANN001
    cliente, cab, usuario, foto_con_escaneo, _jornada, _cx = api
    foto_id, scan_id = foto_con_escaneo(_EMPRESAS)
    uid = usuario()
    eid = _crear(cliente, cab, uid)
    _receta(cliente, cab, uid, eid, n_empresas=3)

    r = cliente.post(f"/liga/estrategias/{eid}/pruebas", headers=cab(uid))
    assert r.status_code == 200, r.text
    prueba = r.json()
    assert (prueba["foto_id"], prueba["scan_run_id"]) == (foto_id, scan_id)
    assert [e["ticker"] for e in prueba["elegidas"]] == ["ZPA", "ZPB", "ZPC"]
    assert prueba["evaluadas"] == len(_EMPRESAS) and prueba["pasan"] == len(_EMPRESAS)

    r2 = cliente.get(f"/liga/pruebas/{prueba['id']}", headers=cab(uid))
    assert r2.status_code == 200 and r2.json()["elegidas"] == prueba["elegidas"]

    otro = usuario()
    assert cliente.get(f"/liga/pruebas/{prueba['id']}", headers=cab(otro)).status_code == 404

    r = cliente.get(f"/liga/estrategias/{eid}/por-que/ZPD", headers=cab(uid))
    assert r.status_code == 200
    assert "entran las 3 primeras" in r.json()["motivo"]

    r = cliente.get("/liga/universo/buscar", params={"q": "ZP"}, headers=cab(uid))
    assert r.status_code == 200
    tickers = {f["ticker"] for f in r.json()}
    assert tickers == {t for t, *_ in _EMPRESAS}
    assert set(r.json()[0]) == {"ticker", "nombre", "sector", "corto"}


def test_buscador_pone_primero_el_ticker_exacto(api) -> None:  # noqa: ANN001
    cliente, cab, usuario, foto_con_escaneo, _jornada, _cx = api
    foto_con_escaneo([(t, "Technology", "Software - Application", (900, 800, 700, 600))
                      for t in ("AZQ", "BZQ", "CZQ", "ZQ", "ZQB")])
    r = cliente.get("/liga/universo/buscar", params={"q": "zq"}, headers=cab(usuario()))
    assert [f["ticker"] for f in r.json()] == ["ZQ", "ZQB", "AZQ", "BZQ", "CZQ"]


# ---- ficha: qué ve cada uno ----------------------------------------------------------------------


def test_ventana_de_cambios_por_la_api(api) -> None:  # noqa: ANN001
    cliente, cab, usuario, foto_con_escaneo, _jornada, cx = api
    uid = usuario()
    eid = _crear(cliente, cab, uid)
    receta = _receta(cliente, cab, uid, eid).json()
    assert cliente.post(f"/liga/estrategias/{eid}/apuntar", headers=cab(uid)).status_code == 200
    assert cliente.get("/liga/estrategias/ventana", headers=cab(uid)).json() == []

    # Una jornada ya formada cuyo corte pasó y que empieza mañana, con los cierres del día base.
    foto_id, scan_id = foto_con_escaneo(_EMPRESAS)
    hoy = datetime.now(UTC).date()
    tid = cx.execute("insert into liga.temporadas (nombre, n_jornadas, cuenta, estado) values "
                     "('T. de ventana', 12, true, 'en_juego') returning id").fetchone()[0]
    jid = cx.execute(
        "insert into liga.jornadas (temporada_id, numero, dia_base, dia_inicio, dia_fin, "
        "cierre_inscripcion, estado, foto_id, scan_run_id) "
        "values (%s, 1, %s, %s, %s, %s, 'formada', %s, %s) returning id",
        (tid, hoy, hoy + timedelta(days=1), hoy + timedelta(days=28),
         datetime.now(UTC) - timedelta(hours=1), foto_id, scan_id)).fetchone()[0]
    siguiente = cx.execute(
        "insert into liga.jornadas (temporada_id, numero, dia_base, dia_inicio, dia_fin, "
        "cierre_inscripcion, estado) values (%s, 2, %s, %s, %s, %s, 'programada') returning id",
        (tid, hoy + timedelta(days=7), hoy + timedelta(days=8), hoy + timedelta(days=35),
         datetime.now(UTC) + timedelta(days=7))).fetchone()[0]
    iid = cx.execute("insert into liga.inscripciones (jornada_id, estrategia_id, receta_id, "
                     "estado) values (%s, %s, %s, 'formada') returning id",
                     (jid, eid, receta["id"])).fetchone()[0]
    for t, *_ in _EMPRESAS:
        cx.execute("insert into liga.posiciones (inscripcion_id, ticker, peso) values (%s, %s, 20)",
                   (iid, t))
        cx.execute("insert into precio_cierre (ticker, dia, cierre, fuente) "
                   "values (%s, %s, 50, 'prueba')", (t, hoy))

    def posiciones() -> set[str]:
        return {f[0] for f in cx.execute(
            "select ticker from liga.posiciones where inscripcion_id = %s", (iid,)).fetchall()}

    try:
        [v] = cliente.get("/liga/estrategias/ventana", headers=cab(uid)).json()
        assert (v["estrategia_id"], v["fase"], v["quitadas_formacion"]) == (eid, "cambios", [])
        assert {e["ticker"] for e in v["cartera"]} == {t for t, *_ in _EMPRESAS}
        assert {e["nombre"] for e in v["cartera"]} == {f"Empresa {t}" for t, *_ in _EMPRESAS}
        assert v["quitadas"] == []
        # En la ventana, editar la receta en serio rehace la cartera en vez de rechazarse.
        assert _receta(cliente, cab, uid, eid).status_code == 201
        assert posiciones() == {t for t, *_ in _EMPRESAS}
        assert cliente.post(f"/liga/estrategias/{eid}/cada-dia-1", json={"opcion": "mantener"},
                            headers=cab(uid)).status_code == 200

        r = cliente.post(f"/liga/estrategias/{eid}/exclusiones/zpa", headers=cab(uid))
        assert r.status_code == 200, r.text
        assert r.json()["excluidas"] == ["ZPA"]
        assert posiciones() == {"ZPB", "ZPC", "ZPD", "ZPE"}
        [v] = cliente.get("/liga/estrategias/ventana", headers=cab(uid)).json()
        assert v["quitadas_formacion"] == []           # la de la formación sigue sin quitadas
        assert v["quitadas"] == [{"ticker": "ZPA", "nombre": "Empresa ZPA",
                                  "corto": "Empresa ZPA"}]
        assert {e["ticker"] for e in v["cartera"]} == {"ZPB", "ZPC", "ZPD", "ZPE"}

        r = cliente.post(f"/liga/estrategias/{eid}/formacion/volver", headers=cab(uid))
        assert r.status_code == 200 and r.json()["id"] == receta["id"]
        assert posiciones() == {t for t, *_ in _EMPRESAS}
        # Otro usuario no toca la estrategia ajena.
        otro = usuario()
        assert cliente.post(f"/liga/estrategias/{eid}/formacion/volver",
                            headers=cab(otro)).status_code == 404
    finally:
        cx.execute("delete from precio_cierre where dia = %s and fuente = 'prueba'", (hoy,))
        cx.execute("delete from liga.inscripciones where jornada_id = %s", (jid,))
        cx.execute("delete from liga.jornadas where id = %s", (jid,))
        cx.execute("delete from liga.jornadas where id = %s", (siguiente,))
        cx.execute("delete from liga.temporadas where id = %s", (tid,))


def test_editar_receta_y_cada_dia_1_en_ventana_atomicos_y_cruce_plazo(
        api, monkeypatch) -> None:  # noqa: ANN001
    """Punto 3 y 8: edición atómica (o ambos o ninguno), cruce de plazo guarda para la siguiente
    jornada con 201/200 sin tocar cartera, dos ediciones simultáneas cuadran y desapuntar se
    rechaza igual que una formada."""
    from concurrent.futures import ThreadPoolExecutor

    from fastapi import HTTPException

    from app.liga import cambios

    cliente, cab, usuario, foto_con_escaneo, _jornada, cx = api
    uid = usuario()
    eid = _crear(cliente, cab, uid)
    receta = _receta(cliente, cab, uid, eid, n_empresas=5).json()
    assert cliente.post(f"/liga/estrategias/{eid}/apuntar", headers=cab(uid)).status_code == 200
    foto_id, scan_id = foto_con_escaneo(_EMPRESAS)
    hoy = datetime.now(UTC).date()
    tid = cx.execute("insert into liga.temporadas (nombre, n_jornadas, cuenta, estado) values "
                     "('T. atómica', 12, true, 'en_juego') returning id").fetchone()[0]
    jid = cx.execute(
        "insert into liga.jornadas (temporada_id, numero, dia_base, dia_inicio, dia_fin, "
        "cierre_inscripcion, estado, foto_id, scan_run_id) "
        "values (%s, 1, %s, %s, %s, %s, 'formada', %s, %s) returning id",
        (tid, hoy, hoy + timedelta(days=1), hoy + timedelta(days=28),
         datetime.now(UTC) - timedelta(hours=1), foto_id, scan_id)).fetchone()[0]
    siguiente = cx.execute(
        "insert into liga.jornadas (temporada_id, numero, dia_base, dia_inicio, dia_fin, "
        "cierre_inscripcion, estado) values (%s, 2, %s, %s, %s, %s, 'programada') returning id",
        (tid, hoy + timedelta(days=7), hoy + timedelta(days=8), hoy + timedelta(days=35),
         datetime.now(UTC) + timedelta(days=7))).fetchone()[0]
    cx.execute("update liga.estrategias set estado = 'jugando' where id = %s", (eid,))
    iid = cx.execute("insert into liga.inscripciones (jornada_id, estrategia_id, receta_id, "
                     "estado) values (%s, %s, %s, 'formada') returning id",
                     (jid, eid, receta["id"])).fetchone()[0]
    for t, *_ in _EMPRESAS:
        cx.execute("insert into liga.posiciones (inscripcion_id, ticker, peso) values (%s, %s, 20)",
                   (iid, t))
        cx.execute("insert into precio_cierre (ticker, dia, cierre, fuente) "
                   "values (%s, %s, 50, 'prueba')", (t, hoy))

    def estado():  # noqa: ANN202
        er = cx.execute("select receta_id, cada_dia_1 from liga.estrategias where id = %s",
                        (eid,)).fetchone()
        ir = cx.execute("select receta_id from liga.inscripciones where id = %s", (iid,)).fetchone()
        pos = {f[0] for f in cx.execute(
            "select ticker from liga.posiciones where inscripcion_id = %s", (iid,)).fetchall()}
        n_rec = cx.execute("select count(*) from liga.recetas where estrategia_id = %s",
                           (eid,)).fetchone()[0]
        return er[0], er[1], ir[0], pos, n_rec

    try:
        antes = estado()
        # 1) Fallo al reconstruir (503 precios): ni receta nueva ni cambio en cartera ni cada_dia_1.
        orig_cartera = cambios._cartera

        def falla_precios(*_a, **_kw):  # noqa: ANN002, ANN003, ANN202
            raise HTTPException(503, "sin precios")

        monkeypatch.setattr(cambios, "_cartera", falla_precios)
        assert _receta(cliente, cab, uid, eid, n_empresas=3).status_code == 503
        assert estado() == antes
        assert cliente.post(f"/liga/estrategias/{eid}/cada-dia-1", json={"opcion": "mantener"},
                            headers=cab(uid)).status_code == 503
        assert estado() == antes
        monkeypatch.setattr(cambios, "_cartera", orig_cartera)

        # 2) Cruce de plazo tras el bloqueo: guarda para la siguiente ronda (201/200),
        # cartera intacta.
        orig_plazo = cambios._plazo_de
        monkeypatch.setattr(cambios, "_plazo_de",
                            lambda _j: datetime.now(UTC) - timedelta(seconds=1))
        r_rec = _receta(cliente, cab, uid, eid, n_empresas=3)
        assert r_rec.status_code == 201, r_rec.text
        er, c1, ir, pos, n_rec = estado()
        assert er == r_rec.json()["id"] and er != antes[0]
        assert ir == antes[2] and pos == antes[3] and n_rec == antes[4] + 1
        r_c1 = cliente.post(f"/liga/estrategias/{eid}/cada-dia-1", json={"opcion": "mantener"},
                            headers=cab(uid))
        assert r_c1.status_code == 200, r_c1.text
        assert estado()[1] == "mantener" and estado()[2] == antes[2] and estado()[3] == antes[3]
        monkeypatch.setattr(cambios, "_plazo_de", orig_plazo)

        # Volver a estado consistente antes de probar concurrencia.
        cx.execute("update liga.estrategias set receta_id = %s, cada_dia_1 = 'revisar' "
                   "where id = %s", (antes[0], eid))

        # 3) Dos ediciones simultáneas terminan con receta y cartera cuadradas.
        def editar(n):  # noqa: ANN001, ANN202
            return _receta(cliente, cab, uid, eid, n_empresas=n)

        with ThreadPoolExecutor(max_workers=2) as pool:
            f1 = pool.submit(editar, 3)
            f2 = pool.submit(editar, 5)
            r1, r2 = f1.result(), f2.result()
        assert r1.status_code == 201 and r2.status_code == 201
        er_fin, _, ir_fin, pos_fin, _ = estado()
        assert er_fin == ir_fin
        n_esperado = cx.execute("select n_empresas from liga.recetas where id = %s",
                                (er_fin,)).fetchone()[0]
        assert len(pos_fin) == n_esperado

        # 4) Desapuntar y borrar una en juego siguen rechazados (403 / 409).
        assert cliente.post(f"/liga/estrategias/{eid}/desapuntar",
                            headers=cab(uid)).status_code == 403
        assert cliente.delete(f"/liga/estrategias/{eid}", headers=cab(uid)).status_code == 409
    finally:
        cx.execute("delete from precio_cierre where dia = %s and fuente = 'prueba'", (hoy,))
        cx.execute("delete from liga.inscripciones where jornada_id = %s", (jid,))
        cx.execute("delete from liga.jornadas where id = %s", (jid,))
        cx.execute("delete from liga.jornadas where id = %s", (siguiente,))
        cx.execute("delete from liga.temporadas where id = %s", (tid,))


def _foto_para(cx, creado, empresas):  # noqa: ANN001, ANN202
    fin = datetime.now(UTC) - timedelta(hours=1)
    fid = cx.execute(
        "insert into foto (alcance, inicio, fin, estado) values ('nasdaq', %s, %s, 'completa') "
        "returning id", (fin - timedelta(hours=1), fin)).fetchone()[0]
    creado["fotos"].append(fid)
    for t, nombre in empresas:
        cx.execute(
            "insert into fundamentals_snapshot (ticker, captured_at, sector, industry, name, "
            "price, market_cap_usd, pe_trailing, high_52w, foto_id) "
            "values (%s, %s, 'Technology', 'Software', %s, 50, 1e9, 15, 60, %s)",
            (t, fin, nombre, fid))
    rid = cx.execute(
        "insert into scan_runs (scan_at, cadence, decide, foto_id) values "
        "(%s, 'decisión/full', true, %s) returning id", (fin + timedelta(minutes=15), fid),
    ).fetchone()[0]
    for t, _nombre in empresas:
        cx.execute(
            "insert into scan_audit (scan_at, ticker, scan_run_id, decide, jev_fundamentals, "
            "jev_valuation, jev_financing, jev_catalyst) "
            "values (%s, %s, %s, true, 9, 8, 7, 6)", (fin + timedelta(minutes=15), t, rid))
    return fid, rid


def _temporada(cx, creado):  # noqa: ANN001, ANN202
    tid = cx.execute(
        "insert into liga.temporadas (nombre, n_jornadas, cuenta, estado) values "
        "('T. sonda', 12, true, 'en_juego') returning id").fetchone()[0]
    creado["temporadas"].append(tid)
    return tid


def _contar(cliente, cab, uid):  # noqa: ANN001, ANN202
    from sqlalchemy import event
    from sqlalchemy.engine import Engine

    sentencias: list[str] = []
    activo = {"si": False}

    def cuenta(conn, cursor, sentencia, params, context, many):  # noqa: ANN001, ANN002, ANN003, ANN202
        if activo["si"]:
            sentencias.append(sentencia)

    event.listen(Engine, "before_cursor_execute", cuenta)
    try:
        activo["si"] = True
        r = cliente.get("/liga/estrategias/ventana", headers=cab(uid))
    finally:
        activo["si"] = False
        event.remove(Engine, "before_cursor_execute", cuenta)
    return r, sentencias


def _empresa_esperada(ticker: str, nombre: str) -> dict:
    return {"ticker": ticker, "nombre": nombre, "sector": "Technology",
            "peso": "20.0000", "corto": nombre}


def _iso(instante: datetime) -> str:
    return instante.isoformat().replace("+00:00", "Z")


def test_ventana_respuesta_y_consultas(api) -> None:  # noqa: ANN001
    import json
    from zoneinfo import ZoneInfo

    cliente, cab, usuario, _foto, _jornada, cx = api
    hoy = datetime.now(UTC).date()
    creado = {"fotos": [], "temporadas": []}
    jornadas: list[int] = []

    def apuntada(uid, nombre, **kw):  # noqa: ANN001, ANN202
        eid = _crear(cliente, cab, uid, nombre)
        rec = _receta(cliente, cab, uid, eid, **kw).json()
        assert cliente.post(f"/liga/estrategias/{eid}/apuntar",
                            headers=cab(uid)).status_code == 200
        return eid, rec["id"]

    try:
        # 0 estrategias y sin ventana
        u0 = usuario()
        assert cliente.get("/liga/estrategias/ventana", headers=cab(u0)).content == b"[]"
        u1 = usuario()
        apuntada(u1, "Sin ventana")
        assert cliente.get("/liga/estrategias/ventana", headers=cab(u1)).content == b"[]"

        foto_id, scan_id = _foto_para(cx, creado, [(t, f"Empresa {t}") for t, *_ in _EMPRESAS])
        tid = _temporada(cx, creado)
        ahora = datetime.now(UTC)

        def jornada(numero, estado, dia_base, dia_inicio, cierre, foto=None, scan=None):  # noqa: ANN001, ANN202
            jid = cx.execute(
                "insert into liga.jornadas (temporada_id, numero, dia_base, dia_inicio, dia_fin, "
                "cierre_inscripcion, estado, foto_id, scan_run_id) "
                "values (%s,%s,%s,%s,%s,%s,%s,%s,%s) returning id",
                (tid, numero, dia_base, dia_inicio, dia_inicio + timedelta(days=7), cierre,
                 estado, foto, scan)).fetchone()[0]
            jornadas.append(jid)
            return jid

        def inscripcion(jid, eid, rid, tickers):  # noqa: ANN001, ANN202
            iid = cx.execute(
                "insert into liga.inscripciones (jornada_id, estrategia_id, receta_id, estado) "
                "values (%s,%s,%s,'formada') returning id", (jid, eid, rid)).fetchone()[0]
            for t in tickers:
                cx.execute("insert into liga.posiciones (inscripcion_id, ticker, peso) "
                           "values (%s,%s,20)", (iid, t))
            return iid

        # Formando: programada con corte pasado, abre mañana
        uf = usuario()
        ef, _rf = apuntada(uf, "Formando")
        jform = jornada(11, "programada", hoy, hoy + timedelta(days=1),
                        ahora - timedelta(hours=1))
        from datetime import time as _hora
        cierra_manana = _iso(datetime.combine(hoy + timedelta(days=1), _hora(9),
                                              ZoneInfo("America/New_York")).astimezone(UTC))
        esperado_formando = [{"estrategia_id": ef, "fase": "formando", "jornada_id": jform,
                              "cierra": cierra_manana, "cartera": [], "quitadas": [],
                              "quitadas_formacion": [], "proxima": None, "motivos": {}}]
        respuesta = cliente.get("/liga/estrategias/ventana", headers=cab(uf))
        assert respuesta.content == json.dumps(
            esperado_formando, separators=(",", ":"), ensure_ascii=False).encode()
        cx.execute("delete from liga.jornadas where id = %s", (jform,))
        jornadas.remove(jform)

        # Cambios con 2 y 5 estrategias compartiendo jornada formada. Las estrategias se
        # apuntan antes de crear la jornada: apuntarlas con ella ya formada las metería al
        # momento (entrada tardía) y esta prueba escribe las inscripciones a mano.
        grupos: list[tuple] = []
        for n, etiqueta in ((2, "DOS"), (5, "CINCO")):
            u = usuario()
            ids_cambios: list[str] = []
            rids: list[str] = []
            for i in range(n):
                eid, rid = apuntada(u, f"Cambios {etiqueta} {i}",
                                    excluidas=["ZPA"] if i == 0 else [])
                ids_cambios.append(eid)
                rids.append(rid)
            grupos.append((n, etiqueta, u, ids_cambios, rids))
        jcamb = jornada(12, "formada", hoy, hoy + timedelta(days=1),
                        ahora - timedelta(hours=1), foto_id, scan_id)
        conteos: dict[str, int] = {}
        for _n, etiqueta, u, ids_cambios, rids in grupos:
            for i, (eid, rid) in enumerate(zip(ids_cambios, rids, strict=True)):
                todas = [t for t, *_ in _EMPRESAS]
                tickers = todas[1:] if i == 0 else todas[:3]
                inscripcion(jcamb, eid, rid, tickers)
            r, sentencias = _contar(cliente, cab, u)
            conteos[etiqueta] = len(sentencias)
            esperado_cambios = []
            for i, eid in enumerate(ids_cambios):
                if i == 0:
                    cartera = [_empresa_esperada(t, f"Empresa {t}") for t, *_ in _EMPRESAS[1:]]
                    quitadas = [{"ticker": "ZPA", "nombre": "Empresa ZPA", "corto": "Empresa ZPA"}]
                    quitadas_formacion = ["ZPA"]
                else:
                    cartera = [_empresa_esperada(t, f"Empresa {t}") for t, *_ in _EMPRESAS[:3]]
                    quitadas, quitadas_formacion = [], []
                esperado_cambios.append({
                    "estrategia_id": eid, "fase": "cambios", "jornada_id": jcamb,
                    "cierra": cierra_manana, "cartera": cartera, "quitadas": quitadas,
                    "quitadas_formacion": quitadas_formacion, "proxima": None, "motivos": {}})
            assert r.status_code == 200, r.text
            assert r.content == json.dumps(
                esperado_cambios, separators=(",", ":"), ensure_ascii=False).encode()
        # El número de consultas no crece con el número de estrategias y baja de las 16.
        assert conteos["DOS"] <= 16, conteos
        assert conteos["CINCO"] == conteos["DOS"], conteos
        cx.execute("delete from liga.inscripciones where jornada_id = %s", (jcamb,))
        cx.execute("delete from liga.jornadas where id = %s", (jcamb,))
        jornadas.remove(jcamb)

        # Siguiente sin escaneo nuevo y con escaneo nuevo (mantener)
        jant = jornada(13, "formada", hoy - timedelta(days=7), hoy - timedelta(days=6),
                       ahora - timedelta(days=7), foto_id, scan_id)
        us = usuario()
        es, rs = apuntada(us, "Siguiente")
        inscripcion(jant, es, rs, ["ZPA", "ZPB"])
        jsig = jornada(14, "programada", hoy + timedelta(days=7), hoy + timedelta(days=8),
                       ahora + timedelta(days=7))
        cierre_sig = ahora + timedelta(days=7)
        esperado_sig = [{"estrategia_id": es, "fase": "siguiente", "jornada_id": jsig,
                         "cierra": _iso(cierre_sig),
                         "cartera": [_empresa_esperada("ZPA", "Empresa ZPA"),
                                     _empresa_esperada("ZPB", "Empresa ZPB")],
                         "quitadas": [], "quitadas_formacion": [], "proxima": None, "motivos": {}}]
        respuesta = cliente.get("/liga/estrategias/ventana", headers=cab(us))
        assert respuesta.content == json.dumps(
            esperado_sig, separators=(",", ":"), ensure_ascii=False).encode()
        foto2, scan2 = _foto_para(cx, creado, [("ZPA", "Zeta Dos"), ("ZPB", "Zeta Be Dos"),
                                               ("ZPC", "Zeta Ce Dos")])
        cx.execute("update liga.jornadas set foto_id = %s, scan_run_id = %s where id = %s",
                   (foto2, scan2, jsig))
        esperado_sig[0]["proxima"] = [_empresa_esperada("ZPA", "Zeta Dos"),
                                      _empresa_esperada("ZPB", "Zeta Be Dos"),
                                      _empresa_esperada("ZPC", "Zeta Ce Dos")]
        respuesta = cliente.get("/liga/estrategias/ventana", headers=cab(us))
        assert respuesta.content == json.dumps(
            esperado_sig, separators=(",", ":"), ensure_ascii=False).encode()
        # mantener: la siguiente copia la cartera actual
        cliente.post(f"/liga/estrategias/{es}/cada-dia-1", json={"opcion": "mantener"},
                     headers=cab(us))
        esperado_sig[0]["proxima"] = [_empresa_esperada("ZPA", "Zeta Dos"),
                                      _empresa_esperada("ZPB", "Zeta Be Dos")]
        respuesta = cliente.get("/liga/estrategias/ventana", headers=cab(us))
        assert respuesta.content == json.dumps(
            esperado_sig, separators=(",", ":"), ensure_ascii=False).encode()
    finally:
        for jid in jornadas:
            cx.execute("delete from liga.inscripciones where jornada_id = %s", (jid,))
            cx.execute("delete from liga.jornadas where id = %s", (jid,))
        for fid in creado["fotos"]:
            cx.execute("delete from scan_audit where scan_run_id in "
                       "(select id from scan_runs where foto_id = %s)", (fid,))
            cx.execute("delete from scan_runs where foto_id = %s", (fid,))
            cx.execute("delete from fundamentals_snapshot where foto_id = %s", (fid,))
            cx.execute("delete from foto where id = %s", (fid,))
        for tid in creado["temporadas"]:
            cx.execute("delete from liga.jornadas where temporada_id = %s", (tid,))
            cx.execute("delete from liga.temporadas where id = %s", (tid,))


def test_avisos_por_la_api_son_de_la_cuenta(api, monkeypatch) -> None:  # noqa: ANN001
    cliente, cab, usuario, *_ = api
    from app import push

    monkeypatch.setattr(push.settings, "vapid_public_key", "clave-publica")
    uid, otro = usuario(), usuario()
    assert cliente.get("/liga/avisos").status_code == 401
    assert cliente.get("/liga/avisos/clave", headers=cab(uid)).json() == {"key": "clave-publica"}
    assert cliente.get("/liga/avisos", headers=cab(uid)).json() == {
        "dispositivos": [], "maximo": 5, "resumen_correo": True}

    sub = {"endpoint": f"https://fcm.googleapis.com/fcm/send/{uuid.uuid4().hex}",
           "keys": {"p256dh": "p", "auth": "a"}}
    r = cliente.post("/liga/avisos/suscribir", json=sub, headers=cab(uid))
    assert r.status_code == 200 and r.json()["dispositivos"] == [sub["endpoint"]]
    malo = {"endpoint": "https://169.254.169.254/x", "keys": {"p256dh": "p", "auth": "a"}}
    assert cliente.post("/liga/avisos/suscribir", json=malo, headers=cab(uid)).status_code == 422

    # Otro navegador no puede dar de baja el dispositivo ajeno; el dueño sí.
    r = cliente.post("/liga/avisos/baja", json={"endpoint": sub["endpoint"]}, headers=cab(otro))
    assert r.json()["dispositivos"] == []
    assert cliente.get("/liga/avisos", headers=cab(uid)).json()["dispositivos"] == [sub["endpoint"]]
    r = cliente.post("/liga/avisos/baja", json={"endpoint": sub["endpoint"]}, headers=cab(uid))
    assert r.json()["dispositivos"] == []


def test_ficha_segun_quien_mira(api) -> None:  # noqa: ANN001
    cliente, cab, usuario, foto_con_escaneo, jornada_con_posicion, cx = api
    foto_con_escaneo(_EMPRESAS)
    duena = usuario()
    eid = _crear(cliente, cab, duena, "Publicada")
    receta = _receta(cliente, cab, duena, eid).json()
    jornada_con_posicion(eid, receta["id"], "ZPA", "50.0000")
    # Un borrador no lo ve nadie más que su dueña (plan §7.3): que juegue para que sea visible.
    assert cliente.post(f"/liga/estrategias/{eid}/apuntar", headers=cab(duena)).status_code == 200
    temporada, dia_base = cx.execute("""
        select j.temporada_id, j.dia_fin
        from liga.jornadas j join liga.inscripciones i on i.jornada_id = j.id
        where i.estrategia_id = %s order by j.id desc limit 1
    """, (eid,)).fetchone()
    jornada_pendiente = cx.execute("""
        insert into liga.jornadas (temporada_id, numero, dia_base, dia_inicio, dia_fin,
                                   cierre_inscripcion, estado)
        values (%s, 2, %s, %s, %s, %s, 'programada') returning id
    """, (temporada, dia_base, dia_base + timedelta(days=1), dia_base + timedelta(days=28),
          datetime.now(UTC) + timedelta(days=28))).fetchone()[0]
    cx.execute("""
        insert into liga.inscripciones (jornada_id, estrategia_id, receta_id, estado)
        values (%s, %s, %s, 'inscrita')
    """, (jornada_pendiente, eid, receta["id"]))

    propia = cliente.get(f"/liga/fichas/{eid}", headers=cab(duena)).json()
    assert propia["es_dueno"] is True
    assert propia["receta"]["id"] == receta["id"]
    posicion = {"ticker": "ZPA", "peso": "50.0000", "entrada_dia": None}
    assert [{k: p[k] for k in posicion} for p in propia["posiciones"]] == [posicion]
    assert propia["posiciones"][0]["nombre"]

    libre = usuario()
    ajena = cliente.get(f"/liga/fichas/{eid}", headers=cab(libre)).json()
    assert ajena["nombre"] == "Publicada" and ajena["es_dueno"] is False
    assert ajena["receta"] is None and ajena["posiciones"] == []
    assert ajena["rendimiento"]["estado"] == "privado"
    assert ajena["rendimiento"]["serie"] == []

    # Publicada, la ven las cuentas gratis y Pro.
    r = cliente.patch(f"/liga/estrategias/{eid}", json={"visibilidad": "publicada",
                                                        "declara_posiciones": "si"},
                     headers=cab(duena))
    assert r.status_code == 200, r.text
    pro = usuario(pro=True)
    con_pro = cliente.get(f"/liga/fichas/{eid}", headers=cab(pro)).json()
    assert con_pro["receta"]["id"] == receta["id"]
    assert con_pro["posiciones"] == propia["posiciones"]
    assert con_pro["rendimiento"]["estado"] == "sin_datos"

    sin_pro = cliente.get(f"/liga/fichas/{eid}", headers=cab(libre)).json()
    assert sin_pro["receta"]["id"] == receta["id"]
    assert sin_pro["posiciones"] == con_pro["posiciones"]
    assert sin_pro["rendimiento"] == con_pro["rendimiento"]


def test_la_curva_tiene_cierres_aunque_quien_mira_no_sea_admin(api, monkeypatch) -> None:  # noqa: ANN001
    """RLS cierra `precio_cierre` a las cuentas normales: la curva salía vacía para todas."""
    cliente, cab, usuario, _, jornada_con_posicion, cx = api
    duena = usuario()
    eid = _crear(cliente, cab, duena, "Con curva")
    receta = _receta(cliente, cab, duena, eid).json()
    jornada_con_posicion(eid, receta["id"], "ZPA", "50.0000")
    hoy = datetime.now(UTC).date()
    for ticker in ("SPY", "ZPA"):
        cx.execute("insert into precio_cierre (ticker, dia, cierre, fuente) values "
                   "(%s, %s, 100, 'prueba') on conflict do nothing",
                   (ticker, hoy - timedelta(days=1)))
    vistos = {}

    def _espia(_rondas, series, *_a, **_k):  # noqa: ANN001, ANN002, ANN003, ANN202
        vistos.update(series)
        return rendimiento._sin_datos()

    monkeypatch.setattr(rendimiento, "_serie_guardada", _espia)
    try:
        assert cliente.get(f"/liga/fichas/{eid}", headers=cab(duena)).status_code == 200
        assert vistos["SPY"] and vistos["ZPA"]
    finally:
        cx.execute("delete from precio_cierre where fuente = 'prueba'")


def test_la_ficha_trae_el_sp500_de_cada_jornada_y_cada_dia_1_si_hay_receta(api) -> None:  # noqa: ANN001
    cliente, cab, usuario, _, jornada_con_posicion, cx = api
    duena = usuario()
    eid = _crear(cliente, cab, duena, "Con sp500")
    receta = _receta(cliente, cab, duena, eid).json()
    jornada_con_posicion(eid, receta["id"], "ZPA", "50.0000")
    cx.execute("update liga.jornadas set sp_rentabilidad = 2.5 where id in "
               "(select jornada_id from liga.inscripciones where estrategia_id = %s)", (eid,))
    cx.execute("update liga.estrategias set cada_dia_1 = 'mantener' where id = %s", (eid,))

    propia = cliente.get(f"/liga/fichas/{eid}", headers=cab(duena))
    assert propia.status_code == 200, propia.text
    assert [Decimal(j["sp500"]) for j in propia.json()["jornadas"]] == [Decimal("2.5")]
    assert propia.json()["cada_dia_1"] == "mantener"

    # Apuntada y privada, otra cuenta la ve sin receta: tampoco recibe la opción de cada mes.
    assert cliente.post(f"/liga/estrategias/{eid}/apuntar", headers=cab(duena)).status_code == 200
    ajena = cliente.get(f"/liga/fichas/{eid}", headers=cab(usuario())).json()
    assert ajena["receta"] is None and ajena["cada_dia_1"] is None
    # Con la curva diaria privada, las fechas permiten dibujar los resultados por jornada.
    assert ajena["rendimiento"]["serie"] == []
    assert all(j["dia_base"] < j["dia_fin"] for j in ajena["jornadas"])


def test_las_notas_de_una_empresa_solo_las_da_una_cartera_visible(api) -> None:  # noqa: ANN001
    cliente, cab, usuario, foto_con_escaneo, jornada_con_posicion, cx = api
    foto, escaneo = foto_con_escaneo(_EMPRESAS)
    duena = usuario(pro=True)
    eid = _crear(cliente, cab, duena, "Con notas")
    receta = _receta(cliente, cab, duena, eid).json()
    jornada_con_posicion(eid, receta["id"], "ZPA", "50.0000")
    cx.execute("update liga.jornadas set foto_id = %s, scan_run_id = %s where id in "
               "(select jornada_id from liga.inscripciones where estrategia_id = %s)",
               (foto, escaneo, eid))
    ruta = f"/liga/fichas/{eid}/empresas/ZPA"

    propia = cliente.get(ruta, headers=cab(duena))
    assert propia.status_code == 200, propia.text
    datos = propia.json()
    assert datos["ticker"] == "ZPA" and datos["jornada"] == 1
    assert datos["jornada_total"] == 12
    # Sobre 100, como la nota final y como en Crear (9 de Jev = 100, 7 = 78).
    assert datos["notas"] == {"negocio": 100, "precio": 89, "deuda": 78, "pronto": 67}

    # Una empresa que no está en la cartera, o una cuenta que no puede verla, no recibe nada.
    assert cliente.get(f"/liga/fichas/{eid}/empresas/ZPB", headers=cab(duena)).status_code == 404
    libre = usuario()
    assert cliente.get(ruta, headers=cab(libre)).status_code == 404
    assert cliente.get(ruta).status_code == 401

    # Publicada, las notas se ven con cualquier cuenta.
    r = cliente.patch(f"/liga/estrategias/{eid}", json={"visibilidad": "publicada",
                                                        "declara_posiciones": "si"},
                      headers=cab(duena))
    assert r.status_code == 200, r.text
    assert cliente.get(ruta, headers=cab(usuario(pro=True))).status_code == 200
    assert cliente.get(ruta, headers=cab(libre)).status_code == 200

    # Si la jornada no guardó su escaneo, la empresa se ve pero sin notas.
    cx.execute("update liga.jornadas set foto_id = null, scan_run_id = null where id in "
               "(select jornada_id from liga.inscripciones where estrategia_id = %s)", (eid,))
    sin = cliente.get(ruta, headers=cab(duena))
    assert sin.status_code == 200 and sin.json()["notas"] is None


def test_la_casa_la_ve_pro_en_directo_y_gratis_al_cerrar_la_jornada(api) -> None:  # noqa: ANN001
    cliente, cab, usuario, _, jornada_con_posicion, cx = api
    casa = cx.execute(
        "insert into liga.estrategias (tipo, casa_clave, nombre, forma, dibujo, color1, color2, "
        "estado) values ('casa', 'lambda', 'Lambda', 'circulo', 'liso', '#D8D4CB', '#D8D4CB', "
        "'jugando') returning id").fetchone()[0]
    zpa = [{"ticker": "ZPA", "nombre": "ZPA", "peso": "100.0000", "entrada_dia": None}]
    try:
        jornada_con_posicion(str(casa), None, "ZPA", "100.0000")
        admin, pro, gratis = usuario(), usuario(pro=True), usuario()
        cx.execute("insert into liga.roles_usuario (usuario_id, rol) values (%s, 'admin')",
                   (admin,))

        def ver(uid: str) -> dict:
            return cliente.get(f"/liga/fichas/{casa}", headers=cab(uid)).json()

        for uid in (pro, admin):
            ficha = ver(uid)
            assert ficha["casa"] == "lambda" and ficha["posiciones"] == zpa
            assert len(ficha["casa_metodologia"]["pasos"]) == 3
            assert ficha["rendimiento"]["estado"] != "privado"
        abierta = ver(gratis)
        assert abierta["posiciones"] == [] and abierta["mercado"] is None
        assert abierta["casa_metodologia"]["resumen"] and abierta["casa_metodologia"]["pasos"] == []

        cx.execute("update liga.jornadas set estado = 'cerrada', sp_rentabilidad = 1 where id in "
                   "(select jornada_id from liga.inscripciones where estrategia_id = %s)", (casa,))
        cerrada = ver(gratis)
        assert cerrada["posiciones"] == zpa and cerrada["mercado"] is None
        assert cerrada["casa_metodologia"]["pasos"] == []
    finally:
        cx.execute("delete from liga.inscripciones where estrategia_id = %s", (casa,))
        cx.execute("delete from liga.estrategias where id = %s", (casa,))
