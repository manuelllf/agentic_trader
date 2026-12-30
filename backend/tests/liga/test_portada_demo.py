"""Demo de la portada: orden por tamaño, mapa en hexadecimal y rutas públicas."""

import threading
import time
from dataclasses import replace
from datetime import date
from decimal import Decimal

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.liga import portada_demo, rutas_aprender
from app.liga.db import db_anon
from app.liga.estrategias import Contexto
from app.liga.motor.catalogo import EmpresaFoto
from app.liga.motor.seleccion import NotasJev, seleccionar

_acumuladas_real = portada_demo._acumuladas


def _paga(ticker, cap, **extra):
    # Sectores variados (deterministas por ticker): la maqueta selecciona con el mismo
    # tope de 2 por sector que los estilos, así que un solo sector la dejaría en dos.
    sector = extra.pop("sector", None) or f"Sec{sum(ticker.encode()) % 6}"
    return EmpresaFoto(ticker, nombre=f"{ticker} Inc", sector=sector, precio=10,
                       market_cap_usd=cap, dividend_yield_pct=4, payout_pct=50,
                       deuda_total=0, caja_total=1, ebitda=1, **extra)


def _contexto():
    empresas = (
        _paga("C", 5e9), _paga("B", 300e9), EmpresaFoto("D", precio=10),
        _paga("A", 300e9), EmpresaFoto("S", market_cap_usd=9e12),
        EmpresaFoto("E", nombre="E", precio=10, market_cap_usd=1.5e9),
        EmpresaFoto("F", precio=10, market_cap_usd=-3),
    )
    notas = {e.ticker: NotasJev(9, 8, 7, 6) for e in empresas}
    return Contexto(7, 11, False, empresas, notas)


@pytest.fixture(autouse=True)
def _limpio(monkeypatch):
    portada_demo._cache.clear()
    monkeypatch.setattr(portada_demo.estrategias, "contexto_de_referencia", _contexto)
    monkeypatch.setattr(portada_demo, "_notas_del", lambda scan: "2026-11-01T00:00:00+00:00")
    monkeypatch.setattr(portada_demo, "_semana", lambda db: None)
    monkeypatch.setattr(portada_demo, "_acumuladas", lambda db: [])
    yield
    if portada_demo._hilo is not None:
        portada_demo._hilo.join(10)
    portada_demo._cache.clear()
    portada_demo._refrescando = False
    portada_demo._hilo = None


def _periodo(dia_base, dia_fin, rentabilidad, sp, jornada=1):
    return {"dia_base": dia_base, "dia_fin": dia_fin,
            "rentabilidad": Decimal(rentabilidad), "sp500": Decimal(sp),
            "temporada_id": 1, "jornada_id": jornada, "numero": jornada}


class _ResultadoFalso:
    def __init__(self, filas):
        self._filas = filas

    def mappings(self):
        return self

    def all(self):
        return list(self._filas)


class _DBFalsa:
    def __init__(self, filas):
        self._filas = filas
        self.consultas = []

    def execute(self, sql, params=None):
        self.consultas.append((str(sql), params))
        return _ResultadoFalso(self._filas)


def test_orden_por_capitalizacion_con_empate_por_ticker():
    ordenadas = portada_demo.ordenar(_contexto().empresas)
    assert [e.ticker for e in ordenadas] == ["A", "B", "C", "E", "D", "F"]


@pytest.mark.parametrize("pasan", [set(), {"A"}, {"A", "B", "C", "E"}, {"B", "E", "F"}])
def test_mapa_se_decodifica_como_el_frontend(pasan):
    ordenadas = portada_demo.ordenar(_contexto().empresas)
    mapa = portada_demo.codificar_mapa(ordenadas, pasan)
    assert len(mapa) == 2
    for i, e in enumerate(ordenadas):
        assert (int(mapa[i >> 2], 16) >> (3 - (i & 3))) & 1 == (e.ticker in pasan)


def test_mapa_exacto():
    ordenadas = portada_demo.ordenar(_contexto().empresas)
    assert portada_demo.codificar_mapa(ordenadas, {"A", "C", "F"}) == "a4"
    assert portada_demo.codificar_mapa(ordenadas[:1], {"A"}) == "8"


