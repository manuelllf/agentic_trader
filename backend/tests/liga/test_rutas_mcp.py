"""API `/liga/mcp`: lectura exclusiva del titular para asistentes OAuth.

Incluye pruebas de contrato y proyeccion sin BD, mas pruebas de integracion con RLS real
contra Postgres cuando `LIGA_TEST_DATABASE_URL` esta definida.
"""

from __future__ import annotations

import os
import time
import uuid
from contextlib import contextmanager
from datetime import UTC, date, datetime, timedelta
from decimal import Decimal
from types import SimpleNamespace

import jwt
import pytest
from cryptography.hazmat.primitives.asymmetric import ec
from fastapi import FastAPI
from fastapi.testclient import TestClient

from app import precios, supabase_auth
from app.liga import acceso, comparativa, estrategias, rutas_mcp, rutas_mcp_permisos, rutas_publicas
from app.liga.db import db_usuario
from app.liga.motor.catalogo import regla_por_defecto
from app.liga.procesos import diario
from app.precios import Cierre

EMISOR = "https://proyecto.supabase.co"
CLAVE = ec.generate_private_key(ec.SECP256R1())
URL = os.environ.get("LIGA_TEST_DATABASE_URL")

CAMPOS_PROHIBIDOS = {
    "email", "correo", "correo_avisos", "plan", "plan_pago", "plan_pago_hasta",
    "pase_liga", "suscripcion", "push", "endpoint", "p256dh", "auth", "ip",
    "alias", "autor", "casa", "casa_clave", "casa_metodologia", "coste_usd", "creditos",
}


class _JWKS:
    def get_signing_key_from_jwt(self, _token: str):  # noqa: ANN202
        return type("Clave", (), {"key": CLAVE.public_key()})()


def _token(uid: str, client_id: str | None = "cliente-mcp-1", aal: str = "aal1") -> str:
    ahora = int(time.time())
    claims = {
        "sub": uid, "aud": "authenticated", "role": "authenticated",
        "iss": EMISOR + "/auth/v1", "exp": ahora + 3600, "iat": ahora, "aal": aal,
    }
    if client_id is not None:
        claims["client_id"] = client_id
    return jwt.encode(claims, CLAVE, algorithm="ES256")


def _cab(uid: str, client_id: str | None = "cliente-mcp-1", aal: str = "aal1") -> dict[str, str]:
    return {"Authorization": f"Bearer {_token(uid, client_id, aal)}"}


def _claves_recursivas(obj) -> set[str]:  # noqa: ANN001
    claves: set[str] = set()
    if isinstance(obj, dict):
        for k, v in obj.items():
            claves.add(k)
            claves |= _claves_recursivas(v)
    elif isinstance(obj, list):
        for item in obj:
            claves |= _claves_recursivas(item)
    return claves


class _ResultadoFalso:
    def __init__(self, filas: list) -> None:
        self._filas = filas

    def all(self) -> list:
        return list(self._filas)

    def one(self):  # noqa: ANN201
        assert self._filas, "Se esperaba una fila en sesion falsa"
        return self._filas[0]

    def one_or_none(self):  # noqa: ANN201
        return self._filas[0] if self._filas else None

    scalar_one = one

    def scalar_one_or_none(self):  # noqa: ANN201
        return self._filas[0] if self._filas else None

    def scalars(self):  # noqa: ANN201
        return self

    def scalar(self):  # noqa: ANN201
        return self._filas[0] if self._filas else None


class _SesionFalsa:
    def __init__(self, respuestas: list[list]) -> None:
        self._respuestas = list(respuestas)
        self.consultas: list[tuple[str, dict | None]] = []
        self.objetos: list = []

    def execute(self, sql, params=None):  # noqa: ANN001, ANN201
        self.consultas.append((str(sql), params))
        assert self._respuestas, "Consulta inesperada en sesion falsa"
        return _ResultadoFalso(self._respuestas.pop(0))

    @contextmanager
    def begin_nested(self):  # noqa: ANN201
        yield

    def add(self, obj) -> None:  # noqa: ANN001
        self.objetos.append(obj)

    def flush(self) -> None:
        for idx, obj in enumerate(self.objetos, start=1):
            if getattr(obj, "id", None) is None:
                obj.id = 100 + idx

    def refresh(self, _obj) -> None:  # noqa: ANN001
        return None


BORRADOR_VALIDO = {
    "nombre": "Calidad Global",
    "idea": "Empresas con buen negocio y poca deuda",
    "reglas": [regla_por_defecto("sin_tabaco")],
    "excluidas": [],
    "pregunta": None,
    "pesos": {"negocio": 50, "precio": 0, "deuda": 0, "pronto": 0, "pregunta": 0},
    "n_empresas": 5,
    "reparto": "igual",
    "max_por_sector": 0,
}


# ---- Pruebas de contrato sin Postgres ------------------------------------------------------------


def test_rutas_mcp_registradas_en_app_solo_lectura() -> None:
    from app.main import app

    def _desplegar(rutas_lista) -> list:  # noqa: ANN001
        salida = []
        for ruta in rutas_lista:
            if hasattr(ruta, "effective_candidates"):
                salida.extend(_desplegar(ruta.effective_candidates()))
            else:
                salida.append(ruta)
        return salida

    rutas = {
        r.path: r.methods
        for r in _desplegar(app.routes)
        if getattr(r, "path", "").startswith("/liga/mcp/")
    }
    assert set(rutas) == {
        "/liga/mcp/estrategias",
        "/liga/mcp/estrategias/{id}",
        "/liga/mcp/estrategias/{id}/atribucion",
        "/liga/mcp/resultados",
        "/liga/mcp/posicion",
        "/liga/mcp/borradores",
    }
    for ruta, metodos in rutas.items():
        if ruta == "/liga/mcp/borradores":
            assert metodos == {"POST"}, f"{ruta} solo puede admitir POST: {metodos}"
        else:
            assert metodos <= {"GET", "HEAD"}, f"{ruta} admite metodos de escritura: {metodos}"


