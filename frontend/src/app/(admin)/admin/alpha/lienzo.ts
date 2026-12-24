// En vivo: el grafo de la sesión del agente, portado del dibujo aprobado en la maqueta v2.
// Cada punto del núcleo son 50 tokens de contexto, del color de donde vinieron; sin tokens
// guardados no se dibuja ningún punto. Las herramientas orbitan agrupadas por familia y las
// empresas salen cuando el agente las nombra o las pide. Nada se inventa: todo sale de las
// llamadas guardadas (prompt_tokens, completion_tokens, herramientas_pedidas, tickers,
// latencia_ms y razonamiento) y de la decisión que cierran.
import { TRAZOS_MARCA } from "../../../(liga)/_ui/Marca";
import { MAX_VUELTAS } from "./catalogo";
import type { DecisionDetalle, HerramientaPedida, LlamadaModelo } from "./tipos";

type Obj = Record<string, unknown>;
type Pt = [number, number];

const leer = (s: string | null | undefined): unknown => { try { return JSON.parse(s ?? ""); } catch { return s; } };
const esObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);
const argsDe = (h: HerramientaPedida): Obj => { const a = leer(h.function.arguments || "{}"); return esObj(a) ? a : {}; };
const ms = (iso: string) => Date.parse(iso);
const azar = (n: number) => { const x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };
const suave = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));
const tope = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const NB = " ";

// El texto del agente tal cual, salvo rayas largas y el símbolo de la moneda, como en la maqueta.
const lim = (t: string | null | undefined) =>
  String(t ?? "").replace(/\s*[\u2013\u2014]\s*/g, ", ").replace(/ ?USD\b/g, `${NB}$`).replace(/ %/g, `${NB}%`);

// Familias y orden de herramientas del dibujo aprobado (el catálogo completo vive en catalogo.ts).
export type ClaveFamilia = "mercado" | "cartera" | "memoria";
const FAM: Record<ClaveFamilia, { h: string[] }> = {
  mercado: { h: ["search_universe", "screen", "history", "price", "valuation", "news", "fundamentals"] },
  cartera: { h: ["portfolio", "watchlist", "unwatch", "card_read", "journal", "watch", "card_write"] },
  memoria: { h: ["propose_lesson", "schedule_wakeup", "propose_philosophy_change", "cancel_wakeup", "retire_lesson"] },
};
export const famDe = (nombre: string): ClaveFamilia =>
  (Object.keys(FAM) as ClaveFamilia[]).find(k => FAM[k].h.includes(nombre)) ?? "mercado";

/** Textos y formatos del grafo, ya en el idioma de quien mira. */
export interface Textos {
  familia: (clave: ClaveFamilia) => string;
  herramienta: (nombre: string) => string;
  despertarQue: string;
  ctxFilosofia: (n: number) => string;
  ctxLecciones: (n: number) => string;
  ctxFichas: (n: number) => string;
  capitalizar: (s: string) => string;
  piensaQue: string;
  fraseCriba: (n: number) => string;
  frasePrecios: (n: number) => string;
  fraseFichas: (n: number) => string;
  fraseNoticias: (ticker: string) => string;
  fraseSeguimiento: string;
  fraseNiveles: (lista: string) => string;
  rechaza: (n: number) => string;
  tesisQue: (n: number) => string;
  tesisHasta: (ticker: string, precio: string) => string;
  puertaLimites: (n: number) => string;
  revisorQue: (veredicto: string) => string;
  directo: string;
  sinRevisor: string;
  sinRevisorTexto: string;
  ordenesQue: string;
  sinOrdenesQue: string;
  diarioQue: string;
  diarioTexto: (id: number) => string;
  pipe: [string, string, string, string];
  lista: (xs: string[]) => string;
  veredicto: (v: string | null) => string;
  dinero: (v: number, dec?: number) => string;
  numero: (v: number, dec: number) => string;
  coste: (v: number) => string;
  seg: (ms: number) => string;
  hora: (ms: number) => string;
  fecha: (ymd: string) => string;
}

// El contexto inicial sale del primer mensaje guardado de la sesión, nunca del día de hoy.
// La versión de filosofía no viaja en ese mensaje; si un bloque no se lee, su conteo es null.
export interface Contexto {
  filosofia: number | null; lecciones: number | null; fichas: number | null; seguimiento: number | null;
  cartera: string[] | null; universo: string[]; pregunta: string | null;
}

const TITULOS_CTX = [
  "Why you were woken today", "Your scheduled wake-ups", "Your assigned sectors this session",
  "Previous exploration sessions", "Your written philosophy", "Your approved lessons",
  "Realized performance, closed trades and coverage", "Your research cards index",
  "Your recent decisions (with realized outcomes)",
  "Your measurable theses, graded by code (recently resolved and hit record)",
  "Your measurable theses, graded by code", "Your open questions (agenda, by priority; 1 is highest)",
  "Portfolio (computed by code)", "Alerts raised today by the watcher", "Your follow-up tiers",
];

const bloqueCtx = (texto: string, titulo: string): string | null => {
  const marca = `## ${titulo}\n`, i = texto.indexOf(marca);
  if (i < 0) return null;
  const inicio = i + marca.length;
  let fin = texto.length;
  TITULOS_CTX.forEach(t => {
    const j = t === titulo ? -1 : texto.indexOf(`\n## ${t}\n`, inicio);
    if (j >= 0 && j < fin) fin = j;
  });
  return texto.slice(inicio, fin).trim();
};

const jsonCtx = (bloque: string): unknown => {
  try { return JSON.parse(bloque); } catch { return undefined; }
};
const listaTickers = (v: unknown): string[] | null =>
  Array.isArray(v) && v.every(x => typeof x === "string") ? (v as string[]) : null;

/** Conteos y cartera que el modelo recibió al despertar, leídos de su primer mensaje guardado.
 *  Vale para la sesión diaria y para la exploración del viernes, con encabezados distintos. */
