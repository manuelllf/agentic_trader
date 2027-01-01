"""Puertas de la liga sobre la sesión de Vennett (`app.supabase_auth`).

El token solo dice quién es; el rol y el plan se consultan en la BD, así que retirarlos tiene
efecto inmediato.
"""

from __future__ import annotations

from fastapi import Depends, HTTPException
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.liga.db import db_usuario
from app.supabase_auth import (
    Identidad,
    identidad_opcional,
    rechazar_token_de_cliente,
    verificar,
)

__all__ = ["Identidad", "comprobar_admin", "identidad_opcional", "rechazar_token_de_cliente",
           "require_admin", "require_jugador", "require_moderador", "require_permiso",
           "require_usuario", "verificar"]

# Detalle propio del 403 de la puerta aal2: la web y la app lo reconocen por el código
# `falta_aal2` que abre el texto y mandan a pedir el código sin perder el destino. Una app
# ya instalada que no lo conozca enseña la frase entera, sin romperse.
FALTA_AAL2 = "falta_aal2: Falta el código de verificación en dos pasos."
# El token de un asistente MCP es siempre aal1 (lo emite Supabase con la contraseña): con
# factor, solo pasa si su permiso fue confirmado desde una sesión aal2 (marca
# `confirmado_aal2_en` de la migración 097). Este 403 le dice qué falta y dónde hacerlo.
FALTA_CONFIRMAR_MCP = ("falta_confirmar_aal2: Falta confirmar este asistente con el segundo "
                       "paso en tu cuenta (Cuenta > Asistentes).")

# Códigos estables de la puerta: viajan en el campo `code` de la respuesta, sin traducir,
# para que web y app decidan por ellos y nunca por el texto (que sí se traduce: es/en).
CODIGOS_DE_PUERTA = frozenset({"falta_aal2", "falta_confirmar_aal2"})


def codigo_de_detalle(detail: str) -> str | None:
    """El código de puerta que abre un detalle (`falta_aal2: …`), o None si no lo lleva."""
    codigo, sep, _ = detail.partition(": ")
    return codigo if sep and codigo in CODIGOS_DE_PUERTA else None


_SIN_COMPROBAR = object()


def _exigir_segundo_paso(db: Session, ident: Identidad, *,
                         falta: object = _SIN_COMPROBAR) -> None:
    """La puerta aal2, dentro de la sesión que la ruta ya abre (`db_usuario`):
    - sesión aal2: ni una consulta;
    - sin factor verificado: nada cambia (tampoco al token de un asistente);
    - con factor y sesión aal1: 403 `falta_aal2`; si el token es de un asistente MCP
      (`client_id`), pasa solo con su permiso confirmado en aal2 y si no, 403
      `falta_confirmar_aal2` para que el asistente diga qué falta y dónde hacerlo.
    El estado del factor y la marca se leen siempre frescos en la BD, nunca del token."""
    if ident.aal == "aal2":
        return
    if falta is _SIN_COMPROBAR:
        falta = db.execute(text("select liga.falta_aal2()")).scalar()
    # Falla cerrado: solo False explícito deja pasar sin comprobar permiso MCP.
    if falta is False:
        return
    if falta is not True:
        raise RuntimeError("No se pudo comprobar el segundo paso: respuesta no booleana")
    cliente = ident.claims.get("client_id")
    if cliente is not None:
        confirmado = db.execute(text("""
            select exists (select 1 from liga.mcp_permisos
                           where usuario_id = auth.uid() and client_id = :c
                             and confirmado_aal2_en is not null)
        """), {"c": str(cliente)}).scalar()
        if confirmado:
            return
        raise HTTPException(403, FALTA_CONFIRMAR_MCP)
    raise HTTPException(403, FALTA_AAL2)


