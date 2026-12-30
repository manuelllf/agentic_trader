"""API pública del acertijo diario y su suscripción."""

import logging
import threading
from datetime import date
from typing import Any, Literal

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from pydantic import BaseModel, Field, field_validator
from sqlalchemy import text
from sqlalchemy.orm import Session

from app import correo, correo_plantilla
from app.criptico import logica
from app.i18n import translate
from app.liga import acceso
from app.liga.db import db_anon

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/criptico", tags=["criptico"])
_limite = acceso.LimiteFrecuencia(tope=10, ventana_s=15 * 60)
# Resultados grabados por IP: 5 en cada acertijo y 30 en total al día, entre ambas rutas.
# El exceso no inserta ni cambia la respuesta; validar va antes para no gastar cuota en falso.
_limite_resultado_acertijo = acceso.LimiteFrecuencia(tope=5, ventana_s=24 * 60 * 60)
_limite_resultado_ip = acceso.LimiteFrecuencia(tope=30, ventana_s=24 * 60 * 60)
_candado_resultados = threading.Lock()
Idioma = Literal["es", "en"]


class Segmento(BaseModel):
    texto: str
    papel: Literal["def", "ind", "mat"] | None


class Ayudas(BaseModel):
    definicion: str = Field(alias="def")
    ind: str
    mat: str


class Acertijo(BaseModel):
    id: int
    idioma: Idioma
    numero: int
    fecha: date
    nivel: Literal["facil", "media", "dificil"]
    pista: list[Segmento]
    longitud: int
    ayudas: Ayudas
    media: float | None
    n_media: int | None


class Detalle(BaseModel):
    respuesta: str
    palabra: str
    resolucion: str
    concepto: str
    ejemplo: str
    regla_catalogo: str | None


class HoyOut(BaseModel):
    acertijo: Acertijo


class NumeroOut(HoyOut):
    detalle: Detalle | None = None


class LetrasIn(BaseModel):
    letras: str

    @field_validator("letras", mode="before")
    @classmethod
    def validar(cls, valor: Any) -> str:
        if not isinstance(valor, str):
            raise HTTPException(422, "criptico_letras_invalidas")
        return valor


class ResultadoIn(BaseModel):
    ayudas_usadas: int

    @field_validator("ayudas_usadas", mode="before")
    @classmethod
    def validar(cls, valor: Any) -> int:
        if type(valor) is not int or not 0 <= valor <= logica.MAX_AYUDAS:
            raise HTTPException(422, "criptico_ayudas_invalidas")
        return valor


class VacioIn(BaseModel):
    pass


class LetraOut(BaseModel):
    letra: str


class ComprobarOut(BaseModel):
    correcta: bool
    detalle: Detalle | None


class SolucionOut(BaseModel):
    detalle: Detalle


class SuscripcionIn(BaseModel):
    email: str
    idioma: Idioma


class OkOut(BaseModel):
    ok: bool


def _correo_confirmacion(destino: str, idioma: str, alta: str, baja: str) -> None:
    # Los enlaces van a las páginas de la web, que llaman a la API con el token.
    pagina = "/en/criptico" if idioma == "en" else "/criptico"
    confirmar = "/confirm" if idioma == "en" else "/confirmar"
    baja_ruta = "/unsubscribe" if idioma == "en" else "/baja"
    asunto = translate("criptico_confirmar_asunto", locale=idioma)
    texto, html = correo_plantilla.render(
        idioma=idioma, asunto=asunto, intro=translate("criptico_confirmar_intro", locale=idioma),
        enlace_texto=translate("criptico_confirmar_enlace", locale=idioma),
        ruta=pagina + confirmar + "?token=" + alta,
        pie=translate("criptico_confirmar_pie", locale=idioma),
        ajustes_texto=translate("criptico_confirmar_baja", locale=idioma),
        ajustes_ruta=pagina + baja_ruta + "?token=" + baja,
        legal_texto=translate("correo_legal", locale=idioma))
    if not correo.enviar(destino, asunto, texto, html):
        logger.warning("No se pudo enviar la confirmación del acertijo")


@router.get("/hoy", response_model=HoyOut)
def hoy(idioma: Idioma = "es", db: Session = Depends(db_anon)) -> dict:
    return {"acertijo": logica.leer_publicado(db, idioma)}


class IndiceOut(BaseModel):
    numero: int
    fecha: date
    nivel: Literal["facil", "media", "dificil"]
    longitud: int
    pista: list[Segmento]