def test_mcp_exige_sesion_y_acepta_token_oauth(monkeypatch) -> None:  # noqa: ANN001
    _sin_falta_aal2(monkeypatch)
    monkeypatch.setattr(supabase_auth.settings, "supabase_url", EMISOR)
    monkeypatch.setattr(supabase_auth, "_cliente_jwks", lambda: _JWKS())

    app = FastAPI()
    app.include_router(rutas_mcp.router)
    app.dependency_overrides[db_usuario] = lambda: _SesionFalsa([[]])
    cliente = TestClient(app)

    assert cliente.get("/liga/mcp/estrategias").status_code == 401
    uid = str(uuid.uuid4())
    r = cliente.get("/liga/mcp/estrategias", headers=_cab(uid, client_id="claude-oauth"))
    assert (r.status_code, r.json()) == (200, [])


def test_mcp_estrategias_y_detalle_proyectan_solo_campos_permitidos(monkeypatch) -> None:  # noqa: ANN001
    _sin_falta_aal2(monkeypatch)
    monkeypatch.setattr(supabase_auth.settings, "supabase_url", EMISOR)
    monkeypatch.setattr(supabase_auth, "_cliente_jwks", lambda: _JWKS())

    uid = str(uuid.uuid4())
    eid = str(uuid.uuid4())
    ahora = datetime(2026, 12, 1, 10, 0, tzinfo=UTC)
    periodo = {
        "numero": 4, "dia_base": date(2026, 11, 2), "dia_fin": date(2026, 11, 30),
        "rentabilidad": Decimal("4.5000"), "sp500": Decimal("2.0000"),
        "temporada_id": 1, "jornada_id": 10,
    }

    monkeypatch.setattr(comparativa, "periodos_cerrados", lambda _db, _ids: {eid: [periodo]})
    monkeypatch.setattr(estrategias, "nombres_de_la_foto", lambda _t: {"AAPL": "Apple Inc."})
    monkeypatch.setattr(
        diario, "vivo",
        lambda _jid: {
            "dia": date(2026, 12, 10),
            "sp": Decimal("1.2000"),
            "por_inscripcion": {
                77: {"rentabilidad": Decimal("2.7000"), "dif": Decimal("1.5000")}
            },
        },
    )

    app = FastAPI()
    app.include_router(rutas_mcp.router)
    cliente = TestClient(app)

    # Listado
    fila_lista = SimpleNamespace(
        id=eid, nombre="Calidad", estado="jugando", visibilidad="privada", cada_dia_1="revisar",
    )
    app.dependency_overrides[db_usuario] = lambda: _SesionFalsa([[fila_lista]])
    r = cliente.get("/liga/mcp/estrategias?incluir_borradores=false", headers=_cab(uid))
    assert r.status_code == 200
    datos = r.json()
    assert len(datos) == 1
    assert datos[0]["id"] == eid
    assert datos[0]["renueva_cada_dia_1"] is True
    assert datos[0]["ultima_jornada"]["numero"] == 4
    assert datos[0]["ultima_jornada"]["diferencia"] == "2.5000"
    assert not (_claves_recursivas(datos) & CAMPOS_PROHIBIDOS)

    # Detalle de estrategia propia
    fila_det = SimpleNamespace(
        id=eid, nombre="Calidad", estado="jugando", visibilidad="privada",
        cada_dia_1="mantener", receta_id=9,
    )
    fila_rec = SimpleNamespace(
        id=9, idea="Buenas empresas", reglas=[regla_por_defecto("sin_tabaco")],
        excluidas=[], catalogo_version=1, pregunta=None,
        peso_negocio=50, peso_precio=0, peso_deuda=0, peso_pronto=0, peso_pregunta=0,
        n_empresas=5, reparto="igual", max_por_sector=0, creada=ahora,
    )
    fila_ins = SimpleNamespace(
        id=77, jornada_id=11, jornada_numero=5, jornada_estado="formada",
        dia_base=date(2026, 12, 1),
    )
    fila_pos = SimpleNamespace(ticker="AAPL", peso=Decimal("20.0000"))
    app.dependency_overrides[db_usuario] = lambda: _SesionFalsa(
        [[fila_det], [fila_rec], [fila_ins], [fila_pos]]
    )
    r_det = cliente.get(f"/liga/mcp/estrategias/{eid}", headers=_cab(uid))
    assert r_det.status_code == 200
    det = r_det.json()
    assert det["renueva_cada_dia_1"] is False
    assert det["receta"]["n_empresas"] == 5
    assert det["posiciones"] == [{
        "ticker": "AAPL", "nombre": "Apple", "peso": "20.0000", "fecha_entrada": "2026-12-01",
    }]
    assert det["jornada_en_curso"]["rentabilidad"] == "2.7000"
    assert det["jornada_en_curso"]["sp500"] == "1.2000"
    assert det["metricas"]["jornadas"] == 1
    assert "puntos" not in det["metricas"]
    assert "ganadas" not in det["metricas"]
    assert det["metricas"]["acumulado"]["rentabilidad"] == "4.5000"
    assert not (_claves_recursivas(det) & CAMPOS_PROHIBIDOS)

    # Estrategia ajena o inexistente -> 404 generico
    app.dependency_overrides[db_usuario] = lambda: _SesionFalsa([[]])
    r_404 = cliente.get(f"/liga/mcp/estrategias/{uuid.uuid4()}", headers=_cab(uid))
    assert r_404.status_code == 404


