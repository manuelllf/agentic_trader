"""La tabla del mes en juego es pública y provisional: se ordena por la rentabilidad del último
cierre, no espera al cierre de la jornada, y se guarda unos minutos en memoria. Sin BD."""

from __future__ import annotations

import threading
from contextlib import contextmanager
from datetime import UTC, date, datetime, timedelta
from decimal import Decimal
from types import SimpleNamespace

from app import precios
from app.liga import rutas_publicas as rp
from app.liga.procesos import diario


def _fila(nombre: str) -> rp.FilaJornada:
    escudo = rp.EscudoOut(forma="circulo", dibujo="liso", color1="#000000", color2="#ffffff",
                          iniciales=None)
    return rp.FilaJornada(
        equipo=rp.EquipoOut(id=nombre, nombre=nombre, escudo=escudo, casa=None, autor=None),
        rentabilidad=None, dif_sp=None)


def _calculo(rentabilidad, dif=Decimal("0")) -> dict:
    return {"rentabilidad": rentabilidad, "dif": dif}


def test_las_filas_vivas_van_de_mejor_a_peor_y_sin_calculo_al_final() -> None:
    vivo = {"por_inscripcion": {
        1: _calculo(Decimal("1.0"), Decimal("0.2")),
        2: _calculo(Decimal("3.0"), Decimal("2.2")),
        3: {"rentabilidad": None, "error": "sin cierre"},
    }}
    filas = rp._filas_vivas([_fila("a"), _fila("b"), _fila("c")], vivo, [1, 2, 3])
    assert [f.equipo.nombre for f in filas] == ["b", "a", "c"]
    assert filas[0].dif_sp == Decimal("2.2")
    assert filas[2].rentabilidad is None and filas[2].dif_sp is None


def _preparar(monkeypatch, llamadas: list) -> None:
    @contextmanager
    def sesion(_fabrica):
        yield object()

    def calcular(_db, _j, dia):
        llamadas.append(dia)
        return {"dia": dia, "sp_rentabilidad": Decimal("1.5"),
                "por_ticker": {},
                "filas": [{"inscripcion_id": 7, "rentabilidad": Decimal("2.0"),
                           "dif": Decimal("0.5")}]}

    diario.olvidar_vivo()
    monkeypatch.setattr(diario, "_lanzar_cotizaciones", lambda *_a: None)
    monkeypatch.setattr(diario, "sesion", sesion)
    monkeypatch.setattr(diario, "jornada", lambda _db, _id: SimpleNamespace(estado="formada"))
    monkeypatch.setattr(diario, "ultimo_dia", lambda _db, _j: date(2026, 10, 9))
    monkeypatch.setattr(diario, "calcular", calcular)


def test_la_tabla_viva_se_calcula_una_vez_por_ventana_de_tiempo(monkeypatch) -> None:
    llamadas: list = []
    _preparar(monkeypatch, llamadas)
    ahora = [1000.0]
    a = diario.vivo(1, reloj=lambda: ahora[0])
    b = diario.vivo(1, reloj=lambda: ahora[0] + diario._VIVO_TTL - 1)
    assert a is b and len(llamadas) == 1
    assert a["dia"] == date(2026, 10, 9) and a["sp"] == Decimal("1.5")
    assert a["por_inscripcion"][7]["dif"] == Decimal("0.5")
    lanzamientos = []
    monkeypatch.setattr(diario, "_lanzar_cotizaciones", lambda *a: lanzamientos.append(a))
    assert diario.vivo(1, reloj=lambda: ahora[0] + diario._VIVO_TTL + 1) is a
    assert len(llamadas) == 1 and len(lanzamientos) == 1
    diario.olvidar_vivo()


def test_si_el_calculo_falla_la_web_recibe_none_y_no_un_error(monkeypatch) -> None:
    _preparar(monkeypatch, [])
    monkeypatch.setattr(diario, "calcular", lambda *_a: (_ for _ in ()).throw(ValueError("x")))
    assert diario.vivo(2) is None
    diario.olvidar_vivo()


def test_una_jornada_que_no_esta_en_juego_no_tiene_tabla_viva(monkeypatch) -> None:
    _preparar(monkeypatch, [])
    monkeypatch.setattr(diario, "jornada", lambda _db, _id: SimpleNamespace(estado="cerrada"))
    assert diario.vivo(3) is None
    diario.olvidar_vivo()


