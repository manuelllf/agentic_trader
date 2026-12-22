"""La ventana de cambios. Del corte a las 09:00 de Nueva York del primer día de la semana,
la cartera ya está formada y «Cambiar» la rehace con la misma foto, las mismas notas y las
respuestas guardadas, al precio del día base: no usa IA. El resto de la semana, «Cambiar» prepara
la receta del siguiente corte; si ya hay escaneo nuevo del mes, se ve la cartera de la semana
que viene.

Va con una sesión de sistema (las inscripciones y sus posiciones no se escriben como usuario), así
que la propiedad de la estrategia se comprueba aquí, no con RLS."""

from __future__ import annotations

import uuid
from dataclasses import dataclass
from datetime import UTC, datetime
from types import SimpleNamespace

from fastapi import HTTPException
from sqlalchemy import select, text
from sqlalchemy.orm import Session

from app import precios
from app.i18n import current_locale, translate
from app.liga import estrategias
from app.liga.models import Jornada, Posicion, Receta
from app.liga.motor.catalogo import RecetaNoValida, preparar, primer_fallo
from app.liga.motor.mensajes import presentar
from app.liga.nombres_empresas import corto, nombre_completo, nombres_referencia
from app.liga.procesos import datos, formar
from app.liga.procesos.comun import Fabrica, auditar, fabrica_sistema, sesion

FASE_FORMANDO = "formando"
FASE_CAMBIOS = "cambios"
FASE_SIGUIENTE = "siguiente"
_VUELTAS_PRECIOS = 4

_VENTANA = text("""
    select j.id as jornada_id, j.estado, j.dia_inicio,
           ((j.dia_inicio + time '09:00') at time zone 'America/New_York') as cierra,
           i.id as inscripcion_id, i.receta_id as receta_inscripcion,
           e.estado as estado_estrategia
    from liga.jornadas j
    join liga.estrategias e on e.id = cast(:e as uuid)
    left join liga.inscripciones i on i.jornada_id = j.id and i.estrategia_id = e.id
    where j.estado in ('programada', 'formada')
      and j.cierre_inscripcion <= :ahora
      and :ahora < ((j.dia_inicio + time '09:00') at time zone 'America/New_York')
    order by j.dia_inicio
    limit 1
""")


_SIGUIENTE = text("""
    select j.id as jornada_id, j.cierre_inscripcion as cierra,
           actual.id as inscripcion_id, actual.receta_id as receta_inscripcion
    from liga.jornadas j
    join liga.estrategias e on e.id = cast(:e as uuid)
    left join lateral (
        select i.id, i.receta_id from liga.inscripciones i
        join liga.jornadas formada on formada.id = i.jornada_id
        where i.estrategia_id = e.id and formada.estado = 'formada'
        order by formada.dia_base desc limit 1
    ) actual on true
    where j.estado = 'programada' and e.estado in ('apuntada', 'jugando')
      and j.cierre_inscripcion > :ahora
    order by j.dia_base limit 1
""")


@dataclass(frozen=True)
class Ventana:
    fase: str
    jornada_id: int
    cierra: datetime
    inscripcion_id: int | None = None
    receta_inscripcion: int | None = None
    estrategia_id: uuid.UUID | str | None = None


def ventana_de(db: Session, estrategia_id: uuid.UUID | str,
               ahora: datetime | None = None) -> Ventana | None:
    """Formando bloquea; cambios rehace la cartera hasta la apertura;
    siguiente prepara la receta del próximo corte."""
    ahora = ahora or datetime.now(UTC)
    parametros = {"e": estrategia_id, "ahora": ahora}
    fila = db.execute(_VENTANA, parametros).one_or_none()
    if fila is not None:
        base = {"jornada_id": fila.jornada_id, "cierra": fila.cierra,
                "estrategia_id": estrategia_id}
        if fila.estado == "formada" and fila.inscripcion_id is not None:
            return Ventana(FASE_CAMBIOS, inscripcion_id=fila.inscripcion_id,
                           receta_inscripcion=fila.receta_inscripcion, **base)
        if fila.estado == "programada" and fila.estado_estrategia in ("apuntada", "jugando"):
            return Ventana(FASE_FORMANDO, **base)
    fila = db.execute(_SIGUIENTE, parametros).one_or_none()
    if fila is None:
        return None
    return Ventana(FASE_SIGUIENTE, fila.jornada_id, fila.cierra, fila.inscripcion_id,
                   fila.receta_inscripcion, estrategia_id)


