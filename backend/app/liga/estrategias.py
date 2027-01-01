"""Servicio de estrategias: valida recetas con el motor, mapea errores de la BD a mensajes claros
y hace de puente hacia lo que RLS le veta a `authenticated` (la foto, las notas de Jev y la caché
de la pregunta propia — plan §7.3: «lo lee el sistema y la API sirve solo lo necesario: buscador y
porqués»). Cada lectura o escritura de sistema abre su propia sesión y la cierra, como
`acceso._email_de`: nunca se expone `db_sistema` a una ruta (lo vigila `test_liga_puertas`).
"""

from __future__ import annotations

import logging
import threading
import time
import uuid
from collections import OrderedDict
from dataclasses import dataclass
from datetime import date

from fastapi import HTTPException
from sqlalchemy import insert, text
from sqlalchemy.exc import DBAPIError
from sqlalchemy.orm import Session

from app.errores import codigo_error, mensaje_interno
from app.i18n import current_locale, translate
from app.liga import catalogo_bd, nombres
from app.liga.ia import moderacion
from app.liga.models import Receta as RecetaModelo
from app.liga.motor.catalogo import (
    CATALOGO,
    CATALOGO_VERSION,
    SECTORES_ES,
    EmpresaFoto,
    ReglaCatalogo,
)
from app.liga.motor.estilos import ESTILOS, ESTILOS_NUEVOS, PRESETS
from app.liga.motor.mensajes import presentar
from app.liga.motor.seleccion import (
    ETIQUETAS_PESO,
    MAX_EXCLUIDAS,
    MAX_POR_SECTOR,
    N_EMPRESAS,
    PASO_PESO,
    PESO_MAXIMO,
    PESOS,
    REPARTOS,
    SIN_NOTAS,
    SIN_RESPUESTA,
    NotasJev,
    Respuesta,
    Seleccion,
    candidatas_pregunta,
    seleccionar,
)
from app.liga.motor.seleccion import Receta as RecetaMotor
from app.liga.motor.seleccion import validar_receta as _validar_receta_motor
from app.liga.nombres_empresas import corto, nombre_completo, nombres_referencia
from app.liga.procesos import datos as procesos_datos
from app.liga.procesos.comun import TZ_BOLSA, ErrorProceso, fabrica_sistema
from app.liga.procesos.foto import (  # noqa: PLC2701 — reuso deliberado (plan §7)
    _escaneo,
    _foto,
    escaneo_para_probar,
)

logger = logging.getLogger("app.liga")

# --- Errores de la BD a 4xx en castellano --------------------------------------------------------

# Códigos con que los disparadores y funciones propios hacen `raise exception '...'` (sql/liga):
# su mensaje está escrito para la persona.
_SQLSTATE_PROPIOS = {"P0001", "P0002", "23514"}


def mapear_error(e: DBAPIError) -> HTTPException:
    """El texto de un `raise exception '...' using errcode = ...` propio (un trigger del plan
    §7) ya viene en castellano, pensado para el usuario -- se reenvía tal cual. Pero una
    violación NATIVA de `CHECK`/`NOT NULL`/FK que no pasa por ningún trigger con mensaje propio
    trae el texto genérico de Postgres, que nombra tablas y constraints internas
    (`diag.constraint_name` viene relleno en ese caso; en un `raise exception` a mano, no) --
    esa se cambia por un mensaje genérico y el original se queda solo en el log."""
    orig = e.orig
    sqlstate = getattr(orig, "sqlstate", None)
    diag = getattr(orig, "diag", None)
    mensaje = str(getattr(diag, "message_primary", None) or orig)
    if sqlstate == "42501":
        return HTTPException(403, mensaje)
    if sqlstate == "23505":
        return HTTPException(409, mensaje)
    constraint = getattr(diag, "constraint_name", None) if diag is not None else None
    if constraint:
        logger.warning("Error de BD sin mensaje propio (sqlstate=%s, constraint=%s): %s",
                       sqlstate, constraint, mensaje)
        return HTTPException(422, "Esos datos no son válidos.")
    # Un NOT NULL nativo trae la columna; el `raise exception ... errcode '23502'` de un
    # disparador propio, no.
    columna = getattr(diag, "column_name", None) if diag is not None else None
    if sqlstate in _SQLSTATE_PROPIOS or (sqlstate == "23502" and not columna):
        return HTTPException(422, mensaje)
    if sqlstate and sqlstate[:2] in ("22", "23"):    # dato fuera de rango o de formato
        logger.warning("Dato rechazado por la BD (sqlstate=%s): %s", sqlstate, mensaje)
        return HTTPException(422, "Esos datos no son válidos.")
    # Conexión caída, tiempo agotado, sintaxis...: no es algo que la persona pueda corregir ni
    # debe leer (nombra host, rol o tablas). Se registra con un código y se le da una salida.
    codigo = codigo_error()
    logger.error("Error de BD no controlado [%s] (sqlstate=%s): %s", codigo, sqlstate, mensaje)
    return HTTPException(503, mensaje_interno(codigo))


# --- Catálogo para el constructor -----------------------------------------------------------------


def _estilos_catalogo(nuevos: bool = True) -> list[dict]:
    """Los estilos del constructor, con la receta de partida de cada uno."""
    salida = []
    for estilo in ESTILOS.values():
        if not nuevos and estilo.clave in ESTILOS_NUEVOS:
            continue
        receta = estilo.receta()
        salida.append({"clave": estilo.clave, "reglas": receta.reglas, "pesos": receta.pesos,
                       "n_empresas": receta.n_empresas, "reparto": receta.reparto,
                       "max_por_sector": receta.max_por_sector})
    return salida


