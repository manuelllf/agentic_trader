"""Parser determinista de CSV y Excel para importar compras de Seguimiento."""

from __future__ import annotations

import csv
import hashlib
import io
import os
import re
import struct
import unicodedata
import zipfile
from datetime import date, datetime, timedelta
from decimal import Decimal, InvalidOperation, localcontext
from zoneinfo import ZoneInfo

MAX_BYTES = 2_000_000
MAX_FILAS = 1000
MAX_XLSX_DESCOMPRIMIDO = 20_000_000
MAX_XLSX_FILAS_VISITADAS = 5000
FECHA_MINIMA = date(1970, 1, 1)

_SEPARADORES = (",", ";", "\t", "|")
_ZONA_NY = ZoneInfo("America/New_York")

_ALIAS_EMPRESA = {"ticker", "symbol", "simbolo", "activo", "valor", "empresa", "company"}
_ALIAS_ACCIONES = {"shares", "quantity", "cantidad", "acciones", "numerodeacciones", "unidades"}
_ALIAS_PRECIO = {"price", "precio", "preciomedio", "precioentrada", "entryprice", "avgprice"}
_ALIAS_COSTE_TOTAL = {"costbasis", "coste", "costetotal", "totalcost", "cost", "importe",
                      "amount", "importenet", "netamount", "cashamount"}
_ALIAS_FECHA = {"date", "fecha", "tradedate", "fechadecompra", "fechadeoperacion", "operationdate"}
_ALIAS_TIPO = {"tipo", "type", "operacion", "operation", "transaction", "transaccion", "movimiento"}

_ALIAS_CABECERA = {
    "empresa": _ALIAS_EMPRESA,
    "acciones": _ALIAS_ACCIONES,
    "precio": _ALIAS_PRECIO,
    "coste_total": _ALIAS_COSTE_TOTAL,
    "fecha": _ALIAS_FECHA,
    "tipo": _ALIAS_TIPO,
}

_MESES_TEXTO = {
    "ene": 1, "enero": 1, "jan": 1, "january": 1,
    "feb": 2, "febrero": 2, "february": 2,
    "mar": 3, "marzo": 3, "march": 3,
    "abr": 4, "abril": 4, "apr": 4, "april": 4,
    "may": 5, "mayo": 5,
    "jun": 6, "junio": 6, "june": 6,
    "jul": 7, "julio": 7, "july": 7,
    "ago": 8, "agosto": 8, "aug": 8, "august": 8,
    "sep": 9, "sept": 9, "septiembre": 9, "september": 9,
    "oct": 10, "octubre": 10, "october": 10,
    "nov": 11, "noviembre": 11, "november": 11,
    "dic": 12, "diciembre": 12, "dec": 12, "december": 12,
}
_PIES_BROKER = {"total", "totales", "suma", "resumen", "summary", "grandtotal", "saldo"}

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


def huella_movimiento(tipo: str, ticker: str, acciones: str, precio_o_importe: str,
                      fecha: str) -> str:
    """Huella con tipo: misma fila como compra y como venta no es la misma operacion."""
    base = f"{tipo}|{ticker}|{acciones}|{precio_o_importe}|{fecha}"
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
        "omitidas": [],
        "duplicadas": [],
        "ya_importadas": [],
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
    if "empresa" not in indices or "acciones" not in indices:
        return None
    if "precio" not in indices and "coste_total" not in indices:
        return None
    return indices


def _celda(fila: list[object], indice: int) -> object:
    return fila[indice] if indice < len(fila) else ""


def _clave_nombre(valor: object) -> str:
    descompuesto = unicodedata.normalize("NFKD", _texto(valor))
    sin_acentos = "".join(c for c in descompuesto if not unicodedata.combining(c))
    return re.sub(r"[^a-z0-9]+", " ", sin_acentos.lower()).strip()


