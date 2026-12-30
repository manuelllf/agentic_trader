"""`propias=true` contra Postgres real con RLS: la lectura del alias propio corre como anon
en la sesión pública y aun así devuelve lo que hoy pide `alias=` a mano."""
from __future__ import annotations

import os
import time
import uuid
from datetime import UTC, datetime, timedelta

import pytest

URL = os.environ.get("LIGA_TEST_DATABASE_URL")
pytestmark = pytest.mark.skipif(not URL, reason="Sin BD de pruebas (LIGA_TEST_DATABASE_URL)")

EMISOR = "https://proyecto.supabase.co"


@pytest.fixture
def entorno(monkeypatch):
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
    from app.liga.rutas import router as router_yo
    from app.liga.rutas_estrategias import router as router_estrategias
    from app.liga.rutas_pantalla import router as router_pantalla
    from app.liga.rutas_publicas import olvidar_clasificacion
    from app.liga.rutas_publicas import router as router_publico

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

    def token(uid: str, aal: str = "aal1") -> str:
        ahora = int(time.time())
        claims = {"sub": uid, "aud": "authenticated", "role": "authenticated",
                  "iss": EMISOR + "/auth/v1", "exp": ahora + 3600, "iat": ahora, "aal": aal}
        return jwt.encode(claims, clave, algorithm="ES256")

    def cab(uid: str, aal: str = "aal1") -> dict:
        return {"Authorization": f"Bearer {token(uid, aal)}"}

    app = FastAPI()
    app.include_router(router_publico)
    app.include_router(router_estrategias)
    app.include_router(router_yo)
    app.include_router(router_pantalla, prefix="/liga")
    cliente = TestClient(app)

    cx = psycopg.connect(URL, autocommit=True)
    creado: dict[str, list] = {"usuarios": [], "temporadas": [], "estrategias": []}

    def usuario(alias: str, con_factor: bool = False) -> str:
        uid = uuid.uuid4()
        cx.execute("insert into auth.users (id, email, email_confirmed_at) values (%s, %s, now())",
                   (uid, f"{uid.hex[:12]}@prueba.local"))
        creado["usuarios"].append(uid)
        cx.execute("update liga.perfiles set alias = %s where id = %s", (alias, uid))
        if con_factor:
            cx.execute(
                "insert into auth.mfa_factors (id, user_id, factor_type, status, "
                "created_at, updated_at) values (gen_random_uuid(), %s, 'totp', 'verified', "
                "now(), now())", (uid,))
        return str(uid)

    contador_jornadas = [0]

    def fila_clasificacion(eid: str, tid: int, rentabilidad: float) -> None:
        contador_jornadas[0] += 1
        hoy = datetime.now(UTC).date()
        jid = cx.execute(
            "insert into liga.jornadas (temporada_id, numero, dia_base, dia_inicio, dia_fin, "
            "cierre_inscripcion, estado, sp_rentabilidad) values (%s, %s, %s, %s, %s, %s, "
            "'cerrada', 1.0) returning id",
            (tid, contador_jornadas[0], hoy - timedelta(days=27), hoy - timedelta(days=26),
             hoy - timedelta(days=1), datetime.now(UTC) - timedelta(days=27))).fetchone()[0]
        iid = cx.execute(
            "insert into liga.inscripciones (jornada_id, estrategia_id, receta_id, estado) "
            "values (%s, %s, (select receta_id from liga.estrategias where id = %s), 'cerrada') "
            "returning id", (jid, eid, eid)).fetchone()[0]
        cx.execute("insert into liga.resultados (inscripcion_id, rentabilidad, puntos) "
                   "values (%s, %s, 3)", (iid, rentabilidad))

    def temporada() -> int:
        tid = cx.execute(
            "insert into liga.temporadas (nombre, n_jornadas, cuenta, estado) "
            "values ('Rendimiento', 12, true, 'en_juego') returning id").fetchone()[0]
        creado["temporadas"].append(tid)
        return tid

    def crear_estrategia(uid: str, nombre: str) -> str:
        r = cliente.post("/liga/estrategias", headers=cab(uid, "aal2"), json={
            "nombre": nombre,
            "escudo": {"forma": "escudo", "dibujo": "liso", "color1": "#0B6E68",
                       "color2": "#FFFFFF"}})
        assert r.status_code == 201, r.text
        eid = r.json()["id"]
        creado["estrategias"].append(eid)
        from app.liga.motor.catalogo import regla_por_defecto

        receta = cliente.post(f"/liga/estrategias/{eid}/receta", headers=cab(uid, "aal2"), json={
            "reglas": [regla_por_defecto("sin_tabaco")], "excluidas": [], "pregunta": None,
            "pesos": {"negocio": 50, "precio": 0, "deuda": 0, "pronto": 0, "pregunta": 0},
            "n_empresas": 5, "reparto": "igual", "max_por_sector": 0})
        assert receta.status_code == 201, receta.text
        # Como jugando y publicada, que es como se ve en la clasificación pública.
        cx.execute("update liga.estrategias set estado = 'jugando' where id = %s", (eid,))
        publica = cliente.patch(f"/liga/estrategias/{eid}", headers=cab(uid, "aal2"),
                                json={"visibilidad": "publicada", "declara_posiciones": "no"})
        assert publica.status_code == 200, publica.text
        return eid

    olvidar_clasificacion()
    try:
        yield cliente, cab, usuario, temporada, fila_clasificacion, crear_estrategia, cx
    finally:
        olvidar_clasificacion()
        cx.execute("set session_replication_role = replica")
        for tid in creado["temporadas"]:
            cx.execute("delete from liga.resultados where inscripcion_id in "
                       "(select id from liga.inscripciones where jornada_id in "
                       " (select id from liga.jornadas where temporada_id = %s))", (tid,))
            cx.execute("delete from liga.inscripciones where jornada_id in "
                       "(select id from liga.jornadas where temporada_id = %s)", (tid,))
            cx.execute("delete from liga.jornadas where temporada_id = %s", (tid,))
            cx.execute("delete from liga.temporadas where id = %s", (tid,))
        for eid in creado["estrategias"]:
            cx.execute("delete from liga.estrategias where id = %s", (eid,))
        for uid in creado["usuarios"]:
            cx.execute("delete from auth.mfa_factors where user_id = %s", (uid,))
            cx.execute("delete from liga.perfiles where id = %s", (uid,))
            cx.execute("delete from auth.users where id = %s", (uid,))
        cx.execute("set session_replication_role = origin")
        cx.close()
        motor.dispose()