def regla_payload(r: ReglaCatalogo) -> dict:
    return {
        "clave": r.clave,
        "grupo": r.grupo,
        "titulo": r.titulo,
        "parametros": [
            {"nombre": p.nombre, "etiqueta": p.etiqueta, "tipo": p.tipo,
             "minimo": p.minimo, "maximo": p.maximo, "paso": p.paso, "defecto": p.defecto,
             "opcional": p.opcional,
             **({"valores": list(p.valores)} if p.tipo == "lista" else {})}
            for p in r.parametros
        ],
    }


def catalogo_payload(estilos_nuevos: bool = True) -> dict:
    return {
        "version": CATALOGO_VERSION,
        "sectores": dict(SECTORES_ES),
        "reglas": [regla_payload(r) for r in CATALOGO.values() if r.ofrecida],
        "pesos": {"claves": list(PESOS), "etiquetas": dict(ETIQUETAS_PESO),
                  "maximo": PESO_MAXIMO, "paso": PASO_PESO},
        "n_empresas": list(N_EMPRESAS),
        "repartos": list(REPARTOS),
        "max_por_sector": MAX_POR_SECTOR,
        "max_excluidas": MAX_EXCLUIDAS,
        "estilos": _estilos_catalogo(estilos_nuevos),
        "presets": PRESETS,
    }


_ERR_PREGUNTA_SIN_PESO = (
    "api_error_escribiste_una_pregunta_pero_no_le_has_dado_peso_subele_el_peso_o_quitala"
)
_ERR_PESO_SIN_PREGUNTA = (
    "api_error_le_has_dado_peso_a_tu_pregunta_pero_no_la_has_escrito_escribela_o_pon_su_peso_a_0"
)


def comprobar_entrada(idea: str | None, reglas: list[dict], excluidas: list[str],
                      pregunta: str | None, pesos: dict[str, int], n_empresas: int, reparto: str,
                      max_por_sector: int,
                      locale: str | None = None) -> tuple[RecetaMotor, list[str]]:
    """Construye la receta del motor y devuelve los errores traducidos en el idioma pedido."""
    idioma = locale or current_locale.get()
    errores: list[str] = []
    tiene_pregunta = bool((pregunta or "").strip())
    if tiene_pregunta and not pesos.get("pregunta"):
        errores.append(translate(_ERR_PREGUNTA_SIN_PESO, idioma))
    if pesos.get("pregunta") and not tiene_pregunta:
        errores.append(translate(_ERR_PESO_SIN_PREGUNTA, idioma))
    limpias = tuple(sorted({t.strip().upper() for t in excluidas if t.strip()}))
    receta = RecetaMotor(reglas=reglas, excluidas=limpias, pesos=pesos, n_empresas=n_empresas,
                         reparto=reparto, max_por_sector=max_por_sector,
                         catalogo_version=CATALOGO_VERSION)
    errores.extend(str(presentar(e, idioma)) for e in _validar_receta_motor(receta))
    return receta, errores


def validar_entrada(idea: str | None, reglas: list[dict], excluidas: list[str],
                    pregunta: str | None, pesos: dict[str, int], n_empresas: int, reparto: str,
                    max_por_sector: int) -> RecetaMotor:
    """La receta de la petición, validada con el motor; `HTTPException(422)` si no vale."""
    receta, errores = comprobar_entrada(
        idea, reglas, excluidas, pregunta, pesos, n_empresas, reparto, max_por_sector)
    if errores:
        raise HTTPException(422, " ".join(errores))
    return receta


def receta_salida(r) -> dict:  # noqa: ANN001 — vale para la fila ORM y para la de SQL crudo
    return {
        "id": r.id, "idea": r.idea, "reglas": list(r.reglas or []),
        "excluidas": list(r.excluidas or []), "catalogo_version": r.catalogo_version,
        "pregunta": r.pregunta,
        "pesos": {"negocio": r.peso_negocio, "precio": r.peso_precio, "deuda": r.peso_deuda,
                  "pronto": r.peso_pronto, "pregunta": r.peso_pregunta},
        "n_empresas": r.n_empresas, "reparto": r.reparto, "max_por_sector": r.max_por_sector,
        "creada": r.creada,
    }


# --- Creacion compartida de estrategias y recetas -------------------------------------------------

CAMPOS_ESTRATEGIA = """
    id, nombre, forma, dibujo, color1, color2, iniciales, visibilidad, declara_posiciones,
    destacable, estado, cada_dia_1, oculta, receta_id, opta_premio, creada, actualizada
"""


def crear_estrategia_bd(
    db: Session,
    nombre: str,
    forma: str,
    dibujo: str,
    color1: str,
    color2: str,
    iniciales: str | None,
):  # noqa: ANN201
    """Valida nombre y moderacion, e inserta una estrategia nueva (borrador y privada)."""
    nombre_limpio = nombres.validar_nombre(nombre)
    moderacion.evaluar_lista(nombre_limpio)
    try:
        with db.begin_nested():
            return db.execute(text(f"""
                insert into liga.estrategias (nombre, forma, dibujo, color1, color2, iniciales)
                values (:nombre, :forma, :dibujo, :color1, :color2, :iniciales)
                returning {CAMPOS_ESTRATEGIA}
            """), {
                "nombre": nombre_limpio, "forma": forma, "dibujo": dibujo,
                "color1": color1, "color2": color2, "iniciales": iniciales,
            }).one()
    except DBAPIError as e:
        raise mapear_error(e) from e


