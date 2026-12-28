"""La hoja de empresa de Seguimiento: sin red ni Postgres (todo va parcheado)."""

from __future__ import annotations

from datetime import date, datetime, timedelta
from decimal import Decimal

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from app import precios
from app.liga import hoja_empresa as hoja
from app.liga import rutas
from app.liga import rutas_seguimiento as rs
from app.liga.auth import Identidad, require_usuario
from app.liga.db import db_usuario
from app.liga.motor.calendario import dias_de_bolsa
from app.liga.motor.catalogo import EmpresaFoto
from app.liga.motor.seleccion import NotasJev

UID = "11111111-1111-1111-1111-111111111111"
AHORA = datetime(2026, 12, 18, 10, 0, tzinfo=rs.TZ_NUEVA_YORK)
ULTIMA_CERRADA = date(2026, 12, 17)


class _SistemaFalso:
    def close(self) -> None:
        pass

    def rollback(self) -> None:
        pass


class _Resp:
    def __init__(self, valor) -> None:  # noqa: ANN001
        self.valor = valor

    def one_or_none(self):  # noqa: ANN201
        return self.valor

    def scalar(self):  # noqa: ANN201
        return self.valor


class _ThreadFalso:
    """No arranca nada hasta que el test lo dice, para ver el estado en vuelo."""

    hilos: list[_ThreadFalso] = []

    def __init__(self, target=None, args=(), name=None, daemon=None) -> None:  # noqa: ANN001
        self.target, self.args = target, args
        _ThreadFalso.hilos.append(self)

    def start(self) -> None:
        pass

    def ejecutar(self) -> None:
        self.target(*self.args)


def _ko(**cambios) -> EmpresaFoto:
    datos = dict(ticker="KO", nombre="The Coca-Cola Company", sector="Beverages",
                 market_cap_usd=412_900_000_000.0, per=28.4, dividend_yield_pct=2.2,
                 crecimiento_ventas=0.074, margen_operativo=0.298, roe=0.406,
                 deuda_pn_pct=107.0, liquidez_corriente=1.38, payout_pct=62.0, beta=0.27,
                 pb=11.0, ev_ebitda=23.4, peg=3.19, margen_neto=0.287, per_futuro=27.1,
                 crecimiento_beneficio_pct=8.9, margen_bruto_pct=61.1)
    return EmpresaFoto(**{**datos, **cambios})


def _cruda(**cambios) -> dict:
    datos = {"name": "The Coca-Cola Company", "sector": "Beverages", "price": 95.94,
             "low_52w": 67.27, "high_52w": 100.56, "pe_trailing": 28.4, "pe_forward": 99.0,
             "metricas": {"trailingEps": 3.38, "freeCashflow": 9_840_000_000.0}}
    return {**datos, **cambios}


def _sector_sintetico() -> list[EmpresaFoto]:
    # 20 más con PER 10..29: la mediana de las 21 (con KO en 28,4) es 20.
    return [_ko()] + [EmpresaFoto(ticker=f"T{i:02d}", sector="Beverages", per=float(10 + i),
                                  dividend_yield_pct=2.0, market_cap_usd=3_000_000_000.0)
                      for i in range(20)]


def _cierres_ko() -> list[precios.Cierre]:
    dias = dias_de_bolsa(date(2021, 12, 17), ULTIMA_CERRADA)
    valores = [90.0] * (len(dias) - 50) + [110.0] * 50
    valores[-60] = 80.0
    return [precios.Cierre(dia=d, cierre=v) for d, v in zip(dias, valores, strict=True)]


@pytest.fixture
def entorno(monkeypatch):  # noqa: ANN001
    estado = {"cierres": {"KO": _cierres_ko()}, "empresas": _sector_sintetico(),
              "cruda": _cruda(), "llamadas_foto": 0, "descargas": 0}
    monkeypatch.setattr(rs, "_ahora_ny", lambda: AHORA)
    monkeypatch.setattr(rs, "_es_ticker_valido",
                        lambda db, t: str(t).upper() in {"KO", "SPY"}
                        or str(t).startswith("T"))
    monkeypatch.setattr(hoja, "fabrica_sistema", _SistemaFalso)
    monkeypatch.setattr(hoja, "_foto_actual", lambda: (7, date(2026, 12, 15)))
    monkeypatch.setattr(hoja, "_dia_foto",
                        lambda fid: date(2026, 12, 15) if fid == 7 else date(2026, 12, 16),
                        raising=False)

    def empresas_de_foto(foto_id: int) -> list[EmpresaFoto]:
        estado["llamadas_foto"] += 1
        if foto_id == 8 and estado.get("fallar_foto8"):
            raise RuntimeError("foto 8 rota")
        return estado["empresas"]

    monkeypatch.setattr(hoja, "_empresas_de_foto", empresas_de_foto)
    monkeypatch.setattr(hoja, "_fila_cruda", lambda t, f: estado["cruda"])
    monkeypatch.setattr(hoja, "_cierres", lambda t: estado["cierres"].get(t, []))
    monkeypatch.setattr(hoja, "_escaneo_en_juego", lambda: (11, date(2026, 12, 1)))
    monkeypatch.setattr(hoja.estrategias, "notas_de_empresa",
                        lambda s, t: NotasJev(Decimal("5.22"), Decimal("2.07"),
                                              Decimal("7.56"), Decimal("4.23")))
    monkeypatch.setattr(hoja, "_HISTORIA_DESCARGA_FONDO", True)
    import threading

    monkeypatch.setattr(hoja, "_semaforo_historia", threading.BoundedSemaphore(2))
    monkeypatch.setattr(hoja, "_Thread", _ThreadFalso)
    hoja._cache_foto = None
    hoja._historia_en_vuelo.clear()
    hoja._foto_en_curso = None
    hoja._foto_reintentar_tras = None
    for nombre in ("_historia_5a_pedidas", "_historia_intento_en", "_historia_fallo_hasta"):
        getattr(hoja, nombre, {}).clear()
    hoja._descargas_nuevas_dia = (None, 0)
    _ThreadFalso.hilos.clear()
    yield estado
    hoja._cache_foto = None
    hoja._historia_en_vuelo.clear()
    hoja._foto_en_curso = None
    hoja._foto_reintentar_tras = None
    for nombre in ("_historia_5a_pedidas", "_historia_intento_en", "_historia_fallo_hasta"):
        getattr(hoja, nombre, {}).clear()
    hoja._descargas_nuevas_dia = (None, 0)


@pytest.fixture
def cliente(entorno):  # noqa: ANN001
    app = FastAPI()
    app.include_router(rutas.router)
    app.dependency_overrides[require_usuario] = lambda: Identidad(UID, "aal1", {})
    app.dependency_overrides[db_usuario] = lambda: _SistemaFalso()
    with TestClient(app) as c:
        yield c, entorno


