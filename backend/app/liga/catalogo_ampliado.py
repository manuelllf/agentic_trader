"""El catálogo que usa la app: cada regla con su frase, su ayuda y, si es una lista, sus empresas.

La web sigue pidiendo el catálogo de siempre; este solo añade campos y las reglas de la BD."""

from __future__ import annotations

from app.i18n import Locale, present_catalog
from app.liga import catalogo_bd
from app.liga.motor.catalogo import CATALOGO, ReglaCatalogo, reglas_de_datos
from app.liga.nombres_empresas import corto

# Frase y ayuda de las reglas que viven en el código: (frase es, frase en, ayuda es, ayuda en).
_CLASICAS: dict[str, tuple[str, str, str, str]] = {
    "tamano": ("de {v} en bolsa", "worth {v}",
               "El tamaño de la empresa en bolsa: precio por acción multiplicado por las acciones "
               "en circulación.",
               "Company size: share price multiplied by shares outstanding."),
    "deuda": ("con deuda neta de menos de {v} veces el EBITDA",
              "with net debt below {v}x EBITDA",
              "La deuda neta respecto al EBITDA. Si la caja cubre la deuda, pasa.",
              "Net debt relative to EBITDA. If cash covers the debt, it passes."),
    "caja_neta": ("con más caja que deuda", "with more cash than debt",
                  "Si la caja supera a la deuda. Compara caja total y deuda total.",
                  "Whether cash exceeds debt. Compares total cash and total debt."),
    "deuda_pn": ("con deuda por debajo del {v} % de su patrimonio",
                 "with debt below {v}% of equity",
                 "Deuda total dividida por patrimonio neto.", "Total debt divided by equity."),
    "liquidez_corriente": ("con liquidez de {v} o más", "with a current ratio of {v} or more",
                           "Activos corrientes divididos por pasivos corrientes.",
                           "Current assets divided by current liabilities."),
    "barata": ("que no pasen de PER {v}", "with a P/E no higher than {v}",
               "El precio que pagas por sus beneficios. PER: precio por acción dividido por "
               "beneficio anual por acción.",
               "The price you pay for earnings. P/E: share price divided by annual earnings per "
               "share."),
    "pb": ("a menos de {v} veces su valor contable", "at less than {v} times book value",
           "Capitalización dividida por patrimonio neto.", "Market value divided by equity."),
    "ev_ebitda": ("con un EV/EBITDA de {v} como mucho", "with an EV/EBITDA of {v} at most",
                  "El valor del negocio respecto a su resultado operativo.",
                  "The value of the business relative to its operating result."),
    "fcf": ("que den un {v} % de caja libre", "with a {v}% free cash flow yield",
            "La caja libre generada respecto al precio.",
            "Free cash generated relative to the price."),
    "dividendo": ("que repartan un {v} % o más", "paying {v}% or more in dividends",
                  "El dividendo anual respecto al precio.",
                  "The annual dividend relative to the price."),
    "payout": ("que no repartan más del {v} % de lo que ganan",
               "paying out no more than {v}% of earnings",
               "Dividendos divididos por beneficio neto.", "Dividends divided by net income."),
    "crecen": ("que vendan un {v} % más que hace un año", "selling {v}% more than a year ago",
               "Variación de ingresos respecto al mismo periodo del año anterior.",
               "Change in revenue versus the same period a year earlier."),
    "rentables": ("con un ROE del {v} % o más", "with an ROE of {v}% or more",
                  "La rentabilidad del patrimonio. ROE: beneficio neto dividido por patrimonio "
                  "neto.",
                  "Return on equity: net income divided by equity."),
    "margen": ("con un margen del {v} % o más", "with a margin of {v}% or more",
               "Qué parte de las ventas queda como resultado operativo.",
               "How much of sales is left as operating income."),
    "roa": ("con un ROA del {v} % o más", "with an ROA of {v}% or more",
            "Beneficio neto dividido por activos totales.", "Net income divided by total assets."),
    "margen_neto": ("con un margen neto del {v} % o más", "with a net margin of {v}% or more",
                    "Qué parte de las ventas queda como beneficio neto.",
                    "How much of sales is left as net income."),
    "beta": ("con una beta de {v} como mucho", "with a beta of {v} at most",
             "Cuánto se mueve la acción cuando se mueve el mercado.",
             "How much the share moves when the market moves."),
    "castigadas_pct": ("que hayan caído un {v} % desde su máximo", "down {v}% from their high",
                       "La caída desde el máximo de 52 semanas.",
                       "The fall from the 52-week high."),
    "fuerza_sp": ("que le saquen {v} puntos al S&P en un año",
                  "beating the S&P by {v} points over a year",
                  "Rentabilidad de 52 semanas de la acción menos la del S&P 500.",
                  "52-week return of the share minus that of the S&P 500."),
    "liquidez": ("que muevan {v} M$ al día", "trading ${v}M a day",
                 "Precio multiplicado por volumen medio diario.",
                 "Price multiplied by average daily volume."),
    "directivos": ("con un {v} % en manos de sus directivos", "with {v}% held by insiders",
                   "Acciones de directivos divididas por acciones totales.",
                   "Insider shares divided by total shares."),
    "cortos": ("con menos del {v} % en corto", "with less than {v}% sold short",
               "Acciones vendidas en corto respecto al capital flotante.",
               "Shares sold short relative to the free float."),
    "sin_bancos": ("que no sean bancos", "that are not banks", "Excluye empresas bancarias.",
                   "Excludes banks."),
    "sin_energia": ("fuera de la energía", "outside energy", "Excluye el sector energético.",
                    "Excludes the energy sector."),
    "sin_tabaco": ("sin tabaco", "with no tobacco", "Excluye empresas de tabaco.",
                   "Excludes tobacco companies."),
    "solo_chips": ("de semiconductores", "that make semiconductors",
                   "Incluye empresas de semiconductores.", "Includes semiconductor companies."),
    "solo_sectores": ("solo de {v}", "only in {v}",
                      "El sector de la empresa debe estar en la lista.",
                      "The company's sector must be on the list."),
    "sin_sectores": ("sin {v}", "outside {v}",
                     "El sector de la empresa debe quedar fuera de la lista.",
                     "The company's sector must be off the list."),
}
_TOPES = frozenset({"barata", "pb", "ev_ebitda", "deuda", "deuda_pn", "payout", "beta", "cortos"})
_PORCENTAJES = frozenset({"fcf", "rentables", "roa", "margen", "margen_neto", "crecen", "deuda_pn",
                          "dividendo", "payout", "castigadas_pct", "directivos", "cortos"})


