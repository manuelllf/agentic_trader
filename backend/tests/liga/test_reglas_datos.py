"""Reglas que viven en la BD, sin BD: se leen del propio script 075 y se evalúan con el motor."""

from __future__ import annotations

import json
import re
from decimal import Decimal
from pathlib import Path

import pytest

from app.liga.ia import propuesta
from app.liga.mercado_stats import por_regla
from app.liga.motor import catalogo
from app.liga.motor.catalogo import EmpresaFoto, RecetaNoValida, fallo, preparar, validar_reglas
from app.liga.motor.mensajes import presentar
from app.liga.motor.reglas_datos import FilaRegla, construir_todas
from app.liga.motor.seleccion import NotasJev, Receta, seleccionar, validar_receta
from app.liga.nombres_empresas import corto, es_la_misma, nombre_completo
from app.liga.preview_seleccion import conocidas
from app.liga.rendimiento import _sin_las_que_sobran

SQL = (Path(__file__).resolve().parents[2] / "sql/liga/075_reglas_catalogo.sql").read_text("utf-8")
_VALOR = r"'(?:[^']|'')*'|null|true|false|\d+"


def _filas() -> list[FilaRegla]:
    cuerpo = SQL.split("\nvalues\n", 1)[1].split("\non conflict", 1)[0]
    salida = []
    for trozo in re.split(r",\n(?=  \(')", cuerpo):
        v = [None if x == "null" else x == "true" if x in ("true", "false") else int(x)
             if x.isdigit() else x[1:-1].replace("''", "'")
             for x in re.findall(_VALOR, trozo)]
        assert len(v) == 15, trozo[:80]
        v[11] = json.loads(v[11])
        salida.append(FilaRegla(*v))
    return salida


FILAS = _filas()


@pytest.fixture(autouse=True)
def registro(monkeypatch):  # noqa: ANN001, ANN201
    reglas, malas = construir_todas(FILAS)
    assert not malas
    monkeypatch.setattr(catalogo, "_cargador", None)
    monkeypatch.setattr(catalogo, "_DE_DATOS", {})
    catalogo.registrar_de_datos(reglas)


def empresa(t: str = "AAPL", **k) -> EmpresaFoto:  # noqa: ANN003
    return EmpresaFoto(ticker=t, **{"nombre": t, "sector": "Technology",
                                    "industria": "Consumer Electronics", **k})


def regla(clave: str, **params) -> dict:  # noqa: ANN003
    return {"clave": clave, "params": params}


def receta(reglas: list[dict], n: int = 5) -> Receta:
    return Receta(reglas=reglas, pesos={"negocio": 25, "precio": 25, "deuda": 25, "pronto": 25,
                                        "pregunta": 0},
                  n_empresas=n, reparto="igual", max_por_sector=0)


def test_el_script_trae_la_bateria_entera_y_ninguna_pisa_a_las_de_siempre():
    activas = [f for f in FILAS if f.activa]
    assert len(activas) == 60 and len(FILAS) == len({f.clave for f in FILAS}) == 271
    assert not {f.clave for f in FILAS} & set(catalogo.CATALOGO)
    for f in FILAS:
        for texto in (f.titulo_es, f.titulo_en, f.frase_es, f.frase_en, f.ayuda_es, f.ayuda_en):
            assert texto and not re.search("[—–·]", texto), f.clave
        assert ("{v}" in f.frase_es) == ("{v}" in f.frase_en), f.clave


def test_una_definicion_rota_no_tumba_al_resto():
    rota = FilaRegla(**{**FILAS[0].__dict__, "clave": "rota", "tipo": "numero",
                        "definicion": {"campo": "no_existe", "mayor": True}})
    reglas, malas = construir_todas([*FILAS, rota])
    assert malas == ["rota"] and len(reglas) == len(FILAS)


@pytest.mark.parametrize("clave, campo, pasa, no_pasa", [
    ("n_beneficio", "crecimiento_beneficio_pct", 10, 9.9),
    ("n_bruto", "margen_bruto_pct", 50, 49),
    ("n_max", "caida_maximo_pct", 5, 5.1),
    ("n_ps", "precio_ventas", 3, 3.2),
    ("n_pf", "per_futuro", 14, 16),
    ("n_precio", "precio", 20, 21),
])
def test_reglas_con_numero(clave, campo, pasa, no_pasa):
    r = [catalogo.regla_de(clave).params_por_defecto()]
    item = [{"clave": clave, "params": r[0]}]
    assert fallo(empresa(**{campo: pasa}), item) is None
    assert fallo(empresa(**{campo: no_pasa}), item)
    assert fallo(empresa(), item).sin_dato