def test_portada_estilos_anillos_y_cinco():
    datos = portada_demo.portada(None, "es")
    assert (datos.foto_id, datos.total, datos.notas_del) == (
        7, 6, "2026-11-01T00:00:00+00:00")
    assert [(a.musd, a.rango) for a in datos.anillos] == [(100000, 2), (10000, 2), (1000, 4)]
    assert set(datos.estilos) == set(portada_demo.ESTILOS)
    div = datos.estilos["dividendo"]
    assert div.pasan == 3
    assert div.mapa == "e0"
    assert [c.ticker for c in div.cinco] == ["A", "B", "C"]
    assert div.elegidas == div.cinco
    assert [c.rango for c in div.cinco] == [0, 1, 2]
    assert div.cinco[0].nombre == "A Inc"
    assert div.cinco[0].nota == round(div.cinco[0].nota, 1) > 10
    assert [r.clave for r in div.reglas] == ["dividendo", "payout", "deuda", "tamano"]
    assert all(r.detalle for r in div.reglas)
    assert div.reglas[0].params["dividendo_pct"] == 3


def test_nota_de_los_cinco_va_de_0_a_100():
    datos = portada_demo.portada(None, "es")
    assert all(0 <= c.nota <= 100 for e in datos.estilos.values() for c in e.cinco)
    assert all(0 <= c.nota <= 100 for e in datos.estilos.values() for c in e.elegidas)


def test_elegidas_hasta_10_y_cinco_son_las_5_primeras(monkeypatch):
    empresas = tuple(_paga(f"E{i:02d}", (200 - i) * 1e9) for i in range(12))
    # Notas distintas para comprobar el orden del motor, no el de capitalización.
    notas = {e.ticker: NotasJev(9 - i * 0.5, 8, 7, 6) for i, e in enumerate(reversed(empresas))}
    ctx = Contexto(8, 12, False, empresas, notas)
    monkeypatch.setattr(portada_demo.estrategias, "contexto_de_referencia", lambda: ctx)

    datos = portada_demo.portada(None, "es")
    div = datos.estilos["dividendo"]
    assert div.pasan == 12
    assert len(div.elegidas) == 10
    assert len(div.cinco) == 5
    assert div.cinco == div.elegidas[:5]

    ordenadas = portada_demo.ordenar(empresas)
    # La maqueta selecciona con la receta del estilo tal cual (tope de 2 por sector).
    receta_5 = portada_demo.ESTILOS["dividendo"].receta()
    sel_10 = seleccionar(ordenadas, replace(receta_5, n_empresas=10), notas)
    sel_5 = seleccionar(ordenadas, receta_5, notas)
    assert [c.ticker for c in div.elegidas] == [e.ticker for e in sel_10.elegidas]
    assert [c.ticker for c in div.cinco] == [e.ticker for e in sel_5.elegidas]
    rango_esperado = {e.ticker: i for i, e in enumerate(ordenadas)}
    assert [c.rango for c in div.elegidas] == [rango_esperado[e.ticker] for e in sel_10.elegidas]


def test_elegidas_con_entre_5_y_10_empresas(monkeypatch):
    empresas = tuple(_paga(f"M{i}", (100 - i) * 1e9) for i in range(7))
    notas = {e.ticker: NotasJev(8, 8, 8, 8) for e in empresas}
    ctx = Contexto(9, 13, False, empresas, notas)
    monkeypatch.setattr(portada_demo.estrategias, "contexto_de_referencia", lambda: ctx)

    datos = portada_demo.portada(None, "es")
    div = datos.estilos["dividendo"]
    assert len(div.elegidas) == 7
    assert len(div.cinco) == 5
    assert div.cinco == div.elegidas[:5]


def test_idioma_desconocido_cae_a_es_y_se_cachea_por_idioma():
    es = portada_demo.portada(None, "fr")
    assert portada_demo.portada(None, "es") is es
    assert portada_demo.portada(None, "en") is not es
    assert len([k for k in portada_demo._cache if k[0] == "portada"]) == 2


def _semana_ref() -> portada_demo.SemanaDemo:
    return portada_demo.SemanaDemo(
        dia_inicio=date(2026, 12, 7), dia_fin=date(2026, 12, 11), sp=Decimal("1.2500"),
        casa=[portada_demo.CasaSemana(casa="alpha", rentabilidad=Decimal("2.5000"),
                                      dif_sp=Decimal("1.2500"))])


def test_cache_caduca_recalcula_en_la_peticion(monkeypatch):
    reloj = [0.0]
    monkeypatch.setattr(portada_demo.time, "monotonic", lambda: reloj[0])
    primera = portada_demo.portada(None, "es")
    assert primera.semana is None
    assert portada_demo.portada(None, "es") is primera
    semana = _semana_ref()
    monkeypatch.setattr(portada_demo, "_semana", lambda db: semana)
    reloj[0] = 3600
    recalculada = portada_demo.portada(None, "es")
    assert recalculada is not primera
    assert recalculada.semana == semana
    assert portada_demo._hilo is None


