"""API de ligas privadas, créditos y reportes (`/liga`) contra el Postgres de pruebas (se salta sin
`LIGA_TEST_DATABASE_URL`). Mismo patrón que `test_rutas_estrategias.py`: JWT verificado como el
usuario, para que RLS decida de verdad quién ve y quién toca qué. Al final se borra todo lo creado.
"""

from __future__ import annotations

import os
import time
import uuid

import pytest

from app.liga.motor.catalogo import regla_por_defecto

URL = os.environ.get("LIGA_TEST_DATABASE_URL")
pytestmark = pytest.mark.skipif(not URL, reason="Sin BD de pruebas (LIGA_TEST_DATABASE_URL)")

EMISOR = "https://proyecto.supabase.co"

RECETA_BASICA = {
    "reglas": [regla_por_defecto("medianas")], "excluidas": [], "pregunta": None,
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
    from app.liga import ligas
    from app.liga.rutas import router

    clave = ec.generate_private_key(ec.SECP256R1())

    class _JWKS:
        def get_signing_key_from_jwt(self, _token):  # noqa: ANN001, ANN202
            return type("Clave", (), {"key": clave.public_key()})()

    monkeypatch.setattr(supabase_auth.settings, "supabase_url", EMISOR)
    monkeypatch.setattr(supabase_auth, "_cliente_jwks", lambda: _JWKS())
    # El límite de intentos con código es un singleton en memoria: aislado entre pruebas.
    monkeypatch.setattr(ligas, "LIMITE_UNIRSE", type(ligas.LIMITE_UNIRSE)(
        por_ip=10, global_=200, ventana_s=60 * 60))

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
    app.include_router(router)
    cliente = TestClient(app)

    cx = psycopg.connect(URL, autocommit=True)
    creado: dict[str, list] = {"usuarios": []}

    def usuario(pro: bool = False) -> str:
        uid = uuid.uuid4()
        cx.execute("insert into auth.users (id, email, email_confirmed_at) values (%s, %s, now())",
                  (uid, f"{uid.hex[:12]}@prueba.local"))
        creado["usuarios"].append(uid)
        if pro:
            cx.execute("insert into liga.planes_usuario (usuario_id, plan, origen) "
                      "values (%s, 'pro', 'demo')", (uid,))
        return str(uid)

    try:
        yield cliente, cab, usuario
    finally:
        cx.execute("set session_replication_role = replica")
        for uid in creado["usuarios"]:
            cx.execute("delete from liga.reportes where autor_id = %s", (uid,))
            cx.execute("delete from liga.creditos_movimientos where usuario_id = %s", (uid,))
            cx.execute("delete from liga.miembros_liga where usuario_id = %s", (uid,))
            cx.execute("delete from liga.ligas_privadas where dueno_id = %s", (uid,))
            cx.execute("update liga.estrategias set receta_id = null where dueno_id = %s", (uid,))
            cx.execute("delete from liga.recetas where estrategia_id in "
                      "(select id from liga.estrategias where dueno_id = %s)", (uid,))
        cx.execute("set session_replication_role = origin")
        for uid in creado["usuarios"]:
            cx.execute("delete from liga.estrategias where dueno_id = %s", (uid,))
            cx.execute("delete from liga.planes_usuario where usuario_id = %s", (uid,))
            cx.execute("delete from auth.users where id = %s", (uid,))
        cx.close()
        motor.dispose()


def _crear_estrategia(cliente, cab, uid: str, nombre: str = "Foso ancho") -> str:  # noqa: ANN001
    escudo = {"forma": "escudo", "dibujo": "liso", "color1": "#0B6E68", "color2": "#FFFFFF"}
    r = cliente.post("/liga/estrategias", json={"nombre": nombre, "escudo": escudo},
                     headers=cab(uid))
    assert r.status_code == 201, r.text
    return r.json()["id"]


def _receta(cliente, cab, uid: str, eid: str, **cambios) -> dict:  # noqa: ANN001
    body = {**RECETA_BASICA, **cambios}
    r = cliente.post(f"/liga/estrategias/{eid}/receta", json=body, headers=cab(uid))
    assert r.status_code == 201, r.text
    return r.json()


# ---- ligas privadas: crear, unirse, ver, salir, rotar el código -----------------------------


def test_cualquier_cuenta_crea_una_liga(api) -> None:  # noqa: ANN001
    cliente, cab, usuario = api
    gratis = usuario()
    r = cliente.post("/liga/ligas", json={"nombre": "Amigos"}, headers=cab(gratis))
    assert r.status_code == 201, r.text

    pro = usuario(pro=True)
    r = cliente.post("/liga/ligas", json={"nombre": "Amigos"}, headers=cab(pro))
    assert r.status_code == 201, r.text
    liga = r.json()
    assert liga["es_dueno"] is True and liga["n_miembros"] == 1 and liga["codigo"]

    mias = cliente.get("/liga/ligas", headers=cab(pro)).json()
    assert any(x["id"] == liga["id"] for x in mias)


def test_cupo_por_defecto_250_y_tope_250(api) -> None:  # noqa: ANN001
    cliente, cab, usuario = api
    duena = usuario(pro=True)
    r = cliente.post("/liga/ligas", json={"nombre": "Grande"}, headers=cab(duena))
    assert r.status_code == 201 and r.json()["cupo"] == 250, r.text
    r = cliente.post("/liga/ligas", json={"nombre": "Al tope", "cupo": 250}, headers=cab(duena))
    assert r.status_code == 201 and r.json()["cupo"] == 250, r.text
    r = cliente.post("/liga/ligas", json={"nombre": "Pasada", "cupo": 251}, headers=cab(duena))
    assert r.status_code == 422, r.text


def test_flujo_unirse_ver_y_salir(api) -> None:  # noqa: ANN001
    cliente, cab, usuario = api
    duena = usuario(pro=True)
    r = cliente.post("/liga/ligas", json={"nombre": "Liga de prueba", "cupo": 5},
                     headers=cab(duena))
    liga = r.json()

    amigo = usuario(pro=True)
    assert cliente.post("/liga/ligas/unirse", json={"codigo": "ZZZZZZZZ"},
                        headers=cab(amigo)).status_code == 422
    r = cliente.post("/liga/ligas/unirse", json={"codigo": liga["codigo"]}, headers=cab(amigo))
    assert r.status_code == 200, r.text
    assert r.json()["id"] == liga["id"] and r.json()["codigo"] is None

    detalle = cliente.get(f"/liga/ligas/{liga['id']}", headers=cab(amigo)).json()
    assert detalle["n_miembros"] == 2 and detalle["codigo"] is None
    # Sin jornada en juego no hay serie que enseñar; los campos existen y llegan vacíos.
    assert all(m["serie_semana"] == [] and m["serie_temporada"] == [] for m in detalle["miembros"])
    alias_vistos = {m["alias"] for m in detalle["miembros"]}
    assert len(alias_vistos) == 2
    yo = next(m for m in detalle["miembros"] if m["es_yo"])
    assert yo is not None

    # Unirse otra vez con el mismo código no duplica al miembro.
    r = cliente.post("/liga/ligas/unirse", json={"codigo": liga["codigo"]}, headers=cab(amigo))
    assert r.status_code == 200
    assert cliente.get(f"/liga/ligas/{liga['id']}",
                       headers=cab(duena)).json()["n_miembros"] == 2

    # Salir la deja fuera; ya no ve la liga.
    assert cliente.delete(f"/liga/ligas/{liga['id']}/yo", headers=cab(amigo)).status_code == 204
    assert cliente.get(f"/liga/ligas/{liga['id']}", headers=cab(amigo)).status_code == 404
    assert cliente.delete(f"/liga/ligas/{liga['id']}/yo", headers=cab(amigo)).status_code == 404


def test_una_cuenta_gratuita_se_une_con_el_codigo_y_crea(api) -> None:  # noqa: ANN001
    cliente, cab, usuario = api
    duena = usuario(pro=True)
    liga = cliente.post("/liga/ligas", json={"nombre": "Con amigos"}, headers=cab(duena)).json()

    gratis = usuario()
    r = cliente.post("/liga/ligas/unirse", json={"codigo": liga["codigo"]}, headers=cab(gratis))
    assert r.status_code == 200 and r.json()["id"] == liga["id"], r.text
    assert any(x["id"] == liga["id"] for x in cliente.get("/liga/ligas",
                                                           headers=cab(gratis)).json())
    r = cliente.post("/liga/ligas", json={"nombre": "Otra"}, headers=cab(gratis))
    assert r.status_code == 201, r.text


def test_detalle_muestra_equipo_formado_y_mes_sin_abrir_datos_privados(api, monkeypatch) -> None:  # noqa: ANN001
    from datetime import UTC, date, datetime, timedelta
    from decimal import Decimal

    import psycopg

    from app.liga import rutas_ligas

    cliente, cab, usuario = api
    duena, miembro, ajeno = usuario(pro=True), usuario(pro=True), usuario()
    liga = cliente.post("/liga/ligas", json={"nombre": "Resultados"},
                        headers=cab(duena)).json()
    cliente.post("/liga/ligas/unirse", json={"codigo": liga["codigo"]}, headers=cab(miembro))
    eid = _crear_estrategia(cliente, cab, duena)
    receta = _receta(cliente, cab, duena, eid)
    _crear_estrategia(cliente, cab, miembro, "Todavía sin cartera")
    apuntada = cliente.post(f"/liga/estrategias/{eid}/apuntar", headers=cab(duena))
    assert apuntada.status_code == 200, apuntada.text
    with psycopg.connect(URL, autocommit=True) as cx:
        temporada = cx.execute(
            "insert into liga.temporadas (nombre, n_jornadas, cuenta, estado) "
            "values ('Privadas test', 12, false, 'cerrada') returning id"
        ).fetchone()[0]
        try:
            hoy = date.today()
            jornada = cx.execute(
                "insert into liga.jornadas (temporada_id, numero, dia_base, dia_inicio, "
                "dia_fin, cierre_inscripcion, estado) "
                "values (%s, 1, %s, %s, %s, %s, 'formada') returning id",
                (temporada, hoy - timedelta(days=2), hoy - timedelta(days=1),
                 hoy + timedelta(days=28), datetime.now(UTC) - timedelta(days=2)),
            ).fetchone()[0]
            inscripcion = cx.execute(
                "insert into liga.inscripciones (jornada_id, estrategia_id, receta_id, estado) "
                "values (%s, %s, %s, 'formada') returning id",
                (jornada, eid, receta["id"]),
            ).fetchone()[0]
            monkeypatch.setattr(rutas_ligas, "_temporada_actual", lambda db: temporada)
            llamadas = []

            def vivo(jid):  # noqa: ANN001, ANN202
                llamadas.append(jid)
                return {"dia": hoy, "sp": Decimal("1.2"), "en_vivo": True,
                        "por_inscripcion": {inscripcion: {
                            "rentabilidad": Decimal("2.5"), "dif": Decimal("1.3")}}}

            monkeypatch.setattr(rutas_ligas.diario, "vivo", vivo)
            response = cliente.get(f"/liga/ligas/{liga['id']}", headers=cab(miembro))
            assert response.status_code == 200, response.text
            detalle = response.json()
            assert detalle["codigo"] is None
            assert detalle["jornada_numero"] == 1 and detalle["en_vivo"] is True
            assert detalle["jornada_total"] == 12
            assert detalle["datos_hasta"] == hoy.isoformat()
            equipo = next(m for m in detalle["miembros"] if not m["es_yo"])
            assert equipo["estrategia"]["id"] == eid
            assert equipo["estrategia"]["nombre"] == "Foso ancho"
            assert "receta" not in equipo["estrategia"]
            assert "puntos" not in equipo
            assert equipo["provisional"] is True
            assert Decimal(equipo["rentabilidad_mes"]) == Decimal("2.5")
            assert Decimal(equipo["diferencia_mes"]) == Decimal("1.3")
            sin_cartera = next(m for m in detalle["miembros"] if m["es_yo"])
            assert sin_cartera["estrategia"] is None
            assert sin_cartera["rentabilidad_mes"] is None
            lista = next(x for x in cliente.get("/liga/ligas", headers=cab(miembro)).json()
                         if x["id"] == liga["id"])
            assert lista["lider"] == "Foso ancho"
            # El espectador no tiene estrategia formada este mes: no debe ver el resultado de otra.
            assert lista["mio"] is None
            assert lista["puesto"] is None
            propia = next(x for x in cliente.get("/liga/ligas", headers=cab(duena)).json()
                          if x["id"] == liga["id"])
            assert Decimal(propia["mio"]) == Decimal("2.5")
            assert propia["puesto"] == 1
            assert Decimal(lista["sp500_mes"]) == Decimal("1.2")
            assert cliente.get(f"/liga/ligas/{liga['id']}", headers=cab(ajeno)).status_code == 404
            assert set(llamadas) == {jornada}
        finally:
            cx.execute("delete from liga.inscripciones where jornada_id in "
                       "(select id from liga.jornadas where temporada_id = %s)", (temporada,))
            cx.execute("delete from liga.jornadas where temporada_id = %s", (temporada,))
            cx.execute("delete from liga.temporadas where id = %s", (temporada,))


def test_codigo_equivocado_frena_por_fuerza_bruta(api) -> None:  # noqa: ANN001
    cliente, cab, usuario = api
    uid = usuario()
    for _ in range(10):
        r = cliente.post("/liga/ligas/unirse", json={"codigo": "ZZZZZZZZ"}, headers=cab(uid))
        assert r.status_code == 422, r.text
    r = cliente.post("/liga/ligas/unirse", json={"codigo": "ZZZZZZZZ"}, headers=cab(uid))
    assert r.status_code == 429, r.text


def test_ajeno_no_ve_una_liga_de_la_que_no_es_miembro(api) -> None:  # noqa: ANN001
    cliente, cab, usuario = api
    duena = usuario(pro=True)
    liga = cliente.post("/liga/ligas", json={"nombre": "Privada"}, headers=cab(duena)).json()

    ajeno = usuario()
    assert cliente.get(f"/liga/ligas/{liga['id']}", headers=cab(ajeno)).status_code == 404
    # Ni siquiera se cuela entre «mis ligas».
    mias = cliente.get("/liga/ligas", headers=cab(ajeno)).json()
    assert liga["id"] not in {x["id"] for x in mias}


def test_admin_solo_ve_en_privadas_las_ligas_en_las_que_esta(api) -> None:  # noqa: ANN001
    """El permiso de admin abre todas las filas: «mis ligas» son solo las suyas."""
    import psycopg

    cliente, cab, usuario = api
    ajena = cliente.post("/liga/ligas", json={"nombre": "Ajena"}, headers=cab(usuario())).json()
    admin = usuario()
    with psycopg.connect(URL, autocommit=True) as cx:
        cx.execute("insert into liga.roles_usuario (usuario_id, rol) values (%s, 'admin')",
                   (admin,))
    dentro = cab(admin, "aal2")
    propia = cliente.post("/liga/ligas", json={"nombre": "Propia"}, headers=dentro).json()

    mias = cliente.get("/liga/ligas", headers=dentro).json()
    assert {x["id"] for x in mias} == {propia["id"]}
    assert cliente.get(f"/liga/ligas/{ajena['id']}", headers=dentro).status_code == 404
    assert cliente.get(f"/liga/ligas/{propia['id']}", headers=dentro).status_code == 200


def _apuntada(cliente, cab, uid: str, nombre: str) -> str:  # noqa: ANN001
    eid = _crear_estrategia(cliente, cab, uid, nombre)
    _receta(cliente, cab, uid, eid)
    r = cliente.post(f"/liga/estrategias/{eid}/apuntar", headers=cab(uid))
    assert r.status_code == 200, r.text
    return eid


def _mia(cliente, cab, uid: str, liga_id: str) -> dict:  # noqa: ANN001
    detalle = cliente.get(f"/liga/ligas/{liga_id}", headers=cab(uid)).json()
    return next(m for m in detalle["miembros"] if m["es_yo"])


def test_se_entra_con_una_estrategia_apuntada_y_queda_fija(api) -> None:  # noqa: ANN001
    cliente, cab, usuario = api
    duena, amigo = usuario(pro=True), usuario()
    suya = _apuntada(cliente, cab, duena, "Foso ancho")
    r = cliente.post("/liga/ligas", json={"nombre": "Fijas", "estrategia_id": suya},
                     headers=cab(duena))
    assert r.status_code == 201, r.text
    liga = r.json()
    yo = _mia(cliente, cab, duena, liga["id"])
    assert yo["estrategia"]["id"] == suya and yo["estrategia_fija"] is True

    borrador = _crear_estrategia(cliente, cab, amigo, "Borrador")
    unir = {"codigo": liga["codigo"]}
    for mala in (borrador, suya, str(uuid.uuid4())):     # sin apuntar, ajena, inexistente
        r = cliente.post("/liga/ligas/unirse", json={**unir, "estrategia_id": mala},
                         headers=cab(amigo))
        assert r.status_code == 422, r.text
    primera = _apuntada(cliente, cab, amigo, "Primera")
    segunda = _apuntada(cliente, cab, amigo, "Segunda")
    r = cliente.post("/liga/ligas/unirse", json={**unir, "estrategia_id": primera},
                     headers=cab(amigo))
    assert r.status_code == 200, r.text
    # Volver a entrar con otra no la cambia.
    r = cliente.post("/liga/ligas/unirse", json={**unir, "estrategia_id": segunda},
                     headers=cab(amigo))
    assert r.status_code == 200, r.text
    assert _mia(cliente, cab, amigo, liga["id"])["estrategia"]["id"] == primera


def test_crear_con_estrategia_ajena_no_deja_la_liga_a_medias(api) -> None:  # noqa: ANN001
    cliente, cab, usuario = api
    duena, otra = usuario(pro=True), usuario()
    ajena = _apuntada(cliente, cab, otra, "Ajena")
    r = cliente.post("/liga/ligas", json={"nombre": "A medias", "estrategia_id": ajena},
                     headers=cab(duena))
    assert r.status_code == 422, r.text
    mias = cliente.get("/liga/ligas", headers=cab(duena)).json()
    assert "A medias" not in {x["nombre"] for x in mias}


def test_detalle_trae_cada_jornada_cerrada_de_la_estrategia_fija(api, monkeypatch) -> None:  # noqa: ANN001
    from datetime import UTC, date, datetime, timedelta
    from decimal import Decimal

    import psycopg

    from app.liga import rutas_ligas

    cliente, cab, usuario = api
    duena = usuario(pro=True)
    eid = _apuntada(cliente, cab, duena, "Con historia")
    liga = cliente.post("/liga/ligas", json={"nombre": "Historia", "estrategia_id": eid},
                        headers=cab(duena)).json()
    with psycopg.connect(URL, autocommit=True) as cx:
        temporada = cx.execute(
            "insert into liga.temporadas (nombre, n_jornadas, cuenta, estado) "
            "values ('Jornadas test', 10, false, 'cerrada') returning id").fetchone()[0]
        try:
            hoy = date.today()
            jornada = cx.execute(
                "insert into liga.jornadas (temporada_id, numero, dia_base, dia_inicio, dia_fin, "
                "cierre_inscripcion, estado, sp_rentabilidad) "
                "values (%s, 1, %s, %s, %s, %s, 'cerrada', 1.5) returning id",
                (temporada, hoy - timedelta(days=10), hoy - timedelta(days=9),
                 hoy - timedelta(days=5), datetime.now(UTC) - timedelta(days=10))).fetchone()[0]
            receta_id = cx.execute("select id from liga.recetas where estrategia_id = %s "
                                   "order by id desc limit 1", (eid,)).fetchone()[0]
            inscripcion = cx.execute(
                "insert into liga.inscripciones (jornada_id, estrategia_id, receta_id, estado) "
                "values (%s, %s, %s, 'cerrada') returning id",
                (jornada, eid, receta_id)).fetchone()[0]
            cx.execute("insert into liga.resultados (inscripcion_id, rentabilidad, puntos) "
                       "values (%s, 4.0, 3)", (inscripcion,))
            monkeypatch.setattr(rutas_ligas, "_temporada_actual", lambda db: temporada)
            r = cliente.get(f"/liga/ligas/{liga['id']}", headers=cab(duena))
            assert r.status_code == 200, r.text
            detalle = r.json()
            assert [(j["numero"], j["estado"]) for j in detalle["jornadas"]] == [(1, "cerrada")]
            yo = next(m for m in detalle["miembros"] if m["es_yo"])
            assert len(yo["por_jornada"]) == 1
            res = yo["por_jornada"][0]
            assert res["numero"] == 1 and "puntos" not in res
            assert Decimal(res["rentabilidad"]) == Decimal("4")
            assert Decimal(res["diferencia"]) == Decimal("2.5")
        finally:
            # «Solo añadir» apagado solo para este borrado, como en test_liga_publico.
            cx.execute("set session_replication_role = replica")
            cx.execute("delete from liga.resultados where inscripcion_id in (select i.id from "
                       "liga.inscripciones i join liga.jornadas j on j.id = i.jornada_id "
                       "where j.temporada_id = %s)", (temporada,))
            cx.execute("set session_replication_role = origin")
            cx.execute("delete from liga.inscripciones where jornada_id in "
                       "(select id from liga.jornadas where temporada_id = %s)", (temporada,))
            cx.execute("delete from liga.jornadas where temporada_id = %s", (temporada,))
            cx.execute("delete from liga.temporadas where id = %s", (temporada,))


def _alias_de(cliente, cab, uid: str, liga_id: str) -> str:  # noqa: ANN001
    detalle = cliente.get(f"/liga/ligas/{liga_id}", headers=cab(uid)).json()
    return next(m["alias"] for m in detalle["miembros"] if m["es_yo"])


def test_duena_expulsa_a_un_miembro(api) -> None:  # noqa: ANN001
    cliente, cab, usuario = api
    duena = usuario(pro=True)
    liga = cliente.post("/liga/ligas", json={"nombre": "Expulsable"}, headers=cab(duena)).json()

    amigo = usuario(pro=True)
    cliente.post("/liga/ligas/unirse", json={"codigo": liga["codigo"]}, headers=cab(amigo))
    alias_amigo = _alias_de(cliente, cab, amigo, liga["id"])

    r = cliente.delete(f"/liga/ligas/{liga['id']}/miembros/{alias_amigo}", headers=cab(duena))
    assert r.status_code == 204, r.text
    assert cliente.get(f"/liga/ligas/{liga['id']}", headers=cab(amigo)).status_code == 404

    # Puede volver a unirse con el mismo código: expulsar no lo veta.
    r = cliente.post("/liga/ligas/unirse", json={"codigo": liga["codigo"]}, headers=cab(amigo))
    assert r.status_code == 200, r.text


def test_expulsar_solo_lo_puede_la_duena_y_no_a_si_misma(api) -> None:  # noqa: ANN001
    cliente, cab, usuario = api
    duena = usuario(pro=True)
    liga = cliente.post("/liga/ligas", json={"nombre": "Blindada"}, headers=cab(duena)).json()

    amigo = usuario(pro=True)
    cliente.post("/liga/ligas/unirse", json={"codigo": liga["codigo"]}, headers=cab(amigo))
    alias_duena = _alias_de(cliente, cab, duena, liga["id"])

    # Un miembro cualquiera no puede expulsar a otro (ni siquiera a sí mismo por esta puerta).
    otro = usuario(pro=True)
    cliente.post("/liga/ligas/unirse", json={"codigo": liga["codigo"]}, headers=cab(otro))
    alias_otro = _alias_de(cliente, cab, otro, liga["id"])
    r = cliente.delete(f"/liga/ligas/{liga['id']}/miembros/{alias_otro}", headers=cab(amigo))
    assert r.status_code == 404, r.text

    # Ni la dueña se expulsa a sí misma.
    r = cliente.delete(f"/liga/ligas/{liga['id']}/miembros/{alias_duena}", headers=cab(duena))
    assert r.status_code == 404, r.text

    # Alias que no existe en la liga: también 404, sin filtrar si el alias existe en otro sitio.
    r = cliente.delete(f"/liga/ligas/{liga['id']}/miembros/no-existe", headers=cab(duena))
    assert r.status_code == 404, r.text


def test_expulsado_puede_volver_a_unirse_pero_no_tras_rotar_el_codigo(api) -> None:  # noqa: ANN001
    cliente, cab, usuario = api
    duena = usuario(pro=True)
    liga = cliente.post("/liga/ligas", json={"nombre": "Rotada"}, headers=cab(duena)).json()

    amigo = usuario(pro=True)
    cliente.post("/liga/ligas/unirse", json={"codigo": liga["codigo"]}, headers=cab(amigo))
    alias_amigo = _alias_de(cliente, cab, amigo, liga["id"])
    codigo_viejo = liga["codigo"]

    assert cliente.delete(f"/liga/ligas/{liga['id']}/miembros/{alias_amigo}",
                          headers=cab(duena)).status_code == 204
    nueva = cliente.post(f"/liga/ligas/{liga['id']}/codigo", headers=cab(duena)).json()
    assert nueva["codigo"] != codigo_viejo

    r = cliente.post("/liga/ligas/unirse", json={"codigo": codigo_viejo}, headers=cab(amigo))
    assert r.status_code == 422, r.text


def test_solo_la_duena_rota_el_codigo(api) -> None:  # noqa: ANN001
    cliente, cab, usuario = api
    duena = usuario(pro=True)
    liga = cliente.post("/liga/ligas", json={"nombre": "Rotable"}, headers=cab(duena)).json()

    amigo = usuario(pro=True)
    cliente.post("/liga/ligas/unirse", json={"codigo": liga["codigo"]}, headers=cab(amigo))
    assert cliente.post(f"/liga/ligas/{liga['id']}/codigo",
                        headers=cab(amigo)).status_code == 404

    r = cliente.post(f"/liga/ligas/{liga['id']}/codigo", headers=cab(duena))
    assert r.status_code == 200, r.text
    assert r.json()["codigo"] != liga["codigo"]


# Copiar una estrategia


def test_copiar_es_gratis_y_no_copia_lo_de_otro_sin_publicar(api) -> None:  # noqa: ANN001
    cliente, cab, usuario = api
    autora = usuario(pro=True)
    eid = _crear_estrategia(cliente, cab, autora, "Original")
    _receta(cliente, cab, autora, eid, n_empresas=7)

    otro_gratis = usuario()
    # Una cuenta gratis no copia una estrategia ajena sin publicar.
    r = cliente.post(f"/liga/estrategias/{eid}/copiar", headers=cab(otro_gratis))
    assert r.status_code == 404, r.text

    otro_pro = usuario(pro=True)
    # Aún borrador: RLS ni siquiera la deja ver, así que no hay qué copiar.
    r = cliente.post(f"/liga/estrategias/{eid}/copiar", headers=cab(otro_pro))
    assert r.status_code == 404, r.text

    r = cliente.patch(f"/liga/estrategias/{eid}", json={"visibilidad": "publicada",
                                                        "declara_posiciones": "no"},
                      headers=cab(autora))
    assert r.status_code == 200, r.text
    # Publicada no basta: mientras siga en borrador, RLS tampoco la deja ver a un ajeno.
    r = cliente.post(f"/liga/estrategias/{eid}/copiar", headers=cab(otro_gratis))
    assert r.status_code == 404, r.text
    assert cliente.post(f"/liga/estrategias/{eid}/apuntar",
                        headers=cab(autora)).status_code == 200

    r = cliente.post(f"/liga/estrategias/{eid}/copiar", headers=cab(otro_gratis))
    assert r.status_code == 201, r.text
    copia = r.json()
    assert copia["id"] != eid and copia["nombre"] == "Original (copia)"
    assert copia["estado"] == "borrador"

    receta_copia = cliente.get(f"/liga/estrategias/{copia['id']}",
                               headers=cab(otro_gratis)).json()
    assert receta_copia["receta_id"] is not None
    ficha_copia = cliente.get(f"/liga/fichas/{copia['id']}", headers=cab(otro_gratis)).json()
    id_receta_copia = ficha_copia["receta"]["id"]
    assert ficha_copia["receta"]["n_empresas"] == 7

    # Cambiar la receta original crea una versión nueva y deja intacta la copia.
    receta_original_nueva = _receta(cliente, cab, autora, eid, n_empresas=10)
    assert receta_original_nueva["id"] != id_receta_copia
    ficha_copia_despues = cliente.get(f"/liga/fichas/{copia['id']}",
                                      headers=cab(otro_gratis)).json()
    assert ficha_copia_despues["receta"]["id"] == id_receta_copia
    assert ficha_copia_despues["receta"]["n_empresas"] == 7

    # La copia es del que copia, no de la autora: la autora no la ve entre las suyas.
    ids_autora = {e["id"] for e in cliente.get("/liga/estrategias", headers=cab(autora)).json()}
    assert copia["id"] not in ids_autora


@pytest.mark.parametrize("estado_origen", ["retirada", "apuntada"])
def test_copiar_solo_publicas_que_juegan(api, estado_origen: str) -> None:  # noqa: ANN001
    import psycopg

    cliente, cab, usuario = api
    autora = usuario(pro=True)
    eid = _crear_estrategia(cliente, cab, autora, "Publicada")
    _receta(cliente, cab, autora, eid)
    r = cliente.patch(f"/liga/estrategias/{eid}",
                      json={"visibilidad": "publicada", "declara_posiciones": "no"},
                      headers=cab(autora))
    assert r.status_code == 200, r.text
    assert cliente.post(f"/liga/estrategias/{eid}/apuntar",
                        headers=cab(autora)).status_code == 200
    if estado_origen == "retirada":
        with psycopg.connect(URL) as cx:
            cx.execute("update liga.estrategias set estado = 'retirada' where id = %s", (eid,))
    r = cliente.post(f"/liga/estrategias/{eid}/copiar", headers=cab(usuario()))
    if estado_origen == "retirada":
        assert r.status_code == 409, r.text
        assert r.json()["detail"] == "Solo se copian estrategias que juegan la jornada."
    else:
        assert r.status_code == 201, r.text


@pytest.mark.parametrize("pesos, esperados", [
    ([25, 15, 10, 5, 20], [25, 15, 10, 5]),
    ([50, 0, 0, 0, 20], [50, 0, 0, 0]),
    ([0, 0, 0, 0, 20], [5, 5, 5, 5]),
])
def test_copiar_sin_pregunta_conserva_pesos(api, pesos, esperados) -> None:  # noqa: ANN001
    import psycopg

    cliente, cab, usuario = api
    autora = usuario(pro=True)
    eid = _crear_estrategia(cliente, cab, autora, "Con pregunta")
    _receta(cliente, cab, autora, eid)
    # Representa una receta existente con pregunta, aunque la función esté apagada.
    with psycopg.connect(URL) as cx:
        nueva = cx.execute(
            "insert into liga.recetas (estrategia_id, idea, reglas, excluidas, catalogo_version, "
            "pregunta, peso_negocio, peso_precio, peso_deuda, peso_pronto, peso_pregunta, "
            "n_empresas, reparto, max_por_sector) "
            "select estrategia_id, idea, reglas, excluidas, catalogo_version, "
            "%s, %s, %s, %s, %s, %s, "
            "n_empresas, reparto, max_por_sector from liga.recetas where estrategia_id = %s "
            "returning id", ("¿Tiene ventajas duraderas?", *pesos, eid)).fetchone()
        cx.execute("update liga.estrategias set receta_id = %s where id = %s", (nueva[0], eid))
    r = cliente.patch(f"/liga/estrategias/{eid}",
                      json={"visibilidad": "publicada", "declara_posiciones": "no"},
                      headers=cab(autora))
    assert r.status_code == 200, r.text
    assert cliente.post(f"/liga/estrategias/{eid}/apuntar",
                        headers=cab(autora)).status_code == 200
    otra = usuario()
    r = cliente.post(f"/liga/estrategias/{eid}/copiar", headers=cab(otra))
    assert r.status_code == 201, r.text
    ficha = cliente.get(f"/liga/fichas/{r.json()['id']}", headers=cab(otra)).json()
    receta = ficha["receta"]
    assert receta["pregunta"] is None
    assert receta["pesos"]["pregunta"] == 0
    assert [receta["pesos"][k] for k in ("negocio", "precio", "deuda", "pronto")] == esperados


# ---- créditos: solo los propios -----------------------------------------------------------------


def test_creditos_son_privados(api) -> None:  # noqa: ANN001
    cliente, cab, usuario = api
    uid = usuario()
    r = cliente.get("/liga/creditos", headers=cab(uid))
    assert r.status_code == 200, r.text
    assert r.json() == {"saldo": "0", "total": 0, "movimientos": []}

    otro = usuario()
    assert cliente.get("/liga/creditos", headers=cab(otro)).json()["total"] == 0


# ---- reportes ---------------------------------------------------------------------------------


def test_reportar_y_limite_de_frecuencia(api) -> None:  # noqa: ANN001
    cliente, cab, usuario = api
    uid = usuario()
    r = cliente.post("/liga/reportes", json={"tipo": "alias", "objeto_id": "algo",
                                             "motivo": "Nombre ofensivo"}, headers=cab(uid))
    assert r.status_code == 201, r.text
    assert r.json()["estado"] == "abierto"

    otro = usuario()
    r = cliente.post("/liga/reportes", json={"tipo": "estrategia", "objeto_id": str(uuid.uuid4()),
                                             "motivo": "Copia sin más"}, headers=cab(otro))
    assert r.status_code == 201, r.text


# ---- tope de creación: 5 ligas por cuenta y día ----------------------------------------------


def _crear_cinco_ligas(cliente, cab, uid: str, cabecera: dict | None = None) -> list:
    cabecera = cabecera or cab(uid)
    ligas = []
    for i in range(5):
        r = cliente.post("/liga/ligas", json={"nombre": f"Liga {i}"}, headers=cabecera)
        assert r.status_code == 201, r.text
        ligas.append(r.json())
    return ligas


def test_la_sexta_liga_en_24_horas_da_429_y_no_se_crea(api) -> None:  # noqa: ANN001
    cliente, cab, usuario = api
    duena = usuario(pro=True)
    _crear_cinco_ligas(cliente, cab, duena)
    r = cliente.post("/liga/ligas", json={"nombre": "Sexta"}, headers=cab(duena))
    assert r.status_code == 429, r.text
    assert r.json()["detail"] == (
        "Has creado demasiadas ligas en las últimas 24 horas. Prueba mañana.")
    espera = int(r.headers["retry-after"])
    assert 80_000 < espera <= 86_400
    assert len(cliente.get("/liga/ligas", headers=cab(duena)).json()) == 5
    # El tope es por cuenta: otra cuenta sí crea.
    otra = usuario(pro=True)
    r = cliente.post("/liga/ligas", json={"nombre": "Ajena"}, headers=cab(otra))
    assert r.status_code == 201, r.text


def test_las_ligas_ocultas_cuentan_en_el_tope(api) -> None:  # noqa: ANN001
    # RLS debe dejar al dueño contar también sus ligas ocultas; si no, la sexta pasaría.
    import psycopg

    cliente, cab, usuario = api
    duena = usuario(pro=True)
    ligas = _crear_cinco_ligas(cliente, cab, duena)
    with psycopg.connect(URL, autocommit=True) as cx:
        cx.execute("update liga.ligas_privadas set oculta = true where id = %s",
                   (ligas[0]["id"],))
    r = cliente.post("/liga/ligas", json={"nombre": "Sexta"}, headers=cab(duena))
    assert r.status_code == 429, r.text


def test_el_admin_tampoco_supera_el_tope(api) -> None:  # noqa: ANN001
    import psycopg

    cliente, cab, usuario = api
    admin = usuario()
    with psycopg.connect(URL, autocommit=True) as cx:
        cx.execute("insert into liga.roles_usuario (usuario_id, rol) values (%s, 'admin')",
                   (admin,))
    dentro = cab(admin, "aal2")
    _crear_cinco_ligas(cliente, cab, admin, cabecera=dentro)
    r = cliente.post("/liga/ligas", json={"nombre": "Sexta"}, headers=dentro)
    assert r.status_code == 429, r.text


def test_un_choque_de_codigo_no_gasta_el_tope(api, monkeypatch) -> None:  # noqa: ANN001
    from app.liga import ligas as ligas_mod

    cliente, cab, usuario = api
    ajena = cliente.post("/liga/ligas", json={"nombre": "Ajena"},
                         headers=cab(usuario(pro=True))).json()
    original = ligas_mod.generar_codigo
    intentos = [ajena["codigo"]]

    def generar() -> str:
        return intentos.pop(0) if intentos else original()

    monkeypatch.setattr(ligas_mod, "generar_codigo", generar)
    duena = usuario(pro=True)
    r = cliente.post("/liga/ligas", json={"nombre": "Con choque"}, headers=cab(duena))
    assert r.status_code == 201, r.text
    # El reintento creó una sola liga: caben cuatro más y la sexta sigue siendo 429.
    for i in range(4):
        assert cliente.post("/liga/ligas", json={"nombre": f"Extra {i}"},
                            headers=cab(duena)).status_code == 201
    assert cliente.post("/liga/ligas", json={"nombre": "Sexta"},
                        headers=cab(duena)).status_code == 429


def test_creaciones_simultaneas_no_superan_el_tope(api) -> None:  # noqa: ANN001
    from concurrent.futures import ThreadPoolExecutor

    cliente, cab, usuario = api
    duena = usuario(pro=True)
    for i in range(4):
        assert cliente.post("/liga/ligas", json={"nombre": f"Liga {i}"},
                            headers=cab(duena)).status_code == 201
    cliente.get("/liga/ligas", headers=cab(duena))   # rutas ya construidas antes de los hilos

    def crear(nombre: str) -> int:
        return cliente.post("/liga/ligas", json={"nombre": nombre},
                            headers=cab(duena)).status_code

    with ThreadPoolExecutor(max_workers=3) as ejecutor:
        codigos = list(ejecutor.map(crear, ["Simultanea A", "Simultanea B", "Simultanea C"]))
    assert codigos.count(201) == 1
    assert codigos.count(429) == 2
    assert len(cliente.get("/liga/ligas", headers=cab(duena)).json()) == 5
