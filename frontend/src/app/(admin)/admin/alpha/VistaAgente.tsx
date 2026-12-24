"use client";

import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";
import { useMemo, useState } from "react";
import { useConfirmar } from "@/components/Confirmar";
import { porcentajeConSigno } from "../_marco/formato";
import { Esqueleto, Hoja, Segmentado } from "../_panel/ui";
import { AgenteError, postAgente } from "./api";
import { NoDisponible, TextoAgente } from "./Comun";
import Fuentes from "./Fuentes";
import { aNumero, dinero, fecha, horaNY } from "./formato";
import { textoCicloPendiente, textoSinNovedad } from "./Dia";
import { cifrasSeguimiento } from "./Seguimiento";
import type { AgendaVista, AgenteVista, Control, Hoy, Seguimiento as DatosSeguimiento } from "./tipos";
import { useCarga } from "./useCarga";

type Traducir = ReturnType<typeof useTranslations>;
type SubMente = "agenda" | "despertares" | "filosofia" | "fuentes";

// Los motivos que pone el código se traducen; los que escriba el agente se muestran tal cual.
const MOTIVOS = new Set(["nacimiento", "renacimiento"]);
const motivoLegible = (motivo: string, t: Traducir) => (MOTIVOS.has(motivo) ? t(`pnl_agente_pb_motivo_${motivo}`) : motivo);

const barrasDe = (prioridad: number) => (prioridad <= 2 ? 3 : prioridad === 3 ? 2 : 1);

function AgendaPane({ t, locale }: { t: Traducir; locale: string }) {
  const carga = useCarga<AgendaVista>("/v1/agenda");
  if (carga.estado === "cargando") return <Esqueleto filas={4} etiqueta={t("pnl_agente_cargando")} />;
  if (carga.estado === "error" || !carga.datos) return <NoDisponible error={carga.error} onReintentar={carga.recargar} />;
  const abiertas = carga.datos.abiertas ?? [];
  const cerradas = carga.datos.cerradas ?? [];
  const ahora = abiertas[0];
  const despues = abiertas.slice(1);
  const estadoDe = (estado: string) =>
    t.has(`pnl_agente_mente_estado_${estado}`) ? t(`pnl_agente_mente_estado_${estado}`) : estado;

  return (
    <div className="pa-dos">
      <div>
        {ahora ? (
          <>
            <p className="pa-pregunta" style={{ marginTop: "var(--s4)" }}>{ahora.pregunta}</p>
            {ahora.ticker && <p className="pa-pie-line">{ahora.ticker}</p>}
            <div className="pa-prosa" style={{ marginTop: "var(--s3)" }}>
              {ahora.motivo && <p>{ahora.motivo}</p>}
              {ahora.criterio_cierre && <p>{ahora.criterio_cierre}</p>}
            </div>
          </>
        ) : (
          <>
            <p className="pa-pie-line" style={{ marginTop: "var(--s4)" }}>{t("pnl_agente_mente_sin_agenda")}</p>
            <p className="pa-pie-line">{t("pnl_agente_mente_sin_agenda_texto")}</p>
          </>
        )}
        {despues.length > 0 && (
          <>
            <div className="pa-h"><h2>{t("pnl_agente_mente_despues")}</h2></div>
            <ul className="pa-filas">
              {despues.map(p => {
                const barras = barrasDe(p.prioridad);
                return (
                  <li key={p.id}>
                    <div className="pa-fila linea-arriba" style={{ alignItems: "flex-start" }}>
                      <span className="pa-prio" role="img" aria-label={t("pnl_agente_mente_prioridad_aria", { n: barras })}>
                        {[1, 2, 3].map(k => <i key={k} className={k <= barras ? "on" : ""} style={{ height: k * 4 + 2 }} />)}
                      </span>
                      <span className="c">
                        <b>{p.pregunta}</b>
                        <small>{[p.ticker, p.criterio_cierre].filter(Boolean).join(". ")}</small>
                      </span>
                    </div>
                  </li>
                );
              })}
            </ul>
          </>
        )}
      </div>
      <div>
        <div className="pa-h"><h2>{t("pnl_agente_mente_resueltas")}</h2></div>
        {cerradas.length ? (
          <ul className="pa-filas">
            {cerradas.map(p => (
              <li key={p.id}>
                <div className="pa-fila linea-arriba" style={{ alignItems: "flex-start" }}>
                  {p.cerrada && <span className="pa-fecha">{fecha(p.cerrada, locale)}</span>}
                  <span className="c">
                    <b>{p.pregunta}</b>
                    <small>{[p.ticker ? `${p.ticker}` : "", estadoDe(p.estado), p.respuesta ?? p.motivo_descarte ?? ""].filter(Boolean).join(" · ")}</small>
                  </span>
                </div>
              </li>
            ))}
          </ul>
        ) : <p className="pa-pie-line">{t("pnl_agente_mente_sin_resueltas")}</p>}
      </div>
    </div>
  );
}

