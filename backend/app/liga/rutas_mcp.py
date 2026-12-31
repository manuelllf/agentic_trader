"""API para asistentes conectados por OAuth (`/liga/mcp`).

Cada ruta exige usuario autenticado (`require_usuario`), corre dentro de `sesion_como(ident)`
para aplicar RLS y proyecta solo datos propios del titular. La unica escritura permitida es crear
borradores privados si el titular habilito ese asistente en `liga.mcp_permisos`.
"""

from __future__ import annotations

import re
import unicodedata
import uuid
from datetime import date, datetime
from decimal import Decimal
from types import SimpleNamespace

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.liga import acceso, comparativa, estrategias, rendimiento, rutas_publicas
from app.liga.auth import Identidad, require_usuario
from app.liga.comparativa import RentabilidadAcumulada
from app.liga.db import db_usuario
from app.liga.motor.rentabilidad import aportes
from app.liga.nombres_empresas import corto
from app.liga.procesos import diario
from app.liga.rutas_estrategias import RecetaIn

router = APIRouter(prefix="/liga/mcp", tags=["liga-mcp"])

_NO_ENCONTRADA = "No existe esa estrategia."
_LIMITE_BORRADORES = acceso.LimiteFrecuencia(tope=5, ventana_s=60 * 60)
_RE_INICIALES = re.compile(r"^[A-ZÑ0-9]{1,2}$")
_CARACTERES_INICIALES = frozenset("ABCDEFGHIJKLMNOPQRSTUVWXYZÑ0123456789")


# ---- Esquemas ------------------------------------------------------------------------------------


class ResumenJornadaMcp(BaseModel):
    numero: int
    dia_base: date
    dia_fin: date
    rentabilidad: Decimal
    sp500: Decimal
    diferencia: Decimal


class EstrategiaMcpOut(BaseModel):
    id: str
    nombre: str
    estado: str
    visibilidad: str
    renueva_cada_dia_1: bool
    ultima_jornada: ResumenJornadaMcp | None = None


class RecetaMcpOut(BaseModel):
    id: int
    idea: str | None
    reglas: list[dict]
    excluidas: list[str]
    catalogo_version: int
    pregunta: str | None
    pesos: dict[str, int]
    n_empresas: int
    reparto: str
    max_por_sector: int
    creada: datetime
    nombres: dict[str, str] | None = None


class PosicionCarteraMcp(BaseModel):
    ticker: str
    nombre: str
    peso: Decimal
    fecha_entrada: date | None = None


class JornadaEnCursoMcp(BaseModel):
    numero: int
    desde: date
    hasta: date
    rentabilidad: Decimal | None = None
    sp500: Decimal | None = None
    diferencia: Decimal | None = None


class MetricasAcumuladasMcp(BaseModel):
    jornadas: int
    acumulado: RentabilidadAcumulada | None = None


class EstrategiaDetalleMcpOut(BaseModel):
    id: str
    nombre: str
    estado: str
    visibilidad: str
    renueva_cada_dia_1: bool
    receta: RecetaMcpOut | None = None
    posiciones: list[PosicionCarteraMcp] = []
    jornada_en_curso: JornadaEnCursoMcp | None = None
    metricas: MetricasAcumuladasMcp


class ResultadoJornadaMcp(BaseModel):
    estrategia_id: str
    estrategia_nombre: str
    jornada: int
    dia_base: date
    dia_fin: date
    rentabilidad: Decimal
    sp500: Decimal
    diferencia: Decimal


class EmpresaAtribucionMcp(BaseModel):
    ticker: str
    nombre: str
    sector: str | None = None
    peso: Decimal
    rentabilidad: Decimal
    aporte: Decimal


class SectorAtribucionMcp(BaseModel):
    sector: str
    peso: Decimal
    aporte: Decimal


class AtribucionMcpOut(BaseModel):
    estrategia_id: str
    estrategia_nombre: str
    jornada: ResumenJornadaMcp
    empresas: list[EmpresaAtribucionMcp] = []
    sectores: list[SectorAtribucionMcp] = []


class PosicionEstrategiaMcp(BaseModel):
    estrategia_id: str
    nombre: str
    posicion: int
    jornadas: int
    rentabilidad_acumulada: Decimal | None = None
    dif_sp: Decimal
    provisional: bool = False


class PosicionMcpOut(BaseModel):
    temporada_id: int | None = None
    temporada_nombre: str | None = None
    total_equipos: int = 0
    jornada_provisional: int | None = None
    sp_temporada: Decimal | None = None
    estrategias: list[PosicionEstrategiaMcp] = []


