"""API pública de la liga (`/liga/publico`): portada, clasificación y jornadas. Todo va como anon
en Postgres, así que lo que no es público (borradores, ocultos, carteras) no sale ni por error.
Las carteras de la casa no se publican nunca (D4): aquí solo hay resultados."""

from __future__ import annotations

import logging
import threading
import time
from bisect import bisect_right
from contextvars import copy_context
from dataclasses import dataclass
from datetime import UTC, date, datetime
from datetime import time as _hora_dia
from decimal import Decimal
from types import SimpleNamespace
from typing import Any, Literal

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from pydantic import BaseModel
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.i18n import translate
from app.liga import estrategias, gestion, rutas_activos
from app.liga.actividad import ActividadOut, actividad
from app.liga.auth import Identidad, identidad_opcional
from app.liga.comparativa import (
    CLASIFICACION_CERRADA,
    RentabilidadAcumulada,
    clasificacion_viva,
    movimientos_rentabilidad,
    periodos_cerrados,
    rentabilidad_sp_temporada,
    retornos_acumulados,
    series_acumuladas,
)
from app.liga.db import db_anon, sesion_como
from app.liga.motor.calendario import HORA_APERTURA, es_dia_de_bolsa, sesiones
from app.liga.procesos import diario, premio, temporadas
from app.liga.procesos import pantallas as procesos_pantallas
from app.liga.procesos.comun import TZ_BOLSA


def ordenar_por_rentabilidad(filas: list, acumulados: dict[str, dict]) -> list:
    """Mayor rentabilidad acumulada primero y sin acumulado al final; los empates siguen el
    orden de entrada (diferencia, alta)."""
    return sorted(filas, key=lambda f: (
        f.eid not in acumulados,
        -acumulados[f.eid]["rentabilidad"] if f.eid in acumulados else Decimal(0)))


def exigir_visible() -> None:
    """Interruptor de emergencia (plan §14, `liga.visible`): apagado, lo público responde 503 con
    un mensaje tranquilo. El admin no pasa por aquí (entra por `/liga/entrar`, sin esta puerta)."""
    if not gestion.liga_visible():
        raise HTTPException(503, "La liga está en mantenimiento. Vuelve en un rato.")


router = APIRouter(prefix="/publico", dependencies=[Depends(exigir_visible)])
router.include_router(rutas_activos.router)


class EscudoOut(BaseModel):
    forma: str
    dibujo: str
    color1: str
    color2: str
    iniciales: str | None


class EquipoOut(BaseModel):
    id: str | None
    nombre: str
    escudo: EscudoOut
    casa: Literal["alpha", "omega", "lambda"] | None
    autor: str | None          # alias; None en la casa o si el perfil está oculto


class TemporadaOut(BaseModel):
    id: int
    nombre: str
    cuenta: bool
    estado: str
    n_jornadas: int
    clave: str | None = None


class JornadaOut(BaseModel):
    id: int
    temporada_id: int
    numero: int
    dia_inicio: date
    dia_fin: date
    cierre_inscripcion: datetime
    estado: str
    sp_rentabilidad: Decimal | None


class FilaClasificacion(BaseModel):
    posicion: int
    equipo: EquipoOut
    jornadas: int
    dif_sp: Decimal
    acumulado: RentabilidadAcumulada | None = None
    movimiento: int | None = None
    provisional: bool = False
    serie: list[Decimal] = []    # rentabilidad acumulada al cierre de cada periodo, desde 0


class Clasificacion(BaseModel):
    temporada: TemporadaOut
    total: int
    filas: list[FilaClasificacion]
    # True solo si se pidió `propias=true` y había sesión válida: `mias` puede ir vacío si tus
    # filas caen dentro de esta página, y la web necesita saber si se honró la petición.
    propias: bool = False
    # Las del `alias` pedido que quedan fuera de esta página, con su posición real: quien juega
    # se ve aunque esté más abajo de la fila 50. Todo esto ya es público.
    mias: list[FilaClasificacion] = []
    jornada_provisional: int | None = None
    sp_temporada: Decimal | None = None   # S&P de la temporada, con la jornada en juego si la hay


class FilaJornada(BaseModel):
    equipo: EquipoOut
    rentabilidad: Decimal | None   # solo con la jornada cerrada
    dif_sp: Decimal | None
    serie: list[Decimal] = []      # rentabilidad en cada sesión de la jornada en juego, desde 0


class JornadaDetalle(BaseModel):
    jornada: JornadaOut
    total: int                       # inscritas en la jornada; `filas` trae las mejores
    filas: list[FilaJornada]
    # Jornada en juego: las cifras son las del último cierre guardado (`hasta`), no las oficiales.
    provisional: bool = False
    hasta: date | None = None
    actualizado: datetime | None = None
    en_vivo: bool = False
    precios_pendientes: int = 0


# La portada y la jornada se piden sin sesión y en cada visita: acotadas para que crecer la liga
# no las haga cada vez más pesadas.
_TOPE_FILAS_JORNADA = 200
_CACHE_PORTADA_TTL = 60.0
_CACHE_PORTADA_OBSOLETA = 300.0
_cache_portada: dict[bool, tuple[float, Portada]] = {}
_cache_portada_lock = threading.Lock()
_cache_portada_cond = threading.Condition(_cache_portada_lock)
_cache_portada_en_vuelo: set[bool] = set()
_cache_portada_version = 0
_VIVO_PENDIENTE: Any = object()


_DIA_BORRADO = date(1970, 1, 1)


def _sesion_mercado() -> tuple[date, bool]:
    """La sesión de bolsa vigente y si ahora mismo hay sesión abierta (calendario de Nueva York)."""
    ahora = datetime.now(UTC).astimezone(TZ_BOLSA)
    hoy, hora = ahora.date(), ahora.time()
    es_hoy = es_dia_de_bolsa(hoy)
    en_horario = es_hoy and HORA_APERTURA <= hora < _hora_dia(16, 0)
    i = bisect_right(sesiones(), hoy)
    if es_hoy and hora < HORA_APERTURA:
        i -= 1
    return (sesiones()[i - 1] if i > 0 else hoy), en_horario


def _dia_sesion() -> date:
    return _sesion_mercado()[0]


# Fuera de horario la copia vale hasta invalidar, pero con un tope prudente de una semana.
_VIGENCIA_FUERA_TOPE = 7 * 86400.0


def _estado_vigencia(edad: float, dia_entrada: date, dia_actual: date, en_horario: bool,
                     ttl: float, obsoleta: float) -> str:
    """fresca, obsoleta (se sirve recalculando detrás) o caducada (hay que esperar al cálculo).
    Fuera de horario los datos solo cambian al invalidar: la copia vale hasta la sesión siguiente.
    Una cifra de otra sesión nunca se sirve como actual con la bolsa abierta."""
    if dia_entrada != dia_actual:
        return "caducada" if en_horario else "obsoleta"
    if edad < ttl:
        return "fresca"
    if not en_horario:
        return "fresca" if edad < _VIGENCIA_FUERA_TOPE else "obsoleta"
    return "obsoleta" if edad < obsoleta else "caducada"