def _normalizar_ticker(valor: object, tickers_validos: set[str],
                       nombres: dict[str, str] | None = None) -> str:
    texto = _texto(valor).strip().upper()
    texto = re.sub(r"^(NASDAQ|NYSE|AMEX|LSE|OTC)\s*:\s*", "", texto)
    texto = texto.strip()
    for sufijo in (".O", ".N"):
        if texto.endswith(sufijo):
            texto = texto[:-len(sufijo)]
    # El snapshot escribe BRK-B: caben punto, barra y guion como separador de clase.
    variantes = tuple(dict.fromkeys((
        texto, texto.replace(".", "-"), texto.replace("/", "-"),
        texto.replace("-", "/"), texto.replace("-", "."),
        texto.replace(".", "/"), texto.replace("/", "."))))
    for variante in variantes:
        if variante in tickers_validos:
            return variante
    if nombres:
        resuelto = nombres.get(_clave_nombre(valor))
        if resuelto in tickers_validos:
            return str(resuelto).upper()
    return texto


def _grupo_miles_unico(limpio: str, separador: str) -> bool:
    # "1,250": un solo grupo de tres cifras; sin convencion del fichero no se sabe si son miles.
    entera, _, decimales = limpio.partition(separador)
    return (bool(re.fullmatch(r"[+-]?[1-9]\d{0,2}", entera))
            and len(decimales) == 3 and decimales.isdigit())


def _numero_a_decimal(valor: object, convencion: str | None = None) -> Decimal:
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
            if limpio.count(",") >= 2 and _RE_MILES_US.fullmatch(limpio):
                normal = limpio.replace(",", "")
            elif _RE_DEC_COMA.fullmatch(limpio):
                # Con un solo grupo de tres: miles o decimal segun la convencion del fichero.
                if _grupo_miles_unico(limpio, ","):
                    if convencion == "US":
                        normal = limpio.replace(",", "")
                    elif convencion == "ES":
                        normal = limpio.replace(",", ".")
                    else:
                        raise ValueError("ambiguo")
                else:
                    normal = limpio.replace(",", ".")
            else:
                raise ValueError("formato")
        elif "." in limpio:
            if limpio.count(".") >= 2 and _RE_MILES_ES.fullmatch(limpio):
                normal = limpio.replace(".", "")
            elif _RE_DEC_PUNTO.fullmatch(limpio):
                if _grupo_miles_unico(limpio, "."):
                    if convencion == "ES":
                        normal = limpio.replace(".", "")
                    elif convencion == "US":
                        normal = limpio
                    else:
                        raise ValueError("ambiguo")
                else:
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
    # Cabe en numeric(18,6) de compras: sin el corte, la BD rechazaría con un 500.
    if abs(numero) >= Decimal(10) ** 12:
        raise ValueError("fuera de rango")
    with localcontext() as ctx:
        ctx.prec = 60
        try:
            ajustado = numero.quantize(Decimal("0.000001"))
        except InvalidOperation as exc:
            raise ValueError("fuera de rango") from exc
    if ajustado != numero:
        raise ValueError("demasiados decimales")
    return numero


def _fecha_cabe(fecha: date) -> date | None:
    # Bolsa cerrada en fin de semana y fechas absurdas: mejor error de fila que dato falso.
    if fecha < FECHA_MINIMA or fecha.weekday() >= 5:
        return None
    return fecha


def _ultimo_dia_laborable(fecha: date) -> date:
    # Sin fecha en el fichero manda el ultimo dia de bolsa, no un sabado que luego no cabe.
    while fecha.weekday() >= 5:
        fecha -= timedelta(days=1)
    return fecha


def _sin_hora(texto: str) -> str:
    # Con hora: se queda el dia, que es lo que el broker anota como fecha de la operacion.
    return re.sub(
        r"[T ]\d{1,2}:\d{2}(:\d{2})?(\.\d+)?[ ]?(AM|PM|A\.M\.|P\.M\.)?"
        r"([+-]\d{2}:?\d{2}|Z)?$",
        "", texto, flags=re.IGNORECASE)


