"""Muestra de la rúbrica de valoración de Jev: la nueva contra el `pegRatio`, sin volver a pagar
la vieja.

Prepara el experimento de la tarjeta `20261225-producto-jev-peg-valoracion` (sección 4) para
cuando Manuel dé el OK de gasto aparte. SIN `--run` no llama a ningún modelo: imprime el plan
y el coste estimado y sale. Es una llamada de pago: no ejecutarla sin ese OK.

Diseño: 100 empresas con nota vieja en `auditoria_70.csv`, `pegRatio` presente en las dos
fotos y textos distintos al formatear (las forzadas van primeras en el pool, pero también se
descartan si no cumplen; se sigue hasta juntar las 100). Por empresa van
2 llamadas con la rúbrica nueva y el mismo estado: una con el `pegRatio` de la foto del 30-nov
y otra con el del 30-oct. La primera se compara con la nota de valoración ya pagada del escaneo
70 (rúbrica vieja, mismo `state` de foto salvo noticias y macro, que los CSV de foto no traen y
van vacíos en las dos llamadas de la muestra). El estado se arma con los mismos constructores
del escaneo real (`_fundamentals_text`, `_technical_text`, `_prescore_prompt` sobre un
`NameData` de la fila de la foto del 30-nov) y antes de llamar se comprueba en las 100 empresas
que los dos textos enviados difieren y solo en la línea del PEG.

Salida: saltos de 200 o más (de 900) al cambiar solo el `pegRatio` con los mayores, correlación
entre la nota vieja guardada y la nueva, dispersión de las notas nuevas y cuántas caen en cada
nivel, todo también por sector; el coste real al final. Los resultados crudos van a
`~/vennett-equipo/jev/muestra_valoracion_resultado.csv` y el resumen a
`~/vennett-equipo/jev/muestra_valoracion_resumen.txt`.

Coste: la muestra corre una sola vez. Tope duro de 200 llamadas (errores incluidos) y de
0,03 USD garantizado antes de lanzar: el coste real acumulado más la cota dura de la llamada
siguiente (un token por byte de todo lo enviado, al precio de `_PRICING`; la salida de Jev es
gratis y su llamada no reintenta dentro de `chat`) tiene que caber en el tope o no se llama.
Si el archivo de resultados ya existe, `--run` se niega a empezar y no llama a nada. Antes de
cada llamada se escribe y sincrona su intento en el mismo CSV, y cada respuesta (y cada error)
se añade al llegar igual: un corte deja rastro de lo que pudo pagarse. No escribe nada en
ninguna base de datos: la clave se lee de la configuración normal del proyecto
(`settings.typesafe_api_key`) y no se imprime nunca. Secuencial a propósito: sin hilos no hay
llamadas en vuelo que contar dos veces.

Uso (desde `backend/`, con las fotos en `~/vennett-equipo/jev/`):
    uv run python scripts/muestra_valoracion.py            # dry-run: plan y coste, sin gasto
    VENNETT_MUESTRA_OK=1 uv run python scripts/muestra_valoracion.py --run   # solo con el OK
"""

from __future__ import annotations

import argparse
import csv
import json
import os
import random
import re
import statistics
import sys
from collections import Counter, defaultdict
from pathlib import Path
from types import SimpleNamespace

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

TOPE_USD = 0.03
COSTE_MEDIO_LLAMADA = 0.000121  # media del escaneo 70 (solo el estimado del dry-run)
MAX_EMPRESAS = 100
MAX_LLAMADAS = 200              # tope duro de intentos, errores y guardados incluidos
LLAMADAS_POR_EMPRESA = 2        # rúbrica nueva con el peg del 30-nov y con el del 30-oct
FORZADAS = ["MTH", "SIGI", "LAD", "OVV", "CVE", "MU", "NVDA", "TSM", "AAPL", "MSFT"]
CAMPOS_CRUDOS = ["ticker", "sector", "peg_oct", "peg_nov", "vieja_900", "variante",
                 "nota_900", "error", "coste_acumulado"]


