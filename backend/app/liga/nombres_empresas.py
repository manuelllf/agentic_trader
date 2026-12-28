"""Nombres de empresa como los dice la gente: «Apple», no «Apple Inc.». Solo presentación y
reconocimiento; el motor trabaja con el ticker."""

from __future__ import annotations

import re
import unicodedata

from sqlalchemy import bindparam, text
from sqlalchemy.orm import Session

CORTOS: dict[str, str] = {
    "AAL": "American Airlines", "AAPL": "Apple", "ABBV": "AbbVie", "ABNB": "Airbnb",
    "ABT": "Abbott", "ACN": "Accenture", "ADBE": "Adobe", "AEM": "Agnico Eagle", "AGX": "Argan",
    "ALK": "Alaska Air", "ALL": "Allstate", "ALNY": "Alnylam", "ALSN": "Allison Transmission",
    "AMD": "AMD", "AMGN": "Amgen", "AMT": "American Tower", "AMZN": "Amazon",
    "ASTS": "AST SpaceMobile", "AU": "AngloGold Ashanti", "AVGO": "Broadcom",
    "AXP": "American Express", "BA": "Boeing", "BAC": "Bank of America", "BKNG": "Booking",
    "BMY": "Bristol Myers Squibb", "BRK-B": "Berkshire Hathaway", "BSX": "Boston Scientific",
    "C": "Citigroup", "CCJ": "Cameco", "CHKP": "Check Point", "CMG": "Chipotle",
    "COIN": "Coinbase", "COST": "Costco", "CRDO": "Credo Technology", "CRM": "Salesforce",
    "CRWD": "CrowdStrike", "CVE": "Cenovus Energy", "CVX": "Chevron", "DAL": "Delta Air Lines",
    "DDI": "DoubleDown", "DG": "Dollar General", "DIS": "Disney", "DKNG": "DraftKings",
    "DLTR": "Dollar Tree", "DPZ": "Domino's Pizza", "ENPH": "Enphase", "EOG": "EOG Resources",
    "EQIX": "Equinix", "EXPE": "Expedia", "F": "Ford", "FSLR": "First Solar", "FTNT": "Fortinet",
    "GAMB": "Gambling.com", "GD": "General Dynamics", "GFI": "Gold Fields",
    "GILD": "Gilead Sciences", "GM": "General Motors", "GOOGL": "Alphabet", "HLT": "Hilton",
    "HRMY": "Harmony Biosciences", "INMD": "InMode", "INVA": "Innoviva", "IONQ": "IonQ",
    "JNJ": "Johnson & Johnson", "JPM": "JPMorgan Chase", "KGC": "Kinross Gold", "KO": "Coca-Cola",
    "KR": "Kroger", "LCID": "Lucid", "LEU": "Centrus Energy", "LHX": "L3Harris", "LI": "Li Auto",
    "LLY": "Eli Lilly", "LMT": "Lockheed Martin", "LUNR": "Intuitive Machines",
    "LUV": "Southwest", "LVS": "Las Vegas Sands", "MA": "Mastercard", "MAR": "Marriott",
    "MARA": "MARA Holdings", "MCD": "McDonald's", "MDT": "Medtronic", "META": "Meta",
    "MFC": "Manulife", "MGM": "MGM Resorts", "MRK": "Merck", "MSFT": "Microsoft",
    "MSTR": "Strategy", "MU": "Micron Technology", "NEM": "Newmont", "NET": "Cloudflare",
    "NFLX": "Netflix", "NIO": "NIO", "NKE": "Nike", "NOC": "Northrop Grumman",
    "NOW": "ServiceNow", "NTES": "NetEase", "NVDA": "Nvidia", "NVO": "Novo Nordisk",
    "NXT": "Nextpower", "O": "Realty Income", "OKLO": "Oklo", "OKTA": "Okta", "ORCL": "Oracle",
    "PANW": "Palo Alto Networks", "PDD": "PDD Holdings", "PEP": "PepsiCo", "PFE": "Pfizer",
    "PG": "Procter & Gamble", "PGR": "Progressive", "PL": "Planet Labs", "PLD": "Prologis",
    "PLTK": "Playtika", "PLTR": "Palantir", "PNC": "PNC", "PRDO": "Perdoceo Education",
    "PYPL": "PayPal", "QBTS": "D-Wave Quantum", "QCOM": "Qualcomm", "QUBT": "Quantum Computing",
    "RACE": "Ferrari", "RBLX": "Roblox", "REGN": "Regeneron", "RGTI": "Rigetti Computing",
    "RIOT": "Riot Platforms", "RIVN": "Rivian", "RKLB": "Rocket Lab", "RL": "Ralph Lauren",
    "RTX": "RTX", "RUN": "Sunrun", "SBUX": "Starbucks", "SEDG": "SolarEdge",
    "SIGA": "SIGA Technologies", "SMR": "NuScale Power", "SPG": "Simon Property",
    "SYK": "Stryker", "TGT": "Target", "TM": "Toyota", "TPR": "Tapestry", "TRV": "Travelers",
    "TSLA": "Tesla", "TSM": "Taiwan Semiconductor", "TTWO": "Take-Two", "UAL": "United Airlines",
    "USB": "U.S. Bancorp", "V": "Visa", "VRTX": "Vertex", "WFC": "Wells Fargo", "WMT": "Walmart",
    "WYNN": "Wynn Resorts", "XOM": "ExxonMobil", "XPEV": "XPeng", "YELP": "Yelp",
    "YUM": "Yum! Brands", "ZS": "Zscaler",
}

