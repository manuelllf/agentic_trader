"""Único resumen por correo, el sábado tras el cierre de la semana."""

from __future__ import annotations

import logging
from datetime import datetime, timedelta
from decimal import Decimal
from types import SimpleNamespace

from sqlalchemy import text

from app import correo, correo_plantilla, precios
from app.i18n import translate
from app.liga import avisos, comparativa, estrategias, rutas_ligas
from app.liga.models import Jornada
from app.liga.motor import rentabilidad as motor
from app.liga.motor.calendario import HORA_CIERRE_JORNADA, TZ_NUEVA_YORK, cortes_entre
from app.liga.nombres_empresas import corto
from app.liga.procesos import datos as datos_liga
from app.liga.procesos.comun import auditar, fabrica_sistema, sesion

logger = logging.getLogger(__name__)
_BLOQUEO_MENSUAL = "select pg_advisory_xact_lock(hashtextextended('liga.resumen.mensual', 0))"


# Momentos con noticia propia: sustituyen al resumen de esa jornada, como mucho uno cada 28 días.
TIPOS_HITO = ("primer_resultado", "bajo_sp", "informe_tres_meses")
JORNADAS_TRES_MESES = 13
DIAS_ENTRE_HITOS = 28
# Pasado este plazo desde el lanzamiento, lo que no salió ya no se reintenta.
DIAS_REINTENTO = 5


class _PerfilResumen:
    """Reutiliza la dirección de avisos con la preferencia independiente del resumen."""

    def __init__(self, db, forzar=False):
        self.db = db
        self.forzar = forzar

    def execute(self, consulta, parametros):
        if self.forzar:
            consulta = text("""
                select p.idioma, true as avisos_correo, p.correo_avisos, u.email
                from liga.perfiles_privados p left join auth.users u on u.id = p.id
                where p.id = cast(:u as uuid)
            """)
        else:
            consulta = text("""
                select p.idioma, p.resumen_correo as avisos_correo, p.correo_avisos, u.email
                from liga.perfiles_privados p left join auth.users u on u.id = p.id
                where p.id = cast(:u as uuid)
            """)
        return self.db.execute(consulta, parametros)


def candidatos(db, jornada_id) -> list[dict]:
    """Solo quien tenía una estrategia propia en esa jornada."""
    ids = db.execute(text("""
        select p.id::text from liga.perfiles_privados p
        where p.resumen_correo and p.baja_solicitada is null
          and exists (select 1 from liga.roles_usuario r
                      where r.usuario_id = p.id and r.rol = 'usuario')
          and exists (select 1 from liga.inscripciones i
                      join liga.estrategias e on e.id = i.estrategia_id
                      where i.jornada_id = :j and e.tipo = 'usuario' and e.dueno_id = p.id
                        and i.estado in ('formada', 'cerrada'))
        order by p.id
    """), {"j": jornada_id}).scalars().all()
    salida = []
    for uid in ids:
        idioma, destino = avisos._perfil(_PerfilResumen(db), uid)
        if destino:
            salida.append({"usuario_id": uid, "idioma": idioma, "destino": destino})
    return salida