export function contextoSesion(llamadas: LlamadaModelo[]): Contexto {
  const vacio: Contexto = { filosofia: null, lecciones: null, fichas: null, seguimiento: null, cartera: null, universo: [], pregunta: null };
  let mensaje: string | null = null;
  for (const l of llamadas) {
    if (l.etapa !== "agente") continue;
    const u = (l.enviado ?? []).find(m => m.role === "user" && typeof m.content === "string" && m.content.includes("## Your written philosophy\n"));
    if (u) { mensaje = u.content; break; }
  }
  if (mensaje == null) return vacio;

  const cuentaLista = (titulo: string): { n: number | null; items: unknown[] | null } => {
    const b = bloqueCtx(mensaje, titulo);
    if (b == null) return { n: null, items: null };
    if (b === "none yet") return { n: 0, items: [] };
    const j = jsonCtx(b);
    return Array.isArray(j) ? { n: j.length, items: j } : { n: null, items: null };
  };
  const lecciones = cuentaLista("Your approved lessons");
  const fichas = cuentaLista("Your research cards index");
  const tickFichas = (fichas.items ?? []).filter((x): x is Obj => esObj(x) && typeof x.ticker === "string" && x.ticker !== "")
    .map(x => x.ticker as string);

  let cartera: string[] | null = null;
  const bCar = bloqueCtx(mensaje, "Portfolio (computed by code)");
  if (bCar != null) {
    const j = jsonCtx(bCar), pos = esObj(j) ? j.positions : undefined;
    cartera = Array.isArray(pos) && pos.every(p => esObj(p) && typeof p.ticker === "string" && p.ticker !== "")
      ? pos.map(p => (p as Obj).ticker as string) : null;
  }

  let seguimiento: number | null = null;
  const tickSeg: string[] = [];
  const bSeg = bloqueCtx(mensaje, "Your follow-up tiers");
  if (bSeg === "empty") seguimiento = 0;
  else if (bSeg != null) {
    const j = jsonCtx(bSeg), t = esObj(j) ? j.follow_up_tiers : undefined;
    const listas = esObj(t) ? [listaTickers(t.posiciones), listaTickers(t.con_ficha), listaTickers(t.con_niveles)] : null;
    if (esObj(t) && typeof t.total === "number" && Number.isFinite(t.total) && listas && listas.every(x => x != null)) {
      seguimiento = t.total;
      listas.forEach(x => tickSeg.push(...(x as string[])));
    }
  }

  // La causa es la pregunta abierta de mayor prioridad que esa sesión recibió al despertar.
  let pregunta: string | null = null;
  const bAg = bloqueCtx(mensaje, "Your open questions (agenda, by priority; 1 is highest)");
  if (bAg != null && bAg !== "none open") {
    const j = jsonCtx(bAg);
    if (Array.isArray(j)) {
      const validas = j.flatMap((x, k) => {
        if (!esObj(x) || typeof x.pregunta !== "string" || x.pregunta.trim() === "") return [];
        if (x.estado !== undefined && x.estado !== "abierta") return [];
        const pri = typeof x.prioridad === "number" && Number.isFinite(x.prioridad) ? x.prioridad : Number.POSITIVE_INFINITY;
        const id = typeof x.id === "number" && Number.isFinite(x.id) ? x.id : k;
        return [{ texto: x.pregunta, pri, id, k }];
      });
      validas.sort((a, b) => (a.pri !== b.pri ? a.pri - b.pri : 0) || (a.id !== b.id ? a.id - b.id : 0) || a.k - b.k);
      pregunta = validas[0]?.texto ?? null;
    }
  }

  return {
    filosofia: null, lecciones: lecciones.n, fichas: fichas.n, seguimiento, cartera,
    universo: [...new Set([...(cartera ?? []), ...tickFichas, ...tickSeg])], pregunta,
  };
}

/* ---------- La sesión, paso a paso ---------- */

export interface HerrPaso { h: string; fam: ClaveFamilia; tks: string[]; tam: number; mal: string | null; tok: number | null }
interface Base { a: number; b: number; dur: number; tok0: number | null; tok1: number | null; coste: number; que: string }
export type Paso =
  | (Base & { tipo: "despierta"; texto: string })
  | (Base & { tipo: "piensa"; v: number; ct: number | null; uno: number | null; real: number | null; texto: string; men: { tk: string; f: number }[]; fin: boolean; abierta?: boolean })
  | (Base & { tipo: "pide"; v: number; hs: HerrPaso[]; mal: number; que2: string | null; real: number | null })
  | (Base & { tipo: "tesis"; tks: string[]; texto: string })
  | (Base & { tipo: "puerta"; k: number; texto: string });

export interface Grano { s: number; c: string; x: number; y: number; z: number; r: number; e: number; k: number; h?: string; o?: number }

export interface Sesion {
  P: Paso[]; G: Grano[]; emp: string[]; inicio: number; fin: number;
  coste: number | null; costeVueltas: number[]; vueltas: number; billete: string; pregunta: string | null;
  cartera: Set<string> | null; objetivo: Record<string, number>; precios: Record<string, number>;
  fecha: string; tokens: boolean;
}

const tickersDe = (a: Obj): string[] => [
  ...(Array.isArray(a.tickers) ? a.tickers.filter((x): x is string => typeof x === "string") : []),
  ...(typeof a.ticker === "string" && a.ticker ? [a.ticker] : []),
];
const diaNY = (t: number) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(new Date(t));

/** La sesión entera desde las llamadas guardadas. Sin decisión es un ciclo en curso: acaba en la
 *  vuelta abierta que el modelo está pensando (aún sin guardar). */