def _esperar_sin_conexion(cond: threading.Condition, db: Session, timeout: float = 30) -> None:
    """Espera al cálculo sin retener la conexión: el pool es pequeño y quien calcula necesita una.
    La sesión queda soltada: quien despierte y tenga que calcular abre una sesión fresca,
    porque dentro del `with db.begin()` de la sesión ya no se pueden emitir comandos."""
    try:
        db.rollback()
    except Exception:  # noqa: BLE001
        pass
    cond.wait(timeout=timeout)


def olvidar_portada() -> None:
    """Vacía la caché de portada y descarta lo que se esté calculando ahora mismo."""
    global _cache_portada_version
    with _cache_portada_cond:
        _cache_portada.clear()
        _cache_portada_version += 1
        _cache_portada_cond.notify_all()


def _expirar_portada() -> None:
    """Marca la copia como de otra sesión sin borrarla: se sirve una vez mientras se recalcula."""
    global _cache_portada_version
    with _cache_portada_cond:
        viejo = time.monotonic() - _CACHE_PORTADA_TTL - 1
        for clave, (_ts, valor, *_resto) in list(_cache_portada.items()):
            _cache_portada[clave] = (viejo, valor, _DIA_BORRADO)
        _cache_portada_version += 1
        _cache_portada_cond.notify_all()


def _guardar_portada(con_id: bool, valor: Portada, version: int) -> None:
    with _cache_portada_cond:
        if version == _cache_portada_version:
            _cache_portada[con_id] = (time.monotonic(), valor.model_copy(deep=True), _dia_sesion())
        _cache_portada_en_vuelo.discard(con_id)
        _cache_portada_cond.notify_all()


def _recalcular_portada(con_id: bool, ident, version: int) -> None:  # noqa: ANN001
    try:
        with sesion_como(ident) as db:
            datos = _calcular_portada(db, con_id)
    except Exception:
        logging.getLogger(__name__).exception("No se pudo recalcular la portada en segundo plano")
        with _cache_portada_cond:
            _cache_portada_en_vuelo.discard(con_id)
            _cache_portada_cond.notify_all()
        return
    _guardar_portada(con_id, datos, version)
_TOPE_VIVA = 5000     # la tabla viva ordena en memoria: se leen todas las visibles, no solo 200


class Portada(BaseModel):
    temporada: TemporadaOut | None
    temporada_proxima: TemporadaOut | None = None   # la de `proxima`, si es otra que la visible
    proxima: JornadaOut | None       # la siguiente por empezar (inscripción abierta o cerrada)
    en_juego: JornadaOut | None
    ultima_cerrada: JornadaDetalle | None
    jornada_en_juego: JornadaDetalle | None = None   # detalle de `en_juego`, sin segunda llamada
    registro_abierto: bool           # interruptor de emergencia (plan §14, `liga.registro.abierto`)
    apuntadas: int = 0               # estrategias de usuario apuntadas a la próxima jornada
    inscritas_en_juego: int = 0      # estrategias que juegan la jornada en curso, casa incluida


class TemporadaPremioOut(BaseModel):
    id: int
    nombre: str
    clave: str | None = None
    n_jornadas: int = 0
    n_meses: int = 0


class PremioOut(BaseModel):
    """El premio anual a la vista de todos, sin nombres; `visible` falso: nada que enseñar."""

    visible: bool
    temporada: TemporadaPremioOut | None = None
    calculado: bool = False          # la temporada ya cerró y el reparto está hecho
    cuentas: int = 0                 # las que optan (con la temporada cerrada: las elegibles)
    escalon: int = 0                 # 0: sin activar; 1: reducido; 2: completo
    umbral_basico: int | None = None
    umbral_completo: int | None = None
    importes: dict[str, list[int]] = {}


_EQUIPO = """
    e.id::text as eid, e.nombre, e.forma, e.dibujo, e.color1, e.color2, e.iniciales,
    e.casa_clave, p.alias
"""
_JOIN_EQUIPO = """
    join liga.estrategias e on e.id = {col}
    left join liga.perfiles p on p.id = e.dueno_id
"""


def _equipo(f, con_id: bool) -> EquipoOut:  # noqa: ANN001
    # El UUID permite abrir y copiar estrategias: solo se muestra con sesión.
    return EquipoOut(
        id=f.eid if con_id else None, nombre=f.nombre, casa=f.casa_clave, autor=f.alias,
        escudo=EscudoOut(forma=f.forma, dibujo=f.dibujo, color1=f.color1, color2=f.color2,
                         iniciales=f.iniciales))


def _fila(posicion: int, f, con_id: bool, acumulado: dict | None = None,
          movimiento: int | None = None,
          provisional: bool = False,
          serie: list[Decimal] | None = None) -> FilaClasificacion:  # noqa: ANN001
    return FilaClasificacion(
        posicion=posicion, equipo=_equipo(f, con_id), jornadas=f.jornadas,
        dif_sp=f.dif_sp,
        acumulado=RentabilidadAcumulada.model_validate(acumulado) if acumulado else None,
        movimiento=movimiento, provisional=provisional, serie=serie or [])


# La temporada activa no cambia entre jornada y jornada: copia de proceso de 30 s, olvidada
# en cada `olvidar_todo` (cerrar y formar ya avisan), para no repetir su lectura en cada visita.
_CACHE_TEMPORADA_ACTIVA_TTL = 30.0
_cache_temporada_activa: tuple[float, TemporadaOut | None] | None = None
_cache_temporada_activa_lock = threading.Lock()


def _como_dia(valor) -> date | None:  # noqa: ANN001, ANN202
    if isinstance(valor, datetime):
        return valor.date()
    if isinstance(valor, date):
        return valor
    if isinstance(valor, str):
        try:
            return date.fromisoformat(valor[:10])
        except ValueError:
            return None
    return None


def _jornada_empezada(dia_inicio, ahora_ny: datetime) -> bool:  # noqa: ANN001
    """El mismo criterio que `jornadaEmpezada` en web y móvil: 9:30 de Nueva York de su inicio."""
    dia = _como_dia(dia_inicio)
    if dia is None:
        return False
    hoy = ahora_ny.date()
    return hoy > dia if hoy != dia else ahora_ny.time() >= HORA_APERTURA


