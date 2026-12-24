"use client";

import { useLocale, useTranslations } from "next-intl";
import { useMemo, useState } from "react";
import { ChipFiltro, Chips, Esqueleto, Hoja, Vacio } from "../_panel/ui";
import { Carga, NoDisponible } from "./Comun";
import { fecha } from "./formato";
import { CuerpoInforme } from "./Informe";
import type { InformeDetalle, ResumenInforme, TipoInforme } from "./tipos";
import { useCarga } from "./useCarga";

export const TIPOS_INFORME: TipoInforme[] = ["parte_diario", "decision", "semanal", "mensual", "aviso"];

const ICO_COMPARTIR = (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M12 3v12" /><path d="m8 7 4-4 4 4" /><path d="M7 10H6a2 2 0 0 0-2 2v7a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-7a2 2 0 0 0-2-2h-1" />
  </svg>
);
const ICO_PLAY = (
  <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <path d="M8 5.5v13a1 1 0 0 0 1.5.9l10-6.5a1 1 0 0 0 0-1.7l-10-6.5A1 1 0 0 0 8 5.5Z" fill="currentColor" />
  </svg>
);

/** Agrupa por mes, del más reciente al más antiguo (la API ya llega ordenada por fecha). */
export function porMes(items: ResumenInforme[]): { mes: string; items: ResumenInforme[] }[] {
  const grupos: { mes: string; items: ResumenInforme[] }[] = [];
  for (const it of items) {
    const mes = it.fecha_ny.slice(0, 7);
    const ultimo = grupos[grupos.length - 1];
    if (ultimo?.mes === mes) ultimo.items.push(it); else grupos.push({ mes, items: [it] });
  }
  return grupos;
}

/** El informe entero para el panel de lectura o la hoja: texto, cifras y compartir. */
export function DetalleInforme({ id }: { id: number }) {
  const t = useTranslations();
  const locale = useLocale();
  const carga = useCarga<InformeDetalle>(`/v1/informes/${id}`);
  const [copiado, setCopiado] = useState(false);

  if (carga.estado === "cargando") return <Esqueleto filas={4} etiqueta={t("pnl_agente_cargando")} />;
  if (carga.estado === "error" || !carga.datos) return <NoDisponible error={carga.error} onReintentar={carga.recargar} />;
  const r = carga.datos;
  const compartir = async () => {
    const texto = `${r.titulo}\n\n${r.cuerpo}`;
    try {
      if (navigator.share) { await navigator.share({ title: r.titulo, text: texto }); return; }
      throw new Error("sin share");
    } catch {
      try { await navigator.clipboard.writeText(texto); setCopiado(true); } catch { setCopiado(false); }
    }
  };
  return (
    <article className="pa-leer">
      <h3>{r.titulo}</h3>
      <p className="pa-pie-line">{fecha(r.fecha_ny, locale)}</p>
      <div style={{ marginTop: "var(--s4)" }}><CuerpoInforme texto={r.cuerpo} /></div>
      <div className="pa-btns">
        {r.decision_id !== null && (
          <a className="pa-btn neu" href={`/admin/alpha/decisiones/${r.decision_id}`}>{ICO_PLAY}{t("pnl_agente_inf_la_decision")}</a>
        )}
        <button type="button" className="pa-btn neu" onClick={compartir}>{ICO_COMPARTIR}{copiado ? t("pnl_agente_inf_copiado") : t("pnl_agente_compartir")}</button>
      </div>
    </article>
  );
}

const esEscritorio = () => typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia("(min-width: 1024px)").matches;

/** Informes del Diario: filtros por tipo, lista por meses y lectura en el panel o en una hoja. */
export default function VistaInformes() {
  const t = useTranslations();
  const locale = useLocale();
  const [tipo, setTipo] = useState<TipoInforme | null>(null);
  const [elegido, setElegido] = useState<number | null>(null);
  const [enHoja, setEnHoja] = useState<number | null>(null);
  const carga = useCarga<{ items: ResumenInforme[] }>(`/v1/informes${tipo ? `?tipo=${tipo}` : ""}`);
  const grupos = useMemo(() => porMes(carga.datos?.items ?? []), [carga.datos]);
  const elegidoEfectivo = elegido ?? carga.datos?.items[0]?.id ?? null;

  const elegir = (id: number) => {
    setElegido(id);
    if (!esEscritorio()) setEnHoja(id);
  };

  return (
    <>
      <Chips etiqueta={t("pnl_agente_inf_tipo_aria")}>
        <ChipFiltro activo={tipo === null} onClick={() => setTipo(null)}>{t("pnl_agente_inf_tipo_todo")}</ChipFiltro>
        {TIPOS_INFORME.map(k => (
          <ChipFiltro key={k} activo={tipo === k} onClick={() => setTipo(k)}>{t(`pnl_agente_inf_tipo_${k}`)}</ChipFiltro>
        ))}
      </Chips>
      <Carga {...carga} filas={4}>
        {({ items }) => items.length === 0 ? (
          <Vacio titulo={t("pnl_agente_inf_vacio_titulo")} texto={t("pnl_agente_inf_vacio_texto")} />
        ) : (
          <div className="pa-md" style={{ marginTop: "var(--s2)" }}>
            <div>
              {grupos.map(g => (
                <div key={g.mes}>
                  <h2 className="pa-mes">{new Intl.DateTimeFormat(locale, { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${g.mes}-01T00:00:00Z`))}</h2>
                  <ul className="pa-filas">
                    {g.items.map(r => (
                      <li key={r.id}>
                        <button type="button" className="pa-fila linea-arriba" aria-current={elegidoEfectivo === r.id ? true : undefined} onClick={() => elegir(r.id)}>
                          <span className="pa-fecha">{fecha(r.fecha_ny, locale)}</span>
                          <span className="c"><b>{r.titulo}</b></span>
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
              <p className="pnl-pie-grupo">{t("pnl_agente_inf_pie")}</p>
            </div>
            <div className="pa-det" aria-live="polite">
              {elegidoEfectivo !== null ? <DetalleInforme id={elegidoEfectivo} /> : <p className="pa-pie-line">{t("pnl_agente_diario_elige")}</p>}
            </div>
          </div>
        )}
      </Carga>
      <Hoja abierta={enHoja !== null} titulo={t("pnl_agente_diario_sub_informes")} accion={t("admin_pnl_listo")} onCerrar={() => setEnHoja(null)}>
        <div className="pa-hoja pa-vista">{enHoja !== null && <DetalleInforme id={enHoja} />}</div>
      </Hoja>
    </>
  );
}
