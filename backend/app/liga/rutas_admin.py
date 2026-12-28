"""Todo `/liga/admin`: los procesos (plan §13, sin sesión de BD, corren como sistema) y la gestión
de usuarios/créditos/ajustes/auditoría (plan §11 y §16, en `rutas_gestion`, con sesión del propio
admin). Cada ruta exige admin con 2FA (`require_admin`); lo vigila `test_liga_puertas`."""

from __future__ import annotations

from collections.abc import Callable
from datetime import UTC, date, datetime
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import Response
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.liga import (
    copia,
    intenciones,
    panel_admin,
    panel_usuarios,
    rutas_avisos_admin,
    rutas_gestion,
    visitas,
)
from app.liga.auth import Identidad, require_admin
from app.liga.db import db_usuario
from app.liga.procesos import (  # noqa: I001
    cerrar,
    diario,
    dividendo,
    estado,
    formar,
    foto,
    premio,
    temporadas,
)
from app.liga.procesos import (
    precios as proceso_precios,
)
from app.liga.procesos.comun import ErrorProceso

router = APIRouter(prefix="/liga/admin", tags=["liga-admin"])
ADMIN = [Depends(require_admin)]
_procesos = APIRouter(prefix="/procesos")


class JornadaIn(BaseModel):
    jornada_id: int = Field(gt=0)


class FotoIn(JornadaIn):
    foto_id: int | None = Field(default=None, gt=0)
    scan_run_id: int | None = Field(default=None, gt=0)


class CerrarIn(JornadaIn):
    aceptar_sin_cierre: bool = False


class TemporadaIn(BaseModel):
    temporada_id: int = Field(gt=0)


class InterruptorIn(BaseModel):
    activo: bool


def _llamar(fn: Callable[..., dict], *args: Any, **kwargs: Any) -> dict:
    try:
        return fn(*args, **kwargs)
    except ErrorProceso as e:
        raise HTTPException(e.codigo, str(e)) from e


@_procesos.get("/estado", dependencies=ADMIN)
def estado_general() -> dict:
    return _llamar(estado.general)


# ---- Temporadas ---------------------------------------------------------------------------------

@_procesos.get("/temporadas/estado", dependencies=ADMIN)
def temporadas_estado() -> dict:
    return _llamar(temporadas.estado)


@_procesos.post("/temporadas/vista-previa", dependencies=ADMIN)
def temporadas_vista_previa() -> dict:
    return _llamar(temporadas.vista_previa)


@_procesos.post("/temporadas/ejecutar", dependencies=ADMIN)
def temporadas_ejecutar(ident: Identidad = Depends(require_admin)) -> dict:
    return _llamar(temporadas.ejecutar, actor=ident.uid)


# ---- Foto de la jornada -------------------------------------------------------------------------

@_procesos.get("/foto/estado", dependencies=ADMIN)
def foto_estado(jornada_id: int) -> dict:
    return _llamar(foto.estado, jornada_id)


@_procesos.post("/foto/vista-previa", dependencies=ADMIN)
def foto_vista_previa(body: FotoIn) -> dict:
    return _llamar(foto.vista_previa, body.jornada_id, body.foto_id, body.scan_run_id)


@_procesos.post("/foto/ejecutar", dependencies=ADMIN)
def foto_ejecutar(body: FotoIn, ident: Identidad = Depends(require_admin)) -> dict:
    return _llamar(foto.ejecutar, body.jornada_id, body.foto_id, body.scan_run_id,
                   actor=ident.uid)


# ---- Formar la jornada --------------------------------------------------------------------------

@_procesos.get("/formar/estado", dependencies=ADMIN)
def formar_estado(jornada_id: int) -> dict:
    return _llamar(formar.estado, jornada_id)


@_procesos.post("/formar/vista-previa", dependencies=ADMIN)
def formar_vista_previa(body: JornadaIn) -> dict:
    return _llamar(formar.vista_previa, body.jornada_id)


@_procesos.post("/formar/ejecutar", dependencies=ADMIN)
def formar_ejecutar(body: JornadaIn, ident: Identidad = Depends(require_admin)) -> dict:
    return _llamar(formar.ejecutar, body.jornada_id, actor=ident.uid)


# ---- Cierres diarios ----------------------------------------------------------------------------

@_procesos.get("/diario/estado", dependencies=ADMIN)
def diario_estado() -> dict:
    return _llamar(diario.estado)


@_procesos.post("/diario/vista-previa", dependencies=ADMIN)
def diario_vista_previa() -> dict:
    return _llamar(diario.vista_previa)


