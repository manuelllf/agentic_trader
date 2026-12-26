"""`_convertir_financieros_a_usd`/`_fundamentals_text`: los 8 campos de estados financieros
(`_CAMPOS_MONEDA_FINANCIERA`) se pasan a USD desde `financialCurrency` -- distinta de `currency`
para extranjeras (TSM cotiza en USD, reporta en NTD). Bug real de la auditoría del escaneo 54:
`_fmt` ponía un "$" a ciegas sobre cifras que en realidad venían en otra divisa."""

from __future__ import annotations

from datetime import UTC, datetime

import pytest
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from app import models  # noqa: F401  (registra las tablas)
from app.db import Base
from app.models import FxRate
from app.screener import fundamentals as fund_mod


@pytest.fixture
def db():
    engine = create_engine("sqlite:///:memory:", connect_args={"check_same_thread": False})
    Base.metadata.create_all(engine)
    session = sessionmaker(bind=engine)()
    yield session
    session.close()


def _info_twd() -> dict:
    return {
        "financialCurrency": "TWD",
        "currency": "USD",   # ADR: cotiza en USD, pero reporta en NTD -- divisas DISTINTAS
        "totalRevenue": 4_440_492_343_296.0,   # ~4.44T NTD
        "marketCap": 900_000_000_000.0,        # ya en USD (currency), no debe tocarse
    }


def test_convierte_los_campos_financieros_con_la_tasa_mas_reciente(db) -> None:
    db.add(FxRate(synced_at=datetime.now(UTC), currency_code="TWD", usd_per_unit=0.0315))
    db.commit()

    out = fund_mod._convertir_financieros_a_usd(_info_twd(), db)

    assert out["totalRevenue"] == pytest.approx(4_440_492_343_296.0 * 0.0315)
    assert out["marketCap"] == 900_000_000_000.0   # fuera de _CAMPOS_MONEDA_FINANCIERA: intacto


def test_sin_tasa_sincronizada_se_omite_el_campo_en_vez_de_mostrar_el_dolar_equivocado(db) -> None:
    """Sin FxRate para TWD (hueco real solo el primer día tras desplegar el fix): el campo
    desaparece del texto -- nunca se enseña con el "$" de otra divisa como si fuera USD."""
    out = fund_mod._convertir_financieros_a_usd(_info_twd(), db)
    assert "totalRevenue" not in out

    texto = fund_mod._fundamentals_text(_info_twd(), db=db)
    assert "Revenue" not in texto


def test_moneda_usd_o_sin_db_no_toca_nada(db) -> None:
    info_usd = {**_info_twd(), "financialCurrency": "USD"}
    assert fund_mod._convertir_financieros_a_usd(info_usd, db) == info_usd
    # Sin sesión real (scripts de reconstrucción sueltos): mismo comportamiento de siempre.
    assert fund_mod._convertir_financieros_a_usd(_info_twd(), None) == _info_twd()


def test_fundamentals_text_muestra_el_valor_ya_convertido(db) -> None:
    db.add(FxRate(synced_at=datetime.now(UTC), currency_code="TWD", usd_per_unit=0.0315))
    db.commit()

    texto = fund_mod._fundamentals_text(_info_twd(), db=db)
    # 4.44T NTD * 0.0315 = 139.88B USD, no los 4.44T (billones) que salían con la divisa sin
    # convertir.
    assert "Revenue: $139.88B" in texto


def test_valores_crudos_tambien_convierte(db) -> None:
    """Bug real (17-sep-2026): lo persistido en `metricas` se quedaba en la
    divisa nativa mientras el texto que vio el LLM ya iba en USD -- dos fuentes de verdad
    distintas del mismo escaneo."""
    db.add(FxRate(synced_at=datetime.now(UTC), currency_code="TWD", usd_per_unit=0.0315))
    db.commit()

    crudos = fund_mod._valores_crudos(_info_twd(), db)
    assert crudos["totalRevenue"] == pytest.approx(4_440_492_343_296.0 * 0.0315)


def test_convertir_marca_financial_currency_a_usd_para_evitar_doble_conversion(db) -> None:
    """Sin esto, `foto_reciente()` reconstruye desde lo YA convertido y vuelve a llamar
    `_convertir_financieros_a_usd` -- si `financialCurrency` se quedara en "TWD", aplicaría la
    tasa una segunda vez sobre un valor que ya no la necesita."""
    db.add(FxRate(synced_at=datetime.now(UTC), currency_code="TWD", usd_per_unit=0.0315))
    db.commit()

    out = fund_mod._convertir_financieros_a_usd(_info_twd(), db)
    assert out["financialCurrency"] == "USD"

    # Relectura: con la divisa ya marcada como USD, una segunda pasada no debe tocar nada.
    otra_vez = fund_mod._convertir_financieros_a_usd(out, db)
    assert otra_vez["totalRevenue"] == out["totalRevenue"]


def _info_ev_roto() -> dict:
    """Mismo patrón real que SK hynix (17-sep-2026): EV negativo que no cuadra ni convertido
    bien -- dato roto aguas arriba en yfinance, no un problema de escala de divisa."""
    return {
        "financialCurrency": "KRW",
        "currency": "USD",
        "marketCap": 1_300_000_000_000.0,          # ya en USD
        "enterpriseValue": -65_000_000_000_000.0,  # KRW crudo, incluso convertido no cuadra
        "totalCash": 88_000_000_000_000.0,
        "totalDebt": 21_000_000_000_000.0,
        "enterpriseToRevenue": -0.34,
        "enterpriseToEbitda": -0.46,
    }