def test_caso_completo_tipo_ko(cliente) -> None:  # noqa: ANN001
    c, _ = cliente
    r = c.get("/liga/yo/seguimiento/empresas/KO")
    assert r.status_code == 200
    cuerpo = r.json()
    assert cuerpo["ticker"] == "KO"
    assert cuerpo["nombre"] == "The Coca-Cola Company"
    assert cuerpo["corto"] == "Coca-Cola"
    assert cuerpo["sector"] == "Beverages"
    assert cuerpo["historia"] == "lista"
    assert cuerpo["precio"] == "110"
    assert cuerpo["precio_dia"] == str(ULTIMA_CERRADA)
    assert cuerpo["fundamentales_dia"] == "2026-12-15"
    assert len(cuerpo["serie"]) > 400
    assert cuerpo["serie"][-1] == {"dia": str(ULTIMA_CERRADA), "cierre": "110"}
    assert cuerpo["rango"]["minimo"] == "80"
    assert cuerpo["rango"]["maximo"] == "110"
    assert float(cuerpo["rango"]["posicion_pct"]) == pytest.approx(100.0)
    assert cuerpo["medias"]["media_50"] == "110"
    assert float(cuerpo["medias"]["dif_50_pct"]) == pytest.approx(0.0)
    assert float(cuerpo["medias"]["media_200"]) == pytest.approx(94.95)
    assert float(cuerpo["medias"]["dif_200_pct"]) == pytest.approx(
        (110 / 94.95 - 1) * 100, abs=0.01)
    assert cuerpo["notas"] == {"negocio": 58, "precio": 23, "deuda": 84, "pronto": 47,
                               "dia": "2026-12-01"}
    m = cuerpo["metricas"]
    assert float(m["per"]["valor"]) == pytest.approx(28.4)
    assert float(m["per"]["sector"]) == pytest.approx(20.0)
    assert float(m["per_previsto"]["valor"]) == pytest.approx(27.1)
    assert float(m["valor_contable"]["valor"]) == pytest.approx(11.0)
    assert float(m["margen_neto"]["valor"]) == pytest.approx(28.7)
    assert float(m["roe"]["valor"]) == pytest.approx(40.6)
    assert float(m["crecimiento_ventas"]["valor"]) == pytest.approx(7.4)
    assert float(m["deuda_capital"]["valor"]) == pytest.approx(107.0)
    assert float(m["liquidez"]["valor"]) == pytest.approx(1.38)
    assert float(m["dividendo"]["valor"]) == pytest.approx(2.2)
    assert float(m["dividendo"]["sector"]) == pytest.approx(2.0)
    assert float(m["reparto"]["valor"]) == pytest.approx(62.0)
    assert float(m["beta"]["valor"]) == pytest.approx(0.27)
    assert float(m["capitalizacion"]["valor"]) == pytest.approx(412_900_000_000.0)
    assert float(m["margen_bruto"]["valor"]) == pytest.approx(61.1)
    assert float(m["margen_operativo"]["valor"]) == pytest.approx(29.8)
    assert float(m["crecimiento_beneficios"]["valor"]) == pytest.approx(8.9)
    assert float(m["caja_libre"]["valor"]) == pytest.approx(9_840_000_000.0)
    assert m["caja_libre"]["sector"] is None
    assert float(m["peg"]["valor"]) == pytest.approx(3.19)
    assert float(m["ev_ebitda"]["valor"]) == pytest.approx(23.4)
    assert float(m["beneficio_accion"]["valor"]) == pytest.approx(3.38)
    assert m["beneficio_accion"]["sector"] is None


def test_medianas_se_calculan_una_sola_vez_por_foto(cliente) -> None:  # noqa: ANN001
    c, estado = cliente
    assert c.get("/liga/yo/seguimiento/empresas/KO").status_code == 200
    assert c.get("/liga/yo/seguimiento/empresas/KO").status_code == 200
    assert estado["llamadas_foto"] == 1


def test_sector_con_pocas_empresas_sin_mediana(cliente) -> None:  # noqa: ANN001
    c, estado = cliente
    estado["empresas"] = [_ko()] + [EmpresaFoto(ticker=f"T{i:02d}", sector="Beverages")
                                     for i in range(4)]
    hoja._cache_foto = None
    cuerpo = c.get("/liga/yo/seguimiento/empresas/KO").json()
    assert cuerpo["metricas"]["per"]["sector"] is None


def test_con_perdidas_y_sin_dividendo(cliente) -> None:  # noqa: ANN001
    c, estado = cliente
    estado["empresas"] = [_ko(per=15.0, dividend_yield_pct=0.0, payout_pct=0.0)] \
        + estado["empresas"][1:]
    estado["cruda"] = _cruda(metricas={"trailingEps": -1.2, "freeCashflow": -5.0})
    hoja._cache_foto = None
    cuerpo = c.get("/liga/yo/seguimiento/empresas/KO").json()
    m = cuerpo["metricas"]
    assert m["per"]["valor"] is None
    assert m["per_previsto"]["valor"] is None
    assert m["peg"]["valor"] is None
    assert float(m["beneficio_accion"]["valor"]) == pytest.approx(-1.2)
    assert m["dividendo"]["valor"] is None
    assert m["reparto"]["valor"] is None


def test_historia_corta_sin_medias(cliente) -> None:  # noqa: ANN001
    c, estado = cliente
    dias = dias_de_bolsa(ULTIMA_CERRADA - timedelta(days=20), ULTIMA_CERRADA)
    estado["cierres"]["KO"] = [precios.Cierre(dia=d, cierre=100.0 + i)
                                for i, d in enumerate(dias)]
    cuerpo = c.get("/liga/yo/seguimiento/empresas/KO").json()
    assert cuerpo["medias"] == {"media_50": None, "dif_50_pct": None,
                                "media_200": None, "dif_200_pct": None}
    assert cuerpo["rango"]["minimo"] == "100"
    assert float(cuerpo["rango"]["posicion_pct"]) == pytest.approx(100.0)


def test_split_dentro_del_periodo_se_ajusta(cliente) -> None:  # noqa: ANN001
    c, estado = cliente
    d1, d2, d3 = (ULTIMA_CERRADA - timedelta(days=2), ULTIMA_CERRADA - timedelta(days=1),
                  ULTIMA_CERRADA)
    estado["cierres"]["KO"] = [
        precios.Cierre(dia=d1, cierre=200.0),
        precios.Cierre(dia=d2, cierre=210.0),
        precios.Cierre(dia=d3, cierre=105.0, split=2.0),
    ]
    cuerpo = c.get("/liga/yo/seguimiento/empresas/KO").json()
    assert [p["cierre"] for p in cuerpo["serie"]] == ["100", "105", "105"]


def _descarga_falsa(monkeypatch, estado, resultado) -> None:  # noqa: ANN001
    def descargar(tickers, desde):  # noqa: ANN001, ANN202
        estado["descargas"] += 1
        estado["desde_pedido"] = desde
        return resultado

    def guardar(db, ticker, cierres, fuente="yfinance") -> int:  # noqa: ANN001, ANN202
        estado["guardados"] = list(cierres)
        por_dia = {c.dia: c for c in estado["cierres"].get(ticker, [])}
        por_dia.update({c.dia: c for c in cierres})
        estado["cierres"][ticker] = [por_dia[d] for d in sorted(por_dia)]
        return len(list(cierres))

    monkeypatch.setattr(hoja.precios, "descargar", descargar)
    monkeypatch.setattr(hoja.precios, "guardar", guardar)
    monkeypatch.setattr(hoja, "_Thread", _ThreadFalso)


def test_sin_historia_cargando_y_luego_lista(cliente, monkeypatch) -> None:  # noqa: ANN001
    c, estado = cliente
    estado["cierres"] = {}
    _descarga_falsa(monkeypatch, estado, {"KO": _cierres_ko()})
    primero = c.get("/liga/yo/seguimiento/empresas/KO").json()
    assert primero["historia"] == "cargando"
    assert primero["serie"] == []
    assert primero["precio"] == "95.94"
    assert primero["precio_dia"] == "2026-12-15"
    _ThreadFalso.hilos[-1].ejecutar()
    segundo = c.get("/liga/yo/seguimiento/empresas/KO").json()
    assert segundo["historia"] == "lista"
    assert len(segundo["serie"]) > 400
    assert estado["desde_pedido"] == date(2021, 12, 18)
    assert estado["descargas"] == 1


def test_descarga_fallida_no_se_repite(cliente, monkeypatch) -> None:  # noqa: ANN001
    c, estado = cliente
    estado["cierres"] = {}
    _descarga_falsa(monkeypatch, estado, {})
    assert c.get("/liga/yo/seguimiento/empresas/KO").json()["historia"] == "cargando"
    _ThreadFalso.hilos[-1].ejecutar()
    assert c.get("/liga/yo/seguimiento/empresas/KO").json()["historia"] == "no_disponible"
    assert c.get("/liga/yo/seguimiento/empresas/KO").json()["historia"] == "no_disponible"
    assert estado["descargas"] == 1


