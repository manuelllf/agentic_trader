from __future__ import annotations

import atexit
import os
import shutil
import tempfile

import pytest

# Antes de importar `app`: ni el `.env` ni la base de quien corre las pruebas. Por variables de
# entorno para que lo hereden también los procesos hijos.
_TEMPORAL = tempfile.mkdtemp(prefix="vennett-pruebas-")
atexit.register(shutil.rmtree, _TEMPORAL, ignore_errors=True)
os.environ["VENNETT_ENV_FILE"] = ""
os.environ["DATABASE_URL"] = f"sqlite:///{_TEMPORAL}/app.db"


@pytest.fixture(autouse=True)
def _sin_espera_de_reintento_del_gather(monkeypatch) -> None:  # noqa: ANN001
    """Con `time.sleep` anulado en los tests, los 180 s de espera del reintento del gather se
    convertían en un bucle activo de 3 minutos reales: el test parecía colgado."""
    from app import scan_service

    monkeypatch.setattr(scan_service, "_GATHER_RETRY_COOLDOWN_S", 0.0)


@pytest.fixture(autouse=True)
def _sin_red_en_noticias(monkeypatch) -> None:  # noqa: ANN001
    """Ningún test sale a Google News: sin respuesta simulada, las noticias fallan (404, sin
    reintentos) y devuelven []."""
    from types import SimpleNamespace

    from app.screener import noticias

    monkeypatch.setattr(noticias.httpx, "get",
                        lambda *a, **kw: SimpleNamespace(status_code=404, content=b""))
    monkeypatch.setattr(noticias, "_dormir", lambda s: None)


@pytest.fixture(autouse=True)
def _claves_de_ia_de_prueba(monkeypatch) -> None:  # noqa: ANN001
    """Ningún test depende del `.env` de quien lo corre: las claves son falsas, así que una llamada
    real a un proveedor fallaría en vez de gastar. Los tests de «sin clave» las vacían a mano."""
    from app.config import settings

    monkeypatch.setattr(settings, "deepseek_api_key", "clave-de-prueba")
    monkeypatch.setattr(settings, "typesafe_api_key", "clave-de-prueba")


@pytest.fixture(autouse=True)
def _sin_push_real(monkeypatch) -> None:  # noqa: ANN001
    """Como en el CI, sin claves VAPID: el `.env` de quien corre la batería no debe activar el
    push de la liga (que habla con Postgres) dentro de pruebas que van por SQLite."""
    from app.config import settings

    monkeypatch.setattr(settings, "vapid_private_key", "")


@pytest.fixture(autouse=True)
def _sin_correo_real(monkeypatch) -> None:  # noqa: ANN001
    """Ningún test manda correo de verdad: sin clave, ni se buscan destinatarios ni sale nada."""
    from app.config import settings

    monkeypatch.setattr(settings, "resend_api_key", "")


@pytest.fixture(autouse=True)
def _sin_indexnow_real(monkeypatch) -> None:  # noqa: ANN001
    """Ningún test avisa a IndexNow de verdad: sin clave no sale nada, ni se consulta la base.
    Los tests del módulo la ponen."""
    from app.config import settings

    monkeypatch.setattr(settings, "indexnow_clave", "")


@pytest.fixture(autouse=True)
def _sin_guardar_avisos_admin(request, monkeypatch) -> None:  # noqa: ANN001
    """Ningún test escribe en la campana del admin, salvo los marcados `guarda_avisos`."""
    if request.node.get_closest_marker("guarda_avisos"):
        return
    from app import avisos_admin

    monkeypatch.setattr(avisos_admin, "guardar", lambda *a, **kw: None)


@pytest.fixture(autouse=True)
def _sin_regalo_de_bienvenida(request):  # noqa: ANN001, ANN201
    """Las cuentas nuevas reciben créditos de bienvenida (sql 015); casi todas las pruebas de
    créditos parten de saldo 0, así que el regalo se apaga en la BD de pruebas salvo en las
    marcadas con `@pytest.mark.con_bienvenida`."""
    import os

    url = os.environ.get("LIGA_TEST_DATABASE_URL")
    if not url or request.node.get_closest_marker("con_bienvenida"):
        yield
        return
    psycopg = pytest.importorskip("psycopg")
    with psycopg.connect(url, autocommit=True) as cx:
        cx.execute("insert into liga.ajustes (clave, valor) values ('creditos.bienvenida', '0') "
                   "on conflict (clave) do update set valor = '0'")
    try:
        yield
    finally:
        with psycopg.connect(url, autocommit=True) as cx:
            cx.execute("delete from liga.ajustes where clave = 'creditos.bienvenida'")


TOKEN_ADMIN = "token-de-admin-de-pruebas"


@pytest.fixture
def token_admin(monkeypatch) -> str:  # noqa: ANN001
    """Candado de las salas encendido y una sesión de admin con 2FA que lo abre, sin red ni BD:
    la verificación real del JWT y del rol se prueba en test_liga_auth."""
    from fastapi import HTTPException

    from app import auth
    from app.liga.auth import Identidad

    def verificar(token: str) -> Identidad:
        if token != TOKEN_ADMIN:
            raise HTTPException(401, "Sesión no válida. Vuelve a entrar.")
        return Identidad(uid="admin", aal="aal2", claims={})

    monkeypatch.setattr(auth.settings, "supabase_url", "https://pruebas.supabase.co")
    monkeypatch.setattr(auth, "verificar", verificar)
    monkeypatch.setattr(auth, "comprobar_admin", lambda ident: ident)
    return TOKEN_ADMIN

@pytest.fixture(autouse=True)
def _sin_designacion_de_la_liga_en_el_escaneo(request, monkeypatch) -> None:  # noqa: ANN001
    """La designación de foto es de Postgres (candado y `liga.ajustes`): fuera de tests/liga,
    el escaneo no debe abrir esa conexión; esos tests la prueban por su cuenta."""
    if "liga" in request.node.path.parts:
        return
    from app.liga.procesos import foto, pantallas

    monkeypatch.setattr(foto, "auto_desde_escaneo", lambda scan_run_id, **kw: None)
    monkeypatch.setattr(pantallas, "generar_en_sesion_propia", lambda scan_run_id, **kw: None)