def contenido(db, usuario_id, tipo, jornada_id) -> dict:
    if tipo != "mensual":
        raise ValueError(tipo)
    j = db.execute(text("""
        select j.*, t.n_jornadas as total
        from liga.jornadas j join liga.temporadas t on t.id = j.temporada_id
        where j.id = :j
    """), {"j": jornada_id}).one()
    fila = db.execute(text("""
        select e.id::text as eid, e.nombre, i.id as iid,
               r.rentabilidad, j.sp_rentabilidad as sp,
               (select rc.idea from liga.recetas rc where rc.id = i.receta_id) as idea
        from liga.inscripciones i join liga.estrategias e on e.id = i.estrategia_id
        join liga.jornadas j on j.id = i.jornada_id
        left join liga.resultados r on r.inscripcion_id = i.id
        where e.dueno_id = cast(:u as uuid) and i.jornada_id = :j
          and i.estado in ('formada', 'cerrada')
        order by e.creada, e.id limit 1
    """), {"u": usuario_id, "j": jornada_id}).one_or_none()
    salida = {"numero": j.numero, "total": j.total,
              "estrategia": fila.nombre if fila else None,
        "estrategia_id": fila.eid if fila else None,
              "rentabilidad": fila.rentabilidad if fila else None,
              "sp": j.sp_rentabilidad, "puesto_general": None, "ligas": [],
              "entran": [], "salen": [], "provisional": False,
              "idea": fila.idea if fila else None, "mejor": None, "peor": None,
              "hito": None, "hito_datos": {}}
    if fila:
        salida["mejor"], salida["peor"] = _extremos(db, fila.iid, j)
        salida["hito"], salida["hito_datos"] = _hito(
            db, usuario_id, fila.eid, fila.iid, j, fila.rentabilidad, j.sp_rentabilidad)
    oficiales = db.execute(text("""
        select e.id::text as eid, e.creada, c.dif_sp
        from liga.v_clasificacion c join liga.estrategias e on e.id = c.estrategia_id
        where c.temporada_id = :t
    """), {"t": j.temporada_id}).all()
    ranking = {f.eid: SimpleNamespace(**f._mapping) for f in oficiales}
    acumulados = comparativa.retornos_acumulados(
        db, list(ranking), temporada_id=j.temporada_id)
    orden = sorted(
        ranking.values(),
        key=lambda f: (
            f.eid not in acumulados,
            -acumulados[f.eid]["rentabilidad"] if f.eid in acumulados else Decimal(0),
            -f.dif_sp, f.creada, f.eid,
        ),
    )
    if fila:
        salida["puesto_general"] = next((n for n, f in enumerate(orden, 1)
                                         if f.eid == fila.eid), None)
        ids = db.execute(text("""
            select i.id from liga.inscripciones i join liga.jornadas j on j.id = i.jornada_id
            where i.estrategia_id = cast(:e as uuid) and i.estado in ('formada', 'cerrada')
              and j.dia_base <= :d order by j.dia_base desc, j.id desc limit 2
        """), {"e": fila.eid, "d": j.dia_base}).scalars().all()
        if len(ids) == 2:
            posiciones = [set(db.execute(text("select ticker from liga.posiciones "
                                              "where inscripcion_id = :i"),
                                        {"i": iid}).scalars().all()) for iid in ids]
            salida["entran"] = sorted(posiciones[0] - posiciones[1])
            salida["salen"] = sorted(posiciones[1] - posiciones[0])
    ligas = db.execute(text("""
        select l.id, l.nombre from liga.ligas_privadas l
        join liga.miembros_liga m on m.liga_id = l.id
        where m.usuario_id = cast(:u as uuid) order by l.id
    """), {"u": usuario_id}).all()
    for liga in ligas:
        miembros = rutas_ligas._miembros(db, [liga.id], j.temporada_id, j.id)
        puesto = next((n for n, m in enumerate(miembros, 1)
                       if m.usuario_id == usuario_id and m.estrategia_id), None)
        salida["ligas"].append({"nombre": liga.nombre, "puesto": puesto})
    return salida


def _hito(db, usuario_id, estrategia_id, inscripcion_id, j, rentabilidad, sp):
    """El momento que toca contar tras esta jornada, si toca alguno: el informe de tres meses, el
    primer resultado o la primera vez por debajo del S&P. Devuelve (nombre, datos) o (None, {})."""
    if rentabilidad is None or sp is None:
        return None, {}
    filas = db.execute(text("""
        select r.rentabilidad as rent, j2.sp_rentabilidad as sp
        from liga.inscripciones i2 join liga.jornadas j2 on j2.id = i2.jornada_id
        join liga.resultados r on r.inscripcion_id = i2.id
        where i2.estrategia_id = cast(:e as uuid) and i2.estado = 'cerrada' and j2.dia_base <= :d
        order by j2.dia_base
    """), {"e": estrategia_id, "d": j.dia_base}).all()
    rentabilidades = [(float(f.rent), float(f.sp)) for f in filas if f.sp is not None]
    n = len(rentabilidades)
    if n == JORNADAS_TRES_MESES:
        hito = "informe_tres_meses"
    elif n == 1:
        hito = "primer_resultado"
    elif float(rentabilidad) < float(sp) and not any(r < s for r, s in rentabilidades[:-1]):
        hito = "bajo_sp"
    else:
        return None, {}
    reciente = db.execute(text("""
        select 1 from liga.avisos
        where usuario_id = cast(:u as uuid) and tipo = any(:t)
          and coalesce(datos->>'jornada_id', '') <> :j
          and creado > now() - make_interval(days => :d)
    """), {"u": usuario_id, "t": list(TIPOS_HITO), "j": str(j.id), "d": DIAS_ENTRE_HITOS}).first()
    if reciente:
        return None, {}
    datos = {"n_empresas": db.execute(text(
        "select count(*) from liga.posiciones where inscripcion_id = :i"),
        {"i": inscripcion_id}).scalar() or 0}
    if hito == "informe_tres_meses":
        total, total_sp = 1.0, 1.0
        for r, s in rentabilidades:
            total *= 1 + r / 100
            total_sp *= 1 + s / 100
        difs = [r - s for r, s in rentabilidades]
        datos.update(total=(total - 1) * 100, total_sp=(total_sp - 1) * 100, jornadas=n,
                     por_encima=sum(d > 0 for d in difs), mejor=max(difs), peor=min(difs))
    return hito, datos