def test_una_sola_descarga_por_ticker(entorno, monkeypatch) -> None:  # noqa: ANN001, ARG001
    monkeypatch.setattr(hoja, "_Thread", _ThreadFalso)
    _ThreadFalso.hilos.clear()
    hoja._lanzar_historia("KO", ULTIMA_CERRADA, True)
    hoja._lanzar_historia("KO", ULTIMA_CERRADA, True)
    assert len(_ThreadFalso.hilos) == 1


def test_sin_notas_en_el_escaneo(cliente, monkeypatch) -> None:  # noqa: ANN001
    c, _ = cliente
    monkeypatch.setattr(hoja.estrategias, "notas_de_empresa", lambda s, t: None)
    assert c.get("/liga/yo/seguimiento/empresas/KO").json()["notas"] is None


def test_escaneo_en_juego_no_mira_programadas(monkeypatch) -> None:  # noqa: ANN001
    consultas: list[str] = []

    class _RespFin(_Resp):
        def scalar(self):  # noqa: ANN201
            return datetime(2026, 12, 1, 21, 0, tzinfo=rs.TZ_NUEVA_YORK)

    class _Db:
        def execute(self, sql, params=None):  # noqa: ANN001, ANN201
            texto = " ".join(str(sql).split()).lower()
            consultas.append(texto)
            if "from liga.jornadas" in texto:
                scan = 9 if "programada" in texto else 7
                return _Resp(type("F", (), {"scan_run_id": scan})())
            if "from scan_runs" in texto:
                return _Resp(type("F", (), {"foto_id": 3, "scan_at": None})())
            if "select fin from foto" in texto:
                return _RespFin(None)
            raise AssertionError(texto)

        def close(self) -> None:
            pass

    monkeypatch.setattr(hoja, "fabrica_sistema", _Db)
    assert hoja._escaneo_en_juego() == (7, date(2026, 12, 1))
    assert any("estado = 'formada'" in q for q in consultas)
    assert all("programada" not in q for q in consultas)


def test_ticker_desconocido_404(cliente) -> None:  # noqa: ANN001
    c, _ = cliente
    assert c.get("/liga/yo/seguimiento/empresas/ZZZZ").status_code == 404


def test_sin_sesion_401() -> None:
    app = FastAPI()
    app.include_router(rutas.router)
    with TestClient(app) as c:
        assert c.get("/liga/yo/seguimiento/empresas/KO").status_code == 401


def test_capitalizacion_grande_no_es_absurda(cliente) -> None:  # noqa: ANN001
    c, estado = cliente
    estado["empresas"] = [_ko(market_cap_usd=3_180_000_000_000.0, per=1e9,
                              margen_neto=2000.0)] + estado["empresas"][1:]
    estado["cruda"] = _cruda(metricas={"trailingEps": 6.5, "freeCashflow": 7.21e13})
    hoja._cache_foto = None
    m = c.get("/liga/yo/seguimiento/empresas/KO").json()["metricas"]
    assert float(m["capitalizacion"]["valor"]) == pytest.approx(3.18e12)
    assert float(m["caja_libre"]["valor"]) == pytest.approx(7.21e13)
    assert m["per"]["valor"] is None
    assert m["margen_neto"]["valor"] is None


def test_historia_corta_fresca_descarga_y_queda_lista(cliente, monkeypatch) -> None:  # noqa: ANN001
    c, estado = cliente
    dias = dias_de_bolsa(ULTIMA_CERRADA - timedelta(days=90), ULTIMA_CERRADA)
    cortos = [precios.Cierre(dia=d, cierre=95.0) for d in dias]
    estado["cierres"]["KO"] = cortos
    _descarga_falsa(monkeypatch, estado, {"KO": _cierres_ko()})
    primero = c.get("/liga/yo/seguimiento/empresas/KO").json()
    assert primero["historia"] == "cargando"
    assert len(primero["serie"]) == len(cortos)
    _ThreadFalso.hilos[-1].ejecutar()
    segundo = c.get("/liga/yo/seguimiento/empresas/KO").json()
    assert segundo["historia"] == "lista"
    assert len(segundo["serie"]) > 400
    assert estado["descargas"] == 1


def test_salida_a_bolsa_reciente_termina_lista(cliente, monkeypatch) -> None:  # noqa: ANN001
    c, estado = cliente
    dias = dias_de_bolsa(ULTIMA_CERRADA - timedelta(days=60), ULTIMA_CERRADA)
    cortos = [precios.Cierre(dia=d, cierre=20.0) for d in dias]
    estado["cierres"]["KO"] = cortos
    _descarga_falsa(monkeypatch, estado, {"KO": list(cortos)})
    assert c.get("/liga/yo/seguimiento/empresas/KO").json()["historia"] == "cargando"
    _ThreadFalso.hilos[-1].ejecutar()
    assert c.get("/liga/yo/seguimiento/empresas/KO").json()["historia"] == "lista"
    assert c.get("/liga/yo/seguimiento/empresas/KO").json()["historia"] == "lista"
    assert estado["descargas"] == 1
    # Pasada la sesion: ya se pidieron los 5 anos una vez; solo faltan los dias desde el
    # ultimo cierre guardado, y eso una sola vez por sesion cerrada.
    monkeypatch.setattr(rs, "_ahora_ny",
                        lambda: datetime(2026, 12, 21, 10, 0, tzinfo=rs.TZ_NUEVA_YORK))
    assert c.get("/liga/yo/seguimiento/empresas/KO").json()["historia"] == "cargando"
    _ThreadFalso.hilos[-1].ejecutar()
    assert estado["desde_pedido"] == ULTIMA_CERRADA - timedelta(days=45)
    assert c.get("/liga/yo/seguimiento/empresas/KO").json()["historia"] == "lista"
    assert c.get("/liga/yo/seguimiento/empresas/KO").json()["historia"] == "lista"
    assert estado["descargas"] == 2


def test_descarga_ok_pero_vieja_queda_lista(cliente, monkeypatch) -> None:  # noqa: ANN001
    c, estado = cliente
    dias = dias_de_bolsa(date(2021, 12, 17), ULTIMA_CERRADA - timedelta(days=14))
    viejos = [precios.Cierre(dia=d, cierre=90.0) for d in dias]
    estado["cierres"]["KO"] = viejos
    _descarga_falsa(monkeypatch, estado, {"KO": list(viejos)})
    assert c.get("/liga/yo/seguimiento/empresas/KO").json()["historia"] == "cargando"
    _ThreadFalso.hilos[-1].ejecutar()
    assert c.get("/liga/yo/seguimiento/empresas/KO").json()["historia"] == "lista"
    assert c.get("/liga/yo/seguimiento/empresas/KO").json()["historia"] == "lista"
    assert estado["descargas"] == 1


def test_precio_de_la_foto_sin_cierres(cliente, monkeypatch) -> None:  # noqa: ANN001
    c, estado = cliente
    estado["cierres"] = {}
    monkeypatch.setattr(hoja, "_HISTORIA_DESCARGA_FONDO", False)
    cuerpo = c.get("/liga/yo/seguimiento/empresas/KO").json()
    assert cuerpo["precio"] == "95.94"
    assert cuerpo["precio_dia"] == "2026-12-15"
    assert cuerpo["historia"] == "cargando"