_VENTANA_LOTE = text("""
    select distinct on (e.id) e.id as estrategia_id, j.id as jornada_id, j.estado,
           ((j.dia_inicio + time '09:00') at time zone 'America/New_York') as cierra,
           i.id as inscripcion_id, i.receta_id as receta_inscripcion,
           e.estado as estado_estrategia
    from liga.estrategias e
    join liga.jornadas j
      on j.estado in ('programada', 'formada')
     and j.cierre_inscripcion <= :ahora
     and :ahora < ((j.dia_inicio + time '09:00') at time zone 'America/New_York')
    left join liga.inscripciones i on i.jornada_id = j.id and i.estrategia_id = e.id
    where e.id = any(:ids)
    order by e.id, j.dia_inicio
""")

_SIGUIENTE_LOTE = text("""
    select distinct on (e.id) e.id as estrategia_id, j.id as jornada_id,
           j.cierre_inscripcion as cierra,
           actual.id as inscripcion_id, actual.receta_id as receta_inscripcion
    from liga.estrategias e
    join liga.jornadas j
      on j.estado = 'programada' and j.cierre_inscripcion > :ahora
    left join lateral (
        select i.id, i.receta_id from liga.inscripciones i
        join liga.jornadas formada on formada.id = i.jornada_id
        where i.estrategia_id = e.id and formada.estado = 'formada'
        order by formada.dia_base desc limit 1
    ) actual on true
    where e.id = any(:ids) and e.estado in ('apuntada', 'jugando')
    order by e.id, j.dia_base
""")


def ventanas_de(db: Session, estrategia_ids, ahora: datetime | None = None) -> dict[str, Ventana]:  # noqa: ANN001
    """Las ventanas de varias estrategias con dos consultas, sin repetir la búsqueda por una.
    Misma lógica que `ventana_de`: primero la jornada que cierra; si no da fase, la siguiente."""
    ids = list(estrategia_ids)
    if not ids:
        return {}
    ahora = ahora or datetime.now(UTC)
    salida: dict[str, Ventana] = {}
    for fila in db.execute(_VENTANA_LOTE, {"ids": ids, "ahora": ahora}):
        clave = str(fila.estrategia_id)
        base = {"jornada_id": fila.jornada_id, "cierra": fila.cierra,
                "estrategia_id": fila.estrategia_id}
        if fila.estado == "formada" and fila.inscripcion_id is not None:
            salida[clave] = Ventana(FASE_CAMBIOS, inscripcion_id=fila.inscripcion_id,
                                    receta_inscripcion=fila.receta_inscripcion, **base)
        elif fila.estado == "programada" and fila.estado_estrategia in ("apuntada", "jugando"):
            salida[clave] = Ventana(FASE_FORMANDO, **base)
    # Sin fase en la primera consulta (o sin fila) toca buscar la siguiente, como en `ventana_de`.
    buscar = [i for i in ids if str(i) not in salida]
    if buscar:
        for fila in db.execute(_SIGUIENTE_LOTE, {"ids": buscar, "ahora": ahora}):
            salida[str(fila.estrategia_id)] = Ventana(
                FASE_SIGUIENTE, fila.jornada_id, fila.cierra, fila.inscripcion_id,
                fila.receta_inscripcion, fila.estrategia_id)
    return salida


def exigir_fuera_de_la_ventana(db: Session, estrategia_id: uuid.UUID | str,
                               ahora: datetime | None = None) -> None:
    """Mientras se forma y hasta que abre la semana, la estrategia solo admite
    Cambiar y Recuperar."""
    v = ventana_de(db, estrategia_id, ahora)
    if v is not None and v.fase in (FASE_FORMANDO, FASE_CAMBIOS):
        raise HTTPException(409, translate("liga_changes_locked"))


# --- Cambiar y Recuperar ------------------------------------------------------------------------


def _la_suya(db: Session, usuario_id: str, estrategia_id: uuid.UUID) -> SimpleNamespace:
    fila = db.execute(text("""
        select id, nombre, dueno_id::text as dueno, tipo, cada_dia_1, receta_id
        from liga.estrategias where id = :e for update
    """), {"e": estrategia_id}).one_or_none()
    if fila is None or fila.dueno != usuario_id or fila.tipo != "usuario":
        raise HTTPException(404, "No existe esa estrategia.")
    return SimpleNamespace(**fila._mapping)


