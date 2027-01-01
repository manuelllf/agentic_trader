"""La ventana de cambios. Del corte a las 09:00 de Nueva York del primer día de la semana,
la cartera ya está formada y «Cambiar» la rehace con la misma foto, las mismas notas y las
respuestas guardadas, al precio del día base: no usa IA. El resto de la semana, «Cambiar» prepara
la receta del siguiente corte; si ya hay escaneo nuevo del mes, se ve la cartera de la semana
que viene.

Va con una sesión de sistema (las inscripciones y sus posiciones no se escriben como usuario), así
que la propiedad de la estrategia se comprueba aquí, no con RLS."""

from __future__ import annotations

import logging
import uuid
from collections.abc import Callable
from dataclasses import dataclass
from datetime import UTC, datetime, time
from decimal import Decimal
from types import SimpleNamespace

from fastapi import HTTPException
from sqlalchemy import select, text
from sqlalchemy.exc import DBAPIError
from sqlalchemy.orm import Session

from app import precios
from app.i18n import current_locale, translate
from app.liga import estrategias
from app.liga.models import FormacionDegradada, Inscripcion, Jornada, Posicion, Receta
from app.liga.motor.catalogo import RecetaNoValida, preparar, primer_fallo
from app.liga.motor.mensajes import presentar
from app.liga.motor.seleccion import Respuesta
from app.liga.nombres_empresas import corto, nombre_completo, nombres_referencia
from app.liga.procesos import datos, formar
from app.liga.procesos.comun import (
    TZ_BOLSA,
    Fabrica,
    ahora_utc,
    auditar,
    fabrica_sistema,
    jornada_bloqueada,
    sesion,
)

logger = logging.getLogger(__name__)

FASE_FORMANDO = "formando"
FASE_CAMBIOS = "cambios"
FASE_SIGUIENTE = "siguiente"
_VUELTAS_PRECIOS = 4

# La jornada que cierra manda sobre la siguiente: prioridad 0 gana a 1 por estrategia.
_VENTANAS = text("""
    with ventana as (
        select distinct on (e.id) e.id as estrategia_id, j.id as jornada_id, j.estado,
               ((j.dia_inicio + time '09:00') at time zone 'America/New_York') as cierra,
               i.id as inscripcion_id, i.receta_id as receta_inscripcion,
               e.estado as estado_estrategia, 0 as prioridad
        from liga.estrategias e
        join liga.jornadas j
          on j.estado in ('programada', 'formada')
         and j.cierre_inscripcion <= :ahora
         and :ahora < ((j.dia_inicio + time '09:00') at time zone 'America/New_York')
        left join liga.inscripciones i on i.jornada_id = j.id and i.estrategia_id = e.id
        where e.id = any(:ids)
        order by e.id, j.dia_inicio
    ), siguiente as (
        select distinct on (e.id) e.id as estrategia_id, j.id as jornada_id,
               null::text as estado, j.cierre_inscripcion as cierra,
               actual.id as inscripcion_id, actual.receta_id as receta_inscripcion,
               null::text as estado_estrategia, 1 as prioridad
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
    ), unidas as (
        select * from ventana
        where (estado = 'formada' and inscripcion_id is not null)
           or (estado = 'programada' and estado_estrategia in ('apuntada', 'jugando'))
        union all
        select * from siguiente
    )
    select distinct on (estrategia_id) estrategia_id, jornada_id, cierra, inscripcion_id,
           receta_inscripcion, estado, estado_estrategia, prioridad
    from unidas order by estrategia_id, prioridad
""")


@dataclass(frozen=True)
class Ventana:
    fase: str
    jornada_id: int
    cierra: datetime
    inscripcion_id: int | None = None
    receta_inscripcion: int | None = None
    estrategia_id: uuid.UUID | str | None = None


def ventanas_de(db: Session, estrategia_ids, ahora: datetime | None = None) -> dict[str, Ventana]:  # noqa: ANN001
    """Las ventanas de varias estrategias en una consulta: la que cierra manda."""
    ids = list(estrategia_ids)
    if not ids:
        return {}
    ahora = ahora or datetime.now(UTC)
    salida: dict[str, Ventana] = {}
    for fila in db.execute(_VENTANAS, {"ids": ids, "ahora": ahora}):
        base = {"jornada_id": fila.jornada_id, "cierra": fila.cierra,
                "estrategia_id": fila.estrategia_id}
        if fila.prioridad == 0:
            if fila.estado == "formada" and fila.inscripcion_id is not None:
                salida[str(fila.estrategia_id)] = Ventana(
                    FASE_CAMBIOS, inscripcion_id=fila.inscripcion_id,
                    receta_inscripcion=fila.receta_inscripcion, **base)
            elif fila.estado == "programada" and fila.estado_estrategia in ("apuntada", "jugando"):
                salida[str(fila.estrategia_id)] = Ventana(FASE_FORMANDO, **base)
        else:
            salida[str(fila.estrategia_id)] = Ventana(
                FASE_SIGUIENTE, fila.jornada_id, fila.cierra, fila.inscripcion_id,
                fila.receta_inscripcion, fila.estrategia_id)
    return salida


def ventana_de(db: Session, estrategia_id: uuid.UUID | str,
               ahora: datetime | None = None) -> Ventana | None:
    """Formando bloquea; cambios rehace la cartera hasta la apertura;
    siguiente prepara la receta del próximo corte."""
    v = ventanas_de(db, [estrategia_id], ahora).get(str(estrategia_id))
    if v is None:
        return None
    return Ventana(v.fase, v.jornada_id, v.cierra, v.inscripcion_id,
                   v.receta_inscripcion, estrategia_id)


_VENTANA_GLOBAL = text("""
    select id, estado from liga.jornadas
    where estado in ('programada', 'formada')
      and cierre_inscripcion <= :ahora
      and :ahora < ((dia_inicio + time '09:00') at time zone 'America/New_York')
    order by dia_inicio
    limit 1
""")


def hay_formada_en_ventana(db: Session, ahora: datetime | None = None) -> bool:
    """Si hay una jornada formada y aún no han dado las 09:00 de Nueva York de su día de inicio:
    lo que se apunte ahora entra en ella al momento, no en la siguiente."""
    fila = db.execute(_VENTANA_GLOBAL, {"ahora": ahora_utc(ahora)}).one_or_none()
    return fila is not None and fila.estado == "formada"


