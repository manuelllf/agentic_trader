"""Avisos por Web Push y correo opcional, en el idioma de la cuenta.
La hoja semanal se envía desde resumenes.py.
Aquí se avisan dos incidencias: quitadas no aplicadas y estrategia que juega sin su pregunta.
Los envíos son best-effort: si fallan, la liga sigue y el aviso queda en el panel.
"""

from __future__ import annotations

import json
import logging
from datetime import UTC, datetime, timedelta
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from sqlalchemy import text
from sqlalchemy.orm import Session

from app import correo, correo_plantilla, push
from app.i18n import Locale, translate
from app.liga import expo_push
from app.liga.motor.calendario import HORA_APERTURA, TZ_NUEVA_YORK
from app.liga.procesos.comun import Fabrica, auditar, fabrica_sistema, sesion

logger = logging.getLogger(__name__)

MAX_DISPOSITIVOS = 5
TZ_MADRID = ZoneInfo("Europe/Madrid")
_MESES_ES = ("enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto",
             "septiembre", "octubre", "noviembre", "diciembre")
# Los avisos que, además del push, salen por correo a quien lo activó.
_CON_CORREO = frozenset({"quitadas_vaciadas", "sin_pregunta", "empieza"})


class DemasiadosDispositivos(ValueError):
    pass


# --- Suscripciones --------------------------------------------------------------------------------


def suscribir(usuario_id: str, sub: dict, fabrica: Fabrica = fabrica_sistema) -> None:
    """Guarda (o pasa a esta cuenta) la suscripción del navegador. `ValueError` si viene
    incompleta o no es de un servicio de navegador."""
    endpoint = sub.get("endpoint", "")
    claves = sub.get("keys", {})
    if not endpoint or not claves.get("p256dh") or not claves.get("auth"):
        raise ValueError("Suscripción push incompleta (endpoint/p256dh/auth).")
    if not push._valid_push_endpoint(endpoint):  # noqa: SLF001
        raise ValueError("Endpoint de push no reconocido (solo servicios oficiales de navegador).")
    with sesion(fabrica) as db:
        previa = db.execute(text("select usuario_id::text from liga.suscripciones_push "
                                 "where endpoint = :e"), {"e": endpoint}).scalar()
        if previa is None:
            n = db.execute(text("select count(*) from liga.suscripciones_push "
                                "where usuario_id = cast(:u as uuid)"), {"u": usuario_id}).scalar()
            if n >= MAX_DISPOSITIVOS:
                raise DemasiadosDispositivos(f"Máximo {MAX_DISPOSITIVOS} dispositivos.")
            db.execute(text("""
                insert into liga.suscripciones_push (usuario_id, endpoint, p256dh, auth)
                values (cast(:u as uuid), :e, :p, :a)
            """), {"u": usuario_id, "e": endpoint, "p": claves["p256dh"], "a": claves["auth"]})
        else:
            # El mismo navegador entró con otra cuenta: los avisos pasan a la que lo activa.
            db.execute(text("""
                update liga.suscripciones_push
                set usuario_id = cast(:u as uuid), p256dh = :p, auth = :a where endpoint = :e
            """), {"u": usuario_id, "e": endpoint, "p": claves["p256dh"], "a": claves["auth"]})
        db.commit()


def dar_de_baja(usuario_id: str, endpoint: str, fabrica: Fabrica = fabrica_sistema) -> None:
    with sesion(fabrica) as db:
        db.execute(text("delete from liga.suscripciones_push "
                        "where endpoint = :e and usuario_id = cast(:u as uuid)"),
                   {"e": endpoint, "u": usuario_id})
        db.commit()


def dispositivos(usuario_id: str, fabrica: Fabrica = fabrica_sistema) -> list[str]:
    """Los endpoints suscritos de la cuenta (el navegador sabe cuál es el suyo)."""
    with sesion(fabrica) as db:
        return list(db.execute(text("select endpoint from liga.suscripciones_push "
                                    "where usuario_id = cast(:u as uuid) order by id"),
                               {"u": usuario_id}).scalars())


# --- Texto ----------------------------------------------------------------------------------------