def test_guardarrail_omite_ev_que_no_cuadra_tras_convertir(db) -> None:
    # Una sola divisa (USD/USD) con el EV roto de verdad: el guardarraíl lo omite.
    # (Con divisas mezcladas el EV ya se recompone desde las piezas, ver `_corregir_ev_mezclado`.)
    info = {
        "financialCurrency": "USD", "currency": "USD",
        "marketCap": 1_300_000_000_000.0,
        "enterpriseValue": -65_000_000_000.0,
        "totalCash": 88_000_000_000.0, "totalDebt": 21_000_000_000.0,
        "enterpriseToRevenue": -0.34, "enterpriseToEbitda": -0.46,
    }
    out = fund_mod._convertir_financieros_a_usd(info, db)
    assert "enterpriseValue" not in out
    assert "enterpriseToRevenue" not in out
    assert "enterpriseToEbitda" not in out
    # El resto de campos SÍ se quedan -- el guardarraíl es solo para el EV roto.
    assert out["totalCash"] == 88_000_000_000.0


def test_guardarrail_no_toca_un_ev_que_sí_cuadra(db) -> None:
    db.add(FxRate(synced_at=datetime.now(UTC), currency_code="TWD", usd_per_unit=0.0315))
    db.commit()

    info = {
        "financialCurrency": "TWD",
        "currency": "USD",
        "marketCap": 900_000_000_000.0,
        "enterpriseValue": 28_571_428_571_428.6,  # ~900B USD tras convertir, cuadra con mcap
        "totalCash": 0.0,
        "totalDebt": 0.0,
    }
    out = fund_mod._convertir_financieros_a_usd(info, db)
    assert out["enterpriseValue"] == pytest.approx(900_000_000_000.0, rel=0.01)


# --- Ratios que mezclan divisa de cotizacion y financiera (bug medido 26-dic-2026):
# `priceToSalesTrailing12Months` de Yahoo = marketCap (en `currency`) / revenue (en
# `financialCurrency`): con divisas distintas sale dividido por la tasa de cambio entera
# (TSM 0,38 en vez de 12,46). P/B y los por-accion llegan en la divisa de los estados con
# una base por accion que no se puede verificar (ADR/clases): fuera, no adivinados.

def _info_mixta() -> dict:
    return {
        **_info_twd(),
        "priceToSalesTrailing12Months": 0.383,     # 900e9 USD / 4.44e12 NTD, tal cual Yahoo
        "priceToBook": 70.18,
        "bookValue": 5.21,
        "revenuePerShare": 119.19,
        "totalCashPerShare": 96.81,
        "trailingAnnualDividendRate": 28.0,
        "trailingAnnualDividendYield": 0.0792,
        "trailingPE": 22.94,                       # EPS ya en USD: el P/E no se toca
        "enterpriseToRevenue": 6.5,                # dentro de la misma divisa: no se toca
        "totalCash": 3_436_000_000_000.0,
    }


def test_ps_se_recalcula_desde_totales_en_usd(db) -> None:
    db.add(FxRate(synced_at=datetime.now(UTC), currency_code="TWD", usd_per_unit=0.0315))
    db.commit()
    out = fund_mod._convertir_financieros_a_usd(_info_mixta(), db)
    esperado = 900_000_000_000.0 / (4_440_492_343_296.0 * 0.0315)
    assert out["priceToSalesTrailing12Months"] == pytest.approx(esperado)
    assert out["priceToSalesTrailing12Months"] > 6.0  # el 0,383 de Yahoo era la mezcla


def test_campos_por_accion_se_omiten_si_las_divisas_difieren(db) -> None:
    db.add(FxRate(synced_at=datetime.now(UTC), currency_code="TWD", usd_per_unit=0.0315))
    db.commit()
    out = fund_mod._convertir_financieros_a_usd(_info_mixta(), db)
    for campo in ("priceToBook", "bookValue", "revenuePerShare", "totalCashPerShare",
                  "trailingAnnualDividendRate", "trailingAnnualDividendYield"):
        assert campo not in out, campo
    # El P/E no mezcla (EPS en divisa de cotizacion): se queda. El ratio EV sin EV de
    # Yahoo no puede recomponerse: se omite junto a los demas mezclados.
    assert out["trailingPE"] == 22.94
    assert "enterpriseToRevenue" not in out


def test_skhx_el_factor_krw_tambien_se_recalcula(db) -> None:
    db.add(FxRate(synced_at=datetime.now(UTC), currency_code="KRW", usd_per_unit=0.00072))
    db.commit()
    info = {
        "financialCurrency": "KRW", "currency": "USD",
        "marketCap": 899_000_000_000.0, "totalRevenue": 280_000_000_000_000.0,
        "priceToSalesTrailing12Months": 0.0033, "priceToBook": 3.9, "bookValue": 32.67,
    }
    out = fund_mod._convertir_financieros_a_usd(info, db)
    assert out["priceToSalesTrailing12Months"] == pytest.approx(
        899_000_000_000.0 / (280_000_000_000_000.0 * 0.00072))
    assert "priceToBook" not in out and "bookValue" not in out


def test_domestica_no_cambia_nada(db) -> None:
    info = {**_info_mixta(), "financialCurrency": "USD"}
    out = fund_mod._convertir_financieros_a_usd(info, db)
    assert out["priceToSalesTrailing12Months"] == 0.383
    assert out["priceToBook"] == 70.18
    assert out["bookValue"] == 5.21


def test_sin_tasa_de_la_divisa_el_ps_se_omite_no_se_ensena_la_mezcla(db) -> None:
    # Sin FxRate de TWD: revenue se omite (ya hoy) y el P/S mezclado tambien.
    out = fund_mod._convertir_financieros_a_usd(_info_mixta(), db)
    assert "priceToSalesTrailing12Months" not in out
    assert "priceToBook" not in out