def _num(texto) -> float | None:  # noqa: ANN001
    try:
        valor = float(texto) if texto is not None else None
    except (TypeError, ValueError):
        return None
    return valor if valor is not None and valor == valor and abs(valor) != float("inf") else None


def _parse_metricas(texto: str) -> dict:
    info: dict = {}
    for clave, valor in re.findall(r"([A-Za-z0-9_]+):([^ ]*)", texto or ""):
        numero = _num(valor)
        info[clave] = numero if numero is not None else valor
    return info


def _cargar_foto(ruta: Path) -> dict[str, dict]:
    """Foto CSV → ticker → fila con `_info` (el mapa `metricas` ya parseado)."""
    datos: dict[str, dict] = {}
    with ruta.open(newline="", encoding="utf-8") as fh:
        for fila in csv.DictReader(fh):
            fila["_info"] = _parse_metricas(fila.get("metricas") or "")
            datos[fila["ticker"]] = fila
    return datos


def _cargar_viejas(ruta: Path) -> dict[str, int]:
    """`auditoria_70.csv` → ticker → nota de valoración vieja guardada (escala 0-900)."""
    viejas: dict[str, int] = {}
    with ruta.open(newline="", encoding="utf-8") as fh:
        for fila in csv.DictReader(fh):
            valor = _num(fila.get("jev_valuation"))
            if valor is not None:
                viejas[fila["ticker"]] = int(round(valor))
    return viejas


def _peg(fotos: dict[str, dict], ticker: str) -> float | None:
    fila = fotos.get(ticker) or {}
    return _num((fila.get("_info") or {}).get("pegRatio"))


def _pool(antes: dict, despues: dict, viejas: dict) -> list[str]:
    """Candidatas en orden fijo: con nota vieja y `pegRatio` presente en las dos fotos."""
    rng = random.Random(42)
    comunes = sorted(t for t in set(antes) & set(despues) & set(viejas)
                     if _peg(antes, t) is not None and _peg(despues, t) is not None)
    forzadas = [t for t in FORZADAS if t in comunes]
    resto = [t for t in comunes if t not in forzadas]
    rng.shuffle(resto)
    return forzadas + resto


def _casos(antes: dict, despues: dict, viejas: dict, objetivo: int = 100) -> tuple[list[dict], int]:
    """Casos con los dos textos ya construidos y verificados: distintos entre sí y solo
    distintos en la línea del PEG. Las que no cumplen se cuentan como descartadas."""
    casos: list[dict] = []
    descartadas = 0
    for ticker in _pool(antes, despues, viejas):
        if len(casos) >= objetivo:
            break
        fila = despues[ticker]
        peg_nov, peg_oct = _peg(despues, ticker), _peg(antes, ticker)
        estado_nov = _estado(fila, peg_nov)
        estado_oct = _estado(fila, peg_oct)
        if estado_nov == estado_oct or not _solo_cambia_peg(estado_nov, estado_oct):
            descartadas += 1
            continue
        casos.append({"ticker": ticker, "sector": fila.get("sector") or "n/d",
                      "peg_oct": peg_oct, "peg_nov": peg_nov, "vieja_900": viejas[ticker],
                      "estado_nov": estado_nov, "estado_oct": estado_oct})
    return casos, descartadas