def test_propias_rls_con_factor_solo_aal1_y_patch_invalida(entorno) -> None:
    cliente, cab, usuario, temporada, fila_clasificacion, crear_estrategia, _cx = entorno
    sufijo = uuid.uuid4().hex[:6]
    alias_ana = f"ana{sufijo}"
    ana = usuario(alias_ana, con_factor=True)
    otra = usuario(f"otra{sufijo}")
    tid = temporada()
    eid_ana = crear_estrategia(ana, "De Ana")
    eid_otra = crear_estrategia(otra, "De Otra")
    fila_clasificacion(eid_otra, tid, 20.0)
    fila_clasificacion(eid_ana, tid, 5.0)

    url = f"/liga/publico/clasificacion?temporada={tid}&cuantos=1"
    anonima = cliente.get(url + "&propias=true")
    assert anonima.status_code == 200, anonima.text
    cuerpo_anon = anonima.json()
    assert cuerpo_anon["mias"] == []
    assert all(f["equipo"]["id"] is None for f in cuerpo_anon["filas"])

    # Con factor verificado pero token aal1: lo mismo que hoy da `alias=` en la pública.
    propias = cliente.get(url + "&propias=true", headers=cab(ana, "aal1"))
    assert propias.status_code == 200, propias.text
    cuerpo = propias.json()
    assert [f["posicion"] for f in cuerpo["mias"]] == [2]
    assert cuerpo["mias"][0]["equipo"]["id"] == eid_ana
    assert cuerpo["mias"][0]["equipo"]["autor"] == alias_ana

    por_alias = cliente.get(url + f"&alias={alias_ana}", headers=cab(ana, "aal1"))
    assert por_alias.json()["mias"] == cuerpo["mias"]

    # Cambiar el nombre invalida al momento: la clasificación cacheada ya no manda.
    parche = cliente.patch(f"/liga/estrategias/{eid_ana}", headers=cab(ana, "aal2"),
                            json={"nombre": "De Ana Renombrada"})
    assert parche.status_code == 200, parche.text
    renombrada = cliente.get(url + f"&alias={alias_ana}", headers=cab(ana, "aal1"))
    assert renombrada.json()["mias"][0]["equipo"]["nombre"] == "De Ana Renombrada"


