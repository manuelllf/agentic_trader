"""Recuperación del segundo factor por correo con espera de 3 días (tarjeta
20261226-producto-2fa-api-no-admin, entrega E1). Solo cuentas sin permiso de admin.

Los tokens claros solo viajan una vez en el enlace del correo; en la tabla solo queda su
sha256. Nada aquí escribe tokens, correos ni la clave secreta en logs o auditoría.
"""

from __future__ import annotations

import hashlib
import logging
import secrets
from datetime import UTC, datetime, timedelta
from zoneinfo import ZoneInfo

import httpx
from fastapi import HTTPException
from sqlalchemy import text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app import correo, correo_plantilla
from app.config import settings
from app.i18n import translate
from app.liga.procesos.comun import fabrica_sistema
from app.supabase_auth import Identidad

logger = logging.getLogger(__name__)

ESPERA = timedelta(days=3)
TOKEN_FINAL_HORAS = 48
MAX_NO_CANCELADAS_30D = 3
# Las canceladas no cuentan para el límite de 30 días, así que pedir y cancelar en bucle
# llenaría el buzón del dueño: cada solicitud manda un correo, y como mucho 5 al día por cuenta.
MAX_SOLICITUDES_DIA = 5
_MADRID = ZoneInfo("Europe/Madrid")
_MESES_ES = ("enero", "febrero", "marzo", "abril", "mayo", "junio", "julio",
             "agosto", "septiembre", "octubre", "noviembre", "diciembre")
_MESES_EN = ("January", "February", "March", "April", "May", "June", "July",
             "August", "September", "October", "November", "December")


class _FalloAdmin(Exception):
    """La Admin API no respondió lo esperado; la ejecución se puede reintentar."""


