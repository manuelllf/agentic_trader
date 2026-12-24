"""Vigía: alarmas en código que deciden si hay motivo para despertar al agente. Sin IA."""
from __future__ import annotations

from dataclasses import dataclass
from datetime import date, datetime
from decimal import Decimal, InvalidOperation
from typing import Any, Literal

from app.agente.datos import Extendido
from app.agente.limites import LIMITES, Alerta, Cartera, alertas_de_cartera

ZERO = Decimal("0")
UNO = Decimal("1")
CUATRO = Decimal("0.0001")
# Variación diaria en valor absoluto que obliga a mirar la posición.
UMBRAL_MOVIMIENTO = Decimal("0.08")
# Con resultados de esa empresa de hoy o de ayer, lo que importa es la reacción: umbral menor.
UMBRAL_RESULTADOS = Decimal("0.03")
# Por debajo de este volumen en la franja, el último precio puede ser una sola operación suelta.
VOLUMEN_MIN_EXTENDIDO = 10_000


@dataclass(frozen=True)
class Nivel:
    ticker: str
    precio: Decimal
    direccion: Literal["arriba", "abajo"]
    motivo: str
    # Día en que se fijó el precio, en las unidades de ese día; None en los viejos.
    fecha: date | None = None


@dataclass(frozen=True)
class Evento:
    ticker: str
    fecha: date
    tipo: Literal["resultados", "binario"]


def niveles_desde_json(ticker: str, datos: list[dict]) -> list[Nivel]:
    """Convierte `seguimiento.niveles`; lo mal formado se descarta sin lanzar."""
    if not isinstance(datos, list):
        return []
    out: list[Nivel] = []
    for item in datos:
        if not isinstance(item, dict):
            continue
        try:
            precio = Decimal(str(item.get("precio")))
        except (InvalidOperation, ValueError):
            continue
        # Se comprueba finitud antes de comparar: un NaN no admite comparaciones.
        if not precio.is_finite() or precio <= ZERO:
            continue
        sentido = item.get("direccion")
        if sentido == "arriba":
            direccion: Literal["arriba", "abajo"] = "arriba"
        elif sentido == "abajo":
            direccion = "abajo"
        else:
            continue
        fecha_raw = item.get("fecha")
        try:
            fecha_nivel = date.fromisoformat(str(fecha_raw)[:10]) if fecha_raw else None
        except ValueError:
            fecha_nivel = None
        out.append(Nivel(ticker, precio, direccion, str(item.get("motivo") or ""), fecha_nivel))
    return out


def ajustar_nivel(nivel: Nivel, factor: Decimal) -> Nivel:
    """El mismo nivel en las unidades posteriores a un split (factor 1 lo deja igual)."""
    if factor == UNO:
        return nivel
    return Nivel(nivel.ticker, nivel.precio / factor, nivel.direccion, nivel.motivo,
                 nivel.fecha)


def _cruza(nivel: Nivel, previo: Decimal, hoy: Decimal) -> bool:
    if nivel.direccion == "arriba":
        return previo < nivel.precio <= hoy
    return previo > nivel.precio >= hoy


def _por_ticker(alertas: list[Alerta]) -> list[Alerta]:
    # Orden estable: el ticker decide el orden y las alertas sin ticker van al final.
    return sorted(alertas, key=lambda a: (a.ticker is None, a.ticker or ""))


def _sin_duplicados(alertas: list[Alerta]) -> list[Alerta]:
    # Un nivel distinto del mismo ticker es otra alerta; el resto se cuenta una vez.
    vistas: set[tuple[str, str | None, Decimal | None]] = set()
    out: list[Alerta] = []
    for a in alertas:
        clave = (a.codigo, a.ticker, a.valor if a.codigo == "nivel_cruzado" else None)
        if clave in vistas:
            continue
        vistas.add(clave)
        out.append(a)
    return out


def revisar(cartera: Cartera, cierres: dict[str, Decimal], cierres_previos: dict[str, Decimal],
            niveles: list[Nivel], eventos: list[Evento], hoy: date) -> list[Alerta]:
    """Reúne las alarmas del día: cartera, niveles cruzados, eventos próximos y movimientos."""
    en_cartera = {p.ticker for p in cartera.posiciones}
    vigilados = en_cartera | {n.ticker for n in niveles}

    cruzados: list[Alerta] = []
    for n in niveles:
        hoy_c = cierres.get(n.ticker)
        previo = cierres_previos.get(n.ticker)
        if hoy_c is None or previo is None:
            continue
        if _cruza(n, previo, hoy_c):
            cruzados.append(Alerta("nivel_cruzado", n.ticker, n.precio))

    proximos: list[Alerta] = []
    for e in eventos:
        if e.ticker not in vigilados:
            continue
        dias = (e.fecha - hoy).days
        if 0 <= dias <= LIMITES.dias_sin_abrir_antes_de_evento:
            proximos.append(Alerta("evento_proximo", e.ticker, Decimal(dias)))

    movidas: list[Alerta] = []
    for p in cartera.posiciones:
        hoy_c = cierres.get(p.ticker)
        previo = cierres_previos.get(p.ticker)
        if hoy_c is None or previo is None or previo <= ZERO:
            continue
        variacion = hoy_c / previo - UNO
        if abs(variacion) >= UMBRAL_MOVIMIENTO:
            movidas.append(Alerta("movimiento_fuerte", p.ticker, variacion))

    grupos = [_por_ticker(alertas_de_cartera(cartera)), _por_ticker(cruzados),
              _por_ticker(proximos), _por_ticker(movidas)]
    return _sin_duplicados([a for g in grupos for a in g])