def _parsear_fecha(valor: object, formato: str = "DMY") -> date | None:
    if isinstance(valor, datetime):
        return _fecha_cabe(valor.date())
    if isinstance(valor, date):
        return _fecha_cabe(valor)
    texto = _sin_hora(_texto(valor).strip())
    coincidencia = _RE_ISO.fullmatch(texto)
    if coincidencia:
        try:
            return _fecha_cabe(date(int(coincidencia.group(1)), int(coincidencia.group(2)),
                                     int(coincidencia.group(3))))
        except ValueError:
            return None
    coincidencia = _RE_DMY.fullmatch(texto)
    if coincidencia:
        primero = int(coincidencia.group(1))
        segundo = int(coincidencia.group(3))
        anio = int(coincidencia.group(4))
        orden = [(anio, primero, segundo), (anio, segundo, primero)] \
            if formato == "MDY" else [(anio, segundo, primero), (anio, primero, segundo)]
        for anio_c, mes, dia in orden:
            try:
                return _fecha_cabe(date(anio_c, mes, dia))
            except ValueError:
                continue
        return None
    coincidencia = re.fullmatch(r"(\d{1,2})[ ./-]([^\W\d_]+?)[ ./-](\d{4})", texto, re.IGNORECASE)
    if coincidencia:
        clave = _clave_nombre(coincidencia.group(2)).replace(" ", "")
        mes = _MESES_TEXTO.get(clave) or _MESES_TEXTO.get(clave[:3])
        if mes:
            try:
                return _fecha_cabe(date(int(coincidencia.group(3)), mes,
                                        int(coincidencia.group(1))))
            except ValueError:
                return None
        return None
    coincidencia = re.fullmatch(r"([^\W\d_]+?)[ ]+(\d{1,2})(?:,)?[ ]+(\d{4})", texto, re.IGNORECASE)
    if coincidencia:
        clave = _clave_nombre(coincidencia.group(1)).replace(" ", "")
        mes = _MESES_TEXTO.get(clave) or _MESES_TEXTO.get(clave[:3])
        if mes:
            try:
                return _fecha_cabe(date(int(coincidencia.group(3)), mes,
                                        int(coincidencia.group(2))))
            except ValueError:
                return None
    return None


def _detectar_formato_fechas(datos: list[tuple[int, list[object]]],
                              indice: int) -> tuple[str, bool]:
    # Una fecha inequivoca en el fichero fija el orden de todas las demas del mismo fichero.
    # La hora se quita antes: "03/16/2026 10:15:00" tambien es prueba de orden MDY.
    dmy = mdy = 0
    for _, fila in datos:
        texto = _sin_hora(_texto(_celda(fila, indice)).strip())
        coincidencia = _RE_DMY.fullmatch(texto)
        if not coincidencia:
            continue
        primero, segundo = int(coincidencia.group(1)), int(coincidencia.group(3))
        if primero > 12 and segundo <= 12:
            dmy += 1
        elif segundo > 12 and primero <= 12:
            mdy += 1
    return ("MDY" if mdy > dmy else "DMY"), (dmy + mdy) > 0


def _convencion_de_numero(limpio: str) -> str | None:
    # Prueba US/ES que deja un numero, o None si no prueba nada ("1,250" a secas no prueba).
    # Una celda no numerica ("N.A") no vota: su punto no es separador decimal de nada.
    if not re.fullmatch(r"[+-]?[0-9][0-9.,]*", limpio):
        return None
    if "." in limpio and "," in limpio:
        return "ES" if limpio.rfind(",") > limpio.rfind(".") else "US"
    for separador, convencion_miles in ((",", "US"), (".", "ES")):
        if separador not in limpio:
            continue
        partes = limpio.lstrip("+-").split(separador)
        if len(partes) >= 3:
            if (re.fullmatch(r"[1-9]\d{0,2}", partes[0])
                    and all(len(p) == 3 and p.isdigit() for p in partes[1:])):
                return convencion_miles
            return None
        if len(partes) == 2 and not _grupo_miles_unico(limpio, separador):
            # Un solo separador fuera del patron de miles: ese signo es el decimal.
            return "ES" if separador == "," else "US"
        return None
    return None


