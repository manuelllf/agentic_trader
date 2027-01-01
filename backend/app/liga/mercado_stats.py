"""Estadísticas de la foto compartidas por mercado y vista previa."""

import math
import threading
import time
from collections import Counter, OrderedDict
from copy import deepcopy
from statistics import median

from sqlalchemy import text

from app.liga import catalogo_bd, estrategias
from app.liga.motor.catalogo import CATALOGO, preparar, regla_de, reglas_de_datos
from app.liga.motor.estilos import ESTILOS
from app.liga.motor.formato import a_decimal
from app.liga.motor.mensajes import presentar
from app.liga.motor.seleccion import mascaras_reglas, seleccionar
from app.liga.procesos.comun import fabrica_sistema
from app.per import per_desconocido

BANDAS = ("micro", "pequenas", "medianas", "grandes", "gigantes")
_CAMPOS = {
    "barata": ("per", 1), "dividendo": ("dividend_yield_pct", 1),
    "crecen": ("crecimiento_ventas", 100), "margen": ("margen_operativo", 100),
    "rentables": ("roe", 100), "fcf": ("fcf_pct", 1), "roa": ("roa", 100),
    "margen_neto": ("margen_neto", 100), "deuda_pn": ("deuda_pn_pct", 1),
    "payout": ("payout_pct", 1), "fuerza_sp": ("vs_sp_52s", 1),
    "liquidez": ("volumen_usd_dia", 1), "directivos": ("directivos_pct", 1),
    "cortos": ("cortos_pct", 1), "tamano": ("market_cap_usd", 0.000001),
    "grandes": ("market_cap_usd", 0.000001), "medianas": ("market_cap_usd", 0.000001),
    "pequenas": ("market_cap_usd", 0.000001),
    "pb": ("pb", 1), "ev_ebitda": ("ev_ebitda", 1),
    "beta": ("beta", 1), "liquidez_corriente": ("liquidez_corriente", 1),
}
_cache = {}
_candado = threading.Lock()
_CACHE_BASE_MAX = 2
_cache_base: OrderedDict[int, tuple[tuple, Counter, dict]] = OrderedDict()


def olvidar_cache_stats() -> None:
    """Vacía la caché de métricas base del mercado por foto."""
    with _candado:
        _cache_base.clear()


def numero(valor):
    if valor is None:
        return None
    tipo = type(valor)
    if tipo is float:
        return valor if math.isfinite(valor) else None
    if tipo is int:
        return float(valor)
    dato = a_decimal(valor)
    return float(dato) if dato is not None else None


def valor_regla(empresa, clave):
    if clave in _CAMPOS:
        campo, escala = _CAMPOS[clave]
        valor = numero(getattr(empresa, campo))
        if campo == "per" and per_desconocido(valor):
            return None
        return valor * escala if valor is not None else None
    if clave in ("deuda", "caja_neta"):
        deuda, caja = numero(empresa.deuda_total), numero(empresa.caja_total)
        if deuda is None or caja is None:
            return None
        if clave == "caja_neta":
            return caja - deuda
        if deuda <= caja:
            return 0.0
        ebitda = numero(empresa.ebitda)
        return (deuda - caja) / ebitda if ebitda and ebitda > 0 else None
    if clave in ("castigadas", "castigadas_pct"):
        precio, maximo = numero(empresa.precio), numero(empresa.max_52s)
        if precio is None or precio <= 0 or maximo is None or maximo <= 0:
            return None
        return 100 * (1 - precio / maximo)
    regla = regla_de(clave)
    if regla is not None and regla.de_datos:
        if regla.campo:
            return numero(getattr(empresa, regla.campo))
        return 1.0 if not regla.industrias or empresa.industria else None
    campo = "industria" if clave in ("sin_bancos", "sin_tabaco", "solo_chips") else "sector"
    return 1.0 if getattr(empresa, campo) else None


def histograma(valores, minimo, maximo, logaritmico=False):
    tramos = [0] * 36
    transformar = math.log if logaritmico else float
    inferior, superior = transformar(minimo), transformar(maximo)
    for valor in valores:
        if valor <= minimo or superior == inferior:
            indice = 0
        elif valor >= maximo:
            indice = 35
        else:
            indice = min(35, int(36 * (transformar(valor) - inferior) / (superior - inferior)))
        tramos[indice] += 1
    return tramos


def banda(empresa):
    cap = numero(empresa.market_cap_usd)
    if cap is None or cap <= 0:
        return None
    return BANDAS[sum(cap >= limite * 1_000_000 for limite in (300, 2000, 10000, 200000))]


def tamanos(empresas):
    cuentas = Counter(banda(e) for e in empresas)
    return {clave: cuentas[clave] for clave in BANDAS}


def metricas(empresas):
    """Medianas del perfil: margen y crecimiento en %, PER y beta tal cual, dividendo medio en %."""
    salida = {}
    for clave, campo in (("per", "per"), ("margen_operativo", "margen_operativo"),
                         ("crecimiento", "crecimiento_ventas"), ("beta", "beta")):
        escala = 100 if campo in ("margen_operativo", "crecimiento_ventas") else 1
        valores = [v * escala for e in empresas
                   if (v := numero(getattr(e, campo))) is not None
                   and not (campo == "per" and per_desconocido(v))]
        salida[clave] = median(valores) if valores else None
    salida["dividendo_medio"] = (sum(max(0, numero(e.dividend_yield_pct) or 0)
                                      for e in empresas) / len(empresas) if empresas else None)
    return salida


