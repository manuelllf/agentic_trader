"""GET /liga/pantalla/editar/{id} y conteo de transacciones de las pantallas privadas
contra el Postgres de pruebas (se salta sin `LIGA_TEST_DATABASE_URL`)."""

from __future__ import annotations

import os
import time
import uuid
from datetime import UTC, datetime, timedelta
from decimal import Decimal

import pytest

URL = os.environ.get("LIGA_TEST_DATABASE_URL")
pytestmark = pytest.mark.skipif(not URL, reason="Sin BD de pruebas (LIGA_TEST_DATABASE_URL)")

EMISOR = "https://proyecto.supabase.co"

RECETA_BASICA = {
    "reglas": [{"clave": "sin_tabaco", "params": {}}], "excluidas": [], "pregunta": None,
    "pesos": {"negocio": 50, "precio": 0, "deuda": 0, "pronto": 0, "pregunta": 0},
    "n_empresas": 5, "reparto": "igual", "max_por_sector": 0,
}

EMPRESAS = [("AAA", (80, 80, 80, 80)), ("BBB", (70, 70, 70, 70)), ("CCC", (60, 60, 60, 60)),
            ("DDD", (50, 50, 50, 50)), ("EEE", (40, 40, 40, 40))]


@pytest.fixture
def api(monkeypatch):  # noqa: ANN001, ANN201
    psycopg = pytest.importorskip("psycopg")
    import jwt
    from cryptography.hazmat.primitives.asymmetric import ec
    from fastapi import FastAPI
    from fastapi.testclient import TestClient
    from sqlalchemy import create_engine
    from sqlalchemy.orm import sessionmaker
    from starlette.exceptions import HTTPException as StarletteHTTPException

    import app.db as app_db
    from app import supabase_auth
    from app.liga import db as liga_db
    from app.liga.rutas import router
    from app.liga.rutas_pantalla import router as pantalla_router
    from app.main import translated_http_error

    clave = ec.generate_private_key(ec.SECP256R1())

    class _JWKS:
        def get_signing_key_from_jwt(self, _token):  # noqa: ANN001, ANN202
            return type("Clave", (), {"key": clave.public_key()})()

    monkeypatch.setattr(supabase_auth.settings, "supabase_url", EMISOR)
    monkeypatch.setattr(supabase_auth, "_cliente_jwks", lambda: _JWKS())

    motor = create_engine(URL.replace("postgresql://", "postgresql+psycopg://", 1))
    fabrica_sesion = sessionmaker(bind=motor)
    monkeypatch.setattr(liga_db, "SessionLocal", fabrica_sesion)
    monkeypatch.setattr(app_db, "SessionLocal", fabrica_sesion)
    monkeypatch.setattr(app_db, "SessionLocalSistema", fabrica_sesion)

    def cab(uid: str, aal: str = "aal2") -> dict:
        ahora = int(time.time())
        claims = {"sub": uid, "aud": "authenticated", "role": "authenticated",
                  "iss": EMISOR + "/auth/v1", "exp": ahora + 3600, "iat": ahora, "aal": aal}
        return {"Authorization": f"Bearer {jwt.encode(claims, clave, algorithm='ES256')}"}

    app = FastAPI()
    app.include_router(router)
    app.include_router(pantalla_router, prefix="/liga")
    app.add_exception_handler(StarletteHTTPException, translated_http_error)
    cliente = TestClient(app)

    cx = psycopg.connect(URL, autocommit=True)
    creado: dict[str, list] = {"usuarios": [], "fotos": [], "temporadas": []}

    def usuario() -> str:
        uid = uuid.uuid4()
        cx.execute("insert into auth.users (id, email, email_confirmed_at) values (%s, %s, now())",
                   (uid, f"{uid.hex[:12]}@prueba.local"))
        creado["usuarios"].append(uid)
        return str(uid)

    def foto_con_escaneo() -> tuple[int, int]:
        fin = datetime.now(UTC) - timedelta(hours=1)
        fid = cx.execute(
            "insert into foto (alcance, inicio, fin, estado) values "
            "('nasdaq', %s, %s, 'completa') returning id",
            (fin - timedelta(hours=1), fin)).fetchone()[0]
        for t, _notas in EMPRESAS:
            cx.execute(
                "insert into fundamentals_snapshot (ticker, captured_at, sector, industry, name, "
                "price, market_cap_usd, pe_trailing, high_52w, foto_id) values "
                "(%s, %s, 'Tecnologia', 'Software', %s, 50, 1e9, 15, 60, %s)",
                (t, fin, f"Empresa {t}", fid))
        rid = cx.execute(
            "insert into scan_runs (scan_at, cadence, decide, foto_id) values "
            "(%s, 'decision/full', true, %s) returning id",
            (fin + timedelta(minutes=15), fid)).fetchone()[0]
        for t, notas in EMPRESAS:
            cx.execute(
                "insert into scan_audit (scan_at, ticker, scan_run_id, decide, jev_fundamentals, "
                "jev_valuation, jev_financing, jev_catalyst) values (%s,%s,%s,true,%s,%s,%s,%s)",
                (fin, t, rid, *notas))
        for tk, base in (("AAA", 100), ("BBB", 90), ("CCC", 80), ("SPY", 500)):
            for k in range(45):
                cx.execute(
                    "insert into precio_cierre (ticker, dia, cierre, dividendo, split, fuente) "
                    "values (%s,%s,%s,0,1,'test') on conflict (ticker, dia) do nothing",
                    (tk, datetime.now(UTC).date() - timedelta(days=44 - k), base + k))
        creado["fotos"].append(fid)
        return fid, rid

    def escenario(uid: str, pares: list[tuple[str, int]]) -> None:
        """Temporada con jornada cerrada y formada en ventana de cambios, con inscripcion,
        posiciones y resultado de cada par (estrategia, receta) que juega."""
        fid, rid = foto_con_escaneo()
        hoy = datetime.now(UTC).date()
        tid = cx.execute(
            "insert into liga.temporadas (nombre, n_jornadas, cuenta, estado) values "
            "('T. editar', 12, true, 'en_juego') returning id").fetchone()[0]
        creado["temporadas"].append(tid)
        j_cerrada = cx.execute(
            "insert into liga.jornadas (temporada_id, numero, dia_base, dia_inicio, dia_fin, "
            "cierre_inscripcion, estado, sp_rentabilidad, foto_id, scan_run_id) values "
            "(%s, 1, %s, %s, %s, %s, 'cerrada', 1.5, %s, %s) returning id",
            (tid, hoy - timedelta(days=40), hoy - timedelta(days=39),
             hoy - timedelta(days=12), datetime.now(UTC) - timedelta(days=40), fid, rid)
        ).fetchone()[0]
        j_formada = cx.execute(
            "insert into liga.jornadas (temporada_id, numero, dia_base, dia_inicio, dia_fin, "
            "cierre_inscripcion, estado, foto_id, scan_run_id) values "
            "(%s, 2, %s, %s, %s, %s, 'formada', %s, %s) returning id",
            (tid, hoy - timedelta(days=11), hoy + timedelta(days=1),
             hoy + timedelta(days=16), datetime.now(UTC) - timedelta(hours=1), fid, rid)
        ).fetchone()[0]
        for eid, rec_id in pares:
            for jid, est in ((j_cerrada, "cerrada"), (j_formada, "formada")):
                iid = cx.execute(
                    "insert into liga.inscripciones (jornada_id, estrategia_id, receta_id, "
                    "estado, n_pasan) values (%s,%s,%s,%s,3) returning id",
                    (jid, eid, rec_id, est)).fetchone()[0]
                for t, _notas in EMPRESAS[:3]:
                    cx.execute("insert into liga.posiciones (inscripcion_id, ticker, peso) "
                               "values (%s,%s,33.3)", (iid, t))
                if jid == j_cerrada:
                    cx.execute("insert into liga.resultados (inscripcion_id, rentabilidad, "
                               "puntos) values (%s,%s,1)", (iid, Decimal("2.5")))

    from app.liga import rendimiento as _rend

    _rend.olvidar_ficha()

    try:
        yield cliente, cab, usuario, cx, escenario
    finally:
        cx.execute("set session_replication_role = replica")
        cx.execute("delete from precio_cierre where fuente='test'")
        for tid in creado["temporadas"]:
            cx.execute("delete from liga.resultados where inscripcion_id in "
                       "(select i.id from liga.inscripciones i where i.jornada_id in "
                       "(select id from liga.jornadas where temporada_id=%s))", (tid,))
            cx.execute("delete from liga.posiciones where inscripcion_id in "
                       "(select i.id from liga.inscripciones i where i.jornada_id in "
                       "(select id from liga.jornadas where temporada_id=%s))", (tid,))
            cx.execute("delete from liga.inscripciones where jornada_id in "
                       "(select id from liga.jornadas where temporada_id=%s)", (tid,))
            cx.execute("delete from liga.jornadas where temporada_id=%s", (tid,))
            cx.execute("delete from liga.temporadas where id=%s", (tid,))
        for uid in creado["usuarios"]:
            cx.execute("update liga.estrategias set receta_id=null where dueno_id=%s", (uid,))
            cx.execute("delete from liga.recetas where estrategia_id in "
                       "(select id from liga.estrategias where dueno_id=%s)", (uid,))
            cx.execute("delete from liga.estrategias where dueno_id=%s", (uid,))
            cx.execute("delete from auth.users where id=%s", (uid,))
        cx.execute("set session_replication_role = origin")
        for fid in creado["fotos"]:
            cx.execute("delete from scan_audit where scan_run_id in "
                       "(select id from scan_runs where foto_id=%s)", (fid,))
            cx.execute("delete from scan_runs where foto_id=%s", (fid,))
            cx.execute("delete from fundamentals_snapshot where foto_id=%s", (fid,))
            cx.execute("delete from foto where id=%s", (fid,))
        cx.close()
        motor.dispose()