def _sembrar_jornada(cx, tid, numero, estado, dia_base, tickers):
    from datetime import UTC as _UTC
    from datetime import datetime as _dt
    from datetime import timedelta as _td

    jid = cx.execute(
        "insert into liga.jornadas (temporada_id, numero, dia_base, dia_inicio, dia_fin, "
        "cierre_inscripcion, estado, sp_rentabilidad) values (%s,%s,%s,%s,%s,%s,%s,1.0) "
        "returning id",
        (tid, numero, dia_base, dia_base + _td(days=1), dia_base + _td(days=20),
         _dt.now(_UTC), estado)).fetchone()[0]
    return jid


def _inscribir(cx, jid, eid, estado_insc, tickers, rentabilidad=None):
    iid = cx.execute(
        "insert into liga.inscripciones (jornada_id, estrategia_id, receta_id, estado) values "
        "(%s,%s,(select receta_id from liga.estrategias where id=%s),%s) returning id",
        (jid, eid, eid, estado_insc)).fetchone()[0]
    for t in tickers:
        cx.execute("insert into liga.posiciones (inscripcion_id, ticker, peso) values (%s,%s,50)",
                   (iid, t))
    if rentabilidad is not None:
        cx.execute("insert into liga.resultados (inscripcion_id, rentabilidad, puntos) "
                   "values (%s,%s,3)", (iid, rentabilidad))
    return iid


def test_ficha_inscripcion_reciente_ignora_el_corte_como_antes(entorno) -> None:
    from datetime import UTC as _UTC
    from datetime import timedelta as _td

    cliente, cab, usuario, temporada, _fila, crear_estrategia, cx = entorno
    sufijo = uuid.uuid4().hex[:6]
    ana = usuario(f"hist{sufijo}")
    tid = temporada()
    eid = crear_estrategia(ana, "Con Corte")
    hoy = _dt_hoy = datetime.now(_UTC).date()
    j_vieja = _sembrar_jornada(cx, tid, 11, "cerrada", hoy - _td(days=50), None)
    _inscribir(cx, j_vieja, eid, "cerrada", ["VIEJA"], 5.0)
    j_nueva = _sembrar_jornada(cx, tid, 12, "cerrada", hoy - _td(days=20), None)
    _inscribir(cx, j_nueva, eid, "cerrada", ["NUEVA"], 5.0)
    # Corte despues de la ultima ronda: la lista se vacia, pero las posiciones son las de siempre.
    cx.execute("update liga.estrategias set historial_desde = %s where id = %s",
               (hoy - _td(days=5), eid))
    respuesta = cliente.get(f"/liga/fichas/{eid}", headers=cab(ana, "aal2"))
    assert respuesta.status_code == 200, respuesta.text
    cuerpo = respuesta.json()
    assert [p["ticker"] for p in cuerpo["posiciones"]] == ["NUEVA"]
    assert cuerpo["jornadas"] == []
    # Sin corte: aparecen las dos jornadas.
    cx.execute("update liga.estrategias set historial_desde = null where id = %s", (eid,))
    from app.liga.rendimiento import olvidar_ficha

    olvidar_ficha()
    respuesta = cliente.get(f"/liga/fichas/{eid}", headers=cab(ana, "aal2"))
    assert [j["numero"] for j in respuesta.json()["jornadas"]] == [11, 12]
    assert [p["ticker"] for p in respuesta.json()["posiciones"]] == ["NUEVA"]