def _sin_precio_de_la_formacion(db: Session, jornada_id: int) -> set[str]:
    """Los valores a los que la formación no pudo poner precio de compra."""
    lista = db.execute(text("""
        select detalle -> 'sin_precio' from liga.auditoria
        where accion = 'proceso.formar' and objeto = :o order by id desc limit 1
    """), {"o": f"jornada:{jornada_id}"}).scalar()
    return set(lista or [])


def _cartera(db: Session, ctx: formar.Contexto, fila: SimpleNamespace, sin_precio: set[str],
             sin_pregunta: str | None) -> formar.Entrada:
    """La cartera con esta receta sobre la foto de la jornada. Un valor nuevo sin precio de compra
    se descarta y entra el siguiente, como en la formación."""
    excluir = set(sin_precio)
    for _ in range(_VUELTAS_PRECIOS):
        empresas = [e for e in ctx.empresas if e.ticker not in excluir]
        entrada, _omitida, _aviso = formar.entrada_de(
            db, ctx, empresas, excluir, fila, forzar_sin_pregunta=sin_pregunta,
            vaciar_si_cambio=False)
        if entrada is None:
            raise HTTPException(422, translate("liga_changes_invalid_recipe"))
        tickers = {t for t, _ in entrada.posiciones}
        faltan = tickers - datos.con_cierre(db, tickers, ctx.dia_base) - excluir
        if not faltan:
            return entrada
        precios.al_dia(db, dict.fromkeys(sorted(faltan), ctx.dia_base))
        nuevos = tickers - datos.con_cierre(db, tickers, ctx.dia_base) - excluir
        if not nuevos:
            return entrada
        excluir |= nuevos
    raise HTTPException(503, translate("liga_changes_prices"))


def _fijar_cartera(db: Session, v: Ventana, fila: SimpleNamespace, receta_id: int) -> None:
    """Deja la inscripción con esa receta y la cartera que sale de ella."""
    ctx = formar.contexto(db, db.get(Jornada, v.jornada_id))
    sin_pregunta = db.execute(text("""
        select motivo from liga.formaciones_degradadas
        where inscripcion_id = :i and motivo <> 'quitadas_vaciadas'
    """), {"i": v.inscripcion_id}).scalar()
    fila.receta_id = receta_id
    entrada = _cartera(db, ctx, fila, _sin_precio_de_la_formacion(db, v.jornada_id), sin_pregunta)
    db.execute(text("delete from liga.posiciones where inscripcion_id = :i"),
               {"i": v.inscripcion_id})
    db.add_all(Posicion(inscripcion_id=v.inscripcion_id, ticker=t, peso=p)
               for t, p in entrada.posiciones)
    db.execute(text("""
        update liga.inscripciones set receta_id = :r, n_pasan = :n, estado = :s where id = :i
    """), {"r": receta_id, "n": entrada.n_pasan, "s": entrada.estado, "i": v.inscripcion_id})
    db.execute(text("update liga.estrategias set receta_id = :r where id = :e"),
               {"r": receta_id, "e": fila.id})


def _ventana_de_cambios(db: Session, estrategia_id: uuid.UUID, ahora: datetime | None) -> Ventana:
    v = ventana_de(db, estrategia_id, ahora)
    if v is None:
        raise HTTPException(409, translate("liga_changes_closed"))
    if v.fase == FASE_FORMANDO:
        raise HTTPException(409, translate("liga_changes_forming"))
    return v


def aplicar(usuario_id: str, estrategia_id: uuid.UUID, ticker: str, quitar: bool,
            fabrica: Fabrica = fabrica_sistema, ahora: datetime | None = None) -> dict:
    """Quita o recupera una empresa: rehace la cartera hasta la apertura;
    entre semana prepara la receta del siguiente corte. Devuelve la receta nueva."""
    with sesion(fabrica) as db:
        fila = _la_suya(db, usuario_id, estrategia_id)
        v = _ventana_de_cambios(db, estrategia_id, ahora)
        if v.fase == FASE_CAMBIOS and fila.receta_id != v.receta_inscripcion:
            raise HTTPException(409, translate("liga_changes_locked"))
        # Allí `quitar` es quitarla de la lista de quitadas, o sea recuperarla.
        nueva = estrategias.nueva_version_excluidas(db, estrategia_id, ticker, quitar=not quitar)
        if nueva.id != fila.receta_id:
            if v.fase == FASE_CAMBIOS:
                _fijar_cartera(db, v, fila, nueva.id)
            else:
                db.execute(text("update liga.estrategias set receta_id = :r where id = :e"),
                           {"r": nueva.id, "e": estrategia_id})
            _apuntar(db, "cambios.quitar" if quitar else "cambios.recuperar", usuario_id,
                     estrategia_id, v,
                     v.receta_inscripcion if v.fase == FASE_CAMBIOS else fila.receta_id,
                     nueva.id, ticker)
        salida = estrategias.receta_salida(nueva)
        db.commit()
        return salida


