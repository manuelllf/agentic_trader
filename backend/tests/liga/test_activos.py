"""Calculadora de activos: catálogo, cálculo con precios fabricados (dividendos, split, euros),
avisos por fecha y caché. SQLite en memoria, sin Yahoo."""

from __future__ import annotations

from datetime import UTC, date, datetime

import pytest
from pydantic import ValidationError

from app import precios
from app.liga import activos, activos_catalogo
from app.liga.activos import CacheTTL, ConsultaActivos, ErrorActivos
from app.models import Foto, FundamentalsSnapshot
from app.precios import Cierre

# Los días de los cierres fabricados de `conftest.py` (viernes y los tres días de bolsa siguientes).
V1, V2, V3, V4 = date(2026, 1, 2), date(2026, 1, 5), date(2026, 1, 6), date(2026, 1, 7)

def _consulta(**cambios) -> ConsultaActivos:  # noqa: ANN003
    datos = {"ticker": "AAA", "compra": V1, "venta": V4, "importe": 1000, "moneda": "USD"}
    return ConsultaActivos(**{**datos, **cambios})


# --- Catálogo -----------------------------------------------------------------------------------


def test_el_catalogo_son_las_mayores_en_dolares_de_la_ultima_foto_completa(activos_datos) -> None:
    datos = activos_datos
    datos.foto([("OLD", "Foto vieja", 999.0, "USD")], fin=datetime(2026, 10, 30, tzinfo=UTC))
    datos.foto([("AAA", "Alfa vieja", 1.0, "USD"), ("AAA", "Alfa Inc.", 300.0, "USD"),
                ("BBB", "Beta Corp", 200.0, "USD"), ("EEE", "Euro SA", 250.0, "EUR"),
                ("NNN", "Sin cap", None, "USD"), ("CCC", "Gamma", 100.0, "USD")])
    datos.foto([("NEW", "Foto a medias", 5000.0, "USD")], estado="capturando")
    with datos.fabrica() as db:
        entradas = activos_catalogo.catalogo(db)
        assert [e.ticker for e in entradas] == ["AAA", "BBB", "CCC", "SPY", "EURUSD=X"]
        assert [e.tipo for e in entradas] == ["empresa"] * 3 + ["referencia", "divisa"]
        # El nombre de andar por casa (`nombres_empresas.corto`): sin la forma jurídica.
        assert entradas[0].nombre == "Alfa" and entradas[0].capitalizacion_usd == 300.0
        assert [e.ticker for e in activos_catalogo.empresas(db, 2)] == ["AAA", "BBB"]
        assert activos_catalogo.tickers(db) == ["AAA", "BBB", "CCC", "SPY", "EURUSD=X"]


def test_las_filas_cortadas_se_muestran_con_el_nombre_completo_de_la_referencia(
        activos_datos) -> None:
    """Filas ya guardadas con el `shortName` cortado a 31: se muestran completas usando el
    nombre constatado de `universe_ticker`/`nasdaq_snapshot_ticker` del mismo ticker."""
    from app.models import NasdaqSnapshotTicker, UniverseTicker

    datos = activos_datos
    datos.foto([("TSMX", "Taiwan Semiconductor Manufactur", 300.0, "USD")])
    ahora = datetime(2026, 11, 30, tzinfo=UTC)
    with datos.fabrica() as db:
        db.add(UniverseTicker(synced_at=ahora, source="prueba", ticker="TSMX",
                              name="Taiwan Semiconductor Manufacturing"))
        db.add(NasdaqSnapshotTicker(snapshot_at=ahora, ticker="TSMX", price=1.0, volume=1.0,
                                    name="Taiwan Semiconductor Manufacturing Company Ltd."))
        db.commit()
        # La más corta de las que continúan la palabra: la de `universe_ticker`.
        assert activos_catalogo.empresas(db)[0].nombre == "Taiwan Semiconductor Manufacturing"


def test_sin_ninguna_foto_el_catalogo_solo_trae_el_sp_y_el_euro(activos_datos) -> None:
    with activos_datos.fabrica() as db:
        assert activos_catalogo.tickers(db) == ["SPY", "EURUSD=X"]