def _perfil(db: Session, usuario_id: str) -> tuple[Locale, str | None]:
    """Idioma de la cuenta y, si activó el correo, la dirección de sus avisos: la propia o la de
    su acceso."""
    fila = db.execute(text("""
        select p.idioma, p.avisos_correo, p.correo_avisos, u.email
        from liga.perfiles_privados p left join auth.users u on u.id = p.id
        where p.id = cast(:u as uuid)
    """), {"u": usuario_id}).one_or_none()
    if fila is None:
        return "es", None
    idioma: Locale = "en" if fila.idioma == "en" else "es"
    if not fila.avisos_correo:
        return idioma, None
    return idioma, fila.correo_avisos or fila.email or None


def _zona(db: Session, usuario_id: str) -> ZoneInfo:
    """La zona horaria del navegador de la cuenta; Madrid si no hay o no es válida."""
    fila = db.execute(text("select zona_horaria from liga.perfiles_privados "
                           "where id = cast(:u as uuid)"), {"u": usuario_id}).one_or_none()
    nombre = getattr(fila, "zona_horaria", None) if fila is not None else None
    try:
        return ZoneInfo(nombre) if nombre else TZ_MADRID
    except (ZoneInfoNotFoundError, ValueError):
        return TZ_MADRID


def _fecha(momento: datetime, idioma: Locale, zona: ZoneInfo = TZ_MADRID) -> str:
    local = momento.astimezone(zona)
    if idioma == "en":
        return f"{local:%B} {local.day}"
    return f"{local.day} de {_MESES_ES[local.month - 1]}"


def _hora(momento: datetime, zona: ZoneInfo = TZ_MADRID) -> str:
    return momento.astimezone(zona).strftime("%H:%M")


def _por_correo(destino: str, idioma: Locale, titulo: str, cuerpo: str, url: str) -> None:
    """El mismo aviso por correo, con el diseño de los demás. Best-effort: nunca lanza."""
    try:
        texto, html = correo_plantilla.render(
            idioma=idioma, asunto=titulo, intro=cuerpo,
            enlace_texto=translate("correo_ver", idioma), ruta=url,
            pie=translate("correo_pie", idioma), ajustes_texto=translate("correo_ajustes", idioma),
            legal_texto=translate("correo_legal", idioma))
        correo.enviar(destino, titulo, texto, html)
    except Exception:
        logger.exception("No se pudo mandar el aviso por correo")


def guardar(db: Session, usuario_id: str, tipo: str, datos: dict, caduca: datetime) -> None:
    """Guarda el aviso antes de mandarlo para que siga en el panel si falla el push."""
    db.execute(text("""
        insert into liga.avisos (usuario_id, tipo, datos, caduca)
        values (cast(:u as uuid), :t, cast(:d as jsonb), :c)
    """), {"u": usuario_id, "t": tipo, "d": json.dumps(datos, default=str), "c": caduca})
    db.commit()


def avisar(db: Session, usuario_id: str, tipo: str, url: str = "/mias",
           cierra: datetime | None = None, caduca: datetime | None = None,
           datos: dict | None = None, clave: str | None = None, **valores: str) -> int:
    """Manda push y correo opcional; devuelve el total de push y poda las suscripciones de baja.
    Con `caduca`, primero lo guarda para el panel."""
    if caduca is not None:
        guardados = dict(datos or {})
        # En cambios_cierran no: las apps instaladas mostrarían {hora} literal sin este dato.
        if tipo == "cartera_lista" and cierra is not None and "cierra" not in guardados:
            guardados["cierra"] = cierra.isoformat()
        guardar(db, usuario_id, tipo, guardados, caduca)
    subs = db.execute(text("select id, endpoint, p256dh, auth from liga.suscripciones_push "
                           "where usuario_id = cast(:u as uuid)"), {"u": usuario_id}).all()
    idioma, destino = _perfil(db, usuario_id)
    zona = _zona(db, usuario_id)
    if cierra is not None:
        valores = {**valores, "date": _fecha(cierra, idioma, zona), "time": _hora(cierra, zona)}
    titulo = translate(f"push_{clave or tipo}_title", idioma, **valores)
    cuerpo = translate(f"push_{clave or tipo}_body", idioma, **valores)
    enviados = 0
    if subs:
        carga = json.dumps({"title": titulo, "body": cuerpo, "url": url, "tag": f"vennett-{tipo}"})
        for s in subs:
            resultado = push.enviar(s.endpoint, s.p256dh, s.auth, carga)
            if resultado == "ok":
                enviados += 1
            elif resultado == "baja":
                db.execute(text("delete from liga.suscripciones_push where id = :i"), {"i": s.id})
        db.commit()
    enviados += _enviar_a_la_app(db, usuario_id, tipo, titulo, cuerpo, url)
    if destino and tipo in _CON_CORREO:
        _por_correo(destino, idioma, titulo, cuerpo, url)
    return enviados


