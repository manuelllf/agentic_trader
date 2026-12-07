"""Lee `liga.reglas_catalogo` y se la pasa al motor, que no sabe de BD. Se relee cada minuto."""

from __future__ import annotations

import logging
import threading
import time

from sqlalchemy import text
from sqlalchemy.orm import Session

from app.liga.motor import catalogo
from app.liga.motor.reglas_datos import FilaRegla, construir_todas
from app.liga.procesos.comun import auditar, fabrica_sistema

logger = logging.getLogger("app.liga.catalogo")

_TTL = 60.0
_lock = threading.Lock()
_hasta = 0.0

_COLUMNAS = ", ".join(FilaRegla.__dataclass_fields__)


def _leer(db: Session) -> list[FilaRegla]:
    if db.get_bind().dialect.name != "postgresql":   # SQLite de pruebas: no tiene esquema `liga`
        return []
    # Sin la migración 075 el catálogo es el de siempre: desplegar antes que migrar no rompe nada.
    if db.execute(text("select to_regclass('liga.reglas_catalogo')")).scalar() is None:
        logger.warning("Falta liga.reglas_catalogo (migración 075): solo hay reglas de siempre.")
        return []
    return [FilaRegla(**f) for f in db.execute(text(
        f"select {_COLUMNAS} from liga.reglas_catalogo")).mappings()]  # noqa: S608


def refrescar(db: Session | None = None, *, forzar: bool = False) -> None:
    """Pone al día las reglas de datos del motor. Con `db`, usa esa sesión; si no, abre la suya."""
    global _hasta
    if not forzar and time.monotonic() < _hasta:
        return
    with _lock:
        if not forzar and time.monotonic() < _hasta:
            return
        propia = db is None
        sesion = db or fabrica_sistema()
        try:
            reglas, malas = construir_todas(_leer(sesion))
        finally:
            if propia:
                sesion.close()
        if malas:
            logger.error("Reglas con una definición no válida: %s", ", ".join(malas))
        catalogo.registrar_de_datos(reglas)
        _hasta = time.monotonic() + _TTL


def activar(claves: list[str], usuario_id: str) -> None:
    """Enciende reglas de la reserva: desde ahora las ve todo el mundo en «Añadir regla»."""
    if not claves:
        return
    db = fabrica_sistema()
    try:
        nuevas = db.execute(text("""
            update liga.reglas_catalogo set activa = true
            where clave = any(:c) and not activa returning clave
        """), {"c": claves}).scalars().all()
        for clave in nuevas:
            auditar(db, "catalogo.regla_activada", clave, {}, usuario_id)
        db.commit()
    except Exception as error:
        # La propuesta ya vale aunque la regla siga sin ofrecerse: no se tumba la conversión.
        db.rollback()
        logger.warning("No se pudo activar una regla de la reserva (%s).", type(error).__name__)
        return
    finally:
        db.close()
    refrescar(forzar=True)


catalogo.usar_cargador(refrescar)
