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
    # Momento de la confirmación desde una sesión aal2 (marca del servidor, migración 097);
    # sin ella, el asistente de una cuenta con factor recibe 403 hasta confirmar en Cuenta.
    confirmado_aal2_en: datetime | None = None


def _a_out(f) -> McpPermisoOut:  # noqa: ANN001
    return McpPermisoOut(client_id=f.client_id, borradores=f.borradores,
                         actualizado_en=f.actualizado_en,
                         confirmado_aal2_en=getattr(f, "confirmado_aal2_en", None))


def _sellar_confirmacion(uid: str, client_id: str) -> None:
    """Pone la marca de confirmación aal2. Solo lo escribe el servidor (sesión de sistema):
    la persona no tiene UPDATE sobre esta columna, y el nivel lo decide la sesión ya
    verificada de quien confirma, nunca un valor del cliente."""
    from app.liga.procesos.comun import fabrica_sistema

    db = fabrica_sistema()
    try:
        db.execute(text(
            "update liga.mcp_permisos set confirmado_aal2_en = now() "
            "where usuario_id = :u and client_id = :c"), {"u": uid, "c": client_id})
        db.commit()
    finally:
        db.close()


def _retirar_permiso(uid: str, client_id: str) -> None:
    """Deshace un guardado a medias (la marca falló tras grabar la fila): sin marca
    la fila no debe quedar como si el guardado hubiera salido bien."""
    from app.liga.procesos.comun import fabrica_sistema

    db = fabrica_sistema()
    try:
        db.execute(text(
            "delete from liga.mcp_permisos where usuario_id = :u and client_id = :c"),
            {"u": uid, "c": client_id})
        db.commit()
    finally:
        db.close()


def _leer_permiso(uid: str, client_id: str):  # noqa: ANN202
    """Relee la fila ya con la marca, en una sesión de sistema (la de la ruta quedó
    cerrada con su commit y no se puede seguir usando)."""
    from app.liga.procesos.comun import fabrica_sistema

    db = fabrica_sistema()
    try:
        return db.execute(text("""
            select client_id, borradores,
                   coalesce(actualizado_en, creado_en) as actualizado_en, confirmado_aal2_en
            from liga.mcp_permisos where usuario_id = :u and client_id = :c
        """), {"u": uid, "c": client_id}).one()
    finally:
        db.close()


@router.get("", response_model=list[McpPermisoOut])
def listar_permisos_mcp(
    _ident: Identidad = Depends(require_usuario),
    db: Session = Depends(db_usuario),
) -> list[McpPermisoOut]:
    filas = db.execute(text("""
        select client_id, borradores, coalesce(actualizado_en, creado_en) as actualizado_en,
               confirmado_aal2_en
        from liga.mcp_permisos
        where usuario_id = (select auth.uid())
        order by coalesce(actualizado_en, creado_en) desc, client_id
    """)).all()
    return [_a_out(f) for f in filas]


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
                          coalesce(actualizado_en, creado_en) as actualizado_en,
                          confirmado_aal2_en
            """), {"u": ident.uid, "c": client_id, "b": body.borradores}).one()
    except DBAPIError as e:
        raise estrategias.mapear_error(e) from e
    if ident.aal == "aal2":
        # Confirmar desde una sesión aal2 sella la marca (p. ej. al aprobar el consentimiento
        # con el segundo paso ya hecho). Hace falta confirmar la fila de esta sesión antes:
        # la marca la escribe otra sesión de sistema, que no vería una fila sin grabar.
        # Tras el commit la sesión de la ruta ya no se toca (queda cerrada en su
        # contexto): la marca y la releída van por sesiones de sistema propias.
        # Si la marca no se puede poner, la fila tampoco queda: guardar es una
        # sola cosa, con marca o sin fila.
        db.commit()
        try:
            _sellar_confirmacion(ident.uid, client_id)
        except Exception:
            _retirar_permiso(ident.uid, client_id)
            raise
        fila = _leer_permiso(ident.uid, client_id)
    return _a_out(fila)


@router.post("/{client_id}/confirmar", response_model=McpPermisoOut)
def confirmar_permiso_mcp(
    client_id: ClientId,
    ident: Identidad = Depends(require_usuario),
    db: Session = Depends(db_usuario),
) -> McpPermisoOut:
    """Reconfirmar un asistente ya conectado desde Cuenta: con la sesión en aal2 pone la
    marca que la puerta exige al token del asistente. Sin aal2 no sella nada."""
    fila = db.execute(text("""
        select client_id, borradores,
               coalesce(actualizado_en, creado_en) as actualizado_en, confirmado_aal2_en
        from liga.mcp_permisos where usuario_id = auth.uid() and client_id = :c
    """), {"c": client_id}).one_or_none()
    if fila is None:
        from fastapi import HTTPException

        raise HTTPException(404, "Not Found")
    if ident.aal == "aal2":
        _sellar_confirmacion(ident.uid, client_id)
        fila = db.execute(text("""
            select client_id, borradores,
                   coalesce(actualizado_en, creado_en) as actualizado_en, confirmado_aal2_en
            from liga.mcp_permisos where usuario_id = auth.uid() and client_id = :c
        """), {"c": client_id}).one()
    return _a_out(fila)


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