def _extremos(db, inscripcion_id, j):
    """La empresa que más sumó y la que más restó en la jornada, como (nombre, puntos). Si falta
    un cierre o no hay cartera, ninguna: no se inventa."""
    try:
        posiciones = datos_liga.posiciones(db, [inscripcion_id])[inscripcion_id]
        if not posiciones:
            return None, None
        cierres = precios.series(db, sorted({t for t, _ in posiciones}), j.dia_base, j.dia_fin)
        filas = motor.aportes(posiciones, cierres, j.dia_base, j.dia_fin)
    except ValueError:
        return None, None
    nombres = estrategias.nombres_de_la_foto([f[0] for f in filas])
    def par(f):
        return corto(f[0], nombres.get(f[0])), float(f[3])
    mejor, peor = filas[0], filas[-1]
    return (par(mejor) if mejor[3] > 0 else None), (par(peor) if peor[3] < 0 else None)


def _caducidad(j):
    siguiente = cortes_entre(j.dia_fin + timedelta(days=1),
                            j.dia_fin + timedelta(days=7))[0]
    return datetime.combine(siguiente, HORA_CIERRE_JORNADA, tzinfo=TZ_NUEVA_YORK)


def guardar_avisos(db, tipo, jornada_id) -> int:
    """Guarda el resumen para cada cuenta participante, reciba correo o no.
    Una sola vez por cuenta y jornada. Nunca lanza."""
    guardados = 0
    try:
        j = db.get(Jornada, jornada_id)
        duenos = db.execute(text("""
            select distinct e.dueno_id::text from liga.inscripciones i
            join liga.estrategias e on e.id = i.estrategia_id
            where i.jornada_id = :j and e.tipo = 'usuario' and e.dueno_id is not null
              and i.estado in ('formada', 'cerrada')
        """), {"j": jornada_id}).scalars().all()
        caduca = _caducidad(j)
        for uid in duenos:
            ya = db.execute(text("""
                select 1 from liga.avisos where usuario_id = cast(:u as uuid) and tipo = any(:t)
                  and datos->>'jornada_id' = :j
            """), {"u": uid, "t": ["resumen_cierre", *TIPOS_HITO],
                   "j": str(jornada_id)}).first()
            if ya:
                continue
            datos = contenido(db, uid, tipo, jornada_id)
            resumen = {k: datos[k] for k in ("numero", "total", "estrategia", "rentabilidad", "sp",
                                           "puesto_general", "provisional")}
            resumen["jornada_id"] = jornada_id
            if datos.get("estrategia") is not None:
                resumen["nombre"] = datos["estrategia"]
            if datos.get("estrategia_id"):
                resumen["estrategia_id"] = datos["estrategia_id"]
            if datos.get("hito"):
                _avisar_hito(db, uid, datos, resumen, caduca)
            else:
                avisos.guardar(db, uid, "resumen_cierre", resumen, caduca)
            guardados += 1
    except Exception:
        logger.exception("No se pudieron guardar los avisos del resumen")
        db.rollback()
    return guardados


def _avisar_hito(db, usuario_id, datos, resumen, caduca):
    """El aviso del momento: va a la lista de avisos y sale por push, en el idioma de la cuenta."""
    idioma, _ = avisos._perfil(db, usuario_id)  # noqa: SLF001
    extra = datos["hito_datos"]
    rentabilidad = float(extra.get("total", datos["rentabilidad"]))
    sp = float(extra.get("total_sp", datos["sp"]))
    avisos.avisar(db, usuario_id, datos["hito"], caduca=caduca, datos=resumen,
                  nombre=datos["estrategia"] or "", numero=str(datos["numero"]),
                  rentabilidad=_porcentaje(rentabilidad, idioma), sp=_porcentaje(sp, idioma))


def _numero(valor, idioma):
    cifra = f"{abs(valor):.2f}"
    return cifra.replace(".", ",") if idioma == "es" else cifra


