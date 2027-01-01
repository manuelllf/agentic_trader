"""La puerta aal2 (E4) sobre la aplicación real: se enumeran TODAS las rutas de
`app.main` (todos los routers incluidos) y cada una queda clasificada: con puerta
(`require_usuario`/`db_usuario`/admins, que la llevan dentro), con la puerta aal1 de la
recuperación, o en la lista explícita de abajo con su motivo. Una ruta nueva de usuario
que nazca sin puerta cae aquí antes de llegar a producción.

No necesita base de datos: importar la app no conecta (los motores son perezosos), así que
este fichero corre siempre, también sin `LIGA_TEST_DATABASE_URL`.
"""

from __future__ import annotations

from app.main import app

PUERTAS = {"require_usuario", "db_usuario", "require_admin", "require_moderador", "_comprobar",
           "pantalla_db_usuario", "puerta_jugador"}
DOCS = {
    "/docs": "documentación automática de la API, sin datos",
    "/openapi.json": "documentación automática de la API, sin datos",
    "/redoc": "documentación automática de la API, sin datos",
    "/docs/oauth2-redirect": "documentación automática de la API, sin datos",
}
# Rutas sin sesión de liga, cada una con su motivo. Nada entra aquí por comodidad.
SIN_PUERTA_AAL2: dict[tuple[str, str], str] = {
    ("GET", "/"): (
        "raíz y salud sin datos"
    ),
    ("GET", "/admin/estado-datos"): (
        "token legacy de las Salas (require_auth), sin sesión de liga ni datos de cuenta"
    ),
    ("GET", "/admin/foto"): (
        "token legacy de las Salas (require_auth), sin sesión de liga ni datos de cuenta"
    ),
    ("GET", "/admin/poda"): (
        "token legacy de las Salas (require_auth), sin sesión de liga ni datos de cuenta"
    ),
    ("GET", "/admin/poda/estado"): (
        "token legacy de las Salas (require_auth), sin sesión de liga ni datos de cuenta"
    ),
    ("GET", "/admin/procesos/estado"): (
        "token legacy de las Salas (require_auth), sin sesión de liga ni datos de cuenta"
    ),
    ("GET", "/admin/procesos/horario"): (
        "token legacy de las Salas (require_auth), sin sesión de liga ni datos de cuenta"
    ),
    ("GET", "/admin/universo-global"): (
        "token legacy de las Salas (require_auth), sin sesión de liga ni datos de cuenta"
    ),
    ("GET", "/admin/universo-global/contar"): (
        "token legacy de las Salas (require_auth), sin sesión de liga ni datos de cuenta"
    ),
    ("GET", "/admin/universo-global/estado"): (
        "token legacy de las Salas (require_auth), sin sesión de liga ni datos de cuenta"
    ),
    ("GET", "/analytics/coste-etapa"): (
        "token legacy de las Salas (require_auth), sin sesión de liga ni datos de cuenta"
    ),
    ("GET", "/analytics/explorar/contar"): (
        "token legacy de las Salas (require_auth), sin sesión de liga ni datos de cuenta"
    ),
    ("GET", "/analytics/explorar/opciones"): (
        "token legacy de las Salas (require_auth), sin sesión de liga ni datos de cuenta"
    ),
    ("GET", "/analytics/explorar/tickers"): (
        "token legacy de las Salas (require_auth), sin sesión de liga ni datos de cuenta"
    ),
    ("GET", "/analytics/scans"): (
        "token legacy de las Salas (require_auth), sin sesión de liga ni datos de cuenta"
    ),
    ("GET", "/auth/check"): (
        "token legacy de las Salas (require_auth), sin sesión de liga ni datos de cuenta"
    ),
    ("GET", "/blog/articulos"): (
        "blog público (sesión anon, solo lectura)"
    ),
    ("GET", "/blog/articulos/{slug}"): (
        "blog público (sesión anon, solo lectura)"
    ),
    ("GET", "/criptico/hoy"): (
        "acertijo público sin cuenta (sesión anon)"
    ),
    ("GET", "/criptico/indice"): (
        "acertijo público sin cuenta (sesión anon)"
    ),
    ("GET", "/criptico/numero/{numero}"): (
        "acertijo público sin cuenta (sesión anon)"
    ),
    ("GET", "/criptico/proximo"): (
        "acertijo público sin cuenta (sesión anon)"
    ),
    ("GET", "/criptico/suscripcion/baja"): (
        "acertijo público sin cuenta (sesión anon)"
    ),
    ("GET", "/criptico/suscripcion/confirmar"): (
        "acertijo público sin cuenta (sesión anon)"
    ),
    ("GET", "/demo/status"): (
        "token legacy de las Salas (require_auth), sin sesión de liga ni datos de cuenta"
    ),
    ("GET", "/fx"): (
        "token legacy de las Salas (require_auth), sin sesión de liga ni datos de cuenta"
    ),
    ("GET", "/health"): (
        "raíz y salud sin datos"
    ),
    ("GET", "/history"): (
        "token legacy de las Salas (require_auth), sin sesión de liga ni datos de cuenta"
    ),
    ("GET", "/ledger"): (
        "token legacy de las Salas (require_auth), sin sesión de liga ni datos de cuenta"
    ),
    ("GET", "/liga/app/config"): (
        "lectura pública con sesión anon; no lee datos de cuenta"
    ),
    ("GET", "/liga/aprender/ciclo"): (
        "lectura pública con sesión anon; no lee datos de cuenta"
    ),
    ("GET", "/liga/aprender/mercado"): (
        "lectura pública con sesión anon; no lee datos de cuenta"
    ),
    ("GET", "/liga/aprender/portada"): (
        "lectura pública con sesión anon; no lee datos de cuenta"
    ),
    ("GET", "/liga/aprender/portada/empresa/{rango}"): (
        "lectura pública con sesión anon; no lee datos de cuenta"
    ),
    ("POST", "/liga/aprender/portada/idea"): (
        "prueba pública de la portada, sin sesión; no lee ni guarda datos de cuenta"
    ),
    ("GET", "/liga/catalogo"): (
        "lectura pública con sesión anon; no lee datos de cuenta"
    ),
    ("GET", "/liga/publico/actividad"): (
        "lectura pública con sesión anon; no lee datos de cuenta"
    ),
    ("GET", "/liga/publico/activos/calculo"): (
        "lectura pública con sesión anon; no lee datos de cuenta"
    ),
    ("GET", "/liga/publico/activos/catalogo"): (
        "lectura pública con sesión anon; no lee datos de cuenta"
    ),
    ("GET", "/liga/publico/activos/ejemplo"): (
        "lectura pública con sesión anon; no lee datos de cuenta"
    ),
    ("GET", "/liga/publico/clasificacion"): (
        "lectura pública con sesión anon; no lee datos de cuenta"
    ),
    ("GET", "/liga/publico/historial-casa"): (
        "lectura pública con sesión anon; no lee datos de cuenta"
    ),
    ("GET", "/liga/publico/jornada/{jornada_id}"): (
        "lectura pública con sesión anon; no lee datos de cuenta"
    ),
    ("GET", "/liga/publico/jornadas-recientes"): (
        "lectura pública con sesión anon; no lee datos de cuenta"
    ),
    ("GET", "/liga/publico/pantallas"): (
        "lectura pública con sesión anon; no lee datos de cuenta"
    ),
    ("GET", "/liga/publico/pantallas/{slug}"): (
        "lectura pública con sesión anon; no lee datos de cuenta"
    ),
    ("GET", "/liga/publico/portada"): (
        "lectura pública con sesión anon; no lee datos de cuenta"
    ),
    ("GET", "/liga/publico/premio"): (
        "lectura pública con sesión anon; no lee datos de cuenta"
    ),
    ("GET", "/liga/registro"): (
        "alta limitada, sin sesión ni acceso directo a datos de usuario"
    ),
    ("GET", "/momentum/alertas"): (
        "token legacy de las Salas (require_auth), sin sesión de liga ni datos de cuenta"
    ),
    ("GET", "/momentum/candidatos"): (
        "token legacy de las Salas (require_auth), sin sesión de liga ni datos de cuenta"
    ),
    ("GET", "/momentum/candidatos/buscar"): (
        "token legacy de las Salas (require_auth), sin sesión de liga ni datos de cuenta"
    ),
    ("GET", "/momentum/candidatos/{candidato_id}/gate/progreso"): (
        "token legacy de las Salas (require_auth), sin sesión de liga ni datos de cuenta"
    ),
    ("GET", "/momentum/cuenta"): (
        "token legacy de las Salas (require_auth), sin sesión de liga ni datos de cuenta"
    ),
    ("GET", "/momentum/gate/config"): (
        "token legacy de las Salas (require_auth), sin sesión de liga ni datos de cuenta"
    ),
    ("GET", "/momentum/gate/progreso"): (
        "token legacy de las Salas (require_auth), sin sesión de liga ni datos de cuenta"
    ),
    ("GET", "/momentum/historial"): (
        "token legacy de las Salas (require_auth), sin sesión de liga ni datos de cuenta"
    ),
    ("GET", "/momentum/precios-vivos"): (
        "token legacy de las Salas (require_auth), sin sesión de liga ni datos de cuenta"
    ),
    ("GET", "/momentum/regimen"): (
        "token legacy de las Salas (require_auth), sin sesión de liga ni datos de cuenta"
    ),
    ("GET", "/momentum/scan/progreso"): (
        "token legacy de las Salas (require_auth), sin sesión de liga ni datos de cuenta"
    ),
    ("GET", "/momentum/universo"): (
        "token legacy de las Salas (require_auth), sin sesión de liga ni datos de cuenta"
    ),
    ("GET", "/momentum/validacion"): (
        "token legacy de las Salas (require_auth), sin sesión de liga ni datos de cuenta"
    ),
    ("GET", "/overview"): (
        "token legacy de las Salas (require_auth), sin sesión de liga ni datos de cuenta"
    ),
    ("GET", "/performance"): (
        "token legacy de las Salas (require_auth), sin sesión de liga ni datos de cuenta"
    ),
    ("GET", "/personal"): (
        "token legacy de las Salas (require_auth), sin sesión de liga ni datos de cuenta"
    ),
    ("GET", "/push/key"): (
        "token legacy de las Salas (require_auth), sin sesión de liga ni datos de cuenta"
    ),
    ("GET", "/scan/audit/{ticker}"): (
        "token legacy de las Salas (require_auth), sin sesión de liga ni datos de cuenta"
    ),
    ("GET", "/scan/decide-config"): (
        "token legacy de las Salas (require_auth), sin sesión de liga ni datos de cuenta"
    ),
    ("GET", "/scan/full"): (
        "token legacy de las Salas (require_auth), sin sesión de liga ni datos de cuenta"
    ),
    ("GET", "/scan/jev-macro"): (
        "token legacy de las Salas (require_auth), sin sesión de liga ni datos de cuenta"
    ),
    ("GET", "/scan/outcomes"): (
        "token legacy de las Salas (require_auth), sin sesión de liga ni datos de cuenta"
    ),
    ("GET", "/scan/progress"): (
        "token legacy de las Salas (require_auth), sin sesión de liga ni datos de cuenta"
    ),
    ("GET", "/scan/report"): (
        "token legacy de las Salas (require_auth), sin sesión de liga ni datos de cuenta"
    ),
    ("GET", "/liga/pantalla/liga"): (
        "portada, tabla y jornadas públicas en sesión anon; con cuenta, solo sus filas ya públicas"
    ),
    ("POST", "/admin/foto"): (
        "token legacy de las Salas (require_auth), sin sesión de liga ni datos de cuenta"
    ),
    ("POST", "/admin/fx-sync"): (
        "token legacy de las Salas (require_auth), sin sesión de liga ni datos de cuenta"
    ),
    ("POST", "/admin/poda"): (
        "token legacy de las Salas (require_auth), sin sesión de liga ni datos de cuenta"
    ),
    ("POST", "/admin/seed"): (
        "token legacy de las Salas (require_auth), sin sesión de liga ni datos de cuenta"
    ),
    ("POST", "/admin/sync-analytics"): (
        "token legacy de las Salas (require_auth), sin sesión de liga ni datos de cuenta"
    ),
    ("POST", "/admin/universe-snapshot"): (
        "token legacy de las Salas (require_auth), sin sesión de liga ni datos de cuenta"
    ),
    ("POST", "/admin/universo-global"): (
        "token legacy de las Salas (require_auth), sin sesión de liga ni datos de cuenta"
    ),
    ("POST", "/admin/universo-global/subir-csv"): (
        "token legacy de las Salas (require_auth), sin sesión de liga ni datos de cuenta"
    ),
    ("POST", "/blog/boletin"): (
        "sin cuenta: alta o baja de boletín con confirmación por correo"
    ),
    ("POST", "/blog/boletin/baja"): (
        "sin cuenta: alta o baja de boletín con confirmación por correo"
    ),
    ("POST", "/blog/boletin/confirmar"): (
        "sin cuenta: alta o baja de boletín con confirmación por correo"
    ),
    ("POST", "/criptico/suscripcion"): (
        "acertijo público sin cuenta (sesión anon)"
    ),
    ("POST", "/criptico/{id}/comprobar"): (
        "acertijo público sin cuenta (sesión anon)"
    ),
    ("POST", "/criptico/{id}/letra"): (
        "acertijo público sin cuenta (sesión anon)"
    ),
    ("POST", "/criptico/{id}/resuelto"): (
        "acertijo público sin cuenta (sesión anon)"
    ),
    ("POST", "/criptico/{id}/solucion"): (
        "acertijo público sin cuenta (sesión anon)"
    ),
    ("POST", "/demo/run"): (
        "token legacy de las Salas (require_auth), sin sesión de liga ni datos de cuenta"
    ),
    ("POST", "/ledger/allocate"): (
        "token legacy de las Salas (require_auth), sin sesión de liga ni datos de cuenta"
    ),
    ("POST", "/liga/admin/avisos/agente"): (
        "servicio del agente con clave compartida (hmac), sin sesión; solo avisos agente_*"
    ),
    ("POST", "/liga/catalogo/validar"): (
        "validación pública sin sesión; solo lee el catálogo en memoria, con límite"
    ),
    ("POST", "/liga/entrar"): (
        "aún no hay usuario: resuelve el alias en un servicio acotado y con límite"
    ),
    ("POST", "/liga/errores"): (
        "avisar de un error sin sesión; nota pequeña con límite por persona o IP"
    ),
    ("POST", "/liga/pagos/lemon/webhook"): (
        "webhook firmado de Lemon; sin sesión de usuario posible"
    ),
    ("POST", "/liga/recuperacion/cancelar"): (
        "cancelar recuperación con token de un solo uso o sesión aal2; respuesta uniforme"
    ),
    ("POST", "/liga/recuperacion/ejecutar"): (
        "recuperación 2FA: exige sesión aal1 a propósito (es el paso previo al código)"
    ),
    ("POST", "/liga/recuperacion/solicitar"): (
        "recuperación 2FA: exige sesión aal1 a propósito (es el paso previo al código)"
    ),
    ("POST", "/liga/registro"): (
        "alta limitada, sin sesión ni acceso directo a datos de usuario"
    ),
    ("POST", "/liga/registro/recuperar"): (
        "envío limitado sin revelar si existe una cuenta"
    ),
    ("POST", "/liga/registro/reenviar"): (
        "confirmación limitada y sujeta al cierre del registro"
    ),
    ("POST", "/momentum/admin/candidatos-detectar"): (
        "token legacy de las Salas (require_auth), sin sesión de liga ni datos de cuenta"
    ),
    ("POST", "/momentum/admin/probar-aviso"): (
        "token legacy de las Salas (require_auth), sin sesión de liga ni datos de cuenta"
    ),
    ("POST", "/momentum/admin/scan"): (
        "token legacy de las Salas (require_auth), sin sesión de liga ni datos de cuenta"
    ),
    ("POST", "/momentum/candidatos"): (
        "token legacy de las Salas (require_auth), sin sesión de liga ni datos de cuenta"
    ),
    ("POST", "/momentum/candidatos/{candidato_id}/comprobar-filtros"): (
        "token legacy de las Salas (require_auth), sin sesión de liga ni datos de cuenta"
    ),
    ("POST", "/momentum/candidatos/{candidato_id}/decision"): (
        "token legacy de las Salas (require_auth), sin sesión de liga ni datos de cuenta"
    ),
    ("POST", "/momentum/candidatos/{candidato_id}/gate"): (
        "token legacy de las Salas (require_auth), sin sesión de liga ni datos de cuenta"
    ),
    ("POST", "/momentum/gate/evaluar-pendientes"): (
        "token legacy de las Salas (require_auth), sin sesión de liga ni datos de cuenta"
    ),
    ("POST", "/momentum/senales/{senal_id}/descartar"): (
        "token legacy de las Salas (require_auth), sin sesión de liga ni datos de cuenta"
    ),
    ("POST", "/momentum/senales/{senal_id}/ejecutar"): (
        "token legacy de las Salas (require_auth), sin sesión de liga ni datos de cuenta"
    ),
    ("POST", "/momentum/universo/{ticker}/mantener"): (
        "token legacy de las Salas (require_auth), sin sesión de liga ni datos de cuenta"
    ),
    ("POST", "/personal/sync"): (
        "token legacy de las Salas (require_auth), sin sesión de liga ni datos de cuenta"
    ),
    ("POST", "/push/subscribe"): (
        "token legacy de las Salas (require_auth), sin sesión de liga ni datos de cuenta"
    ),
    ("POST", "/push/test"): (
        "token legacy de las Salas (require_auth), sin sesión de liga ni datos de cuenta"
    ),
    ("POST", "/push/unsubscribe"): (
        "token legacy de las Salas (require_auth), sin sesión de liga ni datos de cuenta"
    ),
    ("PUT", "/momentum/gate/config"): (
        "token legacy de las Salas (require_auth), sin sesión de liga ni datos de cuenta"
    ),
    ("PUT", "/scan/decide-config"): (
        "token legacy de las Salas (require_auth), sin sesión de liga ni datos de cuenta"
    ),
    ("PUT", "/scan/jev-macro"): (
        "token legacy de las Salas (require_auth), sin sesión de liga ni datos de cuenta"
    ),
}