interface NivelPlano { ticker: string; precio: number; motivo: string }

function DespertaresPane({ t, locale }: { t: Traducir; locale: string }) {
  const hoy = useCarga<Hoy>("/v1/hoy");
  const agente = useCarga<AgenteVista>("/v1/agente");
  const seg = useCarga<DatosSeguimiento>("/v1/seguimiento");

  const precios = useMemo(() => {
    const mapa = new Map<string, number>();
    if (seg.datos) cifrasSeguimiento(seg.datos).forEach(c => { if (c.precio !== null) mapa.set(c.ticker, c.precio); });
    if (hoy.datos && !("error" in hoy.datos.cartera)) hoy.datos.cartera.posiciones.forEach(p => mapa.set(p.ticker, aNumero(p.precio)));
    return mapa;
  }, [seg.datos, hoy.datos]);

  const niveles: NivelPlano[] = useMemo(() => (agente.datos?.seguimiento ?? []).flatMap(s =>
    (Array.isArray(s.niveles) ? s.niveles : []).flatMap(n => {
      if (!n || typeof n !== "object") return [];
      const o = n as Record<string, unknown>;
      const precio = Number(o.precio ?? o.price);
      const motivo = typeof o.motivo === "string" ? o.motivo : "";
      return Number.isFinite(precio) && precio > 0 ? [{ ticker: s.ticker, precio, motivo }] : [];
    })), [agente.datos]);
  const nivelesOrdenados = [...niveles].sort((a, b) => {
    const da = precios.get(a.ticker), db = precios.get(b.ticker);
    const xa = da ? Math.abs(a.precio / da - 1) : Infinity;
    const xb = db ? Math.abs(b.precio / db - 1) : Infinity;
    return xa - xb;
  });

  const despertares = [...(hoy.datos?.despertares ?? [])].sort((a, b) => Date.parse(a.hora) - Date.parse(b.hora));
  const evDesp = (hoy.datos?.eventos ?? []).find(e => e.tipo === "ciclo_pendiente" || e.tipo === "sin_novedad");
  const tareaDe = (tarea: string) => (t.has(`pnl_agente_tarea_${tarea}`) ? t(`pnl_agente_tarea_${tarea}`) : tarea);

  if (hoy.estado === "cargando" || agente.estado === "cargando") return <Esqueleto filas={4} etiqueta={t("pnl_agente_cargando")} />;

  return (
    <div className="pa-dos">
      <div>
        <div className="pa-h"><h2>{t("pnl_agente_mente_por_fecha")}</h2></div>
        {despertares.length ? (
          <ul className="pa-filas">
            {despertares.map((d, i) => (
              <li key={`${d.hora}-${i}`}>
                <div className="pa-fila linea-arriba" style={{ alignItems: "flex-start" }}>
                  <span className="pa-fecha">{fecha(d.fecha, locale)}</span>
                  <span className="c" style={{ fontSize: 17, lineHeight: "24px", color: "var(--ink2)" }}>
                    {tareaDe(d.tarea)}, {horaNY(d.hora, locale)} NY
                  </span>
                </div>
              </li>
            ))}
          </ul>
        ) : <p className="pa-pie-line">{t("pnl_agente_mente_sin_despertares")}</p>}
        <p className="pa-pie-line" style={{ marginTop: "var(--s2)" }}>{t("pnl_agente_mente_despertares_pie")}</p>
        {evDesp && (
          <>
            <div className="pa-h"><h2>{t("pnl_agente_desp_hoy")}</h2></div>
            <ul className="pa-filas">
              <li>
                <div className="pa-fila linea-arriba" style={{ alignItems: "flex-start" }}>
                  <span className="pa-fecha">{fecha(evDesp.ocurrido.slice(0, 10), locale)}</span>
                  <span className="c" style={{ fontSize: 17, lineHeight: "24px", color: "var(--ink2)" }}>
                    {evDesp.tipo === "sin_novedad" ? textoSinNovedad(evDesp.datos, t, locale) : textoCicloPendiente(evDesp.datos, t, locale)}
                  </span>
                </div>
              </li>
            </ul>
          </>
        )}
      </div>
      <div>
        <div className="pa-h"><h2>{t("pnl_agente_mente_por_precio")}</h2><span className="pa-pie-line" style={{ marginTop: 0 }}>{t("pnl_agente_mente_lo_que_falta")}</span></div>
        {nivelesOrdenados.length ? (
          <ul className="pa-filas">
            {nivelesOrdenados.map((n, i) => {
              const px = precios.get(n.ticker);
              return (
                <li key={`${n.ticker}-${n.precio}-${i}`}>
                  <div className="pa-fila linea-arriba">
                    <span className="c"><b>{n.ticker}<i>{dinero(n.precio, locale)}</i></b>{n.motivo && <small>{n.motivo}</small>}</span>
                    <span className="d">{px ? porcentajeConSigno((n.precio / px - 1) * 100, locale, 1) : ""}</span>
                  </div>
                </li>
              );
            })}
          </ul>
        ) : <p className="pa-pie-line">{t("pnl_agente_mente_sin_niveles")}</p>}
      </div>
    </div>
  );
}