def test_semaforo_lleno_no_lanza_y_la_siguiente_peticion_si(cliente, monkeypatch) -> None:  # noqa: ANN001
    c, estado = cliente
    estado["cierres"] = {}
    _descarga_falsa(monkeypatch, estado, {"KO": _cierres_ko()})
    assert hoja._semaforo_historia.acquire(blocking=False)
    assert hoja._semaforo_historia.acquire(blocking=False)
    try:
        cuerpo = c.get("/liga/yo/seguimiento/empresas/KO").json()
        hilos_lleno = len(_ThreadFalso.hilos)
    finally:
        hoja._semaforo_historia.release()
        hoja._semaforo_historia.release()
    assert cuerpo["historia"] == "cargando"
    assert hilos_lleno == 0
    cuerpo = c.get("/liga/yo/seguimiento/empresas/KO").json()
    assert cuerpo["historia"] == "cargando"
    assert len(_ThreadFalso.hilos) == 1


def test_medianas_solo_cuentan_capitalizacion_desde_2000m(cliente) -> None:  # noqa: ANN001
    c, estado = cliente
    micro = _ko(market_cap_usd=500_000_000.0)
    grandes = [EmpresaFoto(ticker=f"G{i:02d}", sector="Beverages",
                           market_cap_usd=5_000_000_000.0, margen_neto=(i + 1) / 100)
               for i in range(20)]
    estado["empresas"] = [micro, *grandes]
    hoja._cache_foto = None
    m = c.get("/liga/yo/seguimiento/empresas/KO").json()["metricas"]
    # Las 20 grandes tienen margen neto del 1 % al 20 %: mediana 10,5 %. KO (micro) usa esa
    # mediana como referencia pero no entra en ella.
    assert float(m["margen_neto"]["sector"]) == pytest.approx(10.5)
    assert float(m["margen_neto"]["valor"]) == pytest.approx(28.7)


def test_medianas_nulas_si_no_hay_20_desde_2000m(cliente) -> None:  # noqa: ANN001
    c, estado = cliente
    estado["empresas"] = [_ko()] + [
        EmpresaFoto(ticker=f"T{i:02d}", sector="Beverages", per=10.0,
                    market_cap_usd=3_000_000_000.0) for i in range(18)] + [
        EmpresaFoto(ticker=f"M{i:02d}", sector="Beverages", per=10.0,
                    market_cap_usd=100_000_000.0) for i in range(6)]
    hoja._cache_foto = None
    m = c.get("/liga/yo/seguimiento/empresas/KO").json()["metricas"]
    assert m["per"]["sector"] is None


def test_margenes_a_cero_sin_dato_no_cuentan(cliente) -> None:  # noqa: ANN001
    c, estado = cliente
    sin_dato = EmpresaFoto(ticker="KO", sector="Beverages", nombre="KO",
                           market_cap_usd=400_000_000_000.0, margen_bruto_pct=0.0,
                           margen_operativo=0.0, margen_neto=0.0)
    diez = [EmpresaFoto(ticker=f"D{i:02d}", sector="Beverages",
                        market_cap_usd=5_000_000_000.0, margen_bruto_pct=50.0,
                        margen_operativo=0.2, margen_neto=0.10) for i in range(10)]
    veinte = [EmpresaFoto(ticker=f"V{i:02d}", sector="Beverages",
                          market_cap_usd=5_000_000_000.0, margen_bruto_pct=60.0,
                          margen_operativo=0.3, margen_neto=0.20) for i in range(9)]
    estado["empresas"] = [sin_dato, *diez, *veinte]
    hoja._cache_foto = None
    m = c.get("/liga/yo/seguimiento/empresas/KO").json()["metricas"]
    assert m["margen_bruto"]["valor"] is None
    assert m["margen_operativo"]["valor"] is None
    assert m["margen_neto"]["valor"] is None
    # La empresa sin dato no entra en la mediana: 19 valores (10 al 10 % y 9 al 20 %).
    assert float(m["margen_neto"]["sector"]) == pytest.approx(10.0)


def test_escaneo_busca_la_ultima_cerrada_con_scan(monkeypatch) -> None:  # noqa: ANN001
    filas = {"formada": [],
             "cerrada": [type("F", (), {"scan_run_id": None})(),
                         type("F", (), {"scan_run_id": 9})()]}

    class _RespFin(_Resp):
        def scalar(self):  # noqa: ANN201
            return datetime(2026, 12, 1, 21, 0, tzinfo=rs.TZ_NUEVA_YORK)

    class _Db:
        def execute(self, sql, params=None):  # noqa: ANN001, ANN201
            texto = " ".join(str(sql).split()).lower()
            if "from liga.jornadas" in texto:
                estado_jornada = "formada" if "'formada'" in texto else "cerrada"
                candidatas = filas[estado_jornada]
                if "scan_run_id is not null" in texto:
                    candidatas = [f for f in candidatas if f.scan_run_id is not None]
                return _Resp(candidatas[0] if candidatas else None)
            if "from scan_runs" in texto:
                return _Resp(type("F", (), {"foto_id": 3, "scan_at": None})())
            if "select fin from foto" in texto:
                return _RespFin(None)
            raise AssertionError(texto)

        def close(self) -> None:
            pass

    monkeypatch.setattr(hoja, "fabrica_sistema", _Db)
    assert hoja._escaneo_en_juego() == (9, date(2026, 12, 1))


def test_ultima_sesion_cerrada(monkeypatch) -> None:  # noqa: ANN001
    monkeypatch.setattr(rs, "_ahora_ny", lambda: AHORA)
    assert hoja._ultima_sesion_cerrada() == date(2026, 12, 17)
    monkeypatch.setattr(rs, "_ahora_ny",
                        lambda: datetime(2026, 12, 18, 17, 0, tzinfo=rs.TZ_NUEVA_YORK))
    assert hoja._ultima_sesion_cerrada() == date(2026, 12, 18)


def test_descarga_no_guarda_intradia_ni_sobreescribe(cliente, monkeypatch) -> None:  # noqa: ANN001
    c, estado = cliente
    antes = ULTIMA_CERRADA - timedelta(days=1)
    estado["cierres"]["KO"] = [precios.Cierre(dia=antes, cierre=90.0)]
    hoy = date(2026, 12, 18)
    _descarga_falsa(monkeypatch, estado, {"KO": [
        precios.Cierre(dia=antes, cierre=999.0),
        precios.Cierre(dia=ULTIMA_CERRADA, cierre=91.0),
        precios.Cierre(dia=hoy, cierre=50.0),
    ]})
    assert c.get("/liga/yo/seguimiento/empresas/KO").json()["historia"] == "cargando"
    _ThreadFalso.hilos[-1].ejecutar()
    assert [cierre.dia for cierre in estado["guardados"]] == [ULTIMA_CERRADA]
    cuerpo = c.get("/liga/yo/seguimiento/empresas/KO").json()
    assert cuerpo["precio"] == "91"
    assert cuerpo["precio_dia"] == str(ULTIMA_CERRADA)


def test_split_en_dias_nuevos_ajusta_con_filas_viejas(cliente, monkeypatch) -> None:  # noqa: ANN001
    c, estado = cliente
    d_menos2 = ULTIMA_CERRADA - timedelta(days=2)
    d_menos1 = ULTIMA_CERRADA - timedelta(days=1)
    estado["cierres"]["KO"] = [precios.Cierre(dia=d_menos2, cierre=200.0),
                                precios.Cierre(dia=d_menos1, cierre=210.0)]
    _descarga_falsa(monkeypatch, estado, {"KO": [
        precios.Cierre(dia=d_menos1, cierre=999.0),
        precios.Cierre(dia=ULTIMA_CERRADA, cierre=105.0, split=2.0),
    ]})
    c.get("/liga/yo/seguimiento/empresas/KO")
    _ThreadFalso.hilos[-1].ejecutar()
    cuerpo = c.get("/liga/yo/seguimiento/empresas/KO").json()
    assert [p["cierre"] for p in cuerpo["serie"]] == ["100", "105", "105"]


