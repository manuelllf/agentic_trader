"""Permisos MCP (`/liga/mcp-permisos`): que asistentes OAuth pueden crear borradores.

Solo accesible con sesion de navegador (sin `client_id`): el prefijo queda fuera de la lista
permitida en `rechazar_token_de_cliente`. Cada cuenta gestiona solo sus propias filas (RLS).
"""

from __future__ import annotations

from datetime import datetime
from typing import Annotated

from fastapi import APIRouter, Depends, Path, Response
from pydantic import BaseModel, ConfigDict
from sqlalchemy import text
from sqlalchemy.exc import DBAPIError
from sqlalchemy.orm import Session

from app.liga import estrategias
from app.liga.auth import Identidad, require_usuario
from app.liga.db import db_usuario

router = APIRouter(prefix="/mcp-permisos", tags=["liga-mcp-permisos"])

ClientId = Annotated[str, Path(min_length=1, max_length=200)]


class McpPermisoIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    borradores: bool


class McpPermisoOut(BaseModel):
    client_id: str
    borradores: bool
    actualizado_en: datetime


@router.get("", response_model=list[McpPermisoOut])
def listar_permisos_mcp(
    _ident: Identidad = Depends(require_usuario),
    db: Session = Depends(db_usuario),
) -> list[McpPermisoOut]:
    filas = db.execute(text("""
        select client_id, borradores, coalesce(actualizado_en, creado_en) as actualizado_en
        from liga.mcp_permisos
        where usuario_id = (select auth.uid())
        order by coalesce(actualizado_en, creado_en) desc, client_id
    """)).all()
    return [
        McpPermisoOut(
            client_id=f.client_id,
            borradores=f.borradores,
            actualizado_en=f.actualizado_en,
        )
        for f in filas
    ]


@router.put("/{client_id}", response_model=McpPermisoOut)
def guardar_permiso_mcp(
    client_id: ClientId,
    body: McpPermisoIn,
    ident: Identidad = Depends(require_usuario),
    db: Session = Depends(db_usuario),
) -> McpPermisoOut:
    try:
        with db.begin_nested():
            fila = db.execute(text("""
                insert into liga.mcp_permisos (usuario_id, client_id, borradores)
                values (:u, :c, :b)
                on conflict (usuario_id, client_id) do update
                  set borradores = excluded.borradores
                returning client_id, borradores,
                          coalesce(actualizado_en, creado_en) as actualizado_en
            """), {"u": ident.uid, "c": client_id, "b": body.borradores}).one()
    except DBAPIError as e:
        raise estrategias.mapear_error(e) from e
    return McpPermisoOut(
        client_id=fila.client_id,
        borradores=fila.borradores,
        actualizado_en=fila.actualizado_en,
    )


@router.delete("/{client_id}", status_code=204, response_class=Response)
def borrar_permiso_mcp(
    client_id: ClientId,
    _ident: Identidad = Depends(require_usuario),
    db: Session = Depends(db_usuario),
) -> Response:
    db.execute(text("""
        delete from liga.mcp_permisos
        where usuario_id = (select auth.uid()) and client_id = :c
    """), {"c": client_id})
    return Response(status_code=204)