function FilosofiaPane({ a, locale, t }: { a: AgenteVista; locale: string; t: Traducir }) {
  const { confirmar, dialogo } = useConfirmar();
  const controlCarga = useCarga<Control>("/v1/control");
  const [controlTrasPost, setControlTrasPost] = useState<Control | null>(null);
  const control = controlTrasPost ?? controlCarga.datos;
  const [versionesAbierta, setVersionesAbierta] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const [fallo, setFallo] = useState(false);

  const revertir = async () => {
    const ok = await confirmar({
      titulo: t("pnl_agente_ctl_revertir_titulo"), texto: t("pnl_agente_ctl_revertir_texto"), aceptar: t("pnl_agente_ctl_revertir_aceptar"),
    });
    if (!ok) return;
    setOcupado(true); setFallo(false);
    try {
      setControlTrasPost(await postAgente<Control>("/v1/control/filosofia/revertir", {}));
    } catch (e) {
      if (!(e instanceof AgenteError)) throw e;
      setFallo(true);
    } finally { setOcupado(false); }
  };

  const contenido = a.filosofia?.contenido ?? "";

  return (
    <>
      <div className="pa-dos">
        <div>
          <div className="pa-h">
            <h2>{t("pnl_agente_mente_sus_reglas")}</h2>
            {a.filosofia && (
              <button type="button" className="pa-link" onClick={() => setVersionesAbierta(true)}>
                {t("pnl_agente_ag_version", { version: a.filosofia.version })}
              </button>
            )}
          </div>
          {a.filosofia ? (
            <div className="pa-prosa"><TextoAgente texto={contenido} /></div>
          ) : (
            <>
              <p className="pa-pie-line">{t("pnl_agente_ag_filosofia_vacio")}</p>
              <p className="pa-pie-line">{t("pnl_agente_ag_filosofia_vacio_texto")}</p>
            </>
          )}
        </div>
        <div>
          <div className="pa-h"><h2>{t("pnl_agente_mente_aprendido")}</h2></div>
          {a.lecciones.length ? a.lecciones.map(l => (
            <div key={l.id} style={{ marginBottom: "var(--s5)" }}>
              <blockquote className="pa-cita">{l.texto}</blockquote>
              <p className="pa-pie-line" style={{ marginTop: "var(--s2)" }}>{fecha(l.creado, locale)}</p>
            </div>
          )) : <p className="pa-pie-line">{t("pnl_agente_ag_lecciones_vacio")}</p>}
          <div className="pa-h"><h2>{t("pnl_agente_ag_fichas_cab")}</h2></div>
          {a.fichas.length ? (
            <ul className="pa-filas">
              {a.fichas.map(f => (
                <li key={f.ticker}>
                  <Link className="pa-fila linea-arriba" href={`/admin/alpha/fichas/${encodeURIComponent(f.ticker)}`}>
                    <span className="c">
                      <b>{f.ticker}<i>{t("pnl_agente_ag_ficha_sub", { certeza: t(`pnl_agente_certeza_${f.certeza}`), version: f.version })}</i></b>
                    </span>
                    <span className="d mut" style={{ fontSize: 15 }}>{fecha(f.actualizada, locale)}</span>
                  </Link>
                </li>
              ))}
            </ul>
          ) : <p className="pa-pie-line">{t("pnl_agente_ag_fichas_vacio")}</p>}
        </div>
      </div>
      <Hoja abierta={versionesAbierta} titulo={t("pnl_agente_ag_versiones")} accion={t("admin_pnl_listo")} onCerrar={() => setVersionesAbierta(false)}>
        <div className="pa-hoja pa-vista">
          {control?.mejora && (
            <ul className="pa-filas" style={{ marginBottom: "var(--s4)" }}>
              <li>
                <div className="pa-fila">
                  <span className="c">
                    <b>{t(control.mejora.estado === "en_sombra" ? "pnl_agente_ctl_mejora_sombra" : "pnl_agente_ctl_mejora_propuesta")}</b>
                    <small>{control.mejora.hipotesis}</small>
                  </span>
                  {control.mejora.estado === "en_sombra" && control.mejora.sombra_hasta && (
                    <span className="d">{t("pnl_agente_ctl_mejora_hasta", { fecha: fecha(control.mejora.sombra_hasta, locale) })}</span>
                  )}
                </div>
              </li>
            </ul>
          )}
          <ul className="pa-filas">
            {a.versiones.map(v => (
              <li key={v.version}>
                <div className="pa-fila linea-arriba">
                  <span className="c">
                    <b>{t("pnl_agente_ag_version", { version: v.version })}<i>{t.has(`pnl_agente_pb_${v.estado}`) ? t(`pnl_agente_pb_${v.estado}`) : v.estado}</i></b>
                    {v.motivo && <small>{motivoLegible(v.motivo, t)}</small>}
                  </span>
                  {v.adoptada_en && <span className="d">{fecha(v.adoptada_en, locale)}</span>}
                </div>
              </li>
            ))}
          </ul>
          {control?.revertible ? (
            <>
              <p className="pa-pie-line" style={{ marginTop: "var(--s3)" }}>{t("pnl_agente_ctl_revertir_pie")}</p>
              <div className="pa-btns">
                <button type="button" className="pa-btn neu" disabled={ocupado} onClick={revertir}>{t("pnl_agente_ctl_revertir")}</button>
              </div>
              {fallo && <p className="pa-pie-line" role="alert">{t("pnl_agente_ctl_fallo")}</p>}
            </>
          ) : (
            <>
              <div className="pa-btns"><button type="button" className="pa-btn neu" disabled>{t("pnl_agente_ctl_revertir")}</button></div>
              <p className="pa-pie-line" style={{ marginTop: "var(--s3)", textAlign: "center" }}>{t("pnl_agente_mente_sin_otra_version")}</p>
            </>
          )}
        </div>
      </Hoja>
      {dialogo}
    </>
  );
}