def crear_receta_bd(
    db: Session,
    estrategia_id: uuid.UUID,
    idea: str | None,
    reglas: list[dict],
    excluidas: list[str],
    pregunta: str | None,
    pesos: dict[str, int],
    n_empresas: int,
    reparto: str,
    max_por_sector: int,
    *,
    validada: RecetaMotor | None = None,
) -> RecetaModelo:
    """Valida la receta con el motor, modera la pregunta y guarda la nueva version inmutable."""
    pregunta_limpia = (pregunta or "").strip() or None
    receta_valida = validada or validar_entrada(
        idea, reglas, excluidas, pregunta_limpia, pesos, n_empresas, reparto, max_por_sector,
    )
    if pregunta_limpia:
        moderacion.evaluar_lista(pregunta_limpia)
    # RETURNING trae lo del servidor de una vez: sin releer la fila recien creada.
    try:
        with db.begin_nested():
            nueva = db.execute(insert(RecetaModelo).values(
                estrategia_id=estrategia_id, idea=idea, reglas=receta_valida.reglas,
                excluidas=list(receta_valida.excluidas),
                catalogo_version=receta_valida.catalogo_version, pregunta=pregunta_limpia,
                peso_negocio=receta_valida.pesos["negocio"],
                peso_precio=receta_valida.pesos["precio"], peso_deuda=receta_valida.pesos["deuda"],
                peso_pronto=receta_valida.pesos["pronto"],
                peso_pregunta=receta_valida.pesos["pregunta"], n_empresas=receta_valida.n_empresas,
                reparto=receta_valida.reparto, max_por_sector=receta_valida.max_por_sector,
            ).returning(RecetaModelo)).scalar_one()
            db.execute(
                text("update liga.estrategias set receta_id = :r where id = :e"),
                {"r": nueva.id, "e": estrategia_id},
            )
    except DBAPIError as e:
        raise mapear_error(e) from e
    return nueva


def crear_borrador_con_receta_bd(
    db: Session,
    *,
    nombre: str,
    forma: str,
    dibujo: str,
    color1: str,
    color2: str,
    iniciales: str | None,
    idea: str | None,
    reglas: list[dict],
    excluidas: list[str],
    pregunta: str | None,
    pesos: dict[str, int],
    n_empresas: int,
    reparto: str,
    max_por_sector: int,
):  # noqa: ANN201
    """Crea una estrategia borrador privada y su primera receta en una sola transaccion."""
    nombre_limpio = nombres.validar_nombre(nombre)
    moderacion.evaluar_lista(nombre_limpio)
    pregunta_limpia = (pregunta or "").strip() or None
    validada = validar_entrada(
        idea, reglas, excluidas, pregunta_limpia, pesos, n_empresas, reparto, max_por_sector,
    )
    if pregunta_limpia:
        moderacion.evaluar_lista(pregunta_limpia)
    with db.begin_nested():
        fila = crear_estrategia_bd(
            db, nombre_limpio, forma, dibujo, color1, color2, iniciales,
        )
        receta = crear_receta_bd(
            db, fila.id, idea, reglas, excluidas, pregunta_limpia, pesos,
            n_empresas, reparto, max_por_sector, validada=validada,
        )
    return fila, receta


# --- Exclusiones («Quitar»): las recetas no se editan, se versionan -------------------------------


def nueva_version_excluidas(db: Session, estrategia_id: uuid.UUID, ticker: str,
                            quitar: bool) -> RecetaModelo:
    """La receta vigente, igual salvo por un ticker más o menos en `excluidas`. Si el ticker ya
    estaba (o ya no estaba), no hace falta versión nueva: se devuelve la vigente tal cual."""
    # Estrategia y receta en una sola lectura; el RETURNING evita releer la creada.
    fila = db.execute(text("""
        select e.receta_id as receta_id, r.id as id, r.idea, r.reglas,
               r.excluidas, r.catalogo_version, r.pregunta, r.peso_negocio, r.peso_precio,
               r.peso_deuda, r.peso_pronto, r.peso_pregunta, r.n_empresas, r.reparto,
               r.max_por_sector, r.creada
        from liga.estrategias e
        left join liga.recetas r on r.id = e.receta_id
        where e.id = :e
    """), {"e": estrategia_id}).one_or_none()
    if fila is None:
        raise HTTPException(404, "No existe esa estrategia.")
    if fila.receta_id is None:
        raise HTTPException(409, "Todavía no has guardado ninguna receta.")
    if fila.id is None:
        raise HTTPException(404, "No existe esa receta.")
    excluidas = set(fila.excluidas or [])
    si_esta = ticker in excluidas
    if quitar == (not si_esta):
        return RecetaModelo(
            id=fila.id, estrategia_id=estrategia_id, idea=fila.idea, reglas=fila.reglas,
            excluidas=list(fila.excluidas or []), catalogo_version=fila.catalogo_version,
            pregunta=fila.pregunta, peso_negocio=fila.peso_negocio,
            peso_precio=fila.peso_precio, peso_deuda=fila.peso_deuda,
            peso_pronto=fila.peso_pronto, peso_pregunta=fila.peso_pregunta,
            n_empresas=fila.n_empresas, reparto=fila.reparto,
            max_por_sector=fila.max_por_sector, creada=fila.creada)
    if not quitar and len(excluidas) >= MAX_EXCLUIDAS:
        raise HTTPException(422, translate('liga_excluded_limit', count=MAX_EXCLUIDAS))
    excluidas.discard(ticker) if quitar else excluidas.add(ticker)
    nueva = db.execute(insert(RecetaModelo).values(
        estrategia_id=estrategia_id, idea=fila.idea, reglas=fila.reglas,
        excluidas=sorted(excluidas), catalogo_version=fila.catalogo_version,
        pregunta=fila.pregunta, peso_negocio=fila.peso_negocio, peso_precio=fila.peso_precio,
        peso_deuda=fila.peso_deuda, peso_pronto=fila.peso_pronto,
        peso_pregunta=fila.peso_pregunta, n_empresas=fila.n_empresas, reparto=fila.reparto,
        max_por_sector=fila.max_por_sector).returning(RecetaModelo)).scalar_one()
    db.execute(text("update liga.estrategias set receta_id = :r where id = :e"),
              {"r": nueva.id, "e": estrategia_id})
    return nueva


# --- Lo que RLS le veta a `authenticated`: foto, notas y caché de la pregunta ---------------------


