import pytest

from app.liga.estrategias import catalogo_payload
from app.liga.motor.catalogo import EmpresaFoto, preparar
from app.liga.motor.estilos import ESTILOS, PRESETS
from app.liga.motor.seleccion import validar_receta

PESOS_OPCION_A = {  # negocio, precio, deuda, pronto (tarjeta producto-jev-estilos-iguales)
    "calidad": (50, 20, 20, 10), "maduros": (30, 30, 30, 10), "dividendo": (15, 25, 50, 10),
    "crecimiento": (50, 10, 10, 30), "balance": (10, 25, 50, 15), "castigadas": (10, 50, 25, 15),
    "pequenas": (40, 25, 20, 15), "defensivas": (35, 20, 35, 10),
}


@pytest.mark.parametrize("clave", ESTILOS)
def test_recetas_validan(clave):
    receta = ESTILOS[clave].receta()
    assert validar_receta(receta) == []
    assert receta.catalogo_version == 1
    assert receta.n_empresas == 5 and receta.reparto == "igual"
    assert receta.max_por_sector == 2 and receta.pesos["pregunta"] == 0
    esperados = dict(zip(("negocio", "precio", "deuda", "pronto"), PESOS_OPCION_A[clave],
                         strict=True))
    assert {k: receta.pesos[k] for k in esperados} == esperados
    assert sum(receta.pesos.values()) == 100
    assert all(receta.pesos[k] > 0 for k in esperados)  # sin ceros en las cuatro notas


EMPRESA_SANA = dict(
    ticker="X", nombre="X", sector="Industrials", market_cap_usd=20e9, precio=60, max_52s=100,
    caida_maximo_pct=40, per=12, dividend_yield_pct=4, payout_pct=40, crecimiento_ventas=0.2,
    margen_operativo=0.2, roe=0.2, deuda_total=1e9, caja_total=2e9, ebitda=3e9, fcf_pct=6,
    beta=0.7, liquidez_corriente=2)


@pytest.mark.parametrize(("clave", "cambio"), [
    ("maduros", {"dividend_yield_pct": None}), ("maduros", {"dividend_yield_pct": 0}),
    ("dividendo", {"market_cap_usd": 100e6}), ("castigadas", {"fcf_pct": -3}),
    ("balance", {"liquidez_corriente": 1.1}), ("balance", {"liquidez_corriente": None}),
    ("defensivas", {"sector": "Technology"}), ("defensivas", {"beta": 1.1}),
    ("defensivas", {"dividend_yield_pct": 0}), ("defensivas", {"roe": 0.05}),
    ("defensivas", {"market_cap_usd": 5e9}), ("defensivas", {"deuda_total": 40e9}),
])
def test_las_reglas_cumplen_lo_que_promete_el_estilo(clave, cambio):
    reglas = preparar(ESTILOS[clave].receta().reglas)
    sana = EMPRESA_SANA | ({"sector": "Healthcare"} if clave == "defensivas" else {})
    assert all(r.evaluar(EmpresaFoto(**sana)) is None for r in reglas)
    assert any(r.evaluar(EmpresaFoto(**{**sana, **cambio})) for r in reglas)


def test_una_receta_vieja_guardada_sigue_validando_sin_cambiar():
    """Una estrategia ya creada desde un estilo guarda su receta: los pesos nuevos del catálogo
    no la reescriben, y la suya (los anteriores) sigue siendo válida tal cual."""
    from app.liga.motor.seleccion import Receta

    vieja = Receta(reglas=[{"clave": "rentables", "params": {"roe_pct": 15}},
                           {"clave": "margen", "params": {"margen_pct": 15}},
                           {"clave": "barata", "params": {"per": 25}}],
                   pesos={"negocio": 40, "precio": 20, "deuda": 20, "pronto": 20, "pregunta": 0},
                   n_empresas=5, reparto="igual", max_por_sector=0)
    assert validar_receta(vieja) == []
    assert vieja.pesos["negocio"] == 40 and vieja.max_por_sector == 0


def test_catalogo_ofrece_todos_los_estilos_con_su_receta():
    estilos = catalogo_payload()["estilos"]
    assert [e["clave"] for e in estilos] == list(ESTILOS)
    assert estilos[0]["reglas"] == ESTILOS["calidad"].receta().reglas
    assert estilos[0]["pesos"] == ESTILOS["calidad"].receta().pesos
    assert catalogo_payload()["presets"] == PRESETS


def test_una_app_instalada_no_recibe_estilos_que_no_sabe_nombrar():
    from app.liga.rutas_estrategias import catalogo

    claves = [e["clave"] for e in catalogo()["estilos"]]
    assert "defensivas" not in claves and len(claves) == 7
    assert [e["clave"] for e in catalogo(estilos_nuevos=True)["estilos"]] == list(ESTILOS)


def test_presets_y_recetas_independientes():
    assert len(ESTILOS) == 8
    assert all(sum(p.values()) == 100 for p in PRESETS.values())
    receta = ESTILOS["calidad"].receta()
    receta.reglas[0]["params"]["roe_pct"] = 99
    receta.pesos["negocio"] = 0
    assert ESTILOS["calidad"].receta().reglas[0]["params"] == {"roe_pct": 15}
    assert ESTILOS["calidad"].receta().pesos["negocio"] == 50
