"""Rendimiento: previa recortada y cacheada, clasificación cacheada con propias, portada con su
jornada, ficha con una consulta y caché por usuario, /yo sin repetir la puerta, seguimiento sin
descarga síncrona y cabeceras de caché. Todo con datos sintéticos, sin red ni LLM."""
from __future__ import annotations

from datetime import UTC, date, datetime
from decimal import Decimal
from types import SimpleNamespace

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.liga import preview_seleccion as ruta
from app.liga.auth import Identidad
from app.liga.estrategias import Contexto
from app.liga.motor.catalogo import EmpresaFoto
from app.liga.motor.seleccion import NotasJev


def _notas() -> NotasJev:
    return NotasJev(*(Decimal("7") for _ in range(4)))


@pytest.fixture(autouse=True)
def _contexto_preview(monkeypatch):
    monkeypatch.setattr(ruta.estrategias, "jornada_de_referencia", lambda: None)
    monkeypatch.setattr(ruta.estrategias.catalogo_bd, "refrescar", lambda: None)
    monkeypatch.setattr(ruta._LIMITE_PREVIEW, "permitido", lambda _uid: True)
    empresas = tuple(EmpresaFoto(t, nombre=t, sector="Technology", market_cap_usd=100)
                     for t in ("AAA", "BBB", "CCC", "DDD"))
    contexto = Contexto(foto_id=17, scan_run_id=29, plan_b=False, empresas=empresas,
                        notas={t: _notas() for t in ("AAA", "BBB", "CCC", "DDD")})
    monkeypatch.setattr(ruta.estrategias, "foto_y_notas_actuales", lambda: contexto)
    monkeypatch.setattr(ruta.estrategias, "respuestas_sistema", lambda *_: {})
    ruta.estrategias.olvidar_jornada_referencia()
    with ruta.estrategias._cache_ctx_lock:
        ruta.estrategias._cache_ctx.pop((17, 29), None)
    if hasattr(ruta, "olvidar_preview"):
        ruta.olvidar_preview()
    yield
    if hasattr(ruta, "olvidar_preview"):
        ruta.olvidar_preview()


def _body(**cambios) -> ruta.PreviewSeleccionIn:
    datos = dict(reglas=[], excluidas=[], pregunta=None,
                 pesos={"negocio": 20, "precio": 20, "deuda": 20, "pronto": 20, "pregunta": 0},
                 n_empresas=3, reparto="igual", max_por_sector=0)
    datos.update(cambios)
    return ruta.PreviewSeleccionIn(**datos)


def test_preview_solo_elegidas_salta_lo_caro_y_conserva_lo_barato(monkeypatch):
    completa = ruta.previsualizar(_body(), Identidad(uid="u1", aal="aal1", claims={}))
    assert completa.perfil is not None
    if hasattr(ruta, "olvidar_preview"):
        ruta.olvidar_preview()
    recortada = ruta.previsualizar(_body(), Identidad(uid="u1", aal="aal1", claims={}),
                                   solo="elegidas")
    assert [e.ticker for e in recortada.elegidas] == ["AAA", "BBB", "CCC"]
    assert recortada.evaluadas == 4 and recortada.cumplen_reglas == 4
    assert recortada.estado == "disponible" and recortada.foto_id == 17
    assert recortada.por_regla == [] and recortada.perfil is None and recortada.avisos == []
    assert recortada.conocidas == [] and recortada.explicacion is None


def test_preview_cache_no_mezcla_usuarios_ni_modos(monkeypatch):
    real = ruta.seleccionar
    llamadas = {"n": 0}

    def contando(*args, **kwargs):
        llamadas["n"] += 1
        return real(*args, **kwargs)

    monkeypatch.setattr(ruta, "seleccionar", contando)
    uno = Identidad(uid="u1", aal="aal1", claims={})
    otro = Identidad(uid="u2", aal="aal1", claims={})
    ruta.previsualizar(_body(), uno)
    ruta.previsualizar(_body(), otro)
    assert llamadas["n"] == 1
    # El modo recortado no puede servirse la entrada completa ni al revés.
    ruta.previsualizar(_body(), uno, solo="elegidas")
    assert llamadas["n"] == 2
    ruta.previsualizar(_body(), uno, solo="elegidas")
    assert llamadas["n"] == 2
    ruta.previsualizar(_body(), uno)
    assert llamadas["n"] == 2
    # Otra receta (excluidas) es otra clave.
    ruta.previsualizar(_body(excluidas=["AAA"]), uno)
    assert llamadas["n"] == 3


def test_preview_usar_frescas_no_usa_ni_llena_la_cache(monkeypatch):
    import app.liga.actualizacion as act

    monkeypatch.setattr(act, "frescas",
                        lambda notas, respuestas, pregunta, dia=None: (notas, respuestas))
    real = ruta.seleccionar
    llamadas = {"n": 0}

    def contando(*args, **kwargs):
        llamadas["n"] += 1
        return real(*args, **kwargs)

    monkeypatch.setattr(ruta, "seleccionar", contando)
    ident = Identidad(uid="u1", aal="aal1", claims={})
    ruta.previsualizar(_body(usar_frescas=True), ident)
    ruta.previsualizar(_body(usar_frescas=True), ident)
    assert llamadas["n"] == 2
    ruta.previsualizar(_body(), ident)
    assert llamadas["n"] == 3


def _periodo(retorno, temporada=1):
    return {"dia_base": date(2026, 8, 31), "dia_fin": date(2026, 9, 30),
            "rentabilidad": Decimal(str(retorno)), "sp500": Decimal("1"),
            "temporada_id": temporada, "jornada_id": 1, "numero": 1}


class _Resultado:
    def __init__(self, filas=(), una=None, total=0):
        self.filas, self.una, self.total = filas, una, total

    def all(self):
        return self.filas

    def mappings(self):
        return self

    def one_or_none(self):
        return self.una

    def scalar_one(self):
        return self.total

    def scalars(self):
        return self


def _equipo_c(iface):
    datos = dict(eid=iface, nombre=iface, casa_clave=None, alias="ana", forma="circulo",
                 dibujo="liso", color1="#000000", color2="#ffffff", iniciales=None,
                 creada=datetime(2026, 1, 1), jornadas=1, dif_sp=Decimal("1"))
    return SimpleNamespace(**datos, _mapping=datos)


