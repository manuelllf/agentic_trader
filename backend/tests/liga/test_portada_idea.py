"""Pruebas de aceptación de la idea de portada: presupuesto aparte, concurrencia, caché,
control de bots y reutilización del conversor y de portada_demo. Sin IA ni red real."""

from __future__ import annotations

import json
import logging
import threading
import time
from dataclasses import replace
from datetime import datetime, timedelta
from decimal import Decimal
from unittest.mock import Mock

import httpx
import pytest
from fastapi import FastAPI, HTTPException
from fastapi.testclient import TestClient

import app.llm as app_llm
from app import avisos_admin
from app.config import settings
from app.liga import (
    catalogo_bd,
    estrategias,
    gestion,
    intenciones,
    portada_demo,
    portada_idea,
    rutas_aprender,
    turnstile,
)
from app.liga.estrategias import Contexto
from app.liga.ia import comun, propuesta
from app.liga.motor.catalogo import EmpresaFoto
from app.liga.motor.seleccion import NotasJev
from app.llm.trace import CallRecord


def _contexto_calidad() -> Contexto:
    empresas = tuple(
        EmpresaFoto(
            f"E{i:02d}",
            nombre=f"Empresa {i:02d}",
            sector=f"Sec{i % 5}",
            precio=10,
            market_cap_usd=(200 - i) * 1e9,
            roe=0.25 if i < 12 else 0.05,
            margen_operativo=0.22 if i < 14 else 0.05,
            per=15 + i * 0.5,
            dividend_yield_pct=2.0,
            deuda_total=0,
            caja_total=1e9,
            ebitda=1e8,
        )
        for i in range(18)
    )
    notas = {e.ticker: NotasJev(9 - i * 0.2, 8 - i * 0.1, 7, 6) for i, e in enumerate(empresas)}
    return Contexto(42, 7, False, empresas, notas)


class _MemoriaAjustesYGasto:
    """BD en memoria para probar el presupuesto duro y la separación de etapas sin Postgres."""

    def __init__(self, ajustes: dict[str, object] | None = None) -> None:
        self.lock = threading.Lock()
        self.ajustes: dict[str, object] = dict(ajustes or {})
        self.gastos: list[dict] = []
        self.auditoria: list[dict] = []
        self.sesiones_abiertas = 0
        self.max_sesiones_abiertas = 0
        self._id = 0

    def fabrica(self):
        return _SesionMemoria(self)

    def gastar(self, stage: str, coste: float, at: datetime | None = None) -> None:
        with self.lock:
            self.gastos.append({
                "stage": stage,
                "cost_usd": float(coste),
                "at": at or datetime.now(comun.TZ_MADRID),
            })

    def total(self, etapas: list[str] | tuple[str, ...], desde: datetime | None = None) -> Decimal:
        with self.lock:
            suma = Decimal(0)
            for g in self.gastos:
                if g["stage"] not in etapas:
                    continue
                if desde is not None and g["at"] < desde:
                    continue
                suma += Decimal(str(g["cost_usd"]))
            return suma


class _ScalarRes:
    def __init__(self, valor) -> None:
        self._valor = valor

    def scalar(self):
        return self._valor

    def scalar_one(self):
        return self._valor

    def one(self):
        return self._valor

    def all(self):
        return self._valor