class BorradorMcpIn(RecetaIn):
    model_config = ConfigDict(extra="forbid")

    nombre: str = Field(min_length=1, max_length=28)


class BorradorMcpOut(BaseModel):
    id: str
    nombre: str
    estado: str
    receta_id: int


# ---- Ayudas --------------------------------------------------------------------------------------


def _resumen_jornada(periodo: dict) -> ResumenJornadaMcp:
    return ResumenJornadaMcp(
        numero=periodo["numero"],
        dia_base=periodo["dia_base"],
        dia_fin=periodo["dia_fin"],
        rentabilidad=periodo["rentabilidad"],
        sp500=periodo["sp500"],
        diferencia=periodo["rentabilidad"] - periodo["sp500"],
    )


def _metricas_de(periodos: list[dict]) -> MetricasAcumuladasMcp:
    # Historial completo de la estrategia, no acumulado de una temporada.
    acum = comparativa.acumular_periodos(periodos)
    return MetricasAcumuladasMcp(
        jornadas=len(periodos),
        acumulado=RentabilidadAcumulada.model_validate(acum) if acum else None,
    )


def _receta_de(db: Session, receta_id: int | None) -> RecetaMcpOut | None:
    if receta_id is None:
        return None
    rf = db.execute(text("""
        select id, idea, reglas, excluidas, catalogo_version, pregunta, peso_negocio,
               peso_precio, peso_deuda, peso_pronto, peso_pregunta, n_empresas, reparto,
               max_por_sector, creada
        from liga.recetas where id = :r
    """), {"r": receta_id}).one_or_none()
    if rf is None:
        return None
    salida = RecetaMcpOut(**estrategias.receta_salida(rf))
    nombradas = sorted(
        {t for r in salida.reglas for t in (r.get("params") or {}).get("empresas", ())}
        | set(salida.excluidas)
    )
    if nombradas:
        oficiales = estrategias.nombres_de_la_foto(nombradas)
        salida.nombres = {t: corto(t, oficiales.get(t)) for t in nombradas}
    return salida


def _sin_tilde(caracter: str) -> str:
    mayus = caracter.upper()
    if mayus == "Ñ":
        return "Ñ"
    return "".join(
        ch for ch in unicodedata.normalize("NFD", mayus) if unicodedata.category(ch) != "Mn"
    )


def _escudo_neutro(nombre: str) -> dict[str, str | None]:
    limpias = [
        "".join(c for c in "".join(_sin_tilde(ch) for ch in palabra) if c in _CARACTERES_INICIALES)
        for palabra in nombre.split()
    ]
    limpias = [p for p in limpias if p]
    if len(limpias) >= 2:
        candidata = limpias[0][0] + limpias[1][0]
    elif len(limpias) == 1:
        candidata = limpias[0][:2]
    else:
        candidata = ""
    return {
        "forma": "circulo",
        "dibujo": "liso",
        "color1": "#0B6E68",
        "color2": "#111827",
        "iniciales": candidata if _RE_INICIALES.match(candidata) else None,
    }


# ---- Rutas ---------------------------------------------------------------------------------------


@router.get("/estrategias", response_model=list[EstrategiaMcpOut])
def listar_estrategias(
    incluir_borradores: bool = True,
    _ident: Identidad = Depends(require_usuario),
    db: Session = Depends(db_usuario),
) -> list[EstrategiaMcpOut]:
    filas = db.execute(text("""
        select id::text as id, nombre, estado, visibilidad, cada_dia_1
        from liga.estrategias
        where dueno_id = (select auth.uid()) and tipo = 'usuario'
          and (:incluir_borradores or estado <> 'borrador')
        order by creada desc
    """), {"incluir_borradores": incluir_borradores}).all()
    if not filas:
        return []
    periodos = comparativa.periodos_cerrados(db, [f.id for f in filas])
    return [
        EstrategiaMcpOut(
            id=f.id,
            nombre=f.nombre,
            estado=f.estado,
            visibilidad=f.visibilidad,
            renueva_cada_dia_1=f.cada_dia_1 == "revisar",
            ultima_jornada=_resumen_jornada(periodos[f.id][-1]) if periodos.get(f.id) else None,
        )
        for f in filas
    ]