def _estado(fila: dict, peg: float | None) -> str:
    """El `state` que manda el escaneo real (`_prescore_prompt`) para esta fila de foto, con el
    `pegRatio` indicado. Noticias y macro vacíos (los CSV de foto no los traen): iguales en las
    dos llamadas de cada empresa."""
    from app.agents.scorer import _prescore_prompt
    from app.screener.fundamentals import (
        NameData,
        _earnings_text,
        _fundamentals_text,
        _reponer_claves_repetidas,
        _technical_text,
    )

    crudas0 = dict(fila.get("_info") or _parse_metricas(fila.get("metricas") or ""))
    if peg is None:
        crudas0.pop("pegRatio", None)
    else:
        crudas0["pegRatio"] = peg
    fila_row = SimpleNamespace(
        market_cap=_num(fila.get("market_cap_usd")), pe_trailing=_num(fila.get("pe_trailing")),
        pe_forward=_num(fila.get("pe_forward")), currency="USD", financial_currency=None)
    crudas = _reponer_claves_repetidas(crudas0, fila_row)
    price = _num(fila.get("price"))
    texto = _fundamentals_text({**crudas, "currentPrice": price})
    tecnico = _technical_text(
        {**crudas, "fiftyTwoWeekLow": _num(fila.get("low_52w")),
         "fiftyTwoWeekHigh": _num(fila.get("high_52w"))}, price)
    datos = NameData(
        ticker=fila["ticker"], sector=fila.get("sector") or "n/d",
        industry=fila.get("industry") or "n/d", price=price, fundamentals_text=texto,
        technical_text=tecnico, market_cap=fila_row.market_cap, news=[],
        earnings_text=_earnings_text(crudas), name=fila.get("name") or "",
        pe_trailing=fila_row.pe_trailing, pe_forward=fila_row.pe_forward,
        high_52w=_num(fila.get("high_52w")), low_52w=_num(fila.get("low_52w")))
    return _prescore_prompt(datos, "")


def _solo_cambia_peg(estado_a: str, estado_b: str) -> bool:
    """True si quitando las líneas del PEG los dos estados son idénticos."""
    def sin_peg(estado: str) -> list[str]:
        return [linea for linea in estado.splitlines()
                if not (linea.startswith("- PEG:") or linea.startswith("- PEG (trailing):"))]

    return sin_peg(estado_a) == sin_peg(estado_b)


def _a900(nivel: float) -> int:
    return max(0, min(900, int(round(float(nivel) * 100))))


def _nota(provider, estado: str) -> int:  # noqa: ANN001
    nivel = json.loads(provider.chat("", estado))["dimensiones"]["valuation"][0]
    return _a900(nivel)


def _coste_real(provider) -> float:  # noqa: ANN001
    uso = provider.usage or {}
    return float(uso.get("cost_usd", 0.0) or 0.0)


def _coste_maximo_llamada(estado: str, modelo: str = "jev-latest") -> float:
    """Cota dura del coste de una llamada: un token por byte de todo lo que se envía
    (el payload que construye `JevProvider._request`), al precio de `_PRICING`. La salida
    de Jev es gratis (pout = 0) y su llamada no admite max_tokens ni reintenta dentro de
    `chat`: una llamada del proveedor es una petición, sin multiplicadores escondidos."""
    from app.llm.jev import _PRICING, _QUESTIONS

    pin, _pout = _PRICING.get(modelo, _PRICING["jev-latest"])
    enviado = json.dumps({"state": estado, "model": modelo, "questions": _QUESTIONS},
                         ensure_ascii=False).encode("utf-8")
    return len(enviado) * pin / 1_000_000


def _nota_guardada(fila: dict | None) -> int | None:
    if not fila:
        return None
    valor = fila.get("nota_900")
    return int(valor) if valor not in (None, "") else None


def _filas_empresa(casos: list[dict], hechas: dict) -> list[dict]:
    filas = []
    for caso in casos:
        nov = _nota_guardada(hechas.get((caso["ticker"], "nueva_nov")))
        oct_ = _nota_guardada(hechas.get((caso["ticker"], "nueva_oct")))
        filas.append({"ticker": caso["ticker"], "sector": caso["sector"],
                      "peg_oct": caso["peg_oct"], "peg_nov": caso["peg_nov"],
                      "vieja_900": caso["vieja_900"], "nueva_nov_900": nov,
                      "nueva_oct_900": oct_,
                      "salto_solo_peg_900": (oct_ - nov) if nov is not None and oct_ is not None
                      else None})
    return filas