def _temporada(db: Session, temporada_id: int | None,
               ahora: datetime | None = None) -> TemporadaOut | None:
    """La pedida; si no, la visible: la formada ya empezada y, hasta que empieza, la última cerrada.
    En una misma sesión se lee una sola vez por id: una pantalla la pide en varias partes."""
    global _cache_temporada_activa
    info = db.info if isinstance(getattr(db, "info", None), dict) else None
    cache = info.setdefault("_temporada_cache", {}) if info is not None else None
    if cache is not None and temporada_id in cache:
        return cache[temporada_id]
    if temporada_id is None and isinstance(db, Session):
        with _cache_temporada_activa_lock:
            hit = _cache_temporada_activa
        if hit is not None and time.monotonic() < hit[0]:
            if cache is not None:
                cache[None] = hit[1]
            return hit[1]
    if temporada_id:
        f = db.execute(text("""
            select id, nombre, cuenta, estado, n_jornadas from liga.temporadas where id = :t
        """), {"t": temporada_id}).one_or_none()
        salida = (TemporadaOut(**f._mapping, clave=temporadas.CLAVES_TEMPORADA.get(f.nombre))
                  if f is not None else None)
        if cache is not None:
            cache[temporada_id] = salida
        return salida
    ahora_ny = (ahora.astimezone(TZ_BOLSA) if ahora and ahora.tzinfo
                else (ahora.replace(tzinfo=TZ_BOLSA) if ahora
                      else datetime.now(UTC).astimezone(TZ_BOLSA)))
    mono = time.monotonic()
    filas = db.execute(text("""
        select id, nombre, cuenta, estado, n_jornadas,
               (select temporada_id from liga.jornadas where estado = 'cerrada'
                order by dia_fin desc limit 1) as ultima_tid,
               (select temporada_id from liga.jornadas where estado = 'formada'
                order by dia_inicio desc limit 1) as formada_tid,
               (select dia_inicio from liga.jornadas where estado = 'formada'
                order by dia_inicio desc limit 1) as formada_inicio,
               (select temporada_id from liga.jornadas where estado = 'programada'
                order by dia_inicio asc limit 1) as proxima_tid,
               (select dia_inicio from liga.jornadas where estado = 'programada'
                order by dia_inicio asc limit 1) as proxima_inicio
        from liga.temporadas
    """)).all()
    salida = None
    expira = mono + _CACHE_TEMPORADA_ACTIVA_TTL
    if filas:
        por_id = {f._mapping["id"]: f for f in filas}
        extras = filas[0]._mapping
        ultima_tid = extras.get("ultima_tid")
        formada_tid = extras.get("formada_tid")
        formada_dia = _como_dia(extras.get("formada_inicio"))
        proxima_tid = extras.get("proxima_tid")
        pendiente: date | None = None
        if formada_tid is not None and _jornada_empezada(formada_dia, ahora_ny):
            elegido = formada_tid
        elif ultima_tid is not None:
            elegido = ultima_tid
            if formada_tid is not None:
                pendiente = formada_dia
            elif proxima_tid is not None and proxima_tid != elegido:
                pendiente = _como_dia(extras.get("proxima_inicio"))
        elif formada_tid is not None:
            elegido, pendiente = formada_tid, formada_dia
        else:
            orden = {"en_juego": 0, "programada": 1}
            elegido = sorted(filas, key=lambda f: (
                orden.get(f._mapping["estado"], 2),
                -f._mapping["id"] if f._mapping["estado"] == "cerrada" else f._mapping["id"],
            ))[0]._mapping["id"]
            pendiente = _como_dia(extras.get("proxima_inicio"))
        fila = por_id.get(elegido)
        if fila is not None:
            m = fila._mapping
            salida = TemporadaOut(id=m["id"], nombre=m["nombre"], cuenta=m["cuenta"],
                                  estado=m["estado"], n_jornadas=m["n_jornadas"],
                                  clave=temporadas.CLAVES_TEMPORADA.get(m["nombre"]))
        if pendiente is not None:
            # La copia de proceso no puede tapar el arranque: caduca al empezar la jornada.
            espera = (datetime.combine(pendiente, HORA_APERTURA, tzinfo=TZ_BOLSA)
                      - ahora_ny).total_seconds()
            if espera < _CACHE_TEMPORADA_ACTIVA_TTL:
                expira = mono + max(espera, 0.0)
    if cache is not None:
        cache[None] = salida
    if isinstance(db, Session):
        with _cache_temporada_activa_lock:
            _cache_temporada_activa = (expira, salida)
    return salida


def _jornada(db: Session, where: str, params: dict, orden: str) -> JornadaOut | None:
    f = db.execute(text(f"""
        select id, temporada_id, numero, dia_inicio, dia_fin, cierre_inscripcion, estado,
               sp_rentabilidad
        from liga.jornadas where {where} order by {orden} limit 1"""), params).one_or_none()
    return JornadaOut(**f._mapping) if f else None


def _con_sp_vivo(j: JornadaOut, vivo: dict | None) -> JornadaOut:
    """El S&P del mes en curso, hasta el último cierre guardado (la jornada formada aún no lo
    tiene guardado: se fija al cerrarla). El vivo lo calcula quien llama, una vez por petición."""
    if j.estado != "formada":
        return j
    return j.model_copy(update={"sp_rentabilidad": vivo["sp"]}) if vivo else j


def _filas_vivas(filas: list[FilaJornada], vivo: dict, ids: list) -> list[FilaJornada]:
    """Las filas de una jornada en juego con la rentabilidad provisional, de
    mejor a peor. Una inscripción sin cálculo (precio que falta) queda al final, sin cifras."""
    por = vivo["por_inscripcion"]
    salida = []
    for fila, iid in zip(filas, ids, strict=True):
        f = por.get(iid)
        if f is None or f.get("rentabilidad") is None:
            salida.append(fila)
            continue
        salida.append(fila.model_copy(update={
            "rentabilidad": f["rentabilidad"], "dif_sp": f["dif"],
            "serie": f.get("serie", [])}))
    salida.sort(key=lambda f: (f.rentabilidad is None, -(f.rentabilidad or 0)))
    return salida


def _series_cerrada(db: Session, jornada_id: int) -> dict[int, list[Decimal]]:
    # La sesión pública no lee carteras: el cálculo va en la de sistema, como el vivo.
    if not isinstance(db, Session):
        return {}
    return diario.serie_cerrada(jornada_id)


def _con_serie_cerrada(fila: FilaJornada, iid: int,
                       por_id: dict[int, list[Decimal]]) -> FilaJornada:
    serie = por_id.get(iid)
    if not serie or fila.rentabilidad is None:
        return fila
    nueva = list(serie)
    nueva[-1] = fila.rentabilidad
    return fila.model_copy(update={"serie": nueva})


