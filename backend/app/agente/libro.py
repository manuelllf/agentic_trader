"""Libro de papel del agente: caja, posiciones, órdenes y ejecución a la apertura.

Las funciones no hacen commit: lo hace quien llama."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date, datetime, timedelta
from decimal import ROUND_DOWN, Decimal
from zoneinfo import ZoneInfo

from sqlalchemy import select, text
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from app.agente import limites
from app.agente.models import (
    Ejecutada,
    MovimientoCaja,
    Orden,
    Precio,
    Split,
    ValorDiario,
)
from app.commissions import afford_quantity, commission
from app.ledger.money import D, to_cents

NY = ZoneInfo("America/New_York")
CAPITAL_INICIAL = D("5000")
_CERO = D("0")
_UNO = D("1")


@dataclass(frozen=True)
class PrecioApertura:
    ticker: str
    cierre_previo: Decimal
    apertura: Decimal


@dataclass(frozen=True)
class Accion:
    ticker: str
    dia: date
    dividendo: Decimal
    split: Decimal


def abrir_libro(s: Session, fecha: date) -> bool:
    """Mete los 5.000 $ iniciales una sola vez."""
    s.flush()
    hay = s.execute(
        text("select 1 from agente.movimientos_caja where tipo = 'inicial' limit 1")
    ).first()
    if hay is not None:
        return False
    s.add(MovimientoCaja(fecha=fecha, tipo="inicial", importe=CAPITAL_INICIAL,
                         motivo="Capital inicial del libro de papel"))
    s.flush()
    return True


def estado_posiciones(s: Session, hasta: date | None = None) -> dict[str, tuple[Decimal, Decimal]]:
    """ticker -> (acciones, coste medio con comisión de compra), con los splits aplicados.

    `hasta` corta por fecha de Nueva York, para saber qué había en un día pasado."""
    s.flush()
    fills = s.execute(text(
        "select o.ticker, o.lado, e.acciones, e.precio, e.comision, e.ejecutada_en "
        "from agente.ejecutadas e join agente.ordenes o on o.id = e.orden_id "
        "order by e.ejecutada_en, e.id")).all()
    splits = s.execute(text("select ticker, fecha, ratio from agente.splits")).all()

    # Un split en la fecha F afecta a lo comprado antes de F: va antes que los fills de ese día.
    eventos: list[tuple[date, int, int, str, tuple]] = []
    for i, r in enumerate(splits):
        if hasta is None or r.fecha <= hasta:
            eventos.append((r.fecha, 0, i, "split", (r.ticker, r.ratio)))
    for i, r in enumerate(fills):
        dia = r.ejecutada_en.astimezone(NY).date()
        if hasta is None or dia <= hasta:
            datos = (r.ticker, r.lado, r.acciones, r.precio, r.comision)
            eventos.append((dia, 1, i, "fill", datos))
    eventos.sort(key=lambda e: e[:3])

    estado: dict[str, tuple[Decimal, Decimal]] = {}
    for _, _, _, tipo, d in eventos:
        if tipo == "split":
            ticker, ratio = d
            if ticker in estado:
                acc, cm = estado[ticker]
                estado[ticker] = (acc * ratio, cm / ratio)
            continue
        ticker, lado, acc_f, precio, comision = d
        acc, cm = estado.get(ticker, (_CERO, _CERO))
        if lado == "compra":
            nuevas = acc + acc_f
            estado[ticker] = (nuevas, (acc * cm + acc_f * precio + comision) / nuevas)
        else:
            resto = acc - acc_f
            if resto <= _CERO:
                estado.pop(ticker, None)
            else:
                estado[ticker] = (resto, cm)
    return estado


def caja(s: Session) -> Decimal:
    s.flush()
    return D(s.execute(text("select caja from agente.v_caja")).scalar_one())


def factor_splits(s: Session, ticker: str, desde: date, hasta: date) -> Decimal:
    """Producto de los ratios con fecha en (desde, hasta]: lo que separa dos unidades."""
    if hasta <= desde:
        return _UNO
    s.flush()
    filas = s.execute(text(
        "select ratio from agente.splits where ticker = :t and fecha > :d and fecha <= :h "
        "order by fecha"), {"t": ticker, "d": desde, "h": hasta}).all()
    factor = _UNO
    for f in filas:
        factor *= D(f.ratio)
    return factor


def ajustar_serie(s: Session, ticker: str,
                  filas: list[tuple[date, Decimal]], hasta: date | None = None,
                  ) -> list[tuple[date, Decimal]]:
    """Cierres tal como se negociaron llevados a las unidades de `hasta` (la última fila)."""
    if not filas:
        return []
    limite = hasta or max(f for f, _ in filas)
    s.flush()
    splits = [(f, D(r)) for f, r in s.execute(text(
        "select fecha, ratio from agente.splits where ticker = :t and fecha > :d "
        "and fecha <= :h order by fecha"),
        {"t": ticker, "d": min(f for f, _ in filas), "h": limite}).all()]
    out: list[tuple[date, Decimal]] = []
    # El split de la fecha F no toca la barra de F: solo divide las anteriores.
    for fecha, precio in filas:
        factor = _UNO
        for fecha_s, ratio in splits:
            if fecha_s > fecha:
                factor *= ratio
        out.append((fecha, precio / factor))
    return out


def dia_de(marca: datetime | None) -> date | None:
    if marca is None:
        return None
    if marca.tzinfo is None:
        marca = marca.replace(tzinfo=NY)
    return marca.astimezone(NY).date()


def _ultimo_cierre(s: Session, ticker: str, dia: date) -> Decimal | None:
    fila = s.execute(
        text("select fecha, cierre from agente.precios where ticker = :t and fecha <= :d "
             "order by fecha desc limit 1"), {"t": ticker, "d": dia}).first()
    if fila is None:
        return None
    # A las unidades de `dia`: si hubo split entre la barra y ese día, las acciones ya lo llevan.
    return D(fila.cierre) / factor_splits(s, ticker, fila.fecha, dia)


def _armar_cartera(s: Session, dia: date, estado: dict[str, tuple[Decimal, Decimal]],
                   apertura: dict[str, Decimal] | None = None) -> limites.Cartera:
    posiciones: list[limites.Posicion] = []
    for ticker, (acc, cm) in sorted(estado.items()):
        precio = (apertura or {}).get(ticker)
        if precio is None:
            precio = _ultimo_cierre(s, ticker, dia)
        if precio is None:
            raise ValueError(f"Falta el precio de {ticker} a {dia.isoformat()}")
        posiciones.append(limites.Posicion(ticker, acc, cm, precio))
    c = caja(s)
    total = c + sum((p.valor for p in posiciones), _CERO)
    previo = s.execute(
        text("select max(valor_total) from agente.v_valor_diario where fecha <= :d"),
        {"d": dia}).scalar()
    maximo = total if previo is None else max(D(previo), total)
    return limites.Cartera(caja=c, posiciones=tuple(posiciones), valor_maximo=maximo)


def cartera(s: Session, dia: date) -> limites.Cartera:
    """Cartera valorada al último cierre guardado hasta `dia`; sin precio no se inventa nada."""
    return _armar_cartera(s, dia, estado_posiciones(s, dia))


def guardar_precios(
    s: Session, ticker: str,
    barras: list[tuple[date, Decimal | None, Decimal | None, Decimal | None, Decimal, int | None]],
) -> None:
    """Upsert de (fecha, apertura, máximo, mínimo, cierre, volumen)."""
    if not barras:
        return
    filas = [{"ticker": ticker, "fecha": f, "apertura": a, "maximo": mx, "minimo": mn,
              "cierre": c, "volumen": v} for f, a, mx, mn, c, v in barras]
    ins = insert(Precio).values(filas)
    s.execute(ins.on_conflict_do_update(
        index_elements=["ticker", "fecha"],
        set_={k: ins.excluded[k] for k in ("apertura", "maximo", "minimo", "cierre", "volumen")}))


def recalcular_caja_valor_diario(s: Session, desde: date) -> None:
    """Recalcula solo `caja` de `valor_diario` desde `desde`, sin tocar `valor_posiciones`.

    La caja de cada día es el libro reconstruido: movimientos con fecha hasta ese día
    más los fills ejecutados en Nueva York hasta ese día, como en `v_caja`.
    """
    s.flush()
    fechas = s.execute(text(
        "select fecha from agente.valor_diario where fecha >= :d order by fecha"),
        {"d": desde}).scalars().all()
    for fecha in fechas:
        caja_dia = s.execute(text(
            "select coalesce((select sum(importe) from agente.movimientos_caja "
            "where fecha <= :f), 0)"
            " - coalesce((select sum(e.acciones * e.precio + e.comision) "
            "from agente.ejecutadas e join agente.ordenes o on o.id = e.orden_id "
            "where o.lado = 'compra' "
            "and (e.ejecutada_en at time zone 'America/New_York')::date <= :f), 0)"
            " + coalesce((select sum(e.acciones * e.precio - e.comision) "
            "from agente.ejecutadas e join agente.ordenes o on o.id = e.orden_id "
            "where o.lado = 'venta' "
            "and (e.ejecutada_en at time zone 'America/New_York')::date <= :f), 0)"),
            {"f": fecha}).scalar()
        s.execute(text("update agente.valor_diario set caja = :c where fecha = :f"),
                  {"c": caja_dia, "f": fecha})
    s.flush()


def registrar_acciones(s: Session, acciones: list[Accion]) -> int:
    """Splits de todo lo descargado y dividendos de lo que se tenía; devuelve las filas nuevas."""
    s.flush()
    nuevas = 0
    desde_afectado: date | None = None
    for a in acciones:
        # El split se guarda siempre: sin posición también hace falta para comparar la serie.
        if a.split > _CERO and a.split != _UNO:
            r = s.execute(insert(Split).values(ticker=a.ticker, fecha=a.dia, ratio=a.split)
                          .on_conflict_do_nothing(index_elements=["ticker", "fecha"])
                          .returning(Split.id))
            nuevas += len(r.all())
        if a.dividendo > _CERO:
            antes = estado_posiciones(s, a.dia - timedelta(days=1)).get(a.ticker)
            if antes is None:
                continue
            importe = to_cents(antes[0] * a.dividendo)
            if importe == _CERO:
                continue
            r = s.execute(
                insert(MovimientoCaja).values(
                    fecha=a.dia, tipo="dividendo", importe=importe, ticker=a.ticker,
                    motivo=f"Dividendo de {a.ticker}: {a.dividendo} por acción")
                .on_conflict_do_nothing(index_elements=["ticker", "fecha"],
                                        index_where=text("tipo = 'dividendo'"))
                .returning(MovimientoCaja.id))
            if r.all():
                nuevas += 1
                desde_afectado = a.dia if desde_afectado is None else min(desde_afectado, a.dia)
    if desde_afectado is not None:
        recalcular_caja_valor_diario(s, desde_afectado)
    return nuevas


def crear_orden(s: Session, decision_id: int, ticker: str, lado: str, fecha_objetivo: date, *,
                acciones: Decimal | None = None, importe: Decimal | None = None) -> Orden:
    """Idempotente por clave: repetir la misma orden devuelve la que ya existe."""
    clave = f"{decision_id}:{ticker}:{lado}:{fecha_objetivo.isoformat()}"
    s.flush()
    previa = s.execute(select(Orden).where(Orden.clave == clave)).scalar_one_or_none()
    if previa is not None:
        return previa
    o = Orden(decision_id=decision_id, ticker=ticker, lado=lado, acciones=acciones,
              importe_objetivo=importe, fecha_objetivo=fecha_objetivo, clave=clave)
    s.add(o)
    s.flush()
    return o


def _rechazar(o: Orden, estado: str, motivo: str) -> None:
    o.estado = estado
    o.motivo = motivo


def _fecha_decision(s: Session, o: Orden) -> date | None:
    return s.execute(text(
        "select fecha_ny from agente.decisiones where id = :i"),
        {"i": o.decision_id}).scalar()


def _acciones_ajustadas(s: Session, o: Orden, dia: date) -> Decimal:
    """Acciones pedidas en las unidades del día de ejecución, con los splits desde la decisión."""
    fecha_decision = _fecha_decision(s, o)
    if fecha_decision is None:
        return D(o.acciones)
    factor = factor_splits(s, o.ticker, fecha_decision, dia)
    return (D(o.acciones) * factor).quantize(limites.PASO_ACCIONES, rounding=ROUND_DOWN)


def _objetivo_venta_total(s: Session, o: Orden, dia: date) -> Decimal | None:
    """Acciones de la venta total ya ajustadas por splits, sin redondear; `None` si no lo es.

    «Total» es la posición que había al decidir, no la que haya al ejecutar: lo comprado
    después de la decisión no se vende con esta orden (queda en la posición) y lo vendido
    por otra orden entre medias no se vende dos veces (se topa a lo tenido al ejecutar).
    Reconocer el total exacto, y vender su ajuste sin pasar por el redondeo a cuatro
    decimales, deja la posición a cero exacto tras un split cuyo ratio no cae en cuatro
    decimales, sin polvo residual. Las órdenes guardadas antes de que el tool publicara las
    acciones exactas traen el artefacto de aquel float (`Decimal(str(float(pos)))`): se
    reconoce ese valor exacto, no una banda de tolerancia.
    """
    fecha_decision = _fecha_decision(s, o)
    if fecha_decision is None:
        return None
    en_decision = estado_posiciones(s, hasta=fecha_decision).get(o.ticker, (_CERO, _CERO))[0]
    if en_decision <= _CERO:
        return None
    decididas = D(o.acciones)
    if decididas != en_decision and decididas != Decimal(str(float(en_decision))):
        return None
    return en_decision * factor_splits(s, o.ticker, fecha_decision, dia)


def _ejecutar_venta(s: Session, o: Orden, dia: date, p: PrecioApertura, ahora: datetime,
                    parada: bool, aperturas: dict[str, Decimal]) -> None:
    estado = estado_posiciones(s)
    tengo = estado.get(o.ticker, (_CERO, _CERO))[0]
    if o.acciones is not None:
        total = _objetivo_venta_total(s, o, dia)
        if total is not None:
            # La posición de la decisión ajustada por splits, sin pasar de lo tenido ahora:
            # lo comprado tras decidir se queda; una parcial nunca pasa de lo tenido.
            acciones = min(tengo, total)
        else:
            acciones = min(_acciones_ajustadas(s, o, dia), tengo)
    else:
        pedidas = limites.acciones_por_importe(D(o.importe_objetivo), p.apertura)
        acciones = min(pedidas, tengo)
    cart = _armar_cartera(s, dia, estado, aperturas)
    v = limites.comprobar_venta(limites.PropuestaVenta(o.ticker, acciones), cart, parada)
    if v:
        _rechazar(o, "rechazada_limites", ",".join(x.codigo for x in v))
        return
    _fill(s, o, ahora, acciones, p.apertura)


def proximo_evento(s: Session, ticker: str, hoy: date, declarado: date | None) -> date | None:
    """Próximo evento que manda: la más próxima hoy o futura entre la base y la declarada.

    Una fecha de la base ilegible o ya pasada no cuenta; la declarada sigue valiendo.
    """
    s.flush()
    bruto = s.execute(text(
        "select datos->>'next_earnings_date' from agente.fundamentales where ticker = :t"),
        {"t": ticker}).scalar()
    try:
        desde_base = date.fromisoformat(str(bruto)[:10]) if bruto else None
    except ValueError:
        desde_base = None
    candidatas = [f for f in (desde_base, declarado) if f is not None and f >= hoy]
    return min(candidatas) if candidatas else None


def _ejecutar_compra(s: Session, o: Orden, dia: date, p: PrecioApertura, ahora: datetime,
                     parada: bool, aperturas: dict[str, Decimal]) -> None:
    if not limites.apertura_permite_compra(p.cierre_previo, p.apertura):
        _rechazar(o, "rechazada_apertura",
                  f"Apertura {p.apertura} sobre cierre previo {p.cierre_previo}: hueco excesivo")
        return
    if o.acciones is not None:
        acciones = _acciones_ajustadas(s, o, dia)
    else:
        gastable = min(D(o.importe_objetivo), caja(s))
        acciones = afford_quantity(gastable, p.apertura, limites.PASO_ACCIONES)
    if acciones <= _CERO:
        _rechazar(o, "rechazada_limites", "importe_demasiado_pequeno")
        return
    cart = _armar_cartera(s, dia, estado_posiciones(s), aperturas)
    propuesta = limites.PropuestaCompra(o.ticker, acciones * p.apertura, p.apertura,
                                        salidas="orden", ruptura="orden",
                                        proximo_evento=proximo_evento(s, o.ticker, dia, None))
    v = limites.comprobar_compra(propuesta, cart, dia, parada)
    if v:
        _rechazar(o, "rechazada_limites", ",".join(x.codigo for x in v))
        return
    _fill(s, o, ahora, acciones, p.apertura)


def _fill(s: Session, o: Orden, ahora: datetime, acciones: Decimal, precio: Decimal) -> None:
    s.add(Ejecutada(orden_id=o.id, ejecutada_en=ahora, acciones=acciones, precio=precio,
                    comision=commission(acciones, precio)))
    o.estado = "ejecutada"


def ejecutar_pendientes(s: Session, dia: date, precios: dict[str, PrecioApertura],
                        ahora: datetime, parada: bool) -> list[tuple[int, str]]:
    """Ejecuta a la apertura las órdenes pendientes hasta `dia`; ventas primero para liberar caja.
    Si una orden lleva más de 3 días naturales sin apertura, se cancela para no quedar huérfana."""
    if ahora.tzinfo is None:
        ahora = ahora.replace(tzinfo=NY)
    s.flush()
    pendientes = s.execute(
        select(Orden).where(Orden.estado == "pendiente", Orden.fecha_objetivo <= dia)
        .order_by(Orden.id)).scalars().all()
    ordenadas = ([o for o in pendientes if o.lado == "venta"]
                 + [o for o in pendientes if o.lado == "compra"])
    aperturas = {t: p.apertura for t, p in precios.items()}
    salida: list[tuple[int, str]] = []
    for o in ordenadas:
        if (dia - o.fecha_objetivo).days > 5:
            _rechazar(o, "cancelada", "Caducada sin precio de apertura tras 3 sesiones")
            s.flush()
            salida.append((o.id, o.estado))
            continue
        p = precios.get(o.ticker)
        if p is None:
            continue
        if o.lado == "venta":
            _ejecutar_venta(s, o, dia, p, ahora, parada, aperturas)
        else:
            _ejecutar_compra(s, o, dia, p, ahora, parada, aperturas)
        s.flush()
        salida.append((o.id, o.estado))
    return salida


def guardar_valor_diario(s: Session, dia: date) -> None:
    c = cartera(s, dia)
    valor = sum((p.valor for p in c.posiciones), _CERO)
    ins = insert(ValorDiario).values(fecha=dia, caja=c.caja, valor_posiciones=valor)
    s.execute(ins.on_conflict_do_update(
        index_elements=["fecha"],
        set_={"caja": ins.excluded.caja, "valor_posiciones": ins.excluded.valor_posiciones}))