def test_cotizaciones_conservan_dividendos_splits_y_no_mutan_los_cierres() -> None:
    base, hoy = date(2026, 10, 1), date(2026, 10, 2)
    oficiales = {"SPY": [precios.Cierre(base, 100), precios.Cierre(hoy, 50, 1, 2)]}
    cotizaciones = {"SPY": [precios.Cierre(hoy, 55)]}
    resultado = diario.superponer(oficiales, cotizaciones, base, hoy)
    assert resultado["SPY"][-1] == precios.Cierre(hoy, 55, 1, 2)
    assert oficiales["SPY"][-1] == precios.Cierre(hoy, 50, 1, 2)
    assert diario.rentabilidad_sp(resultado["SPY"], base, hoy) == Decimal("12.0000")


def test_una_actualizacion_olvidada_no_reaparece_en_la_cache(monkeypatch) -> None:
    hoy = date(2026, 10, 2)
    j = SimpleNamespace(estado="formada", dia_base=date(2026, 9, 30), dia_fin=hoy)

    class Db:
        def execute(self, *_args, **_kwargs):
            return SimpleNamespace(scalars=lambda: [])

    @contextmanager
    def sesion(_fabrica):
        yield Db()

    monkeypatch.setattr(diario, "sesion", sesion)
    monkeypatch.setattr(diario, "jornada", lambda *_a: j)
    monkeypatch.setattr(diario, "ultimo_dia", lambda *_a: hoy)
    monkeypatch.setattr(diario.omega, "operaciones", lambda *_a: [])
    monkeypatch.setattr(precios, "descargar", lambda *_a: {"SPY": [precios.Cierre(hoy, 100)]})
    monkeypatch.setattr(diario, "calcular", lambda *_a, **_kw: {
        "sp_rentabilidad": Decimal("0"), "filas": [], "por_ticker": {}})
    diario.olvidar_vivo()
    generacion = diario._vivo_generacion
    diario.olvidar_vivo()
    nuevo = {"sp": Decimal("1")}
    diario._vivo_cache[1] = (0, nuevo)
    diario._actualizar_cotizaciones(1, None, generacion)
    assert diario._vivo_cache[1][1] is nuevo
    diario.olvidar_vivo()


def test_si_yahoo_se_queda_atras_la_tabla_no_retrocede_del_cierre_guardado(monkeypatch) -> None:
    ayer, hoy = date(2026, 10, 1), date(2026, 10, 2)
    j = SimpleNamespace(estado="formada", dia_base=date(2026, 9, 30), dia_fin=hoy)

    class Db:
        def execute(self, *_args, **_kwargs):
            return SimpleNamespace(scalars=lambda: ["NVDA"])

    @contextmanager
    def sesion(_fabrica):
        yield Db()

    dias = []

    def calcular(_db, _j, dia, cotizaciones=None):
        dias.append(dia)
        return {"sp_rentabilidad": Decimal("0"), "filas": [],
                "por_ticker": {"SPY": {"dia": dia}, "NVDA": {"dia": None}}}

    monkeypatch.setattr(diario, "sesion", sesion)
    monkeypatch.setattr(diario, "jornada", lambda *_a: j)
    monkeypatch.setattr(diario, "ultimo_dia", lambda *_a: hoy)
    monkeypatch.setattr(diario.omega, "operaciones", lambda *_a: [])
    monkeypatch.setattr(precios, "descargar", lambda *_a: {
        "SPY": [precios.Cierre(ayer, 100)], "NVDA": [precios.Cierre(ayer, 10)]})
    monkeypatch.setattr(diario, "calcular", calcular)
    diario.olvidar_vivo()
    diario._vivo_cache[1] = (0, {"dia": hoy})
    diario._actualizar_cotizaciones(1, None, diario._vivo_generacion)
    valor = diario._vivo_cache[1][1]
    assert dias == [hoy] and valor["dia"] == hoy
    # SPY tiene su cierre guardado; NVDA no lo tiene en ningún sitio.
    assert valor["precios_pendientes"] == 1
    diario.olvidar_vivo()