def _detalle(db: Session, j: JornadaOut, con_id: bool,
             vivo: Any = _VIVO_PENDIENTE) -> JornadaDetalle:
    en_juego = j.estado == "formada"
    filas = db.execute(text(f"""
        select i.id as iid, {_EQUIPO}, r.rentabilidad
        from liga.inscripciones i
        join liga.jornadas j on j.id = i.jornada_id
        {_JOIN_EQUIPO.format(col="i.estrategia_id")}
        left join liga.resultados r on r.inscripcion_id = i.id
        where i.jornada_id = :j
          and (e.historial_desde is null or j.dia_base >= e.historial_desde)
        order by r.rentabilidad desc nulls last, e.creada
        limit :tope
    """), {"j": j.id, "tope": _TOPE_VIVA if en_juego else _TOPE_FILAS_JORNADA}).all()
    # Si no se truncó la lista, su largo ES el total (misma consulta y filtro): sin conteo.
    tope = _TOPE_VIVA if en_juego else _TOPE_FILAS_JORNADA
    total = len(filas) if len(filas) < tope else db.execute(text("""
        select count(*) from liga.inscripciones i
        join liga.jornadas j on j.id = i.jornada_id
        join liga.estrategias e on e.id = i.estrategia_id
        where i.jornada_id = :j
          and (e.historial_desde is null or j.dia_base >= e.historial_desde)
    """), {"j": j.id}).scalar_one()
    sp = j.sp_rentabilidad
    salida = [FilaJornada(equipo=_equipo(f, con_id), rentabilidad=f.rentabilidad,
                          dif_sp=(f.rentabilidad - sp) if f.rentabilidad is not None
                          and sp is not None else None)
              for f in filas]
    # Sin vivo pasado se calcula aqui; pasado (o jornada cerrada) no se recalcula.
    if vivo is _VIVO_PENDIENTE:
        vivo = diario.vivo(j.id) if en_juego else None
    elif not en_juego:
        vivo = None
    if vivo:
        salida = _filas_vivas(salida, vivo, [f.iid for f in filas])[:_TOPE_FILAS_JORNADA]
        j = j.model_copy(update={"sp_rentabilidad": vivo["sp"]})
    elif j.estado == "cerrada" and any(f.rentabilidad is not None for f in salida):
        try:
            por_id = _series_cerrada(db, j.id)
        except Exception as e:  # noqa: BLE001
            # Sin serie guardada se enseña la fila sin gráfica, como hasta hoy.
            logger.warning("Sin serie de la jornada cerrada %s: %s", j.id, e)
            por_id = {}
        if por_id:
            salida = [_con_serie_cerrada(f, iid, por_id)
                      for f, iid in zip(salida, [f.iid for f in filas], strict=True)]
    return JornadaDetalle(jornada=j, total=total, filas=salida, provisional=bool(vivo),
                          hasta=vivo["dia"] if vivo else None,
                          actualizado=vivo.get("actualizado") if vivo else None,
                          en_vivo=vivo.get("en_vivo", False) if vivo else False,
                          precios_pendientes=vivo.get("precios_pendientes", 0) if vivo else 0)


def _clasificacion_viva_activa() -> bool:
    return gestion._ajuste_booleano(gestion.CLAVE_CLASIFICACION_VIVA, True)


def _identidad_clasificacion(request: Request, propias: bool = False) -> Identidad | None:
    # Con `propias`, una sesión que no vale es anónimo; sin `propias`, la puerta de hoy (401).
    try:
        return identidad_opcional(request.headers.get("authorization", ""), request)
    except HTTPException:
        if propias:
            return None
        raise


@dataclass(frozen=True)
class _FilaCanon:
    eid: str
    nombre: str
    casa: Literal["alpha", "omega", "lambda"] | None
    autor: str | None
    escudo: EscudoOut
    jornadas: int
    dif_sp: Decimal
    acumulado: dict | None
    movimiento: int | None
    provisional: bool
    serie: tuple[Decimal, ...]


@dataclass(frozen=True)
class _DatosClasificacion:
    temporada: TemporadaOut
    filas: tuple[_FilaCanon, ...]
    sp_temporada: Decimal | None
    jornada_provisional: int | None
    es_viva: bool


# La clasificación se calcula una vez por temporada y se sirve 60 s: el vivo ya se refresca cada
# 120 s y lo oficial solo cambia al cerrar jornada, que invalida al momento. Vencida se sirve la
# copia hasta 5 min mientras otra petición la recalcula en segundo plano con su propia sesión:
# nadie espera a un cálculo que puede descargar precios.
_CACHE_CLASIFICACION_TTL = 60.0
_CACHE_CLASIFICACION_OBSOLETA = 300.0
_cache_clasificacion: dict[tuple[int, bool], tuple[float, _DatosClasificacion]] = {}
_cache_clasificacion_lock = threading.Lock()
_cache_clasificacion_cond = threading.Condition(_cache_clasificacion_lock)
_cache_clasificacion_en_vuelo: set[tuple[int, bool]] = set()
_cache_clasificacion_version = 0
logger = logging.getLogger(__name__)


def olvidar_clasificacion(temporada_id: int | None = None) -> None:
    """Vacía la caché de clasificación y descarta lo que se esté calculando ahora mismo."""
    global _cache_clasificacion_version
    with _cache_clasificacion_cond:
        if temporada_id is None:
            _cache_clasificacion.clear()
        else:
            for clave in [k for k in _cache_clasificacion if k[0] == temporada_id]:
                del _cache_clasificacion[clave]
        _cache_clasificacion_version += 1
        _cache_clasificacion_cond.notify_all()


def _expirar_clasificacion() -> None:
    """Marca la copia como de otra sesión sin borrarla: se sirve una vez mientras se recalcula."""
    global _cache_clasificacion_version
    with _cache_clasificacion_cond:
        viejo = time.monotonic() - _CACHE_CLASIFICACION_TTL - 1
        for clave, (_ts, datos, *_resto) in list(_cache_clasificacion.items()):
            _cache_clasificacion[clave] = (viejo, datos, _DIA_BORRADO)
        _cache_clasificacion_version += 1
        _cache_clasificacion_cond.notify_all()


def _guardar_clasificacion(clave, datos, version) -> None:  # noqa: ANN001
    with _cache_clasificacion_cond:
        if version == _cache_clasificacion_version:
            _cache_clasificacion[clave] = (time.monotonic(), datos, _dia_sesion())
        _cache_clasificacion_en_vuelo.discard(clave)
        _cache_clasificacion_cond.notify_all()


def _recalcular_clasificacion(clave, t, viva_activa, version) -> None:  # noqa: ANN001
    try:
        with sesion_como(None) as db:
            datos = _calcular_clasificacion(db, t, viva_activa)
    except Exception:
        logger.exception("No se pudo recalcular la clasificación en segundo plano")
        with _cache_clasificacion_cond:
            _cache_clasificacion_en_vuelo.discard(clave)
            _cache_clasificacion_cond.notify_all()
        return
    _guardar_clasificacion(clave, datos, version)


def olvidar_todo(duro: bool = True) -> None:
    """Olvida todas las cachés de la liga de una vez, tras una escritura ya hecha.

    duro=True borra las copias (ocultar, borrar, cambiar de nombre): nada viejo puede salir.
    duro=False solo las vence marcándolas de otra sesión: se sirven una vez mientras se
    recalcula detrás (cerrar o formar una jornada)."""
    global _cache_temporada_activa
    with _cache_temporada_activa_lock:
        _cache_temporada_activa = None
    if duro:
        olvidar_clasificacion()
        olvidar_portada()
    else:
        _expirar_clasificacion()
        _expirar_portada()
    from app.liga import rendimiento as _rendimiento
    from app.liga.estrategias import olvidar_jornada_referencia
    from app.liga.preview_seleccion import olvidar_preview

    if duro:
        _rendimiento.olvidar_ficha()
    else:
        _rendimiento.expirar_fichas()
    olvidar_preview()
    olvidar_jornada_referencia()