@router.get("/estrategias/{id}", response_model=EstrategiaDetalleMcpOut)
def detalle_estrategia(
    id: uuid.UUID,  # noqa: A002
    _ident: Identidad = Depends(require_usuario),
    db: Session = Depends(db_usuario),
) -> EstrategiaDetalleMcpOut:
    # Filtro explicito por dueno: RLS permite leer ajenas publicadas, pero MCP es solo del titular.
    f = db.execute(text("""
        select id::text as id, nombre, estado, visibilidad, cada_dia_1, receta_id
        from liga.estrategias
        where id = :i and dueno_id = (select auth.uid()) and tipo = 'usuario'
    """), {"i": id}).one_or_none()
    if f is None:
        raise HTTPException(404, _NO_ENCONTRADA)

    receta_out = _receta_de(db, f.receta_id)
    ins = db.execute(text("""
        select i.id, j.id as jornada_id, j.numero as jornada_numero,
               j.estado as jornada_estado, j.dia_base
        from liga.inscripciones i join liga.jornadas j on j.id = i.jornada_id
        where i.estrategia_id = :i and i.estado in ('formada', 'cerrada', 'sin_empresas')
          and j.estado in ('formada', 'cerrada')
        order by j.dia_base desc, j.id desc, i.id desc limit 1
    """), {"i": id}).one_or_none()

    posiciones_out: list[PosicionCarteraMcp] = []
    if ins is not None:
        posiciones = db.execute(text(
            "select ticker, peso from liga.posiciones where inscripcion_id = :i order by peso desc"
        ), {"i": ins.id}).all()
        oficiales = estrategias.nombres_de_la_foto([p.ticker for p in posiciones])
        posiciones_out = [
            PosicionCarteraMcp(
                ticker=p.ticker,
                nombre=corto(p.ticker, oficiales.get(p.ticker)),
                peso=p.peso,
                fecha_entrada=ins.dia_base,
            )
            for p in posiciones
        ]

    jornada_en_curso: JornadaEnCursoMcp | None = None
    if ins is not None and ins.jornada_estado == "formada":
        vivo = diario.vivo(ins.jornada_id)
        if vivo:
            fila_viva = vivo["por_inscripcion"].get(ins.id, {})
            jornada_en_curso = JornadaEnCursoMcp(
                numero=ins.jornada_numero,
                desde=ins.dia_base,
                hasta=vivo["dia"],
                rentabilidad=fila_viva.get("rentabilidad"),
                sp500=vivo["sp"],
                diferencia=fila_viva.get("dif"),
            )

    periodos = comparativa.periodos_cerrados(db, [f.id]).get(f.id, [])
    return EstrategiaDetalleMcpOut(
        id=f.id,
        nombre=f.nombre,
        estado=f.estado,
        visibilidad=f.visibilidad,
        renueva_cada_dia_1=f.cada_dia_1 == "revisar",
        receta=receta_out,
        posiciones=posiciones_out,
        jornada_en_curso=jornada_en_curso,
        metricas=_metricas_de(periodos),
    )


@router.get("/resultados", response_model=list[ResultadoJornadaMcp])
def resultados_propios(
    estrategia_id: uuid.UUID | None = None,
    limite: int = Query(12, ge=1, le=52),
    _ident: Identidad = Depends(require_usuario),
    db: Session = Depends(db_usuario),
) -> list[ResultadoJornadaMcp]:
    if estrategia_id is not None:
        filas = db.execute(text("""
            select id::text as id, nombre
            from liga.estrategias
            where id = :i and dueno_id = (select auth.uid()) and tipo = 'usuario'
        """), {"i": estrategia_id}).all()
        if not filas:
            raise HTTPException(404, _NO_ENCONTRADA)
    else:
        filas = db.execute(text("""
            select id::text as id, nombre
            from liga.estrategias
            where dueno_id = (select auth.uid()) and tipo = 'usuario'
        """)).all()
        if not filas:
            return []

    nombres = {f.id: f.nombre for f in filas}
    por_estrategia = comparativa.periodos_cerrados(db, list(nombres))
    todos = [
        (eid, p)
        for eid, lista in por_estrategia.items()
        for p in lista
    ]
    todos.sort(key=lambda item: (item[1]["dia_base"], item[1]["jornada_id"], item[0]), reverse=True)
    return [
        ResultadoJornadaMcp(
            estrategia_id=eid,
            estrategia_nombre=nombres[eid],
            jornada=p["numero"],
            dia_base=p["dia_base"],
            dia_fin=p["dia_fin"],
            rentabilidad=p["rentabilidad"],
            sp500=p["sp500"],
            diferencia=p["rentabilidad"] - p["sp500"],
        )
        for eid, p in todos[:limite]
    ]


