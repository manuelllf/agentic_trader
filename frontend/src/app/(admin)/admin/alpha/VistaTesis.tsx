"use client";

import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";
import { useMemo, useState, type CSSProperties, type ReactNode } from "react";
import { Esqueleto, Hoja, Segmentado, Vacio } from "../_panel/ui";
import { NoDisponible, TextoAgente } from "./Comun";
import Fuentes from "./Fuentes";
import { aNumero, dinero, fecha, razon, tonoDe } from "./formato";
import Seguimiento, { cifrasSeguimiento } from "./Seguimiento";
import { capitalizar } from "./textos";
import type { Ficha, Hoy, ListaTesis, Seguimiento as DatosSeguimiento, TesisItem } from "./tipos";
import { useCarga } from "./useCarga";

type SubTesis = "tesis" | "seguimiento" | "fuentes";

const ICO_BUSCAR = (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
    <circle cx="11" cy="11" r="6.5" /><path d="m16 16 4 4" />
  </svg>
);

/** La regla de precio de una tesis: de la referencia al precio actual, con el objetivo y la invalidación. */
export function Regla({ referencia, objetivo, invalidacion, precio, grande = false, precioEtiqueta, locale, t }: {
  referencia: number; objetivo: number; invalidacion: number | null; precio: number;
  grande?: boolean; precioEtiqueta?: string; locale: string;
  t: ReturnType<typeof useTranslations>;
}) {
  const valores = [referencia, objetivo, precio, ...(invalidacion !== null && invalidacion > 0 ? [invalidacion] : [])]
    .filter(v => Number.isFinite(v) && v > 0);
  if (valores.length < 2) return null;
  const lo = Math.min(...valores), hi = Math.max(...valores);
  if (hi === lo) return null;
  const X = (v: number) => ((v - lo) / (hi - lo)) * 100;
  const a = Math.min(X(referencia), X(precio)), b = Math.max(X(referencia), X(precio));
  const sep = (m: number, n: number) => Math.abs(X(m) - X(n)) > (grande ? 24 : 20);
  const pone = (v: number, txt: ReactNode, clave: string) => {
    const p = X(v);
    const estilo: CSSProperties = p > 80
      ? { right: `${100 - p}%`, textAlign: "right" }
      : p < 20 ? { left: `${p}%` } : { left: `${p}%`, transform: "translateX(-50%)", textAlign: "center" };
    return <span key={clave} style={estilo}>{txt}</span>;
  };
  const entero = (v: number) => new Intl.NumberFormat(locale, { maximumFractionDigits: 0 }).format(v);
  const dos = (v: number) => new Intl.NumberFormat(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(v);

  return (
    <div className={grande ? "pa-regla grande" : "pa-regla"} aria-hidden="true">
      <em style={{ left: `${a}%`, width: `${b - a}%` }} />
      <s style={{ left: `${X(referencia)}%` }} />
      <s style={{ left: `${X(objetivo)}%`, background: "var(--accent)", width: 3 }} />
      <i style={{ left: `${X(precio)}%` }} />
      {grande ? (
        <>
          {invalidacion !== null && invalidacion > 0 && pone(invalidacion, <><b>{dinero(invalidacion, locale)}</b>{t("pnl_agente_tesis_se_rompe")}</>, "inv")}
          {pone(objetivo, <><b>{dinero(objetivo, locale)}</b>{t("pnl_agente_tesis_objetivo")}</>, "obj")}
          {sep(precio, objetivo) && (!invalidacion || sep(precio, invalidacion)) && precioEtiqueta && pone(precio, <><b>{dinero(precio, locale)}</b>{precioEtiqueta}</>, "px")}
        </>
      ) : (
        <>
          {invalidacion !== null && invalidacion > 0 && pone(invalidacion, entero(invalidacion), "inv")}
          {pone(objetivo, entero(objetivo), "obj")}
          {sep(precio, objetivo) && (!invalidacion || sep(precio, invalidacion)) && pone(precio, dos(precio), "px")}
        </>
      )}
    </div>
  );
}

function DetalleTesis({ item, precio, precioFecha, locale, t }: {
  item: TesisItem; precio: number | null; precioFecha: string | null; locale: string; t: ReturnType<typeof useTranslations>;
}) {
  const ficha = useCarga<Ficha>(`/v1/fichas/${encodeURIComponent(item.ticker)}`);
  const ref = aNumero(item.precio_referencia), obj = aNumero(item.objetivo);
  const inv = item.invalidacion ? aNumero(item.invalidacion) : null;
  const px = precio ?? (item.precio_resolucion ? aNumero(item.precio_resolucion) : ref);
  const confianza = t.has(`pnl_agente_confianza_${item.confianza}`) ? t(`pnl_agente_confianza_${item.confianza}`) : item.confianza;
  const campos: [string, string][] = [
    [t("pnl_agente_tesis_referencia"), `${dinero(item.precio_referencia, locale)} · ${fecha(item.fecha_referencia, locale)}`],
    [t("pnl_agente_tesis_objetivo"), dinero(item.objetivo, locale)],
    [t("pnl_agente_tesis_invalidacion"), dinero(item.invalidacion, locale)],
    [t("pnl_agente_tesis_plazo"), fecha(item.fecha_limite, locale)],
    [t("pnl_agente_tesis_confianza"), confianza],
    [t("pnl_agente_ctl_estado_cab"), t(`pnl_agente_tesis_estado_${item.estado}`)],
  ];

  return (
    <div className="pa-leer">
      <h3>{item.ticker}</h3>
      <p className="pa-pie-line">
        {t(`pnl_agente_tesis_estado_${item.estado}`)}
        {precio !== null && <> · {dinero(precio, locale)}{precioFecha ? ` · ${fecha(precioFecha, locale)}` : ""}</>}
        {item.fecha_resolucion && <> · {t("pnl_agente_tesis_resuelta", { fecha: fecha(item.fecha_resolucion, locale) })}</>}
      </p>
      <Regla referencia={ref} objetivo={obj} invalidacion={inv} precio={px} grande
        precioEtiqueta={precioFecha ? fecha(precioFecha, locale) : undefined} locale={locale} t={t} />
      {item.texto && (
        <>
          <h4>{t("pnl_agente_tesis_por_que")}</h4>
          <div className="pa-prosa"><TextoAgente texto={item.texto} /></div>
        </>
      )}
      <ul className="pa-filas" style={{ marginTop: "var(--s4)" }}>
        {campos.map(([k, v]) => (
          <li key={k}><div className="pa-fila linea-arriba"><span className="c"><b style={{ fontWeight: 400 }}>{k}</b></span><span className="d">{v}</span></div></li>
        ))}
        {item.retorno_ticker !== null && (
          <li>
            <div className="pa-fila linea-arriba">
              <span className="c">
                <b style={{ fontWeight: 400 }}>
                  {item.retorno_spy !== null
                    ? t("pnl_agente_tesis_retorno", { ticker: item.ticker, ret: razon(item.retorno_ticker, locale), spy: razon(item.retorno_spy, locale) })
                    : `${item.ticker} ${razon(item.retorno_ticker, locale)}`}
                </b>
              </span>
            </div>
          </li>
        )}
      </ul>
      {ficha.datos && (
        <>
          <h4>{t("pnl_agente_tesis_por_que")}</h4>
          <TextoAgente texto={ficha.datos.contenido} />
        </>
      )}
      <div className="pa-btns">
        <Link className="pa-btn neu" href={`/admin/alpha/decisiones/${item.decision_id}`}>{t("pnl_agente_inf_ver_decision")}</Link>
        {ficha.datos && (
          <Link className="pa-btn neu" href={`/admin/alpha/fichas/${encodeURIComponent(item.ticker)}`}>{t("pnl_agente_tesis_ver_ficha")}</Link>
        )}
      </div>
      {ficha.datos && (
        <p className="pa-pie-line" style={{ marginTop: "var(--s3)" }}>
          {t("pnl_agente_ag_ficha_sub", { certeza: t(`pnl_agente_certeza_${ficha.datos.certeza}`), version: ficha.datos.version })}
        </p>
      )}
    </div>
  );
}

/** Tesis: el registro de aciertos, el seguimiento por empresa y las fuentes leídas. */
export default function VistaTesis() {
  const t = useTranslations();
  const locale = useLocale();
  const [sub, setSub] = useState<SubTesis>("tesis");
  const [segBuscando, setSegBuscando] = useState(false);
  const [elegida, setElegida] = useState<number | null>(null);
  const [enHoja, setEnHoja] = useState<number | null>(null);

  const tesis = useCarga<ListaTesis>("/v1/tesis?limite=100");
  const seg = useCarga<DatosSeguimiento>("/v1/seguimiento");
  const hoy = useCarga<Hoy>("/v1/hoy");

  const items = useMemo(() => tesis.datos?.items ?? [], [tesis.datos]);
  const precios = useMemo(() => {
    const mapa = new Map<string, number>();
    if (seg.datos) cifrasSeguimiento(seg.datos).forEach(c => { if (c.precio !== null) mapa.set(c.ticker, c.precio); });
    if (hoy.datos && !("error" in hoy.datos.cartera)) hoy.datos.cartera.posiciones.forEach(p => mapa.set(p.ticker, aNumero(p.precio)));
    return mapa;
  }, [seg.datos, hoy.datos]);
  const enCartera = useMemo(() => new Set(
    hoy.datos && !("error" in hoy.datos.cartera) ? hoy.datos.cartera.posiciones.map(p => p.ticker) : []), [hoy.datos]);
  const precioDe = (x: TesisItem) => precios.get(x.ticker) ?? (x.precio_resolucion ? aNumero(x.precio_resolucion) : null);

  const elegidaEfectiva = elegida ?? (items.find(x => x.estado === "abierta") ?? items[0])?.id ?? null;
  const elegidaItem = items.find(x => x.id === elegidaEfectiva) ?? null;
  const elegir = (id: number) => {
    setElegida(id);
    if (typeof window.matchMedia !== "function" || !window.matchMedia("(min-width: 1024px)").matches) setEnHoja(id);
  };

  const contar = (estado: string) => {
    const r = tesis.datos?.registro;
    if (r) return estado === "abierta" ? r.abiertas : estado === "acertada" ? r.acertadas : estado === "fallida" ? r.fallidas : r.caducadas;
    return items.filter(x => x.estado === estado).length;
  };

  const fila = (x: TesisItem) => {
    const px = precioDe(x);
    const ref = aNumero(x.precio_referencia);
    const variacion = px !== null && ref > 0 ? px / ref - 1 : null;
    return (
      <li key={x.id}>
        <button type="button" className="pa-fila linea-arriba" aria-current={elegidaEfectiva === x.id ? true : undefined} onClick={() => elegir(x.id)}>
          <span className="l1">
            <b>{x.ticker}<i>{enCartera.has(x.ticker) ? t("pnl_agente_tesis_en_cartera") : ""}</i></b>
            <span className={`d ${x.estado === "abierta" && variacion !== null ? tonoDe(variacion) : "mut"}`}>
              {x.estado === "abierta" ? (variacion !== null ? razon(variacion, locale) : "") : t(`pnl_agente_tesis_estado_${x.estado}`)}
            </span>
          </span>
          <Regla referencia={ref} objetivo={aNumero(x.objetivo)} invalidacion={x.invalidacion ? aNumero(x.invalidacion) : null}
            precio={px ?? ref} locale={locale} t={t} />
        </button>
      </li>
    );
  };

  const grupo = (titulo: string, xs: TesisItem[]) => xs.length ? (
    <>
      <div className="pa-h"><h2>{titulo}</h2></div>
      <ul className="pa-filas pa-tesis-lista">{xs.map(fila)}</ul>
    </>
  ) : null;

  const abiertas = items.filter(x => x.estado === "abierta");
  const listaTesis = items.length === 0 ? (
    <Vacio titulo={t("pnl_agente_tesis_sin_datos")} texto={t("pnl_agente_tesis_sin_datos_texto")} />
  ) : (
    <div className="pa-md">
      <div>
        <div className="pa-marcador">
          <div className={contar("abierta") ? "" : "cero"}><b>{contar("abierta")}</b>{t("pnl_agente_tesis_abiertas")}</div>
          <div className={contar("acertada") ? "" : "cero"}><b>{contar("acertada")}</b>{t("pnl_agente_tesis_acertadas")}</div>
          <div className={contar("fallida") ? "" : "cero"}><b>{contar("fallida")}</b>{t("pnl_agente_tesis_fallidas")}</div>
          <div className={contar("caducada") ? "" : "cero"}><b>{contar("caducada")}</b>{t("pnl_agente_tesis_caducadas")}</div>
        </div>
        {grupo(t("pnl_agente_tesis_en_cartera"), abiertas.filter(x => enCartera.has(x.ticker)))}
        {grupo(t("pnl_agente_tesis_espera_precio"), abiertas.filter(x => !enCartera.has(x.ticker)))}
        {grupo(capitalizar(t("pnl_agente_tesis_acertadas"), locale), items.filter(x => x.estado === "acertada"))}
        {grupo(capitalizar(t("pnl_agente_tesis_fallidas"), locale), items.filter(x => x.estado === "fallida"))}
        {grupo(capitalizar(t("pnl_agente_tesis_caducadas"), locale), items.filter(x => x.estado === "caducada"))}
      </div>
      <div className="pa-det" aria-live="polite">
        {elegidaItem ? (
          <DetalleTesis item={elegidaItem} precio={precioDe(elegidaItem)} precioFecha={seg.datos?.fecha_precios ?? null} locale={locale} t={t} />
        ) : <p className="pa-pie-line">{t("pnl_agente_diario_elige")}</p>}
      </div>
    </div>
  );

  return (
    <div className="pa-tesis">
      <div className="pa-sub">
        <Segmentado etiquetaGrupo={t("pnl_agente_nav_tesis")} valor={sub} onChange={setSub}
          opciones={[
            { valor: "tesis", etiqueta: t("pnl_agente_tesis_tab_tesis") },
            { valor: "seguimiento", etiqueta: t("pnl_agente_seg_titulo") },
            { valor: "fuentes", etiqueta: t("pnl_agente_tesis_tab_fuentes") },
          ]} />
        {sub === "seguimiento" && !segBuscando && (
          <button type="button" className="pa-ico-btn" onClick={() => setSegBuscando(true)} aria-label={t("pnl_agente_seg_buscar")}>{ICO_BUSCAR}</button>
        )}
      </div>
      {sub === "seguimiento" && <Seguimiento embebida buscando={segBuscando} onCerrarBuscar={() => setSegBuscando(false)} />}
      {sub === "fuentes" && <Fuentes />}
      {sub === "tesis" && (
        tesis.estado === "cargando" ? <Esqueleto filas={4} etiqueta={t("pnl_agente_cargando")} />
          : tesis.estado === "error" || !tesis.datos ? <NoDisponible error={tesis.error} onReintentar={tesis.recargar} />
          : listaTesis
      )}
      <Hoja abierta={enHoja !== null} titulo={t("pnl_agente_tesis_tab_tesis")} accion={t("admin_pnl_listo")} onCerrar={() => setEnHoja(null)}>
        <div className="pa-hoja pa-vista">
          {elegidaItem && enHoja !== null && (
            <DetalleTesis item={elegidaItem} precio={precioDe(elegidaItem)} precioFecha={seg.datos?.fecha_precios ?? null} locale={locale} t={t} />
          )}
        </div>
      </Hoja>
    </div>
  );
}
