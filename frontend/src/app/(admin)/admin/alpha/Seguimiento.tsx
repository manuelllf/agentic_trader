"use client";

import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";
import { useEffect, useMemo, useState, type CSSProperties } from "react";
import { dolares, porcentajeConSigno } from "../_marco/formato";
import { Buscador, Esqueleto, Hoja, Vacio } from "../_panel/ui";
import { NoDisponible, Pagina } from "./Comun";
import { fecha } from "./formato";
import { subRevision } from "./textos";
import type { AgenteVista, Hoy, Seguimiento as DatosSeguimiento } from "./tipos";
import { useCarga } from "./useCarga";

type Columna = "dd" | "m1" | "pe" | "mg" | "ing" | "rsi";
const COLUMNAS: { clave: Columna; etiqueta: string; origen: string }[] = [
  { clave: "dd", etiqueta: "pnl_agente_seg_col_dd", origen: "drawdown_from_1y_high%" },
  { clave: "m1", etiqueta: "pnl_agente_seg_col_m1", origen: "change_1m%" },
  { clave: "pe", etiqueta: "pnl_agente_seg_col_pe", origen: "forward_pe" },
  { clave: "mg", etiqueta: "pnl_agente_seg_col_mg", origen: "operating_margin%" },
  { clave: "ing", etiqueta: "pnl_agente_seg_col_ing", origen: "revenue_growth%" },
  { clave: "rsi", etiqueta: "pnl_agente_seg_col_rsi", origen: "rsi14" },
];

interface CifrasEmpresa {
  ticker: string; precio: number | null; resultados: string | null;
  dd: number | null; m1: number | null; pe: number | null; mg: number | null; ing: number | null; rsi: number | null;
}

const numeroO = (v: string | undefined) => (v === undefined || v === "n/a" ? null : Number(v));

/** Las cifras de cada empresa, leídas de las líneas de `screen` por el nombre de su columna. */
export function cifrasSeguimiento(d: DatosSeguimiento): CifrasEmpresa[] {
  const cols = d.columnas.split(" ");
  const i = (n: string) => cols.indexOf(n);
  return d.filas.map(f => {
    const v = f.split(" ");
    return {
      ticker: v[i("ticker")],
      precio: numeroO(v[i("last_close")]),
      resultados: v[i("next_earnings")] ?? null,
      dd: numeroO(v[i("drawdown_from_1y_high%")]),
      m1: numeroO(v[i("change_1m%")]),
      pe: numeroO(v[i("forward_pe")]),
      mg: numeroO(v[i("operating_margin%")]),
      ing: numeroO(v[i("revenue_growth%")]),
      rsi: numeroO(v[i("rsi14")]),
    };
  }).filter(c => c.ticker);
}

function useEscritorio(): boolean {
  const [esc, setEsc] = useState(false);
  useEffect(() => {
    if (typeof window.matchMedia !== "function") return;
    const mq = window.matchMedia("(min-width: 1024px)");
    const alCambiar = () => setEsc(mq.matches);
    alCambiar();
    mq.addEventListener("change", alCambiar);
    return () => mq.removeEventListener("change", alCambiar);
  }, []);
  return esc;
}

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

export interface SeguimientoProps { embebida?: boolean; buscando?: boolean; onCerrarBuscar?: () => void }

