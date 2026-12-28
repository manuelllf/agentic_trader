"""Genera la fixture compartida de la respuesta 403 de la puerta aal2 desde `app.main`.

La leen los tests de web y de móvil: simulan la respuesta del servidor con estos bytes
exactos (mismo cuerpo y mismas cabeceras estables) en vez de inventar un detalle a mano.
Uso manual (requiere la BD de pruebas con el esquema cargado):

    LIGA_TEST_DATABASE_URL=postgresql://… .venv/bin/python scripts/generar_fixture_aal2.py

La guarda de deriva es `test_fixture_compartida_falta_aal2_esta_al_dia`.
"""

from __future__ import annotations

import json
import os
import time
import uuid
from pathlib import Path

RUTA_FIXTURE = (
    Path(__file__).resolve().parents[2] / "packages" / "liga-contrato" / "falta-aal2-respuesta.json"
)
EMISOR = "https://proyecto.supabase.co"


def generar(url: str) -> dict:
    """Respuesta real de `app.main` ante un aal1 con factor, en es y en."""
    import jwt
    import psycopg
    from cryptography.hazmat.primitives.asymmetric import ec
    from fastapi.testclient import TestClient
    from sqlalchemy import create_engine
    from sqlalchemy.orm import sessionmaker

    import app.db as app_db
    from app import supabase_auth
    from app.config import settings
    from app.liga import db as liga_db
    from app.main import app as app_real

    clave = ec.generate_private_key(ec.SECP256R1())

    class _JWKS:
        def get_signing_key_from_jwt(self, _token):  # noqa: ANN001, ANN202
            return type("Clave", (), {"key": clave.public_key()})()

    settings.supabase_url = EMISOR
    supabase_auth.settings.supabase_url = EMISOR
    supabase_auth._cliente_jwks = lambda: _JWKS()  # noqa: SLF001

    motor = create_engine(url.replace("postgresql://", "postgresql+psycopg://", 1))
    fabrica = sessionmaker(bind=motor)
    liga_db.SessionLocal = fabrica  # noqa: SLF001
    app_db.SessionLocal = fabrica

    uid = str(uuid.uuid4())
    ahora = int(time.time())
    token = jwt.encode(
        {"sub": uid, "aud": "authenticated", "role": "authenticated",
         "iss": EMISOR + "/auth/v1", "exp": ahora + 3600, "iat": ahora, "aal": "aal1"},
        clave, algorithm="ES256")
    try:
        with psycopg.connect(url, autocommit=True) as cx:
            cx.execute("insert into auth.users (id, email, email_confirmed_at)"
                       " values (%s, %s, now())", (uid, f"{uid}@ejemplo.com"))
            cx.execute("insert into auth.mfa_factors (id, user_id, factor_type, status,"
                       " created_at, updated_at)"
                       " values (gen_random_uuid(), %s, 'totp', 'verified', now(), now())", (uid,))
        salida = {}
        for nombre, idioma in (("es", "es-ES,es;q=0.9"), ("en", "en-US,en;q=0.9")):
            r = TestClient(app_real, raise_server_exceptions=False).get(
                "/liga/yo",
                headers={"Authorization": f"Bearer {token}", "Accept-Language": idioma})
            salida[nombre] = {
                "status": r.status_code,
                "headers": {
                    "content-type": r.headers.get("content-type", ""),
                    "content-language": r.headers.get("content-language", ""),
                },
                "body": r.json(),
            }
        return salida
    finally:
        with psycopg.connect(url, autocommit=True) as cx:
            cx.execute("delete from auth.users where id = %s", (uid,))
        motor.dispose()


if __name__ == "__main__":
    url = os.environ["LIGA_TEST_DATABASE_URL"]
    RUTA_FIXTURE.write_text(
        json.dumps(generar(url), ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"escrito {RUTA_FIXTURE}")