class _SesionMemoria:
    def __init__(self, db: _MemoriaAjustesYGasto) -> None:
        self._db = db
        self._pendientes: list[object] = []
        with db.lock:
            db.sesiones_abiertas += 1
            db.max_sesiones_abiertas = max(db.max_sesiones_abiertas, db.sesiones_abiertas)

    def execute(self, stmt, params=None):
        sql = " ".join(str(stmt).lower().split())
        params = params or {}
        if "from liga.ajustes where clave = :c" in sql:
            return _ScalarRes(self._db.ajustes.get(params["c"]))
        if "select coalesce(sum(cost_usd), 0) from llm_call" in sql:
            etapas = params.get("etapas") or []
            desde = params.get("inicio")
            if desde is None and "date_trunc('month'" in sql:
                ahora = datetime.now(comun.TZ_MADRID)
                desde = ahora.replace(day=1, hour=0, minute=0, second=0, microsecond=0)
            return _ScalarRes(self._db.total(etapas, desde))
        if "insert into liga.auditoria" in sql:
            with self._db.lock:
                self._db.auditoria.append(dict(params))
            return _ScalarRes(1)
        if "pg_advisory_xact_lock" in sql:
            return _ScalarRes(None)
        if "from liga.auditoria" in sql and "aviso.ia_tope_80" in sql:
            existe = any(
                a.get("accion") == "aviso.ia_tope_80"
                and a.get("objeto") == params.get("objeto")
                for a in self._db.auditoria
            )
            return _ScalarRes(existe)
        raise AssertionError(f"Consulta inesperada en memoria: {sql} {params}")

    def add(self, fila) -> None:
        self._pendientes.append(fila)

    def flush(self) -> None:
        with self._db.lock:
            for fila in self._pendientes:
                if getattr(fila, "id", None) is None:
                    self._db._id += 1
                    fila.id = self._db._id

    def commit(self) -> None:
        with self._db.lock:
            for fila in self._pendientes:
                if hasattr(fila, "stage"):
                    self._db.gastos.append({
                        "stage": fila.stage,
                        "cost_usd": float(fila.cost_usd),
                        "at": fila.at,
                        "ok": fila.ok,
                        "error": fila.error,
                    })
                else:
                    self._db.auditoria.append({
                        "accion": getattr(fila, "accion", None),
                        "objeto": getattr(fila, "objeto", None),
                        "detalle": getattr(fila, "detalle", None),
                    })
            self._pendientes.clear()

    def rollback(self) -> None:
        self._pendientes.clear()

    def close(self) -> None:
        with self._db.lock:
            self._db.sesiones_abiertas -= 1


class _FakeLLM:
    def __init__(self, respuestas, recorder=None, coste: float = 0.001,
                 on_call=None, error: Exception | None = None) -> None:
        self._respuestas = list(respuestas) if isinstance(respuestas, list) else [respuestas]
        self._recorder = recorder
        self._coste = coste
        self._on_call = on_call
        self._error = error

    def chat(self, system: str, user: str, *, temperature: float = 0.0, top_p=None) -> str:
        if self._on_call is not None:
            self._on_call()
        if self._recorder is not None:
            self._recorder.record(CallRecord(
                at=datetime.now(comun.TZ_MADRID), stage="liga_portada", ticker=None,
                model="deepseek-flash", reasoning_effort="none", content=None, reasoning=None,
                confidence=None, prompt_cache_hit_tokens=0, prompt_cache_miss_tokens=100,
                completion_tokens=20, cost_usd=self._coste, latency_ms=5,
                ok=self._error is None, error=str(self._error) if self._error else None,
            ))
        if self._error is not None:
            raise self._error
        return self._respuestas.pop(0) if len(self._respuestas) > 1 else self._respuestas[0]


_RESPUESTA_CALIDAD = json.dumps({
    "reglas": [
        {"clave": "rentables", "params": {"roe_pct": 15}, "fragmento": "rentables"},
        {"clave": "margen", "params": {"margen_pct": 15}, "fragmento": "buen margen"},
        {"clave": "barata", "params": {"per": 25}, "fragmento": "baratas"},
    ],
    "sin_aplicar": [],
})


@pytest.fixture
def entorno(monkeypatch):
    db = _MemoriaAjustesYGasto({
        "ia.portada.activo": True,
        "ia.tope_portada_usd": 4.0,
        "ia.conversor.activo": True,
        "ia.tope_mensual_usd": 5.0,
    })
    monkeypatch.setattr(comun, "fabrica_sistema", lambda: db.fabrica())
    monkeypatch.setattr(settings, "enable_llm", True)
    monkeypatch.setattr(settings, "llm_provider", "deepseek")
    monkeypatch.setattr(settings, "deepseek_api_key", "clave-falsa")
    monkeypatch.setattr(settings, "turnstile_secret_key", "secreto-turnstile")
    monkeypatch.setattr(settings, "url_publica", "https://vennett.app")
    monkeypatch.setattr(settings, "proxies_confiables", 1)
    monkeypatch.setattr(catalogo_bd, "refrescar", lambda *a, **k: None)
    monkeypatch.setattr(estrategias, "contexto_de_referencia", _contexto_calidad)
    monkeypatch.setattr(httpx, "post", Mock(return_value=httpx.Response(
        200, json={"success": True, "action": "idea_portada", "hostname": "vennett.app"})))
    comun.reiniciar_reservas_para_pruebas()
    portada_idea.reiniciar_estado_para_pruebas()
    yield db
    comun.reiniciar_reservas_para_pruebas()
    portada_idea.reiniciar_estado_para_pruebas()