@_procesos.post("/diario/ejecutar", dependencies=ADMIN)
def diario_ejecutar(ident: Identidad = Depends(require_admin)) -> dict:
    return _llamar(diario.ejecutar, actor=ident.uid)


@_procesos.post("/diario/interruptor", dependencies=ADMIN)
def diario_interruptor(body: InterruptorIn, ident: Identidad = Depends(require_admin)) -> dict:
    return _llamar(diario.interruptor, body.activo, actor=ident.uid)


@_procesos.get("/diario/tabla", dependencies=ADMIN)
def diario_tabla(jornada_id: int, hasta: date | None = None) -> dict:
    return _llamar(diario.tabla_provisional, jornada_id, hasta=hasta)


# ---- Cerrar la jornada --------------------------------------------------------------------------

@_procesos.get("/precios/estado", dependencies=ADMIN)
def precios_estado() -> dict:
    return _llamar(proceso_precios.estado)


@_procesos.get("/precios/vista-previa", dependencies=ADMIN)
def precios_vista_previa() -> dict:
    return _llamar(proceso_precios.vista_previa)


@_procesos.post("/precios/ejecutar", dependencies=ADMIN)
def precios_ejecutar(ident: Identidad = Depends(require_admin)) -> dict:
    return _llamar(proceso_precios.ejecutar, actor=ident.uid)


@_procesos.get("/cerrar/estado", dependencies=ADMIN)
def cerrar_estado(jornada_id: int) -> dict:
    return _llamar(cerrar.estado, jornada_id)


@_procesos.post("/cerrar/vista-previa", dependencies=ADMIN)
def cerrar_vista_previa(body: JornadaIn) -> dict:
    return _llamar(cerrar.vista_previa, body.jornada_id)


@_procesos.post("/cerrar/ejecutar", dependencies=ADMIN)
def cerrar_ejecutar(body: CerrarIn, ident: Identidad = Depends(require_admin)) -> dict:
    return _llamar(cerrar.ejecutar, body.jornada_id, actor=ident.uid,
                   aceptar_sin_cierre=body.aceptar_sin_cierre)


# ---- Dividendo del último día de la última ronda cerrada ----------------------------------

@_procesos.post("/dividendo/vista-previa", dependencies=ADMIN)
def dividendo_vista_previa() -> dict:
    return _llamar(dividendo.vista_previa)


@_procesos.post("/dividendo/ejecutar", dependencies=ADMIN)
def dividendo_ejecutar(ident: Identidad = Depends(require_admin)) -> dict:
    return _llamar(dividendo.ejecutar, actor=ident.uid)


# ---- El premio anual ----------------------------------------------------------------------------

@_procesos.get("/premio/estado", dependencies=ADMIN)
def premio_estado(temporada_id: int | None = None) -> dict:
    return _llamar(premio.estado_admin, temporada_id)


@_procesos.post("/premio/ejecutar", dependencies=ADMIN)
def premio_ejecutar(body: TemporadaIn, ident: Identidad = Depends(require_admin)) -> dict:
    return _llamar(premio.calcular, body.temporada_id, actor=ident.uid)


# ---- Copia de seguridad del esquema `liga` (plan §8.5 y §14) -------------------------------------


@router.get("/copia", dependencies=ADMIN)
def descargar_copia(ident: Identidad = Depends(require_admin)) -> Response:
    """Streaming a mano no compensa (el esquema entero pesa MB, no GB, plan §6.2): se genera en
    memoria y se manda de una vez, como cualquier descarga de admin."""
    contenido = copia.generar(actor=ident.uid)
    nombre = f"liga_copia_{datetime.now(UTC):%Y%m%d_%H%M%S}.tar.gz"
    return Response(content=contenido, media_type="application/gzip",
                    headers={"Content-Disposition": f'attachment; filename="{nombre}"'})


# ---- Usuarios, créditos, ajustes y auditoría (plan F5.5) -----------------------------------------

router.include_router(_procesos)
router.include_router(rutas_gestion.router_admin, dependencies=ADMIN)
router.include_router(panel_admin.router, dependencies=ADMIN)
router.include_router(panel_usuarios.router, dependencies=ADMIN)
router.include_router(visitas.router_admin, dependencies=ADMIN)
router.include_router(rutas_avisos_admin.router, dependencies=ADMIN)


@router.get("/intenciones", dependencies=ADMIN)
def listar_intenciones(dias: int = Query(default=90, ge=1),
                       db: Session = Depends(db_usuario)) -> list[dict]:
    return intenciones.agrupar(db, dias)
