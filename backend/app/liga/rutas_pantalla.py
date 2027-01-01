"""Pantallas completas en una sola petición (`/liga/pantalla/*`): una sesión y una transacción
para lo que la web pedía en tres oleadas. Cada parte reutiliza la función de su endpoint, con los
mismos permisos y límites; si una parte falla vuelve como marcador de error y el resto llega.
Las rutas separadas no cambian: las apps instaladas siguen leyéndolas."""

from __future__ import annotations

import logging
import threading
import time
import uuid
from typing import Any

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app import db as _appdb
from app.db import _actor
from app.i18n import current_locale
from app.liga import (
    borradores,
)
from app.liga import preview_seleccion as prev
from app.liga import (
    rutas_avisos as ravisos,
)
from app.liga import (
    rutas_estrategias as re_,
)
from app.liga import (
    rutas_ligas as rligas,
)
from app.liga import rutas_publicas as rp
from app.liga import (
    rutas_seguimiento as rseg,
)
from app.liga import (
    seguimiento as seg,
)
from app.liga.auth import Identidad
from app.liga.borradores import BorradorOut
from app.liga.db import turno_bd
from app.liga.preview_seleccion import PreviewSeleccionIn, PreviewSeleccionOut, ReglaPreviewIn
from app.liga.rutas import PrimerosPasos, Yo
from app.liga.rutas_avisos import ListaAvisosOut
from app.liga.rutas_estrategias import DiaFichaOut, EstrategiaOut, FichaOut, RecetaOut, VentanaOut
from app.liga.rutas_ligas import CreditosOut, LigaDetalleOut, LigaListaOut
from app.liga.rutas_publicas import (
    Clasificacion,
    JornadaDetalle,
    JornadasRecientesOut,
    Portada,
)
from app.liga.rutas_seguimiento import SeguimientoOut as SeguimientoResumenOut
from app.liga.seguimiento import SeguimientoOut
from app.supabase_auth import identidad_opcional

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/pantalla", tags=["liga-pantalla"])


def _marcar_sesion(db: Session, ident: Identidad | None, exigir_puerta: bool = False) -> None:
    """Deja la identidad en la sesion: el gancho `after_begin` la aplica al nacer cada
    transaccion, tambien tras el rollback con que varias partes sueltan la conexion."""
    db.info["ident"] = ident
    db.info["ident_requerida"] = True
    db.info["actor"] = _actor.get() or ""
    if exigir_puerta:
        db.info["exigir_puerta"] = True


def pantalla_db_usuario(ident: Identidad | None = Depends(identidad_opcional),
                        _turno: None = Depends(turno_bd)):
    """La sesión de una pantalla privada: una transacción que puede reabrirse tras soltar la
    conexión en una parte (ficha, previa), con la puerta aal2 igual que en `db_usuario`."""
    if ident is None:
        raise HTTPException(401, "Entra en tu cuenta para seguir.")

    db = _appdb.SessionLocal()
    _marcar_sesion(db, ident, exigir_puerta=True)
    puerta = True
    try:
        db.begin()
        db.connection()
        puerta = False
        yield db
        # Sin transacción abierta (una parte ya soltó la conexión y nada volvió a pedirla)
        # no hay nada que confirmar: evita un BEGIN+COMMIT vacíos al cerrar la pantalla.
        if db.in_transaction():
            db.commit()
    except HTTPException:
        db.rollback()
        raise
    except Exception:
        db.rollback()
        if puerta:
            raise HTTPException(
                503, "No se pudo comprobar la sesión. Prueba en un momento.") from None
        raise
    finally:
        db.close()


def pantalla_db_anon(_turno: None = Depends(turno_bd)):
    """La sesión anónima de la pantalla pública, con la misma reapertura tras soltar."""
    db = _appdb.SessionLocal()
    _marcar_sesion(db, None)
    try:
        db.begin()
        db.connection()
        yield db
        db.commit()
    except Exception:
        db.rollback()
        raise
    finally:
        db.close()