def marcar_olvido(db) -> None:  # noqa: ANN001
    """Marca la sesión: al confirmar su transacción se llama a `olvidar_todo` (ver `app.db`)."""
    info = getattr(db, "info", None)
    if isinstance(info, dict):
        info["_olvidar_liga"] = True


def calentar_clasificacion_portada() -> None:
    """Recalcula portada y clasificación ahora, para que el primer visitante no pague el cálculo:
    lo llaman el arranque y el trabajo periódico de horario de bolsa, nunca una petición."""
    try:
        with sesion_como(None) as db:
            # Llamada directa: sin FastAPI los `Query(...)` no se resuelven, van explícitos.
            clasificacion(desde=0, cuantos=50, alias=None, db=db, ident=None)
            portada(db=db, ident=None)
    except Exception:  # noqa: BLE001
        logger.exception("No se pudo calentar la clasificación y la portada")


def _canon(filas: list[FilaClasificacion]) -> tuple[_FilaCanon, ...]:
    return tuple(_FilaCanon(
        eid=f.equipo.id or "", nombre=f.equipo.nombre, casa=f.equipo.casa, autor=f.equipo.autor,
        escudo=f.equipo.escudo, jornadas=f.jornadas, dif_sp=f.dif_sp,
        acumulado=f.acumulado.model_dump() if f.acumulado else None,
        movimiento=f.movimiento, provisional=f.provisional, serie=tuple(f.serie))
                 for f in filas)


def _canonica_cerrada(db: Session, t: TemporadaOut) -> _DatosClasificacion:
    base = f"""
        from {CLASIFICACION_CERRADA} c
        {_JOIN_EQUIPO.format(col="c.estrategia_id")}
        where c.temporada_id = :t
    """
    todas = db.execute(text(f"select {_EQUIPO}, c.jornadas, c.dif_sp {base} "
                            "order by c.dif_sp desc, e.creada, e.id"),
                       {"t": t.id}).all()
    periodos = periodos_cerrados(db, [f.eid for f in todas])
    acumulados = retornos_acumulados(db, [f.eid for f in todas], periodos, temporada_id=t.id)
    series = series_acumuladas(db, [f.eid for f in todas], periodos, temporada_id=t.id)
    movimientos = movimientos_rentabilidad(db, t.id, periodos)
    ordenadas = ordenar_por_rentabilidad(todas, acumulados)
    filas = [_fila(i + 1, f, True, acumulados.get(f.eid), movimientos.get(f.eid),
                   serie=series.get(f.eid)) for i, f in enumerate(ordenadas)]
    return _DatosClasificacion(temporada=t, filas=_canon(filas),
                               sp_temporada=rentabilidad_sp_temporada(db, t.id, None),
                               jornada_provisional=None, es_viva=False)


def _canonica_viva(db: Session, t: TemporadaOut, jornada, vivo: dict) -> _DatosClasificacion:
    oficiales = db.execute(text(f"""
        select {_EQUIPO}, e.creada, c.jornadas, c.dif_sp
        from {CLASIFICACION_CERRADA} c
        {_JOIN_EQUIPO.format(col="c.estrategia_id")}
        where c.temporada_id = :t
    """), {"t": t.id}).all()
    filas = {f.eid: SimpleNamespace(**f._mapping) for f in oficiales}
    valores = [str(iid) for iid, f in vivo["por_inscripcion"].items()
               if f.get("rentabilidad") is not None]
    ids_vivas: list[str] = []
    if valores:
        ids_vivas = [str(f["eid"]) for f in db.execute(text("""
            select id::text as iid, estrategia_id::text as eid
            from liga.inscripciones
            where id::text = any(cast(:ids as text[])) and jornada_id = :j
        """), {"ids": valores, "j": jornada.id}).mappings().all()]
    periodos = periodos_cerrados(db, [*filas, *ids_vivas])
    vivas = clasificacion_viva(db, t.id, vivo, jornada, periodos)
    nuevas = [eid for eid in vivas if eid not in filas]
    if nuevas:
        equipos = db.execute(text(f"""
            select {_EQUIPO}, e.creada
            from liga.estrategias e
            left join liga.perfiles p on p.id = e.dueno_id
            where e.id::text = any(cast(:ids as text[]))
        """), {"ids": nuevas}).all()
        filas.update({f.eid: SimpleNamespace(**f._mapping) for f in equipos})
    acumulados = retornos_acumulados(db, list(filas), periodos, temporada_id=t.id)
    series = series_acumuladas(db, list(filas), periodos, temporada_id=t.id)
    for eid, v in vivas.items():
        if eid not in filas:
            continue
        f = filas[eid]
        for campo in ("jornadas", "dif_sp"):
            setattr(f, campo, getattr(v, campo))
        acumulados.pop(eid, None)
        series.pop(eid, None)
        if v.acumulado is not None:
            acumulados[eid] = v.acumulado
            series[eid] = v.serie
    ordenadas = sorted(filas.values(), key=lambda f: (-f.dif_sp, f.creada, f.eid))
    ordenadas = ordenar_por_rentabilidad(ordenadas, acumulados)
    movimientos = movimientos_rentabilidad(db, t.id, periodos)
    filas_out = [_fila(i + 1, f, True, acumulados.get(f.eid), movimientos.get(f.eid),
                       provisional=f.eid in vivas, serie=series.get(f.eid))
                 for i, f in enumerate(ordenadas)]
    return _DatosClasificacion(
        temporada=t, filas=_canon(filas_out),
        sp_temporada=rentabilidad_sp_temporada(db, t.id, vivo["sp"]),
        jornada_provisional=jornada.numero, es_viva=True)


def _formada_de_la_sesion(db: Session, t: TemporadaOut):  # noqa: ANN001, ANN202
    """La jornada formada de esta temporada si la portada de la misma sesión ya la leyó."""
    info = db.info if isinstance(getattr(db, "info", None), dict) else None
    crudas = info.get("_jornadas_por_estado") if info else None
    if crudas:
        d = crudas.get("formada")
        if d is not None and d.get("temporada_id") == t.id and d.get("dia_base") is not None:
            return SimpleNamespace(id=d["id"], numero=d["numero"], dia_base=d["dia_base"])
    return db.execute(text("""
        select id, numero, dia_base from liga.jornadas
        where temporada_id = :t and estado = 'formada'
        order by dia_base desc limit 1
    """), {"t": t.id}).one_or_none()


def _calcular_clasificacion(db: Session, t: TemporadaOut, viva_activa: bool) -> _DatosClasificacion:
    if viva_activa:
        en_juego = _formada_de_la_sesion(db, t)
        if en_juego is not None:
            vivo = diario.vivo(en_juego.id)
            if vivo and vivo.get("sp") is not None:
                return _canonica_viva(db, t, en_juego, vivo)
    return _canonica_cerrada(db, t)


def _fila_desde(c: _FilaCanon, posicion: int, con_id: bool) -> FilaClasificacion:
    # Los UUID solo salen con sesión: la caché guarda el canónico y aquí se enmascara.
    return FilaClasificacion(
        posicion=posicion, jornadas=c.jornadas, dif_sp=c.dif_sp,
        equipo=EquipoOut(id=c.eid if con_id else None, nombre=c.nombre, casa=c.casa,
                         autor=c.autor, escudo=c.escudo),
        acumulado=RentabilidadAcumulada.model_validate(c.acumulado) if c.acumulado else None,
        movimiento=c.movimiento, provisional=c.provisional, serie=list(c.serie))


