"""Parser determinista de CSV y Excel para importar compras de Seguimiento."""

from __future__ import annotations

import csv
import hashlib
import io
import os
import re
import unicodedata
from datetime import date, datetime
from decimal import Decimal, InvalidOperation
from zoneinfo import ZoneInfo

MAX_BYTES = 2_000_000
MAX_FILAS = 1000

_SEPARADORES = (",", ";", "\t", "|")
_ZONA_NY = ZoneInfo("America/New_York")

_ALIAS_EMPRESA = {"ticker", "symbol", "simbolo", "activo", "valor", "empresa"}
_ALIAS_ACCIONES = {"shares", "quantity", "cantidad", "acciones", "numerodeacciones"}
_ALIAS_PRECIO = {"price", "precio", "preciomedio", "coste", "costbasis"}
_ALIAS_FECHA = {"date", "fecha", "tradedate", "fechadecompra"}

_ALIAS_CABECERA = {
    "empresa": _ALIAS_EMPRESA,
    "acciones": _ALIAS_ACCIONES,
    "precio": _ALIAS_PRECIO,
    "fecha": _ALIAS_FECHA,
}

_RE_AMBOS_ES = re.compile(r"^[+-]?[1-9]\d{0,2}(?:\.\d{3})+,\d+$")
_RE_AMBOS_US = re.compile(r"^[+-]?[1-9]\d{0,2}(?:,\d{3})+\.\d+$")
_RE_MILES_ES = re.compile(r"^[+-]?[1-9]\d{0,2}(?:\.\d{3})+$")
_RE_MILES_US = re.compile(r"^[+-]?[1-9]\d{0,2}(?:,\d{3})+$")
_RE_DEC_COMA = re.compile(r"^[+-]?\d+,\d+$")
_RE_DEC_PUNTO = re.compile(r"^[+-]?\d+\.\d+$")
_RE_ENTERO = re.compile(r"^[+-]?\d+$")

_RE_ISO = re.compile(r"^(\d{4})-(\d{2})-(\d{2})$")
_RE_DMY = re.compile(r"^(\d{1,2})([/-])(\d{1,2})\2(\d{4})$")

_RE_ESPACIOS = re.compile(r"[\s$€£%]")


def huella_fila(ticker: str, acciones: str, precio: str, fecha: str) -> str:
    """sha256 hex of f"{ticker}|{acciones}|{precio}|{fecha}" with the normalized string values."""
    base = f"{ticker}|{acciones}|{precio}|{fecha}"
    return hashlib.sha256(base.encode("utf-8")).hexdigest()


def _resultado_error(
    error: str,
    separador: str | None = None,
    codificacion: str | None = None,
) -> dict:
    return {
        "separador": separador,
        "codificacion": codificacion,
        "filas_ok": [],
        "filas_error": [],
        "duplicadas": [],
        "error": error,
    }


def _texto(valor: object) -> str:
    if valor is None:
        return ""
    if isinstance(valor, datetime):
        return valor.date().isoformat()
    if isinstance(valor, date):
        return valor.isoformat()
    if isinstance(valor, Decimal):
        return format(valor, "f")
    if isinstance(valor, bool):
        return "TRUE" if valor else "FALSE"
    return str(valor)


def _fila_vacia(fila: list[object]) -> bool:
    return all(_texto(celda).strip() == "" for celda in fila)


def _normalizar_cabecera(valor: object) -> str:
    texto = _texto(valor)
    descompuesto = unicodedata.normalize("NFKD", texto)
    sin_acentos = "".join(c for c in descompuesto if not unicodedata.combining(c))
    return re.sub(r"\s+", "", sin_acentos).lower()


def _leer_csv(texto: str, separador: str) -> list[tuple[int, list[str]]] | None:
    try:
        lector = csv.reader(io.StringIO(texto, newline=""), delimiter=separador, strict=True)
        return [(indice, fila) for indice, fila in enumerate(lector, start=1)]
    except csv.Error:
        return None


def _columnas_consistentes(filas: list[tuple[int, list[str]]]) -> bool:
    ancho = None
    for _, fila in filas:
        if _fila_vacia(fila):
            continue
        if ancho is None:
            ancho = len(fila)
        elif len(fila) != ancho:
            return False
    return ancho is not None and ancho >= 2


