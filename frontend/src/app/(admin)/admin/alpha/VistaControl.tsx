"use client";

import { useLocale, useTranslations } from "next-intl";
import { useRef, useState, type ReactNode } from "react";
import { Esqueleto, Hoja, Progreso } from "../_panel/ui";
import { useCarteraEnHoy } from "./preferencias";
import { AgenteError, postAgente } from "./api";
import { HERRAMIENTAS, LIMITES, MAX_VUELTAS } from "./catalogo";
import { NoDisponible } from "./Comun";
import { aNumero, dinero, fecha, legible } from "./formato";
import type { AgenteVista, Control, Hoy } from "./tipos";
import { useCarga } from "./useCarga";

type Traducir = ReturnType<typeof useTranslations>;

/** Cuánto del tope lleva gastado, de 0 a 100. Sin tope válido no hay barra. */
export function usoDelTope(gastado: string | number, tope: string | number): number {
  const g = aNumero(gastado), tp = aNumero(tope);
  return tp > 0 ? Math.min(100, (g / tp) * 100) : 0;
}

const CHEV = (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m9 6 6 6-6 6" /></svg>
);

interface GastoVista {
  mes: string; topeMes: string; hoy: string | null; topeDia: string | null;
  porTipo: { tipo: string; usd: string }[];
}

function gastoDesde(hoy: Hoy | null, agente: AgenteVista | null): GastoVista | null {
  const g = hoy?.gasto;
  if (g) return { mes: g.mes, topeMes: g.tope_mes, hoy: g.hoy, topeDia: g.tope_dia ? g.tope_dia : null, porTipo: g.por_tipo.map(x => ({ tipo: x.tipo, usd: x.usd })) };
  if (agente) return {
    mes: agente.gasto_mes.total_usd, topeMes: agente.gasto_mes.tope_usd, hoy: null, topeDia: null,
    porTipo: agente.gasto_mes.por_tipo.map(x => ({ tipo: x.tipo, usd: x.coste_usd })),
  };
  return null;
}

function FilaGasto({ etiqueta, gastado, tope, aria, locale, t }: { etiqueta: string; gastado: string; tope: string; aria: string; locale: string; t: Traducir }) {
  const uso = usoDelTope(gastado, tope);
  return (
    <div className="pa-gasto-fila">
      <div className="cab">
        <span><b>{etiqueta}</b> · {t("pnl_agente_ctl_gasto_valor", { gastado: dinero(gastado, locale), tope: dinero(tope, locale) })}</span>
      </div>
      <span className={`pa-barra${uso >= 80 ? " cerca" : ""}`}><Progreso valor={uso} etiqueta={aria} /></span>
    </div>
  );
}