@pytest.fixture
def cliente(entorno):
    app = FastAPI()
    app.include_router(rutas_aprender.router, prefix="/liga")
    with TestClient(app) as c:
        yield c


def _headers(ip: str, idioma: str = "es") -> dict[str, str]:
    return {"x-forwarded-for": ip, "accept-language": idioma}


def _pedir(cliente: TestClient, frase: str = "rentables con buen margen y baratas",
           ip: str = "1.2.3.4", token: str | None = "ok", idioma: str = "es",
           extra: dict | None = None):
    cuerpo = {"frase": frase, "turnstile": token}
    if extra:
        cuerpo.update(extra)
    return cliente.post("/liga/aprender/portada/idea", json=cuerpo, headers=_headers(ip, idioma))


# ---- Presupuesto, aislamiento y reserva ----------------------------------------------------------


def test_tope_4_gastado_3_9999_devuelve_503_sin_llamar(cliente, entorno, monkeypatch):
    entorno.gastar("liga_portada", 3.9999)
    llamadas = Mock(side_effect=lambda **kw: _FakeLLM(_RESPUESTA_CALIDAD, kw.get("recorder")))
    monkeypatch.setattr(app_llm, "get_llm", llamadas)

    r = _pedir(cliente)
    assert r.status_code == 503
    assert r.json() == {"detail": {"codigo": "idea_no_disponible"}}
    assert r.headers.get("Cache-Control") == "no-store"
    llamadas.assert_not_called()


def test_tope_ausente_o_invalido_falla_cerrado(cliente, entorno, monkeypatch):
    llamadas = Mock(side_effect=lambda **kw: _FakeLLM(_RESPUESTA_CALIDAD, kw.get("recorder")))
    monkeypatch.setattr(app_llm, "get_llm", llamadas)

    del entorno.ajustes["ia.tope_portada_usd"]
    assert _pedir(cliente, ip="1.1.1.1").status_code == 503
    entorno.ajustes["ia.tope_portada_usd"] = True
    assert _pedir(cliente, ip="1.1.1.2").status_code == 503
    llamadas.assert_not_called()


def test_concurrencia_20_hilos_solo_caben_2_reservas(cliente, entorno, monkeypatch):
    reserva = comun.RESERVA_PORTADA_USD
    # El tope diario es cap / 10: fijamos el mensual en 20 * reserva para que quepan exactamente 2.
    entorno.ajustes["ia.tope_portada_usd"] = float(reserva * 20)
    barrera = threading.Event()
    en_marcha = 0
    max_en_marcha = 0
    total_llamadas = 0
    candado = threading.Lock()

    def entrar():
        nonlocal en_marcha, max_en_marcha, total_llamadas
        with candado:
            en_marcha += 1
            max_en_marcha = max(max_en_marcha, en_marcha)
            total_llamadas += 1
        barrera.wait(2)
        with candado:
            en_marcha -= 1

    monkeypatch.setattr(
        app_llm, "get_llm",
        lambda **kw: _FakeLLM(_RESPUESTA_CALIDAD, kw.get("recorder"),
                              coste=float(reserva), on_call=entrar))

    resultados: list[int] = []
    hilos = []
    for i in range(20):
        def correr(idx=i):
            r = _pedir(cliente, frase=f"rentables baratas numero {idx}", ip=f"10.0.0.{idx + 1}")
            resultados.append(r.status_code)
        h = threading.Thread(target=correr)
        hilos.append(h)
        h.start()

    # Esperar a que las 2 admitidas entren y soltarlas tras recibir el resto.
    limite = time.monotonic() + 2
    while time.monotonic() < limite and (max_en_marcha < 2 or len(resultados) < 18):
        time.sleep(0.01)
    barrera.set()
    for h in hilos:
        h.join(5)

    assert total_llamadas <= 2
    assert max_en_marcha <= 2
    assert resultados.count(200) == 2
    assert resultados.count(503) == 18
    assert entorno.total(["liga_portada"]) <= reserva * 2
    assert comun.reservado_actual("portada") == Decimal(0)
    assert entorno.sesiones_abiertas == 0