def test_mcp_resultados_limites_y_posicion_solo_devuelve_propias(monkeypatch) -> None:  # noqa: ANN001
    _sin_falta_aal2(monkeypatch)
    monkeypatch.setattr(supabase_auth.settings, "supabase_url", EMISOR)
    monkeypatch.setattr(supabase_auth, "_cliente_jwks", lambda: _JWKS())

    uid = str(uuid.uuid4())
    mia_id = str(uuid.uuid4())
    ajena_id = str(uuid.uuid4())

    app = FastAPI()
    app.include_router(rutas_mcp.router)
    cliente = TestClient(app)

    # Validacion de limite 1..52
    app.dependency_overrides[db_usuario] = lambda: _SesionFalsa([[]])
    assert cliente.get("/liga/mcp/resultados?limite=0", headers=_cab(uid)).status_code == 422
    assert cliente.get("/liga/mcp/resultados?limite=53", headers=_cab(uid)).status_code == 422

    # Posicion: 2 equipos en clasificacion (uno ajeno en puesto 1, uno propio en puesto 2).
    temp = rutas_publicas.TemporadaOut(
        id=1, nombre="Temporada 1", cuenta=True, estado="en_juego", n_jornadas=12,
    )
    monkeypatch.setattr(rutas_publicas, "_temporada", lambda _db, _tid: temp)
    monkeypatch.setattr(rutas_publicas, "_clasificacion_viva_activa", lambda: False)
    monkeypatch.setattr(
        comparativa, "rentabilidad_sp_temporada", lambda _db, _t, _sp: Decimal("3.0"),
    )
    monkeypatch.setattr(
        comparativa, "retornos_acumulados",
        lambda _db, _ids, *_a, **_k: {
            ajena_id: {"rentabilidad": Decimal("10.0000")},
            mia_id: {"rentabilidad": Decimal("6.0000")},
        },
    )

    f_ajena = SimpleNamespace(
        _mapping={
            "eid": ajena_id, "nombre": "Ajena", "creada": datetime(2026, 1, 1, tzinfo=UTC),
            "jornadas": 2, "dif_sp": Decimal("7.0000"),
        }
    )
    f_ajena.eid = ajena_id
    f_mia = SimpleNamespace(
        _mapping={
            "eid": mia_id, "nombre": "Mia", "creada": datetime(2026, 1, 2, tzinfo=UTC),
            "jornadas": 2, "dif_sp": Decimal("3.0000"),
        }
    )
    f_mia.eid = mia_id

    app.dependency_overrides[db_usuario] = lambda: _SesionFalsa([[mia_id], [f_ajena, f_mia]])
    r_pos = cliente.get("/liga/mcp/posicion", headers=_cab(uid))
    assert r_pos.status_code == 200
    pos = r_pos.json()
    assert pos["total_equipos"] == 2
    assert len(pos["estrategias"]) == 1
    assert pos["estrategias"][0]["estrategia_id"] == mia_id
    assert pos["estrategias"][0]["posicion"] == 2
    assert pos["estrategias"][0]["rentabilidad_acumulada"] == "6.0000"
    assert ajena_id not in str(pos)
    assert "Ajena" not in str(pos)
    assert not (_claves_recursivas(pos) & CAMPOS_PROHIBIDOS)


def test_escudo_neutro_genera_valores_validos() -> None:
    e1 = rutas_mcp._escudo_neutro("Calidad Global")
    assert e1 == {
        "forma": "circulo", "dibujo": "liso",
        "color1": "#0B6E68", "color2": "#111827", "iniciales": "CG",
    }
    assert rutas_mcp._escudo_neutro("Éxito")["iniciales"] == "EX"
    assert rutas_mcp._escudo_neutro("Ñandú")["iniciales"] == "ÑA"
    assert rutas_mcp._escudo_neutro("!!!") ["iniciales"] is None


def test_mcp_permisos_solo_sesion_de_navegador_y_crud(monkeypatch) -> None:  # noqa: ANN001
    _sin_falta_aal2(monkeypatch)
    monkeypatch.setattr(supabase_auth.settings, "supabase_url", EMISOR)
    monkeypatch.setattr(supabase_auth, "_cliente_jwks", lambda: _JWKS())

    app = FastAPI()
    app.include_router(rutas_mcp_permisos.router, prefix="/liga")
    ahora = datetime(2026, 12, 15, 12, 0, tzinfo=UTC)
    uid = str(uuid.uuid4())
    cab_nav = _cab(uid, client_id=None)
    cab_oauth = _cab(uid, client_id="claude-oauth")

    # Token OAuth con client_id recibe 403 en las tres rutas de permisos.
    cliente = TestClient(app)
    assert cliente.get("/liga/mcp-permisos", headers=cab_oauth).status_code == 403
    assert cliente.put(
        "/liga/mcp-permisos/claude-oauth", json={"borradores": True}, headers=cab_oauth,
    ).status_code == 403
    assert cliente.delete(
        "/liga/mcp-permisos/claude-oauth", headers=cab_oauth,
    ).status_code == 403

    # Sesion de navegador: GET, PUT y DELETE funcionan.
    fila = SimpleNamespace(client_id="claude-oauth", borradores=True, actualizado_en=ahora)
    app.dependency_overrides[db_usuario] = lambda: _SesionFalsa([[fila]])
    r_get = cliente.get("/liga/mcp-permisos", headers=cab_nav)
    assert r_get.status_code == 200
    assert r_get.json() == [{
        "client_id": "claude-oauth", "borradores": True, "actualizado_en": "2026-12-15T12:00:00Z",
        "confirmado_aal2_en": None,
    }]

    app.dependency_overrides[db_usuario] = lambda: _SesionFalsa([[fila]])
    r_put = cliente.put(
        "/liga/mcp-permisos/claude-oauth", json={"borradores": True}, headers=cab_nav,
    )
    assert r_put.status_code == 200
    assert r_put.json()["borradores"] is True

    # Campos extra rechazados (Pydantic estricto).
    assert cliente.put(
        "/liga/mcp-permisos/claude-oauth",
        json={"borradores": True, "usuario_id": uid}, headers=cab_nav,
    ).status_code == 422

    app.dependency_overrides[db_usuario] = lambda: _SesionFalsa([[]])
    r_del = cliente.delete("/liga/mcp-permisos/claude-oauth", headers=cab_nav)
    assert r_del.status_code == 204


