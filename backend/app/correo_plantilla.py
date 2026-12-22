"""Plantilla de los correos de Vennett: HTML con la marca y su versión en texto.

Sin imágenes de seguimiento ni botones de venta y con un solo enlace al contenido, para que se lea
como un aviso y no como publicidad. Los textos llegan ya traducidos; aquí solo se escapan y colocan.
El logo es un PNG de `frontend/public/correo` (los clientes de correo no muestran SVG)."""

from __future__ import annotations

from collections.abc import Sequence
from html import escape

from app.config import settings

Fila = tuple[str, str | None]  # ticker y su detalle (el tipo de señal), si lo tiene

_PRES = 'role="presentation" width="100%" cellpadding="0" cellspacing="0"'
_LETRA = "font-family:-apple-system,'Segoe UI',Helvetica,Arial,sans-serif;"
_CELDA = "padding:7px 12px 7px 0;border-bottom:1px solid #EEF3F3;font-size:14px;"
_H1 = "margin:0 0 6px;font-size:20px;line-height:1.3;font-weight:600;color:#111315;"
_META = "margin:0 0 20px;font-size:13px;line-height:1.5;color:#646D76;"
_INTRO = "margin:0 0 16px;font-size:15px;line-height:1.6;color:#41464C;"
_CITA = ("margin:0 0 16px;padding:8px 12px;border-left:3px solid #0B6E68;background:#EEF3F3;"
         "border-radius:0 8px 8px 0;font-size:14px;line-height:1.5;color:#111315;")
_ENLACE = "color:#0B6E68;font-weight:600;text-decoration:underline;"
_PIE = ("margin:24px 0 0;padding-top:14px;border-top:1px solid #DCE4E4;font-size:12px;"
        "line-height:1.55;color:#646D76;")
# Tema oscuro para los clientes que lo leen (Apple Mail, Outlook nuevo); Gmail se queda en el claro.
_OSCURO = """  @media (prefers-color-scheme: dark) {
    .fondo { background: #0E1214 !important; }
    .hoja { background: #161A1D !important; }
    .tinta { color: #F3F4F4 !important; }
    .tinta2 { color: #C9CDD1 !important; }
    .cita { background: #1E2428 !important; border-color: #4FA39D !important; }
    .gris { color: #9AA1A8 !important; }
    .enlace { color: #4FA39D !important; }
    .linea { border-color: #2A2F34 !important; }
  }"""


def _tabla(filas: Sequence[Fila], columnas: tuple[str, str]) -> str:
    con_detalle = any(detalle for _, detalle in filas)
    por_fila = 2 if con_detalle else 4
    html = []
    if con_detalle:
        cabecera = "".join(
            f'<th align="left" class="gris linea" style="padding:0 12px 6px 0;font-size:12px;'
            f'font-weight:500;color:#646D76;border-bottom:1px solid #DCE4E4;">{escape(c)}</th>'
            for c in columnas) * por_fila
        html.append(f"<tr>{cabecera}</tr>")
    for i in range(0, len(filas), por_fila):
        celdas = []
        for ticker, detalle in filas[i:i + por_fila]:
            celdas.append(f'<td class="tinta linea" style="{_CELDA}font-weight:600;color:#111315;">'
                          f"{escape(ticker)}</td>")
            if con_detalle:
                celdas.append(f'<td class="gris linea" style="{_CELDA}color:#646D76;">'
                              f"{escape(detalle or '')}</td>")
        html.append(f"<tr>{''.join(celdas)}</tr>")
    return (f'<table {_PRES} style="border-collapse:collapse;margin:0 0 20px;">'
            f'{"".join(html)}</table>')


def _datos(datos: Sequence[tuple[str, str]]) -> str:
    """Cifras de una estrategia: etiqueta en gris a la izquierda y valor en fuerte a la derecha."""
    filas = "".join(
        f'<tr><td class="gris linea" style="{_CELDA}color:#646D76;">{escape(etiqueta)}</td>'
        f'<td class="tinta linea" align="right" style="{_CELDA}padding-right:0;font-weight:600;'
        f'color:#111315;">{escape(valor)}</td></tr>' for etiqueta, valor in datos)
    return (f'<table {_PRES} style="border-collapse:collapse;margin:0 0 20px;">{filas}</table>')