def _puntuar(provider, casos: list[dict], destino: Path | None = None  # noqa: ANN001
             ) -> tuple[list[dict], float, bool, int, int]:
    """Puntúa cada caso (peg del 30-nov y del 30-oct) una sola vez, sin reanudar nada.

    Si `destino` ya existe se niega a empezar (`FileExistsError` al crearlo en exclusivo).
    Antes de cada llamada escribe y sincrona la fila de intento; cada respuesta y cada error
    se añade al llegar igual. Topes duros: como mucho `MAX_LLAMADAS` intentos, y ninguna
    llamada cuya cota dura (ver `_coste_maximo_llamada`) sumada al coste real acumulado
    pase `TOPE_USD`. Un error se guarda y se cuenta; no tumba el resto. Devuelve (filas por
    empresa, coste total real, completo, intentos, errores)."""
    hechas: dict = {}
    intentos = errores = 0
    fh = escritor = None
    if destino is not None:
        destino.parent.mkdir(parents=True, exist_ok=True)
        fh = destino.open("x", newline="", encoding="utf-8")
        escritor = csv.DictWriter(fh, fieldnames=CAMPOS_CRUDOS, extrasaction="ignore")
        escritor.writeheader()
        fh.flush()
        os.fsync(fh.fileno())

    def escribir(fila: dict) -> None:
        if escritor is not None:
            escritor.writerow(fila)
            fh.flush()
            os.fsync(fh.fileno())

    def guardar(fila: dict) -> None:
        hechas[(fila["ticker"], fila["variante"])] = fila
        escribir(fila)

    try:
        parar = False
        for caso in casos:
            if parar:
                break
            for variante, estado in (("nueva_nov", caso["estado_nov"]),
                                     ("nueva_oct", caso["estado_oct"])):
                if intentos >= MAX_LLAMADAS:
                    parar = True
                    break
                modelo = getattr(provider, "_model", "jev-latest")
                if _coste_real(provider) + _coste_maximo_llamada(estado, modelo) > TOPE_USD:
                    parar = True
                    break
                intentos += 1
                base = {"ticker": caso["ticker"], "sector": caso["sector"],
                        "peg_oct": caso["peg_oct"], "peg_nov": caso["peg_nov"],
                        "vieja_900": caso["vieja_900"], "variante": variante,
                        "coste_acumulado": round(_coste_real(provider), 6)}
                # El intento queda en disco antes de pagar: un corte deja rastro de qué
                # llamada pudo haberse cobrado sin respuesta guardada.
                escribir({**base, "nota_900": "", "error": "attempt"})
                try:
                    nota = _nota(provider, estado)
                except Exception as exc:  # noqa: BLE001 — se guarda el error y se sigue
                    errores += 1
                    guardar({**base, "nota_900": "",
                             "error": f"{type(exc).__name__}: {exc}"[:200],
                             "coste_acumulado": round(_coste_real(provider), 6)})
                    continue
                guardar({**base, "nota_900": nota, "error": "",
                         "coste_acumulado": round(_coste_real(provider), 6)})
    finally:
        if fh is not None:
            fh.close()
    filas = _filas_empresa(casos, hechas)
    completo = len(filas) == len(casos) and all(
        f["nueva_nov_900"] is not None and f["nueva_oct_900"] is not None for f in filas)
    return filas, _coste_real(provider), completo, intentos, errores


def _correlacion(pares: list[tuple[float, float]]) -> float | None:
    if len(pares) < 3:
        return None
    xs, ys = [p[0] for p in pares], [p[1] for p in pares]
    if statistics.pstdev(xs) == 0 or statistics.pstdev(ys) == 0:
        return None
    return round(statistics.correlation(xs, ys), 4)


def _dispersion(valores: list[int]) -> dict:
    if not valores:
        return {"n": 0}
    salida = {"n": len(valores), "min": min(valores), "max": max(valores),
              "media": round(statistics.mean(valores), 1),
              "desviacion": round(statistics.pstdev(valores), 1) if len(valores) > 1 else 0.0}
    if len(valores) >= 2:
        q25, mediana, q75 = statistics.quantiles(valores, n=4, method="inclusive")
        salida.update({"p25": round(q25, 1), "mediana": round(mediana, 1), "p75": round(q75, 1)})
    return salida


