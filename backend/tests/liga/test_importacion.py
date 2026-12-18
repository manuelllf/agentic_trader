"""Tests del parser determinista de importacion de Seguimiento."""

from __future__ import annotations

import hashlib
import io
from datetime import date, datetime
from pathlib import Path
from zoneinfo import ZoneInfo

import pytest

from app.liga.importacion import MAX_BYTES, MAX_FILAS, huella_fila, previsualizar

FIXTURES = Path(__file__).parent / "fixtures_importacion"


def _bytes(nombre: str) -> bytes:
    return (FIXTURES / nombre).read_bytes()


def test_csv_estadounidense_con_comilla_en_campo() -> None:
    resultado = previsualizar("yahoo.csv", _bytes("yahoo_us.csv"), {"NVDA"})
    assert resultado == {
        "separador": ",",
        "codificacion": "utf-8-sig",
        "filas_ok": [
            {"fila": 2, "ticker": "NVDA", "acciones": "10", "precio": "175.20",
             "fecha": "2026-11-03"},
        ],
        "filas_error": [],
        "duplicadas": [],
        "error": None,
    }


def test_csv_espanol_bom_punto_y_coma_coma_decimal() -> None:
    resultado = previsualizar("excel.csv", _bytes("excel_es.csv"), {"NVDA"})
    assert resultado["separador"] == ";"
    assert resultado["codificacion"] == "utf-8-sig"
    assert resultado["error"] is None
    assert resultado["filas_ok"] == [
        {"fila": 2, "ticker": "NVDA", "acciones": "10", "precio": "175.20",
         "fecha": "2026-11-03"},
    ]
    assert resultado["filas_error"] == []
    assert resultado["duplicadas"] == []


def test_csv_con_finales_crlf() -> None:
    resultado = previsualizar("crlf.csv", _bytes("crlf.csv"), {"MSFT"})
    assert resultado["error"] is None
    assert resultado["filas_ok"] == [
        {"fila": 2, "ticker": "MSFT", "acciones": "5", "precio": "400.50",
         "fecha": "2026-10-01"},
    ]


def test_csv_cp1252_con_cabecera_acentuada() -> None:
    resultado = previsualizar("antiguo.csv", _bytes("cp1252.csv"), {"AAPL"})
    assert resultado["codificacion"] == "cp1252"
    assert resultado["separador"] == ";"
    assert resultado["error"] is None
    assert resultado["filas_ok"] == [
        {"fila": 2, "ticker": "AAPL", "acciones": "2", "precio": "200.00",
         "fecha": "2026-09-15"},
    ]


def test_separador_ambiguo() -> None:
    resultado = previsualizar("ambiguo.csv", _bytes("ambiguo.csv"), {"NVDA"})
    assert resultado["error"] == "separador_ambiguo"
    assert resultado["separador"] is None
    assert resultado["filas_ok"] == []
    assert resultado["filas_error"] == []
    assert resultado["duplicadas"] == []


def test_cabecera_sin_columna_obligatoria() -> None:
    resultado = previsualizar("cabecera.csv", _bytes("cabecera_invalida.csv"), {"NVDA"})
    assert resultado["error"] == "cabecera_invalida"
    assert resultado["filas_ok"] == []
    assert resultado["filas_error"] == []
    assert resultado["duplicadas"] == []


def test_ticker_desconocido_mezclado_con_fila_valida() -> None:
    resultado = previsualizar("tickers.csv", _bytes("ticker_desconocido.csv"), {"NVDA"})
    assert resultado["error"] is None
    assert resultado["filas_ok"] == [
        {"fila": 2, "ticker": "NVDA", "acciones": "10", "precio": "175.20",
         "fecha": "2026-11-03"},
    ]
    assert resultado["filas_error"] == [{"fila": 3, "motivo": "ticker_desconocido"}]
    assert resultado["duplicadas"] == []


def test_fecha_futura_y_numeros_invalidos() -> None:
    resultado = previsualizar("errores.csv", _bytes("fechas_numeros.csv"), {"NVDA"})
    assert resultado["error"] is None
    assert resultado["filas_error"] == [
        {"fila": 2, "motivo": "numero_invalido"},
        {"fila": 3, "motivo": "valor_no_positivo"},
        {"fila": 4, "motivo": "fecha_futura"},
        {"fila": 5, "motivo": "fecha_invalida"},
    ]
    assert resultado["filas_ok"] == [
        {"fila": 6, "ticker": "NVDA", "acciones": "10", "precio": "175.20",
         "fecha": "2026-11-03"},
    ]