def _plazo_de(j: Jornada) -> datetime:
    """Las 09:00 de Nueva York del día en que la jornada empieza a jugar."""
    return datetime.combine(j.dia_inicio, time(9, 0), tzinfo=TZ_BOLSA)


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
             sin_pregunta: str | None, motivo_ia: str | None = None,
             vaciar_si_cambio: bool = False) -> formar.Entrada:
    """La cartera con esta receta sobre la foto de la jornada. Un valor nuevo sin precio de compra
    se descarta y entra el siguiente, como en la formación."""
    excluir = set(sin_precio)
    # Lo ya preguntado no se vuelve a preguntar: solo se pide lo que entra nuevo.
    con_cierre: dict[str, bool] = {}

    def sin_cierre(tickers: set[str]) -> set[str]:
        pedido = {t for t in tickers if t not in con_cierre}
        if pedido:
            hay = datos.con_cierre(db, pedido, ctx.dia_base)
            for t in pedido:
                con_cierre[t] = t in hay
        return {t for t in tickers if not con_cierre[t]}

    for _ in range(_VUELTAS_PRECIOS):
        empresas = [e for e in ctx.empresas if e.ticker not in excluir]
        entrada, _omitida, _aviso = formar.entrada_de(
            db, ctx, empresas, excluir, fila, motivo_ia=motivo_ia,
            forzar_sin_pregunta=sin_pregunta, vaciar_si_cambio=vaciar_si_cambio)
        if entrada is None:
            raise HTTPException(422, translate("liga_changes_invalid_recipe"))
        tickers = {t for t, _ in entrada.posiciones}
        faltan = sin_cierre(tickers) - excluir
        if not faltan:
            return entrada
        precios.al_dia(db, dict.fromkeys(sorted(faltan), ctx.dia_base))
        for t in faltan:
            con_cierre.pop(t, None)
        nuevos = sin_cierre(faltan) - excluir
        if not nuevos:
            return entrada
        excluir |= nuevos
    raise HTTPException(503, translate("liga_changes_prices"))


def _fijar_cartera(db: Session, v: Ventana, fila: SimpleNamespace, receta_id: int,
                   *, actualizar_estrategia: bool = True) -> None:
    """Deja la inscripción con esa receta y la cartera que sale de ella."""
    ctx = formar.contexto(db, db.get(Jornada, v.jornada_id), en_memoria=True)
    # Motivo sin pregunta y precios que faltaron al formar, en una sola lectura.
    fila_motivo = db.execute(text("""
        select (select motivo from liga.formaciones_degradadas
                where inscripcion_id = :i and motivo <> 'quitadas_vaciadas') as sin_pregunta,
               (select detalle -> 'sin_precio' from liga.auditoria
                where accion = 'proceso.formar' and objeto = :o
                order by id desc limit 1) as sin_precio
    """), {"i": v.inscripcion_id, "o": f"jornada:{v.jornada_id}"}).one()
    fila.receta_id = receta_id
    entrada = _cartera(db, ctx, fila, set(fila_motivo.sin_precio or []), fila_motivo.sin_pregunta)
    db.execute(text("delete from liga.posiciones where inscripcion_id = :i"),
               {"i": v.inscripcion_id})
    db.add_all(Posicion(inscripcion_id=v.inscripcion_id, ticker=t, peso=p)
               for t, p in entrada.posiciones)
    db.execute(text("""
        update liga.inscripciones set receta_id = :r, n_pasan = :n, estado = :s where id = :i
    """), {"r": receta_id, "n": entrada.n_pasan, "s": entrada.estado, "i": v.inscripcion_id})
    if actualizar_estrategia:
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
            # La version nueva ya dejo puesta la receta en la estrategia.
            if v.fase == FASE_CAMBIOS:
                _fijar_cartera(db, v, fila, nueva.id, actualizar_estrategia=False)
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
        where accion in ('cambios.quitar', 'cambios.recuperar', 'cambios.volver', 'cambios.editar')
          and (detalle ->> 'inscripcion_id')::bigint = :i
        order by id limit 1
    """), {"i": v.inscripcion_id}).scalar()
    return primera if primera is not None else v.receta_inscripcion


# --- Entrada tardía y edición completa en la ventana ---------------------------------------------
# Del corte a las 09:00 NY del día de inicio también entra lo apuntado después: se forma su
# cartera con la misma foto, notas y precios del día base que la formación. Las inscripciones se
# escriben como sistema, así que la propiedad y los topes se comprueban aquí (el disparador de la
# tabla no los aplica a la sesión del sistema).

_CAMPOS_TARDIA = """
    select id, nombre, dueno_id::text as dueno, tipo, cada_dia_1, receta_id, estado, oculta,
           opta_premio, forma, dibujo, color1, color2, iniciales, visibilidad,
           declara_posiciones, destacable, creada, actualizada
    from liga.estrategias where id = :e