def test_la_divisa_no_se_puede_elegir_como_activo() -> None:
    entradas = {e.ticker: e for e in (activos_catalogo.ENTRADA_REFERENCIA,
                                      activos_catalogo.ENTRADA_DIVISA)}
    assert entradas["SPY"].invertible and not entradas["EURUSD=X"].invertible


def test_el_catalogo_trae_100_empresas_por_defecto() -> None:
    assert activos_catalogo.N_EMPRESAS == 100


def test_el_catalogo_descarta_capitalizaciones_incoherentes_y_rellena_el_cupo(
        activos_datos) -> None:
    with activos_datos.fabrica() as db:
        foto = Foto(alcance="nasdaq", estado="completa",
                    fin=datetime(2026, 11, 30, 22, 0, tzinfo=UTC))
        db.add(foto)
        db.flush()
        db.add_all([
            # Tipo QH: cap inflada frente a precio * acciones.
            FundamentalsSnapshot(
                ticker="QH", name="Quhuo Limited", market_cap_usd=283e9, currency="USD",
                price=3.45, metricas={"sharesOutstanding": 2.75e6, "averageVolume": 100_000},
                foto_id=foto.id),
            # Cap y acciones igual de infladas, pero volumen diario en dólares irreal.
            FundamentalsSnapshot(
                ticker="FAKE", name="Fake Mega Corp", market_cap_usd=250e9, currency="USD",
                price=5.0, metricas={"sharesOutstanding": 50e9, "averageVolume": 50_000},
                foto_id=foto.id),
            # Doble clase legítima (cap ~2,2x acciones de una clase) y volumen normal.
            FundamentalsSnapshot(
                ticker="GOOGL", name="Alphabet Inc.", market_cap_usd=2200e9, currency="USD",
                price=180.0, metricas={"sharesOutstanding": 5.6e9, "averageVolume": 20e6},
                foto_id=foto.id),
            # Sin métricas extra: no se descarta.
            FundamentalsSnapshot(
                ticker="MSFT", name="Microsoft Corporation", market_cap_usd=3000e9, currency="USD",
                foto_id=foto.id),
        ])
        db.commit()
    with activos_datos.fabrica() as db:
        assert [e.ticker for e in activos_catalogo.empresas(db, 2)] == ["MSFT", "GOOGL"]


# --- Cálculo ------------------------------------------------------------------------------------


def test_en_dolares_cuenta_los_dividendos_y_el_split_y_compara_con_el_sp(activos_datos) -> None:
    activos_datos.todo()
    r = activos.calcular(_consulta())
    a, sp = r.activo, r.referencia
    assert (a.compra.dia, a.venta.dia) == (V1, V4)
    assert (a.compra.precio, a.venta.precio) == (100.0, 52.5)
    assert a.rentabilidad == pytest.approx(0.07)
    assert a.rentabilidad_sin_dividendos == pytest.approx(0.05)
    assert a.rentabilidad_usd == pytest.approx(0.07)
    assert a.importe_final == pytest.approx(1070.0) and a.ganancia == pytest.approx(70.0)
    assert a.dividendos_importe == pytest.approx(20.0)
    assert (a.ticker, a.nombre, a.primer_dia, a.ultimo_dato) == ("AAA", "Alfa", V1, V4)
    assert sp.ticker == "SPY" and sp.rentabilidad == pytest.approx(0.04)
    assert sp.dividendos_importe == 0
    assert r.diferencia == pytest.approx(0.03)
    assert r.cambio is None and r.ultimo_dato == V4 and r.moneda == "USD"