def test_tope_usuarios_agotado_no_apaga_portada_y_al_reves(entorno):
    entorno.ajustes["ia.tope_mensual_usd"] = 1.0
    entorno.ajustes["ia.tope_portada_usd"] = 4.0
    entorno.gastar("liga_conversor", 1.5)
    assert comun.razon_no_disponible("conversor") == comun.RAZON_TOPE
    assert comun.razon_no_disponible("portada") is None

    entorno.gastos.clear()
    entorno.gastar("liga_portada", 4.0)
    assert comun.razon_no_disponible("portada") == comun.RAZON_TOPE
    assert comun.razon_no_disponible("conversor") is None


def test_gasto_portada_no_entra_en_aviso_80(entorno, monkeypatch):
    enviados = []
    monkeypatch.setattr(avisos_admin, "por_correo",
                        lambda *args, **kwargs: enviados.append((args, kwargs)))
    entorno.ajustes["ia.tope_mensual_usd"] = 5.0
    entorno.gastar("liga_conversor", 3.5)
    entorno.gastar("liga_portada", 10.0)
    llamada = comun.LlamadaIA(modelo="deepseek-flash", tokens_entrada=10,
                              tokens_salida=5, coste_usd=0.1, latencia_ms=1, ok=True)
    comun.registrar_llamada(finalidad="conversor", usuario_id=None, llamada=llamada)
    assert enviados == []

    # Registrar desde portada tampoco dispara el aviso aunque los usuarios ya estén cerca.
    entorno.gastar("liga_conversor", 1.0)
    comun.registrar_llamada(finalidad="portada", usuario_id=None, llamada=llamada)
    assert enviados == []


def test_cuota_diaria_cap_entre_10_en_madrid(cliente, entorno, monkeypatch):
    entorno.ajustes["ia.tope_portada_usd"] = 4.0
    ayer = datetime.now(comun.TZ_MADRID) - timedelta(days=2)
    entorno.gastar("liga_portada", 0.5, at=ayer)
    monkeypatch.setattr(app_llm, "get_llm",
                        lambda **kw: _FakeLLM(_RESPUESTA_CALIDAD, kw.get("recorder")))
    assert _pedir(cliente, ip="2.2.2.1").status_code == 200

    entorno.gastar("liga_portada", 0.39)
    r = _pedir(cliente, frase="otra idea diferente", ip="2.2.2.2")
    assert r.status_code == 503
    assert r.json() == {"detail": {"codigo": "idea_no_disponible"}}


def test_fallo_del_proveedor_registra_coste_y_no_cachea(cliente, entorno, monkeypatch):
    llamadas = []

    def crear_llm(**kw):
        llm = _FakeLLM(
            _RESPUESTA_CALIDAD, kw.get("recorder"), coste=0.0023,
            error=RuntimeError("boom"))
        llamadas.append(llm)
        return llm

    monkeypatch.setattr(app_llm, "get_llm", crear_llm)
    r1 = _pedir(cliente, ip="3.3.3.1")
    assert r1.status_code == 503
    assert r1.json() == {"detail": {"codigo": "idea_no_disponible"}}
    assert entorno.total(["liga_portada"]) == Decimal("0.0023")
    assert comun.reservado_actual("portada") == Decimal(0)

    monkeypatch.setattr(app_llm, "get_llm",
                        lambda **kw: _FakeLLM(_RESPUESTA_CALIDAD, kw.get("recorder")))
    r2 = _pedir(cliente, ip="3.3.3.2")
    assert r2.status_code == 200
    assert len(llamadas) == 1


# ---- Caché, estilo y sin efectos secundarios -----------------------------------------------------