/** Mente: su agenda, sus despertares, su filosofía con versiones y las fuentes que ha leído. */
export default function VistaAgente() {
  const t = useTranslations();
  const locale = useLocale();
  const [sub, setSub] = useState<SubMente>("agenda");
  const agente = useCarga<AgenteVista>("/v1/agente");

  return (
    <div className="pa-mente">
      <div className="pa-sub">
        <Segmentado etiquetaGrupo={t("pnl_agente_nav_mente")} valor={sub} onChange={setSub}
          opciones={[
            { valor: "agenda", etiqueta: t("pnl_agente_mente_tab_agenda") },
            { valor: "despertares", etiqueta: t("pnl_agente_mente_tab_despertares") },
            { valor: "filosofia", etiqueta: t("pnl_agente_mente_tab_filosofia") },
            { valor: "fuentes", etiqueta: t("pnl_agente_mente_tab_fuentes") },
          ]} />
      </div>
      {sub === "agenda" && <AgendaPane t={t} locale={locale} />}
      {sub === "despertares" && <DespertaresPane t={t} locale={locale} />}
      {sub === "fuentes" && <Fuentes />}
      {sub === "filosofia" && (
        agente.estado === "cargando" ? <Esqueleto filas={4} etiqueta={t("pnl_agente_cargando")} />
          : agente.estado === "error" || !agente.datos ? <NoDisponible error={agente.error} onReintentar={agente.recargar} />
          : <FilosofiaPane a={agente.datos} locale={locale} t={t} />
      )}
    </div>
  );
}
