"""La muestra de valoración: 200 llamadas como máximo duro (reintentos incluidos), la rúbrica
nueva con el peg de dos fotos sobre textos distintos, cada respuesta guardada al llegar para
que un reinicio no pague dos veces, y el tope de 0,03 USD que no se puede rebasar."""

from __future__ import annotations

import csv
import importlib.util
import json
from pathlib import Path

import pytest

_RUTA = Path(__file__).resolve().parent.parent / "scripts" / "muestra_valoracion.py"
_spec = importlib.util.spec_from_file_location("muestra_valoracion", _RUTA)
muestra = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(muestra)


def test_el_plan_topa_a_200_llamadas_y_el_tope_real_es_003():
    assert muestra.MAX_LLAMADAS == 200
    assert muestra.LLAMADAS_POR_EMPRESA == 2
    assert muestra.TOPE_USD == 0.03
    assert 100 * muestra.LLAMADAS_POR_EMPRESA * muestra.COSTE_MEDIO_LLAMADA == pytest.approx(0.0242)


def _info(**extra):
    base = {"pegRatio": 1.5, "forwardPE": 12.0, "trailingPE": 18.0, "freeCashflow": 1.0e9,
            "marketCap": 5.0e9, "priceToSalesTrailing12Months": 3.0, "priceToBook": 2.0,
            "enterpriseToEbitda": 9.0, "earningsGrowth": 0.12, "beta": 1.1}
    base.update(extra)
    return base


def _fila(ticker="AAA", **extra):
    info = _info(**extra)
    return {"ticker": ticker, "sector": "Technology", "industry": "Software", "name": "Acme",
            "price": "100", "market_cap_usd": "5000000000", "pe_trailing": "18",
            "pe_forward": "12", "high_52w": "120", "low_52w": "80", "_info": info}


def test_el_pool_exige_peg_en_las_dos_fotos_y_nota_vieja():
    despues = {"AAA": _fila("AAA"), "BBB": _fila("BBB", pegRatio=None),
               "CCC": _fila("CCC"), "DDD": _fila("DDD")}
    antes = {"AAA": _fila("AAA", pegRatio=2.5), "BBB": _fila("BBB", pegRatio=2.5),
             "CCC": _fila("CCC", pegRatio=None), "DDD": _fila("DDD", pegRatio=2.5)}
    viejas = {"AAA": 400, "BBB": 410, "CCC": 420, "DDD": 430}
    assert set(muestra._pool(antes, despues, viejas)) == {"AAA", "DDD"}


def test_los_casos_descartan_textos_iguales_aunque_cambie_el_peg_crudo():
    despues = {"AAA": _fila("AAA", pegRatio=1.501), "BBB": _fila("BBB", pegRatio=1.5)}
    antes = {"AAA": _fila("AAA", pegRatio=1.502), "BBB": _fila("BBB", pegRatio=2.5)}
    viejas = {"AAA": 400, "BBB": 410}
    casos, descartadas = muestra._casos(antes, despues, viejas, 10)
    assert [c["ticker"] for c in casos] == ["BBB"]          # AAA formatea igual: texto idéntico
    assert descartadas == 1


def test_el_texto_enviado_solo_cambia_en_la_linea_del_peg():
    fila = _fila()
    con_nov = muestra._estado(fila, 1.5)
    con_oct = muestra._estado(fila, 2.5)
    assert muestra._solo_cambia_peg(con_nov, con_oct)
    assert con_nov != con_oct
    otra = _fila()
    otra["price"] = "101"
    assert not muestra._solo_cambia_peg(con_nov, muestra._estado(otra, 1.5))


class _ProveedorFalso:
    def __init__(self, niveles, coste_por_llamada=0.001, fallar_en=None, cortar_en=None):
        self._niveles = iter(niveles)
        self._coste = coste_por_llamada
        self._fallar_en = fallar_en
        self._cortar_en = cortar_en
        self.llamadas = 0
        self._usage = {"cost_usd": 0.0, "calls": 0}

    @property
    def usage(self):
        return dict(self._usage)

    def chat(self, _system, _state):
        self.llamadas += 1
        self._usage["cost_usd"] += self._coste
        self._usage["calls"] += 1
        if self._cortar_en == self.llamadas:
            raise KeyboardInterrupt
        if self._fallar_en == self.llamadas:
            raise RuntimeError("caído")
        return json.dumps({"dimensiones": {"valuation": [next(self._niveles), 0.5]}})


def _casos(n=2):
    return [{"ticker": f"T{i}", "sector": "Tech", "peg_oct": 1.0, "peg_nov": 2.0,
             "vieja_900": 400, "estado_nov": "nov", "estado_oct": "oct"} for i in range(n)]



def _casos_grandes(n=2):
    grande = "x" * 500_000
    return [{"ticker": f"T{i}", "sector": "Tech", "peg_oct": 1.0, "peg_nov": 2.0,
             "vieja_900": 400, "estado_nov": grande, "estado_oct": grande} for i in range(n)]


def test_la_cota_dura_de_una_llamada_sale_de_su_texto():
    pequena = muestra._coste_maximo_llamada("estado corto", "jev-latest")
    assert 0 < pequena < 0.001  # las preguntas fijas ya se cuentan
    enorme = muestra._coste_maximo_llamada("x" * 500_000, "jev-latest")
    assert 0.02 < enorme < muestra.TOPE_USD