def test_sin_revenue_no_hay_ps_pero_el_resto_se_conserva(db) -> None:
    db.add(FxRate(synced_at=datetime.now(UTC), currency_code="TWD", usd_per_unit=0.0315))
    db.commit()
    info = {k: v for k, v in _info_mixta().items() if k != "totalRevenue"}
    out = fund_mod._convertir_financieros_a_usd(info, db)
    assert "priceToSalesTrailing12Months" not in out


def test_misma_divisa_no_pierde_el_pb_aunque_la_tasa_se_mueva(db) -> None:
    # Local en TWD (cotiza y reporta en TWD): aunque el P/S recalculado difiera del
    # guardado (la capitalizacion USD se recalcula con la tasa de hoy y el revenue se
    # convirtio con la de captura), manda el codigo de divisa: nada se toca.
    db.add(FxRate(synced_at=datetime.now(UTC), currency_code="TWD", usd_per_unit=0.0315))
    db.commit()
    info = {**_info_mixta(), "currency": "TWD"}
    out = fund_mod._convertir_financieros_a_usd(info, db)
    assert out["priceToBook"] == 70.18
    assert out["priceToSalesTrailing12Months"] == 0.383


def test_ev_mezclado_se_recompone_desde_piezas_en_usd(db) -> None:
    # CP: Yahoo suma capitalizacion en USD + deuda en CAD; el EV guardado convierte esa
    # suma mezclada (76,58B) en vez del EV en USD (99,11B). Se recompone de las piezas.
    db.add(FxRate(synced_at=datetime.now(UTC), currency_code="CAD", usd_per_unit=0.73))
    db.commit()
    info = {
        "financialCurrency": "CAD", "currency": "USD",
        "marketCap": 80_000_000_000.0,                      # USD
        "totalDebt": 40_000_000_000.0,                      # CAD -> 29.2B USD
        "totalCash": 4_000_000_000.0,                       # CAD -> 2.92B USD
        "totalRevenue": 20_000_000_000.0,                   # CAD -> 14.6B USD
        "ebitda": 8_000_000_000.0,                          # CAD -> 5.84B USD
        "enterpriseValue": 76_580_000_000.0,                # lo que guardo Yahoo, mezclado
        "enterpriseToRevenue": 5.24, "enterpriseToEbitda": 13.1,
        "priceToSalesTrailing12Months": 0.2,
    }
    out = fund_mod._convertir_financieros_a_usd(info, db)
    ev_esperado = 80_000_000_000.0 + 40_000_000_000.0 * 0.73 - 4_000_000_000.0 * 0.73
    assert out["enterpriseValue"] == pytest.approx(ev_esperado)
    assert out["enterpriseToRevenue"] == pytest.approx(ev_esperado / (20_000_000_000.0 * 0.73))
    assert out["enterpriseToEbitda"] == pytest.approx(ev_esperado / (8_000_000_000.0 * 0.73))


def test_ev_mezclado_sin_una_pieza_se_omite_entero(db) -> None:
    db.add(FxRate(synced_at=datetime.now(UTC), currency_code="CAD", usd_per_unit=0.73))
    db.commit()
    info = {
        "financialCurrency": "CAD", "currency": "USD",
        "marketCap": 80_000_000_000.0, "totalRevenue": 20_000_000_000.0,
        "enterpriseValue": 76_580_000_000.0, "enterpriseToRevenue": 5.24,
        "priceToSalesTrailing12Months": 0.2,
    }
    out = fund_mod._convertir_financieros_a_usd(info, db)
    assert "enterpriseValue" not in out
    assert "enterpriseToRevenue" not in out


def test_sin_ev_de_yahoo_no_se_inventa_uno(db) -> None:
    db.add(FxRate(synced_at=datetime.now(UTC), currency_code="CAD", usd_per_unit=0.73))
    db.commit()
    info = {
        "financialCurrency": "CAD", "currency": "USD",
        "marketCap": 80_000_000_000.0, "totalDebt": 40_000_000_000.0,
        "totalCash": 4_000_000_000.0, "totalRevenue": 20_000_000_000.0,
        "priceToSalesTrailing12Months": 0.2,
    }
    out = fund_mod._convertir_financieros_a_usd(info, db)
    assert "enterpriseValue" not in out


def test_relectura_de_foto_guardada_recalcula_sin_escribir(db) -> None:
    """Foto YA guardada con el P/S mezclado: al leerla (sin escribir en la BD) el escaneo
    ve el P/S recalculado desde los totales en USD y sin los campos por accion."""
    from app.screener.fundamentals import NameData

    db.add(FxRate(synced_at=datetime.now(UTC), currency_code="TWD", usd_per_unit=0.0315))
    db.commit()
    # Lo que quedo persistido ANTES del arreglo: totales convertidos, ratio mezclado.
    datos = NameData(
        ticker="TSM", sector="Technology", industry="Semiconductors", price=365.0,
        fundamentals_text="", technical_text="", market_cap=900_000_000_000.0,
        currency="USD", name="TSM",
        fundamentales_crudos={
            "totalRevenue": 4_440_492_343_296.0 * 0.0315,
            "financialCurrency": "USD",
            "priceToSalesTrailing12Months": 0.383, "priceToBook": 70.18, "bookValue": 5.21,
            "revenuePerShare": 119.19, "trailingAnnualDividendRate": 28.0,
            "enterpriseValue": 950_000_000_000.0, "enterpriseToRevenue": 6.8,
            "totalDebt": 60_000_000_000.0, "totalCash": 110_000_000_000.0,
        },
    )
    fund_mod.foto_guardar(db, "TSM", datos)
    got = fund_mod.foto_reciente(db, "TSM")
    assert got is not None
    esperado = 900_000_000_000.0 / (4_440_492_343_296.0 * 0.0315)
    assert got.fundamentales_crudos["priceToSalesTrailing12Months"] == pytest.approx(esperado)
    assert f"{esperado:.2f}" in got.fundamentals_text
    for campo in ("priceToBook", "bookValue", "revenuePerShare", "trailingAnnualDividendRate"):
        assert campo not in got.fundamentales_crudos, campo
    # El EV guardado tambien venia mezclado: se recompone de las piezas ya en USD.
    ev_esperado = 900_000_000_000.0 + 60_000_000_000.0 - 110_000_000_000.0
    assert got.fundamentales_crudos["enterpriseValue"] == pytest.approx(ev_esperado)
    assert got.fundamentales_crudos["enterpriseToRevenue"] == pytest.approx(
        ev_esperado / (4_440_492_343_296.0 * 0.0315))


