"""Cada ruta de la liga declara su puerta y ninguna entra a la BD como sistema (plan §7.2 y §11).
Si una ruta se olvida la identidad, este test cae antes de que llegue a producción."""

from __future__ import annotations

from fastapi.routing import APIRoute, APIRouter

from app.db import get_db
from app.liga import auth, db
from app.liga.rutas import router
from app.liga.rutas_admin import router as router_admin
from app.liga.rutas_gestion import router_moderacion
from app.liga.rutas_mcp import router as router_mcp
from app.liga.rutas_recuperacion import require_aal1

PUERTAS = {db.db_anon, db.db_usuario, auth.require_usuario, auth.require_admin,
          auth.require_moderador, auth.puerta_jugador, require_aal1}
PROHIBIDAS = {db.db_sistema, get_db}
# Públicas sin sesión de BD, cada una con su motivo. Nada entra aquí por comodidad.
SIN_PUERTA = {
    "/liga/registro",  # alta limitada, sin sesión ni acceso directo a datos de usuario
    "/liga/registro/recuperar",  # envío limitado sin revelar si existe una cuenta
    "/liga/registro/reenviar",  # confirmación limitada y sujeta al cierre del registro
    "/liga/entrar",  # aún no hay usuario: resuelve el alias en un servicio acotado y con límite
    # Avisar de un error tiene que poder hacerse también sin sesión (un fallo al entrar): solo
    # deja una nota pequeña y con límite por persona o IP; con sesión apunta quién avisó.
    "/liga/errores",
    # Calculadora de activos: solo lee cierres públicos del catálogo con una sesión de sistema
    # propia y acotada a un SELECT (anon no tiene GRANT sobre `precio_cierre`); límite por IP.
    "/liga/publico/activos/catalogo",
    "/liga/publico/activos/calculo",
    "/liga/publico/activos/ejemplo",
    # El catálogo de reglas y estilos: el mismo para todos, en memoria, sin datos de cuenta.
    "/liga/catalogo",
    # Validación pública de borradores contra el catálogo en memoria: sin sesión y limitada por IP.
    "/liga/catalogo/validar",
    # Idea pública de portada: sin sesión de BD, con Turnstile fail-closed, tope propio y límites.
    "/liga/aprender/portada/idea",
    # Cancelar una recuperación 2FA: con token de un solo uso o con sesión aal2 propia. La
    # respuesta es siempre la misma, exista el token o no; sin token no toca nada.
    "/liga/recuperacion/cancelar",
}


def _rutas(*routers: APIRouter) -> list:
    """Rutas propias y las de los routers anidados con `include_router` (FastAPI las guarda como
    `_IncludedRouter`, no como `APIRoute`, y su `dependant` hay que pedirlo ya fusionado con lo que
    se añadió al incluirlas, como el `dependencies=ADMIN` de `rutas_gestion`)."""
    vistas = []
    for r in routers:
        for ruta in r.routes:
            vistas.extend(_candidatas(ruta))
    return vistas


def _candidatas(ruta) -> list:  # noqa: ANN001
    """Las rutas finales de una entrada del router, también si hay routers dentro de routers."""
    if isinstance(ruta, APIRoute):
        return [ruta]
    salida = []
    for candidata in ruta.effective_candidates():
        salida.extend(_candidatas(candidata) if hasattr(candidata, "effective_candidates")
                      else [candidata])
    return salida


def _llamadas(dependant) -> set:  # noqa: ANN001
    vistas = set()
    for dep in dependant.dependencies:
        vistas.add(dep.call)
        vistas |= _llamadas(dep)
    return vistas


def test_cada_ruta_tiene_puerta_y_ninguna_es_de_sistema() -> None:
    rutas = _rutas(router, router_admin, router_moderacion, router_mcp)
    assert rutas
    for r in rutas:
        llamadas = _llamadas(r.dependant)
        assert r.path in SIN_PUERTA or llamadas & PUERTAS, f"{r.path} no declara quién entra"
        assert not llamadas & PROHIBIDAS, f"{r.path} usa una sesión de sistema"


def test_los_procesos_solo_los_lanza_el_admin() -> None:
    """Los procesos corren como sistema por dentro, pero la ruta es solo del admin con 2FA."""
    rutas = _rutas(router_admin)
    assert rutas
    for r in rutas:
        llamadas = _llamadas(r.dependant)
        assert auth.require_admin in llamadas, f"{r.path} no exige admin"
        assert not llamadas & PROHIBIDAS, f"{r.path} usa una sesión de sistema"