def test_duplicada_dentro_del_fichero() -> None:
    resultado = previsualizar("dup.csv", _bytes("duplicados.csv"), {"NVDA"})
    assert resultado["error"] is None
    assert len(resultado["filas_ok"]) == 1
    assert resultado["filas_ok"][0]["fila"] == 2
    assert resultado["filas_error"] == []
    assert resultado["duplicadas"] == [3]


def test_xlsx_construido_en_memoria() -> None:
    try:
        from openpyxl import Workbook
    except ImportError:
        pytest.skip("openpyxl no instalado; se omite la prueba de lectura .xlsx")
    libro = Workbook()
    hoja = libro.active
    hoja.title = "Cartera"
    hoja.append(["Simbolo", "Cantidad", "Precio", "Fecha"])
    hoja.append(["NASDAQ:NVDA", 10, 175.2, date(2026, 11, 3)])
    hoja.append(["MSFT", 2, 400, "04/11/2026"])
    otra = libro.create_sheet("Otra")
    otra.append(["ticker", "acciones", "precio"])
    otra.append(["FAKE", 1, 1])
    buffer = io.BytesIO()
    libro.save(buffer)
    resultado = previsualizar("cartera.xlsx", buffer.getvalue(), {"NVDA", "MSFT"})
    assert resultado == {
        "separador": None,
        "codificacion": None,
        "filas_ok": [
            {"fila": 2, "ticker": "NVDA", "acciones": "10", "precio": "175.2",
             "fecha": "2026-11-03"},
            {"fila": 3, "ticker": "MSFT", "acciones": "2", "precio": "400",
             "fecha": "2026-11-04"},
        ],
        "filas_error": [],
        "duplicadas": [],
        "error": None,
    }


def test_decimales_exactos_sin_artefactos_de_float() -> None:
    resultado = previsualizar("decimales.csv", _bytes("decimales.csv"), {"NVDA", "MSFT", "GOOG"})
    assert resultado["error"] is None
    precios = [(f["ticker"], f["precio"]) for f in resultado["filas_ok"]]
    assert precios == [("NVDA", "175.20"), ("MSFT", "1234.56"), ("GOOG", "1234.56")]
    for fila in resultado["filas_ok"]:
        assert isinstance(fila["precio"], str)
        assert "e" not in fila["precio"].lower()


def test_ticker_con_prefijo_y_sufijo_de_mercado() -> None:
    resultado = previsualizar(
        "sufijos.csv", _bytes("ticker_sufijos.csv"), {"NVDA", "MSFT", "AAPL"})
    assert resultado["error"] is None
    assert [f["ticker"] for f in resultado["filas_ok"]] == ["NVDA", "MSFT", "AAPL"]
    assert [f["fila"] for f in resultado["filas_ok"]] == [2, 3, 4]


def test_sin_columna_fecha_usa_hoy_en_nueva_york() -> None:
    hoy = datetime.now(ZoneInfo("America/New_York")).date().isoformat()
    resultado = previsualizar("sinfecha.csv", _bytes("sin_fecha.csv"), {"NVDA"})
    assert resultado["error"] is None
    assert resultado["filas_ok"] == [
        {"fila": 2, "ticker": "NVDA", "acciones": "10", "precio": "175.20",
         "fecha": hoy},
    ]


def test_huella_fila_es_sha256_de_los_valores_normalizados() -> None:
    esperada = hashlib.sha256(b"NVDA|10|175.20|2026-11-03").hexdigest()
    assert huella_fila("NVDA", "10", "175.20", "2026-11-03") == esperada
    assert len(esperada) == 64


def test_limites_de_tamano_filas_y_extension() -> None:
    grande = previsualizar("grande.csv", b"x" * (MAX_BYTES + 1), {"NVDA"})
    assert grande["error"] == "fichero_demasiado_grande"

    lineas = ["ticker,acciones,precio,fecha"]
    lineas += ["NVDA,10,175.20,2026-11-03"] * (MAX_FILAS + 1)
    demasiadas = previsualizar("muchas.csv", "\n".join(lineas).encode("utf-8"), {"NVDA"})
    assert demasiadas["error"] == "demasiadas_filas"

    extension = previsualizar("datos.pdf", b"a,b\n1,2\n", {"NVDA"})
    assert extension["error"] == "formato_no_soportado"

    sin_separador = previsualizar("plano.csv", b"ticker\nNVDA\n", {"NVDA"})
    assert sin_separador["error"] == "separador_no_detectado"