def test_cotizacion_no_usd_se_comporta_como_en_main(db) -> None:
    # Fuera del alcance (solo cotizadas en USD): GBP de cotizacion con estados en USD
    # no se toca -- ni P/S ni P/B, aunque las divisas difieran.
    db.add(FxRate(synced_at=datetime.now(UTC), currency_code="GBP", usd_per_unit=1.27))
    db.commit()
    info = {
        "financialCurrency": "USD", "currency": "GBP",
        "marketCap": 226_000_000_000.0, "totalRevenue": 50_000_000_000.0,
        "priceToSalesTrailing12Months": 4.52, "priceToBook": 2.0, "bookValue": 9.0,
        "enterpriseValue": 300_000_000_000.0, "enterpriseToRevenue": 6.0,
    }
    out = fund_mod._convertir_financieros_a_usd(info, db)
    assert out["priceToSalesTrailing12Months"] == 4.52
    assert out["priceToBook"] == 2.0
    assert out["bookValue"] == 9.0
    assert out["enterpriseValue"] == 300_000_000_000.0


def test_sin_tasa_se_omite_todo_lo_mezclado_junto(db) -> None:
    # Sin FxRate de CAD: nada queda a medias convertido -- ni P/S ni EV ni ratios ni P/B.
    info = {
        "financialCurrency": "CAD", "currency": "USD",
        "marketCap": 80_000_000_000.0, "totalRevenue": 20_000_000_000.0,
        "totalDebt": 40_000_000_000.0, "totalCash": 4_000_000_000.0, "ebitda": 8e9,
        "enterpriseValue": 76_580_000_000.0, "enterpriseToRevenue": 5.24,
        "enterpriseToEbitda": 13.1, "priceToSalesTrailing12Months": 0.2,
        "priceToBook": 2.5, "bookValue": 10.0, "revenuePerShare": 30.0,
    }
    out = fund_mod._convertir_financieros_a_usd(info, db)
    for campo in ("priceToSalesTrailing12Months", "priceToBook", "bookValue",
                  "revenuePerShare", "enterpriseValue", "enterpriseToRevenue",
                  "enterpriseToEbitda"):
        assert campo not in out, campo


def test_banco_mezclado_sin_ev_de_yahoo_sigue_sin_ev(db) -> None:
    db.add(FxRate(synced_at=datetime.now(UTC), currency_code="CAD", usd_per_unit=0.73))
    db.commit()
    info = {
        "financialCurrency": "CAD", "currency": "USD",
        "marketCap": 80_000_000_000.0, "totalDebt": 400_000_000_000.0,
        "totalCash": 50_000_000_000.0, "totalRevenue": 20_000_000_000.0,
        "priceToSalesTrailing12Months": 0.2, "priceToBook": 1.1,
    }
    out = fund_mod._convertir_financieros_a_usd(info, db)
    assert "enterpriseValue" not in out
    assert "priceToBook" not in out  # la mezcla se quita igual, sin inventar el EV


# --- 26-dic-2026: las tasas pararon el 19-oct porque la lista diaria quedo vacia -------


@pytest.fixture(autouse=True)
def _sin_red_de_yahoo(monkeypatch):
    """Ningun test de este archivo toca la red: la sesion del scraper es None salvo que
    el propio test la sustituya. Tambien se reinicia el estado de fx entre tests."""
    from app.screener import fx as fx_mod

    monkeypatch.setattr(fund_mod, "_scraper_session", lambda: None)
    fx_mod._intentadas.clear()
    fx_mod._REVISADO_EN = None
    fx_mod._ULTIMO_INTENTO = None
    yield
    fx_mod._intentadas.clear()
    fx_mod._REVISADO_EN = None
    fx_mod._ULTIMO_INTENTO = None


def _foto_reciente(db, *, financial_currency="USD", currency="USD", metricas=None) -> None:
    from app.models import FundamentalsSnapshot

    db.add(FundamentalsSnapshot(
        ticker="TSM", name="TSMC", sector="Tech", industry="Semi",
        price=200.0, market_cap=900e9, captured_at=datetime.now(UTC),
        currency=currency, financial_currency=financial_currency,
        metricas=metricas or {"totalRevenue": 1.0}))
    db.commit()


def test_la_lista_diaria_lee_la_divisa_original_de_la_foto(db) -> None:
    # La causa del paron: desde el 17-sep la columna guarda la marca USD y la lista
    # diaria se vacio. Con la divisa original en `metricas`, la lista la encuentra.
    from app.screener import fx as fx_mod

    _foto_reciente(db, metricas={"financialCurrencyOriginal": "KRW", "totalRevenue": 1.0})
    assert "KRW" in fx_mod._divisas_activas(db)


def test_la_lista_diaria_incluye_lo_que_ya_hay_en_fx_rate(db) -> None:
    # Aunque ninguna foto reciente traiga divisas, lo ya sincronizado se sigue pidiendo:
    # la lista nunca puede vaciarse a si misma.
    from app.screener import fx as fx_mod

    db.add(FxRate(synced_at=datetime.now(UTC), currency_code="JPY", usd_per_unit=0.0067))
    db.commit()
    assert fx_mod._divisas_activas(db) == ["JPY"]


