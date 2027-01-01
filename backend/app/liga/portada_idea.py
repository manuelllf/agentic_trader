"""Endpoint público de ideas en la portada: sin cuenta, caché acotada y control estricto de bots.
Reutiliza el núcleo de `ia.propuesta` y la evaluación exacta de `portada_demo`."""

from __future__ import annotations

import ipaddress
import logging
import threading
import time
import unicodedata
from collections import OrderedDict
from urllib.parse import urlparse

from fastapi import HTTPException, Request, Response
from pydantic import BaseModel, ConfigDict, Field, field_validator

from app.config import settings
from app.i18n import MESSAGES, current_locale, resolve_locale
from app.liga import acceso, estrategias, portada_demo, turnstile
from app.liga.ia import comun, propuesta
from app.liga.motor.catalogo import regla_de
from app.liga.motor.seleccion import Receta

logger = logging.getLogger("app.liga.portada_idea")

ACTION_TURNSTILE = "idea_portada"
MAX_CACHE = 500
MAX_CLIENTES = 10_000
TOPE_CLIENTE_MINUTO = 3
TOPE_CLIENTE_HORA = 10
TOPE_CLIENTE_DIA = 20
TOPE_GLOBAL_MINUTO = 20
MAX_GLOBAL_EN_VUELO = 4
_NO_STORE = {"Cache-Control": "no-store"}
_RECHAZO_NO_DISPONIBLE = {"codigo": "idea_no_disponible"}
_RECHAZO_FRECUENCIA = {"codigo": "demasiadas_peticiones"}
_PESOS_EQUILIBRADOS = {"negocio": 25, "precio": 25, "deuda": 25, "pronto": 25, "pregunta": 0}


def _limpiar_frase(texto: str) -> str:
    sin_control = "".join(" " if unicodedata.category(c)[0] == "C" else c for c in texto)
    return " ".join(sin_control.split())


class IdeaIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    frase: str = Field(max_length=propuesta.LARGO_FRASE)
    turnstile: str | None = Field(default=None, max_length=2048)

    @field_validator("frase")
    @classmethod
    def _validar_frase(cls, valor: str) -> str:
        limpia = _limpiar_frase(valor)
        if len(limpia) < 3 or len(limpia) > propuesta.LARGO_FRASE:
            raise ValueError("La frase debe tener entre 3 y 300 caracteres.")
        return limpia


class ReglaIdeaOut(BaseModel):
    clave: str
    titulo: str
    detalle: str
    params: dict = Field(default_factory=dict)
    fragmento: str | None = None


class IdeaOut(BaseModel):
    frase: str
    reglas: list[ReglaIdeaOut]
    sin_aplicar: list[str]
    total: int
    pasan: int
    elegidas: list[portada_demo.Cinco]
    mapa: str


def clave_cliente(ip_raw: str) -> str:
    """Agrupa IPv6 por /64 y normaliza direcciones IPv4 mapeadas a IPv4."""
    texto = ip_raw.strip()
    try:
        ip = ipaddress.ip_address(texto)
    except ValueError:
        return texto or "?"
    if isinstance(ip, ipaddress.IPv6Address):
        if ip.ipv4_mapped is not None:
            return str(ip.ipv4_mapped)
        return str(ipaddress.ip_network(f"{ip}/64", strict=False))
    return str(ip)


class _ControlClientes:
    """Límites por cliente acotados en memoria; lleno nunca expulsa clientes activos."""

    def __init__(self, max_claves: int = MAX_CLIENTES) -> None:
        self._max_claves = max_claves
        self._ventanas: tuple[tuple[str, int, int, dict[str, list[float]]], ...] = (
            ("limite_minuto", TOPE_CLIENTE_MINUTO, 60, {}),
            ("limite_hora", TOPE_CLIENTE_HORA, 3600, {}),
            ("limite_dia", TOPE_CLIENTE_DIA, 86400, {}),
        )
        self._en_vuelo: set[str] = set()
        self._ultimo_barrido = 0.0
        self._lock = threading.Lock()

    def _podar(self, ahora: float, forzar: bool = False) -> None:
        if not forzar and ahora - self._ultimo_barrido < 60:
            return
        for _motivo, _tope, ventana, tabla in self._ventanas:
            corte = ahora - ventana
            for k in [c for c, hits in tabla.items() if not hits or hits[-1] <= corte]:
                del tabla[k]
        self._ultimo_barrido = ahora

    def entrar(self, clave: str) -> str | None:
        ahora = time.monotonic()
        with self._lock:
            self._podar(ahora)
            if clave in self._en_vuelo:
                return "cliente_en_vuelo"
            # Si alguna ventana está llena para un cliente nuevo, primero se poda todo.
            if any(clave not in t and len(t) >= self._max_claves for _, _, _, t in self._ventanas):
                self._podar(ahora, forzar=True)
            for _motivo, _tope, _ventana, tabla in self._ventanas:
                if clave not in tabla and len(tabla) >= self._max_claves:
                    return "clientes_lleno"
            listas: list[tuple[dict[str, list[float]], list[float]]] = []
            for motivo, tope, ventana, tabla in self._ventanas:
                corte = ahora - ventana
                vivos = [h for h in tabla.get(clave, []) if h > corte]
                if len(vivos) >= tope:
                    if vivos:
                        tabla[clave] = vivos
                    else:
                        tabla.pop(clave, None)
                    return motivo
                listas.append((tabla, vivos))
            for tabla, vivos in listas:
                vivos.append(ahora)
                tabla[clave] = vivos
            self._en_vuelo.add(clave)
            return None

    def salir(self, clave: str) -> None:
        with self._lock:
            self._en_vuelo.discard(clave)

    def reiniciar(self) -> None:
        with self._lock:
            for _motivo, _tope, _ventana, tabla in self._ventanas:
                tabla.clear()
            self._en_vuelo.clear()
            self._ultimo_barrido = 0.0