@router.get("/clasificacion", response_model=Clasificacion)
def clasificacion(temporada: int | None = None, desde: int = Query(0, ge=0),
                  cuantos: int = Query(50, ge=1, le=100),
                  alias: str | None = Query(None, min_length=1, max_length=20),
                  propias: bool = False,
                  db: Session = Depends(db_anon),
                  ident: Identidad | None = Depends(_identidad_clasificacion)) -> Clasificacion:
    """Rentabilidad acumulada de la temporada; empates por diferencia con el S&P y alta."""
    con_id = ident is not None
    t = _temporada(db, temporada)
    if t is None:
        raise HTTPException(404, "Esa temporada no existe.")
    viva_activa = _clasificacion_viva_activa()
    clave = (t.id, viva_activa)
    datos: _DatosClasificacion | None = None
    version = _cache_clasificacion_version
    soltada = False
    dia_actual, en_horario = _sesion_mercado()
    while datos is None:
        with _cache_clasificacion_cond:
            hit = _cache_clasificacion.get(clave)
            if hit is not None:
                edad = time.monotonic() - hit[0]
                dia_entrada = hit[2] if len(hit) > 2 else dia_actual
                estado = _estado_vigencia(edad, dia_entrada, dia_actual, en_horario,
                                          _CACHE_CLASIFICACION_TTL, _CACHE_CLASIFICACION_OBSOLETA)
                if estado == "fresca":
                    datos = hit[1]
                    break
                if estado == "obsoleta":
                    # Obsoleta pero reciente: se sirve y un solo hilo recalcula detrás.
                    datos = hit[1]
                    if clave not in _cache_clasificacion_en_vuelo:
                        _cache_clasificacion_en_vuelo.add(clave)
                        threading.Thread(
                            target=copy_context().run,
                            args=(_recalcular_clasificacion, clave, t, viva_activa,
                                  _cache_clasificacion_version),
                            daemon=True, name="liga-recalculo-clasificacion").start()
                    break
                del _cache_clasificacion[clave]
            if clave in _cache_clasificacion_en_vuelo:
                # Primera vez para todos: uno calcula y el resto espera su resultado, sin
                # retener la conexión de la base mientras tanto.
                _esperar_sin_conexion(_cache_clasificacion_cond, db)
                soltada = True
                continue
            _cache_clasificacion_en_vuelo.add(clave)
            version = _cache_clasificacion_version
        try:
            if soltada:
                # La sesión de la petición quedó soltada al esperar: se calcula con una fresca.
                with sesion_como(None) as db_fresca:
                    datos = _calcular_clasificacion(db_fresca, t, viva_activa)
            else:
                datos = _calcular_clasificacion(db, t, viva_activa)
        except BaseException:
            with _cache_clasificacion_cond:
                _cache_clasificacion_en_vuelo.discard(clave)
                _cache_clasificacion_cond.notify_all()
            raise
        _guardar_clasificacion(clave, datos, version)
    alias_efectivo = alias.strip().lower() if alias else None
    if alias_efectivo is None and propias and ident is not None:

        def _buscar_alias(sesion):  # noqa: ANN001, ANN202
            return sesion.execute(text(
                "select alias from liga.perfiles where id = cast(:u as uuid)"),
                {"u": ident.uid}).one_or_none()

        if soltada:
            with sesion_como(None) as db_alias:
                propio = _buscar_alias(db_alias)
        else:
            propio = _buscar_alias(db)
        alias_efectivo = propio.alias.strip().lower() if propio and propio.alias else None

    def fila(i: int, c: _FilaCanon) -> FilaClasificacion:
        return _fila_desde(c, i + 1, con_id)

    if datos.es_viva:
        mias = [fila(i, c) for i, c in enumerate(datos.filas)
                if (i < desde or i >= desde + cuantos)
                and alias_efectivo and c.autor == alias_efectivo][:10]
    else:
        mias = [fila(i, c) for i, c in enumerate(datos.filas)
                if i >= desde + cuantos
                and alias_efectivo and c.autor == alias_efectivo][:10]
    # Se pone por petición, nunca desde la copia cacheada: el mismo cuerpo sirve al anónimo.
    return Clasificacion(
        temporada=datos.temporada, total=len(datos.filas),
        jornada_provisional=datos.jornada_provisional, sp_temporada=datos.sp_temporada,
        propias=bool(propias and ident is not None),
        filas=[fila(i, c) for i, c in enumerate(datos.filas) if desde <= i < desde + cuantos],
        mias=mias)


@router.get("/jornada/{jornada_id}", response_model=JornadaDetalle)
def jornada(jornada_id: int, db: Session = Depends(db_anon),
            ident: Identidad | None = Depends(identidad_opcional)) -> JornadaDetalle:
    con_id = ident is not None
    j = _jornada(db, "id = :j", {"j": jornada_id}, "id")
    if j is None:
        raise HTTPException(404, "Esa jornada no existe.")
    return _detalle(db, j, con_id)


class SignosJornada(BaseModel):
    """Una jornada cerrada en la tarjeta: un signo por estrategia, en el orden de la tabla."""
    id: int
    numero: int
    signos: list[Literal["+", "-", "0"]]   # + gana al S&P, - pierde, 0 empata o sin dato
    ganan: int
    total: int
    sp: Decimal | None   # rentabilidad del S&P en la jornada; su signo colorea la marca


class JornadasRecientesOut(BaseModel):
    jornadas: list[SignosJornada]


@router.get("/jornadas-recientes", response_model=JornadasRecientesOut,
            dependencies=[Depends(db_anon)])
def jornadas_recientes(cuantas: int = Query(10, ge=1, le=20),
                       db: Session = Depends(db_anon)) -> JornadasRecientesOut:
    """Las últimas jornadas cerradas de la temporada activa, en una sola consulta."""
    t = _temporada(db, None)
    if t is None:
        return JornadasRecientesOut(jornadas=[])
    filas = db.execute(text("""
        select j.id, j.numero, j.sp_rentabilidad as sp,
               coalesce(array_agg(
                 case when r.rentabilidad is null or j.sp_rentabilidad is null then '0'
                      when r.rentabilidad > j.sp_rentabilidad then '+'
                      when r.rentabilidad < j.sp_rentabilidad then '-'
                      else '0' end
                 order by r.rentabilidad desc nulls last,
                          e.creada
               ) filter (where i.id is not null), '{}') as signos,
               count(i.id) as total,
               count(i.id) filter (where r.rentabilidad > j.sp_rentabilidad) as ganan
        from liga.jornadas j
        left join (
            select i.id, i.jornada_id, i.estrategia_id, e.creada
            from liga.inscripciones i
            join liga.estrategias e on e.id = i.estrategia_id
            join liga.jornadas j2 on j2.id = i.jornada_id
            where e.historial_desde is null or j2.dia_base >= e.historial_desde
        ) i on i.jornada_id = j.id
        left join liga.resultados r on r.inscripcion_id = i.id
        left join liga.estrategias e on e.id = i.estrategia_id
        where j.temporada_id = :t and j.estado = 'cerrada'
        group by j.id, j.numero, j.sp_rentabilidad
        order by j.numero desc
        limit :cuantas
    """), {"t": t.id, "cuantas": cuantas}).all()
    return JornadasRecientesOut(jornadas=[
        SignosJornada(id=f.id, numero=f.numero, signos=list(f.signos), ganan=f.ganan, total=f.total,
                      sp=f.sp)
        for f in reversed(filas)
    ])