export function sesionDe(llamadas: LlamadaModelo[], d: DecisionDetalle | null, T: Textos, enCurso = false, billete = ""): Sesion {
  const ctx = contextoSesion(llamadas);
  const res = new Map<string, string>();
  llamadas.forEach(l => l.enviado.forEach(m => { if (m.role === "tool" && m.tool_call_id) res.set(m.tool_call_id, m.content); }));
  const ag = llamadas.filter(l => l.etapa === "agente");
  const ini = (l: LlamadaModelo) => ms(l.creado) - (l.latencia_ms ?? 0);
  const inicio = d ? ini(ag[0] ?? { creado: d.creado, latencia_ms: 0 } as LlamadaModelo) : ag[0] ? ini(ag[0]) : Date.now();

  // Universo conocido y precios vistos: de seguimiento, cartera, argumentos y resultados reales.
  const universo = new Set<string>(ctx.universo);
  const precios: Record<string, number> = {};
  const verPrecio = (tk: string, v: unknown) => { const n = Number(v); if (tk && Number.isFinite(n)) { precios[tk] = n; universo.add(tk); } };
  ag.forEach(l => {
    (l.tickers ?? []).forEach(tk => universo.add(tk));
    l.herramientas_pedidas.forEach(h => {
      tickersDe(argsDe(h)).forEach(tk => universo.add(tk));
      const rr = leer(res.get(h.id)); if (!esObj(rr)) return;
      if (Array.isArray(rr.rows)) rr.rows.forEach(r => { const c = String(r).split(" "); if (c[0] && c[1] !== "n/a") verPrecio(c[0], c[1]); });
      if (Array.isArray(rr.companies)) rr.companies.forEach(c => { if (esObj(c) && typeof c.ticker === "string") verPrecio(c.ticker, c.last_close ?? c.price); });
    });
  });
  (d?.propuesta.operaciones ?? []).forEach(o => universo.add(o.ticker));
  (d?.tesis ?? []).forEach(t => universo.add(t.ticker));

  const menciones = (txt: string) => {
    const out: { tk: string; f: number }[] = [], r = /\b[A-Z]{2,5}\b/g; let m: RegExpExecArray | null;
    while ((m = r.exec(txt))) if (universo.has(m[0])) out.push({ tk: m[0], f: m.index / Math.max(1, txt.length) });
    return out;
  };

  const P: Paso[] = [], G: Grano[] = [], emp: string[] = [];
  const ve = (tk: string) => { if (!emp.includes(tk)) emp.push(tk); };
  const granos = (n: number, paso: number, c: string, o: { h?: string; o?: number } = {}) => {
    for (let k = 0; k < n; k++) {
      const j = G.length, z = 1 - 2 * ((.5 + j * .7548777) % 1), a = ((j * .5698403) % 1) * 6.2831853, w = Math.sqrt(1 - z * z);
      G.push({ s: paso, c, x: w * Math.cos(a), y: z, z: w * Math.sin(a), r: Math.cbrt((j + 1) / 600) * (.93 + .1 * azar(j)), e: azar(j + 7), k: k / n, ...o });
    }
  };

  const tokens = ag[0]?.prompt_tokens != null;
  const ctx0 = ag[0]?.prompt_tokens ?? 0;
  const partes = [
    ctx.filosofia != null ? T.ctxFilosofia(ctx.filosofia) : "",
    ctx.lecciones != null && ctx.lecciones > 0 ? T.ctxLecciones(ctx.lecciones) : "",
    ctx.fichas != null && ctx.fichas > 0 ? T.ctxFichas(ctx.fichas) : "",
  ].filter(Boolean);
  P.push({
    tipo: "despierta", a: inicio, b: inicio, dur: 3.8, tok0: tokens ? 0 : null, tok1: tokens ? ctx0 : null, coste: 0,
    que: T.despertarQue, texto: partes.length ? `${T.capitalizar(partes.join(", "))}.` : "",
  });
  if (tokens) granos(Math.round(ctx0 / 50), 0, "base");

  let coste = 0, costeKnown = false;
  ag.forEach((l, i) => {
    const sig = ag[i + 1], real = l.latencia_ms != null ? l.latencia_ms / 1000 : null;
    const txt = lim(l.razonamiento).replace(/\s*\n+\s*/g, "\n").trim();
    if (l.coste_usd != null) { coste += Number(l.coste_usd); costeKnown = true; }
    const men = menciones(txt); men.forEach(m => ve(m.tk));
    const fin = !sig && !enCurso;
    P.push({
      tipo: "piensa", v: i + 1, a: ini(l), b: ms(l.creado), dur: real == null ? 2.5 : Math.max(1.9, real), real,
      tok0: tokens ? (l.prompt_tokens ?? null) : null, tok1: tokens ? ((l.prompt_tokens ?? 0) + (l.completion_tokens ?? 0)) : null,
      ct: tokens ? (l.completion_tokens ?? null) : null, coste, uno: l.coste_usd != null ? Number(l.coste_usd) : null,
      texto: txt, men, fin, que: fin && billete ? billete : T.piensaQue,
    });
    if (tokens && l.completion_tokens != null) granos(Math.round(l.completion_tokens / 50), P.length - 1, "propio");
    if (!sig) return;
    const hs: HerrPaso[] = l.herramientas_pedidas.map(h => {
      const a = argsDe(h), raw = res.get(h.id) ?? "", j = leer(raw);
      let tks = tickersDe(a);
      if (!tks.length && h.function.name === "news" && typeof a.query === "string") {
        const mm = a.query.match(/[A-Z]{2,5}/); if (mm) tks = [mm[0]];
      }
      tks.forEach(ve);
      return { h: h.function.name, fam: famDe(h.function.name), tks, tam: raw.length, mal: esObj(j) && typeof j.error === "string" ? j.error : null, tok: null };
    });
    const suma = hs.reduce((s, h) => s + h.tam, 0);
    const llega = tokens ? Math.max(0, (sig.prompt_tokens ?? 0) - (l.prompt_tokens ?? 0) - (l.completion_tokens ?? 0)) : 0;
    const sIdx = P.length;
    hs.forEach((h, k) => {
      h.tok = tokens ? Math.round(suma ? llega * h.tam / suma : 0) : null;
      if (tokens) granos(Math.max(1, Math.round((h.tok ?? 0) / 50)), sIdx, h.mal ? "mal" : h.fam, { h: h.h, o: hs.length ? k / hs.length : 0 });
    });
    const por = new Map<string, HerrPaso[]>();
    hs.forEach(h => por.set(h.h, [...(por.get(h.h) ?? []), h]));
    const fr = [...por.entries()].map(([nombre, q]) => {
      const tks = q.flatMap(x => x.tks);
      if (nombre === "screen") { const scrId = l.herramientas_pedidas.find(h => h.function.name === "screen")?.id; const rr = scrId ? leer(res.get(scrId)) : null; const n = esObj(rr) && Array.isArray(rr.rows) ? (typeof rr.shown === "number" ? rr.shown : rr.rows.length) : null; return n != null ? T.fraseCriba(n) : T.herramienta(nombre); }
      if (nombre === "price") return T.frasePrecios(tks.length);
      if (nombre === "card_read") return T.fraseFichas(q.length);
      if (nombre === "news") return tks[0] ? T.fraseNoticias(tks[0]) : T.herramienta(nombre);
      if (nombre === "watchlist") return T.fraseSeguimiento;
      if (nombre === "watch") return T.fraseNiveles(T.lista(tks));
      return T.herramienta(nombre);
    });
    const fra = T.lista(fr);
    const malN = hs.filter(h => h.mal).length;
    P.push({
      tipo: "pide", v: i + 1, a: ms(l.creado), b: ini(sig), dur: 2.5,
      real: Math.max(0, (ini(sig) - ms(l.creado)) / 1000), hs, mal: malN,
      tok0: tokens ? (l.prompt_tokens ?? 0) + (l.completion_tokens ?? 0) : null, tok1: tokens ? (sig.prompt_tokens ?? null) : null,
      coste, que: T.capitalizar(fra), que2: malN ? T.rechaza(malN) : null,
    });
  });

  if (enCurso) {
    const ultima = ag.at(-1), desde = ultima ? ms(ultima.creado) : inicio;
    const real = Math.max(0, (Date.now() - desde) / 1000), ultimoPaso = P.at(-1);
    P.push({
      tipo: "piensa", v: ag.length + 1, a: desde, b: desde, dur: Math.max(1.9, Math.min(15, real || 1.9)), real,
      tok0: ultimoPaso?.tok1 ?? null, tok1: ultimoPaso?.tok1 ?? null, ct: null, coste, uno: null,
      texto: "", men: [], fin: false, abierta: true, que: T.piensaQue,
    });
  }

  const ultimo = P[P.length - 1];
  const finT = ultimo?.b ?? inicio, tokFin = ultimo?.tok1 ?? null;
  const objetivo: Record<string, number> = {};
  if (d?.tesis?.length) {
    d.tesis.forEach(t => { const n = Number(t.objetivo); if (Number.isFinite(n)) objetivo[t.ticker] = n; ve(t.ticker); });
    P.push({
      tipo: "tesis", a: finT, b: finT, dur: 2.6, tok0: tokFin, tok1: tokFin, coste,
      que: T.tesisQue(d.tesis.length), tks: d.tesis.map(t => t.ticker),
      texto: T.lista(d.tesis.map(t => T.tesisHasta(t.ticker, T.dinero(Number(t.objetivo), 0)))),
    });
  }
  if (d) {
    const ops = d.propuesta.operaciones ?? [], viol = d.propuesta.violaciones?.length ?? 0;
    const puertas: [string, string][] = [
      [T.puertaLimites(viol), ""],
      [d.revisor_veredicto ? T.revisorQue(T.veredicto(d.revisor_veredicto)) : T.sinRevisor, d.revisor_veredicto ? lim(d.revisor_motivo) : T.sinRevisorTexto],
      [ops.length ? T.ordenesQue : T.sinOrdenesQue, ""],
      [T.diarioQue, T.diarioTexto(d.id)],
    ];
    puertas.forEach(([que, texto], k) =>
      P.push({ tipo: "puerta", k, a: finT, b: finT, dur: k === 3 ? 1.9 : 1.2, tok0: tokFin, tok1: tokFin, coste, que, texto }));
  }

  return {
    P, G, emp, inicio, fin: finT, coste: costeKnown ? coste : null,
    costeVueltas: ag.map(l => (l.coste_usd != null ? Number(l.coste_usd) : 0)), vueltas: ag.length,
    billete, pregunta: ctx.pregunta, cartera: ctx.cartera ? new Set(ctx.cartera) : null, objetivo, precios, fecha: d?.fecha_ny ?? diaNY(inicio), tokens,
  };
}