class _ControlGlobal:
    """Tope global del sitio: 20 llamadas por minuto y 4 en vuelo."""

    def __init__(self, tope_minuto: int = TOPE_GLOBAL_MINUTO,
                 max_en_vuelo: int = MAX_GLOBAL_EN_VUELO) -> None:
        self._tope_minuto = tope_minuto
        self._max_en_vuelo = max_en_vuelo
        self._golpes: list[float] = []
        self._en_vuelo = 0
        self._lock = threading.Lock()

    def _podar(self, ahora: float) -> None:
        corte = ahora - 60
        self._golpes = [t for t in self._golpes if t > corte]

    def entrar(self) -> str | None:
        ahora = time.monotonic()
        with self._lock:
            self._podar(ahora)
            if self._en_vuelo >= self._max_en_vuelo:
                return "global_en_vuelo"
            if len(self._golpes) >= self._tope_minuto:
                return "global_minuto"
            self._golpes.append(ahora)
            self._en_vuelo += 1
            return None

    def consumir_repaso(self) -> bool:
        ahora = time.monotonic()
        with self._lock:
            self._podar(ahora)
            if len(self._golpes) >= self._tope_minuto:
                return False
            self._golpes.append(ahora)
            return True

    def salir(self) -> None:
        with self._lock:
            self._en_vuelo = max(0, self._en_vuelo - 1)

    def reiniciar(self) -> None:
        with self._lock:
            self._golpes.clear()
            self._en_vuelo = 0


class _CacheIdeas:
    def __init__(self, max_entradas: int = MAX_CACHE) -> None:
        self._max_entradas = max_entradas
        self._datos: OrderedDict[tuple[str, str, int], IdeaOut] = OrderedDict()
        self._lock = threading.Lock()

    def obtener(self, clave: tuple[str, str, int]) -> IdeaOut | None:
        with self._lock:
            valor = self._datos.get(clave)
            if valor is not None:
                self._datos.move_to_end(clave)
            return valor

    def guardar(self, clave: tuple[str, str, int], valor: IdeaOut) -> None:
        with self._lock:
            self._datos[clave] = valor
            self._datos.move_to_end(clave)
            while len(self._datos) > self._max_entradas:
                self._datos.popitem(last=False)

    def reiniciar(self) -> None:
        with self._lock:
            self._datos.clear()


_control_clientes = _ControlClientes()
_control_global = _ControlGlobal()
_cache = _CacheIdeas()
_rechazos_lock = threading.Lock()
_rechazos: dict[str, int] = {}

_RETRY_POR_MOTIVO = {
    "cliente_en_vuelo": "5",
    "clientes_lleno": "60",
    "limite_minuto": "60",
    "limite_hora": "3600",
    "limite_dia": "86400",
}


def _registrar_rechazo(motivo: str) -> None:
    with _rechazos_lock:
        total = _rechazos.get(motivo, 0) + 1
        _rechazos[motivo] = total
    logger.info("portada.idea rechazo=%s total=%d", motivo, total)


def _no_disponible(motivo: str) -> HTTPException:
    _registrar_rechazo(motivo)
    return HTTPException(503, detail=_RECHAZO_NO_DISPONIBLE, headers=_NO_STORE)


def _motivo_presupuesto(razon: str) -> str:
    if razon == comun.RAZON_TOPE_DIA:
        return "presupuesto_dia"
    if razon == comun.RAZON_TOPE:
        return "presupuesto_mes"
    if razon == comun.RAZON_SIN_TOPE:
        return "sin_tope"
    return "no_disponible"