def _logo(base: str, idioma: str = "es") -> str:
    # Enlaza a la liga. Lleva su pastilla clara: Gmail en modo oscuro no invierte las imágenes.
    imagen = (f'<img src="{escape(base)}/correo/marca-correo.png" width="200" height="48" '
              'alt="Vennett" style="display:block;border:0;margin:0 0 28px;">')
    liga = "/en/liga" if idioma == "en" else "/liga"
    return f'<a href="{escape(base)}{liga}" style="text-decoration:none;border:0;">{imagen}</a>'


def _ruta_en_idioma(ruta: str, idioma: str) -> str:
    # Solo la liga llega sin prefijo desde los avisos: el resto ya va en su idioma o es de la app.
    return "/en/liga" if idioma == "en" and ruta == "/liga" else ruta


def render(*, idioma: str, asunto: str, intro: str, enlace_texto: str, ruta: str, pie: str,
           ajustes_texto: str, legal_texto: str, meta: str = "", filas: Sequence[Fila] = (),
           columnas: tuple[str, str] = ("", ""), datos: Sequence[tuple[str, str]] = (),
           cita: str = "", ajustes_ruta: str = "/cuenta/avisos") -> tuple[str, str]:
    """Devuelve (texto, html) del correo. `meta`, `filas` y `datos` son opcionales: sin ellas no hay
    fecha ni tablas."""
    base = settings.url_publica
    enlace = base + _ruta_en_idioma(ruta, idioma)
    ajustes = base + ajustes_ruta
    legal = base + ("/en/legal/notice" if idioma == "en" else "/legal/aviso")
    lista = ", ".join(f"{t} ({d})" if d else t for t, d in filas)
    dominio = base.removeprefix("https://")
    cifras = "\n".join(f"{etiqueta}: {valor}" for etiqueta, valor in datos)
    texto = "\n\n".join(p for p in (
        asunto, meta, cita, intro, cifras, lista, f"{enlace_texto}: {enlace}",
        f"{pie}\n{ajustes_texto}: {ajustes}\nVennett · {dominio}") if p) + "\n"
    e = escape
    html = "\n".join([
        "<!doctype html>",
        f'<html lang="{e(idioma)}">',
        "<head>",
        '<meta charset="utf-8">',
        '<meta name="viewport" content="width=device-width, initial-scale=1">',
        '<meta name="color-scheme" content="light dark">',
        '<meta name="supported-color-schemes" content="light dark">',
        f"<title>{e(asunto)}</title>",
        f"<style>\n{_OSCURO}\n</style>",
        "</head>",
        '<body class="fondo" style="margin:0;padding:0;background:#EEF3F3;">',
        f'<div style="display:none;max-height:0;overflow:hidden;mso-hide:all;">{e(intro)}</div>',
        f'<table {_PRES} class="fondo" style="background:#EEF3F3;">',
        '<tr><td align="center" style="padding:24px 12px;">',
        f'<table {_PRES} class="hoja" '
        'style="max-width:600px;background:#FFFFFF;border-radius:6px;">',
        f'<tr><td style="padding:28px 28px 24px;{_LETRA}">',
        _logo(base, idioma),
        f'<h1 class="tinta" style="{_H1}">{e(asunto)}</h1>',
        f'<p class="gris" style="{_META}">{e(meta)}</p>',
        f'<p class="cita tinta" style="{_CITA}">{e(cita)}</p>' if cita else "",
        f'<p class="tinta2" style="{_INTRO}">{e(intro)}</p>',
        _datos(datos) if datos else "",
        _tabla(filas, columnas) if filas else "",
        '<p style="margin:0;font-size:15px;line-height:1.6;">'
        f'<a class="enlace" href="{e(enlace)}" style="{_ENLACE}">{e(enlace_texto)}</a></p>',
        f'<p class="gris linea" style="{_PIE}">{e(pie)}<br>',
        f'<a class="gris" href="{e(ajustes)}" style="color:#646D76;">{e(ajustes_texto)}</a> · '
        f'<a class="gris" href="{e(legal)}" style="color:#646D76;">{e(legal_texto)}</a></p>',
        "</td></tr>", "</table>", "</td></tr>", "</table>", "</body>", "</html>", ""])
    return texto, html