def _detectar_convencion_numeros(datos: list[tuple[int, list[object]]],
                                 indices: dict[str, int], separador: str | None,
                                 formato: str, formato_probado: bool) -> str | None:
    # Primero la evidencia del propio fichero; el separador y el orden de fechas, despues.
    votos: set[str] = set()
    for _, fila in datos:
        for campo in ("acciones", "precio", "coste_total"):
            if campo not in indices:
                continue
            celda = _celda(fila, indices[campo])
            if not isinstance(celda, str):
                continue
            limpio = _RE_ESPACIOS.sub("", celda.strip())
            if limpio:
                convencion = _convencion_de_numero(limpio)
                if convencion:
                    votos.add(convencion)
    if len(votos) == 1:
        return votos.pop()
    if separador == ";":
        return "ES"
    if separador == ",":
        return "US"
    if formato_probado:
        return "US" if formato == "MDY" else "ES"
    return None


def _tipo_de_fila(fila: list[object],
                  indices: dict[str, int]) -> tuple[str | None, str | None]:
    # Sin columna de tipo, todo era compra: asi llegaron siempre los ficheros viejos.
    if "tipo" not in indices:
        return "compra", None
    valor = _clave_nombre(_celda(fila, indices["tipo"])).replace(" ", "")
    if not valor:
        return "compra", None
    if "split" in valor:
        return "split", None
    if valor.startswith(("sell", "vent", "sold", "sale")) or valor in {"salida", "cierre"}:
        return "venta", None
    if "divid" in valor or valor in {"div", "distribution", "distribucion"}:
        return "dividendo", None
    if valor.startswith(("buy", "compra", "bought", "purchase")) \
            or valor in {"entrada", "long", "apertura", "adquisicion"}:
        return "compra", None
    return None, "tipo_no_soportado"


def _motivo_tipo(fila: list[object], indices: dict[str, int]) -> str | None:
    _tipo, motivo = _tipo_de_fila(fila, indices)
    return motivo


def _normalizar_fila(
    fila: list[object],
    indices: dict[str, int],
    tickers_validos: set[str],
    hoy: date,
    formato_fecha: str = "DMY",
    nombres: dict[str, str] | None = None,
    convencion: str | None = None,
) -> dict | str:
    tipo, motivo_tipo = _tipo_de_fila(fila, indices)
    if motivo_tipo is not None:
        return motivo_tipo
    ticker = _normalizar_ticker(_celda(fila, indices["empresa"]), tickers_validos, nombres)
    if ticker not in tickers_validos:
        return "ticker_desconocido"
    if "fecha" in indices:
        celda_fecha = _celda(fila, indices["fecha"])
        if isinstance(celda_fecha, (date, datetime)):
            fecha_valor = _parsear_fecha(celda_fecha, formato_fecha)
        elif _texto(celda_fecha).strip() == "":
            fecha_valor = hoy
        else:
            fecha_valor = _parsear_fecha(celda_fecha, formato_fecha)
            if fecha_valor is None:
                return "fecha_invalida"
    else:
        fecha_valor = hoy
    if fecha_valor is None:
        return "fecha_invalida"
    if fecha_valor > hoy:
        return "fecha_futura"
    fecha_txt = fecha_valor.isoformat()
    if tipo == "split":
        # El split no se importa: ya lo aplica el calendario de mercado al leer.
        return {"ticker": ticker, "tipo": "split", "acciones": "", "precio": "",
                "importe": "", "fecha": fecha_txt}
    if tipo == "dividendo":
        # El importe cobrado manda: columna de importe si la hay, si no la de precio.
        columna = "coste_total" if "coste_total" in indices else "precio"
        if columna not in indices:
            return "numero_invalido"
        try:
            importe = _numero_a_decimal(_celda(fila, indices[columna]), convencion)
        except ValueError as exc:
            return "numero_ambiguo" if str(exc) == "ambiguo" else "numero_invalido"
        if importe <= 0:
            return "valor_no_positivo"
        return {"ticker": ticker, "tipo": "dividendo", "acciones": "", "precio": "",
                "importe": format(importe, "f"), "fecha": fecha_txt}
    try:
        acciones = _numero_a_decimal(_celda(fila, indices["acciones"]), convencion)
    except ValueError as exc:
        return "numero_ambiguo" if str(exc) == "ambiguo" else "numero_invalido"
    if acciones <= 0:
        return "valor_no_positivo"
    if "precio" in indices:
        try:
            precio = _numero_a_decimal(_celda(fila, indices["precio"]), convencion)
        except ValueError as exc:
            return "numero_ambiguo" if str(exc) == "ambiguo" else "numero_invalido"
    else:
        # Cost Basis es el coste total: el precio por acción sale de dividirlo.
        try:
            coste_total = _numero_a_decimal(_celda(fila, indices["coste_total"]), convencion)
        except ValueError as exc:
            return "numero_ambiguo" if str(exc) == "ambiguo" else "numero_invalido"
        if coste_total <= 0:
            return "valor_no_positivo"
        with localcontext() as ctx:
            ctx.prec = 28
            precio = (coste_total / acciones).quantize(Decimal("0.000001")).normalize()
    if precio <= 0:
        return "valor_no_positivo"
    return {
        "ticker": ticker,
        "tipo": tipo or "compra",
        "acciones": format(acciones, "f"),
        "precio": format(precio, "f"),
        "importe": "",
        "fecha": fecha_txt,
    }


