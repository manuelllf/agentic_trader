"""Criterio compartido del PER desconocido, para la liga y el agente Alpha."""

from __future__ import annotations

from decimal import Decimal

PER_MINIMO_CONOCIDO = Decimal(1)


def per_desconocido(valor: object) -> bool:
    """Un PER positivo menor de 1 es un valor absurdo de la fuente, no un dato."""
    if valor is None or isinstance(valor, bool) or not isinstance(valor, (int, float, Decimal)):
        return False
    return 0 < valor < PER_MINIMO_CONOCIDO


def per_conocido[T](valor: T | None) -> T | None:
    """Devuelve el PER tal cual, o None si es el absurdo positivo menor de 1."""
    return None if per_desconocido(valor) else valor
