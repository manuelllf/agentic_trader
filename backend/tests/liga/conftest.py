"""Datos fabricados de la calculadora de activos: SQLite en memoria con una foto de fundamentales y
cierres a mano, sin Postgres ni Yahoo."""

from __future__ import annotations

from datetime import UTC, date, datetime

import pytest
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app import (
    models,  # noqa: F401  (registra las tablas)
    precios,
)
from app.db import Base
from app.models import Foto, FundamentalsSnapshot

V1, V2, V3, V4 = date(2026, 1, 2), date(2026, 1, 5), date(2026, 1, 6), date(2026, 1, 7)

# AAA: 100 → 110 → 105 con 2 de dividendo → 52,5 tras un split 2:1. Con dividendos reinvertidos el
# valor final por unidad es 1,07 (1,1 × 107/110 × 1); sin ellos, 1,05. SPY sube 4 %. El euro pasa
# de 1,10 a 1,25 dólares.
CIERRES = {
    "AAA": [precios.Cierre(V1, 100.0), precios.Cierre(V2, 110.0),
            precios.Cierre(V3, 105.0, dividendo=2.0), precios.Cierre(V4, 52.5, split=2.0)],
    "SPY": [precios.Cierre(V1, 500.0), precios.Cierre(V2, 505.0), precios.Cierre(V3, 510.0),
            precios.Cierre(V4, 520.0)],
    "EURUSD=X": [precios.Cierre(V1, 1.10), precios.Cierre(V2, 1.15), precios.Cierre(V3, 1.20),
                 precios.Cierre(V4, 1.25)],
}


class DatosActivos:
    def __init__(self, fabrica) -> None:  # noqa: ANN001
        self.fabrica = fabrica

    def foto(self, empresas: list[tuple[str, str, float | None, str]], estado: str = "completa",
             fin: datetime | None = None) -> int:
        """Una foto con (ticker, nombre, capitalización en USD, divisa) por empresa."""
        with self.fabrica() as db:
            foto = Foto(alcance="nasdaq", estado=estado,
                        fin=fin or datetime(2026, 11, 30, 22, 0, tzinfo=UTC))
            db.add(foto)
            db.flush()
            for ticker, nombre, cap, divisa in empresas:
                db.add(FundamentalsSnapshot(ticker=ticker, name=nombre, market_cap_usd=cap,
                                            currency=divisa, foto_id=foto.id))
            db.commit()
            return foto.id

    def cierres(self, ticker: str, filas: list[precios.Cierre]) -> None:
        with self.fabrica() as db:
            precios.guardar(db, ticker, filas)

    def todo(self) -> None:
        """Foto con AAA y los cierres de AAA, SPY y EUR/USD de `CIERRES`."""
        self.foto([("AAA", "Alfa Inc.", 300.0, "USD")])
        for ticker, filas in CIERRES.items():
            self.cierres(ticker, filas)


@pytest.fixture
def activos_fabrica():  # noqa: ANN201
    motor = create_engine("sqlite:///:memory:", connect_args={"check_same_thread": False},
                          poolclass=StaticPool)
    Base.metadata.create_all(motor)
    # SQLite no admite vistas entre bases: una tabla hace de liga_092 (la vista va en Postgres).
    with motor.begin() as conn:
        conn.exec_driver_sql("attach database ':memory:' as liga")
        conn.exec_driver_sql("create table liga.v_pantallas_nombres_referencia "
                             "(ticker text, name text, universo text)")
    yield sessionmaker(bind=motor)
    motor.dispose()


@pytest.fixture
def activos_datos(activos_fabrica, monkeypatch) -> DatosActivos:  # noqa: ANN001
    """Los servicios de sistema abren su sesión con las fábricas de `app.db`."""
    import app.db as app_db
    from app.liga import activos

    monkeypatch.setattr(app_db, "SessionLocal", activos_fabrica)
    monkeypatch.setattr(app_db, "SessionLocalSistema", activos_fabrica)
    monkeypatch.setattr(activos, "hoy", lambda: date(2026, 12, 15))
    activos.olvidar()
    yield DatosActivos(activos_fabrica)
    activos.olvidar()