def test_reinicio_permite_un_solo_intento_extra(cliente, monkeypatch) -> None:  # noqa: ANN001
    c, estado = cliente
    dias = dias_de_bolsa(ULTIMA_CERRADA - timedelta(days=60), ULTIMA_CERRADA)
    cortos = [precios.Cierre(dia=d, cierre=20.0) for d in dias]
    estado["cierres"]["KO"] = cortos
    _descarga_falsa(monkeypatch, estado, {"KO": list(cortos)})
    c.get("/liga/yo/seguimiento/empresas/KO")
    _ThreadFalso.hilos[-1].ejecutar()
    assert c.get("/liga/yo/seguimiento/empresas/KO").json()["historia"] == "lista"
    for nombre in ("_historia_5a_pedidas", "_historia_intento_en", "_historia_fallo_hasta"):
        getattr(hoja, nombre, {}).clear()
    assert c.get("/liga/yo/seguimiento/empresas/KO").json()["historia"] == "cargando"
    _ThreadFalso.hilos[-1].ejecutar()
    assert c.get("/liga/yo/seguimiento/empresas/KO").json()["historia"] == "lista"
    assert c.get("/liga/yo/seguimiento/empresas/KO").json()["historia"] == "lista"
    assert estado["descargas"] == 2


def test_fallo_de_fabrica_libera_el_semaforo(monkeypatch) -> None:  # noqa: ANN001
    def fabrica_rota():  # noqa: ANN202
        raise RuntimeError("sin sesiones")

    monkeypatch.setattr(hoja, "fabrica_sistema", fabrica_rota)
    semaforo = hoja._semaforo_historia
    assert semaforo.acquire(blocking=False)
    hoja._historia_en_vuelo.add("KO")
    hoja._descargar_historia("KO", ULTIMA_CERRADA, True)
    assert "KO" not in hoja._historia_en_vuelo
    assert semaforo.acquire(blocking=False)
    assert semaforo.acquire(blocking=False)
    semaforo.release()
    semaforo.release()


def test_semaforo_es_propio_no_el_de_los_splits() -> None:
    assert hoja._semaforo_historia is not rs._semaforo_splits


def test_semaforos_separados_de_los_splits(cliente, monkeypatch) -> None:  # noqa: ANN001
    c, estado = cliente
    estado["cierres"] = {}
    _descarga_falsa(monkeypatch, estado, {"KO": _cierres_ko()})
    assert rs._semaforo_splits.acquire(blocking=False)
    assert rs._semaforo_splits.acquire(blocking=False)
    try:
        cuerpo = c.get("/liga/yo/seguimiento/empresas/KO").json()
    finally:
        rs._semaforo_splits.release()
        rs._semaforo_splits.release()
    assert cuerpo["historia"] == "cargando"
    assert len(_ThreadFalso.hilos) == 1


def test_tope_de_empresas_nuevas_por_dia(cliente, monkeypatch) -> None:  # noqa: ANN001
    c, estado = cliente
    estado["cierres"] = {}
    monkeypatch.setattr(hoja, "_MAX_NUEVAS_DESCARGAS_DIA", 1)
    _descarga_falsa(monkeypatch, estado, {"KO": _cierres_ko(), "T01": _cierres_ko()})
    assert c.get("/liga/yo/seguimiento/empresas/KO").json()["historia"] == "cargando"
    _ThreadFalso.hilos[-1].ejecutar()
    assert c.get("/liga/yo/seguimiento/empresas/T01").json()["historia"] == "no_disponible"
    assert estado["descargas"] == 1


def test_foto_nueva_no_bloquea_si_hay_cache_vieja(cliente, monkeypatch) -> None:  # noqa: ANN001
    c, estado = cliente
    assert c.get("/liga/yo/seguimiento/empresas/KO").status_code == 200
    assert estado["llamadas_foto"] == 1
    estado["empresas"] = [_ko(nombre="Coca-Cola Co")] + estado["empresas"][1:]
    monkeypatch.setattr(hoja, "_foto_actual", lambda: (8, date(2026, 12, 16)))
    cuerpo = c.get("/liga/yo/seguimiento/empresas/KO").json()
    # Todo viene de la foto cacheada: nombre y dia son de la 7 mientras la 8 se prepara.
    assert cuerpo["nombre"] == "The Coca-Cola Company"
    assert cuerpo["fundamentales_dia"] == "2026-12-15"
    assert estado["llamadas_foto"] == 1
    _ThreadFalso.hilos[-1].ejecutar()
    cuerpo = c.get("/liga/yo/seguimiento/empresas/KO").json()
    assert cuerpo["nombre"] == "Coca-Cola Co"
    assert cuerpo["fundamentales_dia"] == "2026-12-16"
    assert estado["llamadas_foto"] == 2


def test_refresco_de_foto_fallido_espera_5_minutos(cliente, monkeypatch) -> None:  # noqa: ANN001
    c, estado = cliente
    assert c.get("/liga/yo/seguimiento/empresas/KO").status_code == 200
    estado["fallar_foto8"] = True
    monkeypatch.setattr(hoja, "_foto_actual", lambda: (8, date(2026, 12, 16)))
    c.get("/liga/yo/seguimiento/empresas/KO")
    _ThreadFalso.hilos[-1].ejecutar()
    hilos = len(_ThreadFalso.hilos)
    c.get("/liga/yo/seguimiento/empresas/KO")
    assert len(_ThreadFalso.hilos) == hilos
    monkeypatch.setattr(rs, "_ahora_ny",
                        lambda: datetime(2026, 12, 18, 10, 6, tzinfo=rs.TZ_NUEVA_YORK))
    c.get("/liga/yo/seguimiento/empresas/KO")
    assert len(_ThreadFalso.hilos) == hilos + 1


def test_refresco_viejo_no_pisa_cache_nueva(cliente) -> None:  # noqa: ANN001
    _, estado = cliente
    estado["empresas"] = [_ko(nombre="De la ocho")]
    hoja._cache_foto = (8, date(2026, 12, 16), {"KO": _ko(nombre="De la ocho")}, {})
    hoja._refrescar_foto(7)
    assert hoja._cache_foto[0] == 8
    assert hoja._cache_foto[2]["KO"].nombre == "De la ocho"


def test_rentable_sin_dividendo_enseña_el_per(cliente) -> None:  # noqa: ANN001
    c, estado = cliente
    estado["empresas"] = [_ko(dividend_yield_pct=0.0, payout_pct=0.0)] \
        + estado["empresas"][1:]
    hoja._cache_foto = None
    m = c.get("/liga/yo/seguimiento/empresas/KO").json()["metricas"]
    assert m["dividendo"]["valor"] is None
    assert m["reparto"]["valor"] is None
    assert float(m["per"]["valor"]) == pytest.approx(28.4)


def test_descarga_5a_fallida_reintenta_a_la_hora(cliente, monkeypatch) -> None:  # noqa: ANN001
    c, estado = cliente
    dias = dias_de_bolsa(ULTIMA_CERRADA - timedelta(days=90), ULTIMA_CERRADA)
    cortos = [precios.Cierre(dia=d, cierre=95.0) for d in dias]
    estado["cierres"]["KO"] = cortos
    resultados = [{}, {"KO": _cierres_ko()}]

    def descargar(tickers, desde):  # noqa: ANN001, ANN202
        estado["descargas"] += 1
        estado["desde_pedido"] = desde
        return resultados.pop(0)

    def guardar(db, ticker, cierres, fuente="yfinance") -> int:  # noqa: ANN001, ANN202
        por_dia = {cierre.dia: cierre for cierre in estado["cierres"].get(ticker, [])}
        por_dia.update({cierre.dia: cierre for cierre in cierres})
        estado["cierres"][ticker] = [por_dia[d] for d in sorted(por_dia)]
        return len(list(cierres))

    monkeypatch.setattr(hoja.precios, "descargar", descargar)
    monkeypatch.setattr(hoja.precios, "guardar", guardar)
    monkeypatch.setattr(hoja, "_Thread", _ThreadFalso)
    assert c.get("/liga/yo/seguimiento/empresas/KO").json()["historia"] == "cargando"
    _ThreadFalso.hilos[-1].ejecutar()
    # La serie guardada manda mientras tanto: lista, sin la marca de 5 anos pedida.
    assert c.get("/liga/yo/seguimiento/empresas/KO").json()["historia"] == "lista"
    monkeypatch.setattr(rs, "_ahora_ny",
                        lambda: datetime(2026, 12, 18, 11, 1, tzinfo=rs.TZ_NUEVA_YORK))
    assert c.get("/liga/yo/seguimiento/empresas/KO").json()["historia"] == "cargando"
    _ThreadFalso.hilos[-1].ejecutar()
    assert estado["desde_pedido"] == date(2021, 12, 18)
    assert c.get("/liga/yo/seguimiento/empresas/KO").json()["historia"] == "lista"
    assert estado["descargas"] == 2