def test_en_euros_se_compra_al_cambio_de_la_compra_y_se_vende_al_de_la_venta(
        activos_datos) -> None:
    activos_datos.todo()
    r = activos.calcular(_consulta(moneda="EUR"))
    factor = 1.07 * 1.10 / 1.25
    assert r.activo.rentabilidad == pytest.approx(factor - 1)
    assert r.activo.rentabilidad_usd == pytest.approx(0.07)
    assert r.activo.rentabilidad_sin_dividendos == pytest.approx(1.05 * 1.10 / 1.25 - 1)
    assert r.activo.importe_final == pytest.approx(1000 * factor, abs=0.01)
    assert r.activo.dividendos_importe == pytest.approx(1000 * (1.07 - 1.05) * 1.10 / 1.25,
                                                         abs=0.01)
    assert r.referencia.rentabilidad == pytest.approx(1.04 * 1.10 / 1.25 - 1)
    assert r.diferencia == pytest.approx((1.07 - 1.04) * 1.10 / 1.25)
    cambio = r.cambio
    assert (cambio.ticker, cambio.compra.dia, cambio.venta.dia) == ("EURUSD=X", V1, V4)
    assert (cambio.compra.tasa, cambio.venta.tasa) == (1.10, 1.25)
    assert cambio.variacion == pytest.approx(1.25 / 1.10 - 1, abs=1e-6)


def test_un_dia_sin_bolsa_usa_el_ultimo_cierre_anterior(activos_datos) -> None:
    activos_datos.todo()
    sabado, jueves_siguiente = date(2026, 1, 3), date(2026, 1, 8)
    r = activos.calcular(_consulta(compra=sabado, venta=jueves_siguiente))
    assert (r.activo.compra.fecha_pedida, r.activo.compra.dia) == (sabado, V1)
    assert (r.activo.venta.fecha_pedida, r.activo.venta.dia) == (jueves_siguiente, V4)
    assert r.activo.rentabilidad == pytest.approx(0.07)


def test_el_ultimo_dato_es_el_mas_antiguo_de_lo_usado(activos_datos) -> None:
    activos_datos.todo()
    activos_datos.cierres("SPY", [Cierre(date(2026, 1, 9), 530.0)])
    activos_datos.cierres("AAA", [Cierre(date(2026, 1, 8), 60.0)])
    activos_datos.cierres("EURUSD=X", [Cierre(date(2026, 1, 6), 1.2)])
    # En dólares manda el del activo; con euros también cuenta el del cambio.
    assert activos.calcular(_consulta(moneda="USD", venta=date(2026, 1, 9))).ultimo_dato \
        == date(2026, 1, 8)
    assert activos.calcular(_consulta(moneda="EUR", venta=date(2026, 1, 8))).ultimo_dato \
        == date(2026, 1, 7)


def test_un_fin_de_semana_entero_no_es_un_tramo(activos_datos) -> None:
    activos_datos.todo()
    with pytest.raises(ErrorActivos) as e:
        activos.calcular(_consulta(compra=date(2026, 1, 3), venta=date(2026, 1, 4)))
    assert e.value.codigo == "compra_no_anterior_a_venta"


def test_el_primer_dia_de_cada_activo_y_el_aviso_si_se_pide_antes(activos_datos) -> None:
    activos_datos.todo()
    activos_datos.cierres("SPCX", [Cierre(V2, 10.0), Cierre(V4, 12.0)])
    activos_datos.foto([("SPCX", "Space", 400.0, "USD")])
    with pytest.raises(ErrorActivos) as e:
        activos.calcular(_consulta(ticker="SPCX", compra=V1))
    assert e.value.codigo == "fecha_anterior_a_los_datos"
    assert e.value.detalle == {"ticker": "SPCX", "campo": "compra", "primer_dia": "2026-01-05"}
    # El mismo día de su primer cierre sí vale.
    assert activos.calcular(_consulta(ticker="SPCX", compra=V2)).activo.rentabilidad \
        == pytest.approx(0.2)