def test_mantener_caliente_renueva_antes_de_caducar(monkeypatch):
    reloj = [0.0]
    monkeypatch.setattr(portada_demo.time, "monotonic", lambda: reloj[0])
    assert portada_demo.portada(None, "es").semana is None
    semana = _semana_ref()
    monkeypatch.setattr(portada_demo, "_semana", lambda db: semana)
    reloj[0] = 100
    assert portada_demo.portada(None, "es").semana is None
    assert portada_demo._hilo is None
    reloj[0] = 500
    portada_demo.mantener_caliente()
    assert portada_demo.portada(None, "es").semana == semana

    def falla(db):  # noqa: ANN001, ANN202
        raise RuntimeError("sin semana")

    monkeypatch.setattr(portada_demo, "_semana", falla)
    reloj[0] = 990
    portada_demo.mantener_caliente()
    assert portada_demo.portada(None, "es").semana == semana


def test_el_paso_del_trabajo_nunca_deja_caducar(monkeypatch):
    # Pases cada 300 s con un pequeño retraso: la visita siempre encuentra copia vigente.
    reloj = [0.0]
    monkeypatch.setattr(portada_demo.time, "monotonic", lambda: reloj[0])
    portada_demo.portada(None, "es")
    calculos = []
    monkeypatch.setattr(portada_demo, "_calcular_copias", lambda *a: calculos.append(a))
    for paso in range(1, 5):
        reloj[0] = paso * 300 - 1
        portada_demo.mantener_caliente()
        reloj[0] = paso * 300 + 295
        assert portada_demo.portada(None, "es") is not None
    assert calculos == []


def test_visitante_no_espera_mientras_se_renueva(monkeypatch):
    reloj = [0.0]
    monkeypatch.setattr(portada_demo.time, "monotonic", lambda: reloj[0])
    primera = portada_demo.portada(None, "es")
    semana = _semana_ref()
    bloqueo = threading.Event()
    en_curso = threading.Event()

    def semana_bloqueante(db):  # noqa: ANN001, ANN202
        en_curso.set()
        bloqueo.wait(10)
        return semana

    monkeypatch.setattr(portada_demo, "_semana", semana_bloqueante)
    reloj[0] = 500
    assert portada_demo.portada(None, "es") is primera
    assert en_curso.wait(5)
    t0 = time.perf_counter()
    assert portada_demo.portada(None, "es") is primera
    assert time.perf_counter() - t0 < 2
    bloqueo.set()
    hilo = portada_demo._hilo
    assert hilo is not None
    hilo.join(10)
    assert not hilo.is_alive()
    renovada = portada_demo.portada(None, "es")
    assert renovada is not primera
    assert renovada.semana == semana


def test_acumulado_compone_rentabilidad_y_sp_en_las_mismas_jornadas():
    por_casa = {
        "alpha": [
            _periodo(date(2026, 1, 2), date(2026, 1, 9), "10.0000", "5.0000", 1),
            _periodo(date(2026, 1, 9), date(2026, 1, 16), "-10.0000", "2.0000", 2),
        ],
        "lambda": [
            _periodo(date(2026, 1, 9), date(2026, 1, 16), "4.0000", "2.0000", 2),
        ],
    }
    casas = {c.casa: c for c in portada_demo._acumular_casas(por_casa)}

    alpha = casas["alpha"]
    assert alpha.acumulado == Decimal("-1.0000")
    assert alpha.sp_acumulado == Decimal("7.1000")
    assert alpha.dif_sp_acumulada == Decimal("-8.1000")
    assert (alpha.desde, alpha.n_jornadas) == (date(2026, 1, 2), 2)
    assert [(p.dia_fin, p.rentabilidad, p.sp) for p in alpha.serie] == [
        (date(2026, 1, 9), Decimal("10.0000"), Decimal("5.0000")),
        (date(2026, 1, 16), Decimal("-1.0000"), Decimal("7.1000")),
    ]

    # Lambda solo tiene una jornada cerrada: el S&P se compone solo en esa misma jornada.
    lam = casas["lambda"]
    assert (lam.acumulado, lam.sp_acumulado, lam.dif_sp_acumulada) == (
        Decimal("4.0000"), Decimal("2.0000"), Decimal("2.0000"))
    assert (lam.desde, lam.n_jornadas) == (date(2026, 1, 9), 1)
    assert [(p.rentabilidad, p.sp) for p in lam.serie] == [
        (Decimal("4.0000"), Decimal("2.0000"))]

    omega = casas["omega"]
    assert (omega.acumulado, omega.sp_acumulado, omega.dif_sp_acumulada, omega.desde) == (
        None, None, None, None)
    assert (omega.n_jornadas, omega.serie) == (0, [])