def _llamadas(dependant) -> set:  # noqa: ANN001
    vistas = set()
    for dep in dependant.dependencies:
        vistas.add(getattr(dep.call, "__name__", repr(dep.call)))
        vistas |= _llamadas(dep)
    return vistas


def _candidatas(ruta):  # noqa: ANN001, ANN202
    if hasattr(ruta, "dependant") and hasattr(ruta, "path"):
        yield ruta
    elif hasattr(ruta, "effective_candidates"):
        for candidata in ruta.effective_candidates():
            yield from _candidatas(candidata)


def test_toda_ruta_de_la_app_real_tiene_puerta_o_motivo() -> None:
    vistas: dict[tuple[str, str], set[str]] = {}
    for entrada in app.routes:
        for ruta in _candidatas(entrada):
            deps = _llamadas(ruta.dependant)
            for metodo in ruta.methods or []:
                vistas[(metodo, ruta.path)] = deps
    # La app real entera, no un subconjunto: si un router deja de montarse, esto cae.
    assert len(vistas) >= 290, f"solo se enumeraron {len(vistas)} rutas de app.main"
    sin_clasificar = []
    for (metodo, path), deps in sorted(vistas.items()):
        if PUERTAS & deps or "require_aal1" in deps or (metodo, path) in SIN_PUERTA_AAL2:
            continue
        sin_clasificar.append(f"{metodo} {path}")
    assert not sin_clasificar, (
        "rutas sin puerta aal2 ni motivo declarado: " + ", ".join(sin_clasificar))
    # Sin entradas muertas: cada motivo de la lista corresponde a una ruta real.
    muertas = [f"{m} {p}" for (m, p) in SIN_PUERTA_AAL2 if (m, p) not in vistas]
    assert not muertas, "motivos de rutas que ya no existen: " + ", ".join(muertas)
    # Las rutas llanas de FastAPI (documentación) tampoco cuelan nada más.
    llanas = {r.path for r in app.routes if not hasattr(r, "dependant") and hasattr(r, "path")}
    assert llanas <= set(DOCS), f"rutas sin dependant no declaradas: {sorted(llanas - set(DOCS))}"