@pytest.fixture
def _montar_clasificacion(monkeypatch):
    from app.liga import comparativa as cp
    from app.liga import rutas_publicas as rp

    jornada = SimpleNamespace(id=2, numero=2, dia_base=date(2026, 9, 30))
    temporada = rp.TemporadaOut(id=1, nombre="Liga", cuenta=True, estado="en_juego", n_jornadas=12)
    cerrados = {"a": [_periodo(10)], "b": [_periodo(1)], "c": [_periodo(2)]}
    oficiales = [_equipo_c(x) for x in ("a", "b", "c")]
    vivo = {"dia": date(2026, 10, 9), "sp": Decimal("1"),
            "por_inscripcion": {10: {"rentabilidad": Decimal("-5")},
                                20: {"rentabilidad": Decimal("20")}}}
    conteo = {"periodos": 0, "cerrados": cerrados}

    class Db:
        def execute(self, consulta, params=None):
            sql = str(consulta)
            if "select id, numero, dia_base" in sql:
                return _Resultado(una=jornada)
            if "select id::text as iid" in sql:
                return _Resultado([{"iid": "10", "eid": "a"}, {"iid": "20", "eid": "b"}])
            if "select alias from liga.perfiles" in sql:
                return _Resultado(una=SimpleNamespace(alias="ana"))
            if "from liga.resultados r" in sql:
                return _Resultado(oficiales)
            if "select sp_rentabilidad from liga.jornadas" in sql:
                return _Resultado([Decimal("1")])
            raise AssertionError(sql)

    def contando_periodos(_db, ids):
        conteo["periodos"] += 1
        return {e: cerrados[e] for e in ids if e in cerrados}

    monkeypatch.setattr(cp, "periodos_cerrados", contando_periodos)
    monkeypatch.setattr(rp, "periodos_cerrados", contando_periodos)
    from contextlib import contextmanager

    @contextmanager
    def _sesion_falsa(_ident):
        yield Db()

    monkeypatch.setattr(rp, "sesion_como", _sesion_falsa)
    monkeypatch.setattr(rp, "_temporada", lambda *_a: temporada)
    monkeypatch.setattr(rp, "_clasificacion_viva_activa", lambda: True)
    monkeypatch.setattr(rp.diario, "vivo", lambda _jid: vivo)
    if hasattr(rp, "olvidar_clasificacion"):
        rp.olvidar_clasificacion()
    yield rp, Db(), conteo
    if hasattr(rp, "olvidar_clasificacion"):
        rp.olvidar_clasificacion()


def test_clasificacion_una_pasada_y_cache_60s(_montar_clasificacion):
    rp, db, conteo = _montar_clasificacion
    primera = rp.clasificacion(temporada=1, desde=0, cuantos=2, alias=None, db=db, ident=None)
    assert conteo["periodos"] == 1
    assert primera.total == 3
    segunda = rp.clasificacion(temporada=1, desde=0, cuantos=2, alias=None, db=db, ident=None)
    assert conteo["periodos"] == 1
    assert [f.equipo.nombre for f in segunda.filas] == [f.equipo.nombre for f in primera.filas]


def test_clasificacion_ids_solo_con_sesion_tras_calcular_sin_sesion(_montar_clasificacion):
    rp, db, _conteo = _montar_clasificacion
    anon = rp.clasificacion(temporada=1, desde=0, cuantos=50, alias=None, db=db, ident=None)
    assert all(f.equipo.id is None for f in anon.filas)
    con_sesion = rp.clasificacion(temporada=1, desde=0, cuantos=50, alias=None, db=db,
                                  ident=Identidad(uid="u1", aal="aal1", claims={}))
    assert all(f.equipo.id == f.equipo.nombre for f in con_sesion.filas)
    # Y al revés: la entrada cacheada con sesión no destapa los UUID al anónimo.
    anon2 = rp.clasificacion(temporada=1, desde=0, cuantos=50, alias=None, db=db, ident=None)
    assert all(f.equipo.id is None for f in anon2.filas)


def test_clasificacion_propias_con_sesion_sin_sesion_y_tras_sesion(_montar_clasificacion):
    rp, db, _conteo = _montar_clasificacion
    ident = Identidad(uid="u1", aal="aal1", claims={})
    propias = rp.clasificacion(temporada=1, desde=0, cuantos=1, alias=None, propias=True,
                               db=db, ident=ident)
    assert [f.posicion for f in propias.mias] == [2, 3]
    assert propias.propias is True
    por_alias = rp.clasificacion(temporada=1, desde=0, cuantos=1, alias="ana", db=db, ident=ident)
    assert [f.posicion for f in por_alias.mias] == [f.posicion for f in propias.mias]
    # Sin sesión, propias es la pública: mismas filas y sin mías, nunca un error.
    publica = rp.clasificacion(temporada=1, desde=0, cuantos=1, alias=None, propias=True,
                               db=db, ident=None)
    assert publica.mias == []
    assert publica.propias is False
    assert [f.equipo.nombre for f in publica.filas] == [f.equipo.nombre for f in propias.filas]
    assert all(f.equipo.id is None for f in publica.filas)


def test_clasificacion_propias_true_con_mias_vacio_dentro_de_pagina_y_sin_estrategias(
        _montar_clasificacion):
    rp, db, _conteo = _montar_clasificacion
    ident = Identidad(uid="u1", aal="aal1", claims={})
    dentro = rp.clasificacion(temporada=1, desde=0, cuantos=50, alias=None, propias=True,
                              db=db, ident=ident)
    assert dentro.mias == [] and dentro.propias is True

    def sin_alias(_consulta, _params=None):
        return _Resultado(una=SimpleNamespace(alias="nadie_rend"))

    original = db.execute
    db.execute = lambda consulta, params=None: (  # noqa: E731
        sin_alias(consulta, params) if "liga.perfiles" in str(consulta)
        else original(consulta, params))
    sin_estrategias = rp.clasificacion(temporada=1, desde=0, cuantos=50, alias=None,
                                       propias=True, db=db, ident=ident)
    assert sin_estrategias.mias == [] and sin_estrategias.propias is True
    # El visitante posterior, sobre la misma caché, no hereda el `propias` del anterior.
    visitante = rp.clasificacion(temporada=1, desde=0, cuantos=50, alias=None, propias=True,
                                 db=db, ident=None)
    assert visitante.propias is False


def test_clasificacion_propias_entra_en_el_etag(_montar_clasificacion):
    from app.liga import rutas_publicas as rp
    from app.liga.etag import EtagLiga

    _rp, db, _conteo = _montar_clasificacion
    estado = {"ident": Identidad(uid="u1", aal="aal1", claims={})}
    app = FastAPI()
    app.include_router(rp.router, prefix="/liga")
    app.add_middleware(EtagLiga)
    app.dependency_overrides[rp.db_anon] = lambda: db
    app.dependency_overrides[rp._identidad_clasificacion] = lambda: estado["ident"]
    app.dependency_overrides[rp.exigir_visible] = lambda: None
    with TestClient(app) as client:
        con_sesion = client.get("/liga/publico/clasificacion?temporada=1&cuantos=50&propias=true")
        assert con_sesion.json()["propias"] is True
        estado["ident"] = None
        sin_sesion = client.get("/liga/publico/clasificacion?temporada=1&cuantos=50&propias=true")
        assert sin_sesion.json()["propias"] is False
        assert con_sesion.headers["etag"] != sin_sesion.headers["etag"]


