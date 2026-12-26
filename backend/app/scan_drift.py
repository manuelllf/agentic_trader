"""Aviso de entradas raras entre fotos: si la fuente cambia un campo en silencio, se dice en
`issues` (visible en `/admin`) sin bloquear el escaneo ni tocar ninguna nota. Solo lee filas
ya guardadas (`fundamentals_snapshot` de la foto del escaneo y de la completa anterior): ni
red, ni modelo, ni migración. Los umbrales salen de las fotos del 28-sep, 30-oct y 30-nov-2026
(dos transiciones: `pegRatio` pasa de rho 0,9867 a 0,1232 y los demás campos vigilados no
bajan de 0,85 en la transición sana), así que son provisionales y conservadores a propósito.
"""

from __future__ import annotations

import math
import statistics
from collections.abc import Mapping

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import Foto, FundamentalsSnapshot

# Campos de `metricas` que entran en el prompt y no deberían reordenarse solos de un mes a
# otro. Fuera quedan los de crecimiento (`earningsGrowth` y familia): cambian cada trimestre
# de forma legítima y en noviembre ya bajaron a 0,64 sin que pasara nada.
CAMPOS_METRICAS = (
    "pegRatio", "priceToSalesTrailing12Months", "priceToBook", "enterpriseToEbitda",
    "enterpriseToRevenue", "profitMargins", "grossMargins", "operatingMargins",
    "returnOnAssets", "returnOnEquity", "debtToEquity", "freeCashflow",
)
# Los P/E van por columna propia (no en `metricas`); el nombre del campo es el de `.info`.
CAMPOS_COLUMNA = {"trailingPE": "pe_trailing", "forwardPE": "pe_forward"}
CAMPOS = (*CAMPOS_COLUMNA, *CAMPOS_METRICAS)

_RHO_MINIMO = 0.50       # en la transición sana lo más bajo observado es 0,85 (sin vigilar)
_MIN_PARES = 100         # por debajo, el rango no dice nada: mejor callar que asustar
_COBERTURA_MINIMA = 0.10  # para que partirse por la mitad sea noticia y no ruido de céntimos
_TITULARES_AHORA = 0.10
_TITULARES_ANTES = 0.30


def _numero(valor: object) -> float | None:
    if isinstance(valor, bool) or not isinstance(valor, (int, float)):
        return None
    return float(valor) if math.isfinite(valor) else None


def _rangos(valores: list[float]) -> list[float]:
    orden = sorted(range(len(valores)), key=lambda i: valores[i])
    rangos = [0.0] * len(valores)
    i = 0
    while i < len(orden):
        j = i
        while j + 1 < len(orden) and valores[orden[j + 1]] == valores[orden[i]]:
            j += 1
        for k in range(i, j + 1):
            rangos[orden[k]] = (i + j) / 2 + 1
        i = j + 1
    return rangos


def _spearman(pares: list[tuple[float, float]]) -> float | None:
    if len(pares) < 3:
        return None
    x, y = _rangos([p[0] for p in pares]), _rangos([p[1] for p in pares])
    mx, my = statistics.fmean(x), statistics.fmean(y)
    denominador = math.sqrt(sum((v - mx) ** 2 for v in x) * sum((v - my) ** 2 for v in y))
    if not denominador:
        return None
    return sum((a - mx) * (b - my) for a, b in zip(x, y, strict=True)) / denominador