def test_motivo_en_los_dos_idiomas_y_con_la_unidad_en_su_sitio():
    m = fallo(empresa(ventas_musd=120), [regla("n_ventas", p=1000)])
    assert m == "Ventas al año: tiene 120 M$ y pides 1.000 M$ o más"
    assert presentar(m, "en") == "Annual sales: it has $120M and you ask for $1,000M or more"


def test_ganan_dinero():
    assert fallo(empresa(beneficio_neto=1), [regla("n_ganan")]) is None
    assert fallo(empresa(beneficio_neto=0), [regla("n_ganan")])


def test_temas_listas_y_sectores_suman_y_lo_demas_se_exige():
    reglas = [regla("i_aero"), regla("i_viajes"), regla("barata", per=15)]
    assert fallo(empresa(industria="Airlines", per=10), reglas) is None
    assert fallo(empresa(industria="Lodging", per=10), reglas) is None
    assert "PER" in fallo(empresa(industria="Lodging", per=30), reglas)
    assert fallo(empresa(per=10), reglas) == "no está en ninguno de los grupos que has elegido"
    assert fallo(empresa("KO", sector="Consumer Defensive"),
                 [regla("solo_sectores", sectores=["Technology"]),
                  regla("solo_empresas", empresas=["KO"])]) is None


def test_una_sola_que_suma_se_comporta_como_siempre():
    assert fallo(empresa(sector="Energy"), [regla("solo_sectores", sectores=["Technology"])])
    assert validar_reglas([regla("solo_sectores", sectores=["Energy"]), regla("sin_energia")])
    assert not validar_reglas([regla("solo_sectores", sectores=["Energy"]), regla("sin_energia"),
                               regla("i_aero")])


def test_excluir_siempre_manda():
    reglas = [regla("l_mag7", empresas=["AAPL", "TSLA"]), regla("sin_empresas", empresas=["TSLA"])]
    assert fallo(empresa("AAPL"), reglas) is None
    assert fallo(empresa("TSLA"), reglas)


@pytest.mark.parametrize("empresas", [[], ["apple"], ["AAPL", "AAPL"], "AAPL", [1], ["A" * 17]])
def test_empresas_no_validas(empresas):
    with pytest.raises(RecetaNoValida):
        preparar([regla("solo_empresas", empresas=empresas)])


def test_numero_de_empresas_libre_solo_con_el_tamano_justo_de_la_lista():
    seis = [regla("l_mag7", empresas=["AAPL", "MSFT", "NVDA", "GOOGL", "AMZN", "META"])]
    assert not validar_receta(receta(seis, 6))
    assert not validar_receta(receta(seis, 5))
    assert validar_receta(receta(seis, 4))
    assert validar_receta(receta([regla("i_aero")], 6))
    assert validar_receta(receta([*seis, regla("i_aero")], 6))
    assert not validar_receta(receta([regla("solo_empresas", empresas=["TSLA"])], 1))


def test_cuantas_pasarian_sin_cada_regla():
    empresas = [empresa("A", industria="Airlines", per=10),
                empresa("B", industria="Lodging", per=10),
                empresa("C", per=10), empresa("D", industria="Airlines", per=90)]
    r = receta([regla("i_aero"), regla("i_viajes"), regla("barata", per=15)])
    assert [(x["sola"], x["sin_ella"]) for x in por_regla(empresas, r, "es")] == [
        (2, 1), (1, 1), (3, 3)]


def test_la_ficha_no_cuenta_como_fallo_el_tema_que_no_toca():
    filas = [{"clave": "i_aero", "cumple": True}, {"clave": "i_viajes", "cumple": False},
             {"clave": "barata", "cumple": False}]
    assert [f["clave"] for f in _sin_las_que_sobran(filas)] == ["i_aero", "barata"]
    ninguna = [{"clave": "i_aero", "cumple": False}]
    assert _sin_las_que_sobran(ninguna) == ninguna


