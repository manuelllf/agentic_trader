"""Entrar con el nombre de usuario. El backend busca el correo y pide la sesión a Supabase Auth:
el correo nunca sale del servidor. Alias inexistente y contraseña mala responden igual (mismo
error y el mismo viaje a Supabase), así que desde fuera no se puede saber qué alias existen."""

from __future__ import annotations

import logging
import re
import threading
import time
import uuid
from collections.abc import Callable, Iterator

import httpx
from fastapi import Depends, HTTPException, Request
from sqlalchemy import text

from app.config import settings
from app.db import SessionLocal
from app.liga.auth import Identidad, require_jugador

logger = logging.getLogger(__name__)

_ALIAS = re.compile(r"^[a-z0-9_.]{3,20}$")
_MAL = "El usuario o la contraseña no coinciden. Revísalos y prueba otra vez."


class LimiteFallos:
    """Solo cuentan los fallos: N por IP y, si se pide, N por alias en la ventana.
    Sin `por_alias` el tope global bloquea a todos; con alias solo avisa una vez por ventana."""

    def __init__(self, por_ip: int, global_: int, ventana_s: int,
                 por_alias: int | None = None, max_claves_alias: int = 10_000) -> None:
        self.por_ip, self.global_, self.ventana_s = por_ip, global_, ventana_s
        self.por_alias, self.max_claves_alias = por_alias, max_claves_alias
        self._fallos: dict[str, list[float]] = {}
        self._fallos_alias: dict[str, list[float]] = {}
        self._aviso_global_hecho = False
        self._lock = threading.Lock()

    def _podar(self, ahora: float) -> None:
        corte = ahora - self.ventana_s
        for fallos in (self._fallos, self._fallos_alias):
            for clave in list(fallos):
                vivos = [t for t in fallos[clave] if t > corte]
                if vivos:
                    fallos[clave] = vivos
                else:
                    del fallos[clave]

    def _espera_para(self, fallos: list[float], tope: int, ahora: float) -> int:
        if len(fallos) >= tope:
            return max(1, int(fallos[0] + self.ventana_s - ahora) + 1)
        return 0

    def espera(self, ip: str, alias: str | None = None) -> int:
        """Segundos de bloqueo de esta IP o de este alias (0 = puede intentarlo)."""
        ahora = time.time()
        with self._lock:
            self._podar(ahora)
            espera = self._espera_para(self._fallos.get(ip, []), self.por_ip, ahora)
            if alias is not None and self.por_alias is not None:
                espera = max(espera, self._espera_para(
                    self._fallos_alias.get(alias, []), self.por_alias, ahora))
            if self.por_alias is None:
                todos = [t for v in self._fallos.values() for t in v]
                if len(todos) >= self.global_:
                    espera = max(espera, self._espera_para(sorted(todos), self.global_, ahora))
            return espera

    def _apuntar_alias(self, alias: str, ahora: float) -> None:
        # Si el diccionario está lleno sale el alias con menos fallos vivos: inundarlo
        # con alias de un fallo no borra a la víctima, que ya acumula muchos.
        if alias not in self._fallos_alias and len(self._fallos_alias) >= self.max_claves_alias:
            victima = min(self._fallos_alias,
                          key=lambda a: (len(self._fallos_alias[a]), self._fallos_alias[a][-1]))
            del self._fallos_alias[victima]
        self._fallos_alias.setdefault(alias, []).append(ahora)

    def fallo(self, ip: str, alias: str | None = None) -> None:
        ahora = time.time()
        with self._lock:
            self._podar(ahora)
            self._fallos.setdefault(ip, []).append(ahora)
            if alias is not None and self.por_alias is not None:
                self._apuntar_alias(alias, ahora)
            if self.por_alias is not None:
                total = sum(len(v) for v in self._fallos.values())
                if total > self.global_ and not self._aviso_global_hecho:
                    logger.warning("Muchos fallos de entrada con alias en la ventana actual")
                    self._aviso_global_hecho = True
                elif total <= self.global_:
                    self._aviso_global_hecho = False

    def acierto(self, ip: str) -> None:
        # Solo limpia la IP: el contador del alias sigue, porque volver a acertar
        # no debe borrar un ataque repartido entre muchas IP.
        with self._lock:
            self._fallos.pop(ip, None)


# El tope global solo avisa: bloquear a todo el mundo permitiría cerrar la puerta
# a todos los usuarios con fallos desde unas pocas IP.
limite = LimiteFallos(por_ip=5, global_=50, ventana_s=15 * 60, por_alias=20)


class LimiteFrecuencia:
    """Como mucho `tope` llamadas por `ventana_s` segundos y clave (aquí, el usuario). En
    memoria: vale mientras la liga sea un solo proceso (plan §11)."""

    def __init__(self, tope: int, ventana_s: int, max_claves: int = 10_000) -> None:
        self.tope, self.ventana_s, self.max_claves = tope, ventana_s, max_claves
        self._golpes: dict[str, list[float]] = {}
        self._barrido = 0.0
        self._lock = threading.Lock()

    def _preparar(self, clave: str, ahora: float) -> list[float]:
        # Con el candado puesto: barre caducadas y acota claves; devuelve los golpes vivos.
        corte = ahora - self.ventana_s
        if ahora - self._barrido >= self.ventana_s:
            # Sin esto cada IP o uid que pasó una vez se quedaría en el dict para siempre.
            self._golpes = {k: v for k, v in self._golpes.items() if v and v[-1] > corte}
            self._barrido = ahora
        if len(self._golpes) >= self.max_claves and clave not in self._golpes:
            # Tope duro contra miles de claves distintas dentro de una misma ventana.
            self._golpes.pop(next(iter(self._golpes)))
        vivos = [t for t in self._golpes.get(clave, []) if t > corte]
        self._golpes[clave] = vivos
        return vivos

    def permitido(self, clave: str) -> bool:
        ahora = time.monotonic()    # el reloj de pared salta con NTP; este no
        with self._lock:
            vivos = self._preparar(clave, ahora)
            if len(vivos) >= self.tope:
                return False
            vivos.append(ahora)
            self._golpes[clave] = vivos
            return True

    def puede(self, clave: str) -> bool:
        # Solo mira, sin gastar: quien llama valida antes y anota solo si cabe.
        ahora = time.monotonic()
        with self._lock:
            corte = ahora - self.ventana_s
            vivos = [t for t in self._golpes.get(clave, []) if t > corte]
            if clave in self._golpes:
                self._golpes[clave] = vivos
            return len(vivos) < self.tope

    def anotar(self, clave: str) -> None:
        ahora = time.monotonic()
        with self._lock:
            vivos = self._preparar(clave, ahora)
            vivos.append(ahora)
            self._golpes[clave] = vivos