class CasaHistorialOut(BaseModel):
    clave: str
    nombre: str
    rentabilidad: Decimal
    diferencia: Decimal


class JornadaHistorialOut(BaseModel):
    numero: int
    dia_base: date
    dia_fin: date
    sp500: Decimal
    estrategias: list[CasaHistorialOut] = []


class HistorialCasaOut(BaseModel):
    temporada: TemporadaOut
    jornadas: list[JornadaHistorialOut] = []


@router.get("/historial-casa", response_model=HistorialCasaOut,
            dependencies=[Depends(db_anon)])
def historial_casa(limite: int = Query(12, ge=1, le=52),
                   db: Session = Depends(db_anon)) -> HistorialCasaOut:
    """Historial por jornada cerrada de la casa frente al S&P: solo resultados, nunca carteras."""
    t = _temporada(db, None)
    if t is None:
        raise HTTPException(404, "Esa temporada no existe.")
    casa = db.execute(text("""
        select id::text as id, casa_clave, nombre from liga.estrategias
        where tipo = 'casa' and casa_clave is not null
    """)).all()
    orden = {"alpha": 0, "omega": 1, "lambda": 2}
    casa.sort(key=lambda f: orden.get(f.casa_clave, 99))
    por_id = {f.id: f for f in casa}
    por_jornada: dict[int, JornadaHistorialOut] = {}
    for eid, periodos in periodos_cerrados(db, list(por_id)).items():
        f = por_id[eid]
        for p in periodos:
            if p["temporada_id"] != t.id:
                continue
            j = por_jornada.get(p["jornada_id"])
            if j is None:
                j = JornadaHistorialOut(numero=p["numero"], dia_base=p["dia_base"],
                                        dia_fin=p["dia_fin"], sp500=p["sp500"])
                por_jornada[p["jornada_id"]] = j
            j.estrategias.append(CasaHistorialOut(
                clave=f.casa_clave, nombre=f.nombre,
                rentabilidad=p["rentabilidad"], diferencia=p["rentabilidad"] - p["sp500"]))
    jornadas = sorted(por_jornada.values(), key=lambda j: (j.dia_base, j.numero))[-limite:]
    return HistorialCasaOut(temporada=t, jornadas=jornadas)


@router.get("/premio", response_model=PremioOut, dependencies=[Depends(db_anon)])
def premio_anual() -> PremioOut:
    return PremioOut(**premio.estado_publico())


def _jornadas_por_estado(db: Session) -> dict[str, JornadaOut | None]:
    """La última cerrada, la formada y la próxima en una sola consulta (antes, tres)."""
    filas = db.execute(text("""
        select id, temporada_id, numero, dia_inicio, dia_fin, cierre_inscripcion, estado,
               sp_rentabilidad, dia_base
        from (
            select *, row_number() over (partition by estado order by
                case when estado = 'cerrada' then dia_fin end desc,
                case when estado = 'formada' then dia_inicio end desc,
                case when estado = 'programada' then dia_inicio end asc) as rn
            from liga.jornadas
            where estado in ('cerrada', 'formada', 'programada')
        ) s
        where rn = 1
    """)).all()
    por_estado = {}
    crudas = {}
    for f in filas:
        datos = (dict(f._mapping) if getattr(f, "_mapping", None) is not None
                 else {k: v for k, v in vars(f).items() if not k.startswith("_")})
        crudas[datos["estado"]] = datos
        por_estado[datos["estado"]] = JornadaOut(**datos)
    # La clasificación de la misma pantalla reutiliza la formada ya leída (con su dia_base,
    # que `JornadaOut` no trae) en vez de volver a pedirla por la sesión compartida.
    if isinstance(getattr(db, "info", None), dict):
        db.info["_jornadas_por_estado"] = crudas
    return {e: por_estado.get(e) for e in ("cerrada", "formada", "programada")}


def _calcular_portada(db: Session, con_id: bool) -> Portada:
    # Los dos ajustes que la pantalla también pide al calcular la tabla: una sola lectura.
    gestion.precargar_ajustes((gestion.CLAVE_REGISTRO_ABIERTO, gestion.CLAVE_CLASIFICACION_VIVA))
    por_estado = _jornadas_por_estado(db)
    cerrada = por_estado["cerrada"]
    jornada_viva = por_estado["formada"]
    # El vivo se calcula una sola vez por peticion y lo comparten la jornada y el detalle.
    vivo = diario.vivo(jornada_viva.id) if jornada_viva else None
    en_juego = _con_sp_vivo(jornada_viva, vivo) if jornada_viva else None
    inscritas = db.execute(text("select count(*) from liga.inscripciones where jornada_id = :j"),
                           {"j": en_juego.id}).scalar_one() if en_juego else 0
    visible = _temporada(db, None)
    de_proxima = None
    if por_estado["programada"] is not None:
        de_proxima = _temporada(db, por_estado["programada"].temporada_id)
    elif en_juego is not None:
        de_proxima = _temporada(db, en_juego.temporada_id)
    resultado = Portada(
        temporada=visible,
        temporada_proxima=de_proxima,
        proxima=por_estado["programada"],
        en_juego=en_juego,
        ultima_cerrada=_detalle(db, cerrada, con_id, vivo) if cerrada else None,
        # El mismo vivo ya calculado alimenta el detalle, sin repetir la descarga ni el cálculo.
        jornada_en_juego=_detalle(db, en_juego, con_id, vivo) if en_juego else None,
        registro_abierto=gestion.registro_abierto(),
        apuntadas=estrategias.contar_apuntadas(),
        inscritas_en_juego=inscritas,
    )
    return resultado


