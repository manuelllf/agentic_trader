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
            {"fila": 2, "ticker": "NVDA", "tipo": "compra", "acciones": "10", "precio": "175.20",
             "importe": "", "fecha": "2026-11-03"},
        ],
        "filas_error": [],
        "omitidas": [],
        "duplicadas": [],
        "ya_importadas": [],
        "error": None,
    }


def test_csv_espanol_bom_punto_y_coma_coma_decimal() -> None:
    resultado = previsualizar("excel.csv", _bytes("excel_es.csv"), {"NVDA"})
    assert resultado["separador"] == ";"
    assert resultado["codificacion"] == "utf-8-sig"
    assert resultado["error"] is None
    assert resultado["filas_ok"] == [
        {"fila": 2, "ticker": "NVDA", "tipo": "compra", "acciones": "10", "precio": "175.20",
         "importe": "", "fecha": "2026-11-03"},
    ]
    assert resultado["filas_error"] == []
    assert resultado["duplicadas"] == []


def test_csv_con_finales_crlf() -> None:
    resultado = previsualizar("crlf.csv", _bytes("crlf.csv"), {"MSFT"})
    assert resultado["error"] is None
    assert resultado["filas_ok"] == [
        {"fila": 2, "ticker": "MSFT", "tipo": "compra", "acciones": "5", "precio": "400.50",
         "importe": "", "fecha": "2026-10-01"},
    ]


def test_csv_cp1252_con_cabecera_acentuada() -> None:
    resultado = previsualizar("antiguo.csv", _bytes("cp1252.csv"), {"AAPL"})
    assert resultado["codificacion"] == "cp1252"
    assert resultado["separador"] == ";"
    assert resultado["error"] is None
    assert resultado["filas_ok"] == [
        {"fila": 2, "ticker": "AAPL", "tipo": "compra", "acciones": "2", "precio": "200.00",
         "importe": "", "fecha": "2026-09-15"},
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
        {"fila": 2, "ticker": "NVDA", "tipo": "compra", "acciones": "10", "precio": "175.20",
         "importe": "", "fecha": "2026-11-03"},
    ]
    assert resultado["filas_error"] == [
        {"fila": 3, "motivo": "ticker_desconocido", "contenido": "FAKE · 5 · 10.00 · 2026-11-04"}]
    assert resultado["duplicadas"] == []


def test_fecha_futura_y_numeros_invalidos() -> None:
    resultado = previsualizar("errores.csv", _bytes("fechas_numeros.csv"), {"NVDA"})
    assert resultado["error"] is None
    assert resultado["filas_error"] == [
        {"fila": 2, "motivo": "numero_invalido", "contenido": "NVDA · abc · 175.20 · 2026-11-03"},
        {"fila": 3, "motivo": "valor_no_positivo", "contenido": "NVDA · 10 · 0 · 2026-11-03"},
        {"fila": 4, "motivo": "fecha_futura", "contenido": "NVDA · 10 · 175.20 · 2099-01-01"},
        {"fila": 5, "motivo": "fecha_invalida", "contenido": "NVDA · 10 · 175.20 · 31/02/2026"},
    ]
    assert resultado["filas_ok"] == [
        {"fila": 6, "ticker": "NVDA", "tipo": "compra", "acciones": "10", "precio": "175.20",
         "importe": "", "fecha": "2026-11-03"},
    ]


def test_duplicada_dentro_del_fichero() -> None:
    # B15: dos compras iguales de verdad (mismo dia y precio) entran las dos.
    resultado = previsualizar("dup.csv", _bytes("duplicados.csv"), {"NVDA"})
    assert resultado["error"] is None
    assert len(resultado["filas_ok"]) == 2
    assert [f["fila"] for f in resultado["filas_ok"]] == [2, 3]
    assert resultado["filas_error"] == []
    assert resultado["duplicadas"] == []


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
            {"fila": 2, "ticker": "NVDA", "tipo": "compra", "acciones": "10", "precio": "175.2",
             "importe": "", "fecha": "2026-11-03"},
            {"fila": 3, "ticker": "MSFT", "tipo": "compra", "acciones": "2", "precio": "400",
             "importe": "", "fecha": "2026-11-04"},
        ],
        "filas_error": [],
        "omitidas": [],
        "duplicadas": [],
        "ya_importadas": [],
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