def test_mcp_borradores_sin_postgres_guardas_validacion_y_limite(monkeypatch) -> None:  # noqa: ANN001
    _sin_falta_aal2(monkeypatch)
    monkeypatch.setattr(supabase_auth.settings, "supabase_url", EMISOR)
    monkeypatch.setattr(supabase_auth, "_cliente_jwks", lambda: _JWKS())
    monkeypatch.setattr(
        rutas_mcp, "_LIMITE_BORRADORES", acceso.LimiteFrecuencia(tope=5, ventana_s=3600),
    )

    app = FastAPI()
    app.include_router(rutas_mcp.router)
    cliente = TestClient(app)
    uid = str(uuid.uuid4())
    otro_uid = str(uuid.uuid4())
    cab_nav = _cab(uid, client_id=None)
    cab_oauth = _cab(uid, client_id="claude-oauth")

    # 1. Sesion de navegador sin client_id recibe 403.
    app.dependency_overrides[db_usuario] = lambda: _SesionFalsa([])
    r_nav = cliente.post("/liga/mcp/borradores", json=BORRADOR_VALIDO, headers=cab_nav)
    assert r_nav.status_code == 403

    # 2. Sin permiso (fila ausente o borradores=False) -> 403 indicando Tu cuenta.
    for resp_perm in ([], [False]):
        app.dependency_overrides[db_usuario] = lambda r=resp_perm: _SesionFalsa([r])
        r_sin = cliente.post("/liga/mcp/borradores", json=BORRADOR_VALIDO, headers=cab_oauth)
        assert r_sin.status_code == 403
        assert "Tu cuenta" in r_sin.json()["detail"]

    # 3. Campos extra (como visibilidad/estado/escudo) -> 422.
    app.dependency_overrides[db_usuario] = lambda: _SesionFalsa([])
    r_extra = cliente.post(
        "/liga/mcp/borradores",
        json={**BORRADOR_VALIDO, "visibilidad": "publicada"},
        headers=cab_oauth,
    )
    assert r_extra.status_code == 422

    # 4. Receta invalida -> 422 y no inserta nada en BD (solo la consulta de permiso).
    sesion_invalida = _SesionFalsa([[True]])
    app.dependency_overrides[db_usuario] = lambda: sesion_invalida
    receta_mala = {
        **BORRADOR_VALIDO,
        "pesos": {"negocio": 0, "precio": 0, "deuda": 0, "pronto": 0, "pregunta": 0},
    }
    r_mal = cliente.post("/liga/mcp/borradores", json=receta_mala, headers=cab_oauth)
    assert r_mal.status_code == 422
    assert len(sesion_invalida.consultas) == 1
    assert not sesion_invalida.objetos

    # 5. Con permiso -> 201 con {id, nombre, estado, receta_id} y tope de 5 por hora por usuario.
    # El intento invalido anterior ya gasto 1 golpe del limite de uid; quedan 4 hasta el 429.
    eid = uuid.uuid4()
    for _ in range(4):
        fila_est = SimpleNamespace(
            id=eid, nombre="Calidad Global", estado="borrador", visibilidad="privada",
        )
        sesion_ok = _SesionFalsa([[True], [fila_est], [SimpleNamespace(id=101)], []])
        app.dependency_overrides[db_usuario] = lambda s=sesion_ok: s
        r_ok = cliente.post("/liga/mcp/borradores", json=BORRADOR_VALIDO, headers=cab_oauth)
        assert r_ok.status_code == 201
        assert r_ok.json() == {
            "id": str(eid), "nombre": "Calidad Global", "estado": "borrador", "receta_id": 101,
        }

    # 6to intento en la hora para uid -> 429.
    app.dependency_overrides[db_usuario] = lambda: _SesionFalsa([[True]])
    r_429 = cliente.post("/liga/mcp/borradores", json=BORRADOR_VALIDO, headers=cab_oauth)
    assert r_429.status_code == 429

    # Otro usuario no comparte limite con uid.
    fila_otro = SimpleNamespace(
        id=uuid.uuid4(), nombre="Calidad Global", estado="borrador", visibilidad="privada",
    )
    app.dependency_overrides[db_usuario] = lambda: _SesionFalsa(
        [[True], [fila_otro], [SimpleNamespace(id=101)], []])
    r_otro = cliente.post(
        "/liga/mcp/borradores",
        json=BORRADOR_VALIDO,
        headers=_cab(otro_uid, client_id="claude-oauth"),
    )
    assert r_otro.status_code == 201


def test_mcp_token_no_puede_mutar_estrategias_existentes(monkeypatch) -> None:  # noqa: ANN001
    from app.liga.rutas import router as liga_router

    monkeypatch.setattr(supabase_auth.settings, "supabase_url", EMISOR)
    monkeypatch.setattr(supabase_auth, "_cliente_jwks", lambda: _JWKS())

    app = FastAPI()
    app.include_router(liga_router)
    app.include_router(rutas_mcp.router)
    cliente = TestClient(app)

    uid = str(uuid.uuid4())
    eid = str(uuid.uuid4())
    cab_oauth = _cab(uid, client_id="claude-oauth")

    assert cliente.post(f"/liga/estrategias/{eid}/apuntar", headers=cab_oauth).status_code == 403
    assert cliente.patch(
        f"/liga/estrategias/{eid}", json={"visibilidad": "publicada"}, headers=cab_oauth,
    ).status_code == 403
    assert cliente.delete(f"/liga/estrategias/{eid}", headers=cab_oauth).status_code == 403