def _mapear_cabecera(fila: list[object]) -> dict[str, int] | None:
    indices: dict[str, int] = {}
    for posicion, celda in enumerate(fila):
        clave = _normalizar_cabecera(celda)
        for campo, alias in _ALIAS_CABECERA.items():
            if clave in alias and campo not in indices:
                indices[campo] = posicion
    if not {"empresa", "acciones", "precio"} <= indices.keys():
        return None
    return indices


def _celda(fila: list[object], indice: int) -> object:
    return fila[indice] if indice < len(fila) else ""


def _normalizar_ticker(valor: object) -> str:
    texto = _texto(valor).strip().upper()
    for prefijo in ("NASDAQ:", "NYSE:"):
        if texto.startswith(prefijo):
            texto = texto[len(prefijo):]
    for sufijo in (".O", ".N"):
        if texto.endswith(sufijo):
            texto = texto[:-len(sufijo)]
    return texto


def _numero_a_decimal(valor: object) -> Decimal:
    if isinstance(valor, bool):
        raise ValueError("booleano")
    if isinstance(valor, Decimal):
        numero = valor
    elif isinstance(valor, int):
        numero = Decimal(valor)
    elif isinstance(valor, float):
        numero = Decimal(str(valor))
    else:
        limpio = _RE_ESPACIOS.sub("", _texto(valor))
        if not limpio:
            raise ValueError("vacio")
        if "." in limpio and "," in limpio:
            if limpio.rfind(",") > limpio.rfind("."):
                if not _RE_AMBOS_ES.fullmatch(limpio):
                    raise ValueError("formato")
                normal = limpio.replace(".", "").replace(",", ".")
            else:
                if not _RE_AMBOS_US.fullmatch(limpio):
                    raise ValueError("formato")
                normal = limpio.replace(",", "")
        elif "," in limpio:
            if _RE_MILES_US.fullmatch(limpio):
                normal = limpio.replace(",", "")
            elif _RE_DEC_COMA.fullmatch(limpio):
                normal = limpio.replace(",", ".")
            else:
                raise ValueError("formato")
        elif "." in limpio:
            if _RE_MILES_ES.fullmatch(limpio):
                normal = limpio.replace(".", "")
            elif _RE_DEC_PUNTO.fullmatch(limpio):
                normal = limpio
            else:
                raise ValueError("formato")
        else:
            if not _RE_ENTERO.fullmatch(limpio):
                raise ValueError("formato")
            normal = limpio
        try:
            numero = Decimal(normal)
        except InvalidOperation as exc:
            raise ValueError("decimal") from exc
    if not numero.is_finite():
        raise ValueError("no finito")
    return numero


def _parsear_fecha(valor: object) -> date | None:
    if isinstance(valor, datetime):
        return valor.date()
    if isinstance(valor, date):
        return valor
    texto = _texto(valor).strip()
    coincidencia = _RE_ISO.fullmatch(texto)
    if coincidencia:
        try:
            return date(int(coincidencia.group(1)), int(coincidencia.group(2)),
                        int(coincidencia.group(3)))
        except ValueError:
            return None
    coincidencia = _RE_DMY.fullmatch(texto)
    if coincidencia:
        primero = int(coincidencia.group(1))
        segundo = int(coincidencia.group(3))
        anio = int(coincidencia.group(4))
        try:
            return date(anio, segundo, primero)
        except ValueError:
            pass
        # MM/DD solo si el dia (segundo numero) es inequivoco.
        if segundo > 12:
            try:
                return date(anio, primero, segundo)
            except ValueError:
                return None
        return None
    return None


def _normalizar_fila(
    fila: list[object],
    indices: dict[str, int],
    tickers_validos: set[str],
    hoy: date,
) -> dict | str:
    ticker = _normalizar_ticker(_celda(fila, indices["empresa"]))
    if ticker not in tickers_validos:
        return "ticker_desconocido"
    try:
        acciones = _numero_a_decimal(_celda(fila, indices["acciones"]))
    except ValueError:
        return "numero_invalido"
    if acciones <= 0:
        return "valor_no_positivo"
    try:
        precio = _numero_a_decimal(_celda(fila, indices["precio"]))
    except ValueError:
        return "numero_invalido"
    if precio <= 0:
        return "valor_no_positivo"
    if "fecha" in indices:
        celda_fecha = _celda(fila, indices["fecha"])
        if isinstance(celda_fecha, (date, datetime)):
            fecha_valor = _parsear_fecha(celda_fecha)
        elif _texto(celda_fecha).strip() == "":
            fecha_valor = hoy
        else:
            fecha_valor = _parsear_fecha(celda_fecha)
            if fecha_valor is None:
                return "fecha_invalida"
    else:
        fecha_valor = hoy
    if fecha_valor is None:
        return "fecha_invalida"
    if fecha_valor > hoy:
        return "fecha_futura"
    return {
        "ticker": ticker,
        "acciones": format(acciones, "f"),
        "precio": format(precio, "f"),
        "fecha": fecha_valor.isoformat(),
    }


