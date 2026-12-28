"""Declaración de edad y elegibilidad del premio anual."""
import os
import time
import uuid
from datetime import date, timedelta
from decimal import Decimal
from types import SimpleNamespace

import pytest

from app.liga.procesos import premio

URL = os.environ.get("LIGA_TEST_DATABASE_URL")
EMISOR = "https://proyecto.supabase.co"


class _Resultado:
    def __init__(self, filas):
        self.filas = filas

    def scalar(self):
        return self.filas[0]

    scalar_one = scalar

    def all(self):
        return self.filas


class _Db:
    def __init__(self, mayor_de_edad):
        self.mayor_de_edad = mayor_de_edad

    def execute(self, sql, params=None):
        q = str(sql)
        if "liga.ajustes" in q:
            return _Resultado([True if params["c"] == premio.AJUSTE_VISIBLE else None])
        if "from liga.temporadas" in q:
            return _Resultado([SimpleNamespace(id=1, nombre="Temporada", estado="abierta",
                                               n_jornadas=52)])
        if "count(distinct date_trunc('month', dia_inicio))" in q:
            assert params == {"t": 1}
            return _Resultado([12])
        assert "join liga.perfiles_privados pp on pp.id = e.dueno_id" in q
        assert "pp.edad >= 18" in q
        if "count(distinct" in q:
            assert "e.opta_premio" in q
            return _Resultado([int(self.mayor_de_edad)])
        assert "i.optaba_premio" in q
        return _Resultado([SimpleNamespace(cuenta="cuenta", numero=n, dia_inicio=date(2030, n, 1),
                                          rentabilidad=Decimal(1))
                           for n in range(1, 11)] if self.mayor_de_edad else [])

    def get(self, modelo, clave):
        return None

    def close(self):
        pass


@pytest.mark.parametrize("mayor_de_edad", [False, True])
def test_cuenta_solo_si_declara_18_o_mas(mayor_de_edad):
    db = _Db(mayor_de_edad)
    assert len(premio.cuentas_elegibles(db, 1, 12)) == int(mayor_de_edad)
    publico = premio.estado_publico(lambda: db)
    assert publico["cuentas"] == int(mayor_de_edad)
    assert publico["temporada"]["n_jornadas"] == 52
    assert publico["temporada"]["n_meses"] == 12


@pytest.mark.parametrize("mensuales", [False, True])
def test_diez_jornadas_exigen_diez_meses_distintos(mensuales):
    class Db:
        def execute(self, sql, params=None):
            return _Resultado([
                SimpleNamespace(cuenta="cuenta", numero=n + 1, rentabilidad=Decimal(1),
                                dia_inicio=date(2030, n + 1, 1) if mensuales
                                else date(2030, 1, 1) + timedelta(weeks=n))
                for n in range(premio.motor.MIN_MESES)])

    cuentas = premio.cuentas_elegibles(Db(), 1, 12)
    assert len(cuentas) == int(mensuales)
    if mensuales:
        assert cuentas[0].jornadas == premio.motor.MIN_MESES
        assert cuentas[0].rentabilidad == premio.motor.acumulada(
            [Decimal(1)] * premio.motor.MIN_MESES + [None, None])


@pytest.fixture
def api(monkeypatch):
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
    from app.liga import rutas

    clave = ec.generate_private_key(ec.SECP256R1())

    class _JWKS:
        def get_signing_key_from_jwt(self, _token):
            return type("Clave", (), {"key": clave.public_key()})()

    monkeypatch.setattr(supabase_auth.settings, "supabase_url", EMISOR)
    monkeypatch.setattr(supabase_auth, "_cliente_jwks", lambda: _JWKS())
    motor = create_engine(URL.replace("postgresql://", "postgresql+psycopg://", 1))
    fabrica = sessionmaker(bind=motor)
    monkeypatch.setattr(liga_db, "SessionLocal", fabrica)
    monkeypatch.setattr(app_db, "SessionLocal", fabrica)
    monkeypatch.setattr(app_db, "SessionLocalSistema", fabrica)

    def cab(uid, aal="aal1", email=None):
        ahora = int(time.time())
        claims = {"sub": uid, "aud": "authenticated", "role": "authenticated",
                  "iss": EMISOR + "/auth/v1", "exp": ahora + 3600, "iat": ahora, "aal": aal}
        if email is not None:
            claims["email"] = email
        return {"Authorization": "Bearer " + jwt.encode(claims, clave, algorithm="ES256")}

    from starlette.exceptions import HTTPException as StarletteHTTPException

    from app.main import translated_http_error

    app = FastAPI()
    app.include_router(rutas.router)
    app.add_exception_handler(StarletteHTTPException, translated_http_error)
    cx = psycopg.connect(URL, autocommit=True)
    usuarios = []
    prefijo = "blog-test-" + uuid.uuid4().hex

    def usuario(admin=False):
        uid = uuid.uuid4()
        cx.execute("insert into auth.users (id, email, email_confirmed_at) values (%s,%s,now())",
                   (uid, f"{uid.hex}@prueba.local"))
        usuarios.append(uid)
        if admin:
            cx.execute("insert into liga.roles_usuario (usuario_id, rol) values (%s,'admin')",
                       (uid,))
        return str(uid)

    try:
        with TestClient(app) as cliente:
            yield cliente, cab, usuario, cx, prefijo
    finally:
        for uid in reversed(usuarios):
            cx.execute("delete from auth.users where id = %s", (uid,))
        cx.close()
        motor.dispose()



@pytest.mark.skipif(not URL, reason="Sin BD de pruebas (LIGA_TEST_DATABASE_URL)")
def test_declarar_edad_una_sola_vez(api):
    cliente, cab, usuario, cx, _ = api
    uid = usuario()

    def leer_edad():
        sql = "select edad, edad_declarada_en from liga.perfiles_privados where id = %s"
        return cx.execute(sql, (uid,)).fetchone()

    assert leer_edad() == (None, None)
    respuesta = cliente.put("/liga/yo/edad", headers=cab(uid), json={"edad": 13})
    assert respuesta.status_code == 422
    assert leer_edad() == (None, None)
    respuesta = cliente.put("/liga/yo/edad", headers=cab(uid), json={"edad": 17})
    assert respuesta.status_code == 200
    assert respuesta.json() == {"edad": 17}
    edad, fecha = leer_edad()
    assert edad == 17
    assert fecha is not None
    respuesta = cliente.put("/liga/yo/edad", headers=cab(uid), json={"edad": 30})
    assert respuesta.status_code == 409
    assert leer_edad() == (17, fecha)
    respuesta = cliente.get("/liga/yo", headers=cab(uid))
    assert respuesta.status_code == 200
    assert respuesta.json()["edad_declarada"] is True
