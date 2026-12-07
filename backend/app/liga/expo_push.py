"""Envío de avisos a la app nativa por Expo Push (que reparte a APNs y FCM).

Solo transporta: recibe mensajes ya armados y devuelve los tokens que Expo da por baja. Quién
recibe qué lo decide `avisos.avisar` con las preferencias de la cuenta. Nunca lanza: un fallo de
Expo no debe tumbar la jornada ni el aviso de la web."""

from __future__ import annotations

import logging

import httpx

logger = logging.getLogger(__name__)

URL = "https://exp.host/--/api/v2/push/send"
LOTE = 100          # Expo acepta hasta 100 mensajes por petición
TIMEOUT_S = 10.0

# Canal de Android por tipo de aviso (se crean al arrancar la app). iOS ignora el canal.
CANAL = {
    "cartera_lista": "tu-cartera",
    "cambios_cierran": "resultados",
    "resumen_cierre": "resultados",
    "incidencias": "incidencias",
}


def mensaje(token: str, titulo: str, cuerpo: str, url: str, tipo: str, preferencia: str) -> dict:
    return {
        "to": token,
        "title": titulo,
        "body": cuerpo,
        "data": {"url": url, "tipo": tipo},
        "sound": "default",
        "channelId": CANAL[preferencia],
    }


def enviar(mensajes: list[dict]) -> tuple[int, list[str]]:
    """Devuelve (aceptados, tokens dados de baja). Un ticket con `DeviceNotRegistered` quiere decir
    que la app ya se desinstaló: ese token se quita de la base."""
    aceptados = 0
    bajas: list[str] = []
    for i in range(0, len(mensajes), LOTE):
        lote = mensajes[i:i + LOTE]
        try:
            respuesta = httpx.post(URL, json=lote, timeout=TIMEOUT_S,
                                   headers={"accept": "application/json",
                                            "content-type": "application/json"})
            respuesta.raise_for_status()
            tickets = respuesta.json()["data"]
        except Exception:
            logger.exception("Expo Push no aceptó un lote de %d avisos", len(lote))
            continue
        for msg, ticket in zip(lote, tickets, strict=False):
            if ticket.get("status") == "ok":
                aceptados += 1
            elif (ticket.get("details") or {}).get("error") == "DeviceNotRegistered":
                bajas.append(msg["to"])
    return aceptados, bajas
