"""Revisor independiente: juzga decisiones, lecciones y cambios de filosofía. Sin historial."""

from __future__ import annotations

import json
from typing import Any

from app.agente import prompts

_VEREDICTOS = {"approve": "aprobada", "reject": "rechazada", "revise": "corregir"}
_INVALIDO = ("rechazada", "respuesta del revisor no válida")


def _dump(x: Any) -> str:  # noqa: ANN401
    return json.dumps(x, ensure_ascii=False, default=str)


def _json_de(texto: str) -> Any:  # noqa: ANN401
    """Extrae el primer objeto JSON del texto, tolerando cercas markdown o texto alrededor."""
    s = texto.strip()
    if s.startswith("```"):
        s = s.split("\n", 1)[1] if "\n" in s else s[3:]
        s = s.rsplit("```", 1)[0].strip()
    try:
        return json.loads(s)
    except ValueError:
        pass
    dec = json.JSONDecoder()
    for i, ch in enumerate(s):
        if ch != "{":
            continue
        try:
            obj, _ = dec.raw_decode(s, i)
            return obj
        except ValueError:
            continue
    raise ValueError("la respuesta no es JSON")


def juzgar(system: str, usuario: str, llm: Any,  # noqa: ANN401
           *, admite_corregir: bool = False) -> tuple[str, str]:
    """(veredicto, motivo); cualquier respuesta rara cuenta como rechazo. Donde no cabe una
    corrección (lecciones, propuestas), «revise» también es rechazo."""
    try:
        r = _json_de(llm.chat(system, usuario))
        veredicto = _VEREDICTOS[str(r["verdict"]).strip().lower()]
        motivo = str(r.get("reason", "")).strip()
    except (ValueError, KeyError, TypeError, AttributeError):
        return _INVALIDO
    if veredicto == "corregir" and not admite_corregir:
        return "rechazada", motivo
    return veredicto, motivo


def revisar(decision: dict, filosofia: str, datos: list[dict], llm: Any,  # noqa: ANN401
            fichas: dict[str, dict] | None = None,
            cartera: dict | None = None) -> tuple[str, str]:
    usuario = (f"## Written philosophy\n{filosofia}\n\n"
               f"## Decision to review\n{_dump(decision)}\n\n"
               f"## Portfolio (computed by code, as shown to the manager)\n"
               f"{_dump(cartera) if cartera else 'none'}\n\n"
               f"## Cards (fichas) of the companies sold or rewritten in this cycle: "
               f"\"antes\" is what was written BEFORE today, \"ahora\" is what stands now\n"
               f"{_dump(fichas) if fichas else 'none'}\n\n"
               f"## Data the manager looked at\n{_dump(datos)}\n")
    return juzgar(prompts.SYSTEM_REVISOR, usuario, llm, admite_corregir=True)