# ---- Pruebas de integracion y aislamiento RLS contra Postgres ------------------------------------



def _sin_falta_aal2(monkeypatch) -> None:  # noqa: ANN001, ANN201
    """Estas pruebas fingen la sesión (`db_usuario` sobrescrito): la puerta aal2 (E4) abre
    la suya con `sesion_como`, asi que se le da una que dice «no falta» sin tocar Postgres.
    La puerta de verdad se prueba en `test_falta_aal2.py`."""
    from contextlib import contextmanager
    from types import SimpleNamespace

    from app.liga import db as liga_db

    @contextmanager
    def sesion_puerta(_ident):  # noqa: ANN001, ANN202
        yield SimpleNamespace(
            execute=lambda *a, **k: SimpleNamespace(scalar=lambda: False))

    monkeypatch.setattr(liga_db, "sesion_como", sesion_puerta)


@pytest.fixture
def api_mcp(monkeypatch):  # noqa: ANN001, ANN201
    if not URL:
        pytest.skip("Sin BD de pruebas (LIGA_TEST_DATABASE_URL)")
    psycopg = pytest.importorskip("psycopg")
    from sqlalchemy import create_engine
    from sqlalchemy.orm import sessionmaker

    import app.db as app_db
    from app.liga import db as liga_db
    from app.liga.rutas import router as liga_router

    monkeypatch.setattr(supabase_auth.settings, "supabase_url", EMISOR)
    monkeypatch.setattr(supabase_auth, "_cliente_jwks", lambda: _JWKS())

    motor = create_engine(URL.replace("postgresql://", "postgresql+psycopg://", 1))
    fabrica = sessionmaker(bind=motor)
    monkeypatch.setattr(liga_db, "SessionLocal", fabrica)
    monkeypatch.setattr(app_db, "SessionLocal", fabrica)
    monkeypatch.setattr(app_db, "SessionLocalSistema", fabrica)

    app = FastAPI()
    app.include_router(liga_router)
    app.include_router(rutas_mcp.router)
    cliente = TestClient(app)

    cx = psycopg.connect(URL, autocommit=True)
    creado: dict[str, list] = {"usuarios": [], "jornadas": [], "temporadas": []}

    def usuario() -> str:
        uid = uuid.uuid4()
        cx.execute(
            "insert into auth.users (id, email, email_confirmed_at) values (%s, %s, now())",
            (uid, f"{uid.hex[:12]}@prueba.local"),
        )
        creado["usuarios"].append(uid)
        return str(uid)

    def crear_estrategia(uid: str, nombre: str, estado: str = "jugando",
                         visibilidad: str = "publicada") -> tuple[str, int]:
        eid = cx.execute(
            "insert into liga.estrategias (dueno_id, tipo, nombre, estado, visibilidad, "
            "declara_posiciones, forma, dibujo, color1, color2) values (%s, 'usuario', %s, %s, %s, "
            "'no', 'circulo', 'liso', '#112233', '#445566') returning id::text",
            (uid, nombre, estado, visibilidad),
        ).fetchone()[0]
        rid = cx.execute(
            "insert into liga.recetas (estrategia_id, reglas, excluidas, catalogo_version, "
            "peso_negocio, peso_precio, peso_deuda, peso_pronto, peso_pregunta, "
            "n_empresas, reparto, max_por_sector) values "
            "(%s, '[]'::jsonb, '{}', 1, 50, 0, 0, 0, 0, 5, 'igual', 0) returning id",
            (eid,),
        ).fetchone()[0]
        cx.execute("update liga.estrategias set receta_id = %s where id = %s", (rid, eid))
        return eid, rid

    def crear_jornada_cerrada(
        temporada_id: int, numero: int, base: date, fin: date, sp: str,
    ) -> int:
        jid = cx.execute(
            "insert into liga.jornadas (temporada_id, numero, dia_inicio, dia_fin, dia_base, "
            "cierre_inscripcion, estado, sp_rentabilidad) values "
            "(%s, %s, %s, %s, %s, %s, 'cerrada', %s) returning id",
            (temporada_id, numero, base + timedelta(days=1), fin, base,
             datetime.now(UTC) - timedelta(days=30), sp),
        ).fetchone()[0]
        creado["jornadas"].append(jid)
        return jid

    def resultado_en(jid: int, eid: str, rid: int, ticker: str, rent: str, puntos: int) -> None:
        iid = cx.execute(
            "insert into liga.inscripciones (jornada_id, estrategia_id, receta_id, estado) "
            "values (%s, %s, %s, 'cerrada') returning id",
            (jid, eid, rid),
        ).fetchone()[0]
        cx.execute(
            "insert into liga.posiciones (inscripcion_id, ticker, peso) values (%s, %s, 100)",
            (iid, ticker),
        )
        cx.execute(
            "insert into liga.resultados (inscripcion_id, rentabilidad, puntos) "
            "values (%s, %s, %s)",
            (iid, rent, puntos),
        )

    @contextmanager
    def temporada_activa():  # noqa: ANN202
        tid = cx.execute(
            "insert into liga.temporadas (nombre, cuenta, estado, n_jornadas) "
            "values (%s, true, 'en_juego', 12) returning id",
            (f"Temp MCP {uuid.uuid4().hex[:8]}",),
        ).fetchone()[0]
        creado["temporadas"].append(tid)
        yield tid

    try:
        yield SimpleNamespace(
            cliente=cliente, usuario=usuario, crear_estrategia=crear_estrategia,
            crear_jornada_cerrada=crear_jornada_cerrada, resultado_en=resultado_en,
            temporada_activa=temporada_activa,
        )
    finally:
        cx.execute("set session_replication_role = replica")
        for jid in creado["jornadas"]:
            cx.execute(
                "delete from liga.resultados where inscripcion_id in "
                "(select id from liga.inscripciones where jornada_id = %s)", (jid,),
            )
            cx.execute("delete from liga.inscripciones where jornada_id = %s", (jid,))
            cx.execute("delete from liga.jornadas where id = %s", (jid,))
        for tid in creado["temporadas"]:
            cx.execute("delete from liga.temporadas where id = %s", (tid,))
        for uid in creado["usuarios"]:
            cx.execute("delete from liga.auditoria where actor_id = %s", (uid,))
            cx.execute("delete from auth.users where id = %s", (uid,))
        cx.execute("set session_replication_role = origin")
        cx.close()
        motor.dispose()


