"use client";

import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";
import { useEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from "react";
import { useMedia } from "@/lib/navegador";

import { dolares } from "../_marco/formato";
import { Celda, Esqueleto, Grupo, Hoja, Segmentado, Vacio } from "../_panel/ui";
import { MAX_VUELTAS } from "./catalogo";
import { NoDisponible, Pagina } from "./Comun";
import { descargar } from "./Compartir";
import { ICONO_COMPARTIR } from "./Flujo";
import { fecha, horasNYyES } from "./formato";
import {
  ALTO_MARCO, ANCHO_MARCO, dibujarMarco, geometria, paleta, pintar, sesionDe,
  type Sesion, type Textos,
} from "./lienzo";
import { diaCorto, enFrase, horaSegNY, lista, subRevision, tituloDecision } from "./textos";
import type { CicloActual, DecisionDetalle, Hoy, ListaDecisiones, LlamadaModelo } from "./tipos";
import { useCarga } from "./useCarga";

// Mientras piensa, cada llamada aparece al guardarse: se mira a menudo.
const REFRESCO_DIRECTO_MS = 4_000;
const VELOCIDADES = [1, 2, 4] as const;
const FPS_VIDEO = 30;

const PLAY = <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 5.5v13a1 1 0 0 0 1.5.9l10-6.5a1 1 0 0 0 0-1.7l-10-6.5A1 1 0 0 0 8 5.5Z" /></svg>;
const PAUSA = <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="6.5" y="5" width="4" height="14" rx="1.2" /><rect x="13.5" y="5" width="4" height="14" rx="1.2" /></svg>;
const ICO_CERRAR = <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true"><path d="m6.5 6.5 11 11M17.5 6.5l-11 11" /></svg>;
const ICO_LISTA = <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true"><path d="M9 7h10.5M9 12h10.5M9 17h10.5" /><path d="M4.8 7h.01M4.8 12h.01M4.8 17h.01" strokeWidth="2.6" /></svg>;

// Reloj del navegador para medir la grabación (fuera del componente: no se lee durante el render).
const relojMs = () => performance.now();
const suave = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));
const textoDePaso = (p: Sesion["P"][number]) => ("texto" in p ? p.texto : "");

/** Los textos del grafo en el idioma de quien mira. */
function useTextos(): Textos {
  const t = useTranslations();
  const locale = useLocale();
  return useMemo(() => {
    const num = (v: number, dec: number) => new Intl.NumberFormat(locale, { minimumFractionDigits: dec, maximumFractionDigits: dec }).format(v);
    return {
      familia: c => t(`pnl_agente_vivo_fam_${c}`),
      herramienta: n => (t.has(`pnl_agente_vivo_h_${n}`) ? t(`pnl_agente_vivo_h_${n}`) : n),
      despertarQue: t("pnl_agente_vivo_q_despierta"),
      ctxFilosofia: n => t("pnl_agente_vivo_ctx_filosofia", { n }),
      ctxLecciones: n => t("pnl_agente_vivo_ctx_lecciones", { n }),
      ctxFichas: n => t("pnl_agente_vivo_ctx_fichas", { n }),
      capitalizar: s => s.charAt(0).toLocaleUpperCase(locale) + s.slice(1),
      piensaQue: t("pnl_agente_vivo_q_piensa"),
      fraseCriba: n => t("pnl_agente_vivo_f_criba", { n }),
      frasePrecios: n => t("pnl_agente_vivo_f_precios", { n }),
      fraseFichas: n => t("pnl_agente_vivo_f_fichas", { n }),
      fraseNoticias: tk => t("pnl_agente_vivo_f_noticias", { ticker: tk }),
      fraseSeguimiento: t("pnl_agente_vivo_f_seguimiento"),
      fraseNiveles: l => t("pnl_agente_vivo_f_niveles", { lista: l }),
      rechaza: n => t("pnl_agente_vivo_q_rechaza", { n }),
      tesisQue: n => t("pnl_agente_vivo_q_tesis", { n }),
      tesisHasta: (tk, precio) => t("pnl_agente_vivo_t_hasta", { ticker: tk, precio }),
      puertaLimites: n => t("pnl_agente_vivo_s_limites", { n }),
      revisorQue: v => t("pnl_agente_vivo_t_revisor", { v: v.toLocaleLowerCase(locale) }),
      directo: t("pnl_agente_vivo_directo").toLocaleLowerCase(locale),
      sinRevisor: t("pnl_agente_dec_sin_revisor"),
      sinRevisorTexto: t("pnl_agente_diario_sin_revisor_texto"),
      ordenesQue: t("pnl_agente_vivo_t_ordenes"),
      sinOrdenesQue: t("pnl_agente_vivo_q_sin_ordenes"),
      diarioQue: t("pnl_agente_vivo_q_diario"),
      diarioTexto: id => t("pnl_agente_vivo_q_decision", { id }),
      pipe: [t("pnl_agente_vivo_pipe_limites"), t("pnl_agente_cmt_revisor"), t("pnl_agente_cmt_ordenes"), t("pnl_agente_vivo_diario")],
      lista: xs => lista(xs, locale, t),
      veredicto: v => (v ? (t.has(`pnl_agente_ver_${v}`) ? t(`pnl_agente_ver_${v}`) : v) : t("pnl_agente_dec_sin_revisor")),
      dinero: (v, dec = 2) => dolares(v, locale, dec),
      numero: (v, dec) => num(v, dec),
      coste: v => dolares(v, locale, v < 0.01 ? 4 : 3),
      seg: m => `${num(m / 1000, 1)} s`,
      hora: m => horaSegNY(m, locale),
      fecha: ymd => fecha(ymd, locale),
    };
  }, [t, locale]);
}