def test_la_divisa_original_queda_en_las_metricas_y_la_marca_en_su_sitio(db) -> None:
    db.add(FxRate(synced_at=datetime.now(UTC), currency_code="TWD", usd_per_unit=0.0315))
    db.commit()
    crudas = fund_mod._valores_crudos(_info_twd(), db)
    assert crudas["financialCurrencyOriginal"] == "TWD"   # el hecho: estados en TWD
    assert crudas["financialCurrency"] == "USD"           # la marca: ya convertido


def test_el_prompt_de_jev_no_cambia_ni_muestra_la_clave_nueva(db) -> None:
    db.add(FxRate(synced_at=datetime.now(UTC), currency_code="TWD", usd_per_unit=0.0315))
    db.commit()
    texto = fund_mod._fundamentals_text(_info_twd(), db=db)
    assert "financialCurrencyOriginal" not in texto
    assert "Financial currency: USD" in texto  # la marca de siempre, intacta
    # Y para una empresa de EE. UU. el texto es el mismo con y sin sesion.
    de_eeuu = {**_info_twd(), "financialCurrency": "USD", "totalRevenue": 100.0}
    assert (fund_mod._fundamentals_text(de_eeuu, db=db)
            == fund_mod._fundamentals_text(de_eeuu))


def test_divisa_nueva_en_captura_se_pide_una_sola_vez_por_divisa(db, monkeypatch) -> None:
    # Sin tasa de KRW en BD: la primera empresa con estados en KRW la pide en esta misma
    # captura; la segunda ya la encuentra escrita. Una peticion, no una por empresa.
    from app.screener import fx as fx_mod
    from app.screener import yahoo_scraper

    llamadas: list[list[str]] = []

    def tasas_falsas(s, crumb, divisas):  # noqa: ANN001
        llamadas.append(list(divisas))
        return {"KRW": 0.001}

    monkeypatch.setattr(fund_mod, "_scraper_session", lambda: (object(), "crumb"))
    monkeypatch.setattr(yahoo_scraper, "tasas_de_cambio", tasas_falsas)
    monkeypatch.setattr(fx_mod, "_divisas_activas", lambda db_: [])

    info = {"financialCurrency": "KRW", "currency": "USD", "totalRevenue": 1_000_000.0}
    out1 = fund_mod._convertir_financieros_a_usd(info, db)
    out2 = fund_mod._convertir_financieros_a_usd(info, db)
    assert out1["totalRevenue"] == pytest.approx(1_000.0)
    assert out2["totalRevenue"] == pytest.approx(1_000.0)
    assert llamadas == [["KRW"]]


def test_sin_yahoo_la_captura_sigue_sin_la_tasa(db, monkeypatch) -> None:
    # Yahoo caido (la peticion explota): la captura continua y el campo se omite.
    from app.screener import fx as fx_mod
    from app.screener import yahoo_scraper

    def tasas_rotas(s, crumb, divisas):  # noqa: ANN001
        raise RuntimeError("yahoo caido")

    monkeypatch.setattr(fund_mod, "_scraper_session", lambda: (object(), "crumb"))
    monkeypatch.setattr(yahoo_scraper, "tasas_de_cambio", tasas_rotas)
    monkeypatch.setattr(fx_mod, "_divisas_activas", lambda db_: ["KRW"])
    info = {"financialCurrency": "KRW", "currency": "USD", "totalRevenue": 1_000_000.0}
    out = fund_mod._convertir_financieros_a_usd(info, db)
    assert "totalRevenue" not in out


def test_una_tasa_de_ocho_dias_ya_no_se_usa(db) -> None:
    from datetime import timedelta

    db.add(FxRate(synced_at=datetime.now(UTC) - timedelta(days=8),
                  currency_code="TWD", usd_per_unit=0.0315))
    db.commit()
    out = fund_mod._convertir_financieros_a_usd(_info_twd(), db)
    assert "totalRevenue" not in out  # vencida: se omite, no se convierte con ella


def test_una_tasa_de_seis_dias_todavia_se_usa(db) -> None:
    from datetime import timedelta

    db.add(FxRate(synced_at=datetime.now(UTC) - timedelta(days=6),
                  currency_code="TWD", usd_per_unit=0.0315))
    db.commit()
    out = fund_mod._convertir_financieros_a_usd(_info_twd(), db)
    assert out["totalRevenue"] == pytest.approx(4_440_492_343_296.0 * 0.0315)


def test_la_tasa_de_hoy_no_se_vuelve_a_pedir(db, monkeypatch) -> None:
    from app.screener import fx as fx_mod
    from app.screener import yahoo_scraper

    llamadas: list[list[str]] = []
    monkeypatch.setattr(fund_mod, "_scraper_session", lambda: (object(), "crumb"))
    monkeypatch.setattr(yahoo_scraper, "tasas_de_cambio",
                        lambda s, crumb, d: llamadas.append(d) or {})
    monkeypatch.setattr(fx_mod, "_divisas_activas", lambda db_: ["KRW"])
    db.add(FxRate(synced_at=datetime.now(UTC), currency_code="KRW", usd_per_unit=0.001))
    db.commit()
    info = {"financialCurrency": "KRW", "currency": "USD", "totalRevenue": 1_000_000.0}
    out = fund_mod._convertir_financieros_a_usd(info, db)
    assert out["totalRevenue"] == pytest.approx(1_000.0)
    assert llamadas == []