def forma(r: ReglaCatalogo) -> str:
    """Con qué control se edita en la app."""
    if r.clave == "tamano":
        return "tamano"
    if not r.parametros:
        return "fija"
    tipo = r.parametros[0].tipo
    if tipo == "empresas":
        return "lista" if r.empresas else "empresas"
    return "sectores" if tipo == "sectores" else "numero"


def _extra(r: ReglaCatalogo, locale: Locale, nombres: dict[str, str]) -> dict:
    i = 1 if locale == "en" else 0
    salida: dict = {"forma": forma(r), "suma": r.suma}
    if r.de_datos:
        salida |= {"frase": r.frases[i], "ayuda": r.ayudas[i], "unidad": r.unidad, "tope": r.tope}
        if r.frases_parcial:
            salida["frase_parcial"] = r.frases_parcial[i]
        if r.empresas:
            salida["empresas"] = [{"ticker": t, "nombre": corto(t, nombres.get(t)),
                                   "disponible": t in nombres} for t in r.empresas]
        return salida
    textos = _CLASICAS.get(r.clave)
    if textos:
        salida |= {"frase": textos[i], "ayuda": textos[2 + i]}
    unidad = " %" if r.clave in _PORCENTAJES else " M$" if r.clave == "liquidez" else ""
    return salida | {"unidad": unidad, "tope": r.clave in _TOPES}


def tickers_de_listas() -> list[str]:
    catalogo_bd.refrescar()
    return sorted({t for r in reglas_de_datos().values() for t in r.empresas})


def payload(base: dict, locale: Locale, nombres: dict[str, str]) -> dict:
    """`base` es el catálogo de siempre; `nombres`, los de las empresas que hay en la foto."""
    from app.liga.estrategias import regla_payload

    catalogo_bd.refrescar()
    salida = present_catalog(base, locale)
    for regla in salida["reglas"]:
        regla |= _extra(CATALOGO[regla["clave"]], locale, nombres)
    for r in reglas_de_datos().values():
        # La reserva viaja también, marcada: una receta puede llevarla aunque aún no se ofrezca.
        propia = regla_payload(r) | {"ofrecida": r.ofrecida} | _extra(r, locale, nombres)
        if locale == "en":
            propia["titulo"] = r.titulo_en
        if r.empresas:
            hay = [t for t in r.empresas if t in nombres]
            propia["parametros"][0]["defecto"] = hay or list(r.empresas)
        salida["reglas"].append(propia)
    return salida