/* ---------- Motor del grafo: cada cuadro sale solo del punto (paso, avance) ---------- */

export interface Paleta {
  o: number; bg: string; ink: string; mut: string; lin: string; base: string; propio: string;
  mercado: string; cartera: string; memoria: string; mal: string; vivo: string;
}

/** Paleta del dibujo: en oscuro si el documento lo pide o si manda el sistema. */
export function paleta(forzarOscuro = false, oscuroSistema = false): Paleta {
  const tema = typeof document !== "undefined" ? document.documentElement.dataset.theme : undefined;
  const o = forzarOscuro || (tema ? tema === "dark" : oscuroSistema);
  return o
    ? { o: 1, bg: "#000000", ink: "243,244,244", mut: "154,161,168", lin: "180,210,208", base: "79,163,157", propio: "225,255,250", mercado: "111,181,217", cartera: "226,178,84", memoria: "183,156,232", mal: "240,138,126", vivo: "155,230,220" }
    : { o: 0, bg: "#F5F6F4", ink: "17,19,21", mut: "96,106,114", lin: "20,40,38", base: "11,110,104", propio: "17,30,30", mercado: "44,125,168", cartera: "160,106,8", memoria: "115,85,184", mal: "185,52,39", vivo: "11,110,104" };
}

const LETRA = '-apple-system,BlinkMacSystemFont,system-ui,"Segoe UI",Roboto,sans-serif';
const rgba = (c: string, a: number) => `rgba(${c},${Math.max(0, Math.min(1, a)).toFixed(3)})`;

export interface Geometria {
  W: number; H: number; cx: number; cy: number; rx: number; ry: number; e: number; R: number; dial: number;
  crx: number; cry: number; H1: Record<string, { x: number; y: number; fam: ClaveFamilia; a: number }>;
  C: Record<string, { x: number; y: number; a: number }>; puertas: { x: number; y: number }[];
}

export function geometria(W: number, H: number, ses: Sesion): Geometria {
  const pie = 62, hh = H - pie, cx = W / 2, alto = 34;
  const rx = Math.min(W / 2 - (W > 520 ? 98 : 36), 330), ry = (hh - alto - 16) / 1.86, cy = alto + ry;
  const e = tope(Math.min(rx / 156, ry / 176), .52, 1.55);
  const R = 62 * e, dial = R + 12 * e;
  const g: Geometria = {
    W, H, cx, cy, rx, ry, e, R, dial, crx: dial + (rx - dial) * .54, cry: dial + (ry - dial) * .5,
    H1: {}, C: {}, puertas: [],
  };
  const todas: [string, ClaveFamilia][] = [];
  (Object.keys(FAM) as ClaveFamilia[]).forEach(f => FAM[f].h.forEach(h => todas.push([h, f])));
  ses.P.forEach(p => { if (p.tipo === "pide") p.hs.forEach(h => { if (!todas.some(t => t[0] === h.h)) todas.push([h.h, h.fam]); }); });
  const paso = 290 / (18 + 1.8); let a = 125;
  const vistos = new Set<string>();
  todas.forEach(([h, f]) => {
    if (vistos.has(h)) return; vistos.add(h);
    const famIdx = (Object.keys(FAM) as ClaveFamilia[]).indexOf(f);
    if (famIdx > 0 && FAM[f].h[0] === h) a += paso * .9;
    const r = a * Math.PI / 180;
    g.H1[h] = { x: cx + rx * Math.cos(r), y: cy + ry * Math.sin(r), fam: f, a: r };
    a += paso;
  });
  const n = ses.emp.length;
  ses.emp.forEach((tk, k) => {
    const r = (112 + (n > 1 ? (316 / (n - 1)) * ((k * 5) % n) : 0)) * Math.PI / 180;
    g.C[tk] = { x: cx + g.crx * Math.cos(r), y: cy + g.cry * Math.sin(r), a: r };
  });
  const an = Math.min(W - 72, 420);
  for (let k = 0; k < 4; k++) g.puertas.push({ x: cx - an / 2 + an * k / 3, y: H - 34 });
  return g;
}