def _hostnames_portada() -> set[str] | None:
    host = urlparse(settings.url_publica).hostname
    return {host} if host else None


def _titulo_regla(clave: str, idioma: str) -> str:
    regla = regla_de(clave)
    if regla is None:
        return clave
    if idioma == "en":
        if regla.titulo_en:
            return regla.titulo_en
        clave_i18n = f"liga_catalogo_regla_{clave}"
        if clave_i18n in MESSAGES["en"]:
            return MESSAGES["en"][clave_i18n]
    return regla.titulo


def reiniciar_estado_para_pruebas() -> None:
    _control_clientes.reiniciar()
    _control_global.reiniciar()
    _cache.reiniciar()
    with _rechazos_lock:
        _rechazos.clear()


def responder_idea(body: IdeaIn, request: Request, response: Response) -> IdeaOut:
    """Atiende una idea anónima sin retener ninguna conexión de BD durante el proveedor."""
    response.headers["Cache-Control"] = "no-store"
    idioma = resolve_locale(request.headers.get("accept-language"))
    ip_real = acceso.ip_cliente(request)
    cliente = clave_cliente(ip_real)

    motivo_cliente = _control_clientes.entrar(cliente)
    if motivo_cliente is not None:
        _registrar_rechazo(motivo_cliente)
        raise HTTPException(
            429,
            detail=_RECHAZO_FRECUENCIA,
            headers={**_NO_STORE, "Retry-After": _RETRY_POR_MOTIVO[motivo_cliente]},
        )

    try:
        try:
            contexto = estrategias.contexto_de_referencia()
        except Exception as exc:
            raise _no_disponible("sin_datos") from exc

        clave_cache = (body.frase.lower(), idioma, contexto.foto_id)
        cacheada = _cache.obtener(clave_cache)
        if cacheada is not None:
            return cacheada

        if not settings.turnstile_secret_key:
            raise _no_disponible("turnstile_sin_clave")
        try:
            turnstile.verificar(
                body.turnstile, ip_real,
                action=ACTION_TURNSTILE, hostnames=_hostnames_portada(),
            )
        except HTTPException as exc:
            motivo_ts = "turnstile_invalido" if exc.status_code == 403 else "turnstile_error"
            _registrar_rechazo(motivo_ts)
            raise HTTPException(exc.status_code, detail=exc.detail, headers=_NO_STORE) from exc

        motivo_global = _control_global.entrar()
        if motivo_global is not None:
            raise _no_disponible(motivo_global)

        try:
            razon = comun.reservar_presupuesto("portada", comun.RESERVA_PORTADA_USD)
            if razon is not None:
                raise _no_disponible(_motivo_presupuesto(razon))

            llamada: comun.LlamadaIA | None = None
            token_idioma = current_locale.set(idioma)
            try:
                foto = {e.ticker: e.nombre or e.ticker for e in contexto.empresas}
                prop, llamada, fallo = propuesta.interpretar_portada(
                    body.frase, foto, permitir_repaso=_control_global.consumir_repaso)
            finally:
                current_locale.reset(token_idioma)
                # Sin coste apuntado la reserva no se libera: un fallo nunca deja gastar de más.
                if llamada is not None:
                    try:
                        comun.registrar_llamada(
                            finalidad="portada", usuario_id=None, llamada=llamada)
                        comun.liberar_reserva("portada", comun.RESERVA_PORTADA_USD)
                    except Exception:
                        logger.exception("portada.idea no pudo registrar el coste")
        finally:
            _control_global.salir()

        if fallo:
            raise _no_disponible("proveedor_fallo")

        ordenadas = portada_demo.ordenadas_de(contexto)
        if prop.reglas:
            receta = Receta(
                reglas=[{"clave": r.clave, "params": r.params} for r in prop.reglas],
                pesos=dict(_PESOS_EQUILIBRADOS),
                n_empresas=portada_demo.MAX_ELEGIDAS,
                reparto="igual",
                max_por_sector=2,
            )
            pasan, mapa, elegidas, _preparadas = portada_demo.evaluar_receta(
                ordenadas, contexto, receta)
        else:
            pasan, mapa, elegidas = 0, "", []

        salida = IdeaOut(
            frase=body.frase,
            reglas=[
                ReglaIdeaOut(
                    clave=r.clave,
                    titulo=_titulo_regla(r.clave, idioma),
                    detalle=r.detalle,
                    params=r.params,
                    fragmento=r.fragmento,
                )
                for r in prop.reglas
            ],
            sin_aplicar=prop.sin_aplicar,
            total=len(ordenadas),
            pasan=pasan,
            elegidas=elegidas,
            mapa=mapa,
        )
        _cache.guardar(clave_cache, salida)
        return salida
    finally:
        _control_clientes.salir(cliente)