@router.get("/portada", response_model=Portada)
def portada(db: Session = Depends(db_anon),
            ident: Identidad | None = Depends(identidad_opcional)) -> Portada:
    """Solo datos reales: si aún no hay jornadas, la portada lo dice (plan §17)."""
    con_id = ident is not None
    soltada = False
    dia_actual, en_horario = _sesion_mercado()
    while True:
        with _cache_portada_cond:
            hit = _cache_portada.get(con_id)
            if hit is not None:
                edad = time.monotonic() - hit[0]
                dia_entrada = hit[2] if len(hit) > 2 else dia_actual
                estado = _estado_vigencia(edad, dia_entrada, dia_actual, en_horario,
                                          _CACHE_PORTADA_TTL, _CACHE_PORTADA_OBSOLETA)
                if estado == "fresca":
                    return hit[1].model_copy(deep=True)
                if estado == "obsoleta":
                    # Obsoleta pero reciente: se sirve y un solo hilo recalcula detrás.
                    if con_id not in _cache_portada_en_vuelo:
                        _cache_portada_en_vuelo.add(con_id)
                        threading.Thread(
                            target=copy_context().run,
                            args=(_recalcular_portada, con_id, ident, _cache_portada_version),
                            daemon=True, name="liga-recalculo-portada").start()
                    return hit[1].model_copy(deep=True)
                del _cache_portada[con_id]
            if con_id in _cache_portada_en_vuelo:
                _esperar_sin_conexion(_cache_portada_cond, db)
                soltada = True
                continue
            _cache_portada_en_vuelo.add(con_id)
            version = _cache_portada_version
        try:
            if soltada:
                # Sesión soltada al esperar: una fresca con la identidad de esta petición.
                with sesion_como(ident) as db_fresca:
                    resultado = _calcular_portada(db_fresca, con_id)
            else:
                resultado = _calcular_portada(db, con_id)
        except BaseException:
            with _cache_portada_cond:
                _cache_portada_en_vuelo.discard(con_id)
                _cache_portada_cond.notify_all()
            raise
        _guardar_portada(con_id, resultado, version)
        return resultado


@router.get("/actividad", response_model=ActividadOut)
def actividad_de_la_liga(temporada: int | None = None,
                        limite: int = Query(10, ge=1, le=50),
                        db: Session = Depends(db_anon)) -> ActividadOut:
    """Lo último que ha cambiado en la liga: cambios de cartera publicados y saltos de puesto."""
    t = _temporada(db, temporada)
    return actividad(db, t.id if t else None, limite)


# ---- Pantallas públicas ---------------------------------------------------------

class PantallaMetaOut(BaseModel):
    clave: str
    slug_es: str
    slug_en: str
    familia: str
    titulo_es: str
    titulo_en: str
    regla_es: str
    regla_en: str
    orden_es: str
    orden_en: str
    disponible: bool
    motivo_es: str | None = None
    motivo_en: str | None = None
    relacionadas: list[str] = []


class FilaPantallaOut(BaseModel):
    ticker: str
    nombre: str | None = None
    sector: str | None = None
    nota: float
    nota_previa: float | None = None
    delta: float | None = None
    nueva: bool | None = None
    per: float | None = None
    per_percentil: float | None = None
    metricas: dict[str, Any] = {}


class ResumenPantallaOut(BaseModel):
    total_puntuadas: int
    total_pasan: int
    per_mediana: float | None = None
    per_mercado_mediana: float | None = None
    per_grupo_mediana: float | None = None
    per_vs_mercado_pct: float | None = None
    total_entradas: int = 0
    total_salidas: int = 0
    con_anterior: bool = False
    comparadas: int | None = None
    subieron: int | None = None
    bajaron: int | None = None
    cambio_mediano: float | None = None
    mayor_movimiento: dict[str, Any] | None = None
    posiciones_filas: int | None = None
    posiciones_empresas: int | None = None
    posiciones_inscripciones: int | None = None


class PantallaIndexItemOut(PantallaMetaOut):
    tiene_snapshot: bool = False
    scan_fecha: date | None = None
    # Resumen y primera fila para el directorio público; null si aún no hay snapshot.
    resumen: ResumenPantallaOut | None = None
    primera_fila: FilaPantallaOut | None = None
    segunda_fila: FilaPantallaOut | None = None


class PantallasIndexOut(BaseModel):
    ultimo_escaneo: date | None = None
    pantallas: list[PantallaIndexItemOut]


class PantallaSnapshotOut(BaseModel):
    scan_fecha: date
    scan_at: datetime
    resumen: ResumenPantallaOut
    filas: list[FilaPantallaOut]
    entradas: list[FilaPantallaOut]
    salidas: list[FilaPantallaOut]


class PantallaDetalleOut(BaseModel):
    pantalla: PantallaMetaOut
    snapshot: PantallaSnapshotOut | None


def _fecha_bolsa(momento: datetime) -> date:
    if momento.tzinfo is None:
        momento = momento.replace(tzinfo=UTC)
    return momento.astimezone(TZ_BOLSA).date()


@router.get("/pantallas", response_model=PantallasIndexOut)
def pantallas_indice(db: Session = Depends(db_anon)) -> PantallasIndexOut:
    """Registro de pantallas con su disponibilidad y la fecha del último escaneo vigente."""
    vigente = procesos_pantallas.escaneo_vigente(db)
    fecha = _fecha_bolsa(vigente["scan_at"]) if vigente is not None else None
    por_clave = (procesos_pantallas.calcular_pantallas(db)["por_clave"]
                 if vigente is not None else {})
    pantallas = []
    for meta in procesos_pantallas.registro_publico():
        snap = por_clave.get(meta["clave"])
        tiene = snap is not None
        resumen = None
        primera = None
        segunda = None
        if snap is not None:
            resumen = {k: v for k, v in snap["resumen"].items()
                       if k in ResumenPantallaOut.model_fields}
            if snap.get("filas_top"):
                primera = snap["filas_top"][0]
            if len(snap.get("filas_top") or []) > 1:
                segunda = snap["filas_top"][1]
        pantallas.append({**meta, "tiene_snapshot": tiene,
                          "scan_fecha": fecha if tiene else None,
                          "resumen": resumen, "primera_fila": primera,
                          "segunda_fila": segunda})
    return PantallasIndexOut(ultimo_escaneo=fecha, pantallas=pantallas)


@router.get("/pantallas/{slug}", response_model=PantallaDetalleOut)
def pantalla_detalle(slug: str, db: Session = Depends(db_anon)) -> PantallaDetalleOut:
    """Detalle de una pantalla: regla del registro y cálculo al vuelo (o null si no hay)."""
    meta = procesos_pantallas.meta_por_slug(slug)
    if meta is None:
        raise HTTPException(404, translate("api_error_pantalla_no_encontrada"))
    if not meta["disponible"]:
        return PantallaDetalleOut(pantalla=meta, snapshot=None)
    datos = procesos_pantallas.calcular_pantallas(db)
    snap = datos["por_clave"].get(meta["clave"])
    if snap is None:
        return PantallaDetalleOut(pantalla=meta, snapshot=None)
    resumen = {k: v for k, v in snap["resumen"].items()
               if k in ResumenPantallaOut.model_fields}
    snapshot = PantallaSnapshotOut(
        scan_fecha=_fecha_bolsa(datos["scan_at"]), scan_at=datos["scan_at"],
        resumen=ResumenPantallaOut(**resumen),
        filas=snap["filas_top"][:procesos_pantallas.FILAS_PUBLICAS],
        entradas=snap["entradas"][:procesos_pantallas.TOPE_MOVIMIENTOS],
        salidas=snap["salidas"][:procesos_pantallas.TOPE_MOVIMIENTOS],
    )
    return PantallaDetalleOut(pantalla=meta, snapshot=snapshot)