function curva(a: Pt, c: Pt, b: Pt, t: number): Pt {
  const u = 1 - t;
  return [u * u * a[0] + 2 * u * t * c[0] + t * t * b[0], u * u * a[1] + 2 * u * t * c[1] + t * t * b[1]];
}

export interface Sabe {
  c: Record<string, { px?: number; ficha?: number; niv?: number; not?: number; tesis?: number }>;
  h: Record<string, number>;
}

/** Lo que ya sabe de cada empresa y cuánto ha usado cada herramienta en ese punto. */
export function sabe(ses: Sesion, i: number, q: number, vivo: boolean): Sabe {
  const c: Sabe["c"] = {}, h: Sabe["h"] = {}, P = ses.P;
  for (let k = 0; k <= i; k++) {
    const p = P[k], y = k < i;
    if (p.tipo === "piensa") p.men.forEach(m => { if (y || (!vivo && q >= m.f)) (c[m.tk] ??= {}); });
    if (p.tipo === "pide") p.hs.forEach(x => {
      if (y || q > .4) h[x.h] = (h[x.h] ?? 0) + 1;
      x.tks.forEach(tk => {
        const o = (c[tk] ??= {});
        if (y || q > .72) { if (x.h === "price") o.px = 1; if (x.h === "card_read") o.ficha = 1; if (x.h === "watch" && !x.mal) o.niv = 1; if (x.h === "news") o.not = 1; }
      });
    });
    if (p.tipo === "tesis" && (y || q > .45)) p.tks.forEach(tk => { (c[tk] ??= {}).tesis = 1; });
  }
  return { c, h };
}

export interface OpcionesPintar { pal: Paleta; vivo: boolean; quieto: boolean; dormido: boolean; reloj: number; giro: number; fondo?: boolean }

/** Un cuadro del grafo en (i, q), como en la maqueta: halo, órbitas, herramientas, empresas,
 *  peticiones, núcleo de tokens y las cuatro puertas de la decisión. */