@router.get("/estrategias/{id}/atribucion", response_model=AtribucionMcpOut)
def atribucion_estrategia(
    id: uuid.UUID,  # noqa: A002
    jornada: int | None = Query(None, ge=1),
    _ident: Identidad = Depends(require_usuario),
    db: Session = Depends(db_usuario),
) -> AtribucionMcpOut:
    # Solo del titular y solo de una jornada cerrada: lo que la ficha ya enseña a su dueño.
    f = db.execute(text("""
        select id::text as id, nombre
        from liga.estrategias
        where id = :i and dueno_id = (select auth.uid()) and tipo = 'usuario'
    """), {"i": id}).one_or_none()
    if f is None:
        raise HTTPException(404, _NO_ENCONTRADA)

    periodos = comparativa.periodos_cerrados(db, [f.id]).get(f.id, [])
    elegido = next((p for p in periodos if jornada is not None and p["numero"] == jornada),
                   periodos[-1] if jornada is None and periodos else None)
    if elegido is None:
        raise HTTPException(422, "Esa jornada no está cerrada para esta estrategia.")

    ins = db.execute(text("""
        select i.id as inscripcion_id, j.foto_id
        from liga.inscripciones i join liga.jornadas j on j.id = i.jornada_id
        where i.estrategia_id = :e and i.jornada_id = :j limit 1
    """), {"e": id, "j": elegido["jornada_id"]}).one_or_none()
    if ins is None:
        raise HTTPException(422, "Esa jornada no está cerrada para esta estrategia.")

    posiciones = db.execute(text(
        "select ticker, peso from liga.posiciones where inscripcion_id = :i order by ticker"
    ), {"i": ins.inscripcion_id}).all()
    holdings = [(p.ticker, Decimal(str(p.peso))) for p in posiciones]
    tickers = [t for t, _ in holdings]

    foto = {}
    if ins.foto_id is not None and tickers:
        foto = {r.ticker: r for r in db.execute(text("""
            select distinct on (ticker) ticker, name, sector from fundamentals_snapshot
            where foto_id = :f and ticker = any(cast(:t as text[]))
            order by ticker, id desc
        """), {"f": ins.foto_id, "t": tickers}).all()}

    empresas: list[EmpresaAtribucionMcp] = []
    if holdings:
        series = rendimiento._cierres(tickers, elegido["dia_base"])
        try:
            filas = aportes(holdings, series, elegido["dia_base"], elegido["dia_fin"])
        except ValueError:
            raise HTTPException(
                422, "Faltan precios para calcular la atribución de esa jornada.") from None
        for ticker, peso, rent, aporte in filas:
            ref = foto.get(ticker)
            empresas.append(EmpresaAtribucionMcp(
                ticker=ticker,
                nombre=corto(ticker, ref.name if ref else None),
                sector=ref.sector if ref else None,
                peso=peso, rentabilidad=rent, aporte=aporte))

    por_sector: dict[str, SectorAtribucionMcp] = {}
    for e in empresas:
        if e.sector is None:
            continue
        grupo = por_sector.get(e.sector)
        if grupo is None:
            por_sector[e.sector] = SectorAtribucionMcp(
                sector=e.sector, peso=e.peso, aporte=e.aporte)
        else:
            grupo.peso += e.peso
            grupo.aporte += e.aporte
    sectores = sorted(por_sector.values(), key=lambda s: (-s.aporte, s.sector))

    return AtribucionMcpOut(
        estrategia_id=f.id, estrategia_nombre=f.nombre,
        jornada=_resumen_jornada(elegido), empresas=empresas, sectores=sectores)