function ComoTrabaja({ empresas, locale, t }: { empresas: number | undefined; locale: string; t: Traducir }) {
  const pct = (v: number) => new Intl.NumberFormat(locale, { style: "percent", maximumFractionDigits: 0 }).format(v / 100);
  const bullets = (xs: [string, string][]) => (
    <ul>{xs.map(([a, b], i) => <li key={i}><b style={{ color: "var(--ink)", fontWeight: 600 }}>{a}</b>{b ? <> {b}</> : null}</li>)}</ul>
  );
  const items: { clave: string; cuerpo: ReactNode }[] = [
    {
      clave: "datos",
      cuerpo: bullets([
        [t("pnl_agente_cmt_datos_que", { n: empresas ?? "…" }), ""],
        [t("pnl_agente_cmt_datos_pie"), ""],
      ]),
    },
    {
      clave: "vigia",
      cuerpo: bullets([
        [t("pnl_agente_cmt_vigia_diaria"), t("pnl_agente_cmt_vigia_diaria_sub")],
        [t("pnl_agente_cmt_vigia_alertas"), t("pnl_agente_cmt_vigia_alertas_sub")],
        [t("pnl_agente_cmt_vigia_extendido"), t("pnl_agente_cmt_vigia_extendido_sub")],
        [t("pnl_agente_cmt_vigia_propios"), t("pnl_agente_cmt_vigia_propios_sub")],
      ]),
    },
    {
      clave: "agente",
      cuerpo: (
        <>
          {bullets([
            [t("pnl_agente_cmt_vueltas"), t("pnl_agente_cmt_hasta", { n: MAX_VUELTAS })],
            [t("pnl_agente_cmt_modelo"), "DeepSeek"],
          ])}
          <ul style={{ marginTop: "var(--s3)" }}>
            {HERRAMIENTAS.map(h => <li key={h}><span className="pa-codigo">{h}</span></li>)}
          </ul>
          <p className="pa-pie-line" style={{ marginTop: "var(--s3)" }}>{t("pnl_agente_cmt_agente_pie")}</p>
        </>
      ),
    },
    {
      clave: "limites",
      cuerpo: bullets([
        [t("pnl_agente_cmt_lim_posiciones"), t("pnl_agente_cmt_como_maximo", { v: LIMITES.posiciones })],
        [t("pnl_agente_cmt_lim_peso"), t("pnl_agente_cmt_como_maximo", { v: `${LIMITES.pesoCompra} %` })],
        [t("pnl_agente_cmt_lim_defensivo"), t("pnl_agente_cmt_como_maximo", { v: `${LIMITES.pesoDefensivo} %` })],
        [t("pnl_agente_cmt_lim_revision"), t("pnl_agente_cmt_lim_revision_sub", { peso: LIMITES.pesoRevision, caida: Math.abs(LIMITES.caidaPosicion) })],
        [t("pnl_agente_cmt_lim_resultados"), t("pnl_agente_cmt_lim_resultados_sub", { n: LIMITES.diasAntesDeEvento })],
        [t("pnl_agente_cmt_lim_apertura"), t("pnl_agente_cmt_lim_apertura_sub", { n: LIMITES.aperturaSobreCierre })],
        [t("pnl_agente_modo_defensivo"), t("pnl_agente_cmt_desde_maximo", { v: pct(LIMITES.caidaDefensiva) })],
        [t("pnl_agente_modo_pausa"), t("pnl_agente_cmt_desde_maximo", { v: pct(LIMITES.caidaPausa) })],
        [t("pnl_agente_cmt_presupuesto"), t("pnl_agente_cmt_al_mes", { v: LIMITES.presupuestoMes })],
      ]),
    },
    {
      clave: "revisor",
      cuerpo: bullets([
        [t("pnl_agente_ver_aprobada"), t("pnl_agente_cmt_aprobar_sub")],
        [t("pnl_agente_cmt_corregir"), t("pnl_agente_cmt_corregir_sub")],
        [t("pnl_agente_ver_rechazada"), t("pnl_agente_cmt_rechazar_sub")],
      ]),
    },
    {
      clave: "ordenes",
      cuerpo: bullets([
        [t("pnl_agente_cmt_precio"), t("pnl_agente_cmt_precio_sub", { n: LIMITES.aperturaSobreCierre })],
      ]),
    },
    {
      clave: "memoria",
      cuerpo: bullets([
        [t("pnl_agente_ag_lecciones_cab"), t("pnl_agente_cmt_lecciones_sub")],
        [t("pnl_agente_ag_fichas_cab"), t("pnl_agente_cmt_fichas_sub")],
        [t("pnl_agente_cmt_filosofia"), t("pnl_agente_cmt_filosofia_sub")],
      ]),
    },
  ];

  return (
    <>
      {items.map((it, i) => (
        <details key={it.clave} className="pa-despl" open={i === 0 || undefined}>
          <summary>
            <span>
              {t(`pnl_agente_cmt_${it.clave}`)}
              <small style={{ display: "block", fontWeight: 400, fontSize: 15, lineHeight: "20px", color: "var(--muted)" }}>
                {t(`pnl_agente_cmt_${it.clave}_sub`, { n: empresas ?? "…", vueltas: MAX_VUELTAS, herramientas: HERRAMIENTAS.length })}
              </small>
            </span>
            {CHEV}
          </summary>
          <div className="cuerpo">{it.cuerpo}</div>
        </details>
      ))}
    </>
  );
}