@dataclass(frozen=True)
class Contexto:
    """La foto y las notas de una jornada, ya en la forma del motor (plan §8)."""

    foto_id: int
    scan_run_id: int
    plan_b: bool
    empresas: tuple[EmpresaFoto, ...]
    notas: dict[str, NotasJev]


def _sin_foto(e: ErrorProceso) -> HTTPException:
    # El texto del proceso es para el admin («lánzala desde Alpha»); el usuario solo ve el estado.
    return HTTPException(
        e.codigo,
        "Todavía no hay datos de este mes para probar tu estrategia. Se cargan con el escaneo "
        "mensual, la tarde del último día de bolsa.")


# Lo pesado de una foto (universo y notas), en memoria del proceso. Dos entradas: la foto
# actual y una anterior, que `foto_y_notas_de` usa al recalcular pruebas pasadas.
_CACHE_CTX_MAX = 2
_cache_ctx_lock = threading.Lock()
_cache_ctx_cond = threading.Condition(_cache_ctx_lock)
_cargando_ctx: set[tuple[int, int]] = set()
_cache_ctx: OrderedDict[
    tuple[int, int], tuple[tuple[EmpresaFoto, ...], dict[str, NotasJev]]] = OrderedDict()
# La jornada de referencia se consulta cada 30 s como mucho: en caliente la previa no abre sesión
# del sistema solo para saber qué foto toca (se olvida al cerrar jornada o al llegar foto nueva).
_CACHE_REF_TTL = 30.0
_cache_ref: tuple[float, tuple[int, int] | None] | None = None


def olvidar_jornada_referencia() -> None:
    """Olvida la jornada de referencia cacheada: la próxima petición la vuelve a leer."""
    global _cache_ref
    with _cache_ctx_lock:
        _cache_ref = None


def _sembrar_referencia_cache(foto_id: int, scan_run_id: int) -> None:
    global _cache_ref
    with _cache_ctx_lock:
        _cache_ref = (time.monotonic() + _CACHE_REF_TTL, (foto_id, scan_run_id))


def _referencia_cacheada() -> tuple[tuple[int, int] | None, bool]:
    with _cache_ctx_lock:
        if _cache_ref is not None and time.monotonic() < _cache_ref[0]:
            return _cache_ref[1], True
    return None, False


def _guardar_referencia(referencia: tuple[int, int] | None) -> None:
    global _cache_ref
    with _cache_ctx_lock:
        _cache_ref = (time.monotonic() + _CACHE_REF_TTL, referencia)


def _guardar_empresas_y_notas(foto_id: int, scan_run_id: int,
                              empresas: tuple[EmpresaFoto, ...],
                              notas: dict[str, NotasJev]) -> None:
    with _cache_ctx_lock:
        _cache_ctx[(foto_id, scan_run_id)] = (empresas, notas)
        _cache_ctx.move_to_end((foto_id, scan_run_id))
        while len(_cache_ctx) > _CACHE_CTX_MAX:
            _cache_ctx.popitem(last=False)


def _empresas_y_notas(db: Session, foto_id: int,
                      scan_run_id: int) -> tuple[tuple[EmpresaFoto, ...], dict[str, NotasJev]]:
    clave = (foto_id, scan_run_id)
    with _cache_ctx_cond:
        en_cache = _cache_ctx.get(clave)
        if en_cache is not None:
            _cache_ctx.move_to_end(clave)
            return en_cache
        # Dos peticiones frías a la vez comparten una sola carga: la segunda espera aquí.
        while clave in _cargando_ctx:
            _cache_ctx_cond.wait()
            en_cache = _cache_ctx.get(clave)
            if en_cache is not None:
                _cache_ctx.move_to_end(clave)
                return en_cache
        _cargando_ctx.add(clave)
    try:
        empresas = tuple(procesos_datos.cargar_empresas(db, foto_id))
        notas = procesos_datos.cargar_notas(db, scan_run_id)
    except BaseException:
        with _cache_ctx_cond:
            _cargando_ctx.discard(clave)
            _cache_ctx_cond.notify_all()
        raise
    _guardar_empresas_y_notas(foto_id, scan_run_id, empresas, notas)
    with _cache_ctx_cond:
        _cargando_ctx.discard(clave)
        _cache_ctx_cond.notify_all()
    return empresas, notas


def _contexto_desde(db: Session, foto_id: int | None) -> Contexto:
    try:
        foto = _foto(db, foto_id)
        try:
            scan_run_id, avisos = _escaneo(db, foto, None)
        except ErrorProceso:
            # Aún no hay escaneo de decisión con notas (el primero del mes llega el día 1): para
            # probar vale el último con notas de Jev. La jornada oficial no pasa por aquí.
            alternativo = escaneo_para_probar(db)
            if alternativo is None:
                raise
            scan_run_id, avisos = alternativo[0], [f"Notas del escaneo del {alternativo[1]}."]
    except ErrorProceso as e:
        raise _sin_foto(e) from e
    empresas, notas = _empresas_y_notas(db, foto.id, scan_run_id)
    return Contexto(foto.id, scan_run_id, bool(avisos), empresas, notas)


def foto_y_notas_actuales() -> Contexto:
    """La última foto completa y las notas de su escaneo de decisión (o el plan B, plan §8)."""
    db = fabrica_sistema()
    try:
        return _contexto_desde(db, None)
    finally:
        db.close()


def foto_y_notas_de(foto_id: int) -> Contexto:
    """Para recomputar una prueba pasada: la misma foto, con el mejor escaneo de hoy para ella."""
    db = fabrica_sistema()
    try:
        return _contexto_desde(db, foto_id)
    finally:
        db.close()


def foto_y_notas_jornada(foto_id: int, scan_run_id: int) -> Contexto:
    """Lee exclusivamente la foto y las notas que se designaron para la jornada."""
    db = fabrica_sistema()
    try:
        empresas, notas = _empresas_y_notas(db, foto_id, scan_run_id)
        return Contexto(foto_id, scan_run_id, False, empresas, notas)
    finally:
        db.close()


