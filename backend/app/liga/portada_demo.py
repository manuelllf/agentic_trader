"""Datos públicos de la demo de la portada: la foto ordenada por tamaño, el mapa de cada estilo
y la última semana cerrada de las casas. No enseña datos de nadie."""

from __future__ import annotations

import logging
import threading
import time
from dataclasses import replace
from datetime import date
from decimal import Decimal

from pydantic import BaseModel
from sqlalchemy import text

from app.liga import comparativa, estrategias
from app.liga.mercado_stats import numero
from app.liga.motor.catalogo import preparar, primer_fallo
from app.liga.motor.estilos import ESTILOS
from app.liga.motor.formato import redondear
from app.liga.motor.mensajes import presentar
from app.liga.motor.seleccion import N_EMPRESAS, FilaSeleccion, _entran, _nota_exacta, _orden
from app.liga.procesos.comun import fabrica_sistema

ANILLOS_MUSD = (100000, 10000, 1000)
CASAS = ("alpha", "lambda", "omega")
MAX_ELEGIDAS = max(N_EMPRESAS)
_VIDA = 600
_MARGEN = 120  # se renueva en segundo plano esos segundos antes de caducar
_MARGEN_TRABAJO = 360  # el trabajo pasa cada 5 min: con menos margen llegaría al caducar
logger = logging.getLogger(__name__)


class Anillo(BaseModel):
    rango: int
    musd: int


class Cinco(BaseModel):
    ticker: str
    nombre: str
    rango: int
    nota: float


class ReglaDemo(BaseModel):
    clave: str
    params: dict
    detalle: str


class EstiloDemo(BaseModel):
    pasan: int
    mapa: str
    cinco: list[Cinco]
    elegidas: list[Cinco]
    reglas: list[ReglaDemo]


class CasaSemana(BaseModel):
    casa: str
    rentabilidad: Decimal | None
    dif_sp: Decimal | None


class SemanaDemo(BaseModel):
    dia_inicio: date
    dia_fin: date
    sp: Decimal | None
    casa: list[CasaSemana]


class PuntoAcumulado(BaseModel):
    dia_fin: date
    rentabilidad: Decimal
    sp: Decimal


class CasaAcumulada(BaseModel):
    """Acumulado de todas las jornadas cerradas con resultado de la casa, sin filtrar temporada."""
    casa: str
    acumulado: Decimal | None
    sp_acumulado: Decimal | None
    dif_sp_acumulada: Decimal | None
    desde: date | None
    n_jornadas: int
    serie: list[PuntoAcumulado]


class PortadaOut(BaseModel):
    foto_id: int
    notas_del: str | None
    total: int
    anillos: list[Anillo]
    estilos: dict[str, EstiloDemo]
    semana: SemanaDemo | None
    casa_acumulada: list[CasaAcumulada]


class EmpresaRango(BaseModel):
    rango: int
    ticker: str
    nombre: str | None
    musd: float | None
    sector: str | None


_cache: dict[tuple, tuple[float, object]] = {}
_candado = threading.Lock()
_refrescando = False
_hilo: threading.Thread | None = None


def _capitalizacion(empresa) -> float | None:
    cap = numero(empresa.market_cap_usd)
    return cap if cap is not None and cap > 0 else None


def ordenar(empresas) -> list:
    """Con precio, de mayor a menor capitalización (sin dato al final) y por ticker al empatar."""
    con_precio = [e for e in empresas if numero(e.precio) is not None]
    return sorted(con_precio, key=lambda e: (_capitalizacion(e) is None,
                                              -(_capitalizacion(e) or 0), e.ticker))


def codificar_mapa(ordenadas, pasan: set[str]) -> str:
    """Un bit por empresa, 4 por carácter hexadecimal y el más alto primero."""
    digitos = []
    for inicio in range(0, len(ordenadas), 4):
        grupo = [e.ticker in pasan for e in ordenadas[inicio:inicio + 4]]
        grupo += [False] * (4 - len(grupo))
        digitos.append(f"{sum(b << (3 - i) for i, b in enumerate(grupo)):x}")
    return "".join(digitos)


def _anillos(ordenadas) -> list[Anillo]:
    caps = [_capitalizacion(e) or 0 for e in ordenadas]
    return [Anillo(rango=sum(c >= musd * 1_000_000 for c in caps), musd=musd)
            for musd in ANILLOS_MUSD]


def evaluar_receta(ordenadas, contexto, receta) -> tuple[int, str, list[Cinco], list]:
    """Evalúa una receta con el mismo orden, tope por sector y mapa hexadecimal de la portada."""
    rango = {e.ticker: i for i, e in enumerate(ordenadas)}
    preparadas = preparar(receta.reglas)
    pasan: list[FilaSeleccion] = []
    for e in ordenadas:
        if primer_fallo(e, preparadas) is not None:
            continue
        notas = contexto.notas.get(e.ticker)
        if notas is None:
            continue
        exacta = _nota_exacta(notas, receta.pesos, None)
        pasan.append(FilaSeleccion(e, None, None, False, None, None, exacta))
    pasan.sort(key=_orden)
    # Una sola selección con 10: con reparto igual, las 5 primeras coinciden con la de 5.
    entran, _saltadas = _entran(pasan, replace(receta, n_empresas=MAX_ELEGIDAS))
    elegidas = [Cinco(ticker=f.empresa.ticker,
                      nombre=f.empresa.nombre or f.empresa.ticker,
                      rango=rango[f.ticker],
                      nota=round(float(redondear(f.nota_exacta, 4) * 10), 1))
                for f in entran]
    return len(pasan), codificar_mapa(ordenadas, {f.ticker for f in pasan}), elegidas, preparadas