# Tipo de aviso → preferencia de la app. Los tipos que no están aquí no salen por la app.
PREFERENCIA_APP = {
    "cartera_lista": "cartera_lista",
    "cambios_cierran": "cambios_cierran",
    "empieza": "cartera_lista",
    "resumen_cierre": "resumen_cierre",
    "primer_resultado": "resumen_cierre",
    "bajo_sp": "resumen_cierre",
    "informe_tres_meses": "resumen_cierre",
    "quitadas_vaciadas": "incidencias",
    "sin_pregunta": "incidencias",
}


def _enviar_a_la_app(db: Session, usuario_id: str, tipo: str, titulo: str, cuerpo: str,
                     url: str) -> int:
    """Manda el aviso por Expo a los dispositivos de la cuenta si su preferencia lo permite.
    Quita los tokens que Expo da por baja. Devuelve cuántos aceptó Expo."""
    preferencia = PREFERENCIA_APP.get(tipo)
    if preferencia is None:
        return 0
    # La columna sale de PREFERENCIA_APP (constantes), nunca de lo que escribe el usuario.
    activa = db.execute(text(f"select {preferencia} from liga.preferencias_avisos "
                             "where usuario_id = cast(:u as uuid)"), {"u": usuario_id}).scalar()
    if activa is False:
        return 0
    tokens = [f.token for f in db.execute(text(
        "select token from liga.dispositivos where usuario_id = cast(:u as uuid)"),
        {"u": usuario_id}).all()]
    if not tokens:
        return 0
    mensajes = [expo_push.mensaje(t, titulo, cuerpo, url, tipo, preferencia) for t in tokens]
    aceptados, bajas = expo_push.enviar(mensajes)
    if bajas:
        db.execute(text("delete from liga.dispositivos where token = any(:t)"), {"t": bajas})
        db.commit()
    return aceptados


# --- Los avisos de la jornada ---------------------------------------------------------------------


def _cierre_de_cambios(dia_inicio) -> datetime:  # noqa: ANN001 — date
    from app.liga.motor.calendario import cierre_de_cambios

    return cierre_de_cambios(dia_inicio).astimezone(UTC)


MAX_NOMBRADAS = 3


def _cambios_de_cartera(db: Session, dueno: str, jornada_id: int) -> tuple[list[str], list[str]]:
    """Qué empresas entran y cuáles salen respecto a la jornada anterior en la primera estrategia
    de la cuenta. Vacío si no había jornada anterior o la cartera es la misma."""
    fila = db.execute(text("""
        select i.id as actual,
               (select i2.id from liga.inscripciones i2
                join liga.jornadas j2 on j2.id = i2.jornada_id
                where i2.estrategia_id = i.estrategia_id and j2.dia_fin = j.dia_base
                  and i2.estado in ('formada', 'cerrada') order by i2.id desc limit 1) as anterior
        from liga.inscripciones i join liga.estrategias e on e.id = i.estrategia_id
        join liga.jornadas j on j.id = i.jornada_id
        where i.jornada_id = :j and e.dueno_id = cast(:u as uuid) and e.tipo = 'usuario'
          and i.estado in ('formada', 'sin_empresas')
        order by e.creada, e.id limit 1
    """), {"j": jornada_id, "u": dueno}).one_or_none()
    if fila is None or fila.anterior is None:
        return [], []
    def tickers(inscripcion: int) -> set[str]:
        return set(db.execute(text("select ticker from liga.posiciones where inscripcion_id = :i"),
                              {"i": inscripcion}).scalars().all())
    ahora, antes = tickers(fila.actual), tickers(fila.anterior)
    return sorted(ahora - antes), sorted(antes - ahora)


def _nombradas(tickers: list[str], idioma: str) -> str:
    """«XOM, EQNR y 2 más»: las primeras y cuántas quedan."""
    visibles = ", ".join(tickers[:MAX_NOMBRADAS])
    resto = len(tickers) - MAX_NOMBRADAS
    if resto <= 0:
        return visibles
    union, mas = ("y", "más") if idioma == "es" else ("and", "more")
    return f"{visibles} {union} {resto} {mas}"