export function pintar(x: CanvasRenderingContext2D, ses: Sesion, g: Geometria, i: number, q: number, T: Textos, op: OpcionesPintar) {
  const P = ses.P, p = P[i], C = op.pal, cx = g.cx, cy = g.cy, e = g.e, seg = p.dur * q, S = sabe(ses, i, q, op.vivo);
  const piensa = p.tipo === "piensa", luz = C.o ? 1 : .55, dormido = op.dormido, quietoYa = op.quieto;
  x.clearRect(0, 0, g.W, g.H);
  if (op.fondo) { x.fillStyle = C.bg; x.fillRect(0, 0, g.W, g.H); }
  x.lineCap = "round";
  const texto = (t: string, X: number, Y: number, c: string, a: number, px: number, peso = 500, al: CanvasTextAlign = "center") => {
    x.font = `${peso} ${px}px ${LETRA}`; x.textAlign = al; x.textBaseline = "middle"; x.fillStyle = rgba(c, a); x.fillText(t, X, Y);
  };
  const halo = (X: number, Y: number, r: number, c: string, a: number) => {
    const d = x.createRadialGradient(X, Y, 0, X, Y, r);
    d.addColorStop(0, rgba(c, a)); d.addColorStop(.45, rgba(c, a * .28)); d.addColorStop(1, rgba(c, 0));
    x.fillStyle = d; x.beginPath(); x.arc(X, Y, r, 0, 7); x.fill();
  };

  // Halo del núcleo: crece con lo que tiene en mente.
  const tok = p.tok0 != null && p.tok1 != null ? p.tok0 + (p.tok1 - p.tok0) * (p.tipo === "pide" ? suave((q - .5) / .5) : q) : 0;
  const llen = Math.cbrt(tok / 30000);
  const pulso = quietoYa ? 0 : piensa ? .5 + .5 * Math.sin(seg * 5) : 0;
  halo(cx, cy, g.R * (1.9 + llen), C.base, (dormido ? .16 : piensa ? .36 + .1 * pulso : .26) * (C.o ? 1 : .6) * (.3 + .7 * llen));

  // Órbita de herramientas, agrupadas por familia.
  (Object.keys(FAM) as ClaveFamilia[]).forEach(f => {
    const h = FAM[f].h, a0 = g.H1[h[0]]?.a, b0 = g.H1[h[h.length - 1]]?.a;
    if (a0 == null || b0 == null) return;
    x.beginPath(); x.ellipse(cx, cy, g.rx, g.ry, 0, a0, b0); x.strokeStyle = rgba(C[f], .2); x.lineWidth = 1; x.stroke();
  });
  if (g.ry > 185) {
    const an = g.W > 520;
    texto(T.familia("mercado"), an ? cx - g.rx * .86 : 16, cy + g.ry * .83, C.mercado, .9, 12, 600, an ? "right" : "left");
    texto(T.familia("cartera"), an ? cx + g.rx * .62 : g.W - 16, cy - g.ry * (an ? .98 : 1.02), C.cartera, .9, 12, 600, an ? "left" : "right");
    texto(T.familia("memoria"), an ? cx + g.rx * .86 : g.W - 16, cy + g.ry * .83, C.memoria, .9, 12, 600, an ? "left" : "right");
  }

  // Dial de vueltas: MAX_VUELTAS permitidas; el grosor es lo que costó cada una.
  let hechas = 0; for (let k = 0; k <= i; k++) { const pp = P[k]; if (pp.tipo === "piensa") hechas = pp.v; }
  for (let k = 0; k < MAX_VUELTAS; k++) {
    const a0 = -Math.PI / 2 + k * Math.PI / 10 + .045, a1 = a0 + Math.PI / 10 - .09;
    const ya = k + 1 < hechas || (k + 1 === hechas && !piensa), va = k + 1 === hechas && piensa;
    const gr = (ya || va) ? 1.6 + 3 * ((ses.costeVueltas[k] ?? 0) / .0015) : 1.4;
    const falla = k < ses.vueltas && P.some((s, j) => s.tipo === "pide" && s.v === k + 1 && s.mal > 0 && (j < i || (j === i && q > .45)));
    x.beginPath(); x.arc(cx, cy, g.dial, a0, va && !op.vivo ? a0 + (a1 - a0) * Math.max(.08, q) : a1);
    x.lineWidth = gr * Math.max(.8, e * .9);
    x.strokeStyle = falla ? rgba(C.mal, .95) : ya ? rgba(C.base, .9) : va ? rgba(C.vivo, op.vivo && !quietoYa ? .5 + .5 * pulso : 1) : rgba(C.lin, .18);
    x.stroke();
  }
  // Un anillo por cada segundo real que lleva pensando.
  if (piensa && !quietoYa) for (let k = 0; k <= Math.floor(seg); k++) {
    const d = seg - k;
    if (d < 1.1) { x.beginPath(); x.arc(cx, cy, g.dial + (g.crx - g.dial) * 1.5 * d / 1.1, 0, 7); x.lineWidth = 1.2; x.strokeStyle = rgba(C.vivo, .34 * (1 - d / 1.1)); x.stroke(); }
  }

  // Sinapsis: el instante en que su texto nombra a una empresa.
  const viva: Record<string, number> = {};
  if (piensa && !op.vivo) p.men.forEach(m => { const dt = (q - m.f) * p.dur; if (dt >= 0 && dt < .7) viva[m.tk] = Math.max(viva[m.tk] ?? 0, 1 - dt / .7); });
  if (op.vivo && p.tipo === "pide") { const pr = P[i - 1]; if (pr.tipo === "piensa") pr.men.forEach(m => { const dt = (q - m.f * .45) * p.dur; if (dt >= 0 && dt < .5) viva[m.tk] = Math.max(viva[m.tk] ?? 0, 1 - dt / .5); }); }
  if (p.tipo === "tesis") p.tks.forEach((tk, j) => { viva[tk] = Math.sin(Math.PI * tope(q * 1.6 - j * .16, 0, 1)); });
  Object.keys(viva).forEach(tk => {
    const c = g.C[tk], a = viva[tk]; if (!c || !a) return;
    const sPt: Pt = [cx + Math.cos(c.a) * g.R * .4, cy + Math.sin(c.a) * g.R * .4];
    const mPt: Pt = [cx + Math.cos(c.a + .5) * g.crx * .8, cy + Math.sin(c.a + .5) * g.cry * .8];
    x.beginPath(); x.moveTo(sPt[0], sPt[1]); x.quadraticCurveTo(mPt[0], mPt[1], c.x, c.y); x.strokeStyle = rgba(C.vivo, a * .85); x.lineWidth = 1.5; x.stroke();
    halo(c.x, c.y, 26 * Math.max(.8, e), C.vivo, a * .5 * luz);
  });

  // Herramientas.
  const act: Record<string, HerrPaso[]> = {};
  if (p.tipo === "pide") p.hs.forEach(h => { (act[h.h] ??= []).push(h); });
  Object.keys(g.H1).forEach(h => {
    const t = g.H1[h], u = S.h[h] ?? 0, A = act[h];
    let c = C[t.fam];
    const r = u ? (3.4 + Math.min(5, Math.sqrt(u) * 1.7)) * Math.max(.8, Math.min(1.2, e)) : 2.2;
    const enc = !!A && q > .32 && (q < .8 || quietoYa), mal = !!A && !!A[0].mal && q > .45;
    if (mal) c = C.mal;
    if (enc) halo(t.x, t.y, 34 * Math.max(.7, e), c, .6 * luz);
    if (mal && !quietoYa) { const w = tope((q - .45) / .35, 0, 1); x.beginPath(); x.arc(t.x, t.y, 8 + 30 * w, 0, 7); x.strokeStyle = rgba(C.mal, .8 * (1 - w)); x.lineWidth = 2; x.stroke(); }
    x.beginPath(); x.arc(t.x, t.y, r, 0, 7);
    if (u || enc) { x.fillStyle = rgba(c, 1); x.fill(); } else { x.fillStyle = rgba(C.mut, .42); x.fill(); }
    const ancho = g.W > 520, s = Math.sin(t.a), lat = ancho && Math.abs(Math.cos(t.a)) > .5;
    if ((u || A) || (ancho && (lat || g.rx > 260))) {
      const ly = lat ? t.y : t.y + (s < -.25 ? -1 : 1) * (r + 10);
      const lx = lat ? t.x + Math.sign(Math.cos(t.a)) * (r + 8) : tope(t.x, 34, g.W - 34);
      texto(T.herramienta(h) + (u > 1 ? ` ${u}` : ""), lx, ly, u || A ? (A ? c : C.ink) : C.mut, u || A ? 1 : .62, 12, A ? 600 : 500, lat ? (Math.cos(t.a) < 0 ? "right" : "left") : "center");
    }
  });

  // Empresas que han salido en la sesión.
  Object.keys(S.c).forEach(tk => {
    const c = g.C[tk], s = S.c[tk], pos = ses.cartera?.has(tk) ?? false, a = viva[tk] ?? 0;
    if (!c) return;
    const r = (pos ? 4.2 : 3) * Math.max(.8, Math.min(1.2, e));
    x.beginPath(); x.arc(c.x, c.y, r + a * 1.6, 0, 7);
    if (pos) { x.fillStyle = rgba(C.base, 1); x.fill(); } else { x.fillStyle = C.bg; x.fill(); x.strokeStyle = rgba(C.ink, .75); x.lineWidth = 1.3; x.stroke(); }
    if (s.ficha) { x.beginPath(); x.arc(c.x, c.y, r + 3.6, 0, 7); x.strokeStyle = rgba(C.cartera, .75); x.lineWidth = 1.1; x.stroke(); }
    if (s.niv) for (let k = 0; k < 3; k++) {
      const w = -Math.PI / 2 + (k - 1) * .62;
      x.beginPath(); x.moveTo(c.x + Math.cos(w) * (r + 6), c.y + Math.sin(w) * (r + 6)); x.lineTo(c.x + Math.cos(w) * (r + 9.5), c.y + Math.sin(w) * (r + 9.5));
      x.strokeStyle = rgba(C.cartera, 1); x.lineWidth = 1.8; x.stroke();
    }
    const precio = p.tipo === "pide" && q > .66 && !!act.price && act.price[0].tks.includes(tk);
    const nota = s.tesis && ses.objetivo[tk] != null ? T.dinero(ses.objetivo[tk], 0) : precio && ses.precios[tk] != null ? T.numero(ses.precios[tk], 2) : "";
    texto(tk + (nota ? `  ${nota}` : ""), c.x, c.y + r + 12, nota ? (s.tesis ? C.vivo : C.mercado) : C.ink, .55 + .45 * Math.max(a, pos || nota ? 1 : 0), 11.5, pos || a || nota ? 600 : 500);
  });

  // Peticiones que salen: una por empresa pedida.
  if (p.tipo === "pide") {
    p.hs.forEach((h, k) => {
      const t = g.H1[h.h]; if (!t) return;
      const l = h.tks.length ? h.tks : [null];
      l.forEach((tk, j) => {
        const c = tk ? g.C[tk] : undefined, a = t.a;
        const ori: Pt = c ? [c.x, c.y] : [cx + Math.cos(a) * g.R, cy + Math.sin(a) * g.R];
        const mid: Pt = [(ori[0] + t.x) / 2 + (cy - t.y) * .16, (ori[1] + t.y) / 2 + (t.x - cx) * .16];
        const dl = k / p.hs.length * .1 + j / l.length * .12, u = (q - dl) / .3, col = C[h.fam];
        if (quietoYa) {
          x.beginPath(); x.moveTo(ori[0], ori[1]); x.quadraticCurveTo(mid[0], mid[1], t.x, t.y);
          x.strokeStyle = rgba(h.mal ? C.mal : col, .6); x.lineWidth = 1.2; x.stroke(); return;
        }
        if (u <= 0 || u >= 1.25) return;
        for (let n = 11; n >= 0; n--) {
          const v = u - n * .028; if (v < 0 || v > 1) continue;
          const b = curva(ori, mid, [t.x, t.y], suave(v));
          x.beginPath(); x.arc(b[0], b[1], (n ? 2.5 * (1 - n / 12) : 2.9) * Math.max(.85, e), 0, 7);
          x.fillStyle = rgba(n ? col : C.o ? "255,255,255" : col, n ? .55 * (1 - n / 12) : 1); x.fill();
        }
      });
    });
  }

  // El núcleo: cada punto son 50 tokens de contexto y se queda del color de donde vino.
  let gen = 0; for (let k = 0; k < i; k++) { const pp = P[k]; gen += pp.tipo === "piensa" ? (pp.ct ?? 0) : 0; }
  if (piensa) gen += (p.ct ?? 0) * q;
  const ry = op.giro + gen * .00125, ca = Math.cos(ry), sa = Math.sin(ry), ci = Math.cos(.38), si = Math.sin(.38);
  const resp = (quietoYa || !dormido) ? 1 : 1 + Math.sin(op.reloj / 1600) * .012;
  const lugar = (n: Grano, am: number): [number, number, number] => {
    const r = n.r * g.R * resp * (1 + am * Math.sin(seg * 4 + n.e * 6.28));
    const X = n.x * ca + n.z * sa;
    let Z = n.z * ca - n.x * sa;
    const Y = n.y * ci - Z * si; Z = Z * ci + n.y * si;
    const f = 1 / (1 - Z * .16 * n.r);
    return [cx + X * r * f, cy + Y * r * f, (Z * n.r + 1) / 2];
  };
  const am = piensa && !quietoYa ? .035 : 0, ult: Pt[] = [];
  ses.G.forEach((n, j) => {
    if (n.s > i) return;
    const L = lugar(n, am);
    let a = 1, tam = 1, X = L[0], Y = L[1];
    const vu = n.s === i && !quietoYa;
    const col = n.c === "base" ? C.base : n.c === "propio" ? C.propio : n.c === "mal" ? C.mal : C[n.c as ClaveFamilia];
    if (vu) {
      if (p.tipo === "despierta") {
        const u = suave((q * 1.25 - n.k * .5) / .7), an = n.e * 6.28 + (1 - u) * 1.6, rr = g.rx * (.75 + .7 * azar(j + 3));
        X = X * u + (cx + Math.cos(an) * rr) * (1 - u); Y = Y * u + (cy + Math.sin(an) * rr * g.ry / g.rx) * (1 - u); a = .25 + .75 * u;
      } else if (piensa) {
        if (op.vivo) return;
        const w = tope((q - n.k) / .12, 0, 1); if (w <= 0) return;
        X = cx + (X - cx) * w; Y = cy + (Y - cy) * w; tam = 1 + 1.4 * (1 - w);
      } else {
        const t = n.h ? g.H1[n.h] : undefined; if (!t) return;
        const w2 = (q - .46 - (n.o ?? 0) * .1 - n.k * .2) / .24; if (w2 <= 0) return;
        if (w2 < 1) {
          const me: Pt = [(t.x + cx) / 2 + (azar(j) - .5) * 90 * e, (t.y + cy) / 2 + (azar(j + 1) - .5) * 90 * e];
          for (let z = 3; z > 0; z--) {
            const b2 = curva([t.x, t.y], me, [X, Y], suave(w2 - z * .04));
            x.fillStyle = rgba(col, .22 * (4 - z) / 2); x.fillRect(b2[0] - .8, b2[1] - .8, 1.6, 1.6);
          }
          const b3 = curva([t.x, t.y], me, [X, Y], suave(tope(w2, 0, 1)));
          X = b3[0]; Y = b3[1]; tam = n.c === "mal" ? 2.6 : 1.5;
        }
      }
    } else if (n.s === i && piensa && op.vivo) return;
    if (n.c === "mal") tam = Math.max(tam, 1.5);
    const s = (.75 + 1.05 * L[2]) * Math.max(.72, Math.min(1.35, e)) * tam;
    x.beginPath(); x.arc(X, Y, s, 0, 7); x.fillStyle = rgba(col, a * (dormido ? .75 : 1) * (.28 + .72 * L[2])); x.fill();
    ult.push([X, Y]);
  });
  // Un destello por cada 10 tokens que escribe.
  if (piensa && !op.vivo && !quietoYa && ult.length > 20 && p.ct) {
    const por = p.ct / 10 / p.dur, des = Math.floor(seg * por), cu = Math.ceil(.26 * por);
    for (let k = Math.max(0, des - cu); k <= des; k++) {
      const ed = (seg - k / por) / .26; if (ed < 0 || ed > 1) continue;
      const A1 = ult[Math.floor(azar(k * 3 + i) * ult.length)], B1 = ult[Math.floor(azar(k * 5 + i + 1) * ult.length)];
      x.beginPath(); x.moveTo(A1[0], A1[1]); x.lineTo(B1[0], B1[1]); x.strokeStyle = rgba(C.vivo, .75 * (1 - ed)); x.lineWidth = 1; x.stroke();
    }
  }

  // La decisión cruza las cuatro puertas.
  {
    const kp = p.tipo === "puerta" ? p.k : -1, G4 = g.puertas;
    x.beginPath(); x.moveTo(G4[0].x, G4[0].y); x.lineTo(G4[3].x, G4[3].y); x.strokeStyle = rgba(C.lin, .22); x.lineWidth = 1; x.stroke();
    if (kp > 0 || (kp === 0 && q > .5)) {
      const hx = kp === 0 ? G4[0].x : G4[kp - 1].x + (G4[kp].x - G4[kp - 1].x) * suave(q / .55);
      x.beginPath(); x.moveTo(G4[0].x, G4[0].y); x.lineTo(hx, G4[0].y); x.strokeStyle = rgba(C.vivo, .9); x.lineWidth = 2; x.stroke();
    }
    T.pipe.forEach((t, n) => {
      const y = kp > n || (kp === n && q > .5);
      if (kp === n && q > .5 && !quietoYa) halo(G4[n].x, G4[n].y, 26, C.vivo, .5 * luz * (1 - (q - .5)));
      x.beginPath(); x.arc(G4[n].x, G4[n].y, y ? 5.5 : 4, 0, 7); x.fillStyle = y ? rgba(C.vivo, 1) : C.bg; x.fill();
      if (!y) { x.strokeStyle = rgba(C.mut, .6); x.lineWidth = 1.3; x.stroke(); }
      texto(t, G4[n].x, G4[n].y + 18, y ? C.ink : C.mut, y ? 1 : .8, 12, y ? 600 : 500);
    });
    if (kp >= 0) {
      const de2: Pt = kp === 0 ? [cx, cy + g.R * .8] : [G4[kp - 1].x, G4[kp - 1].y];
      const ha: Pt = [G4[kp].x, G4[kp].y];
      const u4 = quietoYa ? 1 : suave(q / .55);
      const me2: Pt = kp === 0 ? [cx, G4[0].y - 20] : [(de2[0] + ha[0]) / 2, ha[1] - 26];
      const b4 = curva(de2, me2, ha, u4), tx = ses.billete || T.piensaQue;
      x.font = `600 13px ${LETRA}`; const tw = x.measureText(tx).width + 22, px = tope(b4[0], tw / 2 + 4, g.W - tw / 2 - 4);
      halo(px, b4[1] - 20, 46, C.vivo, .35 * luz);
      x.beginPath(); x.roundRect(px - tw / 2, b4[1] - 33, tw, 26, 13); x.fillStyle = rgba(C.vivo, 1); x.fill();
      x.textAlign = "center"; x.textBaseline = "middle"; x.fillStyle = C.o ? "#03110F" : "#FFFFFF"; x.fillText(tx, px, b4[1] - 19.5);
    }
  }
}