def test_el_aviso_tambien_vale_para_el_sp_y_para_el_euro(activos_datos) -> None:
    activos_datos.todo()
    activos_datos.foto([("OLD", "Vieja", 100.0, "USD")])
    activos_datos.cierres("OLD", [Cierre(date(2025, 6, 2), 10.0), Cierre(V4, 12.0)])
    with pytest.raises(ErrorActivos) as e:
        activos.calcular(_consulta(ticker="OLD", compra=date(2025, 6, 2)))
    assert (e.value.codigo, e.value.detalle["ticker"]) == ("fecha_anterior_a_los_datos", "SPY")
    activos_datos.cierres("SPY", [Cierre(date(2025, 6, 2), 400.0)])
    with pytest.raises(ErrorActivos) as e:
        activos.calcular(_consulta(ticker="OLD", compra=date(2025, 6, 2), moneda="EUR"))
    assert e.value.detalle["ticker"] == "EURUSD=X"


def test_un_ticker_del_catalogo_sin_cierres_guardados_no_se_calcula(activos_datos) -> None:
    activos_datos.todo()
    activos_datos.foto([("AAA", "Alfa Inc.", 300.0, "USD"), ("BBB", "Beta", 200.0, "USD")])
    with pytest.raises(ErrorActivos) as e:
        activos.calcular(_consulta(ticker="BBB"))
    assert (e.value.codigo, e.value.detalle) == ("sin_datos", {"ticker": "BBB"})


@pytest.mark.parametrize(("cambios", "codigo"), [
    ({"ticker": "ZZZ"}, "ticker_fuera_del_catalogo"),
    ({"ticker": "EURUSD=X"}, "ticker_fuera_del_catalogo"),
    ({"compra": V4, "venta": V1}, "compra_no_anterior_a_venta"),
    ({"compra": V1, "venta": V1}, "compra_no_anterior_a_venta"),
    ({"venta": date(2026, 12, 16)}, "fecha_futura"),
])
def test_entradas_que_no_se_pueden_calcular(activos_datos, cambios, codigo) -> None:  # noqa: ANN001
    activos_datos.todo()
    with pytest.raises(ErrorActivos) as e:
        activos.calcular(_consulta(**cambios))
    assert e.value.codigo == codigo


def test_el_sp_se_puede_elegir_como_activo(activos_datos) -> None:
    activos_datos.todo()
    r = activos.calcular(_consulta(ticker="SPY"))
    assert r.activo.rentabilidad == pytest.approx(r.referencia.rentabilidad)
    assert r.diferencia == 0


# --- Caché --------------------------------------------------------------------------------------


def test_el_importe_no_forma_parte_de_la_cache(activos_datos, monkeypatch) -> None:  # noqa: ANN001
    activos_datos.todo()
    llamadas: list = []
    original = activos._calcular
    monkeypatch.setattr(activos, "_calcular", lambda *a: llamadas.append(a) or original(*a))
    a = activos.calcular(_consulta(importe=1000))
    b = activos.calcular(_consulta(importe=250.5))
    assert len(llamadas) == 1
    assert (a.activo.importe_final, b.activo.importe_final) == (1070.0, 268.04)   # 250,5 × 1,07
    activos.calcular(_consulta(moneda="EUR"))
    activos.calcular(_consulta(compra=V2))
    assert len(llamadas) == 3


def test_la_cache_caduca_y_acota_su_tamano() -> None:
    ahora = [100.0]
    cache = CacheTTL(ttl_s=10, maximo=2, reloj=lambda: ahora[0])
    cache.guardar("a", 1)
    ahora[0] += 9
    assert cache.obtener("a") == 1
    ahora[0] += 1
    assert cache.obtener("a") is None
    cache.guardar("a", 1)
    cache.guardar("b", 2)
    cache.guardar("c", 3)
    assert cache.obtener("a") is None and cache.obtener("b") == 2 and cache.obtener("c") == 3


def test_el_catalogo_vigente_se_lee_una_vez(activos_datos) -> None:
    activos_datos.todo()
    primero = activos.catalogo_vigente()
    activos_datos.foto([("BBB", "Beta", 900.0, "USD")])
    assert activos.catalogo_vigente() is primero
    activos.olvidar()
    assert activos.catalogo_vigente()[0].ticker == "BBB"


# --- Lista y ejemplo ----------------------------------------------------------------------------