def test_ficha_inscripcion_en_sin_empresas_y_casa_sin_pro(entorno) -> None:
    from datetime import UTC as _UTC
    from datetime import timedelta as _td

    cliente, cab, usuario, temporada, _fila, crear_estrategia, cx = entorno
    sufijo = uuid.uuid4().hex[:6]
    ana = usuario(f"sinemp{sufijo}")
    tid = temporada()
    eid = crear_estrategia(ana, "Sin Empresas")
    hoy = datetime.now(_UTC).date()
    j1 = _sembrar_jornada(cx, tid, 21, "cerrada", hoy - _td(days=30), None)
    _inscribir(cx, j1, eid, "cerrada", ["AAA"], 5.0)
    j2 = _sembrar_jornada(cx, tid, 22, "formada", hoy - _td(days=9), None)
    _inscribir(cx, j2, eid, "sin_empresas", [], None)
    respuesta = cliente.get(f"/liga/fichas/{eid}", headers=cab(ana, "aal2"))
    assert respuesta.status_code == 200, respuesta.text
    assert respuesta.json()["posiciones"] == []


def test_ficha_casa_sin_pro_usa_la_cerrada_aunque_el_corte_la_tape(entorno) -> None:
    from datetime import UTC as _UTC
    from datetime import timedelta as _td

    cliente, cab, usuario, temporada, _fila, _crear, cx = entorno
    sufijo = uuid.uuid4().hex[:6]
    gratis = usuario(f"gratis{sufijo}")
    tid = temporada()
    hoy = datetime.now(_UTC).date()
    clave_casa = "lambda"
    existente = cx.execute(
        "select id::text from liga.estrategias where casa_clave = %s", (clave_casa,)).fetchone()
    creada = existente is None
    if creada:
        eid = cx.execute(
            "insert into liga.estrategias (dueno_id, tipo, casa_clave, nombre, forma, dibujo, "
            "color1, color2, visibilidad, estado, creada) values "
            "(null,'casa',%s,'Casa Prueba','escudo','liso','#0B6E68','#FFFFFF',"
            "'privada','jugando', now()) "
            "returning id::text", (clave_casa,)).fetchone()[0]
        cx.execute("insert into liga.recetas (estrategia_id, reglas, excluidas, catalogo_version, "
                   "peso_negocio, peso_precio, peso_deuda, peso_pronto, peso_pregunta, n_empresas, "
                   "reparto, max_por_sector) values "
                   "(%s,'[]'::jsonb,'{}',1,20,20,20,20,0,3,'igual',0)",
                   (eid,))
        rid = cx.execute(
            "select id from liga.recetas where estrategia_id = %s", (eid,)).fetchone()[0]
        cx.execute("update liga.estrategias set receta_id = %s where id = %s", (rid, eid))
    else:
        eid = existente[0]
    j_cerrada = _sembrar_jornada(cx, tid, 31, "cerrada", hoy - _td(days=40), None)
    _inscribir(cx, j_cerrada, eid, "cerrada", ["CERRADA"], 5.0)
    j_formada = _sembrar_jornada(cx, tid, 32, "formada", hoy - _td(days=9), None)
    _inscribir(cx, j_formada, eid, "formada", ["VIVA"], None)
    cx.execute("update liga.estrategias set historial_desde = %s where id = %s",
               (hoy - _td(days=5), eid))
    respuesta = cliente.get(f"/liga/fichas/{eid}", headers=cab(gratis, "aal1"))
    assert respuesta.status_code == 200, respuesta.text
    assert [p["ticker"] for p in respuesta.json()["posiciones"]] == ["CERRADA"]
    assert respuesta.json()["jornadas"] == []
    # Resultados es de solo añadir: la siembra se retira como sistema, sin disparadores.
    if creada:
        cx.execute("set session_replication_role = replica")
        cx.execute("delete from liga.estrategias where id = %s", (eid,))
        cx.execute("set session_replication_role = origin")
    else:
        cx.execute("update liga.estrategias set historial_desde = null where id = %s", (eid,))