def dia_de_foto(foto_id: int) -> date:
    """El día de bolsa de la foto, para decir de cuándo son los datos."""
    db = fabrica_sistema()
    try:
        return _foto(db, foto_id).fin.astimezone(TZ_BOLSA).date()
    finally:
        db.close()


def _referencia_en_sesion(db: Session) -> tuple[int, int] | None:
    fila = db.execute(text("""
        select foto_id, scan_run_id from liga.jornadas
        where estado in ('programada', 'formada', 'cerrada')
          and foto_id is not null and scan_run_id is not null
        order by dia_base desc, id desc
        limit 1
    """)).one_or_none()
    return (fila.foto_id, fila.scan_run_id) if fila is not None else None


def jornada_de_referencia() -> tuple[int, int] | None:
    """La imagen designada es común a todas las estrategias, incluso sin inscripciones."""
    referencia, encontrada = _referencia_cacheada()
    if encontrada:
        return referencia
    db = fabrica_sistema()
    try:
        referencia = _referencia_en_sesion(db)
    finally:
        db.close()
    _guardar_referencia(referencia)
    return referencia


def contexto_de_referencia() -> Contexto:
    """Mantiene la imagen global de la jornada mientras la receta del editor cambia."""
    referencia, encontrada = _referencia_cacheada()
    if encontrada and referencia is not None:
        with _cache_ctx_lock:
            en_cache = _cache_ctx.get(referencia)
            if en_cache is not None:
                _cache_ctx.move_to_end(referencia)
        if en_cache is not None:
            # Camino caliente sin sesión: solo el refresco de catálogo si toca (cada 60 s).
            catalogo_bd.refrescar()
            return Contexto(referencia[0], referencia[1], False, en_cache[0], en_cache[1])
    # Sin referencia en memoria: se lee (y se cachea 30 s) y la carga pesada va en una sesión.
    catalogo_bd.refrescar()
    if not encontrada:
        referencia = jornada_de_referencia()
    if referencia is not None:
        with _cache_ctx_lock:
            en_cache = _cache_ctx.get(referencia)
            if en_cache is not None:
                _cache_ctx.move_to_end(referencia)
        if en_cache is not None:
            return Contexto(referencia[0], referencia[1], False, en_cache[0], en_cache[1])
        db = fabrica_sistema()
        try:
            empresas, notas = _empresas_y_notas(db, referencia[0], referencia[1])
        finally:
            db.close()
        return Contexto(referencia[0], referencia[1], False, empresas, notas)
    return foto_y_notas_actuales()


def precargar_contexto_referencia() -> None:
    """Calienta foto y notas en segundo plano (arranque o foto nueva): nunca bloquea ni tumba."""
    def _calentar() -> None:
        try:
            contexto_de_referencia()
        except Exception:  # noqa: BLE001
            logging.getLogger(__name__).warning("No se pudo precargar el contexto de la liga")

    threading.Thread(target=_calentar, daemon=True, name="liga-precarga-contexto").start()


def evidencia_formacion_ficha(usuario_id: str, estrategia_id: str,
                              posiciones_precargadas: dict | None = None,
                              forms_precargadas: list | None = None,
                              recetas_precargadas: dict | None = None) -> dict | None:
    """Autoriza leer la foto exacta de formación, sin suplir lo ausente con datos actuales.
    `posiciones_precargadas` trae las ya leídas por la ficha (inscripcion_id a ticker/peso):
    solo se consultan las que falten en ese mapa, con la misma lectura de antes."""
    db = fabrica_sistema()
    try:
        forms = forms_precargadas
        if forms is None:
            forms = db.execute(text("""
            select i.id as inscripcion_id, i.jornada_id, i.receta_id, i.n_pasan, i.estado,
                   j.numero, t.n_jornadas as jornada_total,
                   j.dia_base, j.dia_fin, j.estado as estado_jornada,
                   j.foto_id, j.scan_run_id, e.receta_id as receta_vigente_id
            from liga.inscripciones i
            join liga.jornadas j on j.id = i.jornada_id
            join liga.temporadas t on t.id = j.temporada_id
            join liga.estrategias e on e.id = i.estrategia_id
            where e.id = cast(:e as uuid) and e.tipo = 'usuario'
              and i.estado in ('formada', 'cerrada')
              and j.estado in ('formada', 'cerrada')
              and (e.dueno_id = cast(:u as uuid) or (
                e.visibilidad = 'publicada' and not e.oculta
              ))
            order by j.dia_base desc, j.id desc, i.id desc
            limit 2
        """), {"e": estrategia_id, "u": usuario_id}).mappings().all()
        if not forms:
            return None
        actual = forms[0]
        anterior = forms[1] if len(forms) > 1 else None
        if (posiciones_precargadas is not None
                and actual["inscripcion_id"] in posiciones_precargadas):
            posiciones_actuales = [dict(p) for p in
                                   posiciones_precargadas[actual["inscripcion_id"]]]
        else:
            posiciones_actuales = [dict(r) for r in db.execute(text(
                "select ticker, peso from liga.posiciones where inscripcion_id = :i"
                " order by ticker"),
                {"i": actual["inscripcion_id"]}).mappings().all()]
        if anterior is None:
            anteriores_tickers = []
        elif (posiciones_precargadas is not None
                and anterior["inscripcion_id"] in posiciones_precargadas):
            anteriores_tickers = [p["ticker"] for p in
                                  posiciones_precargadas[anterior["inscripcion_id"]]]
        else:
            anteriores_tickers = list(db.execute(text(
                "select ticker from liga.posiciones where inscripcion_id = :i order by ticker"),
                {"i": anterior["inscripcion_id"]}).scalars())
        actual_tickers = [p["ticker"] for p in posiciones_actuales]
        tickers_foto = sorted(set(actual_tickers) | set(anteriores_tickers))
        foto_disponible = bool(actual["foto_id"] is not None and db.execute(text(
            "select exists (select 1 from public.foto where id = :f and estado = 'completa')"),
            {"f": actual["foto_id"]}).scalar())
        empresas = ({e.ticker: e for e in procesos_datos.cargar_empresas(
            db, actual["foto_id"], tickers_foto)} if foto_disponible else {})
        def _receta_de(receta_id):  # noqa: ANN001, ANN202
            if recetas_precargadas is not None and receta_id in recetas_precargadas:
                return recetas_precargadas[receta_id]
            return db.get(RecetaModelo, receta_id)

        receta = _receta_de(actual["receta_id"])
        receta_anterior = (_receta_de(anterior["receta_id"])
                           if anterior is not None else None)
        return {
            "actual": dict(actual), "anterior": dict(anterior) if anterior is not None else None,
            "tickers_actuales": actual_tickers, "tickers_anteriores": anteriores_tickers,
            "posiciones_actuales": posiciones_actuales,
            "foto_disponible": foto_disponible, "empresas": empresas,
            "receta": receta, "receta_anterior": receta_anterior,
        }
    finally:
        db.close()


