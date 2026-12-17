"""El porqué con datos para dibujarlo: estado, puesto, regla a regla y última que entra."""

from app.liga.motor.catalogo import CATALOGO_VERSION, EmpresaFoto, regla_por_defecto
from app.liga.motor.seleccion import NotasJev, Receta, diagnosticar, seleccionar


def _receta(**cambios):
    base = dict(
        reglas=[{"clave": "barata", "params": {"per": 25}}, regla_por_defecto("caja_neta")],
        excluidas=(),
        pesos={"negocio": 50, "precio": 0, "deuda": 0, "pronto": 0, "pregunta": 0},
        n_empresas=3, reparto="igual", max_por_sector=0, catalogo_version=CATALOGO_VERSION,
    )
    return Receta(**{**base, **cambios})


def _empresa(ticker, per=10, sector="Technology"):
    return EmpresaFoto(ticker, nombre=ticker.title(), sector=sector, per=per,
                       deuda_total=1, caja_total=2)


def _diagnostico(ticker, empresas, receta, notas=None):
    notas = notas if notas is not None else {
        e.ticker: NotasJev(9 - i, 5, 5, 5) for i, e in enumerate(empresas)}
    return diagnosticar(ticker, seleccionar(empresas, receta, notas), receta)


FOTO = [_empresa("A"), _empresa("B"), _empresa("C"), _empresa("D"), _empresa("E", per=36)]


def test_entra_con_puesto_nota_sobre_cien_y_peso():
    d = _diagnostico("B", FOTO, _receta())
    assert (d.estado, d.puesto, d.n) == ("entra", 2, 3)
    assert d.nota == 88.9
    assert d.peso is not None and d.ultima is None
    assert [r.cumple for r in d.reglas] == [True, True]


def test_bajo_el_corte_trae_la_ultima_que_entra():
    d = _diagnostico("D", FOTO, _receta())
    assert (d.estado, d.puesto) == ("corte", 4)
    assert (d.ultima.ticker, d.ultima.puesto) == ("C", 3)
    assert d.ultima.nota > d.nota


def test_no_cumple_marca_la_regla_y_su_motivo():
    d = _diagnostico("E", FOTO, _receta())
    assert (d.estado, d.puesto, d.peso) == ("regla", None, None)
    assert [r.cumple for r in d.reglas] == [False, True]
    assert d.reglas[0].motivo is not None and d.reglas[1].motivo is None


def test_quitada_fuera_de_la_foto_y_sin_notas():
    assert _diagnostico("A", FOTO, _receta(excluidas=["A"])).estado == "quitada"
    fuera = _diagnostico("ZZZ", FOTO, _receta())
    assert (fuera.estado, fuera.reglas) == ("foto", ())
    assert _diagnostico("A", FOTO, _receta(), notas={}).estado == "sin_dato"


def test_tope_por_sector():
    assert _diagnostico("C", FOTO, _receta(max_por_sector=2)).estado == "sector"