def _base_mercado(empresas):
    if type(empresas) is not tuple:
        return Counter(e.sector for e in empresas if e.sector), metricas(empresas)
    emp_id = id(empresas)
    with _candado:
        hit = _cache_base.get(emp_id)
        if hit is not None and hit[0] is empresas:
            _cache_base.move_to_end(emp_id)
            return hit[1], dict(hit[2])
    mercado_cnt = Counter(e.sector for e in empresas if e.sector)
    metricas_base = metricas(empresas)
    with _candado:
        _cache_base[emp_id] = (empresas, mercado_cnt, metricas_base)
        _cache_base.move_to_end(emp_id)
        while len(_cache_base) > _CACHE_BASE_MAX:
            _cache_base.popitem(last=False)
    return mercado_cnt, dict(metricas_base)


def perfil_y_avisos(empresas, resultado, receta, pasan):
    elegidas = [e.fila.empresa for e in resultado.elegidas]
    mercado, metricas_mercado = _base_mercado(empresas)
    pesos = Counter()
    for e in resultado.elegidas:
        pesos[e.fila.empresa.sector] += float(e.peso)
    sectores = [{"sector": s, "peso": pesos[s],
                 "cuota_mercado": 100 * mercado[s] / len(empresas) if empresas else 0}
                for s in sorted(set(mercado) | {s for s in pesos if s})]
    avisos = []
    if len(elegidas) < receta.n_empresas:
        avisos.append({"codigo": "caja", "huecos": receta.n_empresas - len(elegidas),
                       "pct": float(resultado.caja_pct)})
    concentradas = [(s, p) for s, p in pesos.items() if p >= 60]
    for sector, pct in concentradas:
        avisos.append({"codigo": "concentracion", "sector": sector, "pct": pct})
    if not concentradas:
        for sector in ("Financial Services", "Healthcare", "Technology"):
            if not pesos[sector]:
                avisos.append({"codigo": "sin_sector", "sector": sector,
                               "cuota": 100 * mercado[sector] / len(empresas) if empresas else 0})
                break
    if pasan < 15:
        avisos.append({"codigo": "pocas", "n": pasan})
    return {"cartera": metricas(elegidas), "mercado": metricas_mercado,
            "tamanos": tamanos(elegidas), "sectores": sectores}, avisos


def por_regla(empresas, receta, locale):
    reglas = preparar(receta.reglas)
    if not reglas:
        return []
    mascaras = mascaras_reglas(empresas, reglas)
    sin_ella = _sin_ella_mascaras(reglas, mascaras, len(empresas))
    return [{"clave": r.regla.clave, "sola": m.bit_count(),
             "sin_ella": sin_ella[k],
             "detalle": presentar(r.regla.detalle(r.params), locale)}
            for k, (r, m) in enumerate(zip(reglas, mascaras, strict=True))]


def _sin_ella_mascaras(reglas, mascaras, n):
    """Cuántas pasarían sin cada regla usando operaciones de bits en O(R)."""
    total = len(reglas)
    todos = (1 << n) - 1
    idx_exigidas = [k for k, r in enumerate(reglas) if not r.regla.suma]
    idx_suman = [k for k, r in enumerate(reglas) if r.regla.suma]

    pref_ex = [todos] * (len(idx_exigidas) + 1)
    for j, k in enumerate(idx_exigidas):
        pref_ex[j + 1] = pref_ex[j] & mascaras[k]
    suf_ex = [todos] * (len(idx_exigidas) + 1)
    for j in range(len(idx_exigidas) - 1, -1, -1):
        suf_ex[j] = suf_ex[j + 1] & mascaras[idx_exigidas[j]]
    todas_exigidas = pref_ex[len(idx_exigidas)]

    pref_su = [0] * (len(idx_suman) + 1)
    for j, k in enumerate(idx_suman):
        pref_su[j + 1] = pref_su[j] | mascaras[k]
    suf_su = [0] * (len(idx_suman) + 1)
    for j in range(len(idx_suman) - 1, -1, -1):
        suf_su[j] = suf_su[j + 1] | mascaras[idx_suman[j]]
    todas_suman = pref_su[len(idx_suman)] if idx_suman else todos

    salida = [0] * total
    for j, k in enumerate(idx_exigidas):
        sin_k = pref_ex[j] & suf_ex[j + 1]
        salida[k] = (sin_k & todas_suman).bit_count()
    for j, k in enumerate(idx_suman):
        sin_k = todos if len(idx_suman) == 1 else (pref_su[j] | suf_su[j + 1])
        salida[k] = (todas_exigidas & sin_k).bit_count()
    return salida