def notas_de_empresa(scan_run_id: int, ticker: str) -> NotasJev | None:
    """Las 4 notas de una empresa en el escaneo de una jornada; `scan_audit` está vetada a
    `authenticated`, así que solo se lee como sistema."""
    db = fabrica_sistema()
    try:
        fila = db.execute(text("""
            select jev_fundamentals, jev_valuation, jev_financing, jev_catalyst
            from scan_audit
            where scan_run_id = :s and ticker = :t and jev_fundamentals is not null
            order by id desc limit 1
        """), {"s": scan_run_id, "t": ticker}).one_or_none()
        return NotasJev.desde_bd(*fila) if fila is not None else None
    finally:
        db.close()


def respuestas_sistema(pregunta: str | None, foto_id: int) -> dict[str, Respuesta]:
    """Solo de la caché (`liga.respuestas_ia`, vetada a `authenticated`): aquí no se llama a IA."""
    if not pregunta:
        return {}
    db = fabrica_sistema()
    try:
        return procesos_datos.cargar_respuestas(db, pregunta, foto_id)
    finally:
        db.close()


def candidatas_pregunta_de(ctx: Contexto, receta: RecetaModelo) -> list[str]:
    """Las candidatas a las que se pregunta de verdad (todas las que pasan las reglas): el motor
    ya define ese conjunto, solo hace falta traducir la receta guardada a la del motor."""
    return candidatas_pregunta(list(ctx.empresas), procesos_datos.receta_motor(receta), ctx.notas)


def pregunta_gratis(usuario_id: str, estrategia_id: uuid.UUID | None) -> bool:
    """Sin Pro, la pregunta de la estrategia que juega es gratis; las demás pagan con créditos."""
    if estrategia_id is None:
        return False
    db = fabrica_sistema()
    try:
        pro = db.execute(text("select liga.tiene_pro(cast(:u as uuid))"),
                         {"u": usuario_id}).scalar_one()
        en_juego = db.execute(text("""
            select 1 from liga.estrategias
            where id = cast(:e as uuid) and dueno_id = cast(:u as uuid)
              and estado in ('apuntada', 'jugando')
        """), {"e": str(estrategia_id), "u": usuario_id}).first()
        return not pro and en_juego is not None
    finally:
        db.close()


# Cuántas estrategias de usuario están apuntadas a la próxima jornada, para la portada pública. Es
# solo un número (nada de quién ni cuáles) y se guarda 30 s: la portada se pide sin sesión.
_APUNTADAS_TTL = 30.0
_apuntadas_cache: dict[str, float] = {}
_apuntadas_candado = threading.Lock()


def olvidar_apuntadas() -> None:
    with _apuntadas_candado:
        _apuntadas_cache.clear()


def contar_apuntadas() -> int:
    """Estrategias de usuario en estado «apuntada» (las que `formar` meterá en la próxima
    jornada), sin contar las de cuentas suspendidas, igual que la formación."""
    with _apuntadas_candado:
        hasta, cuantas = _apuntadas_cache.get("hasta", 0.0), _apuntadas_cache.get("n", 0.0)
        if time.monotonic() < hasta:
            return int(cuantas)
        db = fabrica_sistema()
        try:
            n = db.execute(text("""
                select count(*) from liga.estrategias e
                where e.tipo = 'usuario' and e.estado = 'apuntada' and e.dueno_id is not null
                  and exists (select 1 from liga.roles_usuario r
                              where r.usuario_id = e.dueno_id and r.rol = 'usuario')
            """)).scalar_one()
        finally:
            db.close()
        _apuntadas_cache.update({"hasta": time.monotonic() + _APUNTADAS_TTL, "n": float(n)})
        return int(n)


def buscar_universo(q: str, limite: int = 20) -> list[dict]:
    """Ticker, nombre y sector de la última foto completa: nunca el resto de las métricas."""
    termino = q.strip()
    if not termino:
        return []
    db = fabrica_sistema()
    try:
        try:
            foto = _foto(db, None)
        except ErrorProceso as e:
            raise _sin_foto(e) from e
        filas = db.execute(text("""
            select ticker, name, sector from (
                select distinct on (s.ticker) s.ticker, s.name, s.sector
                from fundamentals_snapshot s
                where s.foto_id = :f and (s.ticker ilike :q or s.name ilike :q)
                order by s.ticker, s.id desc
            ) u
            order by upper(u.ticker) = upper(:t) desc, u.ticker ilike :p desc,
                     u.name ilike :p desc, u.ticker
            limit :lim
        """), {"f": foto.id, "q": f"%{termino}%", "t": termino, "p": f"{termino}%",
               "lim": limite}).all()
        refs = nombres_referencia(db, [f.ticker for f in filas])
        return [{"ticker": f.ticker,
                 "nombre": (nombre := nombre_completo(f.ticker, f.name, refs)),
                 "sector": f.sector, "corto": corto(f.ticker, nombre)} for f in filas]
    finally:
        db.close()