def _resumen(filas: list[dict]) -> dict:
    completas = [f for f in filas
                 if f.get("nueva_nov_900") is not None and f.get("nueva_oct_900") is not None]
    con_salto = [{**f, "salto_solo_peg_900": f["nueva_oct_900"] - f["nueva_nov_900"]}
                 for f in completas]
    mayores = sorted((f for f in con_salto if abs(f["salto_solo_peg_900"]) >= 200),
                     key=lambda f: abs(f["salto_solo_peg_900"]), reverse=True)[:10]
    niveles = Counter(max(0, min(9, round(f["nueva_nov_900"] / 100))) for f in completas)
    por_sector: dict[str, list[dict]] = defaultdict(list)
    for fila in con_salto:
        por_sector[fila.get("sector") or "n/d"].append(fila)
    sectores = {}
    for sector, grupo in sorted(por_sector.items()):
        sectores[sector] = {
            "n": len(grupo),
            "saltos_ge_200": sum(1 for f in grupo if abs(f["salto_solo_peg_900"]) >= 200),
            "correlacion_vieja_nueva": _correlacion(
                [(f["vieja_900"], f["nueva_nov_900"]) for f in grupo]),
            "media_nueva_nov": round(statistics.mean(f["nueva_nov_900"] for f in grupo), 1),
        }
    return {
        "n_filas": len(filas),
        "n_completas": len(completas),
        "saltos_ge_200": sum(1 for f in con_salto if abs(f["salto_solo_peg_900"]) >= 200),
        "mayores_saltos": mayores,
        "correlacion_vieja_nueva": _correlacion(
            [(f["vieja_900"], f["nueva_nov_900"]) for f in completas]),
        "dispersion_nov": _dispersion([f["nueva_nov_900"] for f in completas]),
        "dispersion_oct": _dispersion([f["nueva_oct_900"] for f in completas]),
        "niveles": {nivel: niveles.get(nivel, 0) for nivel in range(10)},
        "sectores": sectores,
    }


def _texto_resumen(resumen: dict, coste: float, completo: bool, llamadas: int,
                   errores: int = 0) -> str:
    lineas = [
        f"Muestra de valoración: {resumen['n_completas']} de {resumen['n_filas']} empresas "
        f"completas (200 llamadas previstas, {llamadas} hechas).",
        f"Saltos de 200 o más (de 900) al cambiar solo el pegRatio: {resumen['saltos_ge_200']}.",
        "Mayores saltos >=200 (ticker, sector, peg oct → nov, nueva nov → oct, salto):",
    ]
    for f in resumen["mayores_saltos"]:
        lineas.append(
            f"  {f['ticker']} ({f.get('sector') or 'n/d'}): peg {f.get('peg_oct')} → "
            f"{f.get('peg_nov')}; {f['nueva_nov_900']} → {f['nueva_oct_900']} "
            f"(salto {f['salto_solo_peg_900']:+d})")
    corr = resumen["correlacion_vieja_nueva"]
    lineas.append(f"Correlación vieja guardada → nueva (30-nov): "
                  f"{corr if corr is not None else 'sin datos'}.")
    lineas.append(f"Notas nuevas con peg del 30-nov: {resumen['dispersion_nov']}")
    lineas.append(f"Notas nuevas con peg del 30-oct: {resumen['dispersion_oct']}")
    lineas.append("Empresas por nivel (0-9) con peg del 30-nov: "
                  + ", ".join(f"{n}: {c}" for n, c in resumen["niveles"].items()))
    lineas.append("Por sector (n, saltos >=200, correlación vieja→nueva, media nueva 30-nov):")
    for sector, datos in resumen["sectores"].items():
        corr_s = datos["correlacion_vieja_nueva"]
        lineas.append(f"  {sector}: n={datos['n']}, saltos={datos['saltos_ge_200']}, "
                      f"corr={corr_s if corr_s is not None else 'sin datos'}, "
                      f"media={datos['media_nueva_nov']}")
    lineas.append(f"Errores de llamada (cuentan como intento en el tope): {errores}.")
    lineas.append(f"Coste real acumulado: {coste:.4f} USD "
                  f"({'completo' if completo else 'parado por un tope'}).")
    return "\n".join(lineas)