def test_sin_columna_fecha_usa_ultimo_dia_laborable() -> None:
    from app.liga.importacion import _ultimo_dia_laborable

    hoy = _ultimo_dia_laborable(datetime.now(ZoneInfo("America/New_York")).date()).isoformat()
    resultado = previsualizar("sinfecha.csv", _bytes("sin_fecha.csv"), {"NVDA"})
    assert resultado["error"] is None
    assert resultado["filas_ok"] == [
        {"fila": 2, "ticker": "NVDA", "tipo": "compra", "acciones": "10", "precio": "175.20",
         "importe": "", "fecha": hoy},
    ]


def test_ultimo_dia_laborable_retrocede_el_fin_de_semana() -> None:
    from app.liga.importacion import _ultimo_dia_laborable

    assert _ultimo_dia_laborable(date(2026, 12, 19)) == date(2026, 12, 18)  # sabado
    assert _ultimo_dia_laborable(date(2026, 12, 20)) == date(2026, 12, 18)  # domingo
    assert _ultimo_dia_laborable(date(2026, 12, 21)) == date(2026, 12, 21)  # lunes


def test_huella_fila_es_sha256_de_los_valores_normalizados() -> None:
    esperada = hashlib.sha256(b"NVDA|10|175.20|2026-11-03").hexdigest()
    assert huella_fila("NVDA", "10", "175.20", "2026-11-03") == esperada
    assert len(esperada) == 64


def test_b7_punto_con_tres_cifras_es_decimal_no_miles() -> None:
    contenido = (
        b"ticker,acciones,precio,fecha\n"
        b"NVDA,1.234,175.125,2026-11-03\n"
    )
    resultado = previsualizar("fracciones.csv", contenido, {"NVDA"})
    assert resultado["error"] is None
    assert resultado["filas_ok"][0]["acciones"] == "1.234"
    assert resultado["filas_ok"][0]["precio"] == "175.125"


def test_f3_ventas_y_dividendos_entran_con_su_tipo() -> None:
    contenido = (
        b"ticker,tipo,acciones,precio,fecha\n"
        b"NVDA,Buy,10,175.20,2026-11-03\n"
        b"NVDA,Sell,10,175.20,2026-11-04\n"
        b"NVDA,Dividend,0,1.50,2026-11-05\n"
        b"NVDA,Split,10,0,2026-11-06\n"
        b"AAPL,Sell,5,200,2026-11-06\n"
    )
    resultado = previsualizar("tipos.csv", contenido, {"NVDA", "AAPL"})
    assert resultado["error"] is None
    assert [(f["tipo"], f["ticker"]) for f in resultado["filas_ok"]] == [
        ("compra", "NVDA"), ("venta", "NVDA"), ("dividendo", "NVDA")]
    assert resultado["filas_ok"][2]["importe"] == "1.50"
    assert resultado["filas_ok"][2]["acciones"] == ""
    assert [o["fila"] for o in resultado["omitidas"]] == [5]
    assert resultado["omitidas"][0]["motivo"] == "split_omitido"
    motivos = {e["fila"]: e["motivo"] for e in resultado["filas_error"]}
    assert motivos[6] == "venta_supera"


def test_b11_cabecera_company_y_ejemplo_en_ingles() -> None:
    contenido = (
        b"company,shares,price,date\n"
        b"NVDA,10,172.40,2026-11-12\n"
    )
    resultado = previsualizar("ejemplo.csv", contenido, {"NVDA"})
    assert resultado["error"] is None
    assert resultado["filas_ok"][0]["fecha"] == "2026-11-12"