def test_clasificacion_propias_con_token_malo_es_publica_y_sin_propias_401(monkeypatch):
    import jwt as _jwt

    from app import supabase_auth
    from app.liga import rutas_publicas as rp

    temporada = rp.TemporadaOut(id=1, nombre="Liga", cuenta=True, estado="cerrada", n_jornadas=1)
    oficiales = [_equipo_c("a")]

    class Db:
        def execute(self, consulta, params=None):
            sql = str(consulta)
            if "from liga.resultados r" in sql:
                return _Resultado(oficiales)
            raise AssertionError(sql)

    monkeypatch.setattr(rp, "_temporada", lambda *_a: temporada)
    monkeypatch.setattr(rp, "_clasificacion_viva_activa", lambda: False)
    monkeypatch.setattr(rp, "periodos_cerrados", lambda *_a: {})
    monkeypatch.setattr(rp, "retornos_acumulados", lambda *_a, **_k: {})
    monkeypatch.setattr(rp, "series_acumuladas", lambda *_a, **_k: {})
    monkeypatch.setattr(rp, "movimientos_rentabilidad", lambda *_a: {})
    monkeypatch.setattr(rp, "rentabilidad_sp_temporada", lambda *_a: None)
    rp.olvidar_clasificacion()

    def clave_invalida(_token):
        raise _jwt.InvalidTokenError("token malo")

    monkeypatch.setattr(supabase_auth, "_emisor", lambda: "https://ejemplo.invalid/auth/v1")
    monkeypatch.setattr(supabase_auth, "_cliente_jwks", lambda: SimpleNamespace(
        get_signing_key_from_jwt=clave_invalida))
    app = FastAPI()
    app.include_router(rp.router)
    app.dependency_overrides[rp.db_anon] = lambda: Db()
    app.dependency_overrides[rp.exigir_visible] = lambda: None
    with TestClient(app) as client:
        mala = {"Authorization": "Bearer [REDACTED]"}
        assert client.get("/publico/clasificacion?propias=true", headers=mala).status_code == 200
        assert client.get("/publico/clasificacion", headers=mala).status_code == 401
    rp.olvidar_clasificacion()


def test_portada_trae_el_detalle_de_la_jornada_en_juego(monkeypatch):
    from app.liga import rutas_publicas as rp

    cerrada = rp.JornadaOut(
        id=6, temporada_id=1, numero=6, dia_inicio=date(2026, 9, 1), dia_fin=date(2026, 9, 30),
        cierre_inscripcion=datetime(2026, 9, 1, tzinfo=UTC), estado="cerrada",
        sp_rentabilidad=Decimal("1"))
    viva = rp.JornadaOut(
        id=7, temporada_id=1, numero=7, dia_inicio=date(2026, 10, 1), dia_fin=date(2026, 10, 30),
        cierre_inscripcion=datetime(2026, 10, 1, tzinfo=UTC), estado="formada",
        sp_rentabilidad=None)

    def _jornadas(_db):
        return {"cerrada": cerrada, "formada": viva, "programada": None}

    class Db:
        def execute(self, _consulta, _params=None):
            return _Resultado([], total=0)

    vivo = {"dia": date(2026, 10, 9), "sp": Decimal("2"), "por_inscripcion": {},
            "actualizado": None, "en_vivo": True, "precios_pendientes": 0}
    monkeypatch.setattr(rp, "_jornadas_por_estado", _jornadas)
    monkeypatch.setattr(rp, "_temporada", lambda *_a: rp.TemporadaOut(
        id=1, nombre="Liga", cuenta=True, estado="en_juego", n_jornadas=12))
    monkeypatch.setattr(rp.diario, "vivo", lambda _jid: vivo)
    monkeypatch.setattr(rp.gestion, "registro_abierto", lambda: True)
    monkeypatch.setattr(rp.estrategias, "contar_apuntadas", lambda: 0)
    rp.olvidar_portada()
    salida = rp.portada(db=Db(), ident=None)
    assert salida.en_juego is not None and salida.en_juego.id == 7
    assert salida.jornada_en_juego is not None and salida.jornada_en_juego.jornada.id == 7
    assert salida.jornada_en_juego.provisional is True
    assert salida.ultima_cerrada is not None and salida.ultima_cerrada.jornada.id == 6
    rp.olvidar_portada()


def test_ficha_base_una_consulta_de_posiciones_para_todas_las_jornadas():
    from app.liga import rendimiento as rend

    jornadas = [{"jornada_id": i, "jornada_numero": i, "dia_base": date(2026, 1, 1),
                 "dia_fin": date(2026, 1, 31), "estado_jornada": "cerrada", "foto_id": 1,
                 "scan_run_id": 2, "jornada_total": 12, "inscripcion_id": 100 + i,
                 "receta_id": 5, "n_pasan": 3} for i in range(12)]

    class Db:
        def __init__(self):
            self.llamadas = 0

        def execute(self, consulta, _params=None):
            self.llamadas += 1
            sql = str(consulta)
            if "from liga.inscripciones i join liga.jornadas" in sql:
                return _Resultado(jornadas)
            filas = [SimpleNamespace(inscripcion_id=100 + i, ticker=t, peso=Decimal("40"))
                     for i in range(12) for t in ("BBB", "AAA")]
            filas.sort(key=lambda f: (f.inscripcion_id, f.ticker))
            return _Resultado(filas)

    db = Db()
    _jornadas, by_round, tickers = rend._ficha_base(db, "e1")
    assert db.llamadas == 2
    assert all([t for t, _w in ronda[3]] == ["AAA", "BBB"] for ronda in by_round)
    assert tickers == {"AAA", "BBB", "SPY"}


def test_ficha_cache_separada_por_usuario_y_solo_con_usuario(monkeypatch):
    from app.liga import estrategias as est
    from app.liga import rendimiento as rend

    base = ([{"jornada_numero": 1, "jornada_total": 1}],
            [(date(2026, 1, 1), date(2026, 1, 31), True, [("AAA", Decimal("50"))])],
            {"AAA", "SPY"})
    llamadas = {"n": 0}

    def contar_base(_db, _eid, _solo=False):
        llamadas["n"] += 1
        return base

    monkeypatch.setattr(rend, "_ficha_base", contar_base)
    monkeypatch.setattr(rend, "_cierres", lambda *_a: {})
    monkeypatch.setattr(est, "evidencia_formacion_ficha", lambda *_a, **_k: None)
    rend.olvidar_ficha()
    rend.datos_ficha(None, "e1", usuario_id="u1")
    rend.datos_ficha(None, "e1", usuario_id="u1")
    assert llamadas["n"] == 1
    # Otro usuario nunca recibe la entrada del primero: calcula la suya.
    rend.datos_ficha(None, "e1", usuario_id="u2")
    assert llamadas["n"] == 2
    rend.datos_ficha(None, "e1", usuario_id="u2")
    assert llamadas["n"] == 2
    # Sin usuario identificado no hay caché compartida.
    rend.datos_ficha(None, "e1")
    rend.datos_ficha(None, "e1")
    assert llamadas["n"] == 4
    # Lo devuelto es una copia: tocarlo no envenena la entrada.
    tocada = rend.ficha_en_cache("e1", False, "u1")
    tocada["estado"] = "tocada"
    assert rend.ficha_en_cache("e1", False, "u1")["estado"] != "tocada"
    rend.olvidar_ficha()