def test_precio_bruto_y_retorno_total_sin_inventar_cotizaciones() -> None:
    base, hoy = date(2026, 10, 1), date(2026, 10, 2)
    valores = diario.cotizaciones_posiciones({
        "AAA": [precios.Cierre(base, 100), precios.Cierre(hoy, 55, 1, 2)],
        "ATRASADA": [precios.Cierre(base, 100)],
        "SIN_BASE": [precios.Cierre(hoy, 20)],
    }, base, hoy)
    assert valores["AAA"]["precio"] == 55
    assert valores["AAA"]["rentabilidad"] == Decimal("12.0000")
    assert valores["ATRASADA"]["precio"] is None
    assert valores["ATRASADA"]["rentabilidad"] is None
    assert valores["SIN_BASE"]["precio"] == 20
    assert valores["SIN_BASE"]["rentabilidad"] is None


def test_cotizaciones_recientes_deduplica_y_respeta_ttl(monkeypatch) -> None:  # noqa: ANN001
    diario.olvidar_vivo()
    reloj = [1000.0]
    monkeypatch.setattr(diario.time, "monotonic", lambda: reloj[0])
    pedidos = []

    def descargar(tickers, desde):  # noqa: ANN001, ANN202
        pedidos.append((list(tickers), desde))
        return {t: [precios.Cierre(desde, 10.0)] for t in tickers}

    monkeypatch.setattr(precios, "descargar", descargar)
    hoy = datetime.now(UTC).astimezone(diario.calendario.TZ_NUEVA_YORK).date()
    diario.cotizaciones_recientes(["NVDA", "MSFT", "NVDA"])
    assert pedidos == [(["MSFT", "NVDA"], hoy - timedelta(days=7))]
    reloj[0] += diario._VIVO_TTL - 1
    resultado = diario.cotizaciones_recientes(["NVDA", "AAPL", "MSFT", "AAPL"])
    assert pedidos[-1] == (["AAPL"], hoy - timedelta(days=7))
    assert len(pedidos) == 2
    assert set(resultado) == {"AAPL", "MSFT", "NVDA"}
    reloj[0] += 2
    diario.cotizaciones_recientes(["NVDA"])
    assert pedidos[-1] == (["NVDA"], hoy - timedelta(days=7))
    assert len(pedidos) == 3
    diario.olvidar_vivo()


def _dos_a_la_vez(pedir, empezada, seguir):  # noqa: ANN001, ANN202
    salidas: list[dict] = [{}, {}]

    def pide(i: int) -> None:
        salidas[i] = pedir()

    primero = threading.Thread(target=pide, args=(0,))
    primero.start()
    assert empezada.wait(5)
    segundo = threading.Thread(target=pide, args=(1,))
    segundo.start()
    segundo.join(0.2)
    seguir.set()
    primero.join(5)
    segundo.join(5)
    return salidas


def test_dos_visitas_a_la_vez_reciben_los_mismos_precios(monkeypatch) -> None:  # noqa: ANN001
    empezada, seguir, descargas = threading.Event(), threading.Event(), []

    def lenta(valor):  # noqa: ANN001, ANN202
        def descargar(tickers, _desde):  # noqa: ANN001, ANN202
            descargas.append(list(tickers))
            empezada.set()
            seguir.wait(5)
            return {t: valor for t in tickers}
        return descargar

    cierre = [precios.Cierre(date(2026, 12, 28), 10.0)]
    monkeypatch.setattr(diario.precios, "descargar", lenta(cierre))
    diario.olvidar_vivo()
    salidas = _dos_a_la_vez(lambda: diario.cotizaciones_recientes(["NVDA"]), empezada, seguir)
    assert salidas == [{"NVDA": cierre}] * 2
    assert descargas == [["NVDA"]]

    empezada.clear()
    seguir.clear()
    descargas.clear()
    barras = {"10:00": 101.0}
    monkeypatch.setattr(diario.precios, "descargar_intradia", lenta(barras))
    salidas = _dos_a_la_vez(
        lambda: diario.intradia(["NVDA"], date(2026, 12, 28)), empezada, seguir)
    assert salidas == [{"NVDA": barras}] * 2
    assert descargas == [["NVDA"]]
    diario.olvidar_vivo()