def test_b12_fechas_eeuu_del_mismo_fichero_se_leen_igual() -> None:
    contenido = (
        b"ticker,acciones,precio,fecha\n"
        b"NVDA,10,175.20,03/04/2026\n"
        b"NVDA,10,175.20,03/16/2026\n"
    )
    resultado = previsualizar("fechas.csv", contenido, {"NVDA"})
    assert resultado["error"] is None
    fechas = [f["fecha"] for f in resultado["filas_ok"]]
    assert fechas == ["2026-03-04", "2026-03-16"]


def test_b13_cost_basis_es_coste_total_no_precio_por_accion() -> None:
    contenido = (
        b"ticker,acciones,cost basis,fecha\n"
        b"NVDA,10,1752,2026-11-03\n"
    )
    resultado = previsualizar("coste.csv", contenido, {"NVDA"})
    assert resultado["error"] is None
    assert resultado["filas_ok"][0]["precio"] == "175.2"


def test_b17_formatos_comunes_de_broker() -> None:
    contenido = (
        b"informe de ejemplo,,,, \n"
        b"empresa,acciones,precio,fecha\n"
        b"BRK.B,1.5,400.50,2026-11-03 10:30\n"
        b"NYSE: KO,2,60.00,3 Nov 2026\n"
        b"Nvidia,3,175.20,2026-11-04\n"
        b"total,,,, \n"
    )
    resultado = previsualizar(
        "broker.csv", contenido, {"BRK-B", "KO", "NVDA"},
        nombres={"nvidia": "NVDA"})
    assert resultado["error"] is None
    assert [(f["ticker"], f["fecha"]) for f in resultado["filas_ok"]] == [
        ("BRK-B", "2026-11-03"), ("KO", "2026-11-03"), ("NVDA", "2026-11-04")]
    assert resultado["filas_error"] == []


def test_brk_b_caben_punto_barra_y_guion() -> None:
    # El snapshot escribe BRK-B: las tres formas tecleadas tienen que resolver a esa.
    for entrada in ("BRK.B", "BRK/B", "BRK-B"):
        contenido = (
            f"ticker,acciones,precio,fecha\n{entrada},1,400.50,2026-11-03\n"
        ).encode()
        resultado = previsualizar("brk.csv", contenido, {"BRK-B"})
        assert resultado["filas_ok"][0]["ticker"] == "BRK-B", entrada


def test_b17_fichero_vacio_tiene_su_propio_error() -> None:
    resultado = previsualizar("vacio.csv", b"", {"NVDA"})
    assert resultado["error"] == "fichero_vacio"


def test_b18_errores_muestra_el_contenido_de_la_fila() -> None:
    contenido = (
        b"ticker,acciones,precio,fecha\n"
        b"FAKE_,10,175.20,2026-11-03\n"
    )
    resultado = previsualizar("mal.csv", contenido, {"NVDA"})
    assert resultado["filas_error"][0]["motivo"] == "ticker_desconocido"
    assert "FAKE_" in resultado["filas_error"][0]["contenido"]


def test_b25_b26_numeros_y_fechas_absurdos_se_rechazan() -> None:
    contenido = (
        b"ticker,acciones,precio,fecha\n"
        b"NVDA,10000000000000,175.20,2026-11-03\n"
        b"NVDA,0.0000001,175.20,2026-11-03\n"
        b"NVDA,10,175.20,0001-01-01\n"
        b"NVDA,10,175.20,2026-11-01\n"
    )
    resultado = previsualizar("absurdos.csv", contenido, {"NVDA"})
    assert resultado["filas_ok"] == []
    assert [e["motivo"] for e in resultado["filas_error"]] == [
        "numero_invalido", "numero_invalido", "fecha_invalida", "fecha_invalida"]