"""

_SIN_FOTO = "liga_entry_no_photo"
_ESTADOS_ENTRADA = ("borrador", "apuntada", "jugando")
_MAX_REINTENTOS_PREGUNTA = 3
_Reloj = datetime | Callable[[], datetime] | None


def _reloj(ahora: _Reloj) -> Callable[[], datetime]:
    """Convierte un instante fijo, una función o None en un reloj que siempre devuelve UTC."""
    if ahora is None:
        return lambda: ahora_utc(None)
    if callable(ahora):
        return lambda: ahora_utc(ahora())
    return lambda: ahora_utc(ahora)


def _tiene_anterior(db: Session, estrategia_id: uuid.UUID, ctx: formar.Contexto) -> bool:
    """Si la estrategia ya cerró la jornada que acabó el día base (puede mantener cartera)."""
    return db.execute(text("""
        select 1 from liga.inscripciones i
        join liga.jornadas j on j.id = i.jornada_id
        where i.estrategia_id = :e and j.estado = 'cerrada' and j.dia_fin = :d
    """), {"e": estrategia_id, "d": ctx.dia_base}).first() is not None


def _es_jugadora(db: Session, usuario_id: str) -> bool:
    return db.execute(text(
        "select 1 from liga.roles_usuario where usuario_id = cast(:u as uuid) "
        "and rol = 'usuario'"), {"u": usuario_id}).first() is not None


def _fila_tardia(db: Session, estrategia_id: uuid.UUID, bloquear: bool = False) -> SimpleNamespace:
    sql = _CAMPOS_TARDIA + (" for update" if bloquear else "")
    fila = db.execute(text(sql), {"e": estrategia_id}).one_or_none()
    if fila is None:
        raise HTTPException(404, "No existe esa estrategia.")
    return SimpleNamespace(**fila._mapping)


def _suya(fila: SimpleNamespace, usuario_id: str) -> None:
    if fila.dueno != usuario_id or fila.tipo != "usuario":
        raise HTTPException(404, "No existe esa estrategia.")


def _comprobar_entrada(db: Session, fila: SimpleNamespace) -> Receta:
    """Lo que el disparador exige al apuntar como usuario y la sesión de sistema no pasa por él:
    receta con reglas, cuenta que puede jugar y el tope de estrategias en juego."""
    if fila.oculta:
        raise HTTPException(403, translate("liga_entry_not_allowed"))
    if fila.receta_id is None:
        raise HTTPException(422, translate("api_error_db_para_apuntarla_hace_falta_su_receta"))
    receta = db.get(Receta, fila.receta_id)
    if receta is None or not receta.reglas:
        raise HTTPException(
            422, translate("api_error_db_para_apuntarla_hace_falta_al_menos_una_regla"))
    # Cuenta jugadora y tope en juego en una sola lectura.
    topes = db.execute(text("""
        select exists (select 1 from liga.roles_usuario
                       where usuario_id = cast(:u as uuid) and rol = 'usuario') as jugadora,
               (select count(*) from liga.estrategias where dueno_id = cast(:u as uuid)
                and estado in ('apuntada', 'jugando') and id <> :e) as en_juego
    """), {"u": fila.dueno, "e": fila.id}).one()
    if not topes.jugadora:
        raise HTTPException(
            403, translate("api_error_tu_cuenta_esta_suspendida_si_crees_que_es_un_error_"
                           "escribenos"))
    if topes.en_juego >= 10:
        raise HTTPException(422, translate("api_error_db_como_mucho_10_en_juego"))
    return receta


def _inscripcion_de(db: Session, jornada_id: int, estrategia_id: uuid.UUID) -> int | None:
    return db.execute(text(
        "select id from liga.inscripciones where jornada_id = :j and estrategia_id = :e"),
        {"j": jornada_id, "e": estrategia_id}).scalar()


def _motivo_preguntas(fabrica: Fabrica, ctx: formar.Contexto, fila: SimpleNamespace,
                      receta: Receta, *, tiene_anterior: bool = False) -> str | None:
    """Rellena la caché de la pregunta propia como la formación (finalidad «formacion», mismo tope
    mensual y mismo límite de tiempo), sin conexión de base abierta. Las «mantener» con ronda
    anterior no preguntan; las «mantener» nuevas heredan el fallo de IA como al formar."""
    if not ctx.cambio_de_mes or not receta.pregunta:
        return None
    if fila.cada_dia_1 == "mantener" and tiene_anterior:
        return None
    candidatas = formar.candidatas_pregunta(
        list(ctx.empresas), datos.receta_motor(receta), ctx.notas)
    if not candidatas:
        return None
    if fila.cada_dia_1 == "mantener":
        return formar._motivo_ia_no_disponible(fabrica)  # noqa: SLF001
    with sesion(fabrica) as db:
        limite = formar.limite_preguntas_s(db)
    return formar.contestar_preguntas({receta.pregunta: set(candidatas)}, ctx, fabrica, limite)


def _ctx_sigue(ctx: formar.Contexto | None, j: Jornada) -> bool:
    """Si el contexto ya leido vale para esta jornada bloqueada (misma foto y escaneo)."""
    return ctx is not None and (ctx.foto_id, ctx.scan_run_id, ctx.dia_base, ctx.corte) == (
        j.foto_id, j.scan_run_id, j.dia_base, j.cierre_inscripcion)


def _escribir_entrada(db: Session, j: Jornada, fila: SimpleNamespace, ctx: formar.Contexto,
                      motivo: str | None, origen: str, usuario_id: str) -> int:
    """Escribe la inscripcion tardia en la transaccion abierta; devuelve su id."""
    entrada = _cartera(db, ctx, fila, _sin_precio_de_la_formacion(db, j.id), None,
                       motivo_ia=motivo, vaciar_si_cambio=True)
    db.execute(text("select liga.completar_premio()"))
    opta = bool(fila.opta_premio) or not db.execute(text(
        "select 1 from liga.estrategias where dueno_id = cast(:u as uuid) "
        "and opta_premio and id <> :e"),
        {"u": fila.dueno, "e": fila.id}).first()
    ins = Inscripcion(jornada_id=j.id, estrategia_id=fila.id, receta_id=fila.receta_id,
                      n_pasan=entrada.n_pasan, estado=entrada.estado, optaba_premio=opta)
    db.add(ins)
    db.flush()
    if entrada.quitadas_vaciadas:
        vacia = formar.copiar_con_quitadas(db, db.get(Receta, fila.receta_id), [])
        ins.receta_id = vacia.id
    db.add_all(Posicion(inscripcion_id=ins.id, ticker=t, peso=p)
               for t, p in entrada.posiciones)
    if entrada.sin_pregunta:
        db.add(FormacionDegradada(inscripcion_id=ins.id, motivo=entrada.sin_pregunta))
    if entrada.quitadas_vaciadas:
        db.add(FormacionDegradada(inscripcion_id=ins.id, motivo="quitadas_vaciadas"))
    db.execute(text(
        "update liga.estrategias set estado = 'jugando', receta_id = :r, "
        "opta_premio = :o where id = :e"),
        {"r": ins.receta_id, "o": opta, "e": fila.id})
    auditar(db, "cambios.entrar", f"estrategia:{fila.id}",
            {"jornada_id": j.id, "inscripcion_id": ins.id, "receta_id": ins.receta_id,
             "origen": origen, "sin_pregunta": entrada.sin_pregunta,
             "quitadas_vaciadas": entrada.quitadas_vaciadas}, usuario_id)
    return ins.id


def _entrar_tarde(usuario_id: str, estrategia_id: uuid.UUID, fabrica: Fabrica,
                  ahora: _Reloj, origen: str) -> SimpleNamespace | None:
    """Mete la estrategia en la jornada ya formada si queda ventana; None si no la hay (la ruta
    apunta normal, para la siguiente). Si ya está dentro la devuelve tal cual, salvo un
    borrador, que sigue la vía normal para quedar apuntado."""
    leer_ahora = _reloj(ahora)
    estados_permitidos = ("apuntada",) if origen == "barrido" else _ESTADOS_ENTRADA
    jornada_id = None
    ins_id = None
    try:
        for intento in range(_MAX_REINTENTOS_PREGUNTA):
            # Intento bloqueado: si la pregunta no necesita IA se entra en esta transaccion.
            prep = None
            with sesion(fabrica) as db:
                fila_jornada = db.execute(
                    _VENTANA_GLOBAL, {"ahora": leer_ahora()}).one_or_none()
                if fila_jornada is None or fila_jornada.estado != "formada":
                    return None
                jornada_id = fila_jornada.id
            with sesion(fabrica) as db:
                j = jornada_bloqueada(db, jornada_id)
                if j.estado != "formada" or leer_ahora() >= _plazo_de(j):
                    return None
                fila = _fila_tardia(db, estrategia_id, bloquear=True)
                _suya(fila, usuario_id)
                if fila.estado not in estados_permitidos:
                    return None
                if origen == "barrido" and fila.oculta:
                    return None
                if _inscripcion_de(db, j.id, estrategia_id) is not None:
                    return fila if fila.estado != "borrador" else None
                if origen == "barrido" and not _es_jugadora(db, fila.dueno):
                    return None
                if j.foto_id is None or j.scan_run_id is None:
                    raise HTTPException(422, translate(_SIN_FOTO))
                receta = _comprobar_entrada(db, fila)
                ctx = formar.contexto(db, j, en_memoria=True)
                tiene_anterior = _tiene_anterior(db, fila.id, ctx)
                if ctx.cambio_de_mes and receta.pregunta and not (
                        fila.cada_dia_1 == "mantener" and tiene_anterior):
                    prep = (ctx, fila, receta, tiene_anterior)
                else:
                    ins_id = _escribir_entrada(db, j, fila, ctx, None, origen, usuario_id)
                    db.commit()
            if ins_id is not None:
                break
            ctx, fila, receta, tiene_anterior = prep
            pregunta_prep = receta.pregunta
            motivo = _motivo_preguntas(fabrica, ctx, fila, receta, tiene_anterior=tiene_anterior)
            with sesion(fabrica) as db:
                # Bloqueada la jornada, releer el reloj y el estado: ni pasada la hora ni si el
                # dueño la retiró, ocultó o pausó entre medias debe entrar.
                j = jornada_bloqueada(db, jornada_id)
                if j.estado != "formada" or leer_ahora() >= _plazo_de(j):
                    return None
                fila = _fila_tardia(db, estrategia_id, bloquear=True)
                _suya(fila, usuario_id)
                if fila.estado not in estados_permitidos:
                    return None
                if origen == "barrido" and fila.oculta:
                    return None
                if _inscripcion_de(db, j.id, estrategia_id) is not None:
                    return fila if fila.estado != "borrador" else None
                if origen == "barrido" and not _es_jugadora(db, fila.dueno):
                    return None
                receta_actual = _comprobar_entrada(db, fila)
                if j.foto_id is None or j.scan_run_id is None:
                    raise HTTPException(422, translate(_SIN_FOTO))
                if not _ctx_sigue(ctx, j):
                    ctx = formar.contexto(db, j, en_memoria=True)
                tiene_anterior_actual = _tiene_anterior(db, fila.id, ctx)
                necesita_ahora = bool(
                    ctx.cambio_de_mes and receta_actual.pregunta
                    and not (fila.cada_dia_1 == "mantener" and tiene_anterior_actual))
                if necesita_ahora and receta_actual.pregunta != pregunta_prep:
                    if intento + 1 < _MAX_REINTENTOS_PREGUNTA:
                        continue
                    raise HTTPException(409, translate("liga_changes_too_fast"))
                ins_id = _escribir_entrada(db, j, fila, ctx, motivo, origen, usuario_id)
                db.commit()
                break
    except DBAPIError as e:
        # La restricción única (jornada, estrategia) es la segunda barrera tras los bloqueos.
        if getattr(getattr(e, "orig", None), "sqlstate", None) != "23505":
            raise
        with sesion(fabrica) as db:
            if jornada_id is None or _inscripcion_de(db, jornada_id, estrategia_id) is None:
                raise
            return _fila_tardia(db, estrategia_id)
    if ins_id is not None:
        from app.liga import avisos

        avisos.avisar_entrada_tardia(ins_id, fabrica)
    from app.liga.rutas_publicas import olvidar_todo

    olvidar_todo(duro=False)
    with sesion(fabrica) as db:
        return _fila_tardia(db, estrategia_id)


def apuntar(usuario_id: str, estrategia_id: uuid.UUID, fabrica: Fabrica = fabrica_sistema,
            ahora: _Reloj = None) -> SimpleNamespace | None:
    """Apuntar en la ventana de una jornada ya formada: entra en ella al momento, con la receta
    vigente. Sin ventana devuelve None y la ruta apunta como siempre, para la siguiente."""
    return _entrar_tarde(usuario_id, estrategia_id, fabrica, ahora, "apuntar")


def _nueva_receta_orm(estrategia_id: uuid.UUID, datos_receta: dict) -> Receta:
    """Instancia ORM de receta sin insertar: se persiste solo en la transacción final."""
    return Receta(
        estrategia_id=estrategia_id, idea=datos_receta["idea"], reglas=datos_receta["reglas"],
        excluidas=list(datos_receta["excluidas"]),
        catalogo_version=datos_receta["catalogo_version"],
        pregunta=datos_receta["pregunta"],
        peso_negocio=datos_receta["pesos"]["negocio"],
        peso_precio=datos_receta["pesos"]["precio"],
        peso_deuda=datos_receta["pesos"]["deuda"],
        peso_pronto=datos_receta["pesos"]["pronto"],
        peso_pregunta=datos_receta["pesos"]["pregunta"],
        n_empresas=datos_receta["n_empresas"], reparto=datos_receta["reparto"],
        max_por_sector=datos_receta["max_por_sector"],
    )


def _guardar_sin_rehacer(db: Session, fila: SimpleNamespace, *,
                         nueva_receta: dict | None, cada_dia_1: str | None) -> dict:
    """Pasado el plazo, guarda la receta o `cada_dia_1` para la siguiente jornada sin tocar
    la cartera formada."""
    if nueva_receta is not None:
        if not nueva_receta["reglas"] and fila.estado in ("apuntada", "jugando"):
            raise HTTPException(
                422, translate("api_error_db_para_apuntarla_hace_falta_al_menos_una_regla"))
        receta_obj = _nueva_receta_orm(fila.id, nueva_receta)
        db.add(receta_obj)
        db.flush()
        db.execute(text(
            "update liga.estrategias set receta_id = :r, cada_dia_1 = coalesce(:c, cada_dia_1) "
            "where id = :e"), {"r": receta_obj.id, "c": cada_dia_1, "e": fila.id})
        db.refresh(receta_obj)
        return estrategias.receta_salida(receta_obj)
    if cada_dia_1 is not None:
        db.execute(text("update liga.estrategias set cada_dia_1 = :c where id = :e"),
                   {"c": cada_dia_1, "e": fila.id})
    return estrategias.receta_salida(db.get(Receta, fila.receta_id))


def _escribir_reconstruccion(db: Session, j: Jornada, fila: SimpleNamespace, anterior: int,
                             receta_antes: int | None, ctx: formar.Contexto, receta_final: Receta,
                             cada_final: str, motivo: str | None, usuario_id: str,
                             nueva_receta: dict | None) -> dict:
    """Rehace la cartera de la inscripcion en la transaccion abierta y devuelve la receta."""
    if nueva_receta is not None:
        # Si `_cartera` falla, la transaccion entera deshace tambien esta receta nueva.
        db.add(receta_final)
        db.flush()
    objetivo = receta_final.id
    fila.receta_id = objetivo
    fila.cada_dia_1 = cada_final
    entrada = _cartera(db, ctx, fila, _sin_precio_de_la_formacion(db, j.id), None,
                       motivo_ia=motivo)
    db.execute(text("delete from liga.posiciones where inscripcion_id = :i"), {"i": anterior})
    db.add_all(Posicion(inscripcion_id=anterior, ticker=t, peso=p)
               for t, p in entrada.posiciones)
    db.execute(text("delete from liga.formaciones_degradadas where inscripcion_id = :i"),
               {"i": anterior})
    if entrada.sin_pregunta:
        db.add(FormacionDegradada(inscripcion_id=anterior, motivo=entrada.sin_pregunta))
    db.execute(text(
        "update liga.inscripciones set receta_id = :r, n_pasan = :n, estado = :s where id = :i"),
        {"r": objetivo, "n": entrada.n_pasan, "s": entrada.estado, "i": anterior})
    db.execute(text(
        "update liga.estrategias set receta_id = :r, cada_dia_1 = coalesce(:c, cada_dia_1) "
        "where id = :e"), {"r": objetivo, "c": cada_final, "e": fila.id})
    auditar(db, "cambios.editar", f"estrategia:{fila.id}",
            {"ticker": None, "jornada_id": j.id, "inscripcion_id": anterior,
             "receta_antes": receta_antes, "receta_despues": objetivo}, usuario_id)
    if nueva_receta is not None:
        db.refresh(receta_final)
    return estrategias.receta_salida(receta_final)


def reconstruir(usuario_id: str, estrategia_id: uuid.UUID, receta_id: int | None,
                fabrica: Fabrica = fabrica_sistema, ahora: _Reloj = None,
                cada_dia_1: str | None = None, *, nueva_receta: dict | None = None,
                guardar_si_cerrada: bool = False) -> dict:
    """Edición completa en la ventana: la cartera se rehace con la receta nueva sobre la misma
    foto y precios del día base. Con `nueva_receta`, receta y cartera se guardan juntas en la
    misma transacción; con `guardar_si_cerrada`, si se cruza el plazo se guarda para la siguiente
    jornada sin tocar la cartera. La auditoría guarda la receta de la inscripción anterior, así
    que «volver a la formación» sigue restaurando la cartera con la que se formó."""
    leer_ahora = _reloj(ahora)
    salida = None
    for intento in range(_MAX_REINTENTOS_PREGUNTA):
        # Intento bloqueado: si la pregunta no necesita IA se guarda en esta transaccion.
        hecho = False
        prep = None
        with sesion(fabrica) as db:
            fila = _fila_tardia(db, estrategia_id)
            _suya(fila, usuario_id)
            v = ventana_de(db, estrategia_id, leer_ahora())
            if v is None or v.fase != FASE_CAMBIOS:
                if guardar_si_cerrada and (v is None or v.fase != FASE_FORMANDO):
                    salida = _guardar_sin_rehacer(
                        db, fila, nueva_receta=nueva_receta, cada_dia_1=cada_dia_1)
                    db.commit()
                    hecho = True
                else:
                    raise HTTPException(
                        409, translate("liga_changes_forming" if v and v.fase == FASE_FORMANDO
                                       else "liga_changes_closed"))
            if not hecho:
                jornada_id = v.jornada_id
        with sesion(fabrica) as db:
            if not hecho:
                j = jornada_bloqueada(db, jornada_id)
                ahora_t = leer_ahora()
                fila = _fila_tardia(db, estrategia_id, bloquear=True)
                _suya(fila, usuario_id)
                insc = db.execute(text(
                    "select id, receta_id from liga.inscripciones "
                    "where jornada_id = :j and estrategia_id = :e"),
                    {"j": j.id, "e": estrategia_id}).one_or_none()
                if j.estado != "formada" or ahora_t >= _plazo_de(j) or insc is None:
                    if guardar_si_cerrada:
                        salida = _guardar_sin_rehacer(
                            db, fila, nueva_receta=nueva_receta, cada_dia_1=cada_dia_1)
                        db.commit()
                        hecho = True
                    else:
                        raise HTTPException(409, translate("liga_changes_closed"))
                if not hecho:
                    if j.foto_id is None or j.scan_run_id is None:
                        raise HTTPException(422, translate(_SIN_FOTO))
                    cada_final = cada_dia_1 if cada_dia_1 is not None else fila.cada_dia_1
                    if nueva_receta is not None:
                        if not nueva_receta["reglas"] and fila.estado in ("apuntada", "jugando"):
                            raise HTTPException(
                                422, translate("api_error_db_para_apuntarla_hace_falta_"
                                "al_menos_una_regla"))
                        receta_final = _nueva_receta_orm(fila.id, nueva_receta)
                    else:
                        objetivo = receta_id if receta_id is not None else fila.receta_id
                        receta_final = db.get(Receta, objetivo) if objetivo is not None else None
                        if receta_final is None or receta_final.estrategia_id != fila.id:
                            raise HTTPException(422, translate("liga_changes_invalid_recipe"))
                    ctx = formar.contexto(db, j, en_memoria=True)
                    tiene_anterior = _tiene_anterior(db, fila.id, ctx)
                    if ctx.cambio_de_mes and receta_final.pregunta and not (
                            cada_final == "mantener" and tiene_anterior):
                        prep = (ctx, receta_final, tiene_anterior, cada_final, jornada_id)
                    else:
                        salida = _escribir_reconstruccion(
                            db, j, fila, insc.id, insc.receta_id, ctx, receta_final,
                            cada_final, None, usuario_id, nueva_receta)
                        db.commit()
                        hecho = True
        if hecho:
            break
        ctx, receta_prep, tiene_anterior, cada_prep, jornada_id = prep
        pregunta_prep = receta_prep.pregunta
        motivo = _motivo_preguntas(
            fabrica, ctx, SimpleNamespace(cada_dia_1=cada_prep), receta_prep,
            tiene_anterior=tiene_anterior)
        with sesion(fabrica) as db:
            j = jornada_bloqueada(db, jornada_id)
            ahora_t = leer_ahora()
            fila = _fila_tardia(db, estrategia_id, bloquear=True)
            _suya(fila, usuario_id)
            insc = db.execute(text(
                "select id, receta_id from liga.inscripciones "
                "where jornada_id = :j and estrategia_id = :e"),
                {"j": j.id, "e": estrategia_id}).one_or_none()
            if j.estado != "formada" or ahora_t >= _plazo_de(j) or insc is None:
                if guardar_si_cerrada:
                    salida = _guardar_sin_rehacer(
                        db, fila, nueva_receta=nueva_receta, cada_dia_1=cada_dia_1)
                    db.commit()
                    hecho = True
                else:
                    raise HTTPException(409, translate("liga_changes_closed"))
            if not hecho:
                cada_final = cada_dia_1 if cada_dia_1 is not None else fila.cada_dia_1
                if nueva_receta is not None:
                    if not nueva_receta["reglas"] and fila.estado in ("apuntada", "jugando"):
                        raise HTTPException(
                            422, translate("api_error_db_para_apuntarla_hace_falta_"
                            "al_menos_una_regla"))
                    receta_final = _nueva_receta_orm(fila.id, nueva_receta)
                else:
                    objetivo = receta_id if receta_id is not None else fila.receta_id
                    receta_final = (db.get(Receta, objetivo)
                                    if objetivo is not None else None)
                    if receta_final is None or receta_final.estrategia_id != fila.id:
                        raise HTTPException(422, translate("liga_changes_invalid_recipe"))
                if not _ctx_sigue(ctx, j):
                    ctx = formar.contexto(db, j, en_memoria=True)
                tiene_actual = _tiene_anterior(db, fila.id, ctx)
                necesita_ahora = bool(
                    ctx.cambio_de_mes and receta_final.pregunta
                    and not (cada_final == "mantener" and tiene_actual))
                if necesita_ahora and receta_final.pregunta != pregunta_prep:
                    if intento + 1 < _MAX_REINTENTOS_PREGUNTA:
                        continue
                    raise HTTPException(409, translate("liga_changes_too_fast"))
                salida = _escribir_reconstruccion(
                    db, j, fila, insc.id, insc.receta_id, ctx, receta_final,
                    cada_final, motivo, usuario_id, nueva_receta)
                db.commit()
                hecho = True
        if hecho:
            break

    from app.liga.rutas_publicas import olvidar_todo

    olvidar_todo(duro=False)
    return salida


def barrido(fabrica: Fabrica = fabrica_sistema, ahora: _Reloj = None) -> dict | None:
    """Red de seguridad de la ventana: mete en la jornada formada a toda estrategia apuntada
    sin inscripción (apuntadas entre el corte y este despliegue, o que queden tras un fallo).
    Idempotente y con auditoría; pasado el plazo no entra nadie."""
    leer_ahora = _reloj(ahora)
    with sesion(fabrica) as db:
        fila_jornada = db.execute(_VENTANA_GLOBAL, {"ahora": leer_ahora()}).one_or_none()
        if fila_jornada is None or fila_jornada.estado != "formada":
            return None
        jornada_id = fila_jornada.id
        candidatas = db.execute(text("""
            select e.id, e.dueno_id::text as dueno from liga.estrategias e
            where e.tipo = 'usuario' and e.estado = 'apuntada' and e.receta_id is not null
              and not e.oculta
              and exists (select 1 from liga.roles_usuario r
                          where r.usuario_id = e.dueno_id and r.rol = 'usuario')
              and not exists (select 1 from liga.inscripciones i
                              where i.jornada_id = :j and i.estrategia_id = e.id)
            order by e.creada, e.id
        """), {"j": jornada_id}).all()
    entradas: list[str] = []
    fallos: list[str] = []
    for cand in candidatas:
        try:
            # Pasar el reloj original (no el instante congelado) para reevaluar bajo bloqueo.
            if _entrar_tarde(cand.dueno, cand.id, fabrica, ahora, "barrido") is not None:
                entradas.append(str(cand.id))
        except HTTPException as e:
            fallos.append(f"{cand.id}: {e.detail}")
        except Exception:  # noqa: BLE001 -- una que falle no frena al resto del barrido
            logger.exception("Barrido de entrada tardía: falló la estrategia %s", cand.id)
            fallos.append(f"{cand.id}: error inesperado")
    if entradas or fallos:
        with sesion(fabrica) as db:
            auditar(db, "cambios.barrido", f"jornada:{jornada_id}",
                    {"entradas": entradas, "fallos": fallos}, None)
            db.commit()
    return {"jornada_id": jornada_id, "entradas": entradas, "fallos": fallos}


def job(fabrica: Fabrica = fabrica_sistema, ahora: datetime | None = None) -> dict | None:
    """El del scheduler (cada 5 minutos): nunca tira el scheduler."""
    try:
        return barrido(fabrica, ahora)
    except Exception:  # noqa: BLE001 -- queda en el log y se reintenta en la siguiente pasada
        logger.exception("No se pudo barrer la entrada tardía")
        return None


def detalle(v: Ventana, fabrica: Fabrica = fabrica_sistema) -> dict:
    """Muestra la cartera en curso y las exclusiones vigentes y de la formación."""
    return detalles_de([v], fabrica)[str(v.estrategia_id)]


def detalles_de(ventanas: list[Ventana], fabrica: Fabrica = fabrica_sistema) -> dict[str, dict]:
    """El detalle de todas las ventanas en una sesión y con consultas por lotes.
    El resultado es el mismo que el de `detalle`; solo cambia cuántas veces se pregunta."""
    if not ventanas:
        return {}
    with sesion(fabrica) as db:
        # Una fila por ventana pedida, en el mismo orden: estrategia, foto, primera
        # receta de la auditoria, cartera y excluidas de la vigente y de la formacion.
        valores: list[str] = []
        parametros: dict[str, object] = {}
        for idx, v in enumerate(ventanas):
            valores.append(
                f"(cast(:e{idx} as uuid), cast(:i{idx} as bigint), "
                f"cast(:r{idx} as bigint), :f{idx}, {idx})")
            parametros[f"e{idx}"] = str(v.estrategia_id) if v.estrategia_id is not None else None
            parametros[f"i{idx}"] = v.inscripcion_id
            parametros[f"r{idx}"] = v.receta_inscripcion
            parametros[f"f{idx}"] = v.fase
        filas = db.execute(text(f"""
            with entradas as (
                select * from (values {", ".join(valores)}) as t(
                    estrategia_id, inscripcion_id, receta_inscripcion, fase, orden)
            ), primera as (
                select distinct on ((detalle ->> 'inscripcion_id')::bigint)
                       ((detalle ->> 'inscripcion_id')::bigint) as inscripcion_id,
                       (detalle ->> 'receta_antes')::bigint as receta_antes
                from liga.auditoria
                where accion in ('cambios.quitar', 'cambios.recuperar', 'cambios.volver',
                                 'cambios.editar')
                  and (detalle ->> 'inscripcion_id')::bigint in (
                      select inscripcion_id from entradas where inscripcion_id is not null)
                order by (detalle ->> 'inscripcion_id')::bigint, id
            ), cartera as (
                select inscripcion_id,
                       jsonb_agg(jsonb_build_object('ticker', ticker, 'peso', peso::text)
                                 order by peso desc, ticker) as posiciones
                from liga.posiciones
                where inscripcion_id in (
                    select inscripcion_id from entradas where inscripcion_id is not null)
                group by inscripcion_id
            ), base as (
                select en.orden, en.estrategia_id, en.fase, e.id as hay_estrategia,
                       e.nombre, e.cada_dia_1, e.receta_id as receta_estrategia,
                       j.foto_id, ca.posiciones,
                       case when en.fase = 'cambios' then en.receta_inscripcion
                            else e.receta_id end as vigente_id,
                       case when en.fase = 'cambios'
                            then coalesce(pr.receta_antes, en.receta_inscripcion)
                            else en.receta_inscripcion end as formacion_id
                from entradas en
                left join liga.estrategias e on e.id = en.estrategia_id
                left join liga.inscripciones i on i.id = en.inscripcion_id
                left join liga.jornadas j on j.id = i.jornada_id
                left join primera pr on pr.inscripcion_id = en.inscripcion_id
                left join cartera ca on ca.inscripcion_id = en.inscripcion_id
            )
            select b.orden, b.estrategia_id, b.fase, b.hay_estrategia, b.nombre,
                   b.cada_dia_1, b.receta_estrategia, b.foto_id, b.posiciones,
                   b.vigente_id, b.formacion_id,
                   rv.excluidas as excluidas_vigente, rf.excluidas as excluidas_formacion
            from base b
            left join liga.recetas rv on rv.id = b.vigente_id
            left join liga.recetas rf on rf.id = b.formacion_id
            order by b.orden
        """), parametros).all()

        def posiciones_de(fila) -> list[dict]:  # noqa: ANN001, ANN202
            return list(fila.posiciones or [])

        posiciones_por_insc: dict[int, list[dict]] = {}
        for fila in filas:
            if fila.orden is not None and ventanas[fila.orden].inscripcion_id is not None:
                posiciones_por_insc.setdefault(
                    ventanas[fila.orden].inscripcion_id, posiciones_de(fila))

        # La semana que viene, si hay escaneo nuevo: contextos y respuestas en lote.
        crudas: dict[int, list] = {}
        jornadas: dict[int, Jornada] = {}
        contextos: dict[int, formar.Contexto] = {}
        recetas_sig: dict[int, Receta] = {}
        sig_indices = [i for i, v in enumerate(ventanas) if v.fase == FASE_SIGUIENTE]
        if sig_indices:
            jornadas = {j.id: j for j in db.scalars(select(Jornada).where(
                Jornada.id.in_(sorted({ventanas[i].jornada_id for i in sig_indices})))).all()}
            for jid, j in jornadas.items():
                if j.foto_id is None or j.scan_run_id is None:
                    continue
                ctx = formar.contexto(db, j, en_memoria=True)
                if ctx.cambio_de_mes:
                    contextos[jid] = ctx
            ids_sig = sorted({filas[i].receta_estrategia for i in sig_indices
                              if filas[i].hay_estrategia is not None
                              and filas[i].receta_estrategia is not None})
            if ids_sig:
                recetas_sig = {r.id: r for r in db.scalars(
                    select(Receta).where(Receta.id.in_(ids_sig))).all()}
            claves_resp: dict[tuple[int, str], dict[str, Respuesta]] = {}
            combos = {(datos.hash_pregunta(recetas_sig[rid].pregunta),
                       jornadas[ventanas[i].jornada_id].foto_id)
                      for i in sig_indices
                      for rid in [filas[i].receta_estrategia]
                      if rid in recetas_sig and recetas_sig[rid].pregunta
                      and ventanas[i].jornada_id in contextos}
            if combos:
                for fila_resp in db.execute(text("""
                    select pregunta_hash, ticker, foto_id, si, seguridad
                    from liga.respuestas_ia
                    where pregunta_hash = any(:hashes) and foto_id = any(:fotos)
                """), {"hashes": sorted({h for h, _ in combos}),
                       "fotos": sorted({f for _, f in combos})}):
                    if (fila_resp.pregunta_hash, fila_resp.foto_id) in combos:
                        claves_resp.setdefault(
                            (fila_resp.pregunta_hash, fila_resp.foto_id), {})[fila_resp.ticker] = (
                                Respuesta(fila_resp.si, fila_resp.seguridad))
            for idx in sig_indices:
                v, fila = ventanas[idx], filas[idx]
                j = jornadas.get(v.jornada_id)
                ctx = contextos.get(v.jornada_id) if j else None
                if j is None or ctx is None or fila.hay_estrategia is None \
                        or fila.receta_estrategia is None:
                    continue
                fila_ns = SimpleNamespace(
                    id=fila.estrategia_id, nombre=fila.nombre,
                    cada_dia_1=fila.cada_dia_1, receta_id=fila.receta_estrategia)
                if fila.cada_dia_1 == "mantener":
                    if v.inscripcion_id is None:
                        continue
                    crudas[idx] = [(p["ticker"], Decimal(p["peso"]))
                                    for p in posiciones_por_insc.get(v.inscripcion_id, [])]
                else:
                    receta_orm = recetas_sig.get(fila.receta_estrategia)
                    precargadas: dict[str, Respuesta] = {}
                    if receta_orm is not None and receta_orm.pregunta:
                        precargadas = claves_resp.get(
                            (datos.hash_pregunta(receta_orm.pregunta), j.foto_id), {})
                    entrada, _o, _a = formar.entrada_de(
                        db, ctx, list(ctx.empresas), set(), fila_ns, vaciar_si_cambio=False,
                        respuestas_precargadas=precargadas)
                    if entrada is not None:
                        crudas[idx] = list(entrada.posiciones)

        # Nombres y sectores de cartera, quitadas y proxima, en una sola lectura.
        pares: set[tuple[int, str]] = set()
        tickers_refs: set[str] = set()
        for idx, fila in enumerate(filas):
            v = ventanas[idx]
            foto = fila.foto_id if v.inscripcion_id is not None else None
            for p in posiciones_de(fila):
                tickers_refs.add(p["ticker"])
                if foto is not None:
                    pares.add((foto, p["ticker"]))
            for t in (fila.excluidas_vigente or []):
                tickers_refs.add(t)
                if foto is not None:
                    pares.add((foto, t))
        for idx, posiciones in crudas.items():
            foto_p = jornadas[ventanas[idx].jornada_id].foto_id
            for t, _p in posiciones:
                tickers_refs.add(t)
                if foto_p is not None:
                    pares.add((foto_p, t))
        fund: dict[tuple[int, str], tuple[str | None, str | None]] = {}
        if pares:
            for f in db.execute(text("""
                select distinct on (foto_id, ticker) foto_id, ticker, name, sector
                from fundamentals_snapshot
                where foto_id = any(:fotos) and ticker = any(:tickers)
                order by foto_id, ticker, id desc
            """), {"fotos": sorted({f for f, _ in pares}),
                   "tickers": sorted({t for _, t in pares})}):
                fund[(f.foto_id, f.ticker)] = (f.name, f.sector)
        refs = nombres_referencia(db, sorted(tickers_refs)) if tickers_refs else {}

        salida: dict[str, dict] = {}
        for idx, v in enumerate(ventanas):
            fila = filas[idx]
            clave = str(v.estrategia_id)
            foto = fila.foto_id if v.inscripcion_id is not None else None
            cartera = []
            for p in posiciones_de(fila):
                nombre_crudo, sector = fund.get((foto, p["ticker"]), (None, None)) \
                    if foto is not None else (None, None)
                cartera.append({"ticker": p["ticker"], "peso": Decimal(p["peso"]),
                                "nombre": nombre_completo(p["ticker"], nombre_crudo, refs),
                                "sector": sector})
            quitadas = []
            for t in (fila.excluidas_vigente or []):
                nombre_q = nombre_completo(
                    t, fund.get((foto, t), (None, None))[0], refs) if foto is not None else None
                quitadas.append({"ticker": t, "nombre": nombre_q, "corto": corto(t, nombre_q)})
            proxima, motivos = None, {}
            if idx in crudas:
                j = jornadas[v.jornada_id]
                posiciones = crudas[idx]
                salen = ({p["ticker"] for p in posiciones_por_insc.get(v.inscripcion_id, [])}
                         - {t for t, _ in posiciones}) if v.inscripcion_id is not None else set()
                if salen:
                    motivos = _por_que_salen(
                        recetas_sig[fila.receta_estrategia], contextos[v.jornada_id], salen)
                proxima = [{"ticker": t, "peso": peso,
                            "nombre": nombre_completo(
                                t, fund.get((j.foto_id, t), (None, None))[0], refs),
                            "sector": fund.get((j.foto_id, t), (None, None))[1]}
                           for t, peso in sorted(posiciones, key=lambda x: (-x[1], x[0]))]
            salida[clave] = {
                "cartera": cartera,
                "quitadas": quitadas,
                "quitadas_formacion": list(fila.excluidas_formacion or []),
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
