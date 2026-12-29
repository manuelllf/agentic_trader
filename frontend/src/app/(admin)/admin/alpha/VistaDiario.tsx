"use client";

import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";
import { useCallback, useState } from "react";
import { Esqueleto, Hoja, Segmentado, Vacio } from "../_panel/ui";
import { Carga, NoDisponible, TextoAgente } from "./Comun";
import { HojaCompartir, imagenPasos } from "./Compartir";
import Decisiones from "./Decisiones";
import { nombreEvento, subEvento, useTareasDelDia } from "./Dia";
import { ICONO_COMPARTIR } from "./Flujo";
import { dinero, fecha, horaNY, horasNYyES, legible } from "./formato";
import { capitalizar, diaCorto, diaLargo, enFrase, tituloDecision, veredicto, type Traducir } from "./textos";
import type { CicloActual, DecisionDetalle, Dia, Hoy, OperacionPropuesta } from "./tipos";
import { useCarga } from "./useCarga";
import VistaInformes from "./VistaInformes";
import type { SubDiario } from "./vistas";

const REFRESCO_MS = 30_000;

const ICO_PLAY = (
  <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <path d="M8 5.5v13a1 1 0 0 0 1.5.9l10-6.5a1 1 0 0 0 0-1.7l-10-6.5A1 1 0 0 0 8 5.5Z" fill="currentColor" />
  </svg>
);
const ICO_BUSCAR = (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
    <circle cx="11" cy="11" r="6.5" /><path d="m16 16 4 4" />
  </svg>
);
const ICO_EQUIS = (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
    <path d="m6.5 6.5 11 11M17.5 6.5l-11 11" />
  </svg>
);

const esEscritorio = () => typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia("(min-width: 1024px)").matches;

/** La decisión entera para el panel de lectura o la hoja: operaciones, texto, previsiones, órdenes, límites y revisor. */
export function DetalleDecision({ id }: { id: number }) {
  const t = useTranslations();
  const locale = useLocale();
  const carga = useCarga<DecisionDetalle>(`/v1/decisiones/${id}`);
  if (carga.estado === "cargando") return <Esqueleto filas={5} etiqueta={t("pnl_agente_cargando")} />;
  if (carga.estado === "error" || !carga.datos) return <NoDisponible error={carga.error} onReintentar={carga.recargar} />;
  const d = carga.datos;
  const ops = d.propuesta.operaciones ?? [];
  const titulo = tituloDecision(ops.map(o => ({ ticker: o.ticker, lado: o.lado })), d.tipo, t, locale);
  const violaciones = (d.propuesta.violaciones ?? [])
    .map(v => (typeof v === "string" ? v : v.detalle ?? v.mensaje ?? v.codigo ?? "")).filter(Boolean);
  const cantidad = (o: OperacionPropuesta) =>
    o.importe ? dinero(o.importe, locale) : o.acciones ? t("pnl_agente_dec_acciones", { n: Number(o.acciones) }) : t("pantalla_sin_dato");

  return (
    <div className="pa-leer">
      <h3>{titulo}</h3>
      <p className="pa-pie-line">{t("pnl_agente_dec_meta", { fecha: fecha(d.fecha_ny, locale), hora: horasNYyES(d.creado, locale) })}</p>
      {ops.length > 0 && (
        <ul className="pa-filas" style={{ marginTop: "var(--s3)" }}>
          {ops.map((o, i) => (
            <li key={i}>
              <div className="pa-fila linea-arriba">
                <span className="c">
                  <b>{t(`pnl_agente_lado_${o.lado}`)} {o.ticker}</b>
                  {o.proximo_evento && <small>{t("pnl_agente_diario_evento", { fecha: fecha(o.proximo_evento, locale) })}</small>}
                </span>
                <span className="d">{cantidad(o)}</span>
              </div>
            </li>
          ))}
        </ul>
      )}
      <div className="pa-btns">
        <Link className="pa-btn neu" href={`/admin/alpha/en-vivo?decision=${d.id}`}>{ICO_PLAY}{t("pnl_agente_diario_ver_pensada")}</Link>
      </div>
      <div className="pa-prosa"><TextoAgente texto={d.razonamiento} /></div>
      {d.previsiones.length > 0 && (
        <>
          <h4>{t("pnl_agente_dec_previsiones")}</h4>
          <div className="pa-prosa">
            {d.previsiones.map((p, i) => (
              <p key={i}><b style={{ color: "var(--ink)", fontWeight: 600 }}>{p.ticker}</b>{p.texto ? <> {p.texto}</> : null}</p>
            ))}
          </div>
        </>
      )}
      {d.ordenes.length > 0 && (
        <>
          <h4>{t("pnl_agente_dec_ordenes")}</h4>
          <ul className="pa-filas">
            {d.ordenes.map(x => (
              <li key={x.id}>
                <div className="pa-fila linea-arriba">
                  <span className="c">
                    <b>{t(`pnl_agente_lado_${x.lado}`)} {x.ticker}</b>
                    <small>{x.precio
                      ? t("pnl_agente_dec_ejecutada", { n: Number(x.acciones_ejecutadas ?? 0), precio: dinero(x.precio, locale) })
                      : legible(x.estado)}{x.motivo && !x.precio ? <> · {x.motivo}</> : null}</small>
                  </span>
                  <span className="d">{x.precio ? dinero(x.precio, locale) : ""}</span>
                </div>
              </li>
            ))}
          </ul>
        </>
      )}
      {violaciones.length > 0 && (
        <>
          <h4>{t("pnl_agente_dec_violaciones")}</h4>
          <div className="pa-prosa">{violaciones.map((v, i) => <p key={i}>{v}</p>)}</div>
        </>
      )}
      <h4>{t("pnl_agente_dec_revisor")}</h4>
      <div className="pa-prosa">
        <p>{d.revisor_veredicto
          ? `${veredicto(d.revisor_veredicto, t)}.${d.revisor_motivo ? ` ${d.revisor_motivo}` : ""}`
          : t("pnl_agente_diario_sin_revisor_texto")}</p>
      </div>
    </div>
  );
}