def test_foto_guardada_con_original_php_pierde_el_pb_aunque_no_haya_ps(db) -> None:
    # PHI/BCH/BSAC: sin P/S guardado el factor no puede delatar la mezcla; el codigo
    # guardado si. Una foto vieja sin codigo y sin P/S conserva su pb (sin prueba).
    fila = type("Fila", (), {"currency": "USD", "financial_currency": "USD",
                             "market_cap": 10e9, "pe_trailing": 8.0, "pe_forward": 7.0,
                             "market_cap_usd": 10e9})()
    nuevas = fund_mod._reponer_claves_repetidas(
        {"financialCurrencyOriginal": "PHP", "priceToBook": 3.1, "totalRevenue": 5e9}, fila)
    assert "priceToBook" not in nuevas
    viejas = fund_mod._reponer_claves_repetidas(
        {"priceToBook": 3.1, "totalRevenue": 5e9}, fila)
    assert viejas["priceToBook"] == 3.1


def test_la_original_sobrevive_a_foto_guardar_y_a_la_relectura(db) -> None:
    # El viaje completo: capturar convierte y guarda la original en `metricas`; al releer,
    # la marca USD impide la doble conversion y la original sigue ahi para la mezcla.
    from app.screener.fundamentals import NameData

    db.add(FxRate(synced_at=datetime.now(UTC), currency_code="TWD", usd_per_unit=0.0315))
    db.commit()
    crudas = fund_mod._valores_crudos({**_info_twd(), "priceToBook": 2.7}, db)
    datos = NameData(
        ticker="TSM", sector="Tech", industry="Semi", price=200.0,
        fundamentals_text="- Revenue: $139.86B", technical_text="",
        market_cap=900e9, news=[], earnings_text="", name="TSMC",
        pe_trailing=20.0, pe_forward=18.0, high_52w=220.0, low_52w=150.0,
        fundamentales_crudos=crudas)
    fund_mod.foto_guardar(db, "TSM", datos)
    leido = fund_mod.foto_reciente(db, "TSM")
    assert leido is not None
    assert leido.fundamentales_crudos["financialCurrencyOriginal"] == "TWD"
    # Sin doble conversion: el revenue releido es el ya convertido, una sola vez.
    assert leido.fundamentales_crudos["totalRevenue"] == pytest.approx(
        4_440_492_343_296.0 * 0.0315)
    # Y el P/B mezclado no sobrevive a la relectura.
    assert "priceToBook" not in leido.fundamentales_crudos


def test_aviso_admin_si_las_tasas_llevan_mas_de_48_horas(db, monkeypatch) -> None:
    from datetime import timedelta

    from app import avisos_admin
    from app.screener import fx as fx_mod

    guardados: list[tuple] = []
    monkeypatch.setattr(avisos_admin, "guardar",
                        lambda tipo, datos, filas=(): guardados.append((tipo, datos)))
    monkeypatch.setattr(fx_mod, "_ya_avisado_hoy", lambda: False)
    db.add(FxRate(synced_at=datetime.now(UTC) - timedelta(days=3),
                  currency_code="KRW", usd_per_unit=0.001))
    db.commit()
    assert fx_mod.avisar_tasas_atrasadas(db) is True
    assert guardados and guardados[0][0] == "fx_tasas_atrasadas"
    # El mismo dia no se repite; y con tasas frescas tampoco hace falta.
    monkeypatch.setattr(fx_mod, "_ya_avisado_hoy", lambda: True)
    assert fx_mod.avisar_tasas_atrasadas(db) is False
    assert len(guardados) == 1


# --- Correcciones de la revision: frescura por divisa activa y caducidad de intentos ---


def _tasa(db, codigo: str, dias: float) -> None:
    from datetime import timedelta

    db.add(FxRate(synced_at=datetime.now(UTC) - timedelta(days=dias),
                  currency_code=codigo, usd_per_unit=0.001))
    db.commit()


def test_asegurar_resincroniza_si_una_activa_va_atras(db, monkeypatch) -> None:
    # Mirar solo la tasa mas reciente de cualquier divisa deja pasar el paron en silencio:
    # aqui KRW es de hoy pero JPY lleva 2 dias: hay que resincronizar.
    from app.screener import fx as fx_mod

    llamadas: list[int] = []
    monkeypatch.setattr(fx_mod, "sincronizar", lambda db_: llamadas.append(1) or {})
    _tasa(db, "KRW", 0)
    _tasa(db, "JPY", 2)
    fx_mod.asegurar_tasas(db)
    assert llamadas == [1]


def test_asegurar_no_resincroniza_por_una_retirada(db, monkeypatch) -> None:
    # Con fotos recientes que SI guardan original, una divisa que ninguna foto reciente
    # usa (KRW a 40 dias) no es requerida: ni resync al capturar ni aviso.
    from app import avisos_admin
    from app.screener import fx as fx_mod

    llamadas: list[int] = []
    monkeypatch.setattr(fx_mod, "sincronizar", lambda db_: llamadas.append(1) or {})
    monkeypatch.setattr(avisos_admin, "guardar", lambda tipo, datos, filas=(): None)
    monkeypatch.setattr(fx_mod, "_ya_avisado_hoy", lambda: False)
    _tasa(db, "JPY", 0)
    _tasa(db, "KRW", 130)
    _foto_reciente(db, metricas={"financialCurrencyOriginal": "JPY", "totalRevenue": 1.0})
    fx_mod.asegurar_tasas(db)
    assert llamadas == []
    assert fx_mod.avisar_tasas_atrasadas(db) is False


def test_el_aviso_lista_solo_las_divisas_atrasadas(db, monkeypatch) -> None:
    from app import avisos_admin
    from app.screener import fx as fx_mod

    guardados: list[tuple] = []
    monkeypatch.setattr(avisos_admin, "guardar",
                        lambda tipo, datos, filas=(): guardados.append((tipo, datos)))
    monkeypatch.setattr(fx_mod, "_ya_avisado_hoy", lambda: False)
    _tasa(db, "KRW", 0)
    _tasa(db, "JPY", 3)
    assert fx_mod.avisar_tasas_atrasadas(db) is True
    assert guardados[0][1]["divisas"] == ["JPY"]