@router.get("/posicion", response_model=PosicionMcpOut)
def posicion_propia(
    _ident: Identidad = Depends(require_usuario),
    db: Session = Depends(db_usuario),
) -> PosicionMcpOut:
    temporada = rutas_publicas._temporada(db, None)
    if temporada is None:
        return PosicionMcpOut()

    mias_ids = set(db.execute(text("""
        select id::text from liga.estrategias
        where dueno_id = (select auth.uid()) and tipo = 'usuario'
    """)).scalars().all())
    if not mias_ids:
        return PosicionMcpOut(temporada_id=temporada.id, temporada_nombre=temporada.nombre)

    oficiales = db.execute(text(f"""
        select e.id::text as eid, e.nombre, e.creada,
               c.jornadas, c.dif_sp
        from {comparativa.CLASIFICACION_CERRADA} c
        join liga.estrategias e on e.id = c.estrategia_id
        where c.temporada_id = :t
        order by c.dif_sp desc, e.creada, e.id
    """), {"t": temporada.id}).all()

    vivas: dict = {}
    jornada_provisional: int | None = None
    sp_vivo = None

    if rutas_publicas._clasificacion_viva_activa():
        en_juego = db.execute(text("""
            select id, numero, dia_base from liga.jornadas
            where temporada_id = :t and estado = 'formada'
            order by dia_base desc limit 1
        """), {"t": temporada.id}).one_or_none()
        if en_juego is not None:
            vivo = diario.vivo(en_juego.id)
            if vivo and vivo.get("sp") is not None:
                vivas = comparativa.clasificacion_viva(db, temporada.id, vivo, en_juego)
                jornada_provisional = en_juego.numero
                sp_vivo = vivo["sp"]

    filas = {f.eid: SimpleNamespace(**f._mapping) for f in oficiales}
    nuevas = [eid for eid in vivas if eid not in filas]
    if nuevas:
        equipos = db.execute(text("""
            select e.id::text as eid, e.nombre, e.creada
            from liga.estrategias e
            where e.id::text = any(cast(:ids as text[]))
        """), {"ids": nuevas}).all()
        filas.update({f.eid: SimpleNamespace(**f._mapping) for f in equipos})

    acumulados = comparativa.retornos_acumulados(db, list(filas), temporada_id=temporada.id)
    for eid, v in vivas.items():
        if eid not in filas:
            continue
        fila = filas[eid]
        for campo in ("jornadas", "dif_sp"):
            setattr(fila, campo, getattr(v, campo))
        acumulados.pop(eid, None)
        if v.acumulado is not None:
            acumulados[eid] = v.acumulado

    ordenadas = sorted(filas.values(), key=lambda f: (-f.dif_sp, f.creada, f.eid))
    ordenadas = rutas_publicas.ordenar_por_rentabilidad(ordenadas, acumulados)

    propias = [
        PosicionEstrategiaMcp(
            estrategia_id=f.eid,
            nombre=f.nombre,
            posicion=indice + 1,
            jornadas=f.jornadas,
            rentabilidad_acumulada=(
                acumulados[f.eid]["rentabilidad"] if f.eid in acumulados else None
            ),
            dif_sp=f.dif_sp,
            provisional=f.eid in vivas,
        )
        for indice, f in enumerate(ordenadas)
        if f.eid in mias_ids
    ]

    return PosicionMcpOut(
        temporada_id=temporada.id,
        temporada_nombre=temporada.nombre,
        total_equipos=len(ordenadas),
        jornada_provisional=jornada_provisional,
        sp_temporada=comparativa.rentabilidad_sp_temporada(db, temporada.id, sp_vivo),
        estrategias=propias,
    )


@router.post("/borradores", response_model=BorradorMcpOut, status_code=201)
def crear_borrador_mcp(
    body: BorradorMcpIn,
    ident: Identidad = Depends(require_usuario),
    db: Session = Depends(db_usuario),
) -> BorradorMcpOut:
    client_id = ident.claims.get("client_id")
    if not isinstance(client_id, str) or not client_id.strip():
        raise HTTPException(403, "Esta ruta solo puede usarla un asistente conectado.")

    permitido = db.execute(text("""
        select borradores from liga.mcp_permisos
        where usuario_id = (select auth.uid()) and client_id = :c
    """), {"c": client_id}).scalar_one_or_none()
    if not permitido:
        raise HTTPException(
            403,
            "No has dado permiso a este asistente para crear borradores. "
            "Puedes cambiarlo en Tu cuenta.",
        )

    if not _LIMITE_BORRADORES.permitido(ident.uid):
        raise HTTPException(
            429,
            "Has alcanzado el límite de 5 borradores por hora desde asistentes. Espera un poco.",
        )

    escudo = _escudo_neutro(body.nombre)
    fila, receta = estrategias.crear_borrador_con_receta_bd(
        db,
        nombre=body.nombre,
        forma=str(escudo["forma"]),
        dibujo=str(escudo["dibujo"]),
        color1=str(escudo["color1"]),
        color2=str(escudo["color2"]),
        iniciales=escudo["iniciales"],
        idea=body.idea,
        reglas=[r.model_dump() for r in body.reglas],
        excluidas=body.excluidas,
        pregunta=body.pregunta,
        pesos=body.pesos,
        n_empresas=body.n_empresas,
        reparto=body.reparto,
        max_por_sector=body.max_por_sector,
    )
    return BorradorMcpOut(
        id=str(fila.id),
        nombre=fila.nombre,
        estado=fila.estado,
        receta_id=receta.id,
    )