def test_cancelar_si_aal2_con_datos_conocidos_no_repete_consultas():
    from app.liga import recuperacion as rec

    class Db:
        def __init__(self, hay=False):
            self.llamadas = 0
            self.hay = hay

        def execute(self, _consulta, _params=None):
            self.llamadas += 1
            return SimpleNamespace(scalar=lambda: self.hay)

    sin_factor = Db()
    rec.cancelar_si_aal2(sin_factor, aal2=False, uid="u1", sin_cliente=True)
    assert sin_factor.llamadas == 0
    de_mcp = Db()
    rec.cancelar_si_aal2(de_mcp, aal2=True, uid="u1", sin_cliente=False)
    assert de_mcp.llamadas == 0
    con_factor_sin_pendiente = Db(hay=False)
    rec.cancelar_si_aal2(con_factor_sin_pendiente, aal2=True, uid="u1", sin_cliente=True)
    assert con_factor_sin_pendiente.llamadas == 1


def test_cancelar_si_aal2_sin_datos_sigue_su_camino_antiguo():
    from app.liga import recuperacion as rec

    class Db:
        def __init__(self):
            self.llamadas = 0

        def execute(self, _consulta, _params=None):
            self.llamadas += 1
            return SimpleNamespace(
                one=lambda: SimpleNamespace(uid="u1", aal2=False, sin_cliente=True))

    db = Db()
    rec.cancelar_si_aal2(db)
    assert db.llamadas == 1


def test_seguimiento_sin_recarga_sirve_lo_guardado_y_lanza_el_refresco(monkeypatch):
    from app import precios
    from app.liga import rutas_seguimiento as rs

    hoy = rs._hoy_ny()
    lanzadas = []
    monkeypatch.setattr(rs.diario, "cotizaciones_en_cache",
                        lambda _t: {"AAA": [precios.Cierre(hoy, 10.0)]})
    monkeypatch.setattr(rs.diario, "lanzar_cotizaciones",
                        lambda t: lanzadas.append(list(t)))
    monkeypatch.setattr(rs.diario, "vivo_tickers",
                        lambda _t: (_ for _ in ()).throw(AssertionError("descarga síncrona")))
    monkeypatch.setattr(rs, "_leer_cierres", lambda *_a: {})
    salida, _hora = rs._filas_vivas(None, ["AAA", "SPY"], recargar=False)
    assert float(salida["AAA"]["precio"]) == 10.0
    assert lanzadas == [["AAA", "SPY"]]


def test_diario_cache_reciente_y_un_solo_lanzamiento(monkeypatch):
    import time as _time

    from app.liga.procesos import diario

    monkeypatch.setattr(diario, "_cache_tickers", {
        "AAA": (_time.monotonic(), ["x"]),
        "BBB": (_time.monotonic() - 10 * diario._VIVO_TTL, ["y"]),
    })
    monkeypatch.setattr(diario, "_tickers_en_vuelo", set())
    assert diario.cotizaciones_en_cache(["AAA", "BBB", "CCC"]) == {"AAA": ["x"]}
    lanzadas = []
    monkeypatch.setattr(diario.threading, "Thread", lambda **kw: SimpleNamespace(
        start=lambda: lanzadas.append(kw["args"][0])))
    diario.lanzar_cotizaciones(["AAA", "BBB", "CCC"])
    assert lanzadas == [["BBB", "CCC"]]


def test_etag_publico_privado_y_catalogo_sin_db_anon():
    from fastapi.responses import JSONResponse

    from app.liga.etag import EtagLiga
    from app.liga.rutas_estrategias import router as router_estrategias

    app = FastAPI()

    @app.get("/liga/publico/dato")
    def publico() -> JSONResponse:
        return JSONResponse({"valor": 1})

    @app.get("/liga/catalogo")
    def catalogo() -> JSONResponse:
        return JSONResponse({"valor": 1})

    @app.get("/liga/yo")
    def privado() -> JSONResponse:
        return JSONResponse({"valor": 1})

    app.add_middleware(EtagLiga)
    with TestClient(app) as client:
        assert client.get("/liga/publico/dato").headers["cache-control"] == "private, no-cache"
        assert client.get("/liga/catalogo").headers["cache-control"] == "private, no-cache"
        assert client.get("/liga/yo").headers["cache-control"] == "private, no-cache"
    ruta_catalogo = next(r for r in router_estrategias.routes
                         if getattr(r, "path", "") == "/catalogo")
    assert ruta_catalogo.dependencies == []


def test_preview_cache_clave_incluye_las_respuestas(monkeypatch):
    from app.liga.motor.seleccion import Respuesta

    llamadas = {"n": 0}
    real = ruta.seleccionar

    def contando(*args, **kwargs):
        llamadas["n"] += 1
        return real(*args, **kwargs)

    monkeypatch.setattr(ruta, "seleccionar", contando)
    respuestas: dict[str, dict] = {"vacia": {}}
    monkeypatch.setattr(ruta.estrategias, "respuestas_sistema",
                        lambda *_a: dict(respuestas["vacia"]))
    body = _body(pregunta="¿Barata?", pesos={"negocio": 15, "precio": 15, "deuda": 15,
                                              "pronto": 15, "pregunta": 40})
    ident = Identidad(uid="u1", aal="aal1", claims={})
    primera = ruta.previsualizar(body, ident)
    respuestas["vacia"] = {t: Respuesta(True, "alta") for t in ("AAA", "BBB", "CCC", "DDD")}
    segunda = ruta.previsualizar(body, ident)
    assert llamadas["n"] == 2
    assert segunda.sin_respuesta < primera.sin_respuesta


def test_contexto_caliente_no_abre_sesion_del_sistema(monkeypatch):
    from app.liga import estrategias as est

    monkeypatch.setattr(est.catalogo_bd, "refrescar", lambda *a, **k: None)
    empresas = tuple(EmpresaFoto(t, nombre=t, sector="Technology", market_cap_usd=100)
                     for t in ("AAA",))
    with est._cache_ctx_lock:
        est._cache_ctx[(17, 29)] = (empresas, {"AAA": _notas()})
    est.olvidar_jornada_referencia()
    with est._cache_ctx_lock:
        est._cache_ctx[(17, 29)] = (empresas, {"AAA": _notas()})
    # La referencia se siembra en la caché interna si existe ese gancho; si no, la prueba cae.
    est._sembrar_referencia_cache(17, 29)

    def prohibida():
        raise AssertionError("sesión del sistema en el camino caliente")

    monkeypatch.setattr(est, "fabrica_sistema", prohibida)
    contexto = est.contexto_de_referencia()
    assert (contexto.foto_id, contexto.scan_run_id) == (17, 29)