def _contenido_fila(fila: list[object]) -> str:
    partes = [_texto(celda).strip() for celda in fila]
    return " · ".join(p for p in partes if p)[:160]


def _procesar_filas(
    filas: list[tuple[int, list[object]]],
    separador: str | None,
    codificacion: str | None,
    tickers_validos: set[str],
    nombres: dict[str, str] | None = None,
    validar_ventas: bool = True,
) -> dict:
    # Los informes del broker suelen traer título antes de la cabecera: se busca.
    posicion_cabecera = None
    indices = None
    no_vacias = 0
    for posicion, (_, fila) in enumerate(filas):
        # Las vacias tambien cuentan: sin tope se pasean cientos de miles de filas en blanco.
        if posicion >= MAX_XLSX_FILAS_VISITADAS:
            break
        if _fila_vacia(fila):
            continue
        no_vacias += 1
        if no_vacias > 20:
            break
        indices = _mapear_cabecera(fila)
        if indices is not None:
            posicion_cabecera = posicion
            break
    if posicion_cabecera is None or indices is None:
        return _resultado_error("cabecera_invalida", separador, codificacion)
    datos = []
    for numero, fila in filas[posicion_cabecera + 1:]:
        if _fila_vacia(fila):
            continue
        clave_empresa = _clave_nombre(_celda(fila, indices["empresa"])).replace(" ", "")
        if clave_empresa in _PIES_BROKER:
            continue
        datos.append((numero, fila))
        if len(datos) > MAX_FILAS:
            return _resultado_error("demasiadas_filas", separador, codificacion)
    formato_fecha, formato_probado = _detectar_formato_fechas(datos, indices["fecha"]) \
        if "fecha" in indices else ("DMY", False)
    convencion = _detectar_convencion_numeros(
        datos, indices, separador, formato_fecha, formato_probado)
    hoy = _ultimo_dia_laborable(datetime.now(_ZONA_NY).date())
    filas_ok: list[dict] = []
    filas_error: list[dict] = []
    omitidas: list[dict] = []
    contenido_por_fila: dict[int, str] = {}
    for numero, fila in datos:
        contenido_por_fila[numero] = _contenido_fila(fila)
        normalizada = _normalizar_fila(
            fila, indices, tickers_validos, hoy, formato_fecha, nombres, convencion)
        if isinstance(normalizada, str):
            filas_error.append(
                {"fila": numero, "motivo": normalizada, "contenido": _contenido_fila(fila)})
            continue
        if normalizada.get("tipo") == "split":
            omitidas.append({"fila": numero, "motivo": "split_omitido",
                             "contenido": _contenido_fila(fila)})
            continue
        # Dos filas iguales pueden ser dos compras reales: entran las dos (B15).
        filas_ok.append({"fila": numero, **normalizada})
    # Una venta sin acciones previas en el propio fichero ya nace rechazada; con
    # cartera destino la valida la ruta contra lo que ya tenia, con splits incluidos.
    if not validar_ventas:
        return {
            "separador": separador,
            "codificacion": codificacion,
            "filas_ok": filas_ok,
            "filas_error": filas_error,
            "omitidas": omitidas,
            "duplicadas": [],
            "ya_importadas": [],
            "error": None,
        }
    disponibles: dict[str, Decimal] = {}
    ordenadas = sorted(filas_ok, key=lambda f: (
        f["fecha"], 1 if f.get("tipo") == "venta" else 0, f["fila"]))
    rechazadas_venta: set[int] = set()
    for fila_ok in ordenadas:
        tipo_f = fila_ok.get("tipo") or "compra"
        if tipo_f == "dividendo":
            continue
        cantidad = Decimal(fila_ok["acciones"])
        if tipo_f == "venta":
            if cantidad > disponibles.get(fila_ok["ticker"], Decimal(0)):
                rechazadas_venta.add(fila_ok["fila"])
            else:
                disponibles[fila_ok["ticker"]] -= cantidad
        else:
            disponibles[fila_ok["ticker"]] = \
                disponibles.get(fila_ok["ticker"], Decimal(0)) + cantidad
    if rechazadas_venta:
        filas_ok = [f for f in filas_ok if f["fila"] not in rechazadas_venta]
        for numero in sorted(rechazadas_venta):
            filas_error.append({"fila": numero, "motivo": "venta_supera",
                                "contenido": contenido_por_fila.get(numero, "")})
        filas_error.sort(key=lambda f: f["fila"])
    return {
        "separador": separador,
        "codificacion": codificacion,
        "filas_ok": filas_ok,
        "filas_error": filas_error,
        "omitidas": omitidas,
        "duplicadas": [],
        "ya_importadas": [],
        "error": None,
    }