def test_si_no_se_apunta_el_coste_la_reserva_no_se_libera(cliente, entorno, monkeypatch):
    def caida(**_kwargs):
        raise RuntimeError("sin BD")

    monkeypatch.setattr(comun, "registrar_llamada", caida)
    monkeypatch.setattr(app_llm, "get_llm",
                        lambda **kw: _FakeLLM(_RESPUESTA_CALIDAD, kw.get("recorder")))
    assert _pedir(cliente).status_code == 200
    assert comun.reservado_actual("portada") == comun.RESERVA_PORTADA_USD


def test_misma_frase_distintas_mayusculas_y_espacios_una_llamada(cliente, entorno, monkeypatch):
    contador = {"n": 0}

    def crear_llm(**kw):
        contador["n"] += 1
        return _FakeLLM(_RESPUESTA_CALIDAD, kw.get("recorder"))

    monkeypatch.setattr(app_llm, "get_llm", crear_llm)
    ts = Mock(return_value=httpx.Response(
        200, json={"success": True, "action": "idea_portada", "hostname": "vennett.app"}))
    monkeypatch.setattr(httpx, "post", ts)

    r1 = _pedir(cliente, frase="  Rentables  con buen margen y baratas ", ip="4.4.4.1", token="tok")
    r2 = _pedir(cliente, frase="rentables con buen margen y baratas", ip="4.4.4.2", token=None)
    assert r1.status_code == 200
    assert r2.status_code == 200
    assert contador["n"] == 1
    assert ts.call_count == 1
    assert r2.headers.get("Cache-Control") == "no-store"


def test_sin_reglas_devuelve_200_vacio(cliente, entorno, monkeypatch):
    monkeypatch.setattr(app_llm, "get_llm",
                        lambda **kw: _FakeLLM(json.dumps({"reglas": [], "sin_aplicar": ["rico"]}),
                                              kw.get("recorder")))
    r = _pedir(cliente, frase="hazme rico ya", ip="5.5.5.1")
    assert r.status_code == 200
    datos = r.json()
    assert datos["reglas"] == []
    assert datos["pasan"] == 0
    assert datos["elegidas"] == []
    assert datos["mapa"] == ""
    assert datos["sin_aplicar"] == ["rico"]


def test_receta_igual_a_calidad_da_numeros_identicos():
    ctx = _contexto_calidad()
    ordenadas = portada_demo.ordenar(ctx.empresas)
    estilo = portada_demo._estilos(ordenadas, ctx, "es")["calidad"]
    pasan, mapa, elegidas, _preparadas = portada_demo.evaluar_receta(
        ordenadas, ctx, portada_demo.ESTILOS["calidad"].receta())
    assert pasan == estilo.pasan
    assert mapa == estilo.mapa
    assert elegidas == estilo.elegidas


def test_uso_anonimo_no_activa_catalogo_ni_guarda_intenciones(cliente, entorno, monkeypatch):
    activar = Mock()
    guardar = Mock()
    monkeypatch.setattr(catalogo_bd, "activar", activar)
    monkeypatch.setattr(intenciones, "guardar", guardar)
    monkeypatch.setattr(app_llm, "get_llm",
                        lambda **kw: _FakeLLM(_RESPUESTA_CALIDAD, kw.get("recorder")))
    r = _pedir(cliente, ip="6.6.6.1")
    assert r.status_code == 200
    activar.assert_not_called()
    guardar.assert_not_called()


def test_conversor_con_sesion_sigue_igual(monkeypatch):
    exigir = Mock(return_value=(Mock(con_uno_mas=lambda: "ok"), "est-1"))
    activar = Mock()
    guardar = Mock()
    registrar = Mock()
    monkeypatch.setattr(propuesta.limites, "exigir_conversor_disponible", exigir)
    monkeypatch.setattr(catalogo_bd, "refrescar", lambda *a, **k: None)
    monkeypatch.setattr(catalogo_bd, "activar", activar)
    monkeypatch.setattr(estrategias, "nombres_de_la_foto", lambda: {"AAPL": "Apple Inc"})
    monkeypatch.setattr(estrategias, "contexto_de_referencia", _contexto_calidad)
    monkeypatch.setattr(intenciones, "guardar", guardar)
    monkeypatch.setattr(comun, "registrar_llamada", registrar)
    monkeypatch.setattr(comun, "llamar_ia", lambda **kw: (
        json.dumps({"reglas": [{"clave": "rentables", "params": {}, "fragmento": "rentables"}],
                    "sin_aplicar": ["fundador"]}),
        comun.LlamadaIA("deepseek-flash", 10, 5, 0.001, 10, True),
    ))
    prop, usos = propuesta.proponer("uid-1", "rentables y fundador", "est-1")
    assert usos == "ok"
    assert [r.clave for r in prop.reglas] == ["rentables"]
    exigir.assert_called_once_with("uid-1", "est-1")
    activar.assert_called_once()
    guardar.assert_called_once()
    assert registrar.call_args.kwargs["finalidad"] == "conversor"
    assert registrar.call_args.kwargs["usuario_id"] == "uid-1"