def test_hueco_anterior_al_ultimo_se_rellena(cliente, monkeypatch) -> None:  # noqa: ANN001
    c, estado = cliente
    dias = dias_de_bolsa(ULTIMA_CERRADA - timedelta(days=30), ULTIMA_CERRADA - timedelta(days=1))
    hueco = dias[3]
    guardados = [precios.Cierre(dia=d, cierre=90.0) for d in dias if d != hueco]
    estado["cierres"]["KO"] = guardados
    hoja._historia_5a_pedidas.add("KO")
    _descarga_falsa(monkeypatch, estado, {"KO": [precios.Cierre(dia=hueco, cierre=91.0)]})
    c.get("/liga/yo/seguimiento/empresas/KO")
    _ThreadFalso.hilos[-1].ejecutar()
    assert estado["desde_pedido"] == dias[-1] - timedelta(days=45)
    cuerpo = c.get("/liga/yo/seguimiento/empresas/KO").json()
    assert str(hueco) in [p["dia"] for p in cuerpo["serie"]]


def test_split_en_un_dia_ya_guardado_solo_toca_el_split(cliente, monkeypatch) -> None:  # noqa: ANN001
    c, estado = cliente
    d_menos2 = ULTIMA_CERRADA - timedelta(days=2)
    d_menos1 = ULTIMA_CERRADA - timedelta(days=1)
    estado["cierres"]["KO"] = [precios.Cierre(dia=d_menos2, cierre=200.0),
                                precios.Cierre(dia=d_menos1, cierre=105.0)]
    aplicados: list = []

    def actualizar_splits(sistema, ticker, filas) -> None:  # noqa: ANN001
        aplicados.extend(filas)
        por_dia = {cierre.dia: cierre for cierre in estado["cierres"].get(ticker, [])}
        for dia, split in filas:
            viejo = por_dia[dia]
            por_dia[dia] = precios.Cierre(dia=dia, cierre=viejo.cierre,
                                          dividendo=viejo.dividendo, split=split)
        estado["cierres"][ticker] = [por_dia[d] for d in sorted(por_dia)]

    monkeypatch.setattr(hoja.precios, "corregir_splits", actualizar_splits)
    _descarga_falsa(monkeypatch, estado, {"KO": [
        precios.Cierre(dia=d_menos1, cierre=999.0, split=2.0),
    ]})
    c.get("/liga/yo/seguimiento/empresas/KO")
    _ThreadFalso.hilos[-1].ejecutar()
    assert aplicados == [(d_menos1, 2.0)]
    cuerpo = c.get("/liga/yo/seguimiento/empresas/KO").json()
    assert [p["cierre"] for p in cuerpo["serie"]] == ["100", "105"]


def test_historia_completa_dentro_de_10_dias_no_descarga(cliente, monkeypatch) -> None:  # noqa: ANN001
    c, estado = cliente
    dias = dias_de_bolsa(date(2021, 12, 23), ULTIMA_CERRADA)
    estado["cierres"]["KO"] = [precios.Cierre(dia=d, cierre=90.0) for d in dias]
    _descarga_falsa(monkeypatch, estado, {"KO": _cierres_ko()})
    assert c.get("/liga/yo/seguimiento/empresas/KO").json()["historia"] == "lista"
    assert estado["descargas"] == 0


def test_tope_cuenta_tambien_las_5a_de_una_con_cierres(cliente, monkeypatch) -> None:  # noqa: ANN001
    c, estado = cliente
    monkeypatch.setattr(hoja, "_MAX_NUEVAS_DESCARGAS_DIA", 1)
    dias = dias_de_bolsa(ULTIMA_CERRADA - timedelta(days=30), ULTIMA_CERRADA)
    estado["cierres"] = {"T01": [precios.Cierre(dia=d, cierre=10.0) for d in dias]}
    _descarga_falsa(monkeypatch, estado, {"KO": _cierres_ko(), "T01": _cierres_ko()})
    assert c.get("/liga/yo/seguimiento/empresas/KO").json()["historia"] == "cargando"
    _ThreadFalso.hilos[-1].ejecutar()
    assert c.get("/liga/yo/seguimiento/empresas/T01").json()["historia"] == "no_disponible"
    assert estado["descargas"] == 1


def test_fallo_al_arrancar_el_hilo_libera_el_semaforo(cliente, monkeypatch) -> None:  # noqa: ANN001
    class _ThreadRoto:
        def __init__(self, *args, **kwargs) -> None:  # noqa: ANN001
            raise RuntimeError("sin hilos")

    monkeypatch.setattr(hoja, "_Thread", _ThreadRoto)
    assert hoja._lanzar_historia("KO", ULTIMA_CERRADA, True) is False
    assert "KO" not in hoja._historia_en_vuelo
    assert hoja._semaforo_historia.acquire(blocking=False)
    assert hoja._semaforo_historia.acquire(blocking=False)
    hoja._semaforo_historia.release()
    hoja._semaforo_historia.release()


def test_rango_ignora_el_minimo_anterior_a_52_semanas() -> None:
    ajustados = [(date(2024, 1, 2), Decimal("10")), (date(2026, 12, 16), Decimal("90")),
                 (date(2026, 12, 17), Decimal("100"))]
    rango = hoja._rango(ajustados, None)
    assert rango.minimo == "90"
    assert rango.maximo == "100"


def test_ultima_sesion_cerrada_usa_el_cierre_real(monkeypatch) -> None:  # noqa: ANN001
    casos = [
        (datetime(2026, 11, 27, 14, 0, tzinfo=rs.TZ_NUEVA_YORK), date(2026, 11, 27)),
        (datetime(2026, 11, 27, 12, 59, tzinfo=rs.TZ_NUEVA_YORK), date(2026, 11, 25)),
        (datetime(2026, 12, 18, 15, 59, tzinfo=rs.TZ_NUEVA_YORK), date(2026, 12, 17)),
        (datetime(2026, 12, 18, 16, 0, tzinfo=rs.TZ_NUEVA_YORK), date(2026, 12, 18)),
    ]
    for ahora, esperada in casos:
        monkeypatch.setattr(rs, "_ahora_ny", lambda a=ahora: a)
        assert hoja._ultima_sesion_cerrada() == esperada