def volver_a_la_formacion(usuario_id: str, estrategia_id: uuid.UUID,
                          fabrica: Fabrica = fabrica_sistema,
                          ahora: datetime | None = None) -> dict:
    """Restaura la receta de la formación y deshace los cambios pendientes."""
    with sesion(fabrica) as db:
        fila = _la_suya(db, usuario_id, estrategia_id)
        v = _ventana_de_cambios(db, estrategia_id, ahora)
        original = (receta_de_la_formacion(db, v) if v.fase == FASE_CAMBIOS
                    else v.receta_inscripcion)
        if original is None:
            raise HTTPException(409, translate("liga_changes_closed"))
        anterior = v.receta_inscripcion if v.fase == FASE_CAMBIOS else fila.receta_id
        if original != anterior:
            if v.fase == FASE_CAMBIOS:
                _fijar_cartera(db, v, fila, original)
            else:
                db.execute(text("update liga.estrategias set receta_id = :r where id = :e"),
                           {"r": original, "e": estrategia_id})
            _apuntar(db, "cambios.volver", usuario_id, estrategia_id, v, anterior, original)
        salida = estrategias.receta_salida(db.get(Receta, original))
        db.commit()
        return salida


def _apuntar(db: Session, accion: str, usuario_id: str, estrategia_id: uuid.UUID, v: Ventana,
             receta_antes: int, receta_despues: int, ticker: str | None = None) -> None:
    """Registra la receta vigente anterior y la nueva receta pendiente."""
    auditar(db, accion, f"estrategia:{estrategia_id}",
            {"ticker": ticker, "jornada_id": v.jornada_id, "inscripcion_id": v.inscripcion_id,
             "receta_antes": receta_antes, "receta_despues": receta_despues}, usuario_id)


def receta_de_la_formacion(db: Session, v: Ventana) -> int:
    """La receta con la que se formó la cartera: la de antes del primer cambio de la ventana, o la
    actual si todavía no hay ninguno."""
    primera = db.execute(text("""
        select (detalle ->> 'receta_antes')::bigint from liga.auditoria
        where accion in ('cambios.quitar', 'cambios.recuperar', 'cambios.volver')
          and (detalle ->> 'inscripcion_id')::bigint = :i
        order by id limit 1
    """), {"i": v.inscripcion_id}).scalar()
    return primera if primera is not None else v.receta_inscripcion


def detalle(v: Ventana, fabrica: Fabrica = fabrica_sistema) -> dict:
    """Muestra la cartera en curso y las exclusiones vigentes y de la formación."""
    return detalles_de([v], fabrica)[str(v.estrategia_id)]