def _procesar_filas(
    filas: list[tuple[int, list[object]]],
    separador: str | None,
    codificacion: str | None,
    tickers_validos: set[str],
) -> dict:
    posicion_cabecera = None
    for posicion, (_, fila) in enumerate(filas):
        if not _fila_vacia(fila):
            posicion_cabecera = posicion
            break
    if posicion_cabecera is None:
        return _resultado_error("cabecera_invalida", separador, codificacion)
    indices = _mapear_cabecera(filas[posicion_cabecera][1])
    if indices is None:
        return _resultado_error("cabecera_invalida", separador, codificacion)
    datos = [
        (numero, fila)
        for numero, fila in filas[posicion_cabecera + 1:]
        if not _fila_vacia(fila)
    ]
    if len(datos) > MAX_FILAS:
        return _resultado_error("demasiadas_filas", separador, codificacion)
    hoy = datetime.now(_ZONA_NY).date()
    filas_ok: list[dict] = []
    filas_error: list[dict] = []
    duplicadas: list[int] = []
    vistas: set[str] = set()
    for numero, fila in datos:
        normalizada = _normalizar_fila(fila, indices, tickers_validos, hoy)
        if isinstance(normalizada, str):
            filas_error.append({"fila": numero, "motivo": normalizada})
            continue
        huella = huella_fila(
            normalizada["ticker"],
            normalizada["acciones"],
            normalizada["precio"],
            normalizada["fecha"],
        )
        if huella in vistas:
            duplicadas.append(numero)
            continue
        vistas.add(huella)
        filas_ok.append({"fila": numero, **normalizada})
    return {
        "separador": separador,
        "codificacion": codificacion,
        "filas_ok": filas_ok,
        "filas_error": filas_error,
        "duplicadas": duplicadas,
        "error": None,
    }


def _leer_xlsx(contenido: bytes) -> list[tuple[int, list[object]]] | None:
    try:
        import openpyxl
    except ImportError:
        return None
    try:
        libro = openpyxl.load_workbook(io.BytesIO(contenido), read_only=True, data_only=True)
    except Exception:
        return None
    try:
        hoja = libro.worksheets[0]
        return [
            (indice, list(fila))
            for indice, fila in enumerate(hoja.iter_rows(values_only=True), start=1)
        ]
    finally:
        libro.close()


def previsualizar(nombre_fichero: str, contenido: bytes, tickers_validos: set[str]) -> dict:
    """Returns the preview dict described in the Seguimiento import plan."""
    if len(contenido) > MAX_BYTES:
        return _resultado_error("fichero_demasiado_grande")
    extension = os.path.splitext(nombre_fichero.lower())[1]
    if extension == ".xlsx":
        filas = _leer_xlsx(contenido)
        if filas is None:
            return _resultado_error("formato_no_soportado")
        return _procesar_filas(filas, None, None, tickers_validos)
    if extension != ".csv":
        return _resultado_error("formato_no_soportado")
    try:
        texto = contenido.decode("utf-8-sig", errors="strict")
        codificacion = "utf-8-sig"
    except UnicodeDecodeError:
        try:
            texto = contenido.decode("cp1252", errors="strict")
            codificacion = "cp1252"
        except UnicodeDecodeError:
            return _resultado_error("codificacion_no_soportada")
    validos: list[tuple[str, list[tuple[int, list[str]]]]] = []
    for separador in _SEPARADORES:
        filas = _leer_csv(texto, separador)
        if filas is not None and _columnas_consistentes(filas):
            validos.append((separador, filas))
    if not validos:
        return _resultado_error("separador_no_detectado", None, codificacion)
    if len(validos) > 1:
        return _resultado_error("separador_ambiguo", None, codificacion)
    separador, filas = validos[0]
    return _procesar_filas(filas, separador, codificacion, tickers_validos)
