"""Rotación semanal de sectores de la exploración."""

from __future__ import annotations

from datetime import date, timedelta

from app.agente.ciclo import _sectores_asignados
from app.agente.models import Universo

REALES = [
    "Basic Materials", "Communication Services", "Consumer Cyclical", "Consumer Defensive",
    "Energy", "Financial Services", "Healthcare", "Industrials", "Real Estate", "Technology",
    "Utilities",
]


def test_rota_solo_sectores_reales_sin_repetir_en_el_cambio_de_anio(sesion_agente):
    foto = date(2026, 11, 30)
    for i, sector in enumerate([*REALES, "", " ", "n/d", None]):
        sesion_agente.add(Universo(ticker=f"T{i}", nombre="x", sector=sector, fuente_fecha=foto))
    viernes = date(2026, 12, 25)
    semanas = [_sectores_asignados(sesion_agente, viernes + timedelta(days=7 * k))
               for k in range(6)]
    vistos = [sector for semana in semanas for sector in semana]
    assert set(vistos) == set(REALES)
    # La semana 53 de 2026 y la 1 de 2027 no comparten sectores: once seguidos sin repetir.
    assert len(set(vistos[:11])) == 11