def test_aislamiento_rls_usuario_a_no_ve_datos_de_usuario_b(api_mcp) -> None:  # noqa: ANN001
    usuario_a = api_mcp.usuario()
    usuario_b = api_mcp.usuario()
    est_a, rec_a = api_mcp.crear_estrategia(usuario_a, "Estrategia A", "jugando", "privada")
    borr_a, _ = api_mcp.crear_estrategia(usuario_a, "Borrador A", "borrador", "privada")
    est_b, rec_b = api_mcp.crear_estrategia(usuario_b, "Estrategia B", "jugando", "publicada")

    with api_mcp.temporada_activa() as tid:
        jid = api_mcp.crear_jornada_cerrada(
            tid, 1, date(2026, 11, 2), date(2026, 11, 30), "2.0000",
        )
        api_mcp.resultado_en(jid, est_a, rec_a, "AAPL", "5.0000", 3)
        api_mcp.resultado_en(jid, est_b, rec_b, "MSFT", "9.0000", 3)

        cab_a = _cab(usuario_a, client_id="claude-oauth")

        # 1. Usuario A no puede leer la estrategia de B aunque sea publicada (404 generico).
        r_ajena = api_mcp.cliente.get(f"/liga/mcp/estrategias/{est_b}", headers=cab_a)
        r_inexistente = api_mcp.cliente.get(f"/liga/mcp/estrategias/{uuid.uuid4()}", headers=cab_a)
        assert r_ajena.status_code == 404
        assert r_ajena.json() == r_inexistente.json()

        # 2. Listado de A solo devuelve estrategias de A y respeta incluir_borradores.
        r_lista = api_mcp.cliente.get("/liga/mcp/estrategias", headers=cab_a)
        assert r_lista.status_code == 200
        ids_a = {e["id"] for e in r_lista.json()}
        assert ids_a == {est_a, borr_a}
        assert est_b not in ids_a

        r_sin_borr = api_mcp.cliente.get(
            "/liga/mcp/estrategias?incluir_borradores=false", headers=cab_a,
        )
        assert {e["id"] for e in r_sin_borr.json()} == {est_a}

        # 3. Detalle propio de A funciona con receta, posicion y metricas.
        r_propia = api_mcp.cliente.get(f"/liga/mcp/estrategias/{est_a}", headers=cab_a)
        assert r_propia.status_code == 200
        assert r_propia.json()["posiciones"][0]["ticker"] == "AAPL"
        assert r_propia.json()["metricas"]["jornadas"] == 1
        assert "puntos" not in r_propia.json()["metricas"]

        # 4. Resultados de A nunca incluyen B; pedir resultados de B devuelve 404.
        r_res = api_mcp.cliente.get("/liga/mcp/resultados", headers=cab_a)
        assert r_res.status_code == 200
        assert {x["estrategia_id"] for x in r_res.json()} == {est_a}
        assert api_mcp.cliente.get(
            f"/liga/mcp/resultados?estrategia_id={est_b}", headers=cab_a,
        ).status_code == 404

        # 5. Posicion solo lista estrategias de A y no filtra datos de B.
        r_pos = api_mcp.cliente.get("/liga/mcp/posicion", headers=cab_a)
        assert r_pos.status_code == 200
        pos = r_pos.json()
        assert {e["estrategia_id"] for e in pos["estrategias"]} == {est_a}
        assert est_b not in str(pos)
        assert "Estrategia B" not in str(pos)