class LimiteSimultaneas:
    """Peticiones caras (bucles de llamadas a la IA) en marcha a la vez: una por usuario y `total`
    en todo el servidor. Cada una tiene una conexión de BD y un hilo ocupados durante minutos; sin
    tope, unas pocas bastan para dejar sin conexiones al resto. En memoria: un solo proceso."""

    def __init__(self, total: int) -> None:
        self.total = total
        self._activas: set[str] = set()
        self._lock = threading.Lock()

    def entrar(self, clave: str) -> None:
        with self._lock:
            if clave in self._activas:
                raise HTTPException(429, "Ya tienes una petición de IA en marcha. Espera a que "
                                         "termine.")
            if len(self._activas) >= self.total:
                raise HTTPException(503, "Hay mucha gente usando la IA ahora mismo. Prueba en "
                                         "un momento.", headers={"Retry-After": "20"})
            self._activas.add(clave)

    def salir(self, clave: str) -> None:
        with self._lock:
            self._activas.discard(clave)


ia_en_marcha = LimiteSimultaneas(total=8)


def ocupar_ia(ident: Identidad = Depends(require_jugador)) -> Iterator[None]:
    """Dependencia de las rutas que encadenan llamadas a la IA (probar con pregunta, convertir,
    leer la cartera): solo cuentas activas y, mientras dura la petición, ese usuario no puede
    lanzar otra."""
    ia_en_marcha.entrar(ident.uid)
    try:
        yield
    finally:
        ia_en_marcha.salir(ident.uid)


def ip_cliente(request: Request) -> str:
    """IP que anotó el último proxy de confianza; el resto de la cabecera lo escribe el cliente."""
    cabecera = request.headers.get("x-forwarded-for", "")
    partes = [p.strip() for p in cabecera.split(",") if p.strip()]
    if partes:
        return partes[-min(max(settings.proxies_confiables, 1), len(partes))]
    return request.client.host if request.client else "?"


def limite_por_ip(tope: int, ventana_s: int = 60) -> Callable[[Request], None]:
    """Dependencia de FastAPI para rutas públicas: como mucho `tope` peticiones por IP real y
    `ventana_s` segundos (memoria del proceso, un solo proceso en Railway); pasado el tope, 429.
    Cada llamada crea su propio contador: se declara una vez por ruta con el tope que toque."""
    contador = LimiteFrecuencia(tope, ventana_s)

    def dependencia(request: Request) -> None:
        if not contador.permitido(ip_cliente(request)):
            raise HTTPException(429, detail={"codigo": "demasiadas_peticiones"},
                                headers={"Retry-After": str(ventana_s)})

    return dependencia


def _email_de(alias: str) -> str | None:
    """Servicio de sistema acotado: solo resuelve alias → correo para entrar."""
    with SessionLocal() as db:
        return db.execute(text(
            "select u.email from liga.perfiles p join auth.users u on u.id = p.id "
            "where p.alias = :a"), {"a": alias}).scalar()


def _pedir_sesion(email: str, clave: str) -> dict | None:
    if not settings.supabase_url or not settings.supabase_publishable_key:
        raise HTTPException(503, "Las cuentas de usuario todavía no están activas.")
    try:
        r = httpx.post(
            settings.supabase_url.rstrip("/") + "/auth/v1/token?grant_type=password",
            headers={"apikey": settings.supabase_publishable_key},
            json={"email": email, "password": clave}, timeout=10)
    except httpx.HTTPError as e:
        raise HTTPException(503, "No se pudo entrar ahora. Prueba en un momento.") from e
    if r.status_code == 429:
        raise HTTPException(429, "Demasiados intentos. Espera unos minutos.")
    if r.status_code >= 500:
        logger.warning("Supabase Auth respondió %s al entrar por alias", r.status_code)
        raise HTTPException(503, "No se pudo entrar ahora. Prueba en un momento.")
    return r.json() if r.status_code == 200 else None




def entrar_con_alias(usuario: str, clave: str, ip: str) -> dict:
    alias = usuario.strip().lower()
    espera = limite.espera(ip, alias)
    if espera:
        raise HTTPException(429, "Demasiados intentos fallidos. Espera unos minutos.",
                            headers={"Retry-After": str(espera)})
    email = _email_de(alias) if _ALIAS.fullmatch(alias) else None
    # Sin alias también se pregunta a Supabase: mismo tiempo de respuesta que con uno real.
    sesion = _pedir_sesion(email or f"{uuid.uuid4().hex}@no-existe.invalid", clave)
    if not email or sesion is None:
        limite.fallo(ip, alias)
        raise HTTPException(401, _MAL)
    limite.acierto(ip)
    return {"access_token": sesion["access_token"], "refresh_token": sesion["refresh_token"]}