# ---- Control estricto de bots --------------------------------------------------------------------


def test_21_peticiones_en_un_dia_da_429(cliente, entorno, monkeypatch):
    reloj = [1000.0]
    monkeypatch.setattr(portada_idea.time, "monotonic", lambda: reloj[0])
    monkeypatch.setattr(app_llm, "get_llm",
                        lambda **kw: _FakeLLM(_RESPUESTA_CALIDAD, kw.get("recorder")))
    for i in range(20):
        r = _pedir(cliente, ip="7.7.7.7")
        assert r.status_code == 200, (i, r.text)
        reloj[0] += 15 * 60  # 15 min: evita el tope por minuto y por hora
    r21 = _pedir(cliente, ip="7.7.7.7")
    assert r21.status_code == 429
    assert r21.json() == {"detail": {"codigo": "demasiadas_peticiones"}}


def test_dos_ipv6_en_el_mismo_64_comparten_limite(cliente, entorno, monkeypatch):
    monkeypatch.setattr(app_llm, "get_llm",
                        lambda **kw: _FakeLLM(_RESPUESTA_CALIDAD, kw.get("recorder")))
    for i, ip in enumerate(("2001:db8:abcd:12::1", "2001:db8:abcd:12::2", "2001:db8:abcd:12::3")):
        assert _pedir(cliente, ip=ip).status_code == 200, i
    r4 = _pedir(cliente, ip="2001:db8:abcd:12::ffff")
    assert r4.status_code == 429


def test_ipv4_mapped_comparte_limite_con_ipv4(cliente, entorno, monkeypatch):
    monkeypatch.setattr(app_llm, "get_llm",
                        lambda **kw: _FakeLLM(_RESPUESTA_CALIDAD, kw.get("recorder")))
    for ip in ("8.8.8.8", "::ffff:8.8.8.8", "8.8.8.8"):
        assert _pedir(cliente, ip=ip).status_code == 200
    assert _pedir(cliente, ip="::ffff:8.8.8.8").status_code == 429


def test_xff_falseado_no_esquiva_el_limite(cliente, entorno, monkeypatch):
    monkeypatch.setattr(settings, "proxies_confiables", 1)
    monkeypatch.setattr(app_llm, "get_llm",
                        lambda **kw: _FakeLLM(_RESPUESTA_CALIDAD, kw.get("recorder")))
    for i in range(3):
        assert _pedir(cliente, ip=f"99.99.99.{i}, 9.9.9.9").status_code == 200
    assert _pedir(cliente, ip="88.88.88.88, 9.9.9.9").status_code == 429


def test_21_ips_en_un_minuto_llama_al_proveedor_como_mucho_20(cliente, entorno, monkeypatch):
    llamadas = {"n": 0}

    def crear_llm(**kw):
        llamadas["n"] += 1
        return _FakeLLM(_RESPUESTA_CALIDAD, kw.get("recorder"))

    monkeypatch.setattr(app_llm, "get_llm", crear_llm)
    codigos = [
        _pedir(cliente, frase=f"rentables baratas caso {i}", ip=f"20.0.0.{i}").status_code
        for i in range(1, 22)
    ]
    assert llamadas["n"] <= 20
    assert codigos.count(200) == 20
    assert codigos.count(503) == 1


def test_token_invalido_4_veces_la_cuarta_es_429_sin_turnstile(cliente, entorno, monkeypatch):
    ts = Mock(return_value=httpx.Response(200, json={"success": False}))
    monkeypatch.setattr(httpx, "post", ts)
    codigos = [_pedir(cliente, frase=f"idea distinta {i}", ip="30.0.0.1", token="malo").status_code
               for i in range(4)]
    assert codigos == [403, 403, 403, 429]
    assert ts.call_count == 3