def test_descargar_historia_sin_sesion_durante_la_descarga(entorno, monkeypatch) -> None:  # noqa: ANN001
    eventos: list = []
    abiertos = [0]

    class _SesionHist:
        def execute(self, sql, params=None):  # noqa: ANN001, ANN202
            return _Resp([])

        def commit(self) -> None:
            pass

        def rollback(self) -> None:
            pass

        def close(self) -> None:
            abiertos[0] -= 1

    def fabrica():  # noqa: ANN202
        abiertos[0] += 1
        eventos.append(("abre", abiertos[0]))
        return _SesionHist()

    def descargar(tickers, desde):  # noqa: ANN001, ANN202
        eventos.append(("descarga", abiertos[0]))
        return {tickers[0]: [precios.Cierre(date(2026, 12, 18), 100.0)]}

    monkeypatch.setattr(hoja, "_cierres", lambda ticker: [])
    monkeypatch.setattr(hoja, "fabrica_sistema", fabrica)
    monkeypatch.setattr(hoja.precios, "descargar", descargar)
    monkeypatch.setattr(hoja.precios, "guardar",
                        lambda db, ticker, cierres: eventos.append(("guarda", abiertos[0])))
    hoja._descargar_historia("KO", date(2026, 12, 18))
    assert ("descarga", 0) in eventos
    assert ("guarda", 1) in eventos


def _serie_empresa(cliente, estado, monkeypatch, cierres, barras, vivo) -> dict:  # noqa: ANN001, ANN202
    estado["cierres"]["KO"] = cierres
    monkeypatch.setattr(rs.diario, "intradia", lambda tickers, sesion, ahora=None: barras)
    monkeypatch.setattr(rs, "_filas_vivas", lambda db, tickers: (vivo, "10:00"))
    c, _ = cliente
    r = c.get("/liga/yo/seguimiento/empresas/KO/serie?per=dia")
    assert r.status_code == 200, r.text
    return r.json()


def test_serie_empresa_dia(cliente, entorno, monkeypatch) -> None:  # noqa: ANN001
    datos = _serie_empresa(cliente, entorno, monkeypatch, [
        precios.Cierre(date(2026, 12, 16), 99), precios.Cierre(date(2026, 12, 17), 100)],
        {"KO": {"09:35": 101.0, "09:40": 103.0}},
        {"KO": {"precio": Decimal(104), "hoy_pct": Decimal(4), "dia": date(2026, 12, 18)}})
    assert datos["p"] == ["100", "101", "103", "104"]
    assert datos["t"] == ["09:30", "09:35", "09:40", "10:00"]
    assert datos["previo"] == "100"
    assert datos["sesion"] == "2026-12-18"
    assert datos["d"] == ["2026-12-18"] * 4


def test_serie_empresa_dia_split_de_hoy_en_el_previo(cliente, entorno, monkeypatch) -> None:  # noqa: ANN001
    datos = _serie_empresa(cliente, entorno, monkeypatch, [
        precios.Cierre(date(2026, 12, 17), 200)],
        {}, {"KO": {"precio": Decimal(100), "hoy_pct": Decimal(0),
                    "dia": date(2026, 12, 18), "split": Decimal(2)}})
    assert datos["previo"] == "100"
    assert datos["p"][0] == "100"


def test_serie_empresa_dia_sin_proveedor(cliente, entorno, monkeypatch) -> None:  # noqa: ANN001
    datos = _serie_empresa(cliente, entorno, monkeypatch, [
        precios.Cierre(date(2026, 12, 17), 100), precios.Cierre(date(2026, 12, 18), 103)],
        {}, {})
    assert datos["p"] == ["100", "103"]
    assert datos["t"] == ["09:30", "16:00"]