# Cómo las llama la gente cuando no es por su nombre.
ALIAS: dict[str, str] = {
    "google": "GOOGL", "facebook": "META", "instagram": "META", "whatsapp": "META",
    "youtube": "GOOGL", "exxon": "XOM", "jp morgan": "JPM", "jpmorgan": "JPM", "amex": "AXP",
    "tsmc": "TSM", "novo": "NVO", "lilly": "LLY", "berkshire": "BRK-B", "microstrategy": "MSTR",
    "square": "XYZ", "coca cola": "KO", "mcdonalds": "MCD", "p&g": "PG",
}

# Las que casi todo el mundo conoce, en el orden en que salen en Crear.
CONOCIDAS = ("AAPL", "KO", "TSLA", "MSFT", "DIS", "NVDA", "JPM", "NFLX", "PFE", "AMZN", "NKE",
             "PEP", "META", "MCD", "CVX", "GOOGL", "BA", "ADBE", "XOM", "QCOM", "MRK", "ACN")

_CORTA_EN = re.compile(
    r"\s+-\s+(?=(class|series|new york|nasdaq|nyse|adr|ads|common|preferred|depositary)\b)",
    re.IGNORECASE)
_COLAS = re.compile(
    r"(,?\s+(inc|incorporated|corp|corporation|co|company|companies|plc|ltd|limited|llc|lp|l\.p|"
    r"n\.?v|s\.?a|a\.?g|a/s|s\.?e|ab|asa|oyj|holdings?|group|trust|\(the\)|the|class [a-c]|"
    r"common stock|adr|ads)\.?)+$", re.IGNORECASE)


def _tiene_letras(texto: str | None) -> bool:
    # Un nombre sin letras («27762» en producción) es un código, no un nombre: no se enseña.
    return bool(texto) and any(c.isalpha() for c in texto)


def corto(ticker: str, nombre: str | None) -> str:
    """El nombre de andar por casa: el de la tabla o el oficial sin la forma jurídica."""
    if ticker in CORTOS:
        return CORTOS[ticker]
    limpio = (nombre or "").strip()
    if not _tiene_letras(limpio):
        return ticker
    limpio = _CORTA_EN.split(limpio)[0]
    recortado = _COLAS.sub("", re.sub(r"^the\s+", "", limpio, flags=re.I)).strip(" ,&")
    return recortado if len(recortado) > 1 and _tiene_letras(recortado) else limpio


def nombre_completo(ticker: str, nombre: str | None,
                    referencias: dict[str, list[str]]) -> str | None:
    """El nombre guardado, completo si Yahoo lo cortó a mitad de palabra y una referencia
    del mismo ticker lo completa. Sin letras no hay nombre: None, nunca la referencia."""
    if not _tiene_letras(nombre):
        return None
    assert nombre is not None
    candidatas = [r for r in referencias.get(ticker, [])
                  if len(r) > len(nombre) and r.startswith(nombre)
                  and nombre[-1].isalnum() and r[len(nombre)].isalnum()]
    return min(candidatas, key=len) if candidatas else nombre


def nombres_referencia(db: Session, tickers) -> dict[str, list[str]]:  # noqa: ANN001
    """Nombres constatados por ticker en la última tanda de cada universo de referencia.

    Lee la vista liga_092: anon no tiene SELECT sobre las tablas del universo y la
    ruta pública de pantallas corre como anon."""
    lista = sorted({t for t in tickers if t})
    if not lista:
        return {}
    consulta = text(
        "select ticker, name from liga.v_pantallas_nombres_referencia "
        "where ticker in :t"
    ).bindparams(bindparam("t", expanding=True))
    salida: dict[str, list[str]] = {}
    for ticker, nombre in db.execute(consulta, {"t": lista}).all():
        salida.setdefault(ticker, []).append(nombre)
    return salida


def plano(texto: str) -> str:
    """Minúsculas, sin tildes ni signos, para comparar nombres."""
    sin = unicodedata.normalize("NFD", texto.casefold())
    letras = "".join(c if c.isalnum() or c == "&" else " " for c in sin
                     if not unicodedata.combining(c))
    return " ".join(letras.split())


def es_la_misma(dicho: str, ticker: str, nombre: str | None) -> bool:
    """Si lo que dijo la persona nombra de verdad a esa empresa. Evita que la IA ponga el ticker
    de otra cuando la pedida no cotiza aquí."""
    d = plano(dicho)
    if not d:
        return False
    if d == plano(ticker) or ALIAS.get(d) == ticker:
        return True
    for candidato in (corto(ticker, nombre), nombre or ""):
        c = plano(candidato)
        palabras = set(d.split())
        if c and (d == c or d.startswith(f"{c} ")
                  or (palabras <= set(c.split()) and max(map(len, palabras)) >= 3)):
            return True
    return False