def test_mcp_permisos_y_borradores_con_rls_real(api_mcp, monkeypatch) -> None:  # noqa: ANN001
    monkeypatch.setattr(
        rutas_mcp, "_LIMITE_BORRADORES", acceso.LimiteFrecuencia(tope=20, ventana_s=3600),
    )
    usuario_a = api_mcp.usuario()
    usuario_b = api_mcp.usuario()
    cab_a_nav = _cab(usuario_a, client_id=None)
    cab_a_oauth = _cab(usuario_a, client_id="claude-oauth")
    cab_b_oauth = _cab(usuario_b, client_id="claude-oauth")

    # 1. Sin permiso: 403 para A.
    r_sin = api_mcp.cliente.post(
        "/liga/mcp/borradores", json=BORRADOR_VALIDO, headers=cab_a_oauth,
    )
    assert r_sin.status_code == 403
    assert "Tu cuenta" in r_sin.json()["detail"]

    # 2. Sesion de navegador sin client_id: 403 en POST /liga/mcp/borradores.
    assert api_mcp.cliente.post(
        "/liga/mcp/borradores", json=BORRADOR_VALIDO, headers=cab_a_nav,
    ).status_code == 403

    # 3. Token OAuth no puede tocar /liga/mcp-permisos.
    assert api_mcp.cliente.get("/liga/mcp-permisos", headers=cab_a_oauth).status_code == 403
    assert api_mcp.cliente.put(
        "/liga/mcp-permisos/claude-oauth", json={"borradores": True}, headers=cab_a_oauth,
    ).status_code == 403
    assert api_mcp.cliente.delete(
        "/liga/mcp-permisos/claude-oauth", headers=cab_a_oauth,
    ).status_code == 403

    # 4. A habilita claude-oauth desde el navegador y lo ve listado.
    r_put = api_mcp.cliente.put(
        "/liga/mcp-permisos/claude-oauth", json={"borradores": True}, headers=cab_a_nav,
    )
    assert r_put.status_code == 200
    assert (r_put.json()["client_id"], r_put.json()["borradores"]) == ("claude-oauth", True)
    r_list = api_mcp.cliente.get("/liga/mcp-permisos", headers=cab_a_nav)
    assert r_list.status_code == 200
    assert len(r_list.json()) == 1

    # 5. Aislamiento: el permiso de A no habilita a B con el mismo client_id.
    assert api_mcp.cliente.post(
        "/liga/mcp/borradores", json=BORRADOR_VALIDO, headers=cab_b_oauth,
    ).status_code == 403

    # 6. Receta invalida devuelve 422 y no crea nada.
    receta_mala = {
        **BORRADOR_VALIDO,
        "pesos": {"negocio": 0, "precio": 0, "deuda": 0, "pronto": 0, "pregunta": 0},
    }
    assert api_mcp.cliente.post(
        "/liga/mcp/borradores", json=receta_mala, headers=cab_a_oauth,
    ).status_code == 422
    assert api_mcp.cliente.get("/liga/mcp/estrategias", headers=cab_a_oauth).json() == []

    # 7. Receta valida crea borrador privado con receta vinculada.
    r_ok = api_mcp.cliente.post(
        "/liga/mcp/borradores", json=BORRADOR_VALIDO, headers=cab_a_oauth,
    )
    assert r_ok.status_code == 201
    creado = r_ok.json()
    assert creado["nombre"] == "Calidad Global"
    assert creado["estado"] == "borrador"
    assert isinstance(creado["receta_id"], int)

    det = api_mcp.cliente.get(
        f"/liga/mcp/estrategias/{creado['id']}", headers=cab_a_oauth,
    ).json()
    assert det["estado"] == "borrador"
    assert det["visibilidad"] == "privada"
    assert det["receta"]["id"] == creado["receta_id"]

    # 8. Token OAuth sigue sin poder apuntar, publicar ni borrar el borrador creado.
    eid = creado["id"]
    assert api_mcp.cliente.post(
        f"/liga/estrategias/{eid}/apuntar", headers=cab_a_oauth,
    ).status_code == 403
    assert api_mcp.cliente.patch(
        f"/liga/estrategias/{eid}", json={"visibilidad": "publicada"}, headers=cab_a_oauth,
    ).status_code == 403
    assert api_mcp.cliente.delete(
        f"/liga/estrategias/{eid}", headers=cab_a_oauth,
    ).status_code == 403

    # 9. Revocar el permiso vuelve a bloquear la creacion de borradores.
    assert api_mcp.cliente.delete(
        "/liga/mcp-permisos/claude-oauth", headers=cab_a_nav,
    ).status_code == 204
    assert api_mcp.cliente.post(
        "/liga/mcp/borradores", json=BORRADOR_VALIDO, headers=cab_a_oauth,
    ).status_code == 403


def test_mcp_atribucion_solo_propietario_y_jornada_cerrada(monkeypatch) -> None:  # noqa: ANN001
    _sin_falta_aal2(monkeypatch)
    from app.liga import rendimiento

    monkeypatch.setattr(supabase_auth.settings, "supabase_url", EMISOR)
    monkeypatch.setattr(supabase_auth, "_cliente_jwks", lambda: _JWKS())

    uid = str(uuid.uuid4())
    eid = str(uuid.uuid4())
    base, fin = date(2026, 11, 2), date(2026, 11, 30)
    periodo = {
        "numero": 4, "dia_base": base, "dia_fin": fin,
        "rentabilidad": Decimal("4.0000"), "sp500": Decimal("2.0000"),
        "temporada_id": 1, "jornada_id": 10,
    }
    monkeypatch.setattr(comparativa, "periodos_cerrados", lambda _db, _ids: {eid: [periodo]})
    series = {
        precios.REFERENCIA: [Cierre(base, 100.0), Cierre(fin, 102.0)],
        "AAA": [Cierre(base, 10.0), Cierre(fin, 12.0)],
        "BBB": [Cierre(base, 10.0), Cierre(fin, 8.0)],
    }
    monkeypatch.setattr(rendimiento, "_cierres", lambda _t, _d: series)

    app = FastAPI()
    app.include_router(rutas_mcp.router)
    cliente = TestClient(app)

    fila_e = SimpleNamespace(id=eid, nombre="Calidad")
    fila_ins = SimpleNamespace(inscripcion_id=77, foto_id=5)
    filas_pos = [SimpleNamespace(ticker="AAA", peso=Decimal("50.0000")),
                 SimpleNamespace(ticker="BBB", peso=Decimal("30.0000"))]
    filas_foto = [SimpleNamespace(ticker="AAA", name="Alfa Inc.", sector="Technology"),
                  SimpleNamespace(ticker="BBB", name="Beta SA", sector="Energy")]
    app.dependency_overrides[db_usuario] = lambda: _SesionFalsa(
        [[fila_e], [fila_ins], filas_pos, filas_foto])
    r = cliente.get(f"/liga/mcp/estrategias/{eid}/atribucion", headers=_cab(uid))
    assert r.status_code == 200
    datos = r.json()
    assert datos["jornada"]["numero"] == 4
    assert datos["jornada"]["diferencia"] == "2.0000"
    assert datos["empresas"][0] == {
        "ticker": "AAA", "nombre": "Alfa", "sector": "Technology",
        "peso": "50.0000", "rentabilidad": "20.0000", "aporte": "10.0000"}
    assert datos["empresas"][1]["aporte"] == "-6.0000"
    assert datos["sectores"] == [
        {"sector": "Technology", "peso": "50.0000", "aporte": "10.0000"},
        {"sector": "Energy", "peso": "30.0000", "aporte": "-6.0000"},
    ]
    assert not (_claves_recursivas(datos) & CAMPOS_PROHIBIDOS)

    # Jornada no cerrada (o inexistente) -> 422; ajena -> 404; sin precios -> 422 sin inventar.
    app.dependency_overrides[db_usuario] = lambda: _SesionFalsa([[fila_e]])
    assert cliente.get(
        f"/liga/mcp/estrategias/{eid}/atribucion?jornada=5", headers=_cab(uid)).status_code == 422
    app.dependency_overrides[db_usuario] = lambda: _SesionFalsa([[]])
    assert cliente.get(
        f"/liga/mcp/estrategias/{eid}/atribucion", headers=_cab(uid)).status_code == 404
    monkeypatch.setattr(rendimiento, "_cierres", lambda _t, _d: {})
    app.dependency_overrides[db_usuario] = lambda: _SesionFalsa(
        [[fila_e], [fila_ins], filas_pos, filas_foto])
    assert cliente.get(
        f"/liga/mcp/estrategias/{eid}/atribucion", headers=_cab(uid)).status_code == 422