def _contar_miembro_crudo(zf: zipfile.ZipFile, info: zipfile.ZipInfo,
                           total: int) -> int | None:
    # Descomprime el flujo real del miembro sin fiarse del tamano declarado en el indice.
    # Devuelve el nuevo total, o None si el miembro no se puede contar (openpyxl lo rechazara).
    import zlib

    if info.flag_bits & 0x1:
        return None
    fp = zf.fp
    try:
        fp.seek(info.header_offset)
        cabecera = fp.read(30)
        if len(cabecera) < 30 or cabecera[:4] != b"PK\x03\x04":
            return None
        largo_nombre, largo_extra = struct.unpack("<HH", cabecera[26:30])
        fp.seek(largo_nombre + largo_extra, io.SEEK_CUR)
        restantes = info.compress_size
        if info.compress_type == zipfile.ZIP_STORED:
            while restantes > 0:
                trozo = fp.read(min(65536, restantes))
                if not trozo:
                    return None
                restantes -= len(trozo)
                total += len(trozo)
                if total > MAX_XLSX_DESCOMPRIMIDO:
                    return total
            return total
        if info.compress_type != zipfile.ZIP_DEFLATED:
            with zf.open(info) as miembro:
                while True:
                    trozo = miembro.read(65536)
                    if not trozo:
                        break
                    total += len(trozo)
                    if total > MAX_XLSX_DESCOMPRIMIDO:
                        return total
            return total
        descompresor = zlib.decompressobj(-15)
        while restantes > 0 and not descompresor.eof:
            entrada = fp.read(min(65536, restantes))
            if not entrada:
                return None
            restantes -= len(entrada)
            while entrada:
                salida = descompresor.decompress(entrada, 65536)
                total += len(salida)
                if total > MAX_XLSX_DESCOMPRIMIDO:
                    return total
                entrada = descompresor.unconsumed_tail
                if not salida and not entrada:
                    break
        # Flujo deflate truncado: no se conto entero y openpyxl podria inflarlo igual.
        if info.compress_size > 0 and not descompresor.eof:
            return None
        return total
    except Exception:
        return None