def test_clasificacion_concurrente_pool6_e_invalidacion_en_medio(entorno, monkeypatch) -> None:
    import threading
    import time as _time

    from sqlalchemy import create_engine
    from sqlalchemy.orm import sessionmaker

    from app.liga import db as liga_db
    from app.liga import rutas_publicas as rp

    cliente, cab, usuario, temporada, fila_clasificacion, crear_estrategia, cx = entorno
    sufijo = uuid.uuid4().hex[:6]
    ana = usuario(f"pool{sufijo}")
    tid = temporada()
    eid = crear_estrategia(ana, "Del Pool")
    fila_clasificacion(eid, tid, 5.0)
    motor6 = create_engine(URL.replace("postgresql://", "postgresql+psycopg://", 1),
                           pool_size=6, max_overflow=0, pool_timeout=10)
    monkeypatch.setattr(liga_db, "SessionLocal", sessionmaker(bind=motor6))
    real_periodos = rp.periodos_cerrados
    calculos = {"n": 0}

    def lento(db_, ids):
        calculos["n"] += 1
        _time.sleep(0.3)
        return real_periodos(db_, ids)

    monkeypatch.setattr(rp, "periodos_cerrados", lento)
    rp.olvidar_clasificacion()
    errores: list = []
    resultados: list = []

    def pedir() -> None:
        try:
            with liga_db.sesion_como(None) as db:
                resultados.append(rp.clasificacion(
                    temporada=tid, desde=0, cuantos=50, alias=None, db=db, ident=None).total)
        except Exception as e:  # noqa: BLE001
            errores.append(e)

    hilos = [threading.Thread(target=pedir) for _ in range(12)]
    for h in hilos:
        h.start()
    _time.sleep(0.15)
    rp.olvidar_clasificacion()
    for h in hilos:
        h.join(30)
    motor6.dispose()
    assert not errores, errores[:1]
    assert len(resultados) == 12
    assert calculos["n"] <= 2


def test_claims_y_rol_no_sobreviven_al_siguiente_usuario(entorno, monkeypatch) -> None:
    import pytest as _pytest
    from sqlalchemy import create_engine
    from sqlalchemy import text as _text
    from sqlalchemy.orm import sessionmaker as _sm

    from app import db as appdb
    from app.liga import db as liga_db
    from app.supabase_auth import Identidad as _Ident

    _cliente, _cab, usuario, _temporada, _fila, _crear, _cx = entorno
    ana = usuario(f"fuga{uuid.uuid4().hex[:6]}")
    motor1 = create_engine(URL.replace("postgresql://", "postgresql+psycopg://", 1),
                           pool_size=1, max_overflow=0, pool_timeout=10)
    appdb._registrar_ping_dormido(motor1)
    monkeypatch.setattr(appdb, "PING_TRAS_DORMIDA", 0.0)
    monkeypatch.setattr(liga_db, "SessionLocal", _sm(bind=motor1))
    ident_ana = _Ident(uid=ana, aal="aal2", claims={"sub": ana, "aal": "aal2"})
    with liga_db.sesion_como(ident_ana) as db:
        assert db.execute(_text("select auth.uid()::text")).scalar() == ana
        pid = db.execute(_text("select pg_backend_pid()")).scalar()
    with liga_db.sesion_como(None) as db:
        assert db.execute(_text("select auth.uid()::text")).scalar() is None
        assert db.execute(_text("select current_role")).scalar() == "anon"
    with _pytest.raises(RuntimeError):
        with liga_db.sesion_como(ident_ana) as db:
            db.execute(_text("select 1"))
            raise RuntimeError("boom")
    with liga_db.sesion_como(None) as db:
        assert db.execute(_text("select auth.uid()::text")).scalar() is None
    # Conexion dormida muerta: se detecta al salir y se repone otra sin fallar la peticion.
    _cx.execute("select pg_terminate_backend(%s)", (pid,))
    with liga_db.sesion_como(None) as db:
        assert db.execute(_text("select 1")).scalar() == 1
    motor1.dispose()