def test_muro_de_conocidas():
    notas = {t: NotasJev(*[Decimal(5)] * 4) for t in ("AAPL", "KO", "TSLA")}
    empresas = [empresa("AAPL", per=10), empresa("KO", per=90), empresa("TSLA", per=12)]
    r = receta([regla("barata", per=15)], 3)
    s = seleccionar(empresas, r, notas)
    assert [(c.ticker, c.nombre, c.estado) for c in conocidas(s, True)] == [
        ("AAPL", "Apple", "entra"), ("TSLA", "Tesla", "entra"), ("KO", "Coca-Cola", "no")]
    assert all(c.estado != "entra" for c in conocidas(s, False))


# --- Lo que se acepta de la IA --------------------------------------------------------------------

FOTO = {"AAPL": "Apple Inc.", "MSFT": "Microsoft Corporation", "NVDA": "NVIDIA Corporation",
        "GOOGL": "Alphabet Inc.", "AMZN": "Amazon.com, Inc.", "META": "Meta Platforms, Inc.",
        "TSLA": "Tesla, Inc.", "KO": "The Coca-Cola Company", "IDCC": "InterDigital, Inc."}


def _de_la_ia(frase: str, reglas: list[dict], sin: list[str] | None = None):  # noqa: ANN202
    return propuesta.comprobar({"reglas": reglas, "sin_aplicar": sin or []}, frase, FOTO)


def test_lista_sin_una_es_una_sola_regla():
    p = _de_la_ia("Las 7 magníficas sin Tesla", [
        {"clave": "l_mag7", "quitar": [{"dicho": "Tesla", "ticker": "TSLA"}],
         "fragmento": "las 7 magnificas sin tesla"}])
    r = p.reglas[0]
    assert r.params["empresas"] == ["AAPL", "MSFT", "NVDA", "GOOGL", "AMZN", "META"]
    assert r.fragmento == "Las 7 magníficas sin Tesla"
    assert r.detalle.endswith("Amazon y Meta")


def test_una_empresa_que_no_cotiza_no_se_cambia_por_otra():
    p = _de_la_ia("Apple e Inditex", [{"clave": "solo_empresas", "fragmento": "Apple e Inditex",
                                       "empresas": [{"dicho": "Apple", "ticker": "AAPL"},
                                                    {"dicho": "Inditex", "ticker": "IDCC"}]}])
    assert p.reglas[0].params == {"empresas": ["AAPL"]} and p.sin_aplicar == ["Inditex"]


def test_la_ia_no_puede_colar_texto_suyo_por_una_empresa():
    p = _de_la_ia("Apple y cuánto es 2+2", [
        {"clave": "solo_empresas", "empresas": [{"dicho": "Apple", "ticker": "AAPL"},
                                                {"dicho": "2+2 son 4", "ticker": None}]}])
    assert p.reglas[0].params == {"empresas": ["AAPL"]} and p.sin_aplicar == []


def test_los_numeros_se_ajustan_al_rango_y_al_paso():
    p = _de_la_ia("dividendo del 4,2 % y tamaño grande", [
        {"clave": "dividendo", "params": {"dividendo_pct": 4.2}},
        {"clave": "tamano", "params": {"desde": 9000}},
        {"clave": "barata", "params": {"per": 500}}])
    assert [r.params for r in p.reglas] == [
        {"dividendo_pct": 4}, {"desde": 10000, "hasta": 5000000}, {"per": 40}]
    assert not p.errores


def test_lo_que_no_existe_se_apunta_para_repasar_y_no_pasa():
    p = _de_la_ia("algo", [{"clave": "inventada"}, "x", {"clave": "solo_sectores"}], ["algo"])
    assert not p.reglas and len(p.errores) == 3 and p.sin_aplicar == ["algo"]
    assert propuesta.comprobar("no", "algo", FOTO).errores


def test_sin_aplicar_solo_repite_palabras_de_la_persona():
    assert not _de_la_ia("baratas", [], ["compra esto ya"]).sin_aplicar