def _aviso_campo(campo: str, antes: dict[str, float | None],
                 despues: dict[str, float | None], comunes: list[str]) -> str | None:
    pares = [(antes[t], despues[t]) for t in comunes
             if antes[t] is not None and despues[t] is not None]
    cob_antes = sum(1 for t in comunes if antes[t] is not None) / len(comunes)
    cob_despues = sum(1 for t in comunes if despues[t] is not None) / len(comunes)
    rho = _spearman(pares) if len(pares) >= _MIN_PARES else None
    if rho is not None and rho < _RHO_MINIMO:
        med_antes = statistics.median([p[0] for p in pares])
        med_despues = statistics.median([p[1] for p in pares])
        return (f"Entrada rara en la foto: {campo} con rho de Spearman {rho:.2f} entre fotos "
                f"(n={len(pares)}); mediana {med_antes:.4g} → {med_despues:.4g}; cobertura "
                f"{cob_antes:.0%} → {cob_despues:.0%}. La fuente pudo cambiar el campo en "
                "silencio: revisar antes de fiarse de las notas de este escaneo.")
    if (len(comunes) >= _MIN_PARES and cob_antes >= _COBERTURA_MINIMA
            and cob_despues < cob_antes / 2):
        return (f"Entrada rara en la foto: {campo} pasa de {cob_antes:.0%} a {cob_despues:.0%} "
                f"de empresas con dato (n={len(comunes)} en común). La fuente pudo dejar de "
                "publicar el campo en silencio: revisar antes de fiarse de las notas.")
    return None


def comparar(antes: Mapping[str, Mapping[str, float | None]],
             despues: Mapping[str, Mapping[str, float | None]],
             con_titulares_antes: frozenset[str] = frozenset(),
             con_titulares_despues: frozenset[str] = frozenset()) -> list[str]:
    """Alertas entre dos fotos (ticker → campo → valor). Sin foto comparable, lista vacía."""
    comunes = sorted(set(antes) & set(despues))
    if len(comunes) < _MIN_PARES:
        return []
    alertas: list[str] = []
    for campo in CAMPOS:
        aviso = _aviso_campo(
            campo,
            {t: _numero(antes[t].get(campo)) for t in comunes},
            {t: _numero(despues[t].get(campo)) for t in comunes},
            comunes)
        if aviso:
            alertas.append(aviso)
    en_comun = set(comunes)
    cob_tit_antes = len(set(con_titulares_antes) & en_comun) / len(comunes)
    cob_tit_despues = len(set(con_titulares_despues) & en_comun) / len(comunes)
    if cob_tit_despues < _TITULARES_AHORA and cob_tit_antes >= _TITULARES_ANTES:
        alertas.append(
            f"Titulares casi vacíos en esta foto: solo el {cob_tit_despues:.0%} de las empresas "
            f"trae titulares (antes el {cob_tit_antes:.0%}, n={len(comunes)} en común). "
            "Revisar Google News antes del próximo escaneo.")
    return alertas


def _cargar(db: Session, foto_id: int) -> tuple[dict[str, dict[str, float | None]], set[str]]:
    filas = db.execute(
        select(FundamentalsSnapshot.ticker, FundamentalsSnapshot.metricas,
               FundamentalsSnapshot.titulares, FundamentalsSnapshot.pe_trailing,
               FundamentalsSnapshot.pe_forward)
        .where(FundamentalsSnapshot.foto_id == foto_id)).all()
    datos: dict[str, dict[str, float | None]] = {}
    con_titulares: set[str] = set()
    for ticker, metricas, titulares, pe_trailing, pe_forward in filas:
        campos = {campo: _numero((metricas or {}).get(campo)) for campo in CAMPOS_METRICAS}
        campos["trailingPE"] = _numero(pe_trailing)
        campos["forwardPE"] = _numero(pe_forward)
        datos[ticker] = campos
        if titulares:
            con_titulares.add(ticker)
    return datos, con_titulares


def alertas_entradas(db: Session, foto_id: int) -> list[str]:
    """Compara la foto indicada con la completa anterior del mismo alcance. Sin previa, nada."""
    foto = db.get(Foto, foto_id)
    if foto is None:
        return []
    previa = db.scalar(
        select(Foto.id).where(Foto.alcance == foto.alcance, Foto.estado == "completa",
                              Foto.id < foto_id)
        .order_by(Foto.id.desc()).limit(1))
    if previa is None:
        return []
    antes, tit_antes = _cargar(db, previa)
    despues, tit_despues = _cargar(db, foto_id)
    return comparar(antes, despues, frozenset(tit_antes), frozenset(tit_despues))