def test_tras_rollback_la_sesion_sigue_siendo_la_persona(entorno, monkeypatch) -> None:
    from sqlalchemy import create_engine
    from sqlalchemy import text as _text
    from sqlalchemy.orm import sessionmaker as _sm

    from app.liga import db as liga_db
    from app.supabase_auth import Identidad as _Ident

    _c, _cab, usuario, _t, _f, _crear, _cx = entorno
    ana = usuario(f"rb{uuid.uuid4().hex[:6]}")
    motor1 = create_engine(URL.replace("postgresql://", "postgresql+psycopg://", 1),
                           pool_size=1, max_overflow=0, pool_timeout=10)
    monkeypatch.setattr(liga_db, "SessionLocal", _sm(bind=motor1))
    ident = _Ident(uid=ana, aal="aal2", claims={"sub": ana, "aal": "aal2"})
    with liga_db.sesion_como(ident) as db:
        assert db.execute(_text("select auth.uid()::text")).scalar() == ana
        assert db.execute(_text("select current_role")).scalar() == "authenticated"
        db.rollback()
        assert db.execute(_text("select auth.uid()::text")).scalar() == ana
        assert db.execute(_text("select current_role")).scalar() == "authenticated"
    with liga_db.sesion_como(None) as db:
        assert db.execute(_text("select current_role")).scalar() == "anon"
        db.rollback()
        assert db.execute(_text("select current_role")).scalar() == "anon"
        assert db.execute(_text("select auth.uid()::text")).scalar() is None
    motor1.dispose()


def test_fila_privada_de_otro_invisible_tras_rollback(entorno, monkeypatch) -> None:
    from sqlalchemy import create_engine
    from sqlalchemy import text as _text
    from sqlalchemy.orm import sessionmaker as _sm

    from app.liga import db as liga_db
    from app.supabase_auth import Identidad as _Ident

    _c, _cab, usuario, _t, _f, _crear, cx = entorno
    ana = usuario(f"ver{uuid.uuid4().hex[:6]}")
    otro = usuario(f"otr{uuid.uuid4().hex[:6]}")
    eid_otro = cx.execute(
        "insert into liga.estrategias (dueno_id, tipo, nombre, forma, dibujo, color1, color2,"
        " visibilidad, estado, creada) values (%s,'usuario','Ajena','escudo','liso',"
        "'#000000','#FFFFFF','privada','borrador',now()) returning id::text",
        (otro,)).fetchone()[0]
    try:
        motor1 = create_engine(URL.replace("postgresql://", "postgresql+psycopg://", 1),
                               pool_size=1, max_overflow=0, pool_timeout=10)
        monkeypatch.setattr(liga_db, "SessionLocal", _sm(bind=motor1))
        ident = _Ident(uid=ana, aal="aal2", claims={"sub": ana, "aal": "aal2"})
        with liga_db.sesion_como(ident) as db:
            cuenta = ("select count(*) from liga.estrategias where id = cast(:e as uuid)")
            assert db.execute(_text(cuenta), {"e": eid_otro}).scalar() == 0
            db.rollback()
            assert db.execute(_text(cuenta), {"e": eid_otro}).scalar() == 0
        motor1.dispose()
    finally:
        cx.execute("set session_replication_role = replica")
        cx.execute("delete from liga.estrategias where id = %s", (eid_otro,))
        cx.execute("set session_replication_role = origin")


def test_puerta_aal1_no_se_puede_saltar_ni_tras_rollback(entorno, monkeypatch) -> None:
    import pytest as _pytest
    from fastapi import HTTPException
    from sqlalchemy import create_engine
    from sqlalchemy import text as _text
    from sqlalchemy.orm import sessionmaker as _sm

    from app.liga import db as liga_db
    from app.supabase_auth import Identidad as _Ident

    _c, _cab, usuario, _t, _f, _crear, _cx = entorno
    ana = usuario(f"pue{uuid.uuid4().hex[:6]}", con_factor=True)
    motor1 = create_engine(URL.replace("postgresql://", "postgresql+psycopg://", 1),
                           pool_size=1, max_overflow=0, pool_timeout=10)
    monkeypatch.setattr(liga_db, "SessionLocal", _sm(bind=motor1))
    ident_aal1 = _Ident(uid=ana, aal="aal1", claims={"sub": ana, "aal": "aal1"})
    with _pytest.raises(HTTPException) as error:
        with liga_db.sesion_como(ident_aal1, exigir_puerta=True) as db:
            db.execute(_text("select 1")).scalar()
    assert error.value.status_code == 403
    # Sin exigir la puerta (rutas internas ya abiertas por la peticion), la sesion trabaja.
    with liga_db.sesion_como(ident_aal1) as db:
        assert db.execute(_text("select auth.uid()::text")).scalar() == ana
        db.rollback()
        assert db.execute(_text("select auth.uid()::text")).scalar() == ana
    motor1.dispose()