class ParteError(BaseModel):
    """Una parte de la pantalla no pudo cargarse (las demás sí): código HTTP y mensaje."""

    error: bool = True
    codigo: str
    mensaje: str


def _error_de(exc: Exception) -> ParteError:
    if isinstance(exc, HTTPException):
        detalle = exc.detail if isinstance(exc.detail, str) else "No se pudo cargar esta parte."
        return ParteError(codigo=str(exc.status_code), mensaje=detalle)
    logger.exception("Una parte de la pantalla falló")
    return ParteError(codigo="500", mensaje="No se pudo cargar esta parte.")


def _parte(sesion: Session, quien: Identidad | None, funcion, *args, **kwargs):  # noqa: ANN001, ANN202
    """Ejecuta una parte en la sesión compartida. Si suelta la conexión a mitad (rollback),
    la siguiente transacción nace ya con la identidad de la sesión puesta en `session.info`:
    el gancho `after_begin` la aplica solo, sin que nadie tenga que acordarse de reponerla."""
    del quien
    try:
        return funcion(*args, **kwargs)
    except Exception as exc:  # noqa: BLE001
        try:
            sesion.rollback()
        except Exception:  # noqa: BLE001
            pass
        return _error_de(exc)


class PantallaLiga(BaseModel):
    portada: Portada | ParteError
    clasificacion: Clasificacion | ParteError
    recientes: JornadasRecientesOut | ParteError


@router.get("/liga", response_model=PantallaLiga)
def pantalla_liga(db: Session = Depends(pantalla_db_anon),
                  ident: Identidad | None = Depends(identidad_opcional)) -> PantallaLiga:
    """La pantalla de la liga para visitantes y cuentas: portada, tabla y jornadas recientes."""
    return PantallaLiga(
        portada=_parte(db, ident, rp.portada, db=db, ident=ident),
        clasificacion=_parte(db, ident, rp.clasificacion, temporada=None, desde=0, cuantos=50,
                             alias=None, propias=True, db=db, ident=ident),
        recientes=_parte(db, ident, rp.jornadas_recientes, cuantas=10, db=db))


class PantallaMias(BaseModel):
    yo: Yo | ParteError
    estrategias: list[EstrategiaOut] | ParteError
    ventana: list[VentanaOut] | ParteError
    seguimiento: list[SeguimientoOut] | ParteError
    borrador_nueva: BorradorOut | None | ParteError
    catalogo: dict[str, Any] | ParteError
    portada: Portada | ParteError
    clasificacion: Clasificacion | ParteError
    jornada: JornadaDetalle | None | ParteError
    ficha_primera: FichaOut | None | ParteError
    preview_primera: PreviewSeleccionOut | None | ParteError


# La ficha de la primera estrategia y su previa se repiten en cada apertura de Mías: 60 s por
# usuario atados a la versión de la caché de fichas (un olvido allí también los vence aquí).
_CACHE_PRIMERA_TTL = 60.0
_cache_primera: dict[tuple, tuple[int, float, Any]] = {}
_cache_primera_lock = threading.Lock()


def _de_la_cache_primera(clave: tuple):  # noqa: ANN001, ANN202
    from app.liga.rendimiento import _cache_ficha_version

    with _cache_primera_lock:
        hit = _cache_primera.get(clave)
        if (hit is None or hit[0] != _cache_ficha_version
                or time.monotonic() - hit[1] >= _CACHE_PRIMERA_TTL):
            return None
        return hit[2].model_copy(deep=True)


def _guardar_en_cache_primera(clave: tuple, valor) -> None:  # noqa: ANN001
    from app.liga.rendimiento import _cache_ficha_version

    with _cache_primera_lock:
        _cache_primera[clave] = (_cache_ficha_version, time.monotonic(),
                                 valor.model_copy(deep=True))
        while len(_cache_primera) > 64:
            _cache_primera.pop(next(iter(_cache_primera)))