def _crear(cliente, cab, uid: str, nombre: str = "Foso ancho") -> str:  # noqa: ANN001, ANN202
    escudo = {"forma": "escudo", "dibujo": "liso", "color1": "#0B6E68", "color2": "#FFFFFF"}
    r = cliente.post("/liga/estrategias", json={"nombre": nombre, "escudo": escudo},
                     headers=cab(uid))
    assert r.status_code == 201, r.text
    return r.json()["id"]


def _con_receta(cliente, cab, uid: str, nombre: str = "Foso ancho") -> tuple[str, int]:  # noqa: ANN001, ANN202
    eid = _crear(cliente, cab, uid, nombre)
    r = cliente.post(f"/liga/estrategias/{eid}/receta", json=RECETA_BASICA, headers=cab(uid))
    assert r.status_code == 201, r.text
    return eid, r.json()["id"]


def _contar(cliente, cab, uid: str, ruta: str):  # noqa: ANN001, ANN202
    """Peticion contando sentencias de cursor y nacimientos de transaccion de usuario."""
    from sqlalchemy import event
    from sqlalchemy.engine import Engine
    from sqlalchemy.orm import Session

    registro = {"sent": [], "tx_usuario": 0}

    def cuenta(_conn, _cursor, sentencia, _params, _ctx, _many) -> None:
        registro["sent"].append(" ".join(sentencia.split()))

    def cuenta_tx(session, _tx, _conn) -> None:
        info = session.info if isinstance(getattr(session, "info", None), dict) else {}
        if "ident" in info:
            registro["tx_usuario"] += 1

    event.listen(Engine, "before_cursor_execute", cuenta)
    event.listen(Session, "after_begin", cuenta_tx)
    try:
        r = cliente.get(ruta, headers=cab(uid))
    finally:
        event.remove(Engine, "before_cursor_execute", cuenta)
        event.remove(Session, "after_begin", cuenta_tx)
    return r, registro