interface Reproductor { i: number; q: number; on: boolean; vel: number; vivo: boolean; giro: number; vg: number; arr: boolean; espera: number; ultimo: number; firma: string }

/** La onda de la repetición: una barra por paso, más ancha cuanto más dura y alta cuanto más
 *  escribió en esa vuelta, del color de la familia de su última petición. Se toca y se arrastra. */
function Onda({ ses, i, etiqueta, cursorRef, onInicio, onBusca, onFin }: {
  ses: Sesion; i: number; etiqueta: string; cursorRef: RefObject<HTMLElement | null>;
  onInicio: () => void; onBusca: (i: number, q: number) => void; onFin: () => void;
}) {
  const caja = useRef<HTMLDivElement>(null);
  const apretado = useRef(false);
  const P = ses.P, n = P.length;
  const mx = P.reduce((m, p) => (p.tipo === "piensa" && p.ct != null ? Math.max(m, p.ct) : m), 0);
  const alto = (p: Sesion["P"][number]) =>
    p.tipo === "piensa" ? (p.ct != null && mx > 0 ? 20 + (80 * p.ct) / mx : 36) : p.tipo === "pide" ? 16 : 10;
  const color = (p: Sesion["P"][number]) =>
    p.tipo === "pide" ? (p.mal > 0 ? "var(--bad)" : `var(--av-${p.hs[p.hs.length - 1]?.fam ?? "mercado"})`)
      : p.tipo === "piensa" ? "var(--accent)" : "var(--muted)";

  const buscar = (clientX: number) => {
    const hijos = caja.current?.children;
    if (!hijos) return;
    for (let k = 0; k < hijos.length - 1; k++) {
      const el = hijos[k] as HTMLElement;
      if (clientX - (caja.current!.getBoundingClientRect().left) <= el.offsetLeft + el.offsetWidth + 2 || k === hijos.length - 2) {
        onBusca(k, (clientX - caja.current!.getBoundingClientRect().left - el.offsetLeft) / Math.max(1, el.offsetWidth));
        break;
      }
    }
  };

  return (
    <div ref={caja} className="pa-onda" role="slider" tabIndex={0} aria-label={etiqueta}
      aria-valuemin={1} aria-valuemax={n} aria-valuenow={Math.min(n, i + 1)} aria-valuetext={String(Math.min(n, i + 1))}
      onPointerDown={e => { apretado.current = true; onInicio(); e.currentTarget.setPointerCapture?.(e.pointerId); buscar(e.clientX); }}
      onPointerMove={e => { if (apretado.current) buscar(e.clientX); }}
      onPointerUp={() => { apretado.current = false; onFin(); }} onPointerCancel={() => { apretado.current = false; onFin(); }}
      onKeyDown={e => {
        if (e.key === "ArrowRight") { onBusca(Math.min(n - 1, i + 1), 0); e.preventDefault(); }
        else if (e.key === "ArrowLeft") { onBusca(Math.max(0, i - 1), 0); e.preventDefault(); }
      }}>
      {P.map((p, k) => (
        <i key={k} className={k < i ? "ya" : ""} style={{ flex: `${p.dur} 1 0%`, height: `${alto(p)}%`, background: color(p) }} />
      ))}
      <u ref={cursorRef} />
    </div>
  );
}

interface PasoVista { i: number; q: number; on: boolean; vel: number; vivo: boolean }

function inicialDe(ses: Sesion, directo: boolean, reducido: boolean): Reproductor {
  const ultimoPiensa = ses.P.reduce((acc, p, k) => (p.tipo === "piensa" ? k : acc), 0);
  const base = { giro: 0, vg: 0, arr: false, espera: 0, ultimo: 0, firma: "" };
  return directo
    ? { ...base, i: ultimoPiensa, q: reducido ? 1 : .15, on: true, vel: 1, vivo: true }
    : reducido
      ? { ...base, i: ses.P.length - 1, q: 1, on: false, vel: 1, vivo: false }
      : { ...base, i: 0, q: 0, on: true, vel: 1, vivo: false };
}