interface FilaHilo {
  clave: string; ms: number; hora: string; titulo: string; sub: string;
  subMal?: boolean; alpha?: boolean; href?: string; ejId?: number;
  prevista?: { tarea: Dia["programa"][number]["tarea"]; horaIso: string };
}

/** El día del agente como hilo: lo previsto, lo que pasó y sus decisiones, hora de Nueva York. */
function DiaDelAgente({ hoy, locale, t }: { hoy: Hoy; locale: string; t: Traducir }) {
  const dias = [hoy.dia_anterior, hoy.dia].filter((d): d is string => Boolean(d));
  const [diaSel, setDiaSel] = useState(hoy.dia);
  const esHoy = diaSel === hoy.dia;
  const carga = useCarga<Dia>(`/v1/dia/${diaSel}`, esHoy ? REFRESCO_MS : undefined);
  const ciclo = useCarga<CicloActual>("/v1/ciclo/actual", REFRESCO_MS);
  const { pasos, hoja, abrirTarea, abrirPrevista } = useTareasDelDia(carga.datos);
  const [compartir, setCompartir] = useState(false);
  const crear = useCallback(() => imagenPasos(
    t("pnl_agente_dia_imagen_titulo", { dia: enFrase(diaLargo(diaSel, locale), locale) }), t("pnl_agente_dia_imagen_sub"),
    pasos.map(p => ({ titulo: p.titulo, sub: typeof p.sub === "string" ? p.sub : undefined, valor: p.valorTexto ?? (typeof p.valor === "string" ? p.valor : undefined), estado: p.estado, subMal: p.subMal })),
    t("pnl_agente_imagen_pie")), [pasos, diaSel, locale, t]);
  const dia = carga.datos;
  const nEventos = dia?.eventos.length ?? 0;
  const pensando = Boolean(ciclo.datos?.en_curso);

  const filas: FilaHilo[] = [];
  if (dia) {
    const conEventos = new Set(dia.eventos.map(e => e.ejecucion_id).filter((x): x is number => x !== null));
    dia.eventos.forEach(e => {
      const { sub, mal } = subEvento(e, dia, t, locale);
      filas.push({
        clave: `ev-${e.id}`, ms: Date.parse(e.ocurrido), hora: horaNY(e.ocurrido, locale),
        titulo: nombreEvento(e.tipo, t), sub, subMal: mal || undefined,
        alpha: e.tipo === "decision", ejId: e.ejecucion_id ?? undefined,
        href: e.tipo === "decision" && Number(e.datos.decision_id) ? `/admin/alpha/decisiones/${Number(e.datos.decision_id)}`
          : e.tipo === "sin_novedad" && dia.informe ? `/admin/alpha/informes/${dia.informe.id}` : undefined,
      });
    });
    dia.ejecuciones.filter(ej => !conEventos.has(ej.id)).forEach(ej => {
      filas.push({
        clave: `ej-${ej.id}`, ms: Date.parse(ej.empezada), hora: horaNY(ej.empezada, locale),
        titulo: t(`pnl_agente_dia_s_${ej.tarea}`), sub: ej.estado === "fallida" ? ej.error ?? t("pnl_agente_flujo_fallo") : t(`pnl_agente_flujo_${ej.estado === "hecha" ? "hecho" : ej.estado === "en_curso" ? "curso" : "pendiente"}`),
        subMal: ej.estado === "fallida" || undefined, ejId: ej.id,
      });
    });
    const hechas = new Set(dia.ejecuciones.map(e => e.tarea));
    dia.programa.filter(p => !hechas.has(p.tarea)).forEach(p => {
      filas.push({
        clave: `pr-${p.tarea}`, ms: Date.parse(p.hora), hora: horaNY(p.hora, locale),
        titulo: t(`pnl_agente_dia_t_${p.tarea}`), sub: t("pnl_agente_dia_prevista"),
        prevista: { tarea: p.tarea, horaIso: p.hora },
      });
    });
    filas.sort((a, b) => a.ms - b.ms);
  }

  const abrirEjecucion = (id: number) => {
    const ej = dia?.ejecuciones.find(e => e.id === id);
    if (ej) abrirTarea(ej);
  };

  return (
    <>
      <div className="pa-cab-acc2">
        <div className="pa-dias" role="group" aria-label={t("pnl_agente_dia_aria")}>
          {dias.map(d => (
            <button key={d} type="button" aria-pressed={diaSel === d} aria-label={diaLargo(d, locale)} onClick={() => setDiaSel(d)}>
              <small>{d === hoy.dia ? t("pnl_agente_dia_hoy", { dia: diaCorto(d, locale) }).split(",")[0] : capitalizar(diaCorto(d, locale).split(" ")[0], locale)}</small>
              {Number(d.slice(8))}
            </button>
          ))}
        </div>
        <button type="button" className="pa-ico-btn" onClick={() => setCompartir(true)} aria-label={t("pnl_agente_compartir_aria")}>{ICONO_COMPARTIR}</button>
      </div>
      {carga.estado === "cargando" ? <Esqueleto filas={5} etiqueta={t("pnl_agente_cargando")} />
        : carga.estado === "error" ? <NoDisponible error={carga.error} onReintentar={carga.recargar} />
        : filas.length ? (
          <ul className="pa-hilo">
            {filas.map(f => {
              const cuerpo = (
                <>
                  <span className="pa-fecha">{f.hora}</span>
                  <span className="c">
                    <b style={f.alpha ? undefined : { fontWeight: 400 }}>{f.titulo}</b>
                    {f.sub && <small>{f.subMal ? <span className="pa-mal">{f.sub}</span> : f.sub}</small>}
                  </span>
                </>
              );
              return (
                <li key={f.clave} className={f.alpha ? "alpha" : undefined}>
                  {f.prevista ? (
                    <button type="button" className="pa-fila" onClick={() => abrirPrevista(f.prevista!.tarea, f.prevista!.horaIso)}>{cuerpo}</button>
                  ) : f.href ? (
                    <Link className="pa-fila" href={f.href}>{cuerpo}</Link>
                  ) : f.ejId !== undefined ? (
                    <button type="button" className="pa-fila" onClick={() => abrirEjecucion(f.ejId!)}>{cuerpo}</button>
                  ) : (
                    <div className="pa-fila">{cuerpo}</div>
                  )}
                </li>
              );
            })}
          </ul>
        ) : <Vacio titulo={t("pnl_agente_dia_sin_tareas")} texto={t("pnl_agente_dia_sin_tareas_texto")} />}
      {filas.length > 0 && <p className="pa-pie-line">{t("pnl_agente_diario_hora_ny")}</p>}
      <ul className="pa-filas" style={{ marginTop: "var(--s4)" }}>
        <li>
          <Link className="pa-fila linea-arriba" href="/admin/alpha/en-vivo">
            <span className="c"><b>{t("pnl_agente_envivo")}</b><small>{pensando ? t("pnl_agente_envivo_pensando") : t("pnl_agente_envivo_repite")}</small></span>
          </Link>
        </li>
        <li>
          {nEventos ? (
            <Link className="pa-fila linea-arriba" href={`/admin/alpha/registro/${diaSel}`}>
              <span className="c"><b>{t("pnl_agente_dia_registro")}</b></span><span className="d">{String(nEventos)}</span>
            </Link>
          ) : (
            <div className="pa-fila linea-arriba"><span className="c"><b>{t("pnl_agente_dia_registro")}</b></span></div>
          )}
        </li>
      </ul>
      {hoja}
      <HojaCompartir abierta={compartir} crear={crear} nombre={`alpha-${diaSel}`} alt={t("pnl_agente_dia_cab")} onCerrar={() => setCompartir(false)} />
    </>
  );
}