def test_el_tope_de_coste_no_se_rebasa_contando_la_llamada_en_curso():
    """A 0,02 USD por llamada solo cabe una: la segunda, con su cota calculada de su propio
    texto (0,02 USD), no entra en el tope de 0,03 aunque el coste real aún no la refleje."""
    provider = _ProveedorFalso([5.0] * 10, coste_por_llamada=0.02)
    filas, coste, completo, intentos, errores = muestra._puntuar(provider, _casos_grandes(2))
    assert provider.llamadas == 1
    assert coste <= muestra.TOPE_USD
    assert completo is False and errores == 0 and intentos == 1


def test_el_tope_de_200_llamadas_es_duro_sin_reanudar():
    provider = _ProveedorFalso([5.0] * 300, coste_por_llamada=0.0001)
    filas, coste, completo, intentos, errores = muestra._puntuar(provider, _casos(101))
    assert provider.llamadas == 200
    assert intentos == 200 and completo is False


def _filas_csv(ruta):
    with ruta.open(newline="", encoding="utf-8") as fh:
        return list(csv.DictReader(fh))


def test_cada_llamada_deja_su_intento_antes_y_su_respuesta_despues(tmp_path):
    destino = tmp_path / "crudos.csv"
    provider = _ProveedorFalso([5.0, 7.0, 9.0, 4.0], coste_por_llamada=0.001)
    filas, coste, completo, intentos, errores = muestra._puntuar(
        provider, _casos(2), destino=destino)
    assert completo and intentos == 4 and errores == 0
    filas_csv = _filas_csv(destino)
    assert [f["error"] for f in filas_csv] == ["attempt", "", "attempt", "",
                                               "attempt", "", "attempt", ""]
    assert [int(f["nota_900"]) for f in filas_csv if f["error"] == ""] == [500, 700, 900, 400]


def test_un_corte_a_mitad_deja_rastro_y_la_segunda_ejecucion_ni_llama(tmp_path):
    destino = tmp_path / "crudos.csv"
    provider = _ProveedorFalso([5.0, 7.0, 9.0, 4.0], coste_por_llamada=0.001, cortar_en=3)
    with pytest.raises(KeyboardInterrupt):
        muestra._puntuar(provider, _casos(2), destino=destino)
    filas_csv = _filas_csv(destino)
    # Intentos de las tres llamadas; respuesta solo de las dos primeras.
    assert [f["error"] for f in filas_csv] == ["attempt", "", "attempt", "", "attempt"]
    provider2 = _ProveedorFalso([1.0] * 10, coste_por_llamada=0.001)
    with pytest.raises(FileExistsError):
        muestra._puntuar(provider2, _casos(2), destino=destino)
    assert provider2.llamadas == 0


def test_un_error_se_guarda_y_se_cuenta_sin_tumbar_lo_demas(tmp_path):
    destino = tmp_path / "crudos.csv"
    provider = _ProveedorFalso([5.0, 7.0, 9.0], coste_por_llamada=0.001, fallar_en=2)
    filas, coste, completo, intentos, errores = muestra._puntuar(
        provider, _casos(2), destino=destino)
    assert errores == 1 and intentos == 4 and completo is False
    filas_csv = _filas_csv(destino)
    resultados = [f for f in filas_csv if f["error"] != "attempt"]
    assert len(resultados) == 4
    assert sum(1 for f in resultados if f["error"].startswith("RuntimeError")) == 1


def test_run_con_resultado_ya_existente_ni_carga_ni_llama(tmp_path, monkeypatch):
    salida = tmp_path / "muestra_valoracion_resultado.csv"
    salida.write_text("ticker,sector\nAAA,Tech\n", encoding="utf-8")
    monkeypatch.setenv("VENNETT_MUESTRA_OK", "1")
    monkeypatch.setattr("sys.argv", [
        "muestra_valoracion.py", "--run", "--salida", str(salida),
        "--resumen", str(tmp_path / "resumen.txt"),
        "--foto-anterior", str(tmp_path / "no_existe.csv"),
        "--foto-nueva", str(tmp_path / "no_existe.csv"),
        "--auditoria", str(tmp_path / "no_existe.csv")])
    assert muestra.main() == 2


def test_el_resumen_cuenta_saltos_correlacion_niveles_y_sectores():
    filas = [
        {"ticker": "AAA", "sector": "Tech", "peg_oct": 0.5, "peg_nov": 3.0, "vieja_900": 300,
         "nueva_nov_900": 310, "nueva_oct_900": 610},
        {"ticker": "BBB", "sector": "Tech", "peg_oct": 1.5, "peg_nov": 1.6, "vieja_900": 500,
         "nueva_nov_900": 520, "nueva_oct_900": 530},
        {"ticker": "CCC", "sector": "Energy", "peg_oct": None, "peg_nov": 2.0, "vieja_900": 700,
         "nueva_nov_900": 690, "nueva_oct_900": 200},
    ]
    resumen = muestra._resumen(filas)
    assert resumen["saltos_ge_200"] == 2
    assert [f["ticker"] for f in resumen["mayores_saltos"]] == ["CCC", "AAA"]
    assert resumen["correlacion_vieja_nueva"] == pytest.approx(1.0, abs=0.01)
    assert resumen["niveles"][3] == 1 and resumen["niveles"][5] == 1 and resumen["niveles"][7] == 1
    assert resumen["sectores"]["Tech"]["saltos_ge_200"] == 1
    assert resumen["sectores"]["Energy"]["n"] == 1