def _vaciar_caches() -> None:
    from app.liga import rendimiento, rutas_pantalla, rutas_publicas
    from app.liga.preview_seleccion import olvidar_preview
    from app.liga.procesos import diario

    rutas_publicas.olvidar_todo()
    rendimiento.olvidar_ficha()
    olvidar_preview()
    diario.olvidar_vivo()
    rutas_pantalla._cache_primera.clear()
    rutas_publicas._cache_temporada_activa = None


def test_editar_dueno_iguala_a_las_rutas_separadas(api) -> None:  # noqa: ANN001
    cliente, cab, usuario, cx, escenario = api
    uid = usuario()
    eid, rec_id = _con_receta(cliente, cab, uid)
    assert cliente.post(f"/liga/estrategias/{eid}/apuntar",
                        headers=cab(uid)).status_code == 200
    escenario(uid, [(eid, rec_id)])
    cx.execute("update liga.estrategias set estado='jugando' where id=%s", (eid,))

    cuerpo_previa = {**RECETA_BASICA, "idea": None, "muro": True}
    previa = cliente.post("/liga/seleccion/preview", json=cuerpo_previa, headers=cab(uid))
    assert previa.status_code == 200, previa.text

    r = cliente.get(f"/liga/pantalla/editar/{eid}", headers=cab(uid))
    assert r.status_code == 200, r.text
    cuerpo = r.json()
    assert cuerpo["estrategia"] == cliente.get(
        f"/liga/estrategias/{eid}", headers=cab(uid)).json()
    ficha = cliente.get(f"/liga/fichas/{eid}", headers=cab(uid)).json()
    receta_ficha = {k: v for k, v in ficha["receta"].items() if k != "nombres"}
    assert {k: v for k, v in cuerpo["receta"].items() if k != "nombres"} == receta_ficha
    assert cuerpo["preview"] == previa.json()
    assert cuerpo["ventana"] == cliente.get(
        "/liga/estrategias/ventana", headers=cab(uid)).json()
    assert cuerpo["ventana"] and cuerpo["ventana"][0]["estrategia_id"] == eid