def _porcentaje(valor, idioma):
    """«+1,23 %» en español y «+1.23%» en inglés, con el menos tipográfico, como en la web."""
    signo = "\u2212" if valor < 0 else "+"
    return f"{signo}{_numero(valor, idioma)}" + ("\u00a0%" if idioma == "es" else "%")


def _puntos(valor, idioma):
    """«+0,82 pp» o «−0,51 pp»: lo que una empresa sumó o restó a la rentabilidad."""
    signo = "\u2212" if valor < 0 else "+"
    return f"{signo}{_numero(valor, idioma)}\u00a0pp"


def _variante_hito(t, cifra, datos, idioma, asunto, intro, filas):
    """El correo de un momento: cambia el asunto, añade una frase y, en tres meses, la tabla."""
    hito, extra = datos.get("hito"), datos.get("hito_datos") or {}
    if hito == "primer_resultado":
        asunto = t("hito_primero_asunto", rentabilidad=cifra(datos["rentabilidad"]),
                   sp=cifra(datos["sp"]))
        intro = intro.replace(t("intro"), "") + t("hito_primero_intro") + " " + t("intro")
    elif hito == "bajo_sp":
        intro = intro.replace(t("intro"), "") + t("hito_bajo_intro", n=extra.get("n_empresas", 0)) \
            + " " + t("intro")
    elif hito == "informe_tres_meses":
        asunto = t("hito_informe_asunto", nombre=datos["estrategia"] or "",
                   rentabilidad=cifra(extra["total"]), sp=cifra(extra["total_sp"]))
        intro = t("hito_informe_intro") + " " + t("intro")
        filas = [(t("rentabilidad_total"), cifra(extra["total"])),
                 (t("sp"), cifra(extra["total_sp"])),
                 (t("jornadas_encima"),
                  t("jornadas_encima_valor", n=extra["por_encima"], total=extra["jornadas"])),
                 (t("mejor_jornada"), _puntos(extra["mejor"], idioma)),
                 (t("peor_jornada"), _puntos(extra["peor"], idioma))]
    return asunto, intro, filas


def _correo(candidato, datos, tipo):
    idioma = candidato["idioma"]
    def t(clave, **valores):
        return translate(f"correo_resumen_{clave}", idioma, **valores)
    ninguna = t("ninguna")
    def cifra(valor):
        return ninguna if valor is None else _porcentaje(float(valor), idioma)
    rentabilidad, sp = datos["rentabilidad"], datos["sp"]
    filas = [(t("estrategia"), datos["estrategia"] or ninguna),
             (t("rentabilidad"), cifra(rentabilidad)),
             (t("sp"), cifra(sp))]
    for clave, extremo in (("mas_sumo", datos.get("mejor")), ("mas_resto", datos.get("peor"))):
        if extremo:
            filas.append((t(clave), f"{extremo[0]} {_puntos(extremo[1], idioma)}"))
    filas.append((t("puesto_general"), str(datos["puesto_general"] or ninguna)))
    filas += [(t("puesto_liga", nombre=linea["nombre"]), str(linea["puesto"] or ninguna))
              for linea in datos["ligas"]]
    filas += [(t(k), ", ".join(datos[k]) or ninguna) for k in ("entran", "salen")]
    intro = t("intro")
    if rentabilidad is None or sp is None:
        asunto = t(f"{tipo}_asunto", numero=datos["numero"], total=datos["total"])
    else:
        asunto = t("asunto_cifras", numero=datos["numero"], total=datos["total"],
                   rentabilidad=cifra(rentabilidad), sp=cifra(sp))
        diferencia = float(rentabilidad) - float(sp)
        veredicto = ("gana" if round(diferencia, 2) > 0 else
                     "pierde" if round(diferencia, 2) < 0 else "empata")
        intro = t(f"veredicto_{veredicto}", puntos=_numero(diferencia, idioma)) + " " + intro
    asunto, intro, filas = _variante_hito(t, cifra, datos, idioma, asunto, intro, filas)
    idea = (datos.get("idea") or "").strip()
    texto, html = correo_plantilla.render(
        idioma=idioma, asunto=asunto, intro=intro, datos=filas,
        cita=t("tu_idea", idea=idea) if idea else "",
        meta=t("provisional") if datos["provisional"] else "",
        enlace_texto=translate("correo_ver", idioma), ruta="/mias", pie=t("baja"),
        ajustes_texto=translate("correo_ajustes", idioma),
        legal_texto=translate("correo_legal", idioma))
    return correo.enviar(candidato["destino"], asunto, texto, html)