def test_sesion_marcada_sin_identidad_se_niega(entorno, monkeypatch) -> None:
    import pytest as _pytest
    from sqlalchemy import create_engine
    from sqlalchemy import text as _text
    from sqlalchemy.orm import sessionmaker as _sm

    motor1 = create_engine(URL.replace("postgresql://", "postgresql+psycopg://", 1),
                           pool_size=1, max_overflow=0, pool_timeout=10)
    db = _sm(bind=motor1)()
    db.info["ident_requerida"] = True
    with _pytest.raises(RuntimeError):
        db.execute(_text("select 1")).scalar()
    db.close()
    motor1.dispose()


def test_pantalla_error_en_una_parte_no_cambia_de_persona(entorno, monkeypatch) -> None:
    from app.liga import rutas_pantalla as rpant

    cliente, cab, usuario, temporada, fila_clasificacion, crear_estrategia, _cx = entorno
    sufijo = uuid.uuid4().hex[:6]
    alias_ana = f"err{sufijo}"
    ana = usuario(alias_ana)
    tid = temporada()
    eid = crear_estrategia(ana, "Del Error")
    fila_clasificacion(eid, tid, 5.0)

    def explota(db=None):
        db.rollback()
        raise RuntimeError("parte rota")

    monkeypatch.setattr(rpant.seg, "mis_seguimientos", explota)
    respuesta = cliente.get("/liga/pantalla/mias", headers=cab(ana, "aal2"))
    assert respuesta.status_code == 200, respuesta.text
    cuerpo = respuesta.json()
    assert cuerpo["yo"]["alias"] == alias_ana
    assert [e["id"] for e in cuerpo["estrategias"]] == [eid]
    assert cuerpo["seguimiento"]["error"] is True
    motor_liga = cliente.get("/liga/pantalla/liga")
    assert motor_liga.status_code == 200
    assert all(f["equipo"]["id"] is None
               for f in motor_liga.json()["clasificacion"]["filas"])


def test_pantallas_reales_liga_mias_y_ficha(entorno) -> None:
    from app.supabase_auth import Identidad as _Ident

    cliente, cab, usuario, temporada, fila_clasificacion, crear_estrategia, _cx = entorno
    sufijo = uuid.uuid4().hex[:6]
    alias_ana = f"pant{sufijo}"
    ana = usuario(alias_ana)
    tid = temporada()
    eid = crear_estrategia(ana, "De Pantalla")
    fila_clasificacion(eid, tid, 5.0)
    publica = cliente.get("/liga/pantalla/liga")
    assert publica.status_code == 200, publica.text
    cuerpo = publica.json()
    assert "portada" in cuerpo and "clasificacion" in cuerpo and "recientes" in cuerpo
    mias = cliente.get("/liga/pantalla/mias", headers=cab(ana, "aal2"))
    assert mias.status_code == 200, mias.text
    cuerpo_mias = mias.json()
    assert cuerpo_mias["yo"]["alias"] == alias_ana
    assert [e["id"] for e in cuerpo_mias["estrategias"]] == [eid]
    assert cuerpo_mias["ficha_primera"] is not None
    ficha = cliente.get(f"/liga/pantalla/ficha/{eid}", headers=cab(ana, "aal2"))
    assert ficha.status_code == 200, ficha.text
    assert ficha.json()["ficha"]["id"] == eid
    cadena = cliente.get(f"/liga/pantalla/ficha/{eid}", headers=cab(ana, "aal1"))
    assert cadena.status_code == 200
    _ = _Ident
