"""Cuenta las sentencias SQL de una petición para el registro de lentas: solo totales, sin
parámetros, sin textos de consulta y sin identificadores de usuario."""
from __future__ import annotations

import time
from contextlib import contextmanager
from contextvars import ContextVar
from dataclasses import dataclass


@dataclass
class ContadorSql:
    n: int = 0
    ms: float = 0.0


_activo: ContextVar[ContadorSql | None] = ContextVar("liga_sql_activo", default=None)


def _antes(_conn, _cursor, _statement, _params, context, _executemany) -> None:  # noqa: ANN001
    context._liga_t0 = time.perf_counter()  # noqa: SLF001


def _despues(_conn, _cursor, _statement, _params, context, _executemany) -> None:  # noqa: ANN001
    contador = _activo.get()
    if contador is None:
        return
    contador.n += 1
    contador.ms += (time.perf_counter() - getattr(context, "_liga_t0", time.perf_counter())) * 1000


def instalar(engine) -> None:  # noqa: ANN001
    """Engancha el contador al motor una sola vez (los dos pools comparten el gancho por motor)."""
    if getattr(engine, "_liga_contador_instalado", False):
        return
    from sqlalchemy import event

    event.listen(engine, "before_cursor_execute", _antes)
    event.listen(engine, "after_cursor_execute", _despues)
    engine._liga_contador_instalado = True  # noqa: SLF001


@contextmanager
def contar_sql():
    """Activa el contador en esta petición: los endpoints síncronos heredan el contexto."""
    contador = ContadorSql()
    token = _activo.set(contador)
    try:
        yield contador
    finally:
        _activo.reset(token)


def linea_lenta(ruta: str, ms: float, contador: ContadorSql | None) -> str:
    """Una línea con la plantilla de ruta y los totales: nunca la ruta con valores ni parámetros."""
    sql = contador.n if contador else 0
    sql_ms = contador.ms if contador else 0.0
    return f"peticion_lenta ruta={ruta} ms={ms:.1f} sql={sql} sql_ms={sql_ms:.1f}"