class ProximoOut(BaseModel):
    fecha: date


@router.get("/indice", response_model=list[IndiceOut])
def indice(idioma: Idioma = "es", db: Session = Depends(db_anon)) -> list[dict]:
    filas = db.execute(text("""
        select numero, dia as fecha, nivel, longitud, pista from criptico.acertijos
        where idioma = :idioma and estado = 'publicado' and dia <= :hoy
        order by numero asc
    """), {"idioma": idioma, "hoy": logica.hoy_madrid()}).mappings().all()
    return [dict(fila) for fila in filas]


@router.get("/proximo", response_model=ProximoOut)
def proximo(idioma: Idioma = "es", db: Session = Depends(db_anon)) -> dict:
    fecha = db.execute(text("select criptico.fecha_proximo(:idioma)"), {"idioma": idioma}).scalar()
    if fecha is None:
        raise HTTPException(404, "criptico_sin_publicar")
    return {"fecha": fecha}


@router.get("/numero/{numero}", response_model=NumeroOut, response_model_exclude_unset=True)
def numero(numero: int, idioma: Idioma = "es", db: Session = Depends(db_anon)) -> dict:
    acertijo = logica.leer_publicado(db, idioma, numero=numero)
    salida = {"acertijo": acertijo}
    if acertijo["fecha"] < logica.hoy_madrid():
        salida["detalle"] = logica.leer_detalle(acertijo["id"])
    return salida


@router.post("/suscripcion", status_code=202, response_model=OkOut)
def suscripcion(body: SuscripcionIn, request: Request, db: Session = Depends(db_anon)) -> dict:
    if _limite.permitido(acceso.ip_cliente(request)):
        enviar, alta, baja = logica.alta_suscripcion(db, body.email, body.idioma)
        if enviar:
            _correo_confirmacion(body.email.strip().lower(), body.idioma, alta, baja)
    return {"ok": True}


@router.get("/suscripcion/confirmar", response_model=OkOut)
def confirmar(token: str, db: Session = Depends(db_anon)) -> dict:
    return {"ok": logica.confirmar_suscripcion(db, token)}


@router.get("/suscripcion/baja", response_model=OkOut)
def baja(token: str, db: Session = Depends(db_anon)) -> dict:
    return {"ok": logica.baja_suscripcion(db, token)}


@router.post("/{id}/letra", response_model=LetraOut)
def letra(id: int, body: VacioIn, db: Session = Depends(db_anon)) -> dict:
    logica.exigir_publicado(db, id)
    return {"letra": logica.leer_detalle(id)["respuesta"][0]}


@router.post("/{id}/comprobar", response_model=ComprobarOut)
def comprobar(id: int, body: LetrasIn, db: Session = Depends(db_anon)) -> dict:
    logica.exigir_publicado(db, id)
    detalle = logica.leer_detalle(id)
    correcta = logica.comprobar(body.letras, detalle["respuesta"])
    return {"correcta": correcta, "detalle": detalle if correcta else None}


def _registrar_si_cabe(db: Session, request: Request, id: int, ayudas_usadas: int,
                       solucion_vista: bool) -> None:
    # Un solo candado para mirar las dos cuotas e insertar: dos peticiones a la vez
    # no pueden colarse las dos en el último hueco libre de la misma IP.
    logica.validar_resultado(db, id, ayudas_usadas)
    ip = acceso.ip_cliente(request)
    clave = f"{ip}:{id}"
    with _candado_resultados:
        if not _limite_resultado_acertijo.puede(clave):
            return
        if not _limite_resultado_ip.puede(ip):
            return
        logica.insertar_resultado(db, id, ayudas_usadas, solucion_vista)
        _limite_resultado_acertijo.anotar(clave)
        _limite_resultado_ip.anotar(ip)


@router.post("/{id}/resuelto", status_code=204)
def resuelto(id: int, body: ResultadoIn, request: Request,
             db: Session = Depends(db_anon)) -> Response:
    _registrar_si_cabe(db, request, id, body.ayudas_usadas, False)
    return Response(status_code=204)


@router.post("/{id}/solucion", response_model=SolucionOut)
def solucion(id: int, body: ResultadoIn, request: Request,
             db: Session = Depends(db_anon)) -> dict:
    detalle = logica.leer_detalle(id)
    _registrar_si_cabe(db, request, id, body.ayudas_usadas, True)
    return {"detalle": detalle}