def test_empresas_y_notas_carga_una_sola_vez_en_paralelo(monkeypatch):
    import threading
    import time as _time

    from app.liga import estrategias as est

    with est._cache_ctx_lock:
        est._cache_ctx.pop((99, 88), None)
    llamadas = {"n": 0}

    def cargar(_db, _foto):
        llamadas["n"] += 1
        _time.sleep(0.2)
        return [EmpresaFoto("AAA", nombre="A", sector="S", market_cap_usd=1)]

    monkeypatch.setattr(est.procesos_datos, "cargar_empresas", cargar)
    monkeypatch.setattr(est.procesos_datos, "cargar_notas", lambda _db, _s: {})
    salidas: list = []

    def pedir() -> None:
        salidas.append(est._empresas_y_notas(object(), 99, 88))

    hilos = [threading.Thread(target=pedir) for _ in range(2)]
    for h in hilos:
        h.start()
    for h in hilos:
        h.join(5)
    assert llamadas["n"] == 1
    assert len(salidas) == 2


def test_clasificacion_obsoleta_sirve_y_recalcula_en_segundo_plano(
        _montar_clasificacion, monkeypatch):
    import time as _time
    from datetime import date as _date

    rp, db, conteo = _montar_clasificacion
    monkeypatch.setattr(rp, "_sesion_mercado", lambda: (_date(2026, 12, 29), True))
    primera = rp.clasificacion(temporada=1, desde=0, cuantos=1, alias=None, db=db, ident=None)
    assert conteo["periodos"] == 1
    conteo["cerrados"]["b"] = [_periodo(50)]
    clave = (1, True)
    with rp._cache_clasificacion_lock:
        ts, datos, dia = rp._cache_clasificacion[clave]
        rp._cache_clasificacion[clave] = (_time.monotonic() - 120, datos, dia)
    servida = rp.clasificacion(temporada=1, desde=0, cuantos=1, alias=None, db=db, ident=None)
    assert servida.filas[0].equipo.nombre == primera.filas[0].equipo.nombre
    for _ in range(50):
        if conteo["periodos"] >= 2:
            break
        _time.sleep(0.05)
    assert conteo["periodos"] >= 2


def test_invalidar_durante_el_calculo_no_guarda_el_resultado(_montar_clasificacion, monkeypatch):
    rp, db, conteo = _montar_clasificacion
    real = rp._calcular_clasificacion
    calculos = {"n": 0}

    def calcular(*args):
        calculos["n"] += 1
        rp.olvidar_clasificacion()
        return real(*args)

    monkeypatch.setattr(rp, "_calcular_clasificacion", calcular)
    rp.clasificacion(temporada=1, desde=0, cuantos=50, alias=None, db=db, ident=None)
    rp.clasificacion(temporada=1, desde=0, cuantos=50, alias=None, db=db, ident=None)
    assert calculos["n"] == 2


def test_portada_obsoleta_sirve_y_recalcula_en_segundo_plano(monkeypatch):
    import time as _time
    from contextlib import contextmanager

    from app.liga import rutas_publicas as rp

    llamadas = {"temporada": 0}
    temporada = rp.TemporadaOut(id=1, nombre="Liga", cuenta=True, estado="cerrada", n_jornadas=1)

    def contar_temporada(_db, _t=None):
        llamadas["temporada"] += 1
        return temporada

    class Db:
        def execute(self, _c, _p=None):
            return _Resultado([], total=0)

    @contextmanager
    def sesion_falsa(_ident):
        yield Db()

    from datetime import date as _date

    monkeypatch.setattr(rp, "_sesion_mercado", lambda: (_date(2026, 12, 29), True))
    monkeypatch.setattr(rp, "_temporada", contar_temporada)
    monkeypatch.setattr(rp, "_jornadas_por_estado",
                        lambda _db: {"cerrada": None, "formada": None, "programada": None})
    monkeypatch.setattr(rp.gestion, "registro_abierto", lambda: True)
    monkeypatch.setattr(rp.estrategias, "contar_apuntadas", lambda: 0)
    monkeypatch.setattr(rp, "sesion_como", sesion_falsa)
    rp.olvidar_portada()
    rp.portada(db=Db(), ident=None)
    assert llamadas["temporada"] == 1
    with rp._cache_portada_lock:
        ts, valor, dia = rp._cache_portada[False]
        rp._cache_portada[False] = (_time.monotonic() - 120, valor, dia)
    rp.portada(db=Db(), ident=None)
    for _ in range(50):
        if llamadas["temporada"] >= 2:
            break
        _time.sleep(0.05)
    assert llamadas["temporada"] >= 2
    rp.olvidar_portada()


def test_etag_publico_vuelve_a_no_cache():
    from fastapi.responses import JSONResponse

    from app.liga.etag import EtagLiga

    app = FastAPI()

    @app.get("/liga/publico/dato")
    def publico() -> JSONResponse:
        return JSONResponse({"valor": 1})

    app.add_middleware(EtagLiga)
    with TestClient(app) as client:
        respuesta = client.get("/liga/publico/dato")
        assert respuesta.headers["cache-control"] == "private, no-cache"
        assert "etag" in respuesta.headers


def test_registro_lento_cuenta_sentencias_sin_parametros(caplog):
    import asyncio
    import logging
    from types import SimpleNamespace as NS

    from sqlalchemy import create_engine, text

    from app.liga import registro_lento as rl
    from app.main import _log_peticiones_lentas

    motor = create_engine("sqlite://")
    rl.instalar(motor)
    with rl.contar_sql() as reg:
        with motor.connect() as conn:
            conn.execute(text("select 1"))
            conn.execute(text("select 2"))
    assert reg.n == 2
    linea = rl.linea_lenta("/liga/fichas/{id}", 350.0, reg)
    assert "ruta=/liga/fichas/{id}" in linea and "sql=2" in linea
    assert "uid" not in linea and "?" not in linea

    async def tardio(_request):
        import time as _t
        _t.sleep(0.35)
        from fastapi.responses import JSONResponse
        return JSONResponse({"ok": True})

    async def llamar():
        req = NS(scope={"route": NS(path="/liga/fichas/{id}"), "path": "/liga/fichas/abc"},
                 url=NS(path="/liga/fichas/abc"))
        with caplog.at_level(logging.WARNING, logger="app.main"):
            return await _log_peticiones_lentas(req, tardio)

    asyncio.run(llamar())
    assert any("ruta=/liga/fichas/{id}" in r.message for r in caplog.records)


def test_recalculo_ficha_clave_explicita_no_se_pierde_en_hilo_sin_idioma(monkeypatch):
    import threading
    from contextlib import contextmanager

    from app.i18n import current_locale
    from app.liga import rendimiento as rend
    from app.liga import rutas_estrategias as re_

    token = current_locale.set("en")
    try:
        clave = rend.clave_ficha_actual("e1", False, "u1")
        assert clave[3] == "en"
        assert rend.ficha_reservar_recalculo(clave) is True
        vistas: dict = {}

        @contextmanager
        def sesion_falsa(_ident):
            yield object()

        monkeypatch.setattr("app.liga.db.sesion_como", sesion_falsa)
        monkeypatch.setattr(rend, "tickers_ficha", lambda *_a, **_k: None)
        monkeypatch.setattr(
            rend, "datos_ficha",
            lambda _db, _e, **kw: vistas.update(
                clave=kw.get("clave_cache_forzada"), locale=current_locale.get()))
        ident = Identidad(uid="u1", aal="aal2", claims={})
        hilo = threading.Thread(target=re_._recalcular_ficha,
                                args=(ident, "e1", False, clave))
        hilo.start()
        hilo.join(10)
        assert vistas["clave"] == clave
        # Liberó la clave inglesa (no la española): se puede reservar otra vez.
        assert rend.ficha_reservar_recalculo(clave) is True
        rend.ficha_liberar_recalculo(clave)
    finally:
        current_locale.reset(token)
        rend.olvidar_ficha()