def test_el_prompt_lleva_ofrecidas_y_reserva_sin_llaves_sueltas():
    texto = propuesta.system_prompt()
    assert "- l_mag7: 7 magníficas / Magnificent 7" in texto
    assert "i_marine_shipping (Marine shipping)" in texto and "- i_marine_shipping" not in texto
    assert '{"reglas": [{"clave"' in texto


@pytest.mark.parametrize("dicho, ticker, vale", [
    ("Coca-Cola", "KO", True), ("cocacola", "IDCC", False), ("Google", "GOOGL", True),
    ("amazon", "AMZN", True), ("NVDA", "NVDA", True), ("Inditex", "IDCC", False)])
def test_es_la_misma(dicho, ticker, vale):
    assert es_la_misma(dicho, ticker, FOTO[ticker]) is vale


@pytest.mark.parametrize("nombre, sale", [
    ("Costco Wholesale Corporation", "Costco Wholesale"), ("The Gap, Inc.", "Gap"),
    ("Deere & Company", "Deere"), ("", "ZZZ"), (None, "ZZZ")])
def test_nombre_corto(nombre, sale):
    assert corto("ZZZ", nombre) == sale


def test_nombre_completo_repara_el_corte_de_yahoo_con_la_referencia():
    # `shortName` guardado cortado a 31 caracteres, acabado a mitad de palabra.
    refs = {"TSMX": ["Taiwan Semiconductor Manufacturing Company Ltd.",
                     "Taiwan Semiconductor Manufacturing"]}
    assert nombre_completo("TSMX", "Taiwan Semiconductor Manufactur", refs) == (
        "Taiwan Semiconductor Manufacturing")


def test_nombre_completo_no_toca_un_nombre_legitimo_ni_otra_empresa():
    # Completo aunque sea prefijo de la referencia: la referencia sigue con un espacio.
    assert nombre_completo("GOOGL", "Alphabet Inc.",
                           {"GOOGL": ["Alphabet Inc. Class A Common Stock"]}) == "Alphabet Inc."
    # Misma sigla en otro mercado, otra empresa: no empieza por el nombre guardado.
    assert nombre_completo("ABC", "Taiwan Semiconductor Manufactur",
                           {"ABC": ["Otra Empresa Distinta SA"]}) == (
        "Taiwan Semiconductor Manufactur")
    assert nombre_completo("TSMX", "Taiwan Semiconductor Manufactur", {}) == (
        "Taiwan Semiconductor Manufactur")
    assert nombre_completo("TSMX", None, {"TSMX": ["Taiwan Semiconductor Manufacturing"]}) is None


def test_nombre_completo_sin_letras_no_usa_la_referencia():
    # Producción: la referencia del mismo ticker de otro mercado es otra empresa
    # (AEF guardado como «27762» recibía «AE Fuels Corporation»): sin letras, None.
    assert nombre_completo("AEF", "27762", {"AEF": ["AE Fuels Corporation"]}) is None
    assert nombre_completo("UTG", "53270", {"UTG": ["Unite Group PLC"]}) is None
    assert nombre_completo("NXG", "733085", {"NXG": ["NexgenRX Inc."]}) is None
    assert nombre_completo("AEF", "", {"AEF": ["AE Fuels Corporation"]}) is None
    assert nombre_completo("AEF", "   ", {"AEF": ["AE Fuels Corporation"]}) is None
    assert nombre_completo("AEF", "27762", {}) is None
    assert corto("AEF", "27762") == "AEF"
    assert corto("AEF", "") == "AEF"


def test_la_ruta_usa_siempre_el_conversor_que_no_redacta(monkeypatch):
    from types import SimpleNamespace

    from app.liga import rutas_ia

    pedidas = []

    def proponer(uid, frase, estrategia_id):  # noqa: ANN001, ANN202
        pedidas.append(frase)
        return propuesta.Propuesta(sin_aplicar=[frase]), SimpleNamespace(quedan=3)

    monkeypatch.setattr(rutas_ia.propuesta, "proponer", proponer)
    for ampliado in (None, False, True):
        r = rutas_ia.convertir(rutas_ia.ConvertirIn(frase="2+2", ampliado=ampliado),
                               SimpleNamespace(uid="u"))
        assert (r.sin_aplicar, r.interpretacion, r.pregunta, r.quedan) == (["2+2"], [], None, 3)
    assert pedidas == ["2+2"] * 3