def avisar_formacion(jornada_id: int, fabrica: Fabrica = fabrica_sistema) -> int:
    """Tras formar la jornada, avisa de las incidencias: sin su pregunta o sin sus quitadas.
    Nunca lanza."""
    enviados = 0
    try:
        with sesion(fabrica) as db:
            dia_inicio = db.execute(text("select dia_inicio from liga.jornadas where id = :j"),
                                    {"j": jornada_id}).scalar()
            cierra = _cierre_de_cambios(dia_inicio)
            degradadas = db.execute(text("""
                select e.dueno_id::text as dueno, e.nombre, e.id::text as eid, d.motivo
                from liga.formaciones_degradadas d
                join liga.inscripciones i on i.id = d.inscripcion_id
                join liga.estrategias e on e.id = i.estrategia_id
                where i.jornada_id = :j and e.tipo = 'usuario' and e.dueno_id is not null
                order by e.nombre
            """), {"j": jornada_id}).all()
            for d in degradadas:
                tipo = "quitadas_vaciadas" if d.motivo == "quitadas_vaciadas" else "sin_pregunta"
                enviados += avisar(db, d.dueno, tipo, name=d.nombre, caduca=cierra,
                                   datos={"jornada_id": jornada_id, "nombre": d.nombre,
                       "estrategia_id": d.eid})
            # «Tu cartera está lista»: una vez por cuenta, aunque tenga varias estrategias formadas.
            for dueno in _duenos(db, jornada_id):
                entran, salen = _cambios_de_cartera(db, dueno, jornada_id)
                if entran or salen:
                    idioma, _ = _perfil(db, dueno)
                    enviados += avisar(
                        db, dueno, "cartera_lista", cierra=cierra, caduca=cierra,
                        datos={"jornada_id": jornada_id, "entran": entran, "salen": salen},
                        clave="cartera_lista_cambios",
                        entran=_nombradas(entran, idioma) or "-",
                        salen=_nombradas(salen, idioma) or "-")
                else:
                    enviados += avisar(db, dueno, "cartera_lista", cierra=cierra, caduca=cierra,
                                       datos={"jornada_id": jornada_id})
    except Exception:
        logger.exception("No se pudieron mandar los avisos de la formación")
    return enviados


def avisar_entrada_tardia(inscripcion_id: int, fabrica: Fabrica = fabrica_sistema) -> int:
    """Tras una entrada tardía, avisa de degradaciones y manda `cartera_lista` solo si la cuenta
    no la tenía ya para esta jornada. Nunca lanza."""
    enviados = 0
    try:
        with sesion(fabrica) as db:
            fila = db.execute(text("""
                select i.jornada_id, j.dia_inicio, e.dueno_id::text as dueno,
                       e.nombre, e.id::text as eid
                from liga.inscripciones i
                join liga.jornadas j on j.id = i.jornada_id
                join liga.estrategias e on e.id = i.estrategia_id
                where i.id = :i and e.tipo = 'usuario' and e.dueno_id is not null
            """), {"i": inscripcion_id}).one_or_none()
            if fila is None:
                return 0
            cierra = _cierre_de_cambios(fila.dia_inicio)
            degradadas = db.execute(text(
                "select motivo from liga.formaciones_degradadas where inscripcion_id = :i "
                "order by motivo"), {"i": inscripcion_id}).scalars().all()
            for motivo in degradadas:
                tipo = "quitadas_vaciadas" if motivo == "quitadas_vaciadas" else "sin_pregunta"
                enviados += avisar(
                    db, fila.dueno, tipo, name=fila.nombre, caduca=cierra,
                    datos={"jornada_id": fila.jornada_id, "nombre": fila.nombre,
                           "estrategia_id": fila.eid})
            ya_avisada = db.execute(text("""
                select 1 from liga.avisos
                where usuario_id = cast(:u as uuid) and tipo = 'cartera_lista'
                  and datos->>'jornada_id' = :j
                limit 1
            """), {"u": fila.dueno, "j": str(fila.jornada_id)}).first() is not None
            if not ya_avisada:
                enviados += avisar(
                    db, fila.dueno, "cartera_lista", cierra=cierra, caduca=cierra,
                    datos={"jornada_id": fila.jornada_id})
    except Exception:
        logger.exception("No se pudieron mandar los avisos de entrada tardía")
    return enviados


ANTELACION_CIERRE = timedelta(hours=1)
ACCION_CAMBIOS_CIERRAN = "aviso.cambios_cierran"