def test_publico_historial_casa_solo_resultados(monkeypatch) -> None:  # noqa: ANN001
    temp = rutas_publicas.TemporadaOut(
        id=1, nombre="Temporada 1", cuenta=True, estado="en_juego", n_jornadas=12)
    monkeypatch.setattr(rutas_publicas, "_temporada", lambda _db, _tid: temp)
    alpha_id, lambda_id = str(uuid.uuid4()), str(uuid.uuid4())

    def _periodo(numero, rent, temp_id=1):
        return {"numero": numero, "dia_base": date(2026, 11, 2), "dia_fin": date(2026, 11, 30),
                "rentabilidad": Decimal(rent), "sp500": Decimal("2.0000"),
                "temporada_id": temp_id, "jornada_id": 10 + numero}

    monkeypatch.setattr(rutas_publicas, "periodos_cerrados", lambda _db, _ids: {
        alpha_id: [_periodo(3, "-1.0000"), _periodo(4, "4.5000"), _periodo(9, "9.0000", 2)],
        lambda_id: [_periodo(4, "1.0000")],
    })
    from app.liga.db import db_anon

    app = FastAPI()
    app.include_router(rutas_publicas.router)
    app.dependency_overrides[rutas_publicas.exigir_visible] = lambda: None
    cliente = TestClient(app)
    filas_casa = [SimpleNamespace(id=lambda_id, casa_clave="lambda", nombre="Lambda"),
                  SimpleNamespace(id=alpha_id, casa_clave="alpha", nombre="Alpha")]
    app.dependency_overrides[db_anon] = lambda: _SesionFalsa([filas_casa])
    r = cliente.get("/publico/historial-casa?limite=12")
    assert r.status_code == 200
    jornadas = r.json()["jornadas"]
    assert [j["numero"] for j in jornadas] == [3, 4]
    assert [e["clave"] for e in jornadas[1]["estrategias"]] == ["alpha", "lambda"]
    assert jornadas[1]["estrategias"][0]["diferencia"] == "2.5000"
    assert jornadas[1]["sp500"] == "2.0000"
    assert "autor" not in str(r.json()) and "alias" not in str(r.json())

    app.dependency_overrides[db_anon] = lambda: _SesionFalsa([filas_casa])
    r1 = cliente.get("/publico/historial-casa?limite=1").json()
    assert [j["numero"] for j in r1["jornadas"]] == [4]


def test_permiso_se_sella_solo_desde_una_sesion_aal2(api_mcp) -> None:  # noqa: ANN001
    """La marca de confirmación aal2 la escribe solo el servidor, desde el nivel de la
    sesión que confirma: guardar el permiso en aal1 no sella; confirmar en aal2 sí; y un
    update directo como la persona no puede tocar la columna."""
    uid = api_mcp.usuario()
    nav_aal1 = _cab(uid, client_id=None)
    nav_aal2 = _cab(uid, client_id=None, aal="aal2")

    r = api_mcp.cliente.put(
        "/liga/mcp-permisos/claude-oauth", json={"borradores": True}, headers=nav_aal1)
    assert r.status_code == 200 and r.json()["confirmado_aal2_en"] is None

    r = api_mcp.cliente.post("/liga/mcp-permisos/claude-oauth/confirmar", headers=nav_aal1)
    assert r.status_code == 200 and r.json()["confirmado_aal2_en"] is None

    # Un update directo como la persona no puede escribir la marca.
    from sqlalchemy import text as _text

    from app.liga.db import sesion_como
    from app.supabase_auth import Identidad

    ident = Identidad(uid=uid, aal="aal2",
                      claims={"sub": uid, "aal": "aal2", "role": "authenticated"})
    with pytest.raises(Exception):  # noqa: B017, PT011 — permiso denegado de Postgres
        with sesion_como(ident) as db:
            db.execute(_text(
                "update liga.mcp_permisos set confirmado_aal2_en = now() "
                "where usuario_id = auth.uid()"))
            db.commit()

    r = api_mcp.cliente.post("/liga/mcp-permisos/claude-oauth/confirmar", headers=nav_aal2)
    assert r.status_code == 200 and r.json()["confirmado_aal2_en"] is not None
    r = api_mcp.cliente.get("/liga/mcp-permisos", headers=nav_aal1)
    assert r.json()[0]["confirmado_aal2_en"] is not None

    # Sin fila no hay nada que confirmar.
    assert api_mcp.cliente.delete(
        "/liga/mcp-permisos/claude-oauth", headers=nav_aal2).status_code == 204
    assert api_mcp.cliente.post(
        "/liga/mcp-permisos/claude-oauth/confirmar", headers=nav_aal2).status_code == 404