def test_olvidar_todo_limpia_portada_clasificacion_ficha_y_previa(monkeypatch):
    from app.liga import rendimiento as rend
    from app.liga import rutas_publicas as rp

    with rp._cache_portada_lock:
        rp._cache_portada[False] = (1.0, object())
    with rp._cache_clasificacion_lock:
        rp._cache_clasificacion[(1, True)] = (1.0, object())
    rend._cache_ficha[("e1", False, "u1", "es")] = (1.0, {"x": 1})
    ruta._cache_preview[("k",)] = (1.0, object())
    rp.olvidar_todo(duro=True)
    assert rp._cache_portada == {} and rp._cache_clasificacion == {}
    assert rend._cache_ficha == {} and ruta._cache_preview == {}


def test_ocultar_limpia_la_portada(monkeypatch):
    import uuid
    from contextlib import contextmanager

    from app.liga import rutas_gestion as rg
    from app.liga import rutas_publicas as rp

    with rp._cache_portada_lock:
        rp._cache_portada[False] = (1.0, object())
    objetivo = str(uuid.uuid4())
    fila_reporte = SimpleNamespace(tipo="estrategia", objeto_id=objetivo)
    fila_final = SimpleNamespace(_mapping={
        "id": 1, "autor_id": None, "tipo": "estrategia", "objeto_id": objetivo,
        "motivo": "spam", "estado": "resuelto", "creado": datetime.now(UTC)})

    class Db:
        def __init__(self):
            self.llamadas = 0

        @contextmanager
        def begin_nested(self):
            yield

        def execute(self, _c, _p=None):
            self.llamadas += 1
            if self.llamadas == 1:
                return SimpleNamespace(one_or_none=lambda: fila_reporte)
            if self.llamadas == 2:
                return SimpleNamespace(rowcount=1)
            return SimpleNamespace(one=lambda: fila_final)

    rg.ocultar(rg.OcultarIn(reporte_id=1),
               ident=Identidad(uid="mod1", aal="aal2", claims={}), db=Db())
    with rp._cache_portada_lock:
        assert rp._cache_portada == {}


def test_clasificacion_fuera_de_horario_sigue_vigente_hasta_olvidar(_montar_clasificacion):
    import time as _time

    rp, db, conteo = _montar_clasificacion
    rp.clasificacion(temporada=1, desde=0, cuantos=50, alias=None, db=db, ident=None)
    assert conteo["periodos"] == 1

    dia_sesion = rp._dia_sesion()
    with rp._cache_clasificacion_lock:
        _ts, datos, _dia = rp._cache_clasificacion[(1, True)]
        rp._cache_clasificacion[(1, True)] = (_time.monotonic() - 3600, datos, dia_sesion)
    conteo["cerrados"]["b"] = [_periodo(50)]
    original = rp._sesion_mercado
    rp._sesion_mercado = lambda: (dia_sesion, False)
    try:
        servida = rp.clasificacion(temporada=1, desde=0, cuantos=50, alias=None, db=db,
                                   ident=None)
    finally:
        rp._sesion_mercado = original
    assert conteo["periodos"] == 1
    assert servida.total == 3


def test_seguimiento_espera_acotada_y_marca_pendientes(monkeypatch):
    from app import precios
    from app.liga import rutas_seguimiento as rs

    hoy = rs._hoy_ny()
    ayer = hoy - __import__("datetime").timedelta(days=1)
    monkeypatch.setattr(rs.diario, "lanzar_cotizaciones", lambda _t: None)
    monkeypatch.setattr(rs.diario, "esperar_cotizaciones", lambda _t, _s: False)
    monkeypatch.setattr(rs.diario, "cotizaciones_en_cache", lambda _t: {})
    monkeypatch.setattr(rs, "_leer_cierres",
                        lambda *_a: {"AAA": [precios.Cierre(ayer, 9.0)],
                                     "SPY": [precios.Cierre(ayer, 99.0)]})
    pendientes: list = []
    salida, _hora = rs._filas_vivas(None, ["AAA", "SPY"], recargar=False,
                                     espera_pendiente=pendientes)
    assert pendientes == [True]
    assert float(salida["AAA"]["precio"]) == 9.0


def test_desapuntar_olvida_las_caches_como_apuntar(monkeypatch):
    import uuid
    from types import SimpleNamespace as NS

    from app.liga import rutas_estrategias as re_
    from app.liga import rutas_publicas as rp

    llamadas = []
    monkeypatch.setattr(rp, "olvidar_todo", lambda duro=True: llamadas.append(duro))
    monkeypatch.setattr(re_, "_cambiar_estado", lambda _db, _id, _e: NS(id="x"))
    db = NS(info={})
    salida = re_.desapuntar(uuid.uuid4(), db=db)
    assert salida.id == "x"
    assert llamadas == [True]
    assert db.info.get("_olvidar_liga") is True


def test_marca_de_olvido_salta_al_commit_y_no_al_rollback(monkeypatch):
    from sqlalchemy import create_engine, text
    from sqlalchemy.orm import sessionmaker

    from app.liga import rutas_publicas as rp

    llamadas = []
    monkeypatch.setattr(rp, "olvidar_todo", lambda duro=True: llamadas.append(duro))
    db = sessionmaker(bind=create_engine("sqlite://"))()
    db.execute(text("select 1")).scalar()
    db.info["_olvidar_liga"] = True
    db.rollback()
    assert llamadas == []
    db.execute(text("select 1")).scalar()
    db.commit()
    assert llamadas == [True]
    assert "_olvidar_liga" not in db.info
    db.close()


def test_clasificacion_fuera_de_horario_tiene_tope_y_recalcula(_montar_clasificacion):
    import time as _time

    rp, db, conteo = _montar_clasificacion
    rp.clasificacion(temporada=1, desde=0, cuantos=50, alias=None, db=db, ident=None)
    assert conteo["periodos"] == 1
    dia_sesion = rp._dia_sesion()
    with rp._cache_clasificacion_lock:
        _ts, datos, _dia = rp._cache_clasificacion[(1, True)]
        rp._cache_clasificacion[(1, True)] = (_time.monotonic() - 8 * 86400, datos, dia_sesion)
    original = rp._sesion_mercado
    rp._sesion_mercado = lambda: (dia_sesion, False)
    try:
        rp.clasificacion(temporada=1, desde=0, cuantos=50, alias=None, db=db, ident=None)
        for _ in range(50):
            if conteo["periodos"] >= 2:
                break
            _time.sleep(0.05)
    finally:
        rp._sesion_mercado = original
    assert conteo["periodos"] >= 2