def test_acumuladas_consulta_jornadas_cerradas_y_ordena_por_casas():
    estrategias = [{"id": "e-omega", "casa_clave": "omega"}]
    periodos = [{"estrategia_id": "e-omega", "temporada_id": 1, "jornada_id": 1, "numero": 1,
                 "dia_base": date(2026, 1, 30), "dia_fin": date(2026, 2, 6),
                 "rentabilidad": Decimal("3.0000"), "sp500": Decimal("1.0000"), "creada": None}]

    class _DB:
        def __init__(self):
            self.consultas = []

        def execute(self, sql, params=None):
            self.consultas.append((str(sql), params))
            return _ResultadoFalso(estrategias if len(self.consultas) == 1 else periodos)

    db = _DB()
    casas = _acumuladas_real(db)
    assert [c.casa for c in casas] == list(portada_demo.CASAS)
    assert casas[0].acumulado is None and casas[1].acumulado is None
    assert casas[2].acumulado == Decimal("3.0000")
    assert db.consultas[0][1] == {"casas": list(portada_demo.CASAS)}
    assert "estado = 'cerrada'" in db.consultas[1][0]
    assert "historial_desde" in db.consultas[1][0]


def test_acumuladas_sin_jornadas_da_nulos():
    casas = _acumuladas_real(_DBFalsa([]))
    assert [c.casa for c in casas] == list(portada_demo.CASAS)
    nulos = (None, None, None, None)
    assert all((c.acumulado, c.sp_acumulado, c.dif_sp_acumulada, c.desde) == nulos
               for c in casas)
    assert all((c.n_jornadas, c.serie) == (0, []) for c in casas)


def test_acumuladas_respeta_historial_desde_y_descarta_menor_de_menos_100():
    filas_estrategias = [{"id": "e-alpha", "casa_clave": "alpha"},
                         {"id": "e-omega", "casa_clave": "omega"}]
    filas_periodos = [
        {"estrategia_id": "e-alpha", "temporada_id": 1, "jornada_id": 7, "numero": 7,
         "dia_base": date(2026, 12, 4), "dia_fin": date(2026, 12, 11),
         "rentabilidad": Decimal("5.0000"), "sp500": Decimal("1.0000"), "creada": None},
        {"estrategia_id": "e-omega", "temporada_id": 1, "jornada_id": 7, "numero": 7,
         "dia_base": date(2026, 12, 4), "dia_fin": date(2026, 12, 11),
         "rentabilidad": Decimal("-105.0000"), "sp500": Decimal("1.0000"), "creada": None},
    ]

    class _DBDosConsultas:
        def __init__(self):
            self.consultas = []

        def execute(self, sql, params=None):
            self.consultas.append((str(sql), params))
            if len(self.consultas) == 1:
                return _ResultadoFalso(filas_estrategias)
            return _ResultadoFalso(filas_periodos)

    db = _DBDosConsultas()
    casas = {c.casa: c for c in _acumuladas_real(db)}
    assert any("historial_desde" in sql for sql, _ in db.consultas)
    assert casas["alpha"].acumulado == Decimal("5.0000")
    assert casas["alpha"].desde == date(2026, 12, 4)
    # Un retorno por debajo de -100 % se descarta igual que en comparativa.py.
    assert casas["omega"].acumulado is None
    assert casas["omega"].n_jornadas == 0
    assert casas["omega"].serie == []


def test_portada_expone_las_casas_acumuladas(monkeypatch):
    por_casa = {"alpha": [_periodo(date(2026, 1, 2), date(2026, 1, 9), "10.0000", "5.0000")]}
    monkeypatch.setattr(portada_demo, "_acumuladas",
                        lambda db: portada_demo._acumular_casas(por_casa))
    datos = portada_demo.portada(None, "es")
    assert [c.casa for c in datos.casa_acumulada] == list(portada_demo.CASAS)
    assert datos.casa_acumulada[0].acumulado == Decimal("10.0000")


def test_empresa_de_rango():
    e = portada_demo.empresa_de_rango(2)
    assert (e.rango, e.ticker, e.nombre, e.musd, e.sector) == (2, "C", "C Inc", 5000, "Sec1")
    assert portada_demo.empresa_de_rango(4).musd is None
    assert portada_demo.empresa_de_rango(6) is None


@pytest.fixture
def cliente():
    app = FastAPI()
    app.include_router(rutas_aprender.router, prefix="/liga")
    app.dependency_overrides[db_anon] = lambda: iter([None])
    with TestClient(app) as c:
        yield c