def test_p3_bomba_zip_se_rechaza_antes_de_cargar() -> None:
    import zipfile

    bufer = io.BytesIO()
    with zipfile.ZipFile(bufer, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        zf.writestr("xl/worksheets/sheet1.xml", b"0" * 21_000_000)
    resultado = previsualizar("bomba.xlsx", bufer.getvalue(), {"NVDA"})
    assert resultado["error"] == "fichero_demasiado_grande"


def test_p3_excel_para_en_la_fila_1001() -> None:
    from app.liga.importacion import _leer_xlsx

    try:
        from openpyxl import Workbook
    except ImportError:
        pytest.skip("openpyxl no instalado")
    libro = Workbook(write_only=True)
    hoja = libro.create_sheet()
    hoja.append(["ticker", "acciones", "precio", "fecha"])
    for _ in range(5000):
        hoja.append(["NVDA", 10, 175.2, date(2026, 11, 3)])
    bufer = io.BytesIO()
    libro.save(bufer)
    filas = _leer_xlsx(bufer.getvalue())
    assert filas is not None
    assert len(filas) <= 1003


def test_b17_excel_busca_la_hoja_con_cabecera() -> None:
    try:
        from openpyxl import Workbook
    except ImportError:
        pytest.skip("openpyxl no instalado")
    libro = Workbook()
    vacia = libro.active
    vacia.append(["sin datos utiles"])
    buena = libro.create_sheet("Datos")
    buena.append(["ticker", "acciones", "precio", "fecha"])
    buena.append(["NVDA", 1, 100, date(2026, 11, 3)])
    bufer = io.BytesIO()
    libro.save(bufer)
    resultado = previsualizar("hojas.xlsx", bufer.getvalue(), {"NVDA"})
    assert resultado["error"] is None
    assert len(resultado["filas_ok"]) == 1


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


def test_bomba_zip_con_tamano_falseado_se_rechaza() -> None:
    import struct
    import zipfile

    bufer = io.BytesIO()
    with zipfile.ZipFile(bufer, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        zf.writestr("xl/worksheets/sheet1.xml", b"0" * 21_000_000)
    datos = bytearray(bufer.getvalue())
    # Falsea el tamano descomprimido declarado: local (offset 22) y central (offset 24).
    for firma, desplazamiento in ((b"PK\x03\x04", 22), (b"PK\x01\x02", 24)):
        posicion = datos.find(firma)
        while posicion != -1:
            struct.pack_into("<I", datos, posicion + desplazamiento, 100)
            posicion = datos.find(firma, posicion + 1)
    resultado = previsualizar("bomba.xlsx", bytes(datos), {"NVDA"})
    assert resultado["error"] == "fichero_demasiado_grande"


def test_xlsx_con_miles_de_filas_vacias_para_en_el_tope() -> None:
    try:
        from openpyxl import Workbook
    except ImportError:
        pytest.skip("openpyxl no instalado")
    libro = Workbook(write_only=True)
    hoja = libro.create_sheet()
    for _ in range(6000):
        hoja.append([None, None, None, None])
    hoja.append(["ticker", "acciones", "precio", "fecha"])
    hoja.append(["NVDA", 10, 175.2, date(2026, 11, 3)])
    bufer = io.BytesIO()
    libro.save(bufer)
    resultado = previsualizar("vacias.xlsx", bufer.getvalue(), {"NVDA"})
    assert resultado["error"] == "cabecera_invalida"
    assert resultado["filas_ok"] == []


def test_miles_eeuu_se_leen_por_la_evidencia_del_fichero() -> None:
    contenido = b'ticker,acciones,precio,fecha\nNVDA,"1,250",250.50,2026-11-03\n'
    resultado = previsualizar("miles.csv", contenido, {"NVDA"})
    assert resultado["error"] is None
    assert resultado["filas_ok"][0]["acciones"] == "1250"
    assert resultado["filas_ok"][0]["precio"] == "250.50"


def test_miles_espanol_se_leen_por_la_evidencia_del_fichero() -> None:
    contenido = b"empresa;acciones;precio;fecha\nNVDA;1.250;172,40;03/11/2026\n"
    resultado = previsualizar("miles.csv", contenido, {"NVDA"})
    assert resultado["error"] is None
    assert resultado["filas_ok"][0]["acciones"] == "1250"
    assert resultado["filas_ok"][0]["precio"] == "172.40"
    assert resultado["filas_ok"][0]["fecha"] == "2026-11-03"


def test_decimal_con_tres_cifras_en_fichero_espanol() -> None:
    contenido = b"empresa;acciones;precio;fecha\nNVDA;1,234;172,40;03/11/2026\n"
    resultado = previsualizar("fracciones.csv", contenido, {"NVDA"})
    assert resultado["filas_ok"][0]["acciones"] == "1.234"


def test_numero_ambiguo_sin_evidencia_se_avisa_en_la_vista_previa() -> None:
    contenido = b"ticker|acciones|precio|fecha\nNVDA|1.250|175.125|2026-11-03\n"
    resultado = previsualizar("ambiguo_num.csv", contenido, {"NVDA"})
    assert resultado["error"] is None
    assert resultado["filas_ok"] == []
    assert resultado["filas_error"][0]["motivo"] == "numero_ambiguo"


def test_bomba_zip_primera_entrada_no_contable_rechaza() -> None:
    import struct
    import zipfile

    bufer = io.BytesIO()
    with zipfile.ZipFile(bufer, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        zf.writestr("primero.txt", "ok")
        zf.writestr("xl/worksheets/sheet1.xml", b"0" * 25_000_000)
    datos = bytearray(bufer.getvalue())
    # Bit de cifrado en la primera entrada (local offset 6, central offset 8).
    posicion_local = datos.find(b"PK\x03\x04")
    banderas = struct.unpack_from("<H", datos, posicion_local + 6)[0]
    struct.pack_into("<H", datos, posicion_local + 6, banderas | 0x0001)
    posicion_central = datos.find(b"PK\x01\x02")
    banderas = struct.unpack_from("<H", datos, posicion_central + 8)[0]
    struct.pack_into("<H", datos, posicion_central + 8, banderas | 0x0001)
    resultado = previsualizar("bomba.xlsx", bytes(datos), {"NVDA"})
    assert resultado["error"] == "fichero_demasiado_grande"


def test_bomba_zip_cabecera_local_corrupta_rechaza() -> None:
    import zipfile

    bufer = io.BytesIO()
    with zipfile.ZipFile(bufer, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        zf.writestr("xl/worksheets/sheet1.xml", b"0" * 25_000_000)
    datos = bytearray(bufer.getvalue())
    posicion = datos.find(b"PK\x03\x04")
    datos[posicion + 3] = 0x99
    resultado = previsualizar("bomba.xlsx", bytes(datos), {"NVDA"})
    assert resultado["error"] == "fichero_demasiado_grande"


def test_celda_no_numerica_no_vota_la_convencion() -> None:
    contenido = (
        b"ticker|acciones|precio|fecha\n"
        b"NVDA|1.250|175.125|2026-11-03\n"
        b"NVDA|10|N.A|2026-11-03\n"
    )
    resultado = previsualizar("no_numerica.csv", contenido, {"NVDA"})
    assert resultado["error"] is None
    assert resultado["filas_ok"] == []
    assert [f["motivo"] for f in resultado["filas_error"]] == [
        "numero_ambiguo", "numero_invalido"]


def test_fechas_con_ampm_fijan_el_orden_de_todo_el_fichero() -> None:
    contenido = (
        b"ticker,acciones,precio,fecha\n"
        b"NVDA,10,175.20,03/16/2026 10:15 AM\n"
        b"NVDA,10,175.20,03/04/2026 1:05:22 PM\n"
    )
    resultado = previsualizar("ampm.csv", contenido, {"NVDA"})
    assert resultado["error"] is None
    assert [f["fecha"] for f in resultado["filas_ok"]] == ["2026-03-16", "2026-03-04"]


def test_fechas_eeuu_con_hora_fijan_el_orden_de_todo_el_fichero() -> None:
    contenido = (
        b"ticker,acciones,precio,fecha\n"
        b"NVDA,10,175.20,03/16/2026 10:15:00\n"
        b"NVDA,10,175.20,03/04/2026\n"
    )
    resultado = previsualizar("horas.csv", contenido, {"NVDA"})
    assert resultado["error"] is None
    assert [f["fecha"] for f in resultado["filas_ok"]] == ["2026-03-16", "2026-03-04"]