def _estilos_base(ordenadas, contexto) -> dict:
    """Lo que la portada enseña por estilo, sin idioma: cuántas pasan, el mapa y las elegidas.
    La nota exacta solo se calcula para las que pasan, que ordenan la elección."""
    salida = {}
    for clave, estilo in ESTILOS.items():
        receta = estilo.receta()
        n_pasan, mapa, elegidas, preparadas = evaluar_receta(ordenadas, contexto, receta)
        salida[clave] = (n_pasan, mapa, elegidas[:receta.n_empresas], elegidas, preparadas)
    return salida


def _con_idioma(base: dict, idioma: str) -> dict[str, EstiloDemo]:
    salida = {}
    for clave, (n_pasan, mapa, cinco, elegidas, preparadas) in base.items():
        reglas = [ReglaDemo(clave=r.regla.clave, params=dict(r.params),
                            detalle=presentar(r.regla.detalle(r.params), idioma))
                  for r in preparadas]
        salida[clave] = EstiloDemo(pasan=n_pasan, mapa=mapa, cinco=list(cinco),
                                   elegidas=list(elegidas), reglas=reglas)
    return salida


def _estilos(ordenadas, contexto, idioma: str) -> dict[str, EstiloDemo]:
    return _con_idioma(_estilos_base(ordenadas, contexto), idioma)


def _semana(db) -> SemanaDemo | None:
    """Solo cifras oficiales de la última jornada cerrada, sin provisionales."""
    j = db.execute(text("""
        select id, dia_inicio, dia_fin, sp_rentabilidad from liga.jornadas
        where estado = 'cerrada' order by dia_fin desc limit 1""")).one_or_none()
    if j is None:
        return None
    filas = db.execute(text("""
        select e.casa_clave, r.rentabilidad
        from liga.inscripciones i
        join liga.estrategias e on e.id = i.estrategia_id
        left join liga.resultados r on r.inscripcion_id = i.id
        where i.jornada_id = :j and e.casa_clave = any(cast(:casas as text[]))
    """), {"j": j.id, "casas": list(CASAS)}).all()
    por_casa = {f.casa_clave: f for f in filas}
    sp = j.sp_rentabilidad
    casa = [CasaSemana(casa=c, rentabilidad=por_casa[c].rentabilidad,
                       dif_sp=(por_casa[c].rentabilidad - sp)
                       if por_casa[c].rentabilidad is not None and sp is not None else None)
            for c in CASAS if c in por_casa]
    return SemanaDemo(dia_inicio=j.dia_inicio, dia_fin=j.dia_fin, sp=sp, casa=casa)


def _acumular_casas(por_casa: dict[str, list[dict]]) -> list[CasaAcumulada]:
    """Reutiliza la ventana oficial de comparativa para empatar la cifra con /liga."""
    salida = []
    for c in CASAS:
        periodos = por_casa.get(c, [])
        resumen = comparativa.acumular_periodos(periodos)
        if resumen is None:
            salida.append(CasaAcumulada(
                casa=c, acumulado=None, sp_acumulado=None, dif_sp_acumulada=None,
                desde=None, n_jornadas=0, serie=[]))
            continue
        serie = [PuntoAcumulado(**p) for p in comparativa.serie_acumulada_con_sp(periodos)]
        salida.append(CasaAcumulada(
            casa=c, acumulado=resumen["rentabilidad"], sp_acumulado=resumen["sp500"],
            dif_sp_acumulada=resumen["diferencia_pp"], desde=resumen["desde"],
            n_jornadas=resumen["periodos"], serie=serie))
    return salida


def _acumuladas(db) -> list[CasaAcumulada]:
    filas = db.execute(text("""
        select id::text as id, casa_clave from liga.estrategias
        where casa_clave = any(cast(:casas as text[]))
    """), {"casas": list(CASAS)}).mappings().all()
    por_id = {f["casa_clave"]: f["id"] for f in filas}
    cerrados = comparativa.periodos_cerrados(db, list(por_id.values()))
    return _acumular_casas({c: cerrados.get(por_id[c], []) for c in CASAS if c in por_id})


def _notas_del(scan_run_id: int) -> str | None:
    db = fabrica_sistema()
    try:
        fecha = db.execute(text("select scan_at from scan_runs where id = :id"),
                           {"id": scan_run_id}).scalar()
        return fecha.isoformat() if fecha else None
    finally:
        db.close()