def test_sin_ninguna_activa_reciente_el_aviso_lista_todas(db, monkeypatch) -> None:
    # El arranque tras el paron: todo lo de `fx_rate` pasa de 35 dias. Si la sync no
    # lo arregla, se avisa con los codigos en vez de callar como antes.
    from app import avisos_admin
    from app.screener import fx as fx_mod

    guardados: list[tuple] = []
    monkeypatch.setattr(avisos_admin, "guardar",
                        lambda tipo, datos, filas=(): guardados.append((tipo, datos)))
    monkeypatch.setattr(fx_mod, "_ya_avisado_hoy", lambda: False)
    _tasa(db, "KRW", 40)
    _tasa(db, "JPY", 50)
    assert fx_mod.avisar_tasas_atrasadas(db) is True
    assert guardados[0][1]["divisas"] == ["JPY", "KRW"]


def test_el_intento_de_pedir_una_tasa_caduca_a_la_hora(db, monkeypatch) -> None:
    # Un fallo de Yahoo no puede bloquear la divisa hasta el reinicio del proceso:
    # dentro de la hora no se repite (una peticion por captura); pasada, si.
    from datetime import timedelta

    from app.screener import fx as fx_mod
    from app.screener import yahoo_scraper

    llamadas: list[list[str]] = []
    monkeypatch.setattr(fund_mod, "_scraper_session", lambda: (object(), "crumb"))
    monkeypatch.setattr(yahoo_scraper, "tasas_de_cambio",
                        lambda s, crumb, d: llamadas.append(list(d)) or {"KRW": 0.001})
    fx_mod._intentadas["KRW"] = datetime.now(UTC) - timedelta(minutes=10)
    assert fx_mod.pedir_tasa(db, "KRW") is None
    assert llamadas == []
    fx_mod._intentadas["KRW"] = datetime.now(UTC) - timedelta(hours=2)
    assert fx_mod.pedir_tasa(db, "KRW") == pytest.approx(0.001)
    assert llamadas == [["KRW"]]


# --- Revision 1 (no aprobado 76d4cad4): solo mezcla la cotizada en USD -----------------


def test_jpy_cotiza_y_reporta_en_jpy_conserva_las_cifras_de_main() -> None:
    # Sin mezcla (misma divisa a ambos lados) la liga lee la foto tal cual: pb y
    # ev_ebitda guardados, ni recompuestos ni borrados. Con cotizacion USD, la misma
    # foto si se trata como mezclada.
    from app.liga.procesos.datos import _metricas_catalogo

    metricas = {
        "financialCurrencyOriginal": "JPY", "priceToBook": 2.0, "enterpriseToEbitda": 8.0,
        "priceToSalesTrailing12Months": 1.0, "totalRevenue": 10e9, "ebitda": 5e9,
        "totalDebt": 20e9, "totalCash": 2e9, "enterpriseValue": 58e9,
    }
    en_jpy = _metricas_catalogo(dict(metricas), 100.0, 40e9, moneda_cotizacion="JPY")
    assert en_jpy["pb"] == pytest.approx(2.0)
    assert en_jpy["ev_ebitda"] == pytest.approx(8.0)
    en_usd = _metricas_catalogo(dict(metricas), 100.0, 40e9, moneda_cotizacion="USD")
    assert "pb" not in en_usd  # el P/S guardado no cuadra con los totales: mezcla probada


def test_pedir_tasa_no_confirma_el_trabajo_pendiente_ajeno(db, monkeypatch) -> None:
    # Pedir una tasa escribe la suya con savepoint: lo que otro hilo dejo a medias en la
    # sesion compartida sigue pendiente, sin confirmar.
    from app.screener import fx as fx_mod
    from app.screener import yahoo_scraper

    monkeypatch.setattr(fund_mod, "_scraper_session", lambda: (object(), "crumb"))
    monkeypatch.setattr(yahoo_scraper, "tasas_de_cambio", lambda s, crumb, d: {"KRW": 0.001})
    pendiente = FxRate(synced_at=datetime.now(UTC), currency_code="EUR", usd_per_unit=1.1)
    db.add(pendiente)
    assert fx_mod.pedir_tasa(db, "KRW") == pytest.approx(0.001)
    assert pendiente in db.new  # la sesion compartida ni lo toco
    db.rollback()
    assert db.query(FxRate).filter_by(currency_code="EUR").count() == 0
    assert db.query(FxRate).filter_by(currency_code="KRW").count() == 1  # la suya si quedo


def test_requeridas_es_siempre_la_union_de_los_tres_grupos(db) -> None:
    # Sin originales en ninguna foto: la divisa de cotizacion reciente (BRL, sin fila en
    # fx_rate) y la de tasa a 130 dias (JPY) son requeridas igual que las de fx <120 dias.
    from app.screener import fx as fx_mod

    _foto_reciente(db, currency="BRL", metricas={"totalRevenue": 1.0})
    _foto_reciente(db, currency="JPY", metricas={"totalRevenue": 1.0})
    _tasa(db, "JPY", 130)
    _tasa(db, "KRW", 10)
    assert fx_mod._requeridas(db) == ["BRL", "JPY", "KRW"]