def _duenos(db: Session, jornada_id: int, estados: tuple[str, ...] = ("formada", "sin_empresas")
            ) -> list[str]:
    """Las cuentas con alguna estrategia formada en la jornada (sin repetir)."""
    return [f.dueno for f in db.execute(text("""
        select distinct e.dueno_id::text as dueno
        from liga.inscripciones i
        join liga.estrategias e on e.id = i.estrategia_id
        where i.jornada_id = :j and e.tipo = 'usuario' and e.dueno_id is not null
          and i.estado = any(:estados)
    """), {"j": jornada_id, "estados": list(estados)}).all()]


def job_cambios_cierran(fabrica: Fabrica = fabrica_sistema, ahora: datetime | None = None) -> int:
    """Una hora antes del cierre de cambios de cada jornada formada, a todas sus cuentas. Una sola
    vez por jornada (queda en la auditoría). Nunca lanza; lo llama el scheduler cada 5 minutos."""
    enviados = 0
    try:
        ahora = (ahora or datetime.now(UTC)).astimezone(UTC)
        with sesion(fabrica) as db:
            jornadas = db.execute(text("""
                select id, dia_inicio from liga.jornadas where estado = 'formada'
                  and dia_inicio >= :hoy order by dia_inicio limit 2
            """), {"hoy": (ahora - timedelta(days=1)).date()}).all()
            for j in jornadas:
                cierra = _cierre_de_cambios(j.dia_inicio)
                if not (cierra - ANTELACION_CIERRE <= ahora < cierra):
                    continue
                ya = db.execute(
                    text("select 1 from liga.auditoria where accion = :a and objeto = :o"),
                    {"a": ACCION_CAMBIOS_CIERRAN, "o": f"jornada:{j.id}"},
                ).first()
                if ya is not None:
                    continue
                enviados_jornada = 0
                for dueno in _duenos(db, j.id):
                    enviados_jornada += avisar(db, dueno, "cambios_cierran", cierra=cierra,
                                               caduca=cierra, datos={"jornada_id": j.id})
                enviados += enviados_jornada
                auditar(db, ACCION_CAMBIOS_CIERRAN, f"jornada:{j.id}",
                        {"enviados": enviados_jornada}, None)
                db.commit()
    except Exception:
        logger.exception("No se pudo mandar el aviso de cambios que cierran")
    return enviados


ACCION_EMPIEZA = "aviso.empieza"
VENTANA_EMPIEZA = timedelta(hours=12)


def job_empieza(fabrica: Fabrica = fabrica_sistema, ahora: datetime | None = None) -> int:
    """Cuando abre la bolsa del primer día de cada jornada formada, avisa a las cuentas cuya
    cartera juega. Una sola vez por jornada (queda en la auditoría) y solo dentro de las doce
    horas siguientes a la apertura, para no avisar de una jornada que ya iba por la mitad.
    Nunca lanza; lo llama el scheduler cada 5 minutos."""
    enviados = 0
    try:
        ahora = (ahora or datetime.now(UTC)).astimezone(UTC)
        with sesion(fabrica) as db:
            jornadas = db.execute(text("""
                select id, dia_inicio from liga.jornadas where estado = 'formada'
                  and dia_inicio >= :hoy order by dia_inicio limit 2
            """), {"hoy": (ahora - timedelta(days=1)).date()}).all()
            for j in jornadas:
                apertura = datetime.combine(j.dia_inicio, HORA_APERTURA, tzinfo=TZ_NUEVA_YORK)
                if not (apertura <= ahora < apertura + VENTANA_EMPIEZA):
                    continue
                ya = db.execute(
                    text("select 1 from liga.auditoria where accion = :a and objeto = :o"),
                    {"a": ACCION_EMPIEZA, "o": f"jornada:{j.id}"},
                ).first()
                if ya is not None:
                    continue
                enviados_jornada = 0
                for dueno in _duenos(db, j.id, ("formada",)):
                    enviados_jornada += avisar(
                        db, dueno, "empieza", caduca=apertura + timedelta(days=1),
                        datos={"jornada_id": j.id})
                enviados += enviados_jornada
                auditar(db, ACCION_EMPIEZA, f"jornada:{j.id}", {"enviados": enviados_jornada}, None)
                db.commit()
    except Exception:
        logger.exception("No se pudo mandar el aviso de que empieza la jornada")
    return enviados