def test_sin_clave_turnstile_rechaza_cerrado_sin_llamar(cliente, entorno, monkeypatch):
    monkeypatch.setattr(settings, "turnstile_secret_key", "")
    llamadas = Mock(side_effect=lambda **kw: _FakeLLM(_RESPUESTA_CALIDAD, kw.get("recorder")))
    monkeypatch.setattr(app_llm, "get_llm", llamadas)
    r = _pedir(cliente, ip="31.0.0.1")
    assert r.status_code == 503
    assert r.json() == {"detail": {"codigo": "idea_no_disponible"}}
    llamadas.assert_not_called()


def test_turnstile_accion_o_dominio_distinto_rechaza(monkeypatch):
    monkeypatch.setattr(settings, "turnstile_secret_key", "secreto-prueba")
    monkeypatch.setattr(httpx, "post", Mock(return_value=httpx.Response(
        200, json={"success": True, "action": "otra", "hostname": "vennett.app"})))
    with pytest.raises(HTTPException) as exc:
        turnstile.verificar("tok", "1.2.3.4", action="idea_portada", hostnames={"vennett.app"})
    assert exc.value.status_code == 403

    monkeypatch.setattr(httpx, "post", Mock(return_value=httpx.Response(
        200, json={"success": True, "action": "idea_portada", "hostname": "malicioso.example"})))
    with pytest.raises(HTTPException) as exc:
        turnstile.verificar("tok", "1.2.3.4", action="idea_portada", hostnames={"vennett.app"})
    assert exc.value.status_code == 403


def test_contadores_llenos_no_dejan_entrar_ips_nuevas(monkeypatch):
    control = portada_idea._ControlClientes(max_claves=2)
    assert control.entrar("1.0.0.1") is None
    control.salir("1.0.0.1")
    assert control.entrar("1.0.0.2") is None
    control.salir("1.0.0.2")
    assert control.entrar("1.0.0.3") == "clientes_lleno"


def test_body_extra_y_frase_larga_y_controles(cliente, entorno, monkeypatch):
    monkeypatch.setattr(app_llm, "get_llm",
                        lambda **kw: _FakeLLM(_RESPUESTA_CALIDAD, kw.get("recorder")))
    assert _pedir(cliente, extra={"otro": 1}).status_code == 422
    assert _pedir(cliente, frase="a" * 301).status_code == 422
    assert _pedir(cliente, frase="a\x00\x01").status_code == 422

    r = _pedir(cliente, frase="rentables\x00 con buen\nmargen y baratas", ip="40.0.0.1")
    assert r.status_code == 200
    assert "\x00" not in r.json()["frase"]
    assert "\n" not in r.json()["frase"]


def test_logs_no_incluyen_frase_ni_ip_completa(cliente, entorno, monkeypatch, caplog):
    caplog.set_level(logging.INFO, logger="app.liga.portada_idea")
    monkeypatch.setattr(app_llm, "get_llm",
                        lambda **kw: _FakeLLM(_RESPUESTA_CALIDAD, kw.get("recorder")))
    frase_secreta = "frase-muy-secreta-xyzw"
    ip_completa = "203.0.113.77"
    for _ in range(4):
        _pedir(cliente, frase=frase_secreta, ip=ip_completa)
    texto = "\n".join(rec.getMessage() for rec in caplog.records)
    assert frase_secreta not in texto
    assert ip_completa not in texto
    assert "limite_minuto" in texto


def test_ajustes_y_estado_ia_incluyen_portada():
    assert "ia.portada.activo" in gestion.CATALOGO
    assert "ia.tope_portada_usd" in gestion.CATALOGO
    sw = gestion.CATALOGO["ia.portada.activo"]
    cap = gestion.CATALOGO["ia.tope_portada_usd"]
    assert (sw.grupo, sw.tipo, sw.defecto) == ("IA", "interruptor", False)
    assert (cap.grupo, cap.tipo, cap.minimo, cap.defecto) == ("IA", "dolares", Decimal(0), None)
    assert gestion.valor_efectivo("ia.tope_portada_usd", None) is None
    assert replace(portada_demo.ESTILOS["calidad"].receta(), n_empresas=10).n_empresas == 10