def _hash(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def _nuevo_token() -> str:
    return secrets.token_urlsafe(32)


def _sin_clave() -> None:
    if not settings.supabase_secret_key or not settings.supabase_url:
        raise HTTPException(503, translate("api_error_recuperacion_sin_clave"))


def _fecha_larga(momento: datetime, idioma: str) -> str:
    fecha = momento.astimezone(_MADRID)
    if idioma == "en":
        return f"{_MESES_EN[fecha.month - 1]} {fecha.day}, {fecha.year}"
    return f"{fecha.day} de {_MESES_ES[fecha.month - 1]} de {fecha.year}"


def _enviar(db: Session | None, uid: str, asunto_clave: str, intro_clave: str, ruta: str,
            fecha: datetime | None = None,
            boton_clave: str = "correo_recuperacion_boton") -> bool:
    """Manda un correo de recuperación al correo actual de la cuenta en Supabase Auth.

    Nunca registra el destino ni el enlace. Devuelve False si no se pudo enviar.
    """
    propio = db is None
    if propio:
        db = fabrica_sistema()
    try:
        fila = db.execute(text(
            "select (select email from auth.users where id = cast(:u as uuid)) as destino, "
            "coalesce((select idioma from liga.perfiles_privados "
            "where id = cast(:u as uuid)), 'es') "
            "as idioma"), {"u": uid}).one()
        if not fila.destino:
            return False
        idioma = fila.idioma if fila.idioma in ("es", "en") else "es"
        asunto = translate(asunto_clave, idioma)
        intro = translate(intro_clave, idioma,
                          fecha=_fecha_larga(fecha, idioma) if fecha else "")
        # El idioma del correo manda en el idioma del enlace: la página se abre en ese idioma.
        # /entrar no existe en inglés («sign-in»); el resto de rutas va igual en los dos idiomas.
        ruta_final = "/en/sign-in" + ruta[len("/entrar"):] \
            if idioma == "en" and ruta.startswith("/entrar") else ruta
        texto, html = correo_plantilla.render(
            idioma=idioma, asunto=asunto, intro=intro,
            enlace_texto=translate(boton_clave, idioma), ruta=ruta_final,
            pie=translate("correo_recuperacion_pie", idioma),
            ajustes_texto=translate("correo_ajustes", idioma),
            legal_texto=translate("correo_legal", idioma))
        return correo.enviar(fila.destino, asunto, texto, html)
    except Exception:  # noqa: BLE001 — el llamante decide: reintentar o seguir sin correo
        logger.warning("No se pudo mandar un correo de recuperación")
        return False
    finally:
        if propio:
            db.close()


def _admin(metodo: str, ruta: str):  # noqa: ANN202
    # Las dos familias de clave secreta piden cabeceras distintas: la nueva
    # (`sb_secret_...`, la de producción) va solo en `apikey` — en Bearer cae con
    # «Invalid JWT» (como en la baja de cuenta) — y una `service_role` antigua
    # (un JWT) solo vale con `Authorization: Bearer`.
    clave = settings.supabase_secret_key
    cabeceras = {"apikey": clave}
    if not clave.startswith("sb_secret_"):
        cabeceras["Authorization"] = f"Bearer {clave}"
    return httpx.request(
        metodo, settings.supabase_url.rstrip("/") + ruta,
        headers=cabeceras, timeout=10)


def _listar_factores(uid: str) -> list[dict]:
    try:
        r = _admin("GET", f"/auth/v1/admin/users/{uid}/factors")
    except httpx.HTTPError as e:
        raise _FalloAdmin from e
    if r.status_code >= 400:
        raise _FalloAdmin
    try:
        cuerpo = r.json()
    except ValueError as e:
        raise _FalloAdmin from e
    if isinstance(cuerpo, list):
        factores = cuerpo
    elif isinstance(cuerpo, dict) and isinstance(cuerpo.get("factors"), list):
        factores = cuerpo["factors"]
    else:
        # Una respuesta rara (p. ej. `{"factors": null}`) no es «sin factores»:
        # es un fallo, y la solicitud queda pendiente para reintentar.
        raise _FalloAdmin
    return [f for f in factores if isinstance(f, dict) and f.get("id")]


def _borrar_factor(uid: str, factor_id: str) -> None:
    try:
        r = _admin("DELETE", f"/auth/v1/admin/users/{uid}/factors/{factor_id}")
    except httpx.HTTPError as e:
        raise _FalloAdmin from e
    if r.status_code == 404:
        return  # ya borrado cuenta como hecho
    if r.status_code >= 400:
        raise _FalloAdmin


def _marcar_claims(db: Session, uid: str) -> None:
    """Para que `liga.authorize` (que mira `auth.uid()`) hable de esta cuenta en sistema."""
    db.execute(text("select set_config('request.jwt.claim.sub', :u, true)"), {"u": uid})


def _es_admin(db: Session) -> bool:
    return bool(db.execute(
        text("select liga.authorize(cast('admin.salas' as liga.permiso))")).scalar())


def _conflicto_pendiente(error: IntegrityError) -> bool:
    """La violación del índice de una sola pendiente por cuenta (carrera al crearla)."""
    origen = error.orig
    codigo = getattr(origen, "pgcode", None) or getattr(origen, "sqlstate", None)
    diagnostico = getattr(origen, "diag", None)
    constraint = getattr(diagnostico, "constraint_name", None) or ""
    return codigo == "23505" and (
        "recuperaciones_2fa_una_pendiente" in constraint
        or "recuperaciones_2fa_una_pendiente" in str(origen))


def solicitar(ident: Identidad) -> dict:
    """Crea la fila a 3 días y manda el correo de solicitud. Si el correo no sale, no queda fila."""
    _sin_clave()
    uid = ident.uid
    db = fabrica_sistema()
    try:
        with db.begin():
            _marcar_claims(db, uid)
            if _es_admin(db):
                raise HTTPException(403, translate("api_error_recuperacion_admin"))
            factor = db.execute(text(
                "select exists(select 1 from auth.mfa_factors "
                "where user_id = cast(:u as uuid) and status = 'verified')"), {"u": uid}).scalar()
            if not factor:
                raise HTTPException(409, translate("api_error_recuperacion_sin_factor"))
            pendiente_en = db.execute(text(
                "select lista_en from liga.recuperaciones_2fa "
                "where usuario_id = cast(:u as uuid) and estado = 'pendiente'"),
                {"u": uid}).scalar()
            if pendiente_en is not None:
                # La fecha de vuelta viaja en el detalle para que la pantalla la enseñe.
                raise HTTPException(409, {"mensaje": translate("api_error_recuperacion_pendiente"),
                                          "lista_en": pendiente_en.isoformat()})
            n30 = db.execute(text(
                "select count(*) from liga.recuperaciones_2fa "
                "where usuario_id = cast(:u as uuid) and estado <> 'cancelada' "
                "and creada_en > now() - interval '30 days'"), {"u": uid}).scalar()
            if n30 >= MAX_NO_CANCELADAS_30D:
                raise HTTPException(429, translate("api_error_recuperacion_limite"))
            hoy = db.execute(text(
                "select count(*) from liga.recuperaciones_2fa "
                "where usuario_id = cast(:u as uuid) "
                "and (creada_en at time zone 'Europe/Madrid')::date = "
                "(now() at time zone 'Europe/Madrid')::date"), {"u": uid}).scalar()
            if hoy >= MAX_SOLICITUDES_DIA:
                raise HTTPException(429, translate("api_error_recuperacion_limite_diario"))
            token = _nuevo_token()
            lista_en = db.execute(text(
                "insert into liga.recuperaciones_2fa (usuario_id, token_cancel_hash) "
                "values (cast(:u as uuid), :h) returning lista_en"),
                {"u": uid, "h": _hash(token)}).scalar()
            if not _enviar(db, uid, "correo_recuperacion_solicitud_asunto",
                           "correo_recuperacion_solicitud_intro",
                           f"/recuperar-acceso#token={token}&accion=cancelar",
                           fecha=lista_en, boton_clave="correo_recuperacion_cancelar_boton"):
                raise HTTPException(503, translate("api_error_recuperacion_fallo"))
        return {"lista_en": lista_en.isoformat()}
    except IntegrityError as error:
        # Dos solicitudes a la vez: una crea la fila y la otra choca con el índice de una
        # sola pendiente. Es un 409, con la misma fecha de vuelta que ve la pantalla.
        if not _conflicto_pendiente(error):
            raise
        pendiente_en = db.execute(text(
            "select lista_en from liga.recuperaciones_2fa "
            "where usuario_id = cast(:u as uuid) and estado = 'pendiente'"),
            {"u": uid}).scalar()
        detalle: dict = {"mensaje": translate("api_error_recuperacion_pendiente")}
        if pendiente_en is not None:
            detalle["lista_en"] = pendiente_en.isoformat()
        raise HTTPException(409, detalle) from error
    finally:
        db.close()


def cancelar(token: str | None, ident: Identidad | None) -> None:
    """Cancela la pendiente de la cuenta. Con token manda el correo de cancelada; con sesión
    `aal2` propia no manda nada. Sin efecto si no hay nada que cancelar: la respuesta es siempre
    la misma y no revela si el token existía."""
    # Con token, manda la solicitud del token aunque haya otra sesión abierta: es el enlace
    # que la persona ha pulsado. La sesión solo manda cuando no hay token.
    if not token and ident is not None and ident.aal == "aal2" \
            and ident.claims.get("client_id") is None:
        db = fabrica_sistema()
        try:
            with db.begin():
                db.execute(text(
                    "update liga.recuperaciones_2fa "
                    "set estado = 'cancelada', token_cancel_hash = null, token_final_hash = null "
                    "where usuario_id = cast(:u as uuid) and estado = 'pendiente'"),
                    {"u": ident.uid})
        finally:
            db.close()
        return
    if not token:
        return
    db = fabrica_sistema()
    uid_cancelada: str | None = None
    try:
        with db.begin():
            fila = db.execute(text(
                "select id, usuario_id::text as uid from liga.recuperaciones_2fa "
                "where token_cancel_hash = :h and estado = 'pendiente'"),
                {"h": _hash(token)}).one_or_none()
            if fila is not None:
                r = db.execute(text(
                    "update liga.recuperaciones_2fa "
                    "set estado = 'cancelada', token_cancel_hash = null, token_final_hash = null "
                    "where id = :id and estado = 'pendiente'"), {"id": fila.id})
                if r.rowcount == 1:
                    uid_cancelada = fila.uid
    finally:
        db.close()
    if uid_cancelada:
        _enviar(None, uid_cancelada, "correo_recuperacion_cancelada_asunto",
                "correo_recuperacion_cancelada_intro",
                "/recuperar-acceso#accion=cancelar")


def ejecutar(ident: Identidad, token: str) -> None:
    """Quita los factores verificados si se cumplen a la vez la sesión `aal1`, el token de un
    solo uso, la espera pasada y el correo de listo enviado. La fila se bloquea: ejecutar y
    cancelar a la vez lo gana uno solo. Si algo falla antes de marcar `ejecutada`, la cuenta
    queda como estaba y se reintenta con el mismo token (tras volver a entrar si el borrado de
    factores cerró las sesiones); el correo de completada no deshace nada si falla."""
    _sin_clave()
    uid = ident.uid
    db = fabrica_sistema()
    try:
        with db.begin():
            _marcar_claims(db, uid)
            fila = db.execute(text(
                "select id, estado, lista_en, aviso_listo_en, token_final_caduca_en "
                "from liga.recuperaciones_2fa "
                "where usuario_id = cast(:u as uuid) and token_final_hash = :h for update"),
                {"u": uid, "h": _hash(token)}).one_or_none()
            ahora = datetime.now(UTC)
            valido = (fila is not None and fila.estado == "pendiente"
                      and fila.aviso_listo_en is not None and fila.lista_en <= ahora
                      and fila.token_final_caduca_en is not None
                      and fila.token_final_caduca_en > ahora)
            if not valido or _es_admin(db):
                raise HTTPException(403, translate("api_error_recuperacion_no_valido"))
            try:
                db.execute(text(
                    "delete from liga.mcp_permisos where usuario_id = cast(:u as uuid)"),
                    {"u": uid})
                for factor in _listar_factores(uid):
                    if factor.get("status") == "verified":
                        _borrar_factor(uid, str(factor["id"]))
            except _FalloAdmin as e:
                raise HTTPException(502, translate("api_error_recuperacion_fallo")) from e
            r = db.execute(text(
                "update liga.recuperaciones_2fa "
                "set estado = 'ejecutada', ejecutada_en = now(), token_final_hash = null, "
                "token_cancel_hash = null where id = :id and estado = 'pendiente'"),
                {"id": fila.id})
            if r.rowcount != 1:
                raise HTTPException(403, translate("api_error_recuperacion_no_valido"))
    finally:
        db.close()
    # Fuera de /cuenta/* (lo abren las apps instaladas): entrar lleva a activar el método nuevo.
    _enviar(None, uid, "correo_recuperacion_completada_asunto",
            "correo_recuperacion_completada_intro", "/entrar?next=%2Fcuenta%2Fverificacion")


def job_listo(fabrica=fabrica_sistema) -> None:
    """Cada 10 minutos: reclama las pendientes listas sin avisar, guarda el hash del token
    final (48 h) y manda el correo de listo. Si el envío falla, deshace el reclamo y el
    siguiente paso lo reintenta con un token nuevo. Las pendientes cuyo token final ya
    caducó pasan a `caducada` para no bloquear a la cuenta para siempre."""
    db = fabrica()
    try:
        db.execute(text(
            "update liga.recuperaciones_2fa "
            "set estado = 'caducada', token_cancel_hash = null, token_final_hash = null, "
            "token_final_caduca_en = null "
            "where estado = 'pendiente' and token_final_caduca_en is not null "
            "and token_final_caduca_en <= now()"))
        db.commit()
        ids = db.execute(text(
            "select id, usuario_id::text as uid from liga.recuperaciones_2fa "
            "where estado = 'pendiente' and aviso_listo_en is null and lista_en <= now() "
            "order by lista_en")).all()
        db.commit()
        for fila_id in ids:
            rid = fila_id.id
            _marcar_claims(db, fila_id.uid)
            if _es_admin(db):
                # Hecha admin durante la espera: la cuenta no entra en la recuperación.
                # Se cancela sin correo de listo; ejecutar tampoco la acepta.
                db.execute(text(
                    "update liga.recuperaciones_2fa "
                    "set estado = 'cancelada', token_cancel_hash = null, token_final_hash = null "
                    "where id = :id and estado = 'pendiente' and aviso_listo_en is null"),
                    {"id": rid})
                db.commit()
                continue
            token = _nuevo_token()
            r = db.execute(text(
                "update liga.recuperaciones_2fa "
                "set aviso_listo_en = now(), token_final_hash = :h, "
                "token_final_caduca_en = now() + interval '48 hours' "
                "where id = :id and estado = 'pendiente' and aviso_listo_en is null "
                "returning usuario_id::text as uid"),
                {"h": _hash(token), "id": rid}).one_or_none()
            db.commit()
            if r is None:
                continue  # otra pasada lo reclamó antes: sin segundo correo
            if not _enviar(None, r.uid, "correo_recuperacion_listo_asunto",
                           "correo_recuperacion_listo_intro",
                           f"/recuperar-acceso#token={token}&accion=ejecutar"):
                db.execute(text(
                    "update liga.recuperaciones_2fa "
                    "set aviso_listo_en = null, token_final_hash = null, "
                    "token_final_caduca_en = null "
                    "where id = :id and estado = 'pendiente'"), {"id": rid})
                db.commit()
    finally:
        db.close()


def cancelar_si_aal2(db: Session, aal2: bool | None = None, uid: str | None = None,
                     sin_cliente: bool | None = None, hay_pendiente: bool | None = None) -> None:
    """Al leer `/liga/yo` con sesión `aal2`, la pendiente de esa cuenta se cancela sola:
    probó que tiene un método, que es justo lo que la recuperación sustituye. Sin pendiente
    no hay escritura (una lectura por el índice parcial); un token MCP nunca cancela.
    Quien ya leyó `aal2`, `uid` y `sin_cliente` en su consulta los pasa y ahorra la primera."""
    if aal2 is None or uid is None or sin_cliente is None:
        fila = db.execute(text(
            "select (select auth.uid())::text as uid, liga.aal2() as aal2, "
            "(auth.jwt() ->> 'client_id') is null as sin_cliente"
        )).one()
        aal2, uid, sin_cliente = fila.aal2, fila.uid, fila.sin_cliente
    if not aal2 or not sin_cliente or not uid:
        return
    hay = hay_pendiente
    if hay is None:
        hay = db.execute(text(
            "select exists(select 1 from liga.recuperaciones_2fa "
            "where usuario_id = (select auth.uid()) and estado = 'pendiente')")).scalar()
    if not hay:
        return
    db2 = fabrica_sistema()
    try:
        with db2.begin():
            db2.execute(text(
                "update liga.recuperaciones_2fa "
                "set estado = 'cancelada', token_cancel_hash = null, token_final_hash = null "
                "where usuario_id = cast(:u as uuid) and estado = 'pendiente'"),
                {"u": uid})
    finally:
        db2.close()