def _xlsx_demasiado_grande(contenido: bytes) -> bool:
    # El tamano declarado del zip se puede falsear: se cuentan los bytes reales al descomprimir.
    total = 0
    try:
        with zipfile.ZipFile(io.BytesIO(contenido)) as zf:
            for info in zf.infolist():
                if info.is_dir():
                    continue
                contado = _contar_miembro_crudo(zf, info, total)
                # Sin conteo no hay envio: un miembro ilegible cierra el archivo entero.
                if contado is None:
                    return True
                total = contado
                if total > MAX_XLSX_DESCOMPRIMIDO:
                    return True
    except Exception:
        return False
    return False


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
        primera: list[tuple[int, list[object]]] | None = None
        for hoja in libro.worksheets:
            filas: list[tuple[int, list[object]]] = []
            cabecera = False
            datos = 0
            no_vacias = 0
            visitadas = 0
            for indice, fila_tupla in enumerate(hoja.iter_rows(values_only=True), start=1):
                # Tope de filas paseadas, vacias incluidas: 200.000 en blanco paran aqui.
                visitadas += 1
                if visitadas > MAX_XLSX_FILAS_VISITADAS:
                    break
                fila = list(fila_tupla)
                if _fila_vacia(fila):
                    continue
                no_vacias += 1
                if not cabecera and _mapear_cabecera(fila) is not None:
                    cabecera = True
                    filas.append((indice, fila))
                    continue
                filas.append((indice, fila))
                if cabecera:
                    datos += 1
                    if datos > MAX_FILAS:
                        break
                elif no_vacias > 25:
                    break
            if primera is None:
                primera = filas
            if cabecera:
                return filas
        return primera
    finally:
        libro.close()


def previsualizar(nombre_fichero: str, contenido: bytes,
                  tickers_validos: set[str],
                  nombres: dict[str, str] | None = None,
                  validar_ventas: bool = True) -> dict:
    """Returns the preview dict described in the Seguimiento import plan."""
    if len(contenido) > MAX_BYTES:
        return _resultado_error("fichero_demasiado_grande")
    extension = os.path.splitext(nombre_fichero.lower())[1]
    if extension == ".xlsx":
        if not contenido.strip():
            return _resultado_error("fichero_vacio")
        if _xlsx_demasiado_grande(contenido):
            return _resultado_error("fichero_demasiado_grande")
        filas = _leer_xlsx(contenido)
        if filas is None:
            return _resultado_error("formato_no_soportado")
        return _procesar_filas(filas, None, None, tickers_validos, nombres, validar_ventas)
    if extension != ".csv":
        return _resultado_error("formato_no_soportado")
    if not contenido.strip():
        return _resultado_error("fichero_vacio")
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
    con_cabecera: list[tuple[str, list[tuple[int, list[str]]]]] = []
    for separador in _SEPARADORES:
        filas = _leer_csv(texto, separador)
        if filas is None:
            continue
        if _columnas_consistentes(filas):
            validos.append((separador, filas))
        # Con título o pie del broker las columnas no son uniformes: manda la cabecera.
        posicion_cabecera = None
        indices = None
        no_vacias = 0
        for posicion, (_, fila) in enumerate(filas):
            if _fila_vacia(fila):
                continue
            no_vacias += 1
            if no_vacias > 20:
                break
            indices = _mapear_cabecera(fila)
            if indices is not None:
                posicion_cabecera = posicion
                break
        if posicion_cabecera is None or indices is None:
            continue
        ancho = len(filas[posicion_cabecera][1])
        buenas = malas = 0
        for _, fila in filas[posicion_cabecera + 1:]:
            if _fila_vacia(fila):
                continue
            if _clave_nombre(_celda(fila, indices["empresa"])).replace(" ", "") in _PIES_BROKER:
                continue
            if len(fila) == ancho:
                buenas += 1
            else:
                malas += 1
        if buenas and malas <= buenas // 5:
            con_cabecera.append((separador, filas))
    candidatos = con_cabecera or validos
    if not candidatos:
        return _resultado_error("separador_no_detectado", None, codificacion)
    if len(candidatos) > 1:
        return _resultado_error("separador_ambiguo", None, codificacion)
    separador, filas = candidatos[0]
    return _procesar_filas(filas, separador, codificacion, tickers_validos, nombres,
                           validar_ventas)