def test_ruta_portada(cliente):
    r = cliente.get("/liga/aprender/portada?idioma=en")
    assert r.status_code == 200
    cuerpo = r.json()
    assert cuerpo["total"] == 6 and cuerpo["semana"] is None
    assert cuerpo["casa_acumulada"] == []
    assert cuerpo["estilos"]["dividendo"]["elegidas"] == cuerpo["estilos"]["dividendo"]["cinco"]
    assert "max-age=600" in r.headers["Cache-Control"]


def test_ruta_portada_sin_datos_da_503(cliente, monkeypatch):
    def falla():
        raise RuntimeError("sin foto")

    monkeypatch.setattr(portada_demo.estrategias, "contexto_de_referencia", falla)
    assert cliente.get("/liga/aprender/portada").status_code == 503


def test_ruta_empresa(cliente):
    r = cliente.get("/liga/aprender/portada/empresa/1")
    assert r.json() == {"rango": 1, "ticker": "B", "nombre": "B Inc", "musd": 300000.0,
                        "sector": "Sec0"}
    assert "max-age=600" in r.headers["Cache-Control"]
    assert cliente.get("/liga/aprender/portada/empresa/6").status_code == 404
    assert cliente.get("/liga/aprender/portada/empresa/-1").status_code == 422


def test_estilos_ligeros_iguales_a_seleccionar():
    import random

    from app.liga.motor.catalogo import preparar
    from app.liga.motor.mensajes import presentar

    rng = random.Random(11)
    empresas = []
    for i in range(400):
        ticker = f"X{i:03d}"
        empresas.append(EmpresaFoto(
            ticker, nombre=f"{ticker} Inc", sector=f"Sec{sum(ticker.encode()) % 6}",
            precio=None if i % 23 == 0 else 10,
            market_cap_usd=rng.choice([None, 5e8, 2e9, 5e10, 3e11]) if i % 17 else None,
            per=rng.choice([None, 6, 18, 40]), dividend_yield_pct=rng.uniform(0, 6),
            crecimiento_ventas=rng.uniform(-0.05, 0.3), margen_operativo=rng.uniform(-0.05, 0.3),
            roe=rng.uniform(-0.1, 0.4), deuda_total=rng.uniform(0, 1e9),
            caja_total=rng.uniform(0, 2e9), ebitda=rng.uniform(1e6, 1e8),
            fcf_pct=rng.uniform(-1, 6), liquidez_corriente=rng.uniform(0.5, 3),
            payout_pct=rng.choice([None, 30, 75, 110]), beta=rng.uniform(0.3, 2)))
    notas = {e.ticker: NotasJev(rng.randint(0, 9), rng.randint(0, 9),
                                rng.randint(0, 9), rng.randint(0, 9))
             for e in empresas if rng.random() > 0.1}
    for e in empresas:
        if e.sector == "Sec0":
            notas[e.ticker] = NotasJev(9, 9, 9, 9)
    ctx = Contexto(3, 4, False, tuple(empresas), notas)
    ordenadas = portada_demo.ordenar(ctx.empresas)
    rango = {e.ticker: i for i, e in enumerate(ordenadas)}
    hay_saltadas = False
    for idioma in ("es", "en"):
        esperado = {}
        for clave_e, estilo in portada_demo.ESTILOS.items():
            receta = estilo.receta()
            resultado = seleccionar(ordenadas, replace(receta, n_empresas=10), ctx.notas)
            hay_saltadas = hay_saltadas or bool(resultado.saltadas_por_sector)
            elegidas = [portada_demo.Cinco(
                ticker=e.ticker, nombre=e.fila.empresa.nombre or e.ticker,
                rango=rango[e.ticker],
                nota=round(float((e.fila.nota or 0) * 10), 1)) for e in resultado.elegidas]
            esperado[clave_e] = portada_demo.EstiloDemo(
                pasan=len(resultado.pasan),
                mapa=portada_demo.codificar_mapa(ordenadas, {f.ticker for f in resultado.pasan}),
                cinco=elegidas[:receta.n_empresas], elegidas=elegidas,
                reglas=[portada_demo.ReglaDemo(
                    clave=r.regla.clave, params=dict(r.params),
                    detalle=presentar(r.regla.detalle(r.params), idioma))
                    for r in preparar(receta.reglas)])
        assert portada_demo._estilos(ordenadas, ctx, idioma) == esperado
    assert any(e.market_cap_usd is None for e in empresas)
    assert len(notas) < len(empresas)
    assert len({e.market_cap_usd for e in empresas}) < len(empresas)
    assert hay_saltadas