def main() -> int:
    base = Path.home() / "vennett-equipo" / "jev"
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--foto-anterior", type=Path, default=base / "foto_2.csv",
                        help="foto del 30-oct (de ahí sale el pegRatio sustituido)")
    parser.add_argument("--foto-nueva", type=Path, default=base / "foto_3.csv",
                        help="foto del 30-nov (base de todo lo demás y del escaneo 70)")
    parser.add_argument("--auditoria", type=Path, default=base / "auditoria_70.csv",
                        help="notas viejas del escaneo 70 (jev_valuation por ticker)")
    parser.add_argument("--empresas", type=int, default=100)
    parser.add_argument("--salida", type=Path,
                        default=base / "muestra_valoracion_resultado.csv")
    parser.add_argument("--resumen", type=Path,
                        default=base / "muestra_valoracion_resumen.txt")
    parser.add_argument("--run", action="store_true",
                        help="llamar al modelo (exige VENNETT_MUESTRA_OK=1; es de pago)")
    args = parser.parse_args()

    objetivo = min(max(args.empresas, 0), MAX_EMPRESAS)
    if args.empresas > MAX_EMPRESAS:
        print(f"--empresas {args.empresas} se recorta a {MAX_EMPRESAS}: tope duro de "
              f"{MAX_LLAMADAS} llamadas en total.")
    if args.run and args.salida.exists():
        # Corre una sola vez: con resultados ya en disco ni se carga ni se llama.
        print(f"{args.salida} ya existe: esta muestra corre una sola vez. Sin llamadas.")
        return 2
    antes = _cargar_foto(args.foto_anterior)
    despues = _cargar_foto(args.foto_nueva)
    viejas = _cargar_viejas(args.auditoria)
    casos, descartadas = _casos(antes, despues, viejas, objetivo)
    if not casos:
        print("Ninguna empresa cumple peg en ambas fotos con textos distintos. Sin llamadas.")
        return 2
    llamadas = len(casos) * LLAMADAS_POR_EMPRESA
    estimado = llamadas * COSTE_MEDIO_LLAMADA
    cota_total = sum(_coste_maximo_llamada(c["estado_nov"])
                     + _coste_maximo_llamada(c["estado_oct"]) for c in casos)
    print(f"empresas: {len(casos)} (descartadas por peg ausente o texto igual: {descartadas}) | "
          f"llamadas del plan: {llamadas} | coste estimado: {estimado:.4f} USD | "
          f"cota dura de las {llamadas} llamadas (1 token/byte): {cota_total:.4f} USD | "
          f"tope duro: {MAX_LLAMADAS} intentos y {TOPE_USD:.2f} USD")
    if not args.run:
        print("Dry-run: no se llama a ningún modelo. Para ejecutar hace falta el OK de Manuel "
              "y VENNETT_MUESTRA_OK=1 junto a --run.")
        return 0
    if os.environ.get("VENNETT_MUESTRA_OK") != "1":
        print("Falta VENNETT_MUESTRA_OK=1 (el OK de gasto de Manuel, aparte). Sin llamadas.")
        return 2

    from app.config import settings
    from app.llm import jev as jev_mod
    from app.llm.trace import LLMTrace

    traza = LLMTrace()
    provider = jev_mod.JevProvider(api_key=settings.typesafe_api_key, stage="prescore",
                                   recorder=traza)
    filas, coste, completo, intentos, errores = _puntuar(
        provider, casos, destino=args.salida)
    resumen = _resumen(filas)
    texto = _texto_resumen(resumen, coste, completo, intentos, errores)
    args.resumen.parent.mkdir(parents=True, exist_ok=True)
    args.resumen.write_text(texto + "\n", encoding="utf-8")
    print(texto)
    print(f"Crudos en {args.salida}; resumen en {args.resumen}.")
    return 0 if completo else 3


if __name__ == "__main__":
    raise SystemExit(main())