def _primera_visible(estrategias: list[EstrategiaOut]) -> EstrategiaOut | None:
    """La que Mías abre primero: en juego, apuntada y lista para apuntar (borrador con receta)."""
    orden = {"jugando": 0, "apuntada": 1, "borrador": 2}
    visibles = [e for e in estrategias if e.estado != "borrador" or e.receta_id is not None]
    return min(visibles, key=lambda e: orden.get(e.estado, 3), default=None)


def _preview_de_la_ficha(ficha, ident: Identidad, db: Session):  # noqa: ANN001, ANN202
    """La previa de la primera estrategia visible, construida desde la receta de su ficha."""
    receta = ficha.receta
    if receta is None:
        return None
    prev.require_jugador(ident=ident, db=db)
    cuerpo = PreviewSeleccionIn(
        idea=receta.idea,
        reglas=[ReglaPreviewIn(clave=r["clave"], params=r.get("params") or {})
                for r in receta.reglas],
        excluidas=list(receta.excluidas or ()), pregunta=receta.pregunta,
        pesos=receta.pesos, n_empresas=receta.n_empresas, reparto=receta.reparto,
        max_por_sector=receta.max_por_sector)
    return prev.previsualizar(cuerpo, ident=ident, solo="elegidas", db=db)


@router.get("/mias", response_model=PantallaMias)
def pantalla_mias(ident: Identidad = Depends(identidad_opcional),
                  db: Session = Depends(pantalla_db_usuario)) -> PantallaMias:
    """Mías en una petición: cuenta, estrategias, seguimiento, portada y tabla, y de la primera
    estrategia visible su ficha y su previa de elegidas (antes, dos oleadas más esperando).
    Todas las lecturas de usuario van primero, en una sola transacción; la ficha y la previa
    sueltan la conexión antes de su trabajo de sistema y CPU, y el detalle de la ventana
    (también de sistema) se cierra el último, sin que nada vuelva a pedir la sesión."""
    from app.liga.rutas import yo as funcion_yo

    yo = _parte(db, ident, funcion_yo, db=db)
    estrategias = _parte(db, ident, re_.mis_estrategias, db=db)
    alias = yo.alias if isinstance(yo, Yo) else None
    ids_ventana = None
    ventana_usuario: Any = None
    if isinstance(estrategias, list):
        # Los ids ya vienen de la parte de estrategias: la ventana no los vuelve a pedir.
        ids_ventana = [uuid.UUID(e.id) for e in sorted(
            (e for e in estrategias if e.estado in ("apuntada", "jugando")),
            key=lambda e: e.creada)]
        ventana_usuario = _parte(db, ident, re_._ventanas_de, db, ids_ventana)
    seguimiento = _parte(db, ident, seg.mis_seguimientos, db=db)
    portada = _parte(db, ident, rp.portada, db=db, ident=ident)
    clasificacion = _parte(db, ident, rp.clasificacion, temporada=None, desde=0, cuantos=50,
                           alias=alias, propias=False, db=db, ident=ident)
    ficha_primera: Any = None
    preview_primera: Any = None
    if isinstance(estrategias, list):
        primera = _primera_visible(estrategias)
        if primera is not None:
            clave_ficha = ("ficha", primera.id, ident.uid, current_locale.get())
            ficha_primera = _de_la_cache_primera(clave_ficha)
            if ficha_primera is None:
                ficha_primera = _parte(db, ident, re_.ficha, id=uuid.UUID(primera.id),
                                       ident=ident, db=db)
                if isinstance(ficha_primera, FichaOut):
                    _guardar_en_cache_primera(clave_ficha, ficha_primera)
            if isinstance(ficha_primera, FichaOut) and ficha_primera.receta is not None:
                clave_preview = ("preview", primera.id, ident.uid, current_locale.get(),
                                 ficha_primera.receta.id, ficha_primera.receta.creada.isoformat())
                preview_primera = _de_la_cache_primera(clave_preview)
                if preview_primera is None:
                    preview_primera = _parte(db, ident, _preview_de_la_ficha, ficha_primera,
                                             ident, db)
                    if isinstance(preview_primera, PreviewSeleccionOut):
                        _guardar_en_cache_primera(clave_preview, preview_primera)
    if isinstance(estrategias, list):
        ventana = (ventana_usuario if isinstance(ventana_usuario, ParteError)
                   else _parte(db, ident, re_._cerrar_ventana, db, ids_ventana, ventana_usuario))
    else:
        ventana = _parte(db, ident, re_.mi_ventana, db=db)
    return PantallaMias(
        yo=yo,
        estrategias=estrategias,
        ventana=ventana,
        seguimiento=seguimiento,
        borrador_nueva=_parte(db, ident, borradores.leer, "nueva", db=db),
        catalogo=_parte(db, ident, re_.catalogo, ampliado=True, estilos_nuevos=True),
        portada=portada,
        clasificacion=clasificacion,
        jornada=(portada.jornada_en_juego if isinstance(portada, Portada) else portada),
        ficha_primera=ficha_primera,
        preview_primera=preview_primera)