function Dias() {
  const t = useTranslations();
  const locale = useLocale();
  const carga = useCarga<Hoy>("/v1/hoy", REFRESCO_MS);
  return <Carga {...carga} filas={5}>{hoy => <DiaDelAgente hoy={hoy} locale={locale} t={t} />}</Carga>;
}

/** Diario: las decisiones de siempre, el día del agente y los informes, bajo un segmentado. */
export default function VistaDiario({ subInicial = "decisiones" }: { subInicial?: SubDiario }) {
  const t = useTranslations();
  const [sub, setSub] = useState<SubDiario>(subInicial);
  const [buscando, setBuscando] = useState(false);
  const [texto, setTexto] = useState("");
  const [elegida, setElegida] = useState<number | null>(null);
  const [enHoja, setEnHoja] = useState<number | null>(null);

  const elegir = (id: number) => {
    setElegida(id);
    if (!esEscritorio()) setEnHoja(id);
  };

  const cerrarBusqueda = () => { setBuscando(false); setTexto(""); };

  return (
    <div className="pa-diario">
      {buscando && sub === "decisiones" ? (
        <div className="pa-sub">
          <label className="pa-busca">
            {ICO_BUSCAR}
            <input type="text" inputMode="search" autoComplete="off" autoFocus
              value={texto} onChange={e => setTexto(e.target.value)}
              placeholder={t("pnl_agente_ag_diario_sub")} aria-label={t("pnl_agente_decs_buscar")} />
          </label>
          <button type="button" className="pa-ico-btn" onClick={cerrarBusqueda} aria-label={t("pnl_agente_diario_cerrar_busqueda")}>{ICO_EQUIS}</button>
        </div>
      ) : (
        <div className="pa-sub">
          <Segmentado etiquetaGrupo={t("pnl_agente_dia_titulo")} valor={sub} onChange={setSub}
            opciones={[
              { valor: "decisiones", etiqueta: t("pnl_agente_diario_sub_decisiones") },
              { valor: "dias", etiqueta: t("pnl_agente_diario_sub_dias") },
              { valor: "informes", etiqueta: t("pnl_agente_diario_sub_informes") },
            ]} />
          {sub === "decisiones" && (
            <button type="button" className="pa-ico-btn" onClick={() => setBuscando(true)} aria-label={t("pnl_agente_decs_buscar")}>{ICO_BUSCAR}</button>
          )}
        </div>
      )}
      {sub === "decisiones" && (
        <div className="pa-md">
          <div>
            <Decisiones embebida seleccionada={elegida} onSeleccionar={elegir} onAuto={setElegida} texto={texto} onTexto={setTexto} />
          </div>
          <div className="pa-det" aria-live="polite">
            {elegida !== null ? <DetalleDecision id={elegida} /> : <p className="pa-pie-line">{t("pnl_agente_diario_elige")}</p>}
          </div>
        </div>
      )}
      {sub === "dias" && <Dias />}
      {sub === "informes" && <VistaInformes />}
      <Hoja abierta={enHoja !== null} titulo={t("pnl_agente_diario_sub_decisiones")} accion={t("admin_pnl_listo")} onCerrar={() => setEnHoja(null)}>
        <div className="pa-hoja pa-vista">{enHoja !== null && <DetalleDecision id={enHoja} />}</div>
      </Hoja>
    </div>
  );
}