def test_cotizaciones_recientes_descarga_sin_candado_y_deduplica(monkeypatch) -> None:  # noqa: ANN001
    diario.olvidar_vivo()
    candado_libre_durante_descarga = []

    def descargar(tickers, desde):  # noqa: ANN001, ANN202
        adquirido = diario._vivo_candado.acquire(blocking=False)
        candado_libre_durante_descarga.append(adquirido)
        if adquirido:
            diario._vivo_candado.release()
        return {t: [precios.Cierre(desde, 10.0)] for t in tickers}

    monkeypatch.setattr(precios, "descargar", descargar)
    diario.cotizaciones_recientes(["NVDA"])
    diario.cotizaciones_recientes(["NVDA"])
    assert candado_libre_durante_descarga == [True]
    diario.olvidar_vivo()


def test_vivo_tickers_usa_la_barra_de_hoy_y_omite_sin_barras(monkeypatch) -> None:  # noqa: ANN001
    diario.olvidar_vivo()
    hoy = datetime.now(UTC).astimezone(diario.calendario.TZ_NUEVA_YORK).date()
    ayer = date(2026, 12, 17)
    monkeypatch.setattr(precios, "descargar", lambda tickers, desde: {
        "NVDA": [precios.Cierre(ayer, 100.0), precios.Cierre(hoy, 105.0)],
        "SOLO": [precios.Cierre(ayer, 50.0)],
        "VACIO": [],
    })
    resultado = diario.vivo_tickers(["NVDA", "SOLO", "VACIO"])
    assert set(resultado) == {"NVDA", "SOLO"}
    assert resultado["NVDA"]["dia"] == hoy
    assert Decimal(str(resultado["NVDA"]["precio"])) == Decimal("105.0")
    assert resultado["NVDA"]["hoy_pct"] == Decimal("5.0000")
    assert resultado["SOLO"]["dia"] == ayer
    assert resultado["SOLO"]["hoy_pct"] == Decimal(0)
    diario.olvidar_vivo()


def test_precios_en_lote_calienta_la_cache_de_seguimiento(monkeypatch) -> None:  # noqa: ANN001
    from app.liga import gestion

    class Db:
        def execute(self, *_args, **_kwargs):  # noqa: ANN002, ANN003, ANN202
            return SimpleNamespace(scalars=lambda: [7])

    @contextmanager
    def sesion(_fabrica):
        yield Db()

    monkeypatch.setattr(gestion, "_ajuste_booleano", lambda clave, por_defecto: True)
    monkeypatch.setattr(diario, "sesion", sesion)
    vividos = []
    monkeypatch.setattr(diario, "vivo", lambda jid, *a, **kw: vividos.append(jid))
    monkeypatch.setattr(diario, "_tickers_seguimiento", lambda db: ["AAPL", "NVDA"])
    llamadas = []
    monkeypatch.setattr(diario, "cotizaciones_recientes",
                        lambda tickers: llamadas.append(list(tickers)) or {})
    ahora = datetime(2027, 1, 5, 15, 0, tzinfo=UTC)
    assert diario.job_precios_en_lote(ahora=ahora) == 1
    assert vividos == [7]
    assert llamadas == [["AAPL", "NVDA"]]


def test_precios_en_lote_sigue_si_falla_seguimiento(monkeypatch) -> None:  # noqa: ANN001
    from app.liga import gestion

    class Db:
        def execute(self, *_args, **_kwargs):  # noqa: ANN002, ANN003, ANN202
            return SimpleNamespace(scalars=lambda: [7])

    @contextmanager
    def sesion(_fabrica):
        yield Db()

    monkeypatch.setattr(gestion, "_ajuste_booleano", lambda clave, por_defecto: True)
    monkeypatch.setattr(diario, "sesion", sesion)
    vividos = []
    monkeypatch.setattr(diario, "vivo", lambda jid, *a, **kw: vividos.append(jid))
    monkeypatch.setattr(diario, "_tickers_seguimiento",
                        lambda db: (_ for _ in ()).throw(RuntimeError("sin tablas")))
    ahora = datetime(2027, 1, 5, 15, 0, tzinfo=UTC)
    assert diario.job_precios_en_lote(ahora=ahora) == 1
    assert vividos == [7]