# Los nombres de una foto completa no cambian nunca: se cachean enteros por foto en el proceso
# (un solo proceso en produccion), se olvidan al cerrar foto o escaneo nuevos y caducan a las 6 h.
# La clave es el id de la foto vigente: otra foto en la misma corrida nunca sirve la anterior.
_NOMBRES_FOTO_TTL = 6 * 3600.0
_nombres_foto_cache: tuple[float, int, dict[str, str]] | None = None
_nombres_foto_lock = threading.Lock()


def olvidar_nombres_foto() -> None:
    global _nombres_foto_cache
    with _nombres_foto_lock:
        _nombres_foto_cache = None


def nombres_de_la_foto(tickers: list[str] | None = None) -> dict[str, str]:
    """Nombre oficial de cada empresa de la última foto completa; vacío si aún no hay ninguna."""
    if tickers is not None and not tickers:
        return {}
    global _nombres_foto_cache
    db = fabrica_sistema()
    try:
        foto = _foto(db, None)
        with _nombres_foto_lock:
            hit = _nombres_foto_cache
        if hit is not None and hit[1] == foto.id and time.monotonic() < hit[0]:
            completo = hit[2]
            return {t: completo[t] for t in tickers if t in completo} \
                if tickers is not None else dict(completo)
        filas = db.execute(text("""
            select distinct on (ticker) ticker, name from fundamentals_snapshot
            where foto_id = :f and (cast(:t as text[]) is null or ticker = any(:t))
            order by ticker, id desc
        """), {"f": foto.id, "t": None}).all()
        refs = nombres_referencia(db, [f.ticker for f in filas])
        completo = {f.ticker: nombre_completo(f.ticker, f.name, refs) or f.ticker
                    for f in filas}
    except ErrorProceso:
        return {}
    finally:
        db.close()
    with _nombres_foto_lock:
        _nombres_foto_cache = (time.monotonic() + _NOMBRES_FOTO_TTL, foto.id, completo)
    return {t: completo[t] for t in tickers if t in completo} if tickers is not None \
        else dict(completo)


# --- Escrituras que la BD reserva al sistema (plan §7.2 y §11) ------------------------------------


def crear_prueba_sistema(usuario_id: str, receta_id: int, foto_id: int,
                         n_evaluadas: int, scan_run_id: int | None = None) -> uuid.UUID:
    """`liga.pruebas` no tiene INSERT para `authenticated`: lo escribe el backend como sistema."""
    db = fabrica_sistema()
    try:
        fila = db.execute(text("""
            insert into liga.pruebas (usuario_id, receta_id, foto_id, scan_run_id, estado,
                                      n_evaluadas, idempotencia)
            values (:u, :r, :f, :s, 'hecha', :n, :idem)
            returning id
        """), {"u": usuario_id, "r": receta_id, "f": foto_id, "n": n_evaluadas,
               "s": scan_run_id, "idem": uuid.uuid4().hex}).one()
        db.commit()
        return fila.id
    finally:
        db.close()


def resultado_prueba(prueba_id: uuid.UUID, ctx: Contexto, seleccion: Seleccion, receta) -> dict:  # noqa: ANN001
    """La cartera que saldría hoy, con el porqué de cada elegida y los recuentos de la maqueta."""
    elegidas = [
        {"ticker": el.ticker, "nombre": el.fila.empresa.nombre, "sector": el.fila.empresa.sector,
         "peso": el.peso, "porque": presentar(el.porque, current_locale.get())}
        for el in seleccion.elegidas
    ]
    sin_notas = sum(1 for f in seleccion.filas if f.fallo == SIN_NOTAS)
    sin_respuesta = sum(1 for f in seleccion.filas if f.fallo == SIN_RESPUESTA)
    return {
        "id": str(prueba_id), "foto_id": ctx.foto_id, "scan_run_id": ctx.scan_run_id,
        "plan_b": ctx.plan_b, "catalogo_version": receta.catalogo_version,
        "evaluadas": len(seleccion.filas), "pasan": len(seleccion.pasan),
        "elegidas": elegidas, "saltadas_por_sector": len(seleccion.saltadas_por_sector),
        "sin_peso": len(seleccion.sin_peso), "sin_notas": sin_notas,
        "sin_respuesta": sin_respuesta, "caja_pct": seleccion.caja_pct,
    }


# --- «Leer a fondo» / «Leer mi cartera» (F6-B): qué puede leer cada usuario -----------------------


def contexto_lectura(usuario_id: str, ticker: str) -> tuple[int, int] | None:
    """(foto_id, scan_run_id) desde donde se puede leer esta empresa para este usuario: sus
    posiciones actuales, o si no, las elegidas de su última prueba (cualquiera de sus
    estrategias). `None` si no puede leerla — el ticker no es suyo en ningún sentido."""
    db = fabrica_sistema()
    try:
        fila = db.execute(text("""
            select j.foto_id, j.scan_run_id from liga.posiciones p
            join liga.inscripciones i on i.id = p.inscripcion_id
            join liga.estrategias e on e.id = i.estrategia_id
            join liga.jornadas j on j.id = i.jornada_id
            where e.dueno_id = cast(:u as uuid) and p.ticker = :t
            order by j.numero desc limit 1
        """), {"u": usuario_id, "t": ticker}).one_or_none()
        if fila is not None:
            return fila.foto_id, fila.scan_run_id
        prueba = db.execute(text("""
            select receta_id, foto_id from liga.pruebas where usuario_id = cast(:u as uuid)
            order by creada desc limit 1
        """), {"u": usuario_id}).one_or_none()
        if prueba is None:
            return None
        receta = db.get(RecetaModelo, prueba.receta_id)
        if receta is None:
            return None
        ctx = _contexto_desde(db, prueba.foto_id)
        respuestas = procesos_datos.cargar_respuestas(db, receta.pregunta, ctx.foto_id)
    finally:
        db.close()
    seleccion = seleccionar(list(ctx.empresas), procesos_datos.receta_motor(receta), ctx.notas,
                            respuestas)
    if any(el.ticker == ticker for el in seleccion.elegidas):
        return ctx.foto_id, ctx.scan_run_id
    return None