/** Sistema: el estado y la parada con motivo, el gasto contra sus topes, IBKR y cómo trabaja. */
export default function VistaControl() {
  const t = useTranslations();
  const locale = useLocale();
  const controlCarga = useCarga<Control>("/v1/control");
  const hoyCarga = useCarga<Hoy>("/v1/hoy");
  const agenteCarga = useCarga<AgenteVista>("/v1/agente");
  const [controlTrasPost, setControlTrasPost] = useState<Control | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [fallo, setFallo] = useState(false);
  const [pararAbierta, setPararAbierta] = useState(false);
  const [motivo, setMotivo] = useState("");
  const [manteniendo, setManteniendo] = useState(false);
  const temporizador = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [visibleIbkr, cambiarIbkr] = useCarteraEnHoy();
  const control = controlTrasPost ?? controlCarga.datos;

  if (controlCarga.estado === "cargando" || !control) {
    return controlCarga.estado === "error"
      ? <NoDisponible error={controlCarga.error} onReintentar={controlCarga.recargar} />
      : <Esqueleto filas={5} etiqueta={t("pnl_agente_cargando")} />;
  }

  const gasto = gastoDesde(hoyCarga.datos, agenteCarga.datos);

  const cambiar = async (parada: boolean, motivoTxt: string) => {
    setOcupado(true);
    setFallo(false);
    try {
      setControlTrasPost(await postAgente<Control>("/v1/control/parada", { parada, motivo: motivoTxt }));
      setPararAbierta(false);
      setMotivo("");
      return true;
    } catch (e) {
      if (!(e instanceof AgenteError)) throw e;
      setFallo(true);
      return false;
    } finally {
      setOcupado(false);
    }
  };

  const soltar = () => {
    if (temporizador.current) clearTimeout(temporizador.current);
    temporizador.current = null;
    setManteniendo(false);
  };
  const mantener = () => {
    if (ocupado) return;
    setManteniendo(true);
    temporizador.current = setTimeout(() => { soltar(); void cambiar(true, motivo.trim()); }, 900);
  };

  const modoTxt = t.has(`pnl_agente_ctl_modo_${control.modo}`) ? t(`pnl_agente_ctl_modo_${control.modo}`) : control.modo;
  const iaTxt = (control.ia_activa ? t("pnl_agente_ctl_ia_activa") : t("pnl_agente_ctl_ia_apagada")).toLocaleLowerCase(locale);

  const tipoDe = (tipo: string) => (t.has(`pnl_agente_ctl_tipo_${tipo}`) ? t(`pnl_agente_ctl_tipo_${tipo}`) : legible(tipo));

  return (
    <div className="pa-control">
      <div className="pa-dos">
        <div>
          <p className="pa-estado" style={{ marginTop: "var(--s4)" }}>
            <b>{control.parada ? t("pnl_agente_sis_parado") : t("pnl_agente_sis_en_marcha")}</b>
            {control.parada && control.motivo ? <> {control.motivo}</> : null}
            <span className="pa-pie-line">
              {t("pnl_agente_sis_modo_linea", { modo: modoTxt, ia: iaTxt })}
            </span>
            <span className="pa-pie-line">
              {t("pnl_agente_ctl_sombra")} · {t(control.sombra ? "pnl_agente_ctl_sombra_si" : "pnl_agente_ctl_sombra_no")}
            </span>
            {!control.ia_activa && <span className="pa-pie-line">{t("pnl_agente_hoy_ia_apagada_sub")}</span>}
            {control.actualizado_en && (
              <span className="pa-pie-line">{t("pnl_agente_ctl_cambio")} · {fecha(control.actualizado_en, locale)}</span>
            )}
          </p>
          {fallo && !pararAbierta && <p className="pa-pie-line" role="alert">{t("pnl_agente_ctl_fallo")}</p>}
          <div className="pa-btns" style={{ marginTop: "var(--s4)" }}>
            {control.parada ? (
              <button type="button" className="pa-btn" disabled={ocupado} onClick={() => void cambiar(false, "")}>
                {t("pnl_agente_sis_reanudar")}
              </button>
            ) : (
              <button type="button" className="pa-btn neu" disabled={ocupado} onClick={() => { setPararAbierta(true); setFallo(false); }}>
                {t("pnl_agente_sis_parar")}
              </button>
            )}
          </div>

          <div className="pa-h"><h2>{t("pnl_agente_sis_gasto_cab")}</h2></div>
          {gasto ? (
            <>
              <div className="pa-cifra2">{dinero(gasto.mes, locale)}</div>
              <p className="pa-pie-line">
                {gasto.topeDia !== null
                  ? t("pnl_agente_sis_gasto_pie", { mes: dinero(gasto.topeMes, locale), dia: dinero(gasto.topeDia, locale) })
                  : t("pnl_agente_sis_gasto_pie_sin_dia", { mes: dinero(gasto.topeMes, locale) })}
              </p>
              {gasto.hoy !== null && gasto.topeDia !== null && (
                <FilaGasto etiqueta={t("pnl_agente_sis_gasto_hoy")} gastado={gasto.hoy} tope={gasto.topeDia}
                  aria={t("pnl_agente_ctl_presupuesto_aria")} locale={locale} t={t} />
              )}
              <FilaGasto etiqueta={t("pnl_agente_sis_gasto_mes")} gastado={gasto.mes} tope={gasto.topeMes}
                aria={t("pnl_agente_ctl_presupuesto_aria")} locale={locale} t={t} />
              {gasto.porTipo.length > 0 && (
                <ul className="pa-filas" style={{ marginTop: "var(--s3)" }}>
                  {gasto.porTipo.map(g => (
                    <li key={g.tipo}>
                      <div className="pa-fila linea-arriba" style={{ minHeight: 52 }}>
                        <span className="c"><b>{tipoDe(g.tipo)}</b></span>
                        <span className="d">{dinero(g.usd, locale)}</span>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </>
          ) : <p className="pa-pie-line">{t("pnl_agente_sis_sin_gasto")}</p>}

          {visibleIbkr !== null && (
            <ul className="pa-filas" style={{ marginTop: "var(--s5)" }}>
              <li>
                <div className="pa-fila linea-arriba">
                  <span className="c">
                    <b>{t("pnl_agente_ctl_ibkr")}</b>
                    <small>{t("pnl_agente_ctl_ibkr_sub")}</small>
                  </span>
                  <button type="button" role="switch" className="pa-sw" aria-checked={visibleIbkr}
                    aria-label={t("pnl_agente_ctl_ibkr")} onClick={() => cambiarIbkr(!visibleIbkr)} />
                </div>
              </li>
            </ul>
          )}
        </div>
        <div>
          <div className="pa-h"><h2>{t("pnl_agente_cmt_titulo")}</h2></div>
          <ComoTrabaja empresas={agenteCarga.datos?.seguimiento.length} locale={locale} t={t} />
        </div>
      </div>

      <Hoja abierta={pararAbierta} titulo={t("pnl_agente_sis_parar")} accion={t("admin_pnl_listo")} onCerrar={() => { soltar(); setPararAbierta(false); }}>
        <div className="pa-hoja pa-vista">
          <textarea className="pa-escribe" value={motivo} onChange={e => setMotivo(e.target.value)}
            placeholder={t("pnl_agente_sis_parar_motivo_ph")} aria-label={t("pnl_agente_ctl_parar_etiqueta")} autoFocus />
          {fallo && <p className="pa-pie-line" role="alert">{t("pnl_agente_ctl_fallo")}</p>}
          <button type="button" className={`pa-btn pa-manten${manteniendo ? " va" : ""}`}
            disabled={ocupado}
            onPointerDown={e => { e.preventDefault(); mantener(); }}
            onPointerUp={soltar} onPointerLeave={soltar} onPointerCancel={soltar}
            onKeyDown={e => { if ((e.key === "Enter" || e.key === " ") && !e.repeat) { e.preventDefault(); void cambiar(true, motivo.trim()); } }}>
            <span>{t("pnl_agente_sis_manten")}</span>
          </button>
        </div>
      </Hoja>
    </div>
  );
}