def test_repaso_fallido_registra_coste_y_no_cachea(cliente, entorno, monkeypatch):
    turno = {"n": 0}

    def crear_llm(**kw):
        turno["n"] += 1
        if turno["n"] == 1:
            return _FakeLLM(
                json.dumps({"reglas": [{"clave": "no_existe", "params": {}}], "sin_aplicar": []}),
                kw.get("recorder"), coste=0.001)
        if turno["n"] == 2:
            return _FakeLLM("", kw.get("recorder"), coste=0.002, error=RuntimeError("repaso"))
        return _FakeLLM(_RESPUESTA_CALIDAD, kw.get("recorder"), coste=0.001)

    monkeypatch.setattr(app_llm, "get_llm", crear_llm)
    r1 = _pedir(cliente, ip="41.0.0.1")
    assert r1.status_code == 503
    assert entorno.total(["liga_portada"]) == Decimal("0.003")

    r2 = _pedir(cliente, ip="41.0.0.2")
    assert r2.status_code == 200
    assert turno["n"] == 3


def test_global_max_4_en_vuelo(cliente, entorno, monkeypatch):
    entorno.ajustes["ia.tope_portada_usd"] = 100.0
    barrera = threading.Event()
    en_vuelo = 0
    max_en_vuelo = 0
    candado = threading.Lock()

    def entrar():
        nonlocal en_vuelo, max_en_vuelo
        with candado:
            en_vuelo += 1
            max_en_vuelo = max(max_en_vuelo, en_vuelo)
        barrera.wait(2)
        with candado:
            en_vuelo -= 1

    monkeypatch.setattr(
        app_llm, "get_llm",
        lambda **kw: _FakeLLM(_RESPUESTA_CALIDAD, kw.get("recorder"), on_call=entrar))

    resultados: list[int] = []
    hilos = [
        threading.Thread(
            target=lambda idx=i: resultados.append(
                _pedir(cliente, frase=f"rentables baratas global {idx}",
                       ip=f"50.0.0.{idx + 1}").status_code))
        for i in range(6)
    ]
    for h in hilos:
        h.start()
    limite = time.monotonic() + 2
    while time.monotonic() < limite and (max_en_vuelo < 4 or len(resultados) < 2):
        time.sleep(0.01)
    barrera.set()
    for h in hilos:
        h.join(5)

    assert max_en_vuelo <= 4
    assert resultados.count(200) == 4
    assert resultados.count(503) == 2


def test_titulo_y_detalle_en_ingles(cliente, entorno, monkeypatch):
    monkeypatch.setattr(app_llm, "get_llm",
                        lambda **kw: _FakeLLM(_RESPUESTA_CALIDAD, kw.get("recorder")))
    r = _pedir(cliente, ip="60.0.0.1", idioma="en")
    assert r.status_code == 200
    reglas = {reg["clave"]: reg for reg in r.json()["reglas"]}
    assert reglas["rentables"]["titulo"] == "High return on equity"
    assert "ROE" in reglas["rentables"]["detalle"]


def test_sin_sesion_bd_en_ruta_portada_idea():
    from app.db import get_db
    from app.liga.db import db_anon, db_sistema, db_usuario

    ruta = next(
        r for r in rutas_aprender.router.routes
        if getattr(r, "path", "").endswith("/portada/idea")
    )
    deps = {d.call for d in ruta.dependant.dependencies}
    assert not deps & {db_anon, db_usuario, db_sistema, get_db}
    assert comun.RESERVA_PORTADA_USD > Decimal("0.01")


def test_max_tokens_enviado_en_llamada_portada(cliente, entorno, monkeypatch):
    captura = {}

    def crear_llm(**kw):
        captura.update(kw)
        return _FakeLLM(_RESPUESTA_CALIDAD, kw.get("recorder"))

    monkeypatch.setattr(app_llm, "get_llm", crear_llm)
    assert _pedir(cliente, ip="70.0.0.1").status_code == 200
    assert captura.get("max_tokens") == comun.MAX_TOKENS_SALIDA_PORTADA
    assert captura.get("stage") == "liga_portada"