class PantallaSeguimiento(BaseModel):
    resumen: SeguimientoResumenOut | ParteError


@router.get("/seguimiento", response_model=PantallaSeguimiento)
def pantalla_seguimiento(ident: Identidad = Depends(identidad_opcional),
                         db: Session = Depends(pantalla_db_usuario)) -> PantallaSeguimiento:
    """El resumen de seguimiento de la cuenta, con su marca de cotizaciones pendientes."""
    return PantallaSeguimiento(
        resumen=_parte(db, ident, rseg.resumen_seguimiento, ident=ident, db=db))


class PantallaPrivadas(BaseModel):
    yo: Yo | ParteError
    ligas: list[LigaListaOut] | ParteError
    detalle: LigaDetalleOut | None | ParteError
    creditos: CreditosOut | ParteError


@router.get("/privadas", response_model=PantallaPrivadas)
def pantalla_privadas(liga_id: uuid.UUID | None = None,
                      ident: Identidad = Depends(identidad_opcional),
                      db: Session = Depends(pantalla_db_usuario)) -> PantallaPrivadas:
    """Las ligas privadas de la cuenta y, si se pide una, su detalle."""
    from app.liga.rutas import yo as funcion_yo

    return PantallaPrivadas(
        yo=_parte(db, ident, funcion_yo, db=db),
        ligas=_parte(db, ident, rligas.mis_ligas, ident=ident, db=db),
        detalle=(_parte(db, ident, rligas.ver_liga, id=liga_id, ident=ident, db=db)
                 if liga_id is not None else None),
        creditos=_parte(db, ident, rligas.creditos, desde=0, cuantos=20, db=db))


class PantallaCuenta(BaseModel):
    yo: Yo | ParteError
    avisos: ListaAvisosOut | ParteError
    creditos: CreditosOut | ParteError
    primeros_pasos: PrimerosPasos | ParteError


@router.get("/cuenta", response_model=PantallaCuenta)
def pantalla_cuenta(ident: Identidad = Depends(identidad_opcional),
                    db: Session = Depends(pantalla_db_usuario)) -> PantallaCuenta:
    """La cuenta en una petición: datos, avisos, créditos y primeros pasos."""
    from app.liga.rutas import primeros_pasos as funcion_primeros
    from app.liga.rutas import yo as funcion_yo

    return PantallaCuenta(
        yo=_parte(db, ident, funcion_yo, db=db),
        avisos=_parte(db, ident, ravisos.lista, _ident=ident, db=db),
        creditos=_parte(db, ident, rligas.creditos, desde=0, cuantos=20, db=db),
        primeros_pasos=_parte(db, ident, funcion_primeros, db=db))


class PantallaFicha(BaseModel):
    ficha: FichaOut | ParteError
    dia: DiaFichaOut | ParteError