def test_temporada_se_lee_una_vez_por_sesion():
    from app.liga import rutas_publicas as rp

    class Db:
        def __init__(self):
            self.info = {}
            self.llamadas = 0

        def execute(self, _c, _p=None):
            self.llamadas += 1
            fila = SimpleNamespace(nombre="Liga", _mapping={"id": 7, "nombre": "Liga",
                                                            "cuenta": True,
                                                            "estado": "en_juego",
                                                            "n_jornadas": 12,
                                                            "ultima_tid": None,
                                                            "formada_tid": None,
                                                            "formada_inicio": None,
                                                            "proxima_tid": None,
                                                            "proxima_inicio": None})
            return SimpleNamespace(one_or_none=lambda: fila, all=lambda: [fila])

    db = Db()
    rp._temporada(db, None)
    rp._temporada(db, None)
    assert db.llamadas == 1


def test_detalle_total_sale_de_las_filas_si_caben():
    from app.liga import rutas_publicas as rp

    class Db:
        def __init__(self):
            self.llamadas = 0

        def execute(self, _c, _p=None):
            self.llamadas += 1
            if self.llamadas > 1:
                raise AssertionError("el conteo ya no hace falta si caben las filas")
            return _Resultado([])

    jornada = rp.JornadaOut(id=3, temporada_id=1, numero=3, dia_inicio=date(2026, 9, 1),
                            dia_fin=date(2026, 9, 30),
                            cierre_inscripcion=datetime(2026, 9, 1, tzinfo=UTC),
                            estado="cerrada", sp_rentabilidad=Decimal("1"))
    salida = rp._detalle(Db(), jornada, False, vivo=None)
    assert salida.total == 0


def test_jornadas_por_estado_en_una_sola_consulta():
    from app.liga import rutas_publicas as rp

    class Db:
        def __init__(self):
            self.llamadas = 0

        def execute(self, _c, _p=None):
            self.llamadas += 1
            filas = []
            for numero, estado in ((11, "cerrada"), (12, "formada"), (13, "programada")):
                filas.append(SimpleNamespace(estado=estado, _mapping={
                    "id": numero, "temporada_id": 1, "numero": numero,
                    "dia_inicio": date(2026, 9, 1), "dia_fin": date(2026, 9, 30),
                    "cierre_inscripcion": datetime(2026, 9, 1, tzinfo=UTC),
                    "estado": estado, "sp_rentabilidad": Decimal("1")}))
            return SimpleNamespace(all=lambda: filas)

    db = Db()
    salida = rp._jornadas_por_estado(db)
    assert db.llamadas == 1
    assert salida["cerrada"].numero == 11
    assert salida["formada"].numero == 12
    assert salida["programada"].numero == 13


def test_precargar_ajustes_lee_las_claves_de_una_vez(monkeypatch):
    from app.liga import gestion

    vistas = []
    monkeypatch.setattr(gestion, "_leer_ajustes_cacheados",
                        lambda claves: vistas.append(tuple(claves)))
    gestion.precargar_ajustes((gestion.CLAVE_REGISTRO_ABIERTO, gestion.CLAVE_CLASIFICACION_VIVA))
    assert vistas == [(gestion.CLAVE_REGISTRO_ABIERTO, gestion.CLAVE_CLASIFICACION_VIVA)]


def test_es_pro_se_lee_una_vez_por_sesion():
    from app.liga import rutas_estrategias as re_

    class Db:
        def __init__(self):
            self.info = {}
            self.llamadas = 0

        def execute(self, _c, _p=None):
            self.llamadas += 1
            return SimpleNamespace(scalar=lambda: True)

    db = Db()
    assert re_._es_pro(db) is True
    assert re_._es_pro(db) is True
    assert db.llamadas == 1


def test_datos_ficha_pasa_las_posiciones_a_la_evidencia(monkeypatch):
    from app.liga import estrategias as est
    from app.liga import rendimiento as rend

    jornadas = [{"jornada_numero": 1, "jornada_total": 2, "inscripcion_id": 101,
                 "dia_base": date(2026, 1, 1), "dia_fin": date(2026, 1, 31),
                 "estado_jornada": "cerrada"},
                {"jornada_numero": 2, "jornada_total": 2, "inscripcion_id": 102,
                 "dia_base": date(2026, 2, 1), "dia_fin": date(2026, 2, 28),
                 "estado_jornada": "cerrada"}]
    base = (jornadas,
            [(date(2026, 1, 1), date(2026, 1, 31), True, [("AAA", Decimal("50"))]),
             (date(2026, 2, 1), date(2026, 2, 28), True, [("BBB", Decimal("60"))])],
            {"AAA", "BBB", "SPY"})
    vistas: dict = {}

    def evidencia(*_a, **kw):
        vistas.update(kw)
        return None

    monkeypatch.setattr(est, "evidencia_formacion_ficha", evidencia)
    monkeypatch.setattr(rend, "_cierres", lambda *_a: {})
    rend.datos_ficha(None, "e1", usuario_id="u1", base_precargada=base, versiones_quitadas=[])
    precargadas = vistas.get("posiciones_precargadas") or {}
    assert precargadas.get(101) == [{"ticker": "AAA", "peso": Decimal("50")}]
    assert precargadas.get(102) == [{"ticker": "BBB", "peso": Decimal("60")}]


def test_mi_ventana_interna_usa_los_ids_recibidos(monkeypatch):
    import uuid

    from app.liga import rutas_estrategias as re_

    class Db:
        def execute(self, *_a):
            raise AssertionError("los ids ya vienen leidos")

        def rollback(self):
            pass

    monkeypatch.setattr(re_.cambios, "ventanas_de", lambda _db, _ids: {})
    monkeypatch.setattr(re_.cambios, "detalles_de", lambda _v: {})
    assert re_._mi_ventana(Db(), [uuid.uuid4()]) == []


def test_ficha_dia_interna_usa_la_base_precargada(monkeypatch):
    from app.liga import rendimiento as rend
    from app.liga import rutas_estrategias as re_

    base = ([{"jornada_numero": 1, "jornada_total": 1}],
            [(date(2026, 1, 1), date(2026, 1, 31), True, [("AAA", Decimal("50"))])],
            {"AAA", "SPY"})
    tickers = (["AAA", "SPY"], date(2026, 1, 1), base)
    fila = SimpleNamespace(eid="e1", casa_clave="lambda", visibilidad="privada",
                           dueno="otro", tipo="usuario", nombre="E", forma="x", dibujo="x",
                           color1="c", color2="c", iniciales=None, estado="jugando",
                           receta_id=1, cada_dia_1=False, alias="ana")
    monkeypatch.setattr(re_.rs, "_visibilidad_desde_fila", lambda *_a: "cerrado")

    def prohibida(*_a, **_k):
        raise AssertionError("la base ya viene leida")

    monkeypatch.setattr(rend, "tickers_ficha", prohibida)
    monkeypatch.setattr(re_.rs, "_cierres", lambda *_a: {})
    monkeypatch.setattr(
        rend, "datos_ficha",
        lambda _db, _e, **_k: {"serie": [{"dia": "2026-01-02", "estrategia": "1",
                                          "sp500": "1"},
                                         {"dia": "2026-01-03", "estrategia": "2",
                                          "sp500": "1"}]})

    class Db:
        def __init__(self):
            self.info = {}

        def execute(self, _c, _p=None):
            return SimpleNamespace(scalar=lambda: False)

        def rollback(self):
            pass

    ident = Identidad(uid="u1", aal="aal2", claims={})
    salida = re_._ficha_dia_interna("e1", ident, Db(), fila_precargada=fila,
                                    tickers_precargados=tickers)
    assert len(salida.d) == 2