/** El seguimiento: tabla ordenable en escritorio, lista por métrica en el móvil y hoja por empresa. */
export default function Seguimiento({ embebida = false, buscando = false, onCerrarBuscar }: SeguimientoProps) {
  const t = useTranslations();
  const locale = useLocale();
  const escritorio = useEscritorio();
  const [texto, setTexto] = useState("");
  const [col, setCol] = useState<Columna>("dd");
  const [asc, setAsc] = useState(true);
  const [elegida, setElegida] = useState<string | null>(null);
  const carga = useCarga<DatosSeguimiento>("/v1/seguimiento");
  const agente = useCarga<AgenteVista>("/v1/agente");
  const hoy = useCarga<Hoy>("/v1/hoy");

  const cifras = useMemo(() => (carga.datos ? cifrasSeguimiento(carga.datos) : []), [carga.datos]);
  const fichas = useMemo(() => new Set((agente.datos?.fichas ?? []).map(f => f.ticker)), [agente.datos]);
  const enCartera = useMemo(() => new Set(
    hoy.datos && !("error" in hoy.datos.cartera) ? hoy.datos.cartera.posiciones.map(p => p.ticker) : []), [hoy.datos]);
  const nivelesDe = useMemo(() => new Map((agente.datos?.seguimiento ?? []).map(s => [s.ticker, s.niveles])), [agente.datos]);
  const listaDe = useMemo(() => new Map((carga.datos?.lista ?? []).map(s => [s.ticker, s])), [carga.datos]);

  const q = texto.trim().toUpperCase();
  const visibles = cifras
    .filter(c => !q || c.ticker.includes(q))
    .sort((a, b) => {
      const va = a[col], vb = b[col];
      if (va === null && vb === null) return a.ticker.localeCompare(b.ticker);
      if (va === null) return 1;
      if (vb === null) return -1;
      return (va - vb) * (asc ? 1 : -1);
    });

  const elegirCol = (c: Columna) => {
    if (c === col) setAsc(a => !a);
    else { setCol(c); setAsc(c === "dd" || c === "pe" || c === "rsi"); }
  };

  const celda = (c: Columna, v: number | null): string => {
    if (v === null || !Number.isFinite(v)) return "";
    if (c === "pe") return `${new Intl.NumberFormat(locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(v)}x`;
    if (c === "rsi") return new Intl.NumberFormat(locale, { maximumFractionDigits: 0 }).format(v);
    return porcentajeConSigno(v, locale, 1);
  };

  const etiquetaDe = (tk: string) =>
    enCartera.has(tk) ? t("pnl_agente_tesis_en_cartera") : fichas.has(tk) ? t("pnl_agente_seg_con_ficha") : "";

  const pie = carga.datos?.fecha_precios
    ? t("pnl_agente_seg_pie", { fecha: fecha(carga.datos.fecha_precios, locale) })
    : t("pnl_agente_seg_pie_sin");
  const revision = carga.datos?.ultima_revision ?? null;

  const elegidaCifras = elegida ? cifras.find(c => c.ticker === elegida) : undefined;
  const nivelesCrudos = elegida ? nivelesDe.get(elegida) : undefined;
  const niveles = (Array.isArray(nivelesCrudos) ? nivelesCrudos : [])
    .flatMap(n => {
      if (!n || typeof n !== "object") return [];
      const o = n as Record<string, unknown>;
      const precio = Number(o.precio ?? o.price);
      const motivo = typeof o.motivo === "string" ? o.motivo : "";
      return Number.isFinite(precio) && precio > 0 ? [{ precio, motivo }] : [];
    })
    .sort((a, b) => Math.abs(elegidaCifras?.precio ? a.precio / elegidaCifras.precio - 1 : 0) - Math.abs(elegidaCifras?.precio ? b.precio / elegidaCifras.precio - 1 : 0));

  const cuerpo = carga.estado === "cargando"
    ? <Esqueleto filas={8} etiqueta={t("pnl_agente_cargando")} />
    : carga.estado === "error" || !carga.datos ? <NoDisponible error={carga.error} onReintentar={carga.recargar} />
    : visibles.length === 0 ? <Vacio titulo={t("pnl_agente_dia_nada_titulo", { q: texto.trim() })} texto={t("pnl_agente_seg_nada_texto")} />
    : escritorio ? (
      <table className="pa-tabla">
        <thead>
          <tr>
            <th><span className="pa-pie-line" style={{ display: "inline" }}>{t("pnl_agente_seg_empresas", { n: visibles.length })}</span></th>
            <th>{t("pnl_agente_seg_col_precio")}</th>
            {COLUMNAS.map(c => (
              <th key={c.clave}><button type="button" aria-pressed={col === c.clave} onClick={() => elegirCol(c.clave)}>{t(c.etiqueta)}</button></th>
            ))}
            <th>{t("pnl_agente_seg_col_resultados")}</th>
          </tr>
        </thead>
        <tbody>
          {visibles.map(c => (
            <tr key={c.ticker} data-act="empresa" onClick={() => setElegida(c.ticker)}>
              <td><b>{c.ticker}</b><small>{etiquetaDe(c.ticker)}</small></td>
              <td>{c.precio !== null ? dolares(c.precio, locale) : ""}</td>
              {COLUMNAS.map(x => <td key={x.clave}>{celda(x.clave, c[x.clave])}</td>)}
              <td>{c.resultados && /^\d{4}-\d{2}-\d{2}/.test(c.resultados) ? fecha(c.resultados, locale) : ""}</td>
            </tr>
          ))}
        </tbody>
      </table>
    ) : (
      <>
        <div className="pa-pestanas" role="group" aria-label={t("pnl_agente_seg_orden_aria")}>
          {COLUMNAS.map(c => (
            <button key={c.clave} type="button" aria-pressed={col === c.clave} onClick={() => elegirCol(c.clave)}>{t(c.etiqueta)}</button>
          ))}
        </div>
        <ul className="pa-filas">
          {visibles.map(c => (
            <li key={c.ticker}>
              <button type="button" className="pa-fila linea-arriba" style={{ minHeight: 52 }} onClick={() => setElegida(c.ticker)}>
                <span className="c"><b>{c.ticker}{etiquetaDe(c.ticker) && <i>{etiquetaDe(c.ticker)}</i>}</b></span>
                <span className="d" style={{ fontSize: 15, color: "var(--muted)" }}>{c.precio !== null ? dolares(c.precio, locale) : ""}</span>
                <span className="d" style={{ minWidth: 76, color: "var(--ink)" }}>{celda(col, c[col])}</span>
              </button>
            </li>
          ))}
        </ul>
      </>
    );

  const contenido = (
    <>
      {!embebida && <Buscador valor={texto} onCambio={setTexto} etiqueta={t("pnl_agente_seg_buscar")} />}
      {embebida && buscando && (
        <div className="pa-sub" style={{ marginBottom: "var(--s2)" }}>
          <label className="pa-busca">
            {ICO_BUSCAR}
            <input type="text" inputMode="search" autoComplete="off" autoFocus value={texto}
              onChange={e => setTexto(e.target.value)} placeholder={t("pnl_agente_seg_buscar")} aria-label={t("pnl_agente_seg_buscar")} />
          </label>
          <button type="button" className="pa-ico-btn" onClick={onCerrarBuscar} aria-label={t("pnl_agente_diario_cerrar_busqueda")}>{ICO_EQUIS}</button>
        </div>
      )}
      {cuerpo}
      {carga.datos && visibles.length > 0 && <p className="pa-pie-line" style={{ marginTop: "var(--s3)" }}>{pie}</p>}
      {revision && (
        <p className="pa-pie-line" style={{ marginTop: "var(--s2)" }}>
          {revision.informe_id !== null ? (
            <Link href={`/admin/alpha/informes/${revision.informe_id}`}>
              {t("pnl_agente_revision_titulo")} · {fecha(revision.fecha, locale)} · {subRevision(revision, t)}
            </Link>
          ) : (
            <>{t("pnl_agente_revision_titulo")} · {fecha(revision.fecha, locale)} · {subRevision(revision, t)}</>
          )}
        </p>
      )}
      <Hoja abierta={elegida !== null} titulo={elegida ?? ""} accion={t("admin_pnl_listo")} onCerrar={() => setElegida(null)}>
        <div className="pa-hoja pa-vista">
          {elegidaCifras && (
            <div className="pa-leer">
              <div className="pa-cifra2">{elegidaCifras.precio !== null ? dolares(elegidaCifras.precio, locale) : t("pantalla_sin_dato")}</div>
              <p className="pa-pie-line">
                {elegidaCifras.ticker}
                {carga.datos?.fecha_precios && <> · {t("pnl_agente_seg_pie", { fecha: fecha(carga.datos.fecha_precios, locale) })}</>}
                {listaDe.get(elegidaCifras.ticker) && <> · {t("pnl_agente_seg_desde_lista", { fecha: fecha(listaDe.get(elegidaCifras.ticker)!.desde, locale) })}</>}
              </p>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: "20px 12px", margin: "24px 0" } as CSSProperties}>
                {COLUMNAS.map(c => (
                  <div key={c.clave}>
                    <b className="num" style={{ display: "block", fontWeight: 600, color: "var(--ink)", fontSize: 20, lineHeight: "26px" }}>{celda(c.clave, elegidaCifras[c.clave]) || t("pantalla_sin_dato")}</b>
                    <span className="pa-pie-line">{t(c.etiqueta)}</span>
                  </div>
                ))}
              </div>
              {niveles.length > 0 && (
                <ul className="pa-filas">
                  {niveles.map((n, i) => (
                    <li key={i}>
                      <div className="pa-fila linea-arriba">
                        <span className="c"><b>{elegidaCifras.ticker}<i>{dolares(n.precio, locale)}</i></b>{n.motivo && <small>{n.motivo}</small>}</span>
                        <span className="d">{elegidaCifras.precio ? porcentajeConSigno((n.precio / elegidaCifras.precio - 1) * 100, locale, 1) : ""}</span>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
              {elegidaCifras.resultados && /^\d{4}-\d{2}-\d{2}/.test(elegidaCifras.resultados) && (
                <p className="pa-pie-line" style={{ marginTop: "var(--s3)" }}>{t("pnl_agente_diario_evento", { fecha: fecha(elegidaCifras.resultados, locale) })}</p>
              )}
              {fichas.has(elegidaCifras.ticker) && (
                <div className="pa-btns">
                  <Link className="pa-btn neu" href={`/admin/alpha/fichas/${encodeURIComponent(elegidaCifras.ticker)}`}>{t("pnl_agente_tesis_ver_ficha")}</Link>
                </div>
              )}
            </div>
          )}
        </div>
      </Hoja>
    </>
  );

  return embebida ? contenido : <Pagina atras="/admin/alpha?s=tesis">{contenido}</Pagina>;
}