def hay_que_despertar(alertas: list[Alerta]) -> bool:
    return len(alertas) > 0


# Alertas de cartera: entrar en el estado despierta una vez; repetirlo ya no es novedad.
CODIGOS_CARTERA = ("revision_caida_posicion", "revision_peso",
                   "cartera_defensiva", "cartera_pausa")


def novedades(alertas: list[Alerta], movimientos: list[Movimiento],
              posiciones: set[str],
              previas: set[tuple[str, str | None]] | None = None,
              ) -> dict[str, list[dict[str, Any]]]:
    """Lo que cuenta como novedad para llamar al modelo, con los umbrales de `revisar` y de
    `movimientos_extendidos` ya aplicados. De cartera solo cuenta entrar en el estado:
    lo que ya estaba en la revisión anterior (`previas`) no vuelve a despertar."""
    out: dict[str, list[dict[str, Any]]] = {
        "nivel_cruzado": [], "movimiento_fuerte": [], "resultados": [],
        "movimientos_extendidos": [], "cartera": []}
    vistos_resultados: set[str] = set()
    vistos_cartera: set[tuple[str, str | None]] = set()
    for a in alertas:
        if a.codigo in CODIGOS_CARTERA:
            clave = (a.codigo, a.ticker)
            if clave in vistos_cartera or (previas is not None and clave in previas):
                continue
            vistos_cartera.add(clave)
            out["cartera"].append({"codigo": a.codigo, "ticker": a.ticker,
                                   "valor": str(a.valor)})
            continue
        if a.ticker is None:
            continue
        if a.codigo == "nivel_cruzado":
            out["nivel_cruzado"].append({"ticker": a.ticker, "valor": str(a.valor)})
        elif a.codigo == "movimiento_fuerte":
            out["movimiento_fuerte"].append({"ticker": a.ticker, "valor": str(a.valor)})
        elif (a.codigo == "evento_proximo" and a.valor == ZERO and a.ticker in posiciones
                and a.ticker not in vistos_resultados):
            out["resultados"].append({"ticker": a.ticker, "valor": str(a.valor)})
            vistos_resultados.add(a.ticker)
    for m in movimientos:
        valor = str(m.variacion.quantize(CUATRO))
        out["movimientos_extendidos"].append(
            {"ticker": m.ticker, "valor": valor, "resultados": m.por_resultados})
        if (m.por_resultados and m.ticker in posiciones
                and m.ticker not in vistos_resultados):
            out["resultados"].append({"ticker": m.ticker, "valor": valor})
            vistos_resultados.add(m.ticker)
    out["cartera"].sort(key=lambda c: (c["codigo"], c["ticker"] or ""))
    return out


@dataclass(frozen=True)
class Movimiento:
    """Un movimiento fuerte fuera de sesión, para que el agente lo lea y decida."""

    ticker: str
    franja: str
    variacion: Decimal
    precio: Decimal
    referencia: Decimal
    volumen: int
    hasta: datetime
    por_resultados: bool

    def datos(self) -> dict[str, Any]:
        return {"valor": str(self.variacion.quantize(CUATRO)), "precio": str(self.precio),
                "referencia": str(self.referencia), "volumen": self.volumen,
                "hasta": self.hasta.isoformat(), "resultados": self.por_resultados}


def movimientos_extendidos(franja: str, referencias: dict[str, Decimal],
                           extendidos: dict[str, Extendido], resultados: dict[str, date],
                           hoy: date) -> list[Movimiento]:
    """Empresas cuyo último precio de la franja se aleja de su referencia (el cierre previo en
    el premarket, el cierre de hoy en el postmarket). Solo registra: no decide nada."""
    out: list[Movimiento] = []
    for ticker, e in sorted(extendidos.items()):
        referencia = referencias.get(ticker)
        if referencia is None or referencia <= ZERO or e.volumen < VOLUMEN_MIN_EXTENDIDO:
            continue
        fecha = resultados.get(ticker)
        por_resultados = fecha is not None and 0 <= (hoy - fecha).days <= 1
        variacion = e.ultimo / referencia - UNO
        umbral = UMBRAL_RESULTADOS if por_resultados else UMBRAL_MOVIMIENTO
        if abs(variacion) >= umbral:
            out.append(Movimiento(ticker, franja, variacion, e.ultimo, referencia, e.volumen,
                                  e.hasta, por_resultados))
    return out