def test_serie_empresa_total_mensual_y_cache(cliente, entorno, monkeypatch) -> None:  # noqa: ANN001
    descargas = []
    # El proveedor ya da las barras en unidades de hoy (tras el split 2:1 del mes 12).
    mensuales = [precios.Cierre(date(2024 + i // 12, 1 + i % 12, 1),
                                25 + i if i < 12 else 62 + (i - 12),
                                split=2.0 if i == 12 else 1.0) for i in range(36)]

    def descargar_mensual(tickers):  # noqa: ANN001, ANN202
        descargas.append(list(tickers))
        return {"KO": mensuales}

    monkeypatch.setattr(hoja.precios, "descargar_mensual", descargar_mensual)
    monkeypatch.setattr(rs, "_filas_vivas", lambda db, tickers: (
        {"KO": {"precio": Decimal(80), "dia": date(2026, 12, 18)}}, "10:00"))
    hoja._cache_mensual.clear()
    c, _ = cliente
    r = c.get("/liga/yo/seguimiento/empresas/KO/serie?per=total")
    assert r.status_code == 200, r.text
    datos = r.json()
    assert len(datos["p"]) == 36
    assert datos["p"][0] == "25"
    assert datos["d"][0] == "2024-01-01"
    assert datos["t"] == []
    assert datos["previo"] is None
    assert datos["p"][-1] == "80"
    assert datos["d"][-1] == "2026-12-18"
    assert datos["sesion"] == "2026-12-18"
    r2 = c.get("/liga/yo/seguimiento/empresas/KO/serie?per=total")
    assert r2.status_code == 200
    assert descargas == [["KO"]]


def test_serie_empresa_total_sin_proveedor_usa_lo_guardado(
        cliente, entorno, monkeypatch) -> None:  # noqa: ANN001
    monkeypatch.setattr(hoja.precios, "descargar_mensual", lambda tickers: {})
    monkeypatch.setattr(rs, "_filas_vivas", lambda db, tickers: ({}, None))
    hoja._cache_mensual.clear()
    c, _ = cliente
    r = c.get("/liga/yo/seguimiento/empresas/KO/serie?per=total")
    assert r.status_code == 200, r.text
    datos = r.json()
    assert datos["d"][0].startswith("2021-12")
    assert datos["p"][-1] == "110"
    assert datos["previo"] is None
    assert datos["d"][-1] == datos["sesion"]
    assert datos["t"] == []


def test_serie_empresa_dia_nunca_vista_usa_el_vivo(cliente, entorno, monkeypatch) -> None:  # noqa: ANN001
    # Sin cierres guardados: el previo sale del precio vivo y su porcentaje de hoy.
    datos = _serie_empresa(cliente, entorno, monkeypatch, [],
                           {"KO": {"09:35": 101.0, "09:40": 103.0}},
                           {"KO": {"precio": Decimal(104), "hoy_pct": Decimal(4),
                                   "dia": date(2026, 12, 18)}})
    assert datos["previo"] == "100"
    assert datos["p"] == ["100", "101", "103", "104"]
    # Con la historia ya guardada, las mismas cifras.
    datos2 = _serie_empresa(cliente, entorno, monkeypatch, [
        precios.Cierre(date(2026, 12, 17), 100), precios.Cierre(date(2026, 12, 18), 103)],
        {"KO": {"09:35": 101.0, "09:40": 103.0}},
        {"KO": {"precio": Decimal(104), "hoy_pct": Decimal(4), "dia": date(2026, 12, 18)}})
    assert datos2["previo"] == datos["previo"]
    assert datos2["p"][0] == datos["p"][0]


def test_serie_empresa_dia_previo_nulo_no_se_cachea(
        cliente, entorno, monkeypatch) -> None:  # noqa: ANN001
    monkeypatch.setattr(hoja.precios, "descargar", lambda tickers, desde: {})
    datos = _serie_empresa(cliente, entorno, monkeypatch, [], {}, {})
    assert datos["previo"] is None
    assert datos["p"] == []
    datos2 = _serie_empresa(cliente, entorno, monkeypatch, [], {},
                            {"KO": {"precio": Decimal(104), "hoy_pct": Decimal(4),
                                    "dia": date(2026, 12, 18)}})
    assert datos2["previo"] == "100"


def test_serie_empresa_dia_antes_de_abrir_usa_la_barra_previa(
        cliente, entorno, monkeypatch) -> None:  # noqa: ANN001
    # A las 08:00 la sesion es la del 17: sin guardado ni vivo, la barra previa del proveedor.
    antes = datetime(2026, 12, 18, 8, 0, tzinfo=rs.TZ_NUEVA_YORK)
    monkeypatch.setattr(rs, "_ahora_ny", lambda: antes)
    monkeypatch.setattr(hoja.precios, "descargar", lambda tickers, desde: {
        "KO": [precios.Cierre(date(2026, 12, 15), 50), precios.Cierre(date(2026, 12, 16), 100),
               precios.Cierre(date(2026, 12, 17), 101)]})
    datos = _serie_empresa(cliente, entorno, monkeypatch, [], {}, {})
    assert datos["sesion"] == "2026-12-17"
    assert datos["previo"] == "100"
    assert datos["p"] == ["100", "101"]


def test_serie_empresa_ticker_invalido_404(cliente, monkeypatch) -> None:  # noqa: ANN001
    monkeypatch.setattr(rs, "_es_ticker_valido", lambda db, t: False)
    c, _ = cliente
    assert c.get("/liga/yo/seguimiento/empresas/KO/serie?per=dia").status_code == 404
    assert c.get("/liga/yo/seguimiento/empresas/KO/serie?per=total").status_code == 404



def test_serie_empresa_dia_tras_cierre_ultimo_punto_como_la_cartera(
        cliente, entorno, monkeypatch) -> None:  # noqa: ANN001
    """Ronda 7-8: a las 17:00 el último punto es el precio de la cartera (104 a las 16:00)."""
    monkeypatch.setattr(rs, "_ahora_ny", lambda: datetime(
        2026, 12, 18, 17, 0, tzinfo=rs.TZ_NUEVA_YORK))
    datos = _serie_empresa(cliente, entorno, monkeypatch, [
        precios.Cierre(date(2026, 12, 17), 100)],
        {"KO": {"09:35": 101.0, "15:55": 103.0}},
        {"KO": {"precio": Decimal(104), "hoy_pct": Decimal(4), "dia": date(2026, 12, 18)}})
    assert datos["p"][-1] == "104"
    assert datos["t"][-1] == "16:00"


def test_serie_empresa_dia_sin_barras_dos_puntos(cliente, entorno, monkeypatch) -> None:  # noqa: ANN001
    """Ronda 7-8: sin barras intradía tras el cierre quedan previo y último precio conocido."""
    monkeypatch.setattr(rs, "_ahora_ny", lambda: datetime(
        2026, 12, 18, 17, 0, tzinfo=rs.TZ_NUEVA_YORK))
    datos = _serie_empresa(cliente, entorno, monkeypatch, [
        precios.Cierre(date(2026, 12, 17), 100)], {},
        {"KO": {"precio": Decimal(104), "hoy_pct": Decimal(4), "dia": date(2026, 12, 18)}})
    assert datos["p"] == ["100", "104"]
    assert datos["t"] == ["09:30", "16:00"]


def test_serie_empresa_dia_antes_de_abrir_ultimo_punto_es_el_cierre(
        cliente, entorno, monkeypatch) -> None:  # noqa: ANN001
    """Ronda 7-8: antes de abrir, la sesión anterior termina en su cierre conocido (104)."""
    monkeypatch.setattr(rs, "_ahora_ny", lambda: datetime(
        2026, 12, 18, 8, 0, tzinfo=rs.TZ_NUEVA_YORK))
    datos = _serie_empresa(cliente, entorno, monkeypatch, [
        precios.Cierre(date(2026, 12, 16), 100), precios.Cierre(date(2026, 12, 17), 100)],
        {"KO": {"09:35": 101.0, "15:55": 103.0}},
        {"KO": {"precio": Decimal(104), "hoy_pct": Decimal(4), "dia": date(2026, 12, 17)}})
    assert datos["p"][-1] == "104"
    assert datos["t"][-1] == "16:00"


def test_serie_dia_sin_nada_guardado_dos_puntos_del_proveedor(
        cliente, entorno, monkeypatch) -> None:  # noqa: ANN001
    """Ronda 8-1: sin guardado ni vivo ni intradia, previo y cierre de sesion del proveedor."""
    monkeypatch.setattr(rs, "_ahora_ny", lambda: datetime(
        2026, 12, 18, 8, 0, tzinfo=rs.TZ_NUEVA_YORK))
    monkeypatch.setattr(hoja.precios, "descargar", lambda tickers, desde, hilos=None: {
        "KO": [precios.Cierre(date(2026, 12, 15), 50.0), precios.Cierre(date(2026, 12, 16), 100.0),
               precios.Cierre(date(2026, 12, 17), 101.0)]})
    datos = _serie_empresa(cliente, entorno, monkeypatch, [], {}, {})
    assert datos["sesion"] == "2026-12-17"
    assert datos["previo"] == "100"
    assert datos["t"] == ["09:30", "16:00"]
    assert datos["p"] == ["100", "101"]


def test_serie_dia_proveedor_caido_en_mercado_dos_puntos(
        cliente, entorno, monkeypatch) -> None:  # noqa: ANN001
    """Ronda 8-1: sin vivo ni proveedor en mercado, el ultimo punto es el previo conocido."""
    monkeypatch.setattr(rs, "_ahora_ny", lambda: datetime(
        2026, 12, 18, 11, 0, tzinfo=rs.TZ_NUEVA_YORK))
    monkeypatch.setattr(hoja.precios, "descargar", lambda tickers, desde, hilos=None: {})
    datos = _serie_empresa(cliente, entorno, monkeypatch, [
        precios.Cierre(date(2026, 12, 17), 100.0)], {}, {})
    assert datos["p"] == ["100", "100"]
    assert datos["t"] == ["09:30", "11:00"]


def test_serie_dia_fin_de_semana_sin_fila_de_sesion(cliente, entorno, monkeypatch) -> None:  # noqa: ANN001
    """Ronda 8-1: sabado con la sesion del viernes sin guardar: previo y su cierre del proveedor."""
    monkeypatch.setattr(rs, "_ahora_ny", lambda: datetime(
        2026, 12, 19, 10, 0, tzinfo=rs.TZ_NUEVA_YORK))
    monkeypatch.setattr(hoja.precios, "descargar", lambda tickers, desde, hilos=None: {
        "KO": [precios.Cierre(date(2026, 12, 17), 100.0),
               precios.Cierre(date(2026, 12, 18), 104.0)]})
    datos = _serie_empresa(cliente, entorno, monkeypatch, [
        precios.Cierre(date(2026, 12, 17), 100.0)], {}, {})
    assert datos["sesion"] == "2026-12-18"
    assert datos["p"] == ["100", "104"]


def test_serie_dia_un_solo_precio_conocido(cliente, entorno, monkeypatch) -> None:  # noqa: ANN001
    """Ronda 8-1: la unica excepcion a los dos puntos es haber conocido un solo precio."""
    monkeypatch.setattr(rs, "_ahora_ny", lambda: datetime(
        2026, 12, 18, 8, 0, tzinfo=rs.TZ_NUEVA_YORK))
    monkeypatch.setattr(hoja.precios, "descargar", lambda tickers, desde, hilos=None: {
        "KO": [precios.Cierre(date(2026, 12, 17), 101.0)]})
    datos = _serie_empresa(cliente, entorno, monkeypatch, [], {}, {})
    assert datos["previo"] is None
    assert datos["p"] == ["101"]
def test_historia_ya_cargada_no_cuenta_para_el_cupo(cliente, entorno, monkeypatch) -> None:  # noqa: ANN001
    """Ronda E: si la historia de 5 anos ya esta en BD (cargador global), el refresco de la
    ficha no es una descarga de 5 anos ni consume el cupo diario de 300."""
    c, estado = cliente
    lanzadas = []
    monkeypatch.setattr(hoja, "_lanzar_historia",
                        lambda ticker, esperada, cuenta_tope: lanzadas.append(cuenta_tope))
    estado["cierres"] = {"KO": [precios.Cierre(date(2021, 12, 20), 10.0),
                                precios.Cierre(date(2026, 12, 16), 100.0)]}
    datos = c.get("/liga/yo/seguimiento/empresas/KO").json()
    assert datos["historia"] == "cargando"
    assert lanzadas == [False]