def test_cancelar_si_aal2_con_pendiente_conocido_no_consulta():
    from app.liga import recuperacion as rec

    class Db:
        def __init__(self):
            self.llamadas = 0

        def execute(self, _c, _p=None):
            self.llamadas += 1
            return SimpleNamespace(scalar=lambda: False)

    db = Db()
    rec.cancelar_si_aal2(db, aal2=True, uid="u1", sin_cliente=True, hay_pendiente=False)
    assert db.llamadas == 0


def test_require_jugador_usa_el_permiso_ya_leido_en_la_sesion():
    from app.liga.auth import require_jugador

    class Db:
        def __init__(self):
            self.info = {"puede_jugar": True}

        def execute(self, *_a):
            raise AssertionError("el permiso ya viene leido en la sesion")

    ident = Identidad(uid="u1", aal="aal2", claims={})
    assert require_jugador(ident, Db()) is ident


def test_forms_desde_filas_de_la_ficha():
    from app.liga import rutas_estrategias as re_

    def fila(insc, numero, dia, dueno="u1", visibilidad="privada", oculta=False,
             insc_estado="cerrada", estado_jornada="cerrada", ri=50):
        return {"inscripcion_id": insc, "jornada_id": insc, "numero": numero,
                "jornada_total": 12, "dia_base": dia, "dia_fin": dia,
                "estado_jornada": estado_jornada, "insc_estado": insc_estado,
                "insc_receta_id": ri, "n_pasan": 3, "foto_id": 9, "scan_run_id": 8,
                "dueno": dueno, "visibilidad": visibilidad, "oculta": oculta,
                "ri_id": ri, "ri_reglas": [{"clave": "tamano", "params": {}}],
                "ri_catalogo_version": 1, "ri_excluidas": [], "ri_idea": "i",
                "ri_pregunta": None, "ri_peso_negocio": 1, "ri_peso_precio": 1,
                "ri_peso_deuda": 1, "ri_peso_pronto": 1, "ri_peso_pregunta": 0,
                "ri_n_empresas": 3, "ri_reparto": "igual", "ri_max_por_sector": 0,
                "ri_creada": datetime(2026, 1, 1)}

    f = SimpleNamespace(tipo="usuario", receta_id=99, dueno="u1")
    filas = [fila(1, 1, date(2026, 1, 1)), fila(2, 2, date(2026, 2, 1)),
             fila(3, 3, date(2026, 3, 1), dueno="otro", visibilidad="privada"),
             fila(4, 4, date(2026, 4, 1), insc_estado="sin_empresas")]
    forms, recetas = re_._forms_desde_filas(filas, f, "u1")
    assert [x["inscripcion_id"] for x in forms] == [2, 1]
    assert forms[0]["receta_vigente_id"] == 99
    assert recetas[50].reglas == [{"clave": "tamano", "params": {}}]


def test_nombres_de_la_foto_se_cachea_por_foto(monkeypatch):
    from app.liga import estrategias as est

    llamadas = {"n": 0}

    class Db:
        def execute(self, *_a):
            llamadas["n"] += 1
            return SimpleNamespace(all=lambda: [
                SimpleNamespace(ticker="AAA", name="Alpha Inc"),
                SimpleNamespace(ticker="BBB", name="Beta Inc")])

        def close(self):
            pass

    monkeypatch.setattr(est, "fabrica_sistema", lambda: Db())
    monkeypatch.setattr(est, "_foto", lambda _db, _fid: SimpleNamespace(id=9))
    monkeypatch.setattr(est, "nombres_referencia", lambda _db, _t: {})
    est.olvidar_nombres_foto()
    assert est.nombres_de_la_foto(["AAA"]) == {"AAA": "Alpha Inc"}
    assert est.nombres_de_la_foto(["BBB"]) == {"BBB": "Beta Inc"}
    assert llamadas["n"] == 1


def test_borrador_leido_en_la_sesion_no_vuelve_a_consultar():
    from app.liga import borradores

    class Db:
        def __init__(self):
            self.info = {"_borrador_nueva": {"revision": 2, "contenido": {"x": 1},
                                             "actualizado": datetime(2026, 1, 1)}}

        def execute(self, *_a):
            raise AssertionError("el borrador ya viene leido en la sesion")

    salida = borradores.leer("nueva", Db())
    assert salida["revision"] == 2


def test_temporada_activa_se_cachea_en_proceso():
    from sqlalchemy import create_engine, event, text
    from sqlalchemy.orm import sessionmaker

    from app.liga import rutas_publicas as rp

    rp.olvidar_todo()
    motor = create_engine("sqlite://")
    conteo = {"n": 0}

    @event.listens_for(motor, "before_cursor_execute")
    def _contar(_c, _cur, _sql, _p, _ctx, _em):
        conteo["n"] += 1

    with motor.begin() as cx:
        cx.execute(text("attach database ':memory:' as liga"))
        cx.execute(text("create table liga.temporadas (id integer, nombre text, cuenta integer,"
                        " estado text, n_jornadas integer)"))
        cx.execute(text("create table liga.jornadas (id integer, temporada_id integer,"
                        " dia_inicio text, dia_fin text, estado text)"))
        cx.execute(text("insert into liga.temporadas values (7, 'Liga', 1, 'en_juego', 12)"))
    fabrica = sessionmaker(bind=motor)
    conteo["n"] = 0
    with fabrica() as db1:
        assert rp._temporada(db1, None).id == 7
    with fabrica() as db2:
        assert rp._temporada(db2, None).id == 7
    assert conteo["n"] == 1
    rp.olvidar_todo()
    motor.dispose()


def test_por_regla_sin_ella_coincide_con_la_version_cuadratica():
    from types import SimpleNamespace as NS

    from app.liga.mercado_stats import _pasan_sin, _sin_ella_todas

    reglas = [NS(regla=NS(suma=False)), NS(regla=NS(suma=True)), NS(regla=NS(suma=True)),
              NS(regla=NS(suma=False))]
    vectores = [[True, False, True, False, True], [False, True, True, False, False],
                [True, True, False, False, True], [True, False, False, True, False]]
    esperado = [_pasan_sin(k, reglas, vectores, 5) for k in range(4)]
    assert _sin_ella_todas(reglas, vectores, 5) == esperado