def _lote(db, tipo, jornada_id, limite, cuentas, prueba=False):
    resultado = {"enviados": 0, "pendientes": 0, "omitidos": 0}
    try:
        db.execute(text("select pg_advisory_xact_lock(hashtextextended('liga.resumenes', 0))"))
        usados = db.execute(text("""
            select count(*) from liga.auditoria
            where accion in ('resumen.enviado', 'resumen.prueba.enviado')
              and (creada at time zone 'Europe/Madrid')::date =
                  (now() at time zone 'Europe/Madrid')::date
        """)).scalar_one()
        cupo = max(0, min(limite, 80 - usados))
        for cuenta in cuentas:
            objeto = f"{tipo}:{jornada_id}:{cuenta['usuario_id']}"
            if not prueba and db.execute(text("select 1 from liga.auditoria "
                                              "where accion = 'resumen.enviado' and objeto = :o"),
                                        {"o": objeto}).first():
                resultado["omitidos"] += 1
                continue
            if resultado["enviados"] >= cupo:
                resultado["pendientes"] += 1
                continue
            try:
                with db.begin_nested():
                    if not _correo(
                        cuenta, contenido(db, cuenta["usuario_id"], tipo, jornada_id), tipo):
                        raise RuntimeError("Correo no aceptado")
                    auditar(db, "resumen.prueba.enviado" if prueba else "resumen.enviado",
                            objeto, {}, cuenta["usuario_id"] if prueba else None)
                    db.flush()
                resultado["enviados"] += 1
            except Exception:
                logger.exception("No se pudo enviar el resumen a una cuenta")
                resultado["pendientes"] += 1
        db.commit()
    except Exception:
        logger.exception("Fallo en el lote de resúmenes")
        db.rollback()
        resultado["pendientes"] = len(cuentas) - resultado["enviados"] - resultado["omitidos"]
    return resultado


def enviar_lote(db, tipo, jornada_id, limite=80) -> dict:
    try:
        return _lote(db, tipo, jornada_id, limite, candidatos(db, jornada_id))
    except Exception:
        logger.exception("No se pudieron obtener los destinatarios")
        return {"enviados": 0, "pendientes": 0, "omitidos": 0}


def job_pendientes(fabrica=fabrica_sistema):
    try:
        with sesion(fabrica) as db:
            objeto = db.execute(text("""
                select objeto from liga.auditoria
                where accion = 'resumen.mensual.lanzado'
                  and creada > now() - make_interval(days => :d)
                order by creada desc, objeto desc limit 1
            """), {"d": DIAS_REINTENTO}).scalar()
            if objeto is not None:
                enviar_lote(db, "mensual", int(objeto.split(":")[1]))
    except Exception:
        logger.exception("Fallo en los resúmenes pendientes")


def job_mensual(fabrica=fabrica_sistema):
    try:
        with sesion(fabrica) as db:
            db.execute(text(_BLOQUEO_MENSUAL))
            jid = db.execute(text("""
                select j.id from liga.jornadas j where j.estado = 'cerrada'
                  and not exists (select 1 from liga.auditoria a
                      where a.accion = 'resumen.mensual.lanzado' and a.objeto = 'jornada:' || j.id)
                order by j.dia_fin desc, j.id desc limit 1
            """)).scalar()
            if jid is not None:
                auditar(db, "resumen.mensual.lanzado", f"jornada:{jid}", {}, None)
                db.commit()
                guardar_avisos(db, "mensual", jid)
                return enviar_lote(db, "mensual", jid)
    except Exception:
        logger.exception("Fallo en el resumen mensual")


def probar(usuario_id, tipo, fabrica=fabrica_sistema):
    try:
        with sesion(fabrica) as db:
            jid = db.execute(text(
                "select id from liga.jornadas where estado = 'cerrada' "
                "order by dia_fin desc, id desc limit 1")).scalar()
            if jid is None:
                return {"enviados": 0}
            idioma, destino = avisos._perfil(_PerfilResumen(db, forzar=True), usuario_id)
            if not destino:
                return {"enviados": 0}
            cuenta = {"usuario_id": usuario_id, "idioma": idioma, "destino": destino}
            return {"enviados": _lote(db, tipo, jid, 1, [cuenta], prueba=True)["enviados"]}
    except Exception:
        logger.exception("Fallo en la prueba del resumen")
        return {"enviados": 0}