def test_la_lista_trae_primer_dia_y_no_la_divisa(activos_datos) -> None:
    activos_datos.todo()
    activos_datos.foto([("AAA", "Alfa Inc.", 300.0, "USD"), ("BBB", "Beta", 200.0, "USD")])
    lista = activos.lista_de_activos()
    assert [(i.ticker, i.tipo, i.primer_dia) for i in lista.activos] == [
        ("AAA", "empresa", V1), ("BBB", "empresa", None), ("SPY", "referencia", V1)]
    assert lista.ultimo_dato == V4


def test_el_ejemplo_es_nvda_contra_el_sp_a_cinco_anios_hasta_el_ultimo_cierre(
        activos_datos) -> None:
    ultimo, inicio = date(2026, 12, 14), date(2021, 12, 14)
    activos_datos.foto([("NVDA", "NVIDIA Corporation", 3000.0, "USD")])
    for ticker, (a, b) in {"NVDA": (10.0, 100.0), "SPY": (400.0, 600.0),
                           "EURUSD=X": (1.1, 1.2)}.items():
        activos_datos.cierres(ticker, [Cierre(inicio, a), Cierre(ultimo, b)])
    ejemplo = activos.ejemplo("EUR")
    r = ejemplo.resultado
    assert ejemplo.estado == "ok" and ejemplo.anios == 5
    assert (r.activo.ticker, r.referencia.ticker, r.importe, r.moneda) == ("NVDA", "SPY", 1000.0,
                                                                          "EUR")
    assert (r.activo.compra.dia, r.activo.venta.dia) == (inicio, ultimo)
    assert r.ultimo_dato == ultimo
    assert activos.ejemplo("USD").resultado.cambio is None


def test_sin_datos_suficientes_el_ejemplo_no_inventa_nada(activos_datos) -> None:
    assert activos.ejemplo().model_dump() == {"estado": "sin_datos", "anios": 5, "resultado": None}
    activos_datos.todo()    # AAA no es NVDA y la historia es de días
    assert activos.ejemplo().estado == "sin_datos"
    activos_datos.foto([("NVDA", "NVIDIA Corporation", 3000.0, "USD")])
    activos_datos.cierres("NVDA", [Cierre(V3, 10.0), Cierre(V4, 11.0)])
    activos.olvidar()
    assert activos.ejemplo().estado == "sin_datos"


def test_el_ejemplo_del_29_de_febrero_cae_en_28() -> None:
    assert activos.hace_anios(date(2028, 2, 29), 5) == date(2023, 2, 28)
    assert activos.hace_anios(date(2026, 12, 14), 5) == date(2021, 12, 14)


# --- Validación de la entrada -------------------------------------------------------------------


def test_la_entrada_se_normaliza_a_mayusculas() -> None:
    c = ConsultaActivos(ticker=" brk-b ", compra="2020-01-02", venta="2021-01-04",
                        importe="1500.5", moneda="eur")
    assert (c.ticker, c.moneda, c.importe) == ("BRK-B", "EUR", 1500.5)
    assert c.compra == date(2020, 1, 2)


@pytest.mark.parametrize("cambios", [
    {"importe": 0}, {"importe": -1}, {"importe": float("inf")}, {"importe": float("nan")},
    {"importe": activos.IMPORTE_MAXIMO + 1}, {"moneda": "GBP"}, {"ticker": ""},
    {"ticker": "a;drop"}, {"ticker": "X" * 17}, {"compra": "ayer"}, {"venta": "2026-13-01"},
])
def test_entradas_invalidas_no_pasan_la_validacion(cambios) -> None:  # noqa: ANN001
    with pytest.raises(ValidationError):
        _consulta(**cambios)


def test_no_se_llama_a_yahoo_en_ninguna_parte_del_calculo(activos_datos, monkeypatch) -> None:  # noqa: ANN001
    def prohibido(*_a, **_k):  # noqa: ANN002, ANN003, ANN202
        raise AssertionError("la calculadora no puede salir a Yahoo")

    monkeypatch.setattr(precios, "descargar", prohibido)
    activos_datos.todo()
    activos.calcular(_consulta(moneda="EUR"))
    activos.lista_de_activos()
    activos.ejemplo()