def _sin_ella_todas(reglas, vectores, n):
    """Cuántas pasarían sin cada regla, con el mismo resultado que recorrerlas todas.
    Los fallos de las exigidas y los aciertos de las que suman se cuentan una sola vez por
    empresa: quitar una regla solo ajusta su voto, sin coste cuadrático en reglas."""
    fallos_exigidas = [0] * n
    aciertos_suma = [0] * n
    total_suma = 0
    for r, vector in zip(reglas, vectores, strict=True):
        if r.regla.suma:
            total_suma += 1
            for i, cumple in enumerate(vector):
                if cumple:
                    aciertos_suma[i] += 1
        else:
            for i, cumple in enumerate(vector):
                if not cumple:
                    fallos_exigidas[i] += 1
    salida = []
    for r, vector in zip(reglas, vectores, strict=True):
        if r.regla.suma:
            quedan = total_suma - 1
            salida.append(sum(
                fallos_exigidas[i] == 0
                and (quedan == 0 or aciertos_suma[i] - (1 if vector[i] else 0) > 0)
                for i in range(n)))
        else:
            salida.append(sum(
                fallos_exigidas[i] - (0 if vector[i] else 1) == 0
                and (total_suma == 0 or aciertos_suma[i] > 0)
                for i in range(n)))
    return salida


def _pasan_sin(quitada, reglas, vectores, n):
    """Cuántas pasarían sin esa regla. De las que suman basta con cumplir una."""
    quedan = [(r.regla.suma, v) for k, (r, v) in enumerate(zip(reglas, vectores, strict=True))
              if k != quitada]
    exigidas = [v for suma, v in quedan if not suma]
    suman = [v for suma, v in quedan if suma]
    return sum(all(v[i] for v in exigidas) and (not suman or any(v[i] for v in suman))
               for i in range(n))


def calcular_mercado(contexto, notas_del, ampliado=False):
    empresas = [e for e in contexto.empresas if numero(e.precio) is not None]
    n = len(empresas)
    reglas = {}
    de_datos = {k: r for k, r in reglas_de_datos().items() if r.ofrecida} if ampliado else {}
    for clave, regla in {**CATALOGO, **de_datos}.items():
        valores = [v for e in empresas if (v := valor_regla(e, clave)) is not None]
        parametros = [p for p in regla.parametros if p.tipo in ("numero", "lista")]
        if parametros:
            p = parametros[0]
            minimo = float(min(p.valores) if p.valores else p.minimo)
            maximo = float(max(p.valores) if p.valores else p.maximo)
        else:
            minimo, maximo = min(valores, default=0), max(valores, default=1)
        params = regla.params_por_defecto()
        tiene_defecto = all(p.nombre in params for p in regla.parametros)
        reglas[clave] = {
            "cobertura": round(100 * len(valores) / n) if n else 0,
            "mediana": median(valores) if valores else None,
            "histograma": histograma(valores, minimo, maximo,
                                      any(p.tipo == "lista" for p in parametros)),
            "sola": sum(regla.evaluar(e, params) is None for e in empresas)
                    if tiene_defecto else 0,
        }
    estilos = {}
    for clave, estilo in ESTILOS.items():
        resultado = seleccionar(empresas, estilo.receta(), contexto.notas)
        estilos[clave] = {"pasan": len(resultado.pasan), "entran": len(resultado.elegidas)}
    return {"foto_id": contexto.foto_id, "notas_del": notas_del, "n": n,
            "reglas": reglas, "bandas": tamanos(empresas), "estilos": estilos,
            "sectores": dict(Counter(e.sector for e in empresas if e.sector))}


# La clave ya cambia con la foto, el escaneo y las reglas ofrecidas: el tiempo solo evita que
# una entrada vieja se quede para siempre. Calcularlo cuesta unos 5 s y lo pide la pantalla Crear.
_VIDA_CACHE = 6 * 3600


def precalentar():
    """Deja calculado el mercado al arrancar, para que la primera persona en Crear no lo espere."""
    for ampliado in (False, True):
        mercado(ampliado)


def mercado(ampliado=False):
    contexto = estrategias.contexto_de_referencia()
    ofrecidas = frozenset()
    if ampliado:
        catalogo_bd.refrescar()
        ofrecidas = frozenset(k for k, r in reglas_de_datos().items() if r.ofrecida)
    # Una regla recién activada tiene que traer ya sus cifras: por eso van en la clave.
    clave = (contexto.foto_id, contexto.scan_run_id, ampliado, ofrecidas)
    with _candado:
        ahora = time.monotonic()
        if clave in _cache and ahora - _cache[clave][0] < _VIDA_CACHE:
            return deepcopy(_cache[clave][1])
        db = fabrica_sistema()
        try:
            fecha = db.execute(text("select scan_at from scan_runs where id = :id"),
                               {"id": contexto.scan_run_id}).scalar()
            notas_del = fecha.isoformat() if fecha else None
        finally:
            db.close()
        salida = calcular_mercado(contexto, notas_del, ampliado)
        caducadas = [k for k, (inicio, _) in _cache.items() if ahora - inicio >= _VIDA_CACHE]
        for k in caducadas:
            del _cache[k]
        _cache[clave] = (time.monotonic(), salida)
        return deepcopy(salida)