def test_editar_ajena_publicada_e_inexistente_dan_404(api) -> None:  # noqa: ANN001
    cliente, cab, usuario, *_ = api
    dueno, yo = usuario(), usuario()
    eid, _rec = _con_receta(cliente, cab, dueno, "Publica ajena")
    r = cliente.patch(f"/liga/estrategias/{eid}",
                      json={"visibilidad": "publicada", "declara_posiciones": "si"},
                      headers=cab(dueno))
    assert r.status_code == 200, r.text
    # Publicada o no, el editor es solo del dueño: para otro usuario no existe.
    assert cliente.get(f"/liga/pantalla/editar/{eid}", headers=cab(yo)).status_code == 404
    assert cliente.get(
        f"/liga/pantalla/editar/{uuid.uuid4()}", headers=cab(yo)).status_code == 404


def test_editar_borrador_sin_receta_y_sin_ventana(api) -> None:  # noqa: ANN001
    cliente, cab, usuario, *_ = api
    uid = usuario()
    eid = _crear(cliente, cab, uid, "En blanco")

    r = cliente.get(f"/liga/pantalla/editar/{eid}", headers=cab(uid))
    assert r.status_code == 200, r.text
    cuerpo = r.json()
    assert cuerpo["receta"] is None and cuerpo["preview"] is None
    assert cuerpo["ventana"] == []

    r2, registro = _contar(cliente, cab, uid, f"/liga/pantalla/editar/{eid}?sin_ventana=true")
    assert r2.status_code == 200 and r2.json()["ventana"] is None
    assert registro["tx_usuario"] == 1
    assert not any("actual.id as inscripcion_id" in s for s in registro["sent"])


def test_editar_una_parte_que_falla_no_rompe_el_resto(api, monkeypatch) -> None:  # noqa: ANN001
    cliente, cab, usuario, *_ = api
    from app.liga import preview_seleccion as prev

    def rota(*_a, **_kw):  # noqa: ANN001, ANN202
        from fastapi import HTTPException

        raise HTTPException(500, "boom")

    monkeypatch.setattr(prev, "previsualizar", rota)
    uid = usuario()
    eid, _rec = _con_receta(cliente, cab, uid, "Con previa rota")
    r = cliente.get(f"/liga/pantalla/editar/{eid}", headers=cab(uid))
    assert r.status_code == 200, r.text
    cuerpo = r.json()
    assert cuerpo["estrategia"]["id"] == eid and cuerpo["receta"] is not None
    assert cuerpo["preview"] == {"error": True, "codigo": "500", "mensaje": "boom"}


def test_mias_una_sola_transaccion_de_usuario_fria_y_caliente(api) -> None:  # noqa: ANN001
    cliente, cab, usuario, cx, escenario = api
    uid = usuario()
    pares = []
    for i in range(6):
        eid, rec_id = _con_receta(cliente, cab, uid, f"Mia {i}")
        pares.append((eid, rec_id))
    for eid, _rec in pares[:2]:
        assert cliente.post(f"/liga/estrategias/{eid}/apuntar",
                            headers=cab(uid)).status_code == 200
        cx.execute("update liga.estrategias set estado='jugando' where id=%s", (eid,))
    for eid, _rec in pares[2:4]:
        assert cliente.post(f"/liga/estrategias/{eid}/apuntar",
                            headers=cab(uid)).status_code == 200
    escenario(uid, pares[:2])

    _vaciar_caches()
    r_fria, reg_fria = _contar(cliente, cab, uid, "/liga/pantalla/mias")
    assert r_fria.status_code == 200, r_fria.text
    assert reg_fria["tx_usuario"] == 1
    # Techo holgado sobre la medida local (57 sentencias de cursor en frio): lo que no debe
    # volver es la segunda transaccion de usuario, no una sentencia suelta.
    assert len(reg_fria["sent"]) <= 70
    cuerpo = r_fria.json()
    assert not any(isinstance(v, dict) and v.get("error") for v in cuerpo.values())

    r_caliente, reg_caliente = _contar(cliente, cab, uid, "/liga/pantalla/mias")
    assert r_caliente.status_code == 200, r_caliente.text
    assert reg_caliente["tx_usuario"] == 1
    assert len(reg_caliente["sent"]) <= 20


def test_editar_una_sola_transaccion_de_usuario(api) -> None:  # noqa: ANN001
    cliente, cab, usuario, cx, escenario = api
    uid = usuario()
    eid, rec_id = _con_receta(cliente, cab, uid, "Contada")
    assert cliente.post(f"/liga/estrategias/{eid}/apuntar",
                        headers=cab(uid)).status_code == 200
    escenario(uid, [(eid, rec_id)])
    cx.execute("update liga.estrategias set estado='jugando' where id=%s", (eid,))

    _vaciar_caches()
    r, registro = _contar(cliente, cab, uid, f"/liga/pantalla/editar/{eid}")
    assert r.status_code == 200, r.text
    assert registro["tx_usuario"] == 1
    # Estrategia y receta salen de una sola lectura: nadie relee la estrategia por su cuenta.
    assert sum("left join liga.recetas r on r.id = e.receta_id" in s
               for s in registro["sent"]) == 1
