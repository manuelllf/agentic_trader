"""Una ráfaga mayor que los hilos de la API no puede pararla: la cola espera fuera de ellos."""

from __future__ import annotations

import asyncio
import os
import time

import httpx
import pytest
from fastapi import Depends, FastAPI
from sqlalchemy import create_engine, text
from sqlalchemy.orm import sessionmaker

from app.liga import db as liga_db
from app.liga import rutas_pantalla

URL = os.environ.get("LIGA_TEST_DATABASE_URL")
pytestmark = pytest.mark.skipif(not URL, reason="Sin BD de pruebas (LIGA_TEST_DATABASE_URL)")


def _rafaga(app: FastAPI, n: int) -> list[int]:
    async def correr() -> list[int]:
        transporte = httpx.ASGITransport(app=app, raise_app_exceptions=False)
        async with httpx.AsyncClient(transport=transporte, base_url="http://t") as cliente:
            respuestas = await asyncio.gather(
                *[cliente.get("/x", timeout=30) for _ in range(n)])
        return [r.status_code for r in respuestas]
    return asyncio.run(correr())


@pytest.fixture
def fabrica(monkeypatch):  # noqa: ANN001, ANN201
    import app.db as app_db

    motor = create_engine(URL.replace("postgresql://", "postgresql+psycopg://", 1),
                          pool_size=app_db.LIMITE_POOL_USUARIO["pool_size"], max_overflow=0,
                          pool_timeout=3)
    f = sessionmaker(bind=motor)
    monkeypatch.setattr(liga_db, "SessionLocal", f)
    monkeypatch.setattr(app_db, "SessionLocal", f)
    yield f
    motor.dispose()


@pytest.mark.parametrize("puerta", [liga_db.db_anon, rutas_pantalla.pantalla_db_anon])
def test_ciento_veinte_a_la_vez_responden_todas(fabrica, puerta):  # noqa: ANN001, ARG001
    app = FastAPI()

    @app.get("/x")
    def ruta(db=Depends(puerta)):  # noqa: ANN001, ANN202
        db.execute(text("select pg_sleep(0.02)"))
        return {}

    t0 = time.monotonic()
    assert set(_rafaga(app, 120)) == {200}
    assert time.monotonic() - t0 < 3


def test_sin_turno_a_tiempo_es_503_y_no_se_pierde_ninguno(monkeypatch):  # noqa: ANN001
    monkeypatch.setattr(liga_db, "ESPERA_TURNO_S", 0.05)
    app = FastAPI()

    @app.get("/x")
    async def ruta(_t: None = Depends(liga_db.turno_bd)) -> dict:
        await asyncio.sleep(0.2)
        return {}

    async def dos_tandas() -> tuple[list[int], list[int]]:
        transporte = httpx.ASGITransport(app=app, raise_app_exceptions=False)
        async with httpx.AsyncClient(transport=transporte, base_url="http://t") as cliente:
            una = [r.status_code for r in await asyncio.gather(
                *[cliente.get("/x") for _ in range(10)])]
            otra = [r.status_code for r in await asyncio.gather(
                *[cliente.get("/x") for _ in range(6)])]
        return una, otra

    una, otra = asyncio.run(dos_tandas())
    assert sorted(una) == [200] * 6 + [503] * 4
    assert otra == [200] * 6


def test_excepcion_en_la_ruta_no_pierde_turnos(monkeypatch):  # noqa: ANN001
    monkeypatch.setattr(liga_db, "ESPERA_TURNO_S", 2.0)
    app = FastAPI()

    @app.get("/boom")
    async def boom(_t: None = Depends(liga_db.turno_bd)) -> dict:
        await asyncio.sleep(0.02)
        raise RuntimeError("boom")

    @app.get("/x")
    async def ruta(_t: None = Depends(liga_db.turno_bd)) -> dict:
        return {}

    async def correr() -> tuple[list[int], list[int]]:
        transporte = httpx.ASGITransport(app=app, raise_app_exceptions=False)
        async with httpx.AsyncClient(transport=transporte, base_url="http://t") as cliente:
            mal = [r.status_code for r in await asyncio.gather(
                *[cliente.get("/boom") for _ in range(12)])]
            bien = [r.status_code for r in await asyncio.gather(
                *[cliente.get("/x") for _ in range(6)])]
        return mal, bien

    mal, bien = asyncio.run(correr())
    assert mal == [500] * 12
    assert bien == [200] * 6


def test_cancelar_la_espera_no_pierde_turnos():  # noqa: ANN001
    app = FastAPI()

    @app.get("/x")
    async def ruta(_t: None = Depends(liga_db.turno_bd)) -> dict:
        await asyncio.sleep(0.25)
        return {}

    async def correr() -> tuple[list[int], list[int]]:
        transporte = httpx.ASGITransport(app=app, raise_app_exceptions=False)
        async with httpx.AsyncClient(transport=transporte, base_url="http://t") as cliente:
            altos = [asyncio.create_task(cliente.get("/x")) for _ in range(6)]
            await asyncio.sleep(0.05)
            cola = [asyncio.create_task(cliente.get("/x")) for _ in range(10)]
            await asyncio.sleep(0.05)
            for t in cola:
                t.cancel()
            await asyncio.gather(*cola, return_exceptions=True)
            unos = [(await t).status_code for t in altos]
            otros = [r.status_code for r in await asyncio.gather(
                *[cliente.get("/x") for _ in range(6)])]
        return unos, otros

    unos, otros = asyncio.run(correr())
    assert unos == [200] * 6
    assert otros == [200] * 6


def test_cerrar_el_stream_libera_el_turno(monkeypatch):  # noqa: ANN001
    from fastapi.responses import StreamingResponse

    monkeypatch.setattr(liga_db, "ESPERA_TURNO_S", 0.5)
    app = FastAPI()

    async def cuerpo():  # noqa: ANN202
        for _ in range(6):
            yield b"x"
            await asyncio.sleep(0.05)

    @app.get("/stream")
    async def en_stream(_t: None = Depends(liga_db.turno_bd)):  # noqa: ANN202
        return StreamingResponse(cuerpo())

    @app.get("/x")
    async def ruta(_t: None = Depends(liga_db.turno_bd)) -> dict:
        return {}

    async def correr() -> list[int]:
        transporte = httpx.ASGITransport(app=app, raise_app_exceptions=False)
        async with httpx.AsyncClient(transport=transporte, base_url="http://t") as cliente:
            async def uno() -> None:
                async with cliente.stream("GET", "/stream") as r:
                    async for _ in r.aiter_bytes():
                        break

            await asyncio.gather(*[uno() for _ in range(6)], return_exceptions=True)
            return [r.status_code for r in await asyncio.gather(
                *[cliente.get("/x") for _ in range(6)])]

    assert asyncio.run(correr()) == [200] * 6