def detalles_de(ventanas: list[Ventana], fabrica: Fabrica = fabrica_sistema) -> dict[str, dict]:
    """El detalle de todas las ventanas en una sesión y con consultas por lotes.
    El resultado es el mismo que el de `detalle`; solo cambia cuántas veces se pregunta."""
    if not ventanas:
        return {}
    with sesion(fabrica) as db:
        insc_ids = sorted({v.inscripcion_id for v in ventanas if v.inscripcion_id is not None})
        foto_insc: dict[int, int | None] = {}
        carteras: dict[int, list[dict]] = {i: [] for i in insc_ids}
        if insc_ids:
            for f in db.execute(text("""
                select i.id as inscripcion_id, j.foto_id from liga.inscripciones i
                join liga.jornadas j on j.id = i.jornada_id where i.id = any(:ids)
            """), {"ids": insc_ids}):
                foto_insc[f.inscripcion_id] = f.foto_id
            for f in db.execute(text("""
                select p.inscripcion_id, p.ticker, p.peso, s.name as nombre, s.sector
                from liga.posiciones p
                join liga.inscripciones i on i.id = p.inscripcion_id
                join liga.jornadas j on j.id = i.jornada_id
                left join lateral (
                  select fn.name, fn.sector from fundamentals_snapshot fn
                  where fn.foto_id = j.foto_id and fn.ticker = p.ticker
                  order by fn.id desc limit 1) s on true
                where p.inscripcion_id = any(:ids)
                order by p.inscripcion_id, p.peso desc, p.ticker
            """), {"ids": insc_ids}):
                carteras[f.inscripcion_id].append(
                    {"ticker": f.ticker, "peso": f.peso, "nombre": f.nombre, "sector": f.sector})
        est_ids = sorted({uuid.UUID(str(v.estrategia_id)) for v in ventanas
                          if v.estrategia_id is not None})
        filas_est: dict[str, SimpleNamespace] = {}
        if est_ids:
            for f in db.execute(text("""
                select id, nombre, cada_dia_1, receta_id from liga.estrategias where id = any(:ids)
            """), {"ids": est_ids}):
                filas_est[str(f.id)] = SimpleNamespace(
                    id=f.id, nombre=f.nombre, cada_dia_1=f.cada_dia_1, receta_id=f.receta_id)
        primeras: dict[int, int] = {}
        insc_cambios = sorted({v.inscripcion_id for v in ventanas
                               if v.fase == FASE_CAMBIOS and v.inscripcion_id is not None})
        if insc_cambios:
            for f in db.execute(text("""
                select inscripcion_id, receta_antes from (
                    select distinct on ((detalle ->> 'inscripcion_id')::bigint)
                           ((detalle ->> 'inscripcion_id')::bigint) as inscripcion_id,
                           (detalle ->> 'receta_antes')::bigint as receta_antes
                    from liga.auditoria
                    where accion in ('cambios.quitar', 'cambios.recuperar', 'cambios.volver')
                      and (detalle ->> 'inscripcion_id')::bigint = any(:ids)
                    order by (detalle ->> 'inscripcion_id')::bigint, id
                ) primeras_por_inscripcion
            """), {"ids": insc_cambios}):
                if f.receta_antes is not None:
                    primeras[f.inscripcion_id] = f.receta_antes

        def receta_de(v: Ventana) -> int | None:
            if v.fase == FASE_CAMBIOS:
                return primeras.get(v.inscripcion_id, v.receta_inscripcion)  # type: ignore[arg-type]
            return v.receta_inscripcion

        def vigente_de(v: Ventana) -> int | None:
            if v.fase == FASE_CAMBIOS:
                return v.receta_inscripcion
            fila = filas_est.get(str(v.estrategia_id))
            return fila.receta_id if fila else None

        receta_ids = sorted({r for v in ventanas
                             for r in (vigente_de(v), receta_de(v)) if r is not None})
        recetas: dict[int, Receta] = {}
        if receta_ids:
            # Precargarlas deja cada `db.get(Receta, ...)` posterior sin ir a la base.
            recetas = {r.id: r for r in db.scalars(
                select(Receta).where(Receta.id.in_(receta_ids))).all()}

        def excluidas(receta_id: int | None) -> list[str]:
            receta = recetas.get(receta_id) if receta_id is not None else None
            return list(receta.excluidas or []) if receta else []

        quitadas_por_v: dict[str, list[str]] = {
            str(v.estrategia_id): excluidas(vigente_de(v)) for v in ventanas}
        pares = {(foto_insc.get(v.inscripcion_id), t) for v in ventanas
                 for t in quitadas_por_v[str(v.estrategia_id)]
                 if foto_insc.get(v.inscripcion_id) is not None}
        nombres_q: dict[tuple[int, str], str] = {}
        if pares:
            for f in db.execute(text("""
                select distinct on (foto_id, ticker) foto_id, ticker, name
                from fundamentals_snapshot
                where foto_id = any(:fotos) and ticker = any(:tickers)
                order by foto_id, ticker, id desc
            """), {"fotos": sorted({f for f, _ in pares}),
                   "tickers": sorted({t for _, t in pares})}):
                nombres_q[(f.foto_id, f.ticker)] = f.name
        todos = [p["ticker"] for lista in carteras.values() for p in lista]
        todos += [t for lista in quitadas_por_v.values() for t in lista]
        refs = nombres_referencia(db, todos) if todos else {}
        for lista in carteras.values():
            for p in lista:
                p["nombre"] = nombre_completo(p["ticker"], p["nombre"], refs)
        nombres_q = {clave: nombre_completo(clave[1], n, refs) for clave, n in nombres_q.items()}

        proximas: dict[str, tuple[list[dict] | None, dict[str, str]]] = {}
        sigs = [v for v in ventanas if v.fase == FASE_SIGUIENTE]
        if sigs:
            jornadas = {j.id: j for j in db.scalars(select(Jornada).where(
                Jornada.id.in_(sorted({v.jornada_id for v in sigs})))).all()}
            contextos: dict[int, formar.Contexto] = {}
            for jid, j in jornadas.items():
                if j.foto_id is None or j.scan_run_id is None:
                    continue
                ctx = formar.contexto(db, j)
                if ctx.cambio_de_mes:
                    contextos[jid] = ctx
            crudas: dict[str, list] = {}
            for v in sigs:
                clave, j = str(v.estrategia_id), jornadas.get(v.jornada_id)
                fila = filas_est.get(clave)
                ctx = contextos.get(v.jornada_id) if j else None
                if j is None or ctx is None or fila is None or fila.receta_id is None:
                    continue
                if fila.cada_dia_1 == "mantener":
                    if v.inscripcion_id is None:
                        continue
                    crudas[clave] = [(p["ticker"], p["peso"])
                                     for p in carteras.get(v.inscripcion_id, [])]
                else:
                    entrada, _o, _a = formar.entrada_de(
                        db, ctx, list(ctx.empresas), set(), fila, vaciar_si_cambio=False)
                    if entrada is not None:
                        crudas[clave] = list(entrada.posiciones)
            nombres_p: dict[tuple[int, str], tuple[str | None, str | None]] = {}
            if crudas:
                fotos_p = sorted({jornadas[v.jornada_id].foto_id for v in sigs
                                  if str(v.estrategia_id) in crudas})
                tickers_p = sorted({t for lista in crudas.values() for t, _ in lista})
                filas_p = db.execute(text("""
                    select distinct on (foto_id, ticker) foto_id, ticker, name, sector
                    from fundamentals_snapshot
                    where foto_id = any(:fotos) and ticker = any(:tickers)
                    order by foto_id, ticker, id desc
                """), {"fotos": fotos_p, "tickers": tickers_p}).all() if tickers_p else []
                refs_p = nombres_referencia(db, [f.ticker for f in filas_p]) if filas_p else {}
                nombres_p = {(f.foto_id, f.ticker): (nombre_completo(f.ticker, f.name, refs_p),
                                                     f.sector) for f in filas_p}
            for v in sigs:
                clave = str(v.estrategia_id)
                if clave not in crudas:
                    proximas[clave] = (None, {})
                    continue
                j = jornadas[v.jornada_id]
                posiciones = crudas[clave]
                salen = ({p["ticker"] for p in carteras.get(v.inscripcion_id, [])}
                         - {t for t, _ in posiciones})
                fila = filas_est[clave]
                motivos = (_por_que_salen(recetas[fila.receta_id], contextos[v.jornada_id], salen)
                           if salen else {})
                proximas[clave] = ([{"ticker": t, "peso": p,
                                     "nombre": nombres_p.get((j.foto_id, t), (None, None))[0],
                                     "sector": nombres_p.get((j.foto_id, t), (None, None))[1]}
                                    for t, p in sorted(posiciones,
                                                       key=lambda posicion: (-posicion[1],
                                                                             posicion[0]))],
                                   motivos)
        salida: dict[str, dict] = {}
        for v in ventanas:
            clave = str(v.estrategia_id)
            cartera = carteras.get(v.inscripcion_id, []) if v.inscripcion_id is not None else []
            foto = foto_insc.get(v.inscripcion_id) if v.inscripcion_id is not None else None
            quitadas = quitadas_por_v[clave]
            proxima, motivos = proximas.get(clave, (None, {}))
            salida[clave] = {
                "cartera": cartera,
                "quitadas": [{"ticker": t,
                              "nombre": nombres_q.get((foto, t)) if foto is not None else None,
                              "corto": corto(t, nombres_q.get((foto, t))
                                             if foto is not None else None)}
                             for t in quitadas],
                "quitadas_formacion": excluidas(receta_de(v)),
                "proxima": proxima, "motivos": motivos}
    for detalle_v in salida.values():
        for p in (*detalle_v["cartera"], *(detalle_v["proxima"] or ())):
            p["corto"] = corto(p["ticker"], p["nombre"])
    return salida


def _por_que_salen(receta: Receta, ctx: formar.Contexto, salen: set[str]) -> dict[str, str]:
    """La primera regla que deja de cumplir cada una; las que aún cumplen no llevan motivo."""
    try:
        reglas = preparar(list(receta.reglas or []))
    except RecetaNoValida:
        return {}
    fallos = {e.ticker: primer_fallo(e, reglas) for e in ctx.empresas if e.ticker in salen}
    return {t: presentar(m, current_locale.get()) for t, m in fallos.items() if m is not None}
