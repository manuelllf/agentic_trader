"""El destino de Resend se puede apuntar a un servidor falso en local (ensayo),
sin tocar nunca el de verdad por defecto."""

from __future__ import annotations

from types import SimpleNamespace

import app.correo as correo
from app.config import settings


def test_post_usa_la_url_de_configuracion(monkeypatch) -> None:  # noqa: ANN001
    capturado: dict = {}

    def post(url, json, headers, timeout):  # noqa: ANN001, ARG001
        capturado["url"] = url
        return SimpleNamespace(status_code=200, text="{}")

    monkeypatch.setattr(settings, "resend_url", "http://127.0.0.1:8799/emails")
    monkeypatch.setattr(correo.httpx, "post", post)
    assert correo._post({"subject": "x"}, "clave-de-ensayo").status_code == 200
    assert capturado["url"] == "http://127.0.0.1:8799/emails"