def require_usuario(
        ident: Identidad | None = Depends(identidad_opcional),
        db: Session = Depends(db_usuario)) -> Identidad:
    """Exige sesión y, si la cuenta tiene factor, que sea aal2 (o permiso MCP confirmado):
    la puerta corre dentro de la sesión de la ruta (`db_usuario`), así que pedirla
    aquí no abre otra conexión por petición. `db` no se usa más que para eso."""
    if ident is None:
        raise HTTPException(401, "Entra en tu cuenta para seguir.")
    _ = db
    return ident


def comprobar_admin(ident: Identidad, db: Session | None = None) -> Identidad:
    """Rol admin en la BD y 2FA superado en esta sesión. A quien no es admin, 404: no se revela
    que existe; al admin sin 2FA, 403 para que la app le pida el código. Reusa la sesión ya
    abierta de la petición (misma identidad RLS y puerta); sin ella, abre la suya."""
    from app.liga.db import sesion_como

    if db is None:
        with sesion_como(ident) as db_propia:
            return comprobar_admin(ident, db_propia)
    admin, aal2 = db.execute(
        text("select liga.authorize('admin.salas'), liga.aal2()")).one()
    if not admin:
        raise HTTPException(404, "Not Found")
    if not aal2:
        raise HTTPException(403, "Falta el código de verificación en dos pasos.")
    return ident


def require_admin(ident: Identidad = Depends(require_usuario),
                  db: Session = Depends(db_usuario)) -> Identidad:
    return comprobar_admin(ident, db)


def require_permiso(permiso: str):  # noqa: ANN201 — fábrica de puertas, como `comprobar_admin`
    """Fábrica de una puerta por permiso de `liga.authorize` (moderación, etc.), sin exigir 2FA:
    a quien no lo tiene, 404 (no se revela que la ruta existe)."""

    def _comprobar(ident: Identidad = Depends(require_usuario),
                   db: Session = Depends(db_usuario)) -> Identidad:
        from app.liga.db import sesion_como

        if db is None:
            with sesion_como(ident) as db_propia:
                return _comprobar(ident, db_propia)
        tiene = db.execute(text("select liga.authorize(cast(:p as liga.permiso))"),
                           {"p": permiso}).scalar()
        if not tiene:
            raise HTTPException(404, "Not Found")
        return ident

    return _comprobar


require_moderador = require_permiso("moderacion.revisar")


def require_jugador(ident: Identidad = Depends(require_usuario),
                    db: Session = Depends(db_usuario)) -> Identidad:
    """Quien tiene su cuenta suspendida (sin el rol `usuario`) conserva la sesión pero no puede
    gastar: lo caro (IA, créditos) pasa por aquí. A diferencia de moderación, se le dice por qué."""
    from app.liga.db import sesion_como

    if db is None:
        with sesion_como(ident) as db_propia:
            return require_jugador(ident, db_propia)
    info = db.info if isinstance(getattr(db, "info", None), dict) else None
    if info is not None and info.get("puede_jugar") is not None:
        activa = info["puede_jugar"]
    else:
        activa = db.execute(text("select liga.authorize(cast('liga.jugar' as liga.permiso))")
                            ).scalar()
        if info is not None:
            info["puede_jugar"] = bool(activa)
    if not activa:
        raise HTTPException(403, "Tu cuenta está suspendida. Si crees que es un error, "
                                 "escríbenos.")
    return ident


def puerta_jugador(
        ident: Identidad | None = Depends(identidad_opcional)) -> Identidad:
    """Puerta de gasto para una ruta que no retiene la sesión de la dependencia: abre su
    sesión corta con la puerta aal2, comprueba que puede jugar y la cierra antes de seguir."""
    if ident is None:
        raise HTTPException(401, "Entra en tu cuenta para seguir.")
    from app.liga.db import sesion_como

    puerta = True
    try:
        with sesion_como(ident, exigir_puerta=True) as db:
            puerta = False
            require_jugador(ident, db)
    except HTTPException:
        raise
    except Exception:  # noqa: BLE001
        if puerta:
            raise HTTPException(
                503, "No se pudo comprobar la sesión. Prueba en un momento.") from None
        raise
    return ident
