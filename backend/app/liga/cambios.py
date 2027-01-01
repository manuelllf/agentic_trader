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
    for _ in range(_VUELTAS_PRECIOS):
        empresas = [e for e in ctx.empresas if e.ticker not in excluir]
        entrada, _omitida, _aviso = formar.entrada_de(
            db, ctx, empresas, excluir, fila, motivo_ia=motivo_ia,
            forzar_sin_pregunta=sin_pregunta, vaciar_si_cambio=vaciar_si_cambio)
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
    jugadora = db.execute(text(
        "select 1 from liga.roles_usuario where usuario_id = cast(:u as uuid) "
        "and rol = 'usuario'"), {"u": fila.dueno}).first()
    if jugadora is None:
        raise HTTPException(
            403, translate("api_error_tu_cuenta_esta_suspendida_si_crees_que_es_un_error_"
                           "escribenos"))
    en_juego = db.execute(text(
        "select count(*) from liga.estrategias where dueno_id = cast(:u as uuid) "
        "and estado in ('apuntada', 'jugando') and id <> :e"),
        {"u": fila.dueno, "e": fila.id}).scalar()
    if en_juego >= 10:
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
            ahora_t = leer_ahora()
            with sesion(fabrica) as db:
                fila_jornada = db.execute(_VENTANA_GLOBAL, {"ahora": ahora_t}).one_or_none()
                if fila_jornada is None or fila_jornada.estado != "formada":
                    return None
                jornada_id = fila_jornada.id
                fila = _fila_tardia(db, estrategia_id)
                _suya(fila, usuario_id)
                if fila.estado not in estados_permitidos:
                    return None
                if origen == "barrido" and fila.oculta:
                    return None
                if _inscripcion_de(db, jornada_id, estrategia_id) is not None:
                    return fila if fila.estado != "borrador" else None
                j = db.get(Jornada, jornada_id)
                if j.foto_id is None or j.scan_run_id is None:
                    raise HTTPException(422, translate(_SIN_FOTO))
                receta = _comprobar_entrada(db, fila)
                ctx = formar.contexto(db, j)
                tiene_anterior = _tiene_anterior(db, fila.id, ctx)
            pregunta_prep = receta.pregunta
            necesitaba = bool(
                ctx.cambio_de_mes and receta.pregunta
                and not (fila.cada_dia_1 == "mantener" and tiene_anterior))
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
                ctx = formar.contexto(db, j)
                tiene_anterior_actual = _tiene_anterior(db, fila.id, ctx)
                necesita_ahora = bool(
                    ctx.cambio_de_mes and receta_actual.pregunta
                    and not (fila.cada_dia_1 == "mantener" and tiene_anterior_actual))
                if necesita_ahora and (not necesitaba or receta_actual.pregunta != pregunta_prep):
                    if intento + 1 < _MAX_REINTENTOS_PREGUNTA:
                        continue
                    raise HTTPException(409, translate("liga_changes_too_fast"))
                entrada = _cartera(db, ctx, fila, _sin_precio_de_la_formacion(db, j.id), None,
                                   motivo_ia=motivo, vaciar_si_cambio=True)
                db.execute(text("select liga.completar_premio()"))
                opta = bool(fila.opta_premio) or not db.execute(text(
                    "select 1 from liga.estrategias where dueno_id = cast(:u as uuid) "
                    "and opta_premio and id <> :e"),
                    {"u": fila.dueno, "e": fila.id}).first()
                ins = Inscripcion(jornada_id=j.id, estrategia_id=fila.id, receta_id=fila.receta_id,
                                  n_pasan=entrada.n_pasan, estado=entrada.estado,
                                  optaba_premio=opta)
                db.add(ins)
                db.flush()
                ins_id = ins.id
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
        ahora_t = leer_ahora()
        with sesion(fabrica) as db:
            fila = _fila_tardia(db, estrategia_id)
            _suya(fila, usuario_id)
            v = ventana_de(db, estrategia_id, ahora_t)
            if v is None or v.fase != FASE_CAMBIOS:
                if guardar_si_cerrada and (v is None or v.fase != FASE_FORMANDO):
                    salida = _guardar_sin_rehacer(
                        db, fila, nueva_receta=nueva_receta, cada_dia_1=cada_dia_1)
                    db.commit()
                    break
                raise HTTPException(
                    409, translate("liga_changes_forming" if v and v.fase == FASE_FORMANDO
                                   else "liga_changes_closed"))
            jornada_id = v.jornada_id
            j = db.get(Jornada, jornada_id)
            if j.foto_id is None or j.scan_run_id is None:
                raise HTTPException(422, translate(_SIN_FOTO))
            if nueva_receta is not None:
                if not nueva_receta["reglas"] and fila.estado in ("apuntada", "jugando"):
                    raise HTTPException(
                        422, translate("api_error_db_para_apuntarla_hace_falta_al_menos_una_regla"))
                receta_prep = _nueva_receta_orm(fila.id, nueva_receta)
            else:
                objetivo_prep = receta_id if receta_id is not None else fila.receta_id
                receta_prep = db.get(Receta, objetivo_prep) if objetivo_prep is not None else None
                if receta_prep is None or receta_prep.estrategia_id != fila.id:
                    raise HTTPException(422, translate("liga_changes_invalid_recipe"))
            ctx = formar.contexto(db, j)
            tiene_anterior = _tiene_anterior(db, fila.id, ctx)
            cada_dia_1_prep = cada_dia_1 if cada_dia_1 is not None else fila.cada_dia_1
        pregunta_prep = receta_prep.pregunta
        necesitaba = bool(
            ctx.cambio_de_mes and receta_prep.pregunta
            and not (cada_dia_1_prep == "mantener" and tiene_anterior))
        motivo = _motivo_preguntas(
            fabrica, ctx, SimpleNamespace(cada_dia_1=cada_dia_1_prep), receta_prep,
            tiene_anterior=tiene_anterior)
        with sesion(fabrica) as db:
            j = jornada_bloqueada(db, jornada_id)
            ahora_t = leer_ahora()
            fila = _fila_tardia(db, estrategia_id, bloquear=True)
            _suya(fila, usuario_id)
            anterior = _inscripcion_de(db, j.id, estrategia_id)
            if j.estado != "formada" or ahora_t >= _plazo_de(j) or anterior is None:
                if guardar_si_cerrada:
                    salida = _guardar_sin_rehacer(
                        db, fila, nueva_receta=nueva_receta, cada_dia_1=cada_dia_1)
                    db.commit()
                    break
                raise HTTPException(409, translate("liga_changes_closed"))
            cada_dia_1_final = cada_dia_1 if cada_dia_1 is not None else fila.cada_dia_1
            if nueva_receta is not None:
                if not nueva_receta["reglas"] and fila.estado in ("apuntada", "jugando"):
                    raise HTTPException(
                        422, translate("api_error_db_para_apuntarla_hace_falta_al_menos_una_regla"))
                receta_final = _nueva_receta_orm(fila.id, nueva_receta)
            else:
                objetivo_final = receta_id if receta_id is not None else fila.receta_id
                receta_final = (db.get(Receta, objetivo_final)
                                if objetivo_final is not None else None)
                if receta_final is None or receta_final.estrategia_id != fila.id:
                    raise HTTPException(422, translate("liga_changes_invalid_recipe"))
            ctx = formar.contexto(db, j)
            tiene_anterior_actual = _tiene_anterior(db, fila.id, ctx)
            necesita_ahora = bool(
                ctx.cambio_de_mes and receta_final.pregunta
                and not (cada_dia_1_final == "mantener" and tiene_anterior_actual))
            if necesita_ahora and (not necesitaba or receta_final.pregunta != pregunta_prep):
                if intento + 1 < _MAX_REINTENTOS_PREGUNTA:
                    continue
                raise HTTPException(409, translate("liga_changes_too_fast"))
            if nueva_receta is not None:
                # Si `_cartera` falla, la transacción entera deshace también esta receta nueva.
                db.add(receta_final)
                db.flush()
                objetivo = receta_final.id
            else:
                objetivo = receta_final.id
            fila.receta_id = objetivo
            fila.cada_dia_1 = cada_dia_1_final
            receta_antes = db.execute(text(
                "select receta_id from liga.inscripciones where id = :i"),
                {"i": anterior}).scalar()
            entrada = _cartera(db, ctx, fila, _sin_precio_de_la_formacion(db, j.id), None,
                               motivo_ia=motivo)
            db.execute(text("delete from liga.posiciones where inscripcion_id = :i"),
                       {"i": anterior})
            db.add_all(Posicion(inscripcion_id=anterior, ticker=t, peso=p)
                       for t, p in entrada.posiciones)
            db.execute(text("delete from liga.formaciones_degradadas where inscripcion_id = :i"),
                       {"i": anterior})
            if entrada.sin_pregunta:
                db.add(FormacionDegradada(inscripcion_id=anterior, motivo=entrada.sin_pregunta))
            db.execute(text(
                "update liga.inscripciones set receta_id = :r, n_pasan = :n, estado = :s "
                "where id = :i"),
                {"r": objetivo, "n": entrada.n_pasan, "s": entrada.estado, "i": anterior})
            db.execute(text(
                "update liga.estrategias set receta_id = :r, cada_dia_1 = coalesce(:c, cada_dia_1) "
                "where id = :e"), {"r": objetivo, "c": cada_dia_1, "e": fila.id})
            auditar(db, "cambios.editar", f"estrategia:{fila.id}",
                    {"ticker": None, "jornada_id": j.id, "inscripcion_id": anterior,
                     "receta_antes": receta_antes, "receta_despues": objetivo}, usuario_id)
            if nueva_receta is not None:
                db.refresh(receta_final)
            salida = estrategias.receta_salida(receta_final)
            db.commit()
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
                    where accion in ('cambios.quitar', 'cambios.recuperar', 'cambios.volver',
                                     'cambios.editar')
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