@router.get("/ficha/{id}", response_model=PantallaFicha)
def pantalla_ficha(id: uuid.UUID, ident: Identidad = Depends(identidad_opcional),
                   db: Session = Depends(pantalla_db_usuario)) -> PantallaFicha:
    """La ficha de una estrategia con su intradía, en una sesión y una transacción.
    La ficha va primero: su fila y su base son las mismas que el dia vuelve a pedir."""
    clave_ficha = ("ficha", str(id), ident.uid, current_locale.get())
    ficha = _de_la_cache_primera(clave_ficha)
    fila_ficha = base_ficha = None
    if ficha is None:
        completa = _parte(db, ident, re_._ficha_completa, id, ident, db)
        if isinstance(completa, tuple):
            ficha, fila_ficha, base_ficha, _pro = completa
            if isinstance(ficha, FichaOut):
                _guardar_en_cache_primera(clave_ficha, ficha)
        else:
            ficha = completa
    clave_dia = ("dia", str(id), ident.uid, current_locale.get())
    dia = _de_la_cache_primera(clave_dia)
    if dia is None:
        tickers = None
        if base_ficha is not None and base_ficha[1]:
            tickers = (sorted(base_ficha[2]), min(r[0] for r in base_ficha[1]), base_ficha)
        dia = _parte(db, ident, re_._ficha_dia_interna, id, ident, db,
                     fila_precargada=fila_ficha, tickers_precargados=tickers)
        if isinstance(dia, DiaFichaOut):
            _guardar_en_cache_primera(clave_dia, dia)
    return PantallaFicha(ficha=ficha, dia=dia)


class PantallaEditar(BaseModel):
    """El editor de una estrategia en una petición: la suya con su receta, su ventana
    (salvo que el cliente ya la traiga fresca) y la previa de la receta guardada."""

    estrategia: EstrategiaOut
    receta: RecetaOut | None
    ventana: list[VentanaOut] | ParteError | None
    preview: PreviewSeleccionOut | None | ParteError


def _preview_editar(receta: RecetaOut, ident: Identidad, db: Session):  # noqa: ANN202
    """La previa de la receta guardada tal cual la calcula el editor web: sin idea (no cambia
    el resultado) y con muro, sobre la imagen global de referencia."""
    prev.require_jugador(ident=ident, db=db)
    cuerpo = PreviewSeleccionIn(
        idea=None,
        reglas=[ReglaPreviewIn(clave=r["clave"], params=r.get("params") or {})
                for r in receta.reglas],
        excluidas=list(receta.excluidas or ()), pregunta=receta.pregunta,
        pesos=receta.pesos, n_empresas=receta.n_empresas, reparto=receta.reparto,
        max_por_sector=receta.max_por_sector, muro=True)
    return prev.previsualizar(cuerpo, ident=ident, db=db)


@router.get("/editar/{id}", response_model=PantallaEditar)
def pantalla_editar(id: uuid.UUID, sin_ventana: bool = False,
                    ident: Identidad = Depends(identidad_opcional),
                    db: Session = Depends(pantalla_db_usuario)) -> PantallaEditar:
    """El editor de una estrategia propia: estrategia y receta en una lectura, su ventana
    y la previa de la receta guardada. Ajenas (aunque publicadas) e inexistentes: 404."""
    estrategia, receta = re_._con_receta(db, id)
    ventana: Any = None
    ventana_usuario: Any = None
    if not sin_ventana:
        ventana_usuario = _parte(db, ident, re_._ventana_usuario, db)
        if isinstance(ventana_usuario, ParteError):
            ventana = ventana_usuario
    preview = (_parte(db, ident, _preview_editar, receta, ident, db)
               if receta is not None else None)
    if not sin_ventana and not isinstance(ventana, ParteError):
        ventana = _parte(db, ident, re_._cerrar_ventana, db,
                         ventana_usuario[0], ventana_usuario[1])
    return PantallaEditar(estrategia=estrategia, receta=receta, ventana=ventana, preview=preview)