function Lienzo({ ses, directo, alCerrar, modo, onModo, causa, dormido }: {
  ses: Sesion; directo: boolean; alCerrar?: () => void;
  modo: "rep" | "vivo"; onModo: (m: "rep" | "vivo") => void; causa: string; dormido: boolean;
}) {
  const t = useTranslations();
  const locale = useLocale();
  const T = useTextos();
  const reducido = useMedia("(prefers-reduced-motion: reduce)");
  const escritorio = useMedia("(min-width: 1024px)");
  const cv = useRef<HTMLCanvasElement>(null);
  const escena = useRef<HTMLDivElement>(null);
  const piensaRef = useRef<HTMLDivElement>(null);
  const cursorU = useRef<HTMLElement | null>(null);
  const cerrarRef = useRef<HTMLButtonElement>(null);
  const quieto = useRef(reducido);
  const seguia = useRef(false);
  const pxArrastre = useRef(0);
  const oscuro = useRef(typeof window !== "undefined" ? window.matchMedia("(prefers-color-scheme: dark)") : null);
  const sesRef = useRef(ses);
  useEffect(() => { sesRef.current = ses; }, [ses]);
  const dormidoRef = useRef(dormido);
  useEffect(() => { dormidoRef.current = dormido; }, [dormido]);

  const inicial = inicialDe(ses, directo, reducido);
  const rp = useRef(inicial);
  const [paso, setPaso] = useState<PasoVista>(() => ({ i: inicial.i, q: inicial.q, on: inicial.on, vel: inicial.vel, vivo: inicial.vivo }));
  const sincronizar = () => {
    const r = rp.current!;
    setPaso(prev => {
      const sig = { i: r.i, q: r.q, on: r.on, vel: r.vel, vivo: r.vivo };
      return prev.i === sig.i && prev.on === sig.on && prev.vel === sig.vel && prev.vivo === sig.vivo && Math.abs(prev.q - sig.q) < .02 ? prev : sig;
    });
  };
  const finDeSesion = () => { const r = rp.current!, P = sesRef.current.P; return r.i === P.length - 1 && r.q >= 1; };
  const irA = (k: number, q: number) => {
    const r = rp.current!, P = sesRef.current.P;
    r.i = Math.max(0, Math.min(P.length - 1, k)); r.q = quieto.current ? 1 : Math.max(0, Math.min(1, q)); r.espera = 0;
  };

  useEffect(() => { quieto.current = reducido; if (reducido) rp.current!.on = false; }, [reducido]);
  useEffect(() => { if (alCerrar) cerrarRef.current?.focus(); }, [alCerrar]);

  // Un solo bucle de dibujo, como en la maqueta: avanza, gira el núcleo si se arrastra y
  // solo repinta (y sincroniza los textos) cuando el cuadro cambia.
  useEffect(() => {
    let id = 0;
    const cuadro = (ahora: number) => {
      id = requestAnimationFrame(cuadro);
      const r = rp.current!, S = sesRef.current, P = S.P, canvas = cv.current;
      if (!P.length || !canvas) return;
      const dt = Math.min(.1, (ahora - (r.ultimo || ahora)) / 1000); r.ultimo = ahora;
      r.i = Math.min(r.i, P.length - 1);
      const termina = () => { r.on = false; if (r.vivo) r.vivo = false; };
      if (r.on || r.vivo) {
        if (quieto.current) {
          r.espera += dt; r.q = 1;
          if (r.espera > 2.2 / r.vel) { r.espera = 0; if (r.i < P.length - 1) r.i++; else termina(); }
        } else {
          r.q += dt * (r.vivo ? 1 : r.vel) / P[r.i].dur;
          if (r.q >= 1) { if (r.i < P.length - 1) { r.i++; r.q = 0; } else { r.q = 1; termina(); } }
        }
      }
      if (!r.arr) { r.giro += r.vg * dt; r.vg *= Math.pow(.12, dt); }
      const W = canvas.clientWidth, H = canvas.clientHeight, d = Math.min(2, window.devicePixelRatio || 1);
      if (!W || !H) return;
      if (canvas.width !== Math.round(W * d) || canvas.height !== Math.round(H * d)) {
        canvas.width = Math.round(W * d); canvas.height = Math.round(H * d); r.firma = "";
      }
      const dormidoAhora = dormidoRef.current || (!r.vivo && finDeSesion());
      const firma = [r.i, r.q.toFixed(4), r.giro.toFixed(3), W, H, r.vivo, r.on, dormidoAhora && !quieto.current ? Math.round(ahora / 60) : 0, document.documentElement.dataset.theme, oscuro.current?.matches].join();
      if (firma === r.firma) return;
      r.firma = firma;
      const x = canvas.getContext("2d");
      if (x) {
        x.setTransform(d, 0, 0, d, 0, 0);
        pintar(x, S, geometria(W, H, S), r.i, r.q, T, {
          pal: paleta(false, oscuro.current?.matches ?? false), vivo: r.vivo, quieto: quieto.current,
          dormido: dormidoAhora, reloj: ahora, giro: r.giro,
        });
      }
      canvas.setAttribute("aria-label", `${r.vivo ? t("pnl_agente_vivo_directo") : t("pnl_agente_vivo_repeticion")}: ${P[r.i].que}`);
      const u = cursorU.current, onda = u?.parentElement;
      if (u && onda) { const act = onda.children[r.i] as HTMLElement | undefined; if (act) u.style.left = `${act.offsetLeft + act.offsetWidth * r.q}px`; }
      sincronizar();
    };
    id = requestAnimationFrame(cuadro);
    return () => cancelAnimationFrame(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [T]);

  const alternar = () => {
    const r = rp.current!;
    if (!r.on && finDeSesion()) { r.vivo = false; irA(0, 0); r.on = true; }
    else r.on = !r.on;
    sincronizar();
  };
  const cambiarVel = () => {
    const r = rp.current!, k = VELOCIDADES.indexOf(r.vel as (typeof VELOCIDADES)[number]);
    r.vel = VELOCIDADES[(k + 1) % VELOCIDADES.length];
    sincronizar();
  };
  const alPaso = (k: number) => { irA(k, 0); rp.current!.on = !quieto.current; sincronizar(); };

  const i = Math.min(paso.i, ses.P.length - 1), p = ses.P[i], q = paso.q, vivo = paso.vivo;
  const fmt = (n: number) => new Intl.NumberFormat(locale, { maximumFractionDigits: 0, useGrouping: "always" }).format(n);
  const horaAhora = p.a + (p.b - p.a) * q;
  const queMal = p.tipo === "pide" && !!p.que2 && q > .48;
  const queJSX: ReactNode = p.tipo === "piensa"
    ? (p.fin && q > .8 && !vivo ? p.que : <>{T.piensaQue}{p.real != null && <> <span className="mut">{T.seg(p.real * 1000 * Math.min(1, q))}</span></>}</>)
    : queMal ? p.que2 : p.que;

  const tokAhora = p.tok0 != null && p.tok1 != null
    ? Math.round(p.tok0 + (p.tok1 - p.tok0) * (p.tipo === "pide" ? suave((q - .5) / .5) : vivo && p.tipo === "piensa" ? 0 : q)) : null;
  const costeAhora = ses.coste == null ? null : vivo && p.tipo === "piensa" && p.uno != null ? p.coste - p.uno : p.coste;
  const vueltaTxt = p.tipo === "piensa" || p.tipo === "pide"
    ? t("pnl_agente_vivo_r_vuelta", { n: p.v, de: MAX_VUELTAS })
    : t("pnl_agente_vivo_r_vueltas", { n: ses.vueltas });
  const cuB = tokAhora != null ? t("pnl_agente_vivo_tokens_mente", { n: fmt(tokAhora) }) : costeAhora != null ? T.coste(costeAhora) : vueltaTxt;
  const cuResto = [tokAhora != null && costeAhora != null ? T.coste(costeAhora) : "", !(tokAhora == null && costeAhora == null) ? vueltaTxt : ""].filter(Boolean).join(", ");

  // Su texto: en repetición se escribe mientras piensa; en directo llega entero al acabar la vuelta anterior.
  let kTexto = i; while (kTexto > 0 && !textoDePaso(ses.P[kTexto])) kTexto--;
  if (p.tipo === "puerta" && !p.texto) kTexto = i;
  if (vivo && p.tipo === "piensa") { kTexto = i - 1; while (kTexto > 0 && ses.P[kTexto].tipo !== "piensa") kTexto--; if (kTexto < 0) kTexto = 0; }
  const textoCompleto = textoDePaso(ses.P[kTexto]);
  let nTexto = textoCompleto.length;
  if (!reducido) {
    if (kTexto === i && p.tipo === "piensa" && !vivo) nTexto = Math.ceil(textoCompleto.length * Math.min(1, q * 1.02));
    if (vivo && p.tipo === "pide") nTexto = Math.ceil(textoCompleto.length * Math.min(1, q / .45));
  }
  const cola = textoCompleto.slice(0, nTexto);
  const clasePiensa = `pa-piensa${kTexto !== i && !(vivo && p.tipo === "pide" && q < .6) ? " antes" : ""}${nTexto < 160 ? " corto" : ""}`;
  const resalta = useMemo(() => (ses.emp.length ? new RegExp(`\\b(${ses.emp.map(tk => tk.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})\\b`, "g") : null), [ses.emp]);
  const colaNodos: ReactNode = resalta ? cola.split(resalta).map((trozo, k2) => (ses.emp.includes(trozo) ? <b key={k2}>{trozo}</b> : trozo)) : cola;
  useEffect(() => { const el = piensaRef.current; if (el && paso.on) el.scrollTop = el.scrollHeight; }, [cola, paso.on]);

  const registroJSX = (
    <ul className="pa-filas pa-reg">
      {ses.P.map((pp, k) => {
        if (vivo && k > i) return null;
        let sub = "", malTxt: string | null = null;
        if (pp.tipo === "piensa") {
          sub = [pp.real != null ? T.seg(pp.real * 1000) : "", pp.uno != null ? T.coste(pp.uno) : "",
            pp.ct != null && ses.tokens ? t("pnl_agente_vivo_r_escribe", { n: fmt(pp.ct) }) : ""].filter(Boolean).join(", ");
        } else if (pp.tipo === "pide") {
          if (pp.mal > 0) malTxt = pp.hs.find(h => h.mal)?.mal ?? "";
          else {
            const hayTok = pp.hs.some(h => h.tok != null);
            sub = pp.hs.map((h, k2) => `${k2 && pp.hs[k2 - 1].h === h.h ? "" : `${T.herramienta(h.h)} `}${h.tks.length === 1 ? `${h.tks[0]} ` : ""}${h.tok != null ? fmt(h.tok) : ""}`).join(", ")
              + (hayTok ? ` ${t("pnl_agente_vivo_tokens_palabra")}` : "");
          }
        } else if (pp.tipo === "despierta") sub = pp.tok1 != null ? t("pnl_agente_vivo_r_memoria", { n: fmt(pp.tok1) }) : "";
        const tituloPaso = pp.tipo === "piensa" ? (pp.fin ? pp.que : t("pnl_agente_vivo_r_piensa", { n: pp.v })) : pp.que;
        return (
          <li key={k}>
            <button type="button" className="pa-fila" aria-current={k === i ? "step" : undefined} onClick={() => alPaso(k)}>
              <span className="pa-fecha">{pp.b > pp.a ? T.hora(pp.a) : ""}</span>
              <span className="c">
                <b>{tituloPaso}</b>
                {malTxt != null ? <small className="pa-mal">{t("pnl_agente_vivo_r_rechazado", { motivo: malTxt })}</small>
                  : sub ? <small className="num">{sub}</small> : null}
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  );

  const [compartir, setCompartir] = useState<{ url: string } | null>(null);
  const [listaAbierta, setListaAbierta] = useState(false);
  const [video, setVideo] = useState<"" | "grabando" | "hecho" | "fallo">("");
  const [pct, setPct] = useState(0);
  const compartirAbierto = useRef(false);
  useEffect(() => { compartirAbierto.current = Boolean(compartir); }, [compartir]);

  const cuadroExport = (k: number, tt: number, reloj: number, destino?: HTMLCanvasElement) => {
    const c = destino ?? document.createElement("canvas");
    c.width = ANCHO_MARCO; c.height = ALTO_MARCO;
    const x = c.getContext("2d");
    if (x) dibujarMarco(x, sesRef.current, k, tt, reloj, rp.current!.vivo, T);
    return c;
  };
  const abrirCompartir = () => {
    setVideo("");
    rp.current!.on = false; sincronizar();
    setCompartir({ url: cuadroExport(rp.current!.i, rp.current!.q, relojMs()).toDataURL("image/png") });
  };
  const formato = typeof window !== "undefined" && "MediaRecorder" in window
    ? ["video/mp4;codecs=avc1.42E01E", "video/mp4", "video/webm;codecs=vp9", "video/webm"].find(f => MediaRecorder.isTypeSupported(f)) : undefined;
  const totalVideo = ses.P.reduce((a, x) => a + x.dur, 0) / 2 + .9;

  const grabar = async () => {
    if (!formato || video === "grabando") return;
    setVideo("grabando"); setPct(0);
    const S = sesRef.current;
    const lienzo = document.createElement("canvas");
    lienzo.width = ANCHO_MARCO; lienzo.height = ALTO_MARCO;
    lienzo.style.cssText = "position:fixed;left:-9999px;top:0;width:10px;pointer-events:none";
    document.body.append(lienzo);
    const rec = new MediaRecorder(lienzo.captureStream(FPS_VIDEO), { mimeType: formato, videoBitsPerSecond: 7e6 });
    const trozos: Blob[] = [];
    rec.ondataavailable = d => { if (d.data.size) trozos.push(d.data); };
    const fin = new Promise<void>(ok => { rec.onstop = () => ok(); });
    rec.start(500);
    const tot = S.P.reduce((a, x) => a + x.dur, 0) / 2, ini = relojMs();
    await new Promise<void>(listo => {
      let k = 0, tt = 0, antes = relojMs();
      const graba = () => {
        if (!compartirAbierto.current) { listo(); return; }
        const n = relojMs();
        tt += (n - antes) / 1000 * 2 / S.P[k].dur; antes = n;
        if (tt >= 1) {
          if (k < S.P.length - 1) { k++; tt = 0; }
          else { cuadroExport(k, 1, n, lienzo); setTimeout(() => listo(), 900); return; }
        }
        cuadroExport(k, Math.min(tt, 1), n, lienzo);
        setPct(Math.min(99, Math.round((n - ini) / 1000 / Math.max(.1, tot) * 100)));
        setTimeout(graba, 33);
      };
      graba();
    });
    rec.stop(); await fin; lienzo.remove();
    if (!trozos.length) { setVideo("fallo"); return; }
    descargar(URL.createObjectURL(new Blob(trozos, { type: formato.split(";")[0] })), `alpha-en-vivo.${formato.includes("mp4") ? "mp4" : "webm"}`);
    setVideo("hecho");
  };

  const alEscenaDown = (e: React.PointerEvent<HTMLDivElement>) => {
    const r = rp.current!; r.arr = true; pxArrastre.current = e.clientX; r.vg = 0;
    e.currentTarget.setPointerCapture?.(e.pointerId);
  };
  const alEscenaMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const r = rp.current!; if (!r.arr) return;
    const d = e.clientX - pxArrastre.current; pxArrastre.current = e.clientX;
    r.giro += d * .009; r.vg = quieto.current ? 0 : d * .5;
  };

  return (
    <div className={alCerrar ? "pa-vivo lleno" : "pa-vivo"}>
      <div className="pa-vcab">
        {alCerrar && (
          <button ref={cerrarRef} type="button" className="pa-ico" onClick={alCerrar} aria-label={t("common_cerrar")}>{ICO_CERRAR}</button>
        )}
        <Segmentado etiquetaGrupo={t("pnl_agente_envivo")} valor={modo} onChange={v => onModo(v as "rep" | "vivo")}
          opciones={[
            { valor: "rep", etiqueta: diaCorto(ses.fecha, locale) },
            { valor: "vivo", etiqueta: t("pnl_agente_vivo_directo") },
          ]} />
        <span className="fin">
          {!(alCerrar && escritorio) && (
            <button type="button" className="pa-ico" onClick={() => setListaAbierta(true)} aria-label={t("pnl_agente_vivo_lista")}>{ICO_LISTA}</button>
          )}
          <button type="button" className="pa-ico" onClick={abrirCompartir} aria-label={t("pnl_agente_vivo_compartir")}>{ICONO_COMPARTIR}</button>
        </span>
      </div>
      <div className="pa-vivo-centro">
        <div ref={escena} className="pa-escena" onPointerDown={alEscenaDown} onPointerMove={alEscenaMove}
          onPointerUp={() => { rp.current!.arr = false; }} onPointerCancel={() => { rp.current!.arr = false; }}>
          <canvas ref={cv} role="img" aria-label={t("pnl_agente_vivo_aria")} />
          <div className="pa-reloj"><b>{T.hora(horaAhora)}</b>{t("pnl_agente_vivo_nueva_york")}</div>
        </div>
        <p className="pa-causa">{causa}</p>
        <h3 className={`pa-que${queMal ? " mal" : ""}`} aria-live="polite">{queJSX}</h3>
        <div ref={piensaRef} className={clasePiensa} lang="en" tabIndex={0}>{colaNodos}</div>
        {!vivo && (
          <Onda ses={ses} i={i} etiqueta={t("pnl_agente_vivo_avance")} cursorRef={cursorU}
            onInicio={() => { seguia.current = rp.current!.on; rp.current!.on = false; }}
            onBusca={(k, qq) => { irA(k, qq); sincronizar(); }}
            onFin={() => { rp.current!.on = seguia.current && !finDeSesion(); sincronizar(); }} />
        )}
        <div className="pa-mandos">
          {!vivo && (
            <button type="button" className="play" onClick={alternar} aria-label={paso.on ? t("pnl_agente_vivo_pausar") : t("pnl_agente_vivo_reproducir")}>
              {paso.on ? PAUSA : PLAY}
            </button>
          )}
          <div className="cu">{cuB && <b>{cuB}</b>}{cuResto}</div>
          {!vivo && (
            <button type="button" className="vel" onClick={cambiarVel} aria-label={t("pnl_agente_vivo_vel_aria", { n: paso.vel })}>{`${paso.vel}×`}</button>
          )}
        </div>
      </div>
      <div className="pa-lateral">{registroJSX}</div>
      <Hoja abierta={listaAbierta} titulo={vivo ? t("pnl_agente_vivo_directo") : t("pnl_agente_vivo_r_sesion", { fecha: fecha(ses.fecha, locale) })}
        accion={t("admin_pnl_listo")} onCerrar={() => setListaAbierta(false)}>
        <div className="pa-hoja pa-vista">{registroJSX}</div>
      </Hoja>
      <Hoja abierta={Boolean(compartir)} titulo={t("pnl_agente_compartir")} accion={t("admin_pnl_listo")} onCerrar={() => setCompartir(null)}>
        {compartir && (
          <div className="pa-hoja pa-vista">
            {/* eslint-disable-next-line @next/next/no-img-element -- imagen pintada en el navegador (data:), no hay nada que optimizar */}
            <img className="pa-imagen" src={compartir.url} alt={t("pnl_agente_vivo_aria")} width={ANCHO_MARCO} height={ALTO_MARCO} />
            <div className="pa-compartir-acc">
              <Grupo pie={formato && !formato.includes("mp4") ? t("pnl_agente_vivo_webm") : t("pnl_agente_vivo_compartir_pie")}>
                <Celda titulo={t("pnl_agente_compartir_guardar")} subtitulo={t("pnl_agente_vivo_este_instante")} tono="accion"
                  onClick={() => descargar(compartir.url, "alpha-en-vivo.png")} />
                {formato && (
                  <Celda tono="accion" onClick={grabar} deshabilitada={video === "grabando"}
                    titulo={video === "grabando" ? t("pnl_agente_vivo_grabando") : t("pnl_agente_vivo_guardar_video")}
                    subtitulo={video === "grabando" ? `${pct} %` : video === "hecho" ? t("pnl_agente_vivo_guardado") : video === "fallo" ? t("pnl_agente_vivo_video_fallo")
                      : t("pnl_agente_vivo_video_sub", { s: Math.round(totalVideo), vel: t("pnl_agente_vivo_veces", { n: 2 }) })} />
                )}
              </Grupo>
            </div>
          </div>
        )}
      </Hoja>
    </div>
  );
}

/** El vivo sin cáscara: con `alCerrar` va a pantalla completa desde Ahora; sin él, en su página de siempre.
 *  Si el agente piensa ahora, el directo sondea /ciclo/actual; la repetición sale de /ciclo/ultimo y,
 *  si ese endpoint aún no responde, de la última decisión con su registro, como hasta ahora.
 *  La pregunta de la causa sale del primer mensaje guardado de la sesión, nunca de la agenda de hoy. */
export function ContenidoVivo({ decisionId, alCerrar }: { decisionId?: string; alCerrar?: () => void }) {
  const t = useTranslations();
  const locale = useLocale();
  const T = useTextos();
  const [modoSel, setModoSel] = useState<"rep" | "vivo" | null>(null);

  const ciclo = useCarga<CicloActual>(decisionId ? null : "/v1/ciclo/actual", REFRESCO_DIRECTO_MS);
  const enDirectoAhora = Boolean(ciclo.datos?.en_curso);
  const modo = modoSel ?? (enDirectoAhora ? "vivo" : "rep");
  const directo = !decisionId && modo === "vivo" && enDirectoAhora;
  const ultimo = useCarga<CicloActual>(!decisionId && modo === "rep" ? "/v1/ciclo/ultimo" : null);
  const necesitaRespaldo = !decisionId && modo === "rep" && (ultimo.estado === "error" || (ultimo.estado === "ok" && !(ultimo.datos?.items.length)));
  const ultimaDec = useCarga<ListaDecisiones>(necesitaRespaldo ? "/v1/decisiones?limite=1" : null);
  const id = decisionId ?? (modo === "rep"
    ? (ultimo.datos?.decision_id ?? (necesitaRespaldo ? (ciclo.datos?.decision_id ?? ultimaDec.datos?.items[0]?.id ?? null) : null))
    : null);
  const dec = useCarga<DecisionDetalle>(id ? `/v1/decisiones/${encodeURIComponent(String(id))}` : null);
  const ll = useCarga<{ items: LlamadaModelo[] }>(id && !(ultimo.datos?.items.length) ? `/v1/decisiones/${encodeURIComponent(String(id))}/llamadas` : null);
  const hoy = useCarga<Hoy>("/v1/hoy");

  const d = dec.datos;
  const tituloD = d ? tituloDecision((d.propuesta.operaciones ?? []).map(o => ({ ticker: o.ticker, lado: o.lado })), d.tipo, t, locale) : "";
  const ses = useMemo(() => {
    if (directo && ciclo.datos) return sesionDe(ciclo.datos.items, null, T, true);
    if (!decisionId && modo === "rep" && ultimo.datos?.items.length) return sesionDe(ultimo.datos.items, dec.datos, T, false, tituloD);
    if (dec.datos && ll.datos && ll.datos.items.length) return sesionDe(ll.datos.items, dec.datos, T, false, tituloD);
    return null;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [directo, ciclo.datos, dec.datos, ll.datos, ultimo.datos, modo, decisionId, T]);

  const despertar = hoy.datos?.despertares.find(x => x.tarea === "despertar");
  const meta = alCerrar ? "" : directo ? t("pnl_agente_vivo_meta_directo")
    : d ? (decisionId || !despertar ? t("pnl_agente_vivo_meta_dec", { titulo: enFrase(tituloD, locale), fecha: fecha(d.fecha_ny, locale) })
      : t("pnl_agente_vivo_meta", { hora: horasNYyES(despertar.hora, locale), titulo: enFrase(tituloD, locale), fecha: fecha(d.fecha_ny, locale) }))
    : "";
  const fallo = decisionId ? [dec, ll].find(c => c.estado === "error")
    : directo ? (ciclo.estado === "error" ? ciclo : undefined)
    : ultimo.datos?.items.length ? undefined
    : ([dec, ll, ultimaDec].find(c => c.estado === "error")
      ?? (ultimo.estado === "error" && id == null && ultimaDec.estado !== "cargando" ? ultimo : undefined));
  const respaldoCargando = necesitaRespaldo && Boolean(id) && (dec.estado === "cargando" || ll.estado === "cargando");
  const cargando = !ses && !fallo && (directo || modo === "vivo" ? ciclo.estado === "cargando"
    : decisionId ? !id || dec.estado === "cargando" || ll.estado === "cargando"
    : ultimo.estado === "cargando" || respaldoCargando || (necesitaRespaldo && ultimaDec.estado === "cargando"));
  const causa = ses?.pregunta ?? "";
  const revision = !decisionId && modo === "rep" ? ultimo.datos?.ultima_revision ?? null : null;
  const revisionSuelta = revision && revision.tipo !== "decision" ? revision : null;

  return (
    <>
      {meta && <p className="pa-meta">{meta}</p>}
      {revisionSuelta && (
        <ul className="pa-filas" style={{ marginBottom: "var(--s3)" }}>
          <li>
            {revisionSuelta.informe_id !== null ? (
              <Link className="pa-fila linea-arriba" href={`/admin/alpha/informes/${revisionSuelta.informe_id}`}>
                <span className="pa-fecha">{fecha(revisionSuelta.fecha, locale)}</span>
                <span className="c"><b>{t("pnl_agente_revision_titulo")}</b><small>{subRevision(revisionSuelta, t)}</small></span>
              </Link>
            ) : (
              <div className="pa-fila linea-arriba">
                <span className="pa-fecha">{fecha(revisionSuelta.fecha, locale)}</span>
                <span className="c"><b>{t("pnl_agente_revision_titulo")}</b><small>{subRevision(revisionSuelta, t)}</small></span>
              </div>
            )}
          </li>
        </ul>
      )}
      {fallo ? <NoDisponible error={fallo.error} onReintentar={fallo.recargar} />
        : cargando ? <Esqueleto filas={6} etiqueta={t("pnl_agente_cargando")} />
        : !ses ? <Vacio titulo={t("pnl_agente_vivo_vacio")} texto={t("pnl_agente_vivo_vacio_texto")} />
        : <Lienzo key={directo ? `directo-${ciclo.datos?.ciclo}` : `rep-${decisionId ?? ultimo.datos?.ciclo ?? id ?? "ultima"}-${dec.datos?.id ?? ""}`}
            ses={ses} directo={directo} alCerrar={alCerrar} modo={modo} onModo={setModoSel}
            causa={causa} dormido={Boolean(hoy.datos?.estado.parada)} />}
    </>
  );
}

/** La página de En vivo de siempre, con su vuelta atrás. */
export default function EnVivo({ decisionId }: { decisionId?: string }) {
  const t = useTranslations();
  return (
    <Pagina atras={decisionId ? `/admin/alpha/decisiones/${decisionId}` : "/admin/alpha"} className="pa-envivo">
      <h2 className="pa-h1">{t("pnl_agente_envivo")}</h2>
      <ContenidoVivo decisionId={decisionId} />
    </Pagina>
  );
}