def cartera_prueba(usuario_id: str, estrategia_id: uuid.UUID,
                   prueba_id: uuid.UUID | None = None) -> tuple[int, int, list[str]] | None:
    """Receta y foto inmutables de una prueba propia, sin recalcular la receta vigente."""
    db = fabrica_sistema()
    try:
        fila = db.execute(text("""
            select p.receta_id, p.foto_id, p.scan_run_id from liga.pruebas p
            join liga.recetas r on r.id = p.receta_id
            join liga.estrategias e on e.id = r.estrategia_id
            where e.id = :e and e.dueno_id = cast(:u as uuid)
              and p.usuario_id = cast(:u as uuid)
              and (cast(:p as uuid) is null or p.id = cast(:p as uuid))
            order by p.creada desc limit 1
        """), {"e": estrategia_id, "u": usuario_id, "p": prueba_id}).one_or_none()
        if fila is None:
            return None
        if fila.scan_run_id is None:
            raise HTTPException(409, "Repite la prueba para vincular los informes a esta cartera.")
        receta = db.get(RecetaModelo, fila.receta_id)
        empresas, notas = _empresas_y_notas(db, fila.foto_id, fila.scan_run_id)
        ctx = Contexto(fila.foto_id, fila.scan_run_id, False, empresas, notas)
        respuestas = procesos_datos.cargar_respuestas(db, receta.pregunta, ctx.foto_id)
    finally:
        db.close()
    seleccion = seleccionar(list(ctx.empresas), procesos_datos.receta_motor(receta), ctx.notas,
                            respuestas)
    return ctx.foto_id, ctx.scan_run_id, [el.ticker for el in seleccion.elegidas]


def cartera_estrategia(estrategia_id: uuid.UUID) -> tuple[int, int, list[str]] | None:
    """(foto_id, scan_run_id, tickers) de la última prueba de ESTA estrategia (para «Leer mi
    cartera», que es del dueño de una receta concreta). `None` sin receta o sin prueba todavía."""
    db = fabrica_sistema()
    try:
        fila = db.execute(text(
            "select dueno_id::text as dueno_id from liga.estrategias where id = :e"),
            {"e": estrategia_id}
        ).one_or_none()
        if fila is None:
            return None
    finally:
        db.close()
    return cartera_prueba(fila.dueno_id, estrategia_id)


# Copiar una estrategia

_LARGO_NOMBRE = 28
_SUFIJO_COPIA = " (copia)"


def nombre_copia(nombre: str) -> str:
    """El nombre de origen con el sufijo, recortado al límite de la maqueta."""
    base = nombre[: _LARGO_NOMBRE - len(_SUFIJO_COPIA)].rstrip()
    return (base + _SUFIJO_COPIA)[:_LARGO_NOMBRE]


def copiar_estrategia(db: Session, origen_id: uuid.UUID) -> RecetaModelo:
    """Estrategia y receta nuevas a nombre del que llama, a partir de una que puede ver (RLS
    decide: la suya o una publicada visible). Las de la casa no se copian nunca, y sin
    receta visible no hay qué copiar."""
    origen = db.execute(text("""
        select tipo, nombre, forma, dibujo, color1, color2, iniciales, receta_id, estado
        from liga.estrategias where id = :i
    """), {"i": origen_id}).one_or_none()
    if origen is None:
        raise HTTPException(404, "No existe esa estrategia.")
    if origen.tipo == "casa":
        raise HTTPException(403, "Las estrategias de la casa no se copian.")
    if origen.estado not in ("apuntada", "jugando"):
        raise HTTPException(409, "Solo se copian estrategias que juegan la jornada.")
    if origen.receta_id is None:
        raise HTTPException(409, "Esa estrategia todavía no tiene ninguna receta.")
    receta = db.get(RecetaModelo, origen.receta_id)
    if receta is None:
        raise HTTPException(404, "No puedes ver la receta de esa estrategia.")
    pesos = [receta.peso_negocio, receta.peso_precio, receta.peso_deuda, receta.peso_pronto]
    # Si solo pesaba la pregunta, usamos el mínimo válido como el motor.
    pesos = pesos if any(pesos) else [PASO_PESO] * 4
    nueva_estrategia = db.execute(text("""
        insert into liga.estrategias (nombre, forma, dibujo, color1, color2, iniciales)
        values (:nombre, :forma, :dibujo, :color1, :color2, :iniciales)
        returning id
    """), {"nombre": nombres.validar_nombre(nombre_copia(origen.nombre)), "forma": origen.forma,
           "dibujo": origen.dibujo,
           "color1": origen.color1, "color2": origen.color2,
           "iniciales": origen.iniciales}).one()
    nueva_receta = RecetaModelo(
        estrategia_id=nueva_estrategia.id, idea=receta.idea, reglas=receta.reglas,
        excluidas=list(receta.excluidas or []), catalogo_version=receta.catalogo_version,
        pregunta=None, peso_negocio=pesos[0],
        peso_precio=pesos[1], peso_deuda=pesos[2],
        peso_pronto=pesos[3], peso_pregunta=0,
        n_empresas=receta.n_empresas, reparto=receta.reparto,
        max_por_sector=receta.max_por_sector)
    db.add(nueva_receta)
    db.flush()
    db.execute(text("update liga.estrategias set receta_id = :r where id = :e"),
              {"r": nueva_receta.id, "e": nueva_estrategia.id})
    db.refresh(nueva_receta)
    return nueva_receta