export const ANCHO_MARCO = 1080, ALTO_MARCO = 1350;

/** Imagen y vídeo: el mismo dibujo, siempre en oscuro, con su frase debajo (1080 × 1350). */
export function dibujarMarco(x: CanvasRenderingContext2D, ses: Sesion, i: number, q: number, reloj: number, vivo: boolean, T: Textos) {
  const IW = ANCHO_MARCO, IH = ALTO_MARCO, k = IW / 430, p = ses.P[i], C = paleta(true);
  x.fillStyle = C.bg; x.fillRect(0, 0, IW, IH);
  x.save(); x.setTransform(k, 0, 0, k, 0, 0);
  x.beginPath(); x.rect(0, 0, 430, 420); x.clip();
  pintar(x, ses, geometria(430, 420, ses), i, q, T, { pal: C, vivo, quieto: false, dormido: false, reloj: reloj || 0, giro: 0, fondo: true });
  x.restore();
  x.setTransform(k, 0, 0, k, 0, 0); x.textAlign = "left"; x.textBaseline = "alphabetic";
  x.fillStyle = "#F3F4F4"; x.font = `700 21px ${LETRA}`;
  const t = p.tipo === "pide" && p.que2 && q > .48 ? p.que2 : p.que;
  x.fillText(t.length > 38 ? `${t.slice(0, 37)}...` : t, 22, 452);
  x.fillStyle = "#9AA1A8"; x.font = `400 13px ${LETRA}`;
  const textoDe = (pp: Paso) => ("texto" in pp ? pp.texto : "");
  let kt = i; while (kt > 0 && !textoDe(ses.P[kt])) kt--;
  const pal = textoDe(ses.P[kt]).replace(/\n/g, " ").split(" ");
  let l = "", y = 474, cortado = false;
  for (let n = 0; n < pal.length; n++) {
    if (x.measureText(l + pal[n] + "...").width > 386) { if (y > 480) { cortado = true; break; } x.fillText(l, 22, y); y += 18; l = ""; }
    l += `${pal[n]} `;
  }
  x.fillText(l.trim() + (cortado ? "..." : ""), 22, y);
  x.fillText(`${T.fecha(ses.fecha)}, ${T.hora(p.a + (p.b - p.a) * q)} NY${vivo ? `, ${T.directo}` : ""}`, 22, 524);
  x.translate(430 - 22 - 81, 510); x.scale(81 / 999, 81 / 999); x.translate(2, -38);
  TRAZOS_MARCA.forEach((d2, n2) => { x.fillStyle = n2 === 2 ? "#4FA39D" : "#F3F4F4"; x.fill(new Path2D(d2)); });
  x.setTransform(1, 0, 0, 1, 0, 0);
}