def _vigente(clave: tuple, ahora: float):
    guardado = _cache.get(clave)
    return guardado[1] if guardado and ahora - guardado[0] < _VIDA else None


def _guardar(clave: tuple, valor: object) -> None:
    ahora = time.monotonic()
    for k in [k for k, (inicio, _) in _cache.items() if ahora - inicio >= _VIDA]:
        del _cache[k]
    _cache[clave] = (ahora, valor)


def _ordenadas(contexto) -> list:
    clave = ("orden", contexto.foto_id, contexto.scan_run_id)
    ordenadas = _vigente(clave, time.monotonic())
    if ordenadas is None:
        ordenadas = ordenar(contexto.empresas)
        _guardar(clave, ordenadas)
    return ordenadas


def ordenadas_de(contexto) -> list:
    with _candado:
        return _ordenadas(contexto)


def _previa(contexto):
    """El cálculo caro, sin sesión: orden, estilos, anillos y fecha de las notas."""
    ordenadas = _ordenadas(contexto)
    return (ordenadas, _estilos_base(ordenadas, contexto), _anillos(ordenadas),
            _notas_del(contexto.scan_run_id))


def _montar(contexto, previa, semana, acumuladas) -> dict[str, PortadaOut]:
    ordenadas, base, anillos, notas = previa
    return {idioma: PortadaOut(
        foto_id=contexto.foto_id, notas_del=notas, total=len(ordenadas), anillos=anillos,
        estilos=_con_idioma(base, idioma), semana=semana, casa_acumulada=acumuladas)
        for idioma in ("es", "en")}


def _calcular_copias(db, contexto) -> dict[str, PortadaOut]:
    previa = _previa(contexto)
    return _montar(contexto, previa, _semana(db), _acumuladas(db))


def _guardar_copias(datos: dict[str, PortadaOut], contexto) -> None:
    ahora = time.monotonic()
    for k in [k for k, (inicio, _) in _cache.items() if ahora - inicio >= _VIDA]:
        del _cache[k]
    for idioma, valor in datos.items():
        clave = ("portada", contexto.foto_id, contexto.scan_run_id, idioma)
        _cache[clave] = (ahora, valor)


def _renovar(contexto) -> None:
    """Recalcula sin retener conexión ni candado: la sesión solo cubre las dos lecturas."""
    previa = _previa(contexto)
    from app.liga.db import sesion_como

    with sesion_como(None) as db:
        semana = _semana(db)
        acumuladas = _acumuladas(db)
    datos = _montar(contexto, previa, semana, acumuladas)
    with _candado:
        _guardar_copias(datos, contexto)


def _refrescar() -> None:
    global _refrescando, _hilo
    try:
        _renovar(estrategias.contexto_de_referencia())
    except Exception:  # noqa: BLE001
        logger.exception("No se pudo renovar la portada en segundo plano")
    finally:
        with _candado:
            _refrescando = False
            _hilo = None


def _lanzar_refresco() -> None:
    global _refrescando, _hilo
    if _refrescando:
        return
    _refrescando = True
    _hilo = threading.Thread(target=_refrescar, daemon=True)
    _hilo.start()


def mantener_caliente() -> None:
    """Renueva la copia antes de que caduque si toca: arranque y trabajo periódico."""
    global _refrescando
    try:
        contexto = estrategias.contexto_de_referencia()
    except Exception:  # noqa: BLE001
        logger.exception("No se pudo renovar la portada en segundo plano")
        return
    clave = ("portada", contexto.foto_id, contexto.scan_run_id, "es")
    with _candado:
        if _refrescando:
            return
        guardada = _cache.get(clave)
        if guardada is not None and time.monotonic() - guardada[0] < _VIDA - _MARGEN_TRABAJO:
            return
        _refrescando = True
    try:
        _renovar(contexto)
    except Exception:  # noqa: BLE001
        logger.exception("No se pudo renovar la portada en segundo plano")
    finally:
        with _candado:
            _refrescando = False


def portada(db, idioma: str) -> PortadaOut:
    idioma = idioma if idioma in ("es", "en") else "es"
    contexto = estrategias.contexto_de_referencia()
    clave = ("portada", contexto.foto_id, contexto.scan_run_id, idioma)
    with _candado:
        ahora = time.monotonic()
        guardada = _cache.get(clave)
        if guardada is not None and ahora - guardada[0] < _VIDA:
            if ahora - guardada[0] >= _VIDA - _MARGEN:
                _lanzar_refresco()
            return guardada[1]
        datos = _calcular_copias(db, contexto)
        _guardar_copias(datos, contexto)
        return datos[idioma]


def empresa_de_rango(rango: int) -> EmpresaRango | None:
    contexto = estrategias.contexto_de_referencia()
    with _candado:
        ordenadas = _ordenadas(contexto)
    if not 0 <= rango < len(ordenadas):
        return None
    e = ordenadas[rango]
    cap = _capitalizacion(e)
    return EmpresaRango(rango=rango, ticker=e.ticker, nombre=e.nombre,
                        musd=round(cap / 1_000_000) if cap is not None else None,
                        sector=e.sector)