def test_metricas_catalogo_sin_cotizacion_es_como_en_main() -> None:
    # Sin divisa de cotizacion (la via de pantallas, que no la tiene) no se corrige nada:
    # los valores guardados pasan tal cual, como en main.
    from app.liga.procesos.datos import _metricas_catalogo

    metricas = {
        "financialCurrencyOriginal": "CAD", "priceToBook": 2.4891305,
        "enterpriseToEbitda": 12.8, "priceToSalesTrailing12Months": 5.061855,
        "totalRevenue": 11_338_811_405.93541, "ebitda": 5_982_857_637.470822,
        "totalDebt": 18_308_422_194.787533, "totalCash": 282_637_954.20,
        "enterpriseValue": 76_582_822_333.96921,
    }
    datos = _metricas_catalogo(metricas, 93.18, 81_025_114_112.0)
    assert datos["pb"] == pytest.approx(2.4891305)
    assert datos["ev_ebitda"] == pytest.approx(12.8)


def test_parcial_tras_60_dias_avisa_las_que_faltan(db, monkeypatch) -> None:
    # Todas las tasas a 60 dias y Yahoo devuelve solo EUR: el aviso lista las otras seis.
    from datetime import timedelta

    from app import avisos_admin
    from app.screener import fx as fx_mod
    from app.screener import yahoo_scraper

    guardados: list[tuple] = []
    monkeypatch.setattr(avisos_admin, "guardar",
                        lambda tipo, datos, filas=(): guardados.append((tipo, datos)))
    monkeypatch.setattr(fx_mod, "_ya_avisado_hoy", lambda: False)
    monkeypatch.setattr(fund_mod, "_scraper_session", lambda: (object(), "crumb"))
    monkeypatch.setattr(yahoo_scraper, "tasas_de_cambio", lambda s, crumb, d: {"EUR": 1.1})
    for codigo in ("EUR", "GBP", "JPY", "TWD", "KRW", "CAD", "AUD"):
        _tasa(db, codigo, 60)
    from app.models import FundamentalsSnapshot

    db.add(FundamentalsSnapshot(
        ticker="VIEJA", name="Vieja", sector="S", industry="I", price=1.0,
        market_cap=1e9, captured_at=datetime.now(UTC) - timedelta(days=27),
        currency="USD", financial_currency="USD", metricas={"totalRevenue": 1.0}))
    db.commit()
    fx_mod.sincronizar(db)
    assert fx_mod.avisar_tasas_atrasadas(db) is True
    assert guardados[0][1]["divisas"] == ["AUD", "CAD", "GBP", "JPY", "KRW", "TWD"]


def test_recuperacion_completa_tras_el_paron(db, monkeypatch) -> None:
    # Con respuesta completa: una sincronizacion lo arregla todo, sin aviso y sin repetir.
    from app import avisos_admin
    from app.screener import fx as fx_mod
    from app.screener import yahoo_scraper

    guardados: list = []
    monkeypatch.setattr(avisos_admin, "guardar",
                        lambda tipo, datos, filas=(): guardados.append((tipo, datos)))
    monkeypatch.setattr(fx_mod, "_ya_avisado_hoy", lambda: False)
    monkeypatch.setattr(fund_mod, "_scraper_session", lambda: (object(), "crumb"))
    monkeypatch.setattr(yahoo_scraper, "tasas_de_cambio",
                        lambda s, crumb, d: {c: 0.001 for c in d})
    _tasa(db, "KRW", 60)
    _tasa(db, "JPY", 60)
    fx_mod.asegurar_tasas(db)
    assert fx_mod.avisar_tasas_atrasadas(db) is False
    assert guardados == []


def test_captura_larga_con_respuesta_parcial_una_sola_sync(db, monkeypatch) -> None:
    # Una captura que dura mas de 6 minutos no repite la sincronizacion general: tras un
    # intento (aunque Yahoo responda parcial) no hay otro en 6 horas de proceso.
    from datetime import timedelta

    from app.screener import fx as fx_mod

    llamadas: list[int] = []
    monkeypatch.setattr(fx_mod, "sincronizar", lambda db_: llamadas.append(1) or {})
    _tasa(db, "EUR", 0)
    _tasa(db, "JPY", 3)
    fx_mod.asegurar_tasas(db)
    assert llamadas == [1]
    fx_mod._REVISADO_EN = datetime.now(UTC) - timedelta(minutes=10)
    fx_mod.asegurar_tasas(db)
    assert llamadas == [1]  # 10 minutos despues: el freno de 6 h sigue puesto
    fx_mod._ULTIMO_INTENTO = datetime.now(UTC) - timedelta(hours=7)
    fx_mod._REVISADO_EN = None
    fx_mod.asegurar_tasas(db)
    assert llamadas == [1, 1]  # pasadas las 6 h si se reintenta


def test_fallo_total_en_captura_no_repite_y_avisa(db, monkeypatch) -> None:
    # Yahoo caido: la captura sigue, no hay segunda sincronizacion en 6 h, y el aviso
    # del job diario lista la divisa requerida.
    from datetime import timedelta

    from app import avisos_admin
    from app.screener import fx as fx_mod
    from app.screener import yahoo_scraper

    def tasas_rotas(s, crumb, divisas):  # noqa: ANN001
        raise RuntimeError("yahoo caido")

    guardados: list[tuple] = []
    monkeypatch.setattr(avisos_admin, "guardar",
                        lambda tipo, datos, filas=(): guardados.append((tipo, datos)))
    monkeypatch.setattr(fx_mod, "_ya_avisado_hoy", lambda: False)
    monkeypatch.setattr(fund_mod, "_scraper_session", lambda: (object(), "crumb"))
    monkeypatch.setattr(yahoo_scraper, "tasas_de_cambio", tasas_rotas)
    _tasa(db, "KRW", 3)
    fx_mod.asegurar_tasas(db)  # no explota: la captura continua
    fx_mod._REVISADO_EN = datetime.now(UTC) - timedelta(minutes=10)
    fx_mod.asegurar_tasas(db)  # sin reintento dentro de las 6 h
    assert fx_mod.avisar_tasas_atrasadas(db) is True
    assert guardados[0][1]["divisas"] == ["KRW"]
