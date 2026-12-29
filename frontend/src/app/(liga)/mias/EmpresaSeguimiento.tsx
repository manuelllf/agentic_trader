"use client";

import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from "react";
import { useLocale, useTranslations } from "next-intl";
import { signo } from "@vennett/liga-dominio";
import { localeTag, normalizeLocale, type Locale } from "@/i18n/locale";
import { CabeceraApp } from "../_ui/CabeceraApp";
import { ErrorLiga } from "../_ui/ErrorLiga";
import { Hoja } from "../_ui/Hoja";
import { PuntosPaginador } from "../_ui/PuntosPaginador";
import { SelectorPeriodos } from "../_ui/GraficaRendimiento";
import { usePaginadorHorizontal } from "../_ui/usePaginadorHorizontal";
import { claseRetorno } from "../_ui/claseRetorno";
import { SegmentoLiga } from "../liga/SegmentoLiga";
import { IconoSeguimiento } from "./IconosSeguimiento";
import { nombreEmpresaCorto } from "./nombres";
import { etiquetaSector } from "../pantallas/_ui/formato";
import {
  getEmpresaSeguimiento,
  getSerieEmpresa,
  type ClaveMetricaEmpresa,
  type EmpresaFichaSeguimiento,
  type PuntoSerieEmpresa,
  type SerieEmpresaApi,
} from "./seguimientoApi";
import { recorteCalendario, type Periodo } from "@/lib/liga/grafica";
import { useCache } from "@/lib/liga/cache";
import {
  cifraPorcentajeSeguimiento, dolares, fechaCorta, hoyNY, numero, porcentajeSeguimiento, redondear,
} from "./seguimientoModelo";
import "./empresa.css";

export type PaginaPosicion = 0 | 1;

const REINTENTOS_HISTORIA_MS = [3_000, 6_000, 12_000] as const;
const NB = "\u00A0";
const ETIQUETA_CAMBIO: Record<Periodo, string> = {
  dia: "strategies_period_1d",
  semana: "strategies_period_1s",
  mes: "strategies_period_1m",
  ano: "strategies_period_1a",
  lustro: "strategies_period_5a",
  total: "seguimiento_emp_periodo_total",
};

type PuntoNum = { dia: string; cierre: number; ts: number };
type PuntoPrecio = { dia: string; cierre: number; hora?: string | null };
type InfoAbierta = { clave: string; titulo: string; texto: string; dato: string };

function aNumero(v: string | number | null | undefined): number | null {
  if (v == null || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function parseDia(ymd: string): number {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(ymd);
  if (!m) return Number.NaN;
  return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
}

function normalizarSerie(serie: readonly PuntoSerieEmpresa[] | null | undefined): PuntoNum[] {
  if (!serie || serie.length === 0) return [];
  const res: PuntoNum[] = [];
  for (const p of serie) {
    const cierre = aNumero(p.cierre);
    const ts = parseDia(p.dia);
    if (cierre !== null && cierre > 0 && Number.isFinite(ts)) {
      res.push({ dia: p.dia, cierre, ts });
    }
  }
  res.sort((a, b) => a.ts - b.ts);
  return res;
}

function normalizarSeriePrecio(serie: readonly PuntoSerieEmpresa[] | null | undefined): PuntoPrecio[] {
  return normalizarSerie(serie).map(({ dia, cierre }) => ({ dia, cierre }));
}

function esSerieEmpresa(v: unknown): v is SerieEmpresaApi {
  return typeof v === "object" && v !== null
    && Array.isArray((v as SerieEmpresaApi).d) && Array.isArray((v as SerieEmpresaApi).p);
}

function normalizarSerieApi(serie: SerieEmpresaApi): PuntoPrecio[] {
  const d = Array.isArray(serie.d) ? serie.d : [];
  const p = Array.isArray(serie.p) ? serie.p : [];
  const t = Array.isArray(serie.t) ? serie.t : [];
  const n = Math.min(d.length, p.length);
  const filas: { punto: PuntoPrecio; i: number }[] = [];
  for (let i = 0; i < n; i += 1) {
    const dia = d[i];
    const cierre = aNumero(p[i]);
    if (!dia || cierre === null || cierre <= 0) continue;
    const hora = t[i]?.trim() || null;
    filas.push({ punto: { dia, cierre, ...(hora ? { hora } : {}) }, i });
  }
  filas.sort((a, b) => (a.punto.dia < b.punto.dia ? -1 : a.punto.dia > b.punto.dia ? 1 : a.i - b.i));
  return filas.map((f) => f.punto);
}

function fmtFechaDia(ymd: string, locale: Locale, conAno = false): string {
  const ts = parseDia(ymd);
  if (!Number.isFinite(ts)) return ymd;
  const ano = Number(ymd.slice(0, 4));
  const mostrarAno = conAno || ano !== new Date().getFullYear();
  return new Intl.DateTimeFormat(localeTag(locale), {
    day: "numeric",
    month: "short",
    timeZone: "UTC",
    ...(mostrarAno ? { year: "numeric" as const } : {}),
  }).format(new Date(ts)).replace(".", "");
}

function fmtFechaEje(ymd: string, periodo: Periodo, locale: Locale): string {
  if (periodo === "lustro" || periodo === "total") {
    const ts = parseDia(ymd);
    if (!Number.isFinite(ts)) return ymd;
    return new Intl.DateTimeFormat(localeTag(locale), {
      month: "short",
      year: "numeric",
      timeZone: "UTC",
    }).format(new Date(ts)).replace(".", "");
  }
  return fechaCorta(ymd, locale);
}

function fmtPctSinSigno(valor: number, locale: Locale, decimales = 1): string {
  const cifra = cifraPorcentajeSeguimiento(valor, decimales, locale).replace(/^\+/, "");
  return locale === "en" ? `${cifra}%` : `${cifra}${NB}%`;
}

function fmtCapUsd(valor: number, locale: Locale): string {
  const abs = Math.abs(valor);
  const signo = (r: number) => (valor < 0 && r !== 0 ? "\u2212" : "");
  const decEn = abs >= 1e11 ? 0 : 1;
  if (abs >= 1e12) {
    const r = redondear(abs / 1e12, locale === "en" ? decEn : 2);
    return locale === "en"
      ? `${signo(r)}$${numero(r, decEn, locale)}T`
      : `${signo(r)}${numero(r, 2, locale)}${NB}B$`;
  }
  if (abs >= 1e9) {
    const r = redondear(abs / 1e9, locale === "en" ? decEn : 1);
    return locale === "en"
      ? `${signo(r)}$${numero(r, decEn, locale)}B`
      : `${signo(r)}${numero(r, 1, locale)}${NB}mil${NB}M$`;
  }
  if (abs >= 1e6) {
    const r = redondear(abs / 1e6, locale === "en" ? decEn : 0);
    return locale === "en"
      ? `${signo(r)}$${numero(r, decEn, locale)}M`
      : `${signo(r)}${numero(r, 0, locale)}${NB}M$`;
  }
  const r = redondear(abs, 0);
  return `${signo(r)}${dolares(r, locale, 0)}`;
}

function esEmpresaFicha(v: unknown): v is EmpresaFichaSeguimiento {
  return typeof v === "object" && v !== null && "ticker" in v && "historia" in v && "metricas" in v;
}

const ICO_FLECHA_SUBE = (
  <svg viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.8"
    strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M6 9.5V2.5M2.5 6 6 2.5 9.5 6" />
  </svg>
);

const ICO_FLECHA_BAJA = (
  <svg viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.8"
    strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M6 2.5v7M9.5 6 6 9.5 2.5 6" />
  </svg>
);

/** Carga de empresa con reintentos silenciosos (3, 6 y 12 s) solo mientras historia === "cargando". */
export function useEmpresaSeguimiento(ticker: string | null) {
  const [datos, setDatos] = useState<EmpresaFichaSeguimiento | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [cargando, setCargando] = useState(Boolean(ticker));
  const [intento, setIntento] = useState(0);
  const tickerNorm = ticker ? ticker.trim().toUpperCase() : null;

  useEffect(() => {
    if (!tickerNorm) return;
    let cancelado = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const ctrl = new AbortController();

    const programarSiguiente = (nReintento: number) => {
      if (nReintento < REINTENTOS_HISTORIA_MS.length) {
        timer = setTimeout(() => { void pedir(nReintento + 1); }, REINTENTOS_HISTORIA_MS[nReintento]!);
      } else {
        setDatos((prev) => (prev && prev.ticker.toUpperCase() === tickerNorm && prev.historia === "cargando"
          ? { ...prev, historia: "no_disponible" }
          : prev));
      }
    };

    const pedir = async (nReintento: number) => {
      if (nReintento === 0) {
        setCargando(true);
        setError(null);
      }
      let res: EmpresaFichaSeguimiento | string;
      try {
        res = await getEmpresaSeguimiento(tickerNorm, ctrl.signal);
      } catch {
        if (cancelado || ctrl.signal.aborted) return;
        if (nReintento === 0) {
          setDatos(null);
          setError("");
          setCargando(false);
        } else {
          programarSiguiente(nReintento);
        }
        return;
      }
      if (cancelado || ctrl.signal.aborted) return;
      if (typeof res === "string") {
        if (nReintento === 0) {
          setDatos(null);
          setError(res);
          setCargando(false);
        } else {
          programarSiguiente(nReintento);
        }
        return;
      }
      if (!esEmpresaFicha(res)) {
        if (nReintento === 0) {
          setDatos(null);
          setError("");
          setCargando(false);
        } else {
          programarSiguiente(nReintento);
        }
        return;
      }
      const historiaFinal = res.historia === "cargando" && nReintento >= REINTENTOS_HISTORIA_MS.length
        ? "no_disponible"
        : res.historia;
      setDatos(historiaFinal === res.historia ? res : { ...res, historia: historiaFinal });
      setError(null);
      setCargando(false);
      if (res.historia === "cargando" && nReintento < REINTENTOS_HISTORIA_MS.length) {
        programarSiguiente(nReintento);
      }
    };

    void pedir(0);
    return () => {
      cancelado = true;
      ctrl.abort();
      if (timer !== null) clearTimeout(timer);
    };
  }, [tickerNorm, intento]);

  const reintentar = () => setIntento((v) => v + 1);
  const datosDelTicker = datos && datos.ticker.toUpperCase() === tickerNorm ? datos : null;
  return { datos: datosDelTicker, error, cargando: cargando && !datosDelTicker, reintentar };
}

function GraficaEmpresa({
  nombre,
  serie,
  periodo,
  onPeriodo,
  cargando,
  error,
  onReintentar,
}: {
  nombre: string;
  serie: readonly PuntoPrecio[];
  periodo: Periodo;
  onPeriodo: (p: Periodo) => void;
  cargando: boolean;
  error: string | null;
  onReintentar: () => void;
}) {
  const t = useTranslations();
  const locale = normalizeLocale(useLocale()) ?? "es";
  const zonaRef = useRef<HTMLDivElement | null>(null);
  const [idxActivo, setIdxActivo] = useState<number | null>(null);
  const [fracActiva, setFracActiva] = useState<number>(1);
  const selector = (
    <SelectorPeriodos
      valor={periodo}
      onElegir={(p) => { setIdxActivo(null); onPeriodo(p); }}
      etiquetaGrupo={t("seguimiento_emp_periodo_aria")}
    />
  );

  if (error !== null) {
    return (
      <div className="em-graf-wrap">
        <div className="mi-curva">
          <div className="sg-graf-error" role="alert">
            <p>{error || t("seguimiento_curva_error")}</p>
            <button type="button" className="sg-graf-reintentar" onClick={onReintentar}>
              {t("seguimiento_reintentar")}
            </button>
          </div>
          <div className="sg-fechas" aria-hidden="true"><span /><span /></div>
        </div>
        {selector}
      </div>
    );
  }

  if (serie.length < 2) {
    return (
      <div className="em-graf-wrap">
        <div className="mi-curva">
          {cargando
            ? <span className="esqueleto-bloque em-graf-esq" role="status" aria-label={t("seguimiento_emp_cargando_historia")} />
            : <p className="mi-curva-vacia">{t("seguimiento_sin_datos_curva")}</p>}
          {cargando && <div className="sg-fechas" aria-hidden="true"><span /><span /></div>}
        </div>
        {selector}
      </div>
    );
  }

  const vals = serie.map((p) => p.cierre);
  const loReal = Math.min(...vals);
  const hiReal = Math.max(...vals);
  let lo = loReal;
  let hi = hiReal;
  if (hi - lo < 0.05) { lo -= 1; hi += 1; }
  const W = 320;
  const H = 184;
  const PAD_TOP = 26;
  const PAD_BOT = 28;
  const x = (i: number) => (i / Math.max(1, serie.length - 1)) * W;
  const y = (v: number) => PAD_TOP + ((hi - v) / (hi - lo)) * (H - PAD_TOP - PAD_BOT);
  const dLinea = serie.map((p, i) => `${i ? "L" : "M"}${x(i).toFixed(1)} ${y(p.cierre).toFixed(1)}`).join("");
  const dArea = `${dLinea}L${W} ${H}L0 ${H}Z`;
  const ladoMax = serie[0]!.cierre < serie[serie.length - 1]!.cierre ? "izq" : "der";
  const ladoMin = serie[0]!.cierre > serie[serie.length - 1]!.cierre ? "izq" : "der";
  const gradId = `em-grad-${periodo}-${nombre.replace(/[^a-z0-9]/gi, "").slice(0, 12)}`;

  const desdeEvento = (clientX: number) => {
    const el = zonaRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0) return;
    const frac = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    setFracActiva(frac);
    setIdxActivo(Math.round(frac * (serie.length - 1)));
  };

  const ocultar = () => setIdxActivo(null);

  const alPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    if (e.pointerType !== "mouse" && e.currentTarget.setPointerCapture) {
      try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* noop */ }
    }
    desdeEvento(e.clientX);
  };

  const alPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.pointerType === "mouse" || e.buttons > 0 || idxActivo !== null) {
      e.stopPropagation();
      desdeEvento(e.clientX);
    }
  };

  const alKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    const base = idxActivo ?? serie.length - 1;
    let next: number | null = null;
    if (e.key === "Escape") { e.preventDefault(); ocultar(); return; }
    if (e.key === "ArrowLeft") next = Math.max(0, base - 1);
    else if (e.key === "ArrowRight") next = Math.min(serie.length - 1, base + 1);
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = serie.length - 1;
    if (next !== null) {
      e.preventDefault();
      e.stopPropagation();
      setIdxActivo(next);
      setFracActiva(next / Math.max(1, serie.length - 1));
    }
  };

  const punto = idxActivo !== null ? serie[idxActivo] ?? null : null;
  const etiquetaPunto = (p: PuntoPrecio) => (
    periodo === "dia" && p.hora ? p.hora : fmtFechaDia(p.dia, locale, true)
  );
  const ejeIzq = periodo === "dia" && serie[0]!.hora ? serie[0]!.hora : fmtFechaEje(serie[0]!.dia, periodo, locale);
  const ejeDer = periodo === "dia" && serie[serie.length - 1]!.hora
    ? serie[serie.length - 1]!.hora
    : fmtFechaEje(serie[serie.length - 1]!.dia, periodo, locale);

  return (
    <div className="em-graf-wrap">
      <div className={`mi-curva${cargando ? " atenuada" : ""}`}>
        <div className="mi-curva-zona">
          <div
            ref={zonaRef}
            className={`mi-curva-svg${punto ? " viendo" : ""}`}
            tabIndex={0}
            role="slider"
            aria-label={t("seguimiento_emp_graf_aria", { nombre })}
            aria-valuemin={0}
            aria-valuemax={serie.length - 1}
            aria-valuenow={idxActivo ?? serie.length - 1}
            aria-valuetext={punto ? `${etiquetaPunto(punto)}, ${dolares(punto.cierre, locale)}` : undefined}
            onPointerDown={alPointerDown}
            onPointerMove={alPointerMove}
            onPointerUp={ocultar}
            onPointerLeave={ocultar}
            onPointerCancel={ocultar}
            onTouchStart={(e) => e.stopPropagation()}
            onBlur={ocultar}
            onFocus={() => {
              if (idxActivo === null) {
                setIdxActivo(serie.length - 1);
                setFracActiva(1);
              }
            }}
            onKeyDown={alKeyDown}
          >
            <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-hidden="true">
              <defs>
                <linearGradient id={gradId} gradientUnits="userSpaceOnUse" x1="0" y1={PAD_TOP} x2="0" y2={H}>
                  <stop offset="0" style={{ stopColor: "var(--mi-linea)" }} stopOpacity="0.18" />
                  <stop offset="1" style={{ stopColor: "var(--mi-linea)" }} stopOpacity="0" />
                </linearGradient>
              </defs>
              {[0, 1, 2, 3].map((k) => {
                const gy = PAD_TOP + (k / 3) * (H - PAD_TOP - PAD_BOT);
                return <line key={k} className="sg-rejilla" x1="0" x2={W} y1={gy} y2={gy} vectorEffect="non-scaling-stroke" />;
              })}
              <path d={dArea} fill={`url(#${gradId})`} />
              <path d={dLinea} className="sg-linea propia" vectorEffect="non-scaling-stroke" />
            </svg>
            <span className={`sg-chip max ${ladoMax} num`} aria-hidden="true">{dolares(hiReal, locale)}</span>
            {hiReal !== loReal && (
              <span className={`sg-chip min ${ladoMin} num`} aria-hidden="true">{dolares(loReal, locale)}</span>
            )}
            <span className="sg-guia" aria-hidden="true" style={{ left: `${(fracActiva * 100).toFixed(2)}%` }} />
            <span
              className="sg-punto"
              aria-hidden="true"
              style={{
                left: `${(fracActiva * 100).toFixed(2)}%`,
                top: punto ? `${((y(punto.cierre) * 100) / H).toFixed(2)}%` : "50%",
              }}
            />
          </div>
          <div className="sg-lectura" role="status" aria-live="polite" style={{ opacity: punto ? 1 : 0 }}>
            <p className="sg-lectura-fecha">{punto ? etiquetaPunto(punto) : ""}</p>
            <p className="sg-lectura-precio num">{punto ? dolares(punto.cierre, locale) : ""}</p>
          </div>
        </div>
        <div className="sg-fechas" aria-hidden="true">
          <span>{ejeIzq}</span>
          <span>{ejeDer}</span>
        </div>
      </div>
      {selector}
    </div>
  );
}

/** Contenido de la ficha de empresa (compartido por lista de vigilancia y pestaña Empresa de posición). */
export function ContenidoEmpresa({
  empresa,
  cargando,
  error,
  onReintentar,
  escritorio,
  mostrarTituloDesk = false,
  precioVivo,
}: {
  empresa: EmpresaFichaSeguimiento | null;
  cargando: boolean;
  error: string | null;
  onReintentar: () => void;
  escritorio: boolean;
  mostrarTituloDesk?: boolean;
  /** Precio vivo de la posición o la lista; `null` si no hay precio vivo ahora mismo. */
  precioVivo?: string | number | null;
}) {
  const t = useTranslations();
  const locale = normalizeLocale(useLocale()) ?? "es";
  const [periodo, setPeriodo] = useState<Periodo>("dia");
  const [verMas, setVerMas] = useState(false);
  const [info, setInfo] = useState<InfoAbierta | null>(null);
  const [popPos, setPopPos] = useState<{ left: number; top: number }>({ left: 16, top: 80 });
  const [ultimaCurva, setUltimaCurva] = useState<{ clave: string; puntos: PuntoPrecio[] } | null>(null);
  const popRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);

  const ticker = empresa?.ticker?.trim().toUpperCase() ?? null;
  const serieDiaria = useMemo(
    () => (empresa && empresa.historia === "lista" ? normalizarSeriePrecio(empresa.serie) : []),
    [empresa],
  );
  const puedeGrafica = Boolean(empresa) && empresa!.historia === "lista" && serieDiaria.length >= 2;
  const perApi: "dia" | "total" | null = periodo === "dia" ? "dia" : periodo === "total" ? "total" : null;
  const serieHook = useCache<SerieEmpresaApi | string>(
    puedeGrafica && ticker && perApi ? `seguimiento:empresa-serie:${ticker}:${perApi}` : null,
    (senal) => getSerieEmpresa(ticker as string, perApi as "dia" | "total", senal),
    60_000,
  );
  const serieApi = useMemo<PuntoPrecio[] | null>(
    () => (serieHook.datos && typeof serieHook.datos === "object" && esSerieEmpresa(serieHook.datos)
      ? normalizarSerieApi(serieHook.datos)
      : null),
    [serieHook.datos],
  );
  const cargandoRemoto = Boolean(puedeGrafica && perApi) && serieHook.cargando;
  const errorRemoto = perApi && puedeGrafica
    ? (typeof serieHook.datos === "string"
      ? (serieHook.datos || t("seguimiento_curva_error"))
      : serieHook.fallo ? t("seguimiento_curva_error") : null)
    : null;
  const serieHoy = useCache<SerieEmpresaApi | string>(
    puedeGrafica && ticker ? `seguimiento:empresa-serie:${ticker}:dia` : null,
    (senal) => getSerieEmpresa(ticker as string, "dia", senal),
    60_000,
  );
  const ultimaSesion = esSerieEmpresa(serieHoy.datos) ? serieHoy.datos.sesion : null;
  const precioLive = precioVivo !== undefined ? aNumero(precioVivo) : aNumero(empresa?.precio);
  const precioEfectivo = precioLive ?? aNumero(empresa?.precio);
  // Sin mercado abierto hoy, el servidor rellena el precio con el último cierre: manda el día de la sesión.
  const sesionPasada = ultimaSesion !== null && ultimaSesion < hoyNY() ? ultimaSesion : null;
  const esCierrePasado = precioLive === null || sesionPasada !== null;
  const puntosPeriodo = useMemo<PuntoPrecio[]>(() => {
    if (!puedeGrafica || !empresa) return [];
    if (periodo === "dia" || periodo === "total") return serieApi ?? [];
    return recorteCalendario(serieDiaria, periodo).map((p) => ({ dia: p.dia, cierre: p.cierre }));
  }, [puedeGrafica, empresa, periodo, serieApi, serieDiaria]);
  const puntosConPrecio = useMemo(() => {
    if (puntosPeriodo.length === 0 || precioEfectivo === null) return puntosPeriodo;
    const ultimo = puntosPeriodo[puntosPeriodo.length - 1]!;
    return [...puntosPeriodo.slice(0, -1), { ...ultimo, cierre: precioEfectivo }];
  }, [puntosPeriodo, precioEfectivo]);
  const claveCurva = `${ticker ?? ""}:${periodo}`;
  const puntosMostrados = cargandoRemoto
    ? (ultimaCurva && ultimaCurva.clave.startsWith(`${ticker ?? ""}:`) ? ultimaCurva.puntos : [])
    : puntosConPrecio;
  if (!cargandoRemoto && errorRemoto === null && puntosConPrecio.length >= 2
    && (ultimaCurva?.clave !== claveCurva || ultimaCurva.puntos !== puntosConPrecio)) {
    setUltimaCurva({ clave: claveCurva, puntos: puntosConPrecio });
  }

  // Cierra el popover de escritorio al pulsar fuera, hacer scroll o pulsar Escape.
  useEffect(() => {
    if (!info || !escritorio) return;
    const alPointer = (e: PointerEvent) => {
      const target = e.target as Element | null;
      if (popRef.current?.contains(target) || target?.closest?.(".em-q")) return;
      setInfo(null);
    };
    const alKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        setInfo(null);
        triggerRef.current?.focus({ preventScroll: true });
      }
    };
    const alScroll = () => setInfo(null);
    document.addEventListener("pointerdown", alPointer);
    document.addEventListener("keydown", alKey);
    window.addEventListener("scroll", alScroll, { passive: true });
    return () => {
      document.removeEventListener("pointerdown", alPointer);
      document.removeEventListener("keydown", alKey);
      window.removeEventListener("scroll", alScroll);
    };
  }, [info, escritorio]);

  if (cargando) {
    return (
      <div className="em-empresa" role="status" aria-live="polite">
        <span className="sr-only">{t("seguimiento_cargando")}</span>
        <div aria-hidden="true">
          <span className="esqueleto-bloque em-esq-linea corta" />
          <span className="esqueleto-bloque em-esq-precio" />
          <span className="esqueleto-bloque em-graf-esq" style={{ marginTop: 16 }} />
          <div className="em-bloque" style={{ marginTop: 24 }}>
            <span className="esqueleto-bloque em-esq-linea corta" />
            <span className="esqueleto-bloque em-esq-linea" />
            <span className="esqueleto-bloque em-esq-linea" />
          </div>
        </div>
      </div>
    );
  }

  if (error !== null || !empresa) {
    return (
      <ErrorLiga
        titulo={t("seguimiento_emp_error_t")}
        mensaje={error || t("mias_error_texto")}
        accion={{ texto: t("seguimiento_reintentar"), onClick: onReintentar }}
      />
    );
  }

  const nombreCorto = nombreEmpresaCorto(empresa.corto, empresa.nombre, empresa.ticker);
  const sector = empresa.sector?.trim() ? etiquetaSector(empresa.sector.trim(), t) : "";
  const precio = precioEfectivo
    ?? (puntosConPrecio.length > 0 ? puntosConPrecio[puntosConPrecio.length - 1]!.cierre : null);
  const cambioPeriodo = puntosConPrecio.length >= 2
    ? ((puntosConPrecio[puntosConPrecio.length - 1]!.cierre / puntosConPrecio[0]!.cierre) - 1) * 100
    : null;
  const tonoCambio = claseRetorno(cambioPeriodo, 1);
  const fechaCierre = sesionPasada ?? empresa.precio_dia
    ?? (puntosConPrecio.length > 0 ? puntosConPrecio[puntosConPrecio.length - 1]!.dia : null);
  const periodoCambio = t(ETIQUETA_CAMBIO[periodo]);

  const partesPrecio = (() => {
    if (precio === null) return null;
    const formateado = numero(precio, 2, locale);
    const sep = locale === "en" ? "." : ",";
    const i = formateado.lastIndexOf(sep);
    return i >= 0
      ? { ent: formateado.slice(0, i), dec: formateado.slice(i) }
      : { ent: formateado, dec: "" };
  })();

  const abrirInfo = (item: InfoAbierta, el: HTMLButtonElement) => {
    if (info?.clave === item.clave) {
      setInfo(null);
      return;
    }
    triggerRef.current = el;
    if (escritorio) {
      const anchor = el.closest(".em-fila, .em-rango-cab") ?? el;
      const r = el.getBoundingClientRect();
      const ar = anchor.getBoundingClientRect();
      const pw = 300;
      const ph = 150;
      const left = Math.max(16, Math.min(window.innerWidth - pw - 16, r.left + r.width / 2 - pw / 2));
      const top = ar.bottom + 6 + ph > window.innerHeight - 16
        ? Math.max(16, ar.top - ph - 6)
        : ar.bottom + 6;
      setPopPos({ left, top });
    }
    setInfo(item);
  };

  const botonQ = (item: InfoAbierta, etiqueta: string) => (
    <button
      type="button"
      className="em-q"
      aria-label={t("seguimiento_emp_que_es", { etiqueta })}
      aria-expanded={info?.clave === item.clave}
      onClick={(e) => { e.stopPropagation(); abrirInfo(item, e.currentTarget); }}
    >
      <span className="em-q-circ" aria-hidden="true">?</span>
    </button>
  );

  const metrica = (clave: ClaveMetricaEmpresa) => {
    const m = empresa.metricas?.[clave];
    return {
      valor: aNumero(m?.valor),
      sector: aNumero(m?.sector),
    };
  };
  const bpaVal = metrica("beneficio_accion").valor;
  const rentable = bpaVal === null ? true : bpaVal > 0;

  const conSectorDato = (mediana: number | null, fmt: (v: number) => string) =>
    mediana !== null ? t("seguimiento_emp_sector_dato", { valor: fmt(mediana) }) : "";

  const fila = ({
    clave,
    etiqueta,
    valorTexto,
    subTexto,
    infoItem,
  }: {
    clave: string;
    etiqueta: string;
    valorTexto: string;
    subTexto?: string;
    infoItem: InfoAbierta;
  }) => (
    <li key={clave} className="em-fila">
      <div className="em-fila-main">
        <div className="em-fila-izq">
          <span className="em-fila-nom">{etiqueta}</span>
          {botonQ(infoItem, etiqueta)}
        </div>
        <b className="em-fila-val num">{valorTexto}</b>
      </div>
      {subTexto && (
        <div className="em-fila-sub">
          <span className="em-sub-txt">{subTexto}</span>
        </div>
      )}
    </li>
  );

  // 1. Notas de Vennett (0 a 100, gratuitas para todos, sin nombrar el motor interno).
  const notasDef: readonly { key: "negocio" | "precio" | "deuda" | "pronto"; label: string; desc: string }[] = [
    { key: "negocio", label: t("seguimiento_emp_nota_negocio"), desc: t("seguimiento_emp_nota_negocio_d") },
    { key: "precio", label: t("seguimiento_emp_nota_precio"), desc: t("seguimiento_emp_nota_precio_d") },
    { key: "deuda", label: t("seguimiento_emp_nota_deuda"), desc: t("seguimiento_emp_nota_deuda_d") },
    { key: "pronto", label: t("seguimiento_emp_nota_pronto"), desc: t("seguimiento_emp_nota_pronto_d") },
  ];
  const notasFilas = empresa.notas
    ? notasDef
      .map((n) => ({ ...n, valor: aNumero(empresa.notas?.[n.key]) }))
      .filter((n): n is typeof n & { valor: number } => n.valor !== null)
    : [];

  // 2. Cotización (rango 52 semanas, medias 50 y 200, beta).
  const rangoMin = aNumero(empresa.rango?.minimo);
  const rangoMax = aNumero(empresa.rango?.maximo);
  const rangoPosRaw = aNumero(empresa.rango?.posicion_pct);
  const rangoPos = rangoPosRaw !== null ? Math.max(0, Math.min(100, rangoPosRaw)) : null;
  const hayRango = rangoMin !== null && rangoMax !== null && rangoMax > rangoMin && rangoPos !== null;

  const media50 = aNumero(empresa.medias?.media_50);
  const dif50 = aNumero(empresa.medias?.dif_50_pct);
  const media200 = aNumero(empresa.medias?.media_200);
  const dif200 = aNumero(empresa.medias?.dif_200_pct);
  const beta = metrica("beta").valor;

  const filasCotizacion: ReactNode[] = [];
  if (media50 !== null && dif50 !== null) {
    filasCotizacion.push(fila({
      clave: "sma50",
      etiqueta: t("seguimiento_emp_sma50"),
      valorTexto: porcentajeSeguimiento(dif50, 1, locale),
      subTexto: t("seguimiento_emp_sma50_sub", { valor: dolares(media50, locale) }),
      infoItem: {
        clave: "sma50",
        titulo: t("seguimiento_emp_sma50_t"),
        texto: t(dif50 >= 0 ? "seguimiento_emp_sma50_encima" : "seguimiento_emp_sma50_debajo", {
          pct: fmtPctSinSigno(Math.abs(dif50), locale, 1),
        }),
        dato: t("seguimiento_emp_sma50_sub", { valor: dolares(media50, locale) }),
      },
    }));
  }
  if (media200 !== null && dif200 !== null) {
    filasCotizacion.push(fila({
      clave: "sma200",
      etiqueta: t("seguimiento_emp_sma200"),
      valorTexto: porcentajeSeguimiento(dif200, 1, locale),
      subTexto: t("seguimiento_emp_sma200_sub", { valor: dolares(media200, locale) }),
      infoItem: {
        clave: "sma200",
        titulo: t("seguimiento_emp_sma200_t"),
        texto: t(dif200 >= 0 ? "seguimiento_emp_sma200_encima" : "seguimiento_emp_sma200_debajo", {
          pct: fmtPctSinSigno(Math.abs(dif200), locale, 1),
        }),
        dato: t("seguimiento_emp_sma200_sub", { valor: dolares(media200, locale) }),
      },
    }));
  }
  if (beta !== null) {
    const betaSub = beta < 0.85
      ? t("seguimiento_emp_beta_menos")
      : beta > 1.15 ? t("seguimiento_emp_beta_mas") : t("seguimiento_emp_beta_igual");
    const betaTxt = signo(beta, 2, locale).replace(/^\+/, "");
    const betaDesc = beta < 0.85
      ? t("seguimiento_emp_beta_d_menos", { valor: betaTxt })
      : beta > 1.15
        ? t("seguimiento_emp_beta_d_mas", { valor: betaTxt })
        : t("seguimiento_emp_beta_d_igual", { valor: betaTxt });
    filasCotizacion.push(fila({
      clave: "beta",
      etiqueta: t("seguimiento_emp_beta"),
      valorTexto: betaTxt,
      subTexto: betaSub,
      infoItem: {
        clave: "beta",
        titulo: t("seguimiento_emp_beta"),
        texto: betaDesc,
        dato: t("seguimiento_emp_beta_nota"),
      },
    }));
  }

  // 3. Fundamental agrupado: Precio y beneficios, Negocio, Deuda, Dividendo.
  const grupoPrecio: ReactNode[] = [];
  const mPer = metrica("per");
  if (rentable && mPer.valor !== null && mPer.valor > 0) {
    const valTxt = numero(mPer.valor, 1, locale);
    grupoPrecio.push(fila({
      clave: "per",
      etiqueta: t("seguimiento_emp_per"),
      valorTexto: valTxt,
      subTexto: mPer.sector !== null ? t("seguimiento_emp_sector_med", { valor: numero(mPer.sector, 1, locale) }) : undefined,
      infoItem: {
        clave: "per",
        titulo: t("seguimiento_emp_per"),
        texto: t("seguimiento_emp_per_d", { nombre: nombreCorto, valor: valTxt }),
        dato: conSectorDato(mPer.sector, (v) => numero(v, 1, locale)),
      },
    }));
  }
  const mPerF = metrica("per_previsto");
  if (rentable && mPerF.valor !== null && mPerF.valor > 0) {
    const valTxt = numero(mPerF.valor, 1, locale);
    grupoPrecio.push(fila({
      clave: "per_previsto",
      etiqueta: t("seguimiento_emp_per_previsto"),
      valorTexto: valTxt,
      subTexto: mPerF.sector !== null ? t("seguimiento_emp_sector_med", { valor: numero(mPerF.sector, 1, locale) }) : undefined,
      infoItem: {
        clave: "per_previsto",
        titulo: t("seguimiento_emp_per_previsto"),
        texto: t("seguimiento_emp_per_previsto_d", { valor: valTxt }),
        dato: conSectorDato(mPerF.sector, (v) => numero(v, 1, locale)),
      },
    }));
  }
  const mPb = metrica("valor_contable");
  if (mPb.valor !== null) {
    const valTxt = numero(mPb.valor, 1, locale);
    grupoPrecio.push(fila({
      clave: "valor_contable",
      etiqueta: t("seguimiento_emp_valor_contable"),
      valorTexto: valTxt,
      subTexto: mPb.sector !== null ? t("seguimiento_emp_sector_med", { valor: numero(mPb.sector, 1, locale) }) : undefined,
      infoItem: {
        clave: "valor_contable",
        titulo: t("seguimiento_emp_valor_contable"),
        texto: t("seguimiento_emp_valor_contable_d", { nombre: nombreCorto, valor: valTxt }),
        dato: conSectorDato(mPb.sector, (v) => numero(v, 1, locale)),
      },
    }));
  }

  const grupoNegocio: ReactNode[] = [];
  const mMn = metrica("margen_neto");
  if (mMn.valor !== null) {
    const valTxt = fmtPctSinSigno(mMn.valor, locale, 1);
    grupoNegocio.push(fila({
      clave: "margen_neto",
      etiqueta: t("seguimiento_emp_margen_neto"),
      valorTexto: valTxt,
      subTexto: mMn.sector !== null ? t("seguimiento_emp_sector_med", { valor: fmtPctSinSigno(mMn.sector, locale, 1) }) : undefined,
      infoItem: {
        clave: "margen_neto",
        titulo: t("seguimiento_emp_margen_neto"),
        texto: t(mMn.valor >= 0 ? "seguimiento_emp_margen_neto_pos_d" : "seguimiento_emp_margen_neto_neg_d", {
          nombre: nombreCorto,
          valor: valTxt,
        }),
        dato: conSectorDato(mMn.sector, (v) => fmtPctSinSigno(v, locale, 1)),
      },
    }));
  }
  const mRoe = metrica("roe");
  if (mRoe.valor !== null) {
    const valTxt = fmtPctSinSigno(mRoe.valor, locale, 1);
    grupoNegocio.push(fila({
      clave: "roe",
      etiqueta: t("seguimiento_emp_roe"),
      valorTexto: valTxt,
      subTexto: mRoe.sector !== null ? t("seguimiento_emp_sector_med", { valor: fmtPctSinSigno(mRoe.sector, locale, 1) }) : undefined,
      infoItem: {
        clave: "roe",
        titulo: t("seguimiento_emp_roe"),
        texto: t("seguimiento_emp_roe_d", { nombre: nombreCorto, valor: valTxt }),
        dato: conSectorDato(mRoe.sector, (v) => fmtPctSinSigno(v, locale, 1)),
      },
    }));
  }
  const mCv = metrica("crecimiento_ventas");
  if (mCv.valor !== null) {
    const valTxt = porcentajeSeguimiento(mCv.valor, 1, locale);
    grupoNegocio.push(fila({
      clave: "crecimiento_ventas",
      etiqueta: t("seguimiento_emp_crecimiento_ventas"),
      valorTexto: valTxt,
      subTexto: mCv.sector !== null ? t("seguimiento_emp_sector_med", { valor: porcentajeSeguimiento(mCv.sector, 1, locale) }) : undefined,
      infoItem: {
        clave: "crecimiento_ventas",
        titulo: t("seguimiento_emp_crecimiento_ventas"),
        texto: t("seguimiento_emp_crecimiento_ventas_d", { nombre: nombreCorto, valor: valTxt }),
        dato: conSectorDato(mCv.sector, (v) => porcentajeSeguimiento(v, 1, locale)),
      },
    }));
  }

  const grupoDeuda: ReactNode[] = [];
  const mDe = metrica("deuda_capital");
  if (mDe.valor !== null) {
    const valTxt = fmtPctSinSigno(mDe.valor, locale, 0);
    grupoDeuda.push(fila({
      clave: "deuda_capital",
      etiqueta: t("seguimiento_emp_deuda_capital"),
      valorTexto: valTxt,
      subTexto: mDe.sector !== null ? t("seguimiento_emp_sector_med", { valor: fmtPctSinSigno(mDe.sector, locale, 0) }) : undefined,
      infoItem: {
        clave: "deuda_capital",
        titulo: t("seguimiento_emp_deuda_capital"),
        texto: t("seguimiento_emp_deuda_capital_d", { valor: valTxt, num: numero(mDe.valor, 0, locale) }),
        dato: conSectorDato(mDe.sector, (v) => fmtPctSinSigno(v, locale, 0)),
      },
    }));
  }
  const mLiq = metrica("liquidez");
  if (mLiq.valor !== null) {
    const valTxt = numero(mLiq.valor, 2, locale);
    grupoDeuda.push(fila({
      clave: "liquidez",
      etiqueta: t("seguimiento_emp_liquidez"),
      valorTexto: valTxt,
      subTexto: mLiq.sector !== null ? t("seguimiento_emp_sector_med", { valor: numero(mLiq.sector, 2, locale) }) : undefined,
      infoItem: {
        clave: "liquidez",
        titulo: t("seguimiento_emp_liquidez"),
        texto: t("seguimiento_emp_liquidez_d", { valor: valTxt }),
        dato: conSectorDato(mLiq.sector, (v) => numero(v, 2, locale)),
      },
    }));
  }

  const grupoDividendo: ReactNode[] = [];
  const mDiv = metrica("dividendo");
  if (mDiv.valor !== null && mDiv.valor > 0) {
    const valTxt = fmtPctSinSigno(mDiv.valor, locale, 1);
    grupoDividendo.push(fila({
      clave: "dividendo",
      etiqueta: t("seguimiento_emp_dividendo"),
      valorTexto: valTxt,
      subTexto: mDiv.sector !== null ? t("seguimiento_emp_sector_med", { valor: fmtPctSinSigno(mDiv.sector, locale, 1) }) : undefined,
      infoItem: {
        clave: "dividendo",
        titulo: t("seguimiento_emp_dividendo"),
        texto: t("seguimiento_emp_dividendo_d", { nombre: nombreCorto, valor: valTxt }),
        dato: conSectorDato(mDiv.sector, (v) => fmtPctSinSigno(v, locale, 1)),
      },
    }));
  }
  const mRep = metrica("reparto");
  if (mRep.valor !== null && mRep.valor > 0) {
    const valTxt = fmtPctSinSigno(mRep.valor, locale, 0);
    grupoDividendo.push(fila({
      clave: "reparto",
      etiqueta: t("seguimiento_emp_reparto"),
      valorTexto: valTxt,
      subTexto: mRep.sector !== null ? t("seguimiento_emp_sector_med", { valor: fmtPctSinSigno(mRep.sector, locale, 0) }) : undefined,
      infoItem: {
        clave: "reparto",
        titulo: t("seguimiento_emp_reparto"),
        texto: t("seguimiento_emp_reparto_d", { nombre: nombreCorto, valor: valTxt }),
        dato: conSectorDato(mRep.sector, (v) => fmtPctSinSigno(v, locale, 0)),
      },
    }));
  }

  // 4. Extras bajo "Ver más datos".
  const extras: ReactNode[] = [];
  const mCap = metrica("capitalizacion").valor;
  if (mCap !== null && mCap > 0) {
    const valTxt = fmtCapUsd(mCap, locale);
    extras.push(fila({
      clave: "capitalizacion",
      etiqueta: t("seguimiento_emp_capitalizacion"),
      valorTexto: valTxt,
      infoItem: {
        clave: "capitalizacion",
        titulo: t("seguimiento_emp_capitalizacion"),
        texto: t("seguimiento_emp_capitalizacion_d", { nombre: nombreCorto, valor: valTxt }),
        dato: "",
      },
    }));
  }
  const mMb = metrica("margen_bruto").valor;
  if (mMb !== null) {
    const valTxt = fmtPctSinSigno(mMb, locale, 1);
    extras.push(fila({
      clave: "margen_bruto",
      etiqueta: t("seguimiento_emp_margen_bruto"),
      valorTexto: valTxt,
      infoItem: {
        clave: "margen_bruto",
        titulo: t("seguimiento_emp_margen_bruto"),
        texto: t("seguimiento_emp_margen_bruto_d", { valor: valTxt }),
        dato: "",
      },
    }));
  }
  const mMo = metrica("margen_operativo").valor;
  if (mMo !== null) {
    const valTxt = fmtPctSinSigno(mMo, locale, 1);
    extras.push(fila({
      clave: "margen_operativo",
      etiqueta: t("seguimiento_emp_margen_operativo"),
      valorTexto: valTxt,
      infoItem: {
        clave: "margen_operativo",
        titulo: t("seguimiento_emp_margen_operativo"),
        texto: t("seguimiento_emp_margen_operativo_d", { valor: valTxt }),
        dato: "",
      },
    }));
  }
  const mCb = metrica("crecimiento_beneficios").valor;
  if (mCb !== null) {
    const valTxt = porcentajeSeguimiento(mCb, 1, locale);
    extras.push(fila({
      clave: "crecimiento_beneficios",
      etiqueta: t("seguimiento_emp_crecimiento_beneficios"),
      valorTexto: valTxt,
      infoItem: {
        clave: "crecimiento_beneficios",
        titulo: t("seguimiento_emp_crecimiento_beneficios"),
        texto: t("seguimiento_emp_crecimiento_beneficios_d", { valor: valTxt }),
        dato: "",
      },
    }));
  }
  const mFcf = metrica("caja_libre").valor;
  if (mFcf !== null) {
    const valTxt = fmtCapUsd(mFcf, locale);
    extras.push(fila({
      clave: "caja_libre",
      etiqueta: t("seguimiento_emp_caja_libre"),
      valorTexto: valTxt,
      infoItem: {
        clave: "caja_libre",
        titulo: t("seguimiento_emp_caja_libre"),
        texto: t(mFcf >= 0 ? "seguimiento_emp_caja_libre_pos_d" : "seguimiento_emp_caja_libre_neg_d", {
          nombre: nombreCorto,
          valor: fmtCapUsd(Math.abs(mFcf), locale),
        }),
        dato: "",
      },
    }));
  }
  const mPeg = metrica("peg").valor;
  if (rentable && mPeg !== null && mPeg > 0) {
    const valTxt = numero(mPeg, 2, locale);
    extras.push(fila({
      clave: "peg",
      etiqueta: t("seguimiento_emp_peg"),
      valorTexto: valTxt,
      infoItem: {
        clave: "peg",
        titulo: t("seguimiento_emp_peg"),
        texto: t("seguimiento_emp_peg_d", { nombre: nombreCorto, valor: valTxt }),
        dato: "",
      },
    }));
  }
  const mEv = metrica("ev_ebitda").valor;
  if (mEv !== null) {
    const valTxt = numero(mEv, 1, locale);
    extras.push(fila({
      clave: "ev_ebitda",
      etiqueta: t("seguimiento_emp_ev_ebitda"),
      valorTexto: valTxt,
      infoItem: {
        clave: "ev_ebitda",
        titulo: t("seguimiento_emp_ev_ebitda"),
        texto: t("seguimiento_emp_ev_ebitda_d", { valor: valTxt }),
        dato: "",
      },
    }));
  }
  if (bpaVal !== null) {
    const rBpa = redondear(Math.abs(bpaVal), 2);
    const valTxt = `${bpaVal < 0 && rBpa !== 0 ? "\u2212" : ""}${dolares(rBpa, locale)}`;
    extras.push(fila({
      clave: "bpa",
      etiqueta: t("seguimiento_emp_bpa"),
      valorTexto: valTxt,
      infoItem: {
        clave: "bpa",
        titulo: t("seguimiento_emp_bpa"),
        texto: t("seguimiento_emp_bpa_d", { nombre: nombreCorto, valor: valTxt }),
        dato: "",
      },
    }));
  }

  const renderBloque = (titulo: string, items: ReactNode[]) => (
    items.length > 0 ? (
      <section className="em-bloque" aria-label={titulo}>
        <h3 className="em-bloque-t">{titulo}</h3>
        <ul className="em-lista">{items}</ul>
      </section>
    ) : null
  );

  const hayCotizacion = hayRango || filasCotizacion.length > 0;
  const hayFundamentales = grupoPrecio.length > 0 || grupoNegocio.length > 0 || grupoDeuda.length > 0 || grupoDividendo.length > 0;

  return (
    <div className="em-empresa">
      <div className="em-hero">
        {mostrarTituloDesk && <h2 className="em-titulo-desk">{nombreCorto}</h2>}
        <span className="em-hero-meta">
          {sector ? `${empresa.ticker} · ${sector}` : empresa.ticker}
        </span>
        {partesPrecio && (
          <div className="em-hero-precio num">
            {locale === "en" && <span className="em-div-izq">$</span>}
            <span className="em-ent">{partesPrecio.ent}</span>
            {partesPrecio.dec && <span className="em-dec">{partesPrecio.dec}</span>}
            {locale !== "en" && <span className="em-div">$</span>}
          </div>
        )}
        {(cambioPeriodo !== null || (esCierrePasado && fechaCierre)) && (
          <div className="em-hero-cambio">
            {cambioPeriodo !== null && (
              <span className={`em-cambio-val num${tonoCambio ? ` ${tonoCambio}` : ""}`}>
                {cambioPeriodo >= 0 ? ICO_FLECHA_SUBE : ICO_FLECHA_BAJA}
                {t("seguimiento_emp_cambio_periodo", {
                  pct: porcentajeSeguimiento(cambioPeriodo, 1, locale),
                  periodo: periodoCambio,
                })}
              </span>
            )}
            {esCierrePasado && fechaCierre && (
              <span className="em-hero-fecha">
                {t("seguimiento_emp_cierre_del", { fecha: fmtFechaDia(fechaCierre, locale, true) })}
              </span>
            )}
          </div>
        )}
      </div>

      {empresa.historia === "cargando" && (
        <div className="em-graf-wrap" role="status" aria-live="polite">
          <span className="sr-only">{t("seguimiento_emp_cargando_historia")}</span>
          <span aria-hidden="true" className="esqueleto-bloque em-graf-esq" />
        </div>
      )}
      {puedeGrafica && (
        <GraficaEmpresa
          nombre={nombreCorto}
          serie={puntosMostrados}
          periodo={periodo}
          onPeriodo={setPeriodo}
          cargando={cargandoRemoto}
          error={errorRemoto}
          onReintentar={serieHook.refrescar}
        />
      )}

      {notasFilas.length > 0 && (
        <section className="em-bloque" aria-label={t("seguimiento_emp_notas_titulo")}>
          <h3 className="em-bloque-t">{t("seguimiento_emp_notas_titulo")}</h3>
          <ul className="em-lista">
            {notasFilas.map((n) => {
              const ancho = Math.max(0, Math.min(100, Math.round(n.valor)));
              return (
                <li key={n.key} className="em-fila">
                  <div className="em-fila-main">
                    <div className="em-fila-izq">
                      <span className="em-fila-nom">{n.label}</span>
                      {botonQ({
                        clave: `n_${n.key}`,
                        titulo: n.label,
                        texto: n.desc,
                        dato: t("seguimiento_emp_notas_nota"),
                      }, n.label)}
                    </div>
                    <b className="em-fila-val num">{numero(Math.round(n.valor), 0, locale)}</b>
                  </div>
                  <div className="em-rango-pista em-nota-pista" aria-hidden="true">
                    <span className="em-rango-relleno" style={{ width: `${ancho}%` }} />
                  </div>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {hayCotizacion && (
        <section className="em-bloque" aria-label={t("seguimiento_emp_g_cotizacion")}>
          <h3 className="em-bloque-t">{t("seguimiento_emp_g_cotizacion")}</h3>
          {hayRango && rangoMin !== null && rangoMax !== null && rangoPos !== null && (
            <div className="em-rango">
              <div className="em-rango-cab">
                <span className="em-rango-etiq">
                  {t("seguimiento_emp_rango52")}
                  {botonQ({
                    clave: "rango52",
                    titulo: t("seguimiento_emp_rango52"),
                    texto: t("seguimiento_emp_rango52_d", {
                      nombre: nombreCorto,
                      pct: fmtPctSinSigno(rangoPos, locale, 0),
                      min: dolares(rangoMin, locale),
                      max: dolares(rangoMax, locale),
                    }),
                    dato: "",
                  }, t("seguimiento_emp_rango52"))}
                </span>
                <b className="em-fila-val num">{fmtPctSinSigno(rangoPos, locale, 0)}</b>
              </div>
              <div
                className="em-rango-pista"
                role="img"
                aria-label={t("seguimiento_emp_rango52_aria", {
                  pct: fmtPctSinSigno(rangoPos, locale, 0),
                  min: dolares(rangoMin, locale),
                  max: dolares(rangoMax, locale),
                })}
              >
                <span className="em-rango-relleno" style={{ width: `${rangoPos.toFixed(1)}%` }} />
                <span className="em-rango-marca" style={{ left: `${rangoPos.toFixed(1)}%` }} />
              </div>
              <div className="em-rango-ext">
                <span>{t("seguimiento_emp_rango52_min", { valor: dolares(rangoMin, locale) })}</span>
                <span>{t("seguimiento_emp_rango52_max", { valor: dolares(rangoMax, locale) })}</span>
              </div>
            </div>
          )}
          {filasCotizacion.length > 0 && <ul className="em-lista">{filasCotizacion}</ul>}
        </section>
      )}

      {hayFundamentales && (
        <div className="em-fund-grid">
          {renderBloque(t("seguimiento_emp_g_precio"), grupoPrecio)}
          {renderBloque(t("seguimiento_emp_g_negocio"), grupoNegocio)}
          {renderBloque(t("seguimiento_emp_g_deuda"), grupoDeuda)}
          {renderBloque(t("seguimiento_emp_g_dividendo"), grupoDividendo)}
        </div>
      )}

      {extras.length > 0 && (
        <div className="em-vermas-wrap">
          <button
            type="button"
            className="em-vermas"
            aria-expanded={verMas}
            onClick={() => setVerMas((v) => !v)}
          >
            {t(verMas ? "seguimiento_emp_ver_menos" : "seguimiento_emp_ver_mas")}
          </button>
          {verMas && (
            <section className="em-bloque em-extras" aria-label={t("seguimiento_emp_otros_datos")}>
              <ul className="em-lista">{extras}</ul>
            </section>
          )}
        </div>
      )}

      {empresa.fundamentales_dia && (
        <p className="em-pie">
          {t("seguimiento_emp_pie_fundamentales", { fecha: fmtFechaDia(empresa.fundamentales_dia, locale, true) })}
        </p>
      )}

      {escritorio && info && (
        <div
          ref={popRef}
          className="em-pop"
          role="dialog"
          aria-labelledby="em-pop-titulo"
          style={{ left: popPos.left, top: popPos.top }}
        >
          <div className="em-pop-cab">
            <h3 id="em-pop-titulo" className="em-pop-t">{info.titulo}</h3>
            <button
              type="button"
              className="em-pop-cerrar"
              aria-label={t("seguimiento_emp_cerrar")}
              onClick={() => {
                setInfo(null);
                triggerRef.current?.focus({ preventScroll: true });
              }}
            >
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor"
                strokeWidth="2" strokeLinecap="round" aria-hidden="true">
                <path d="M6 6l12 12M18 6 6 18" />
              </svg>
            </button>
          </div>
          <p className="em-pop-txt">{info.texto}</p>
          {info.dato && <p className="em-pop-dato">{info.dato}</p>}
        </div>
      )}

      {!escritorio && info && (
        <Hoja
          abierta
          titulo={info.titulo}
          accion={t("seguimiento_emp_cerrar")}
          onCerrar={() => {
            setInfo(null);
            triggerRef.current?.focus({ preventScroll: true });
          }}
        >
          <div className="em-hoja-body">
            <p className="em-hoja-txt">{info.texto}</p>
            {info.dato && <p className="em-hoja-dato">{info.dato}</p>}
          </div>
        </Hoja>
      )}
    </div>
  );
}

/** Pantalla independiente de empresa abierta desde una lista de vigilancia. */
export function VistaEmpresaLista({
  ticker,
  nombreFallback,
  listaNombre,
  movil,
  onVolver,
  onOpciones,
  precioVivo,
}: {
  ticker: string;
  nombreFallback: string;
  listaNombre: string;
  movil: boolean;
  onVolver: () => void;
  onOpciones: () => void;
  precioVivo?: string | number | null;
}) {
  const t = useTranslations();
  const { datos, error, cargando, reintentar } = useEmpresaSeguimiento(ticker);
  const titulo = datos
    ? nombreEmpresaCorto(datos.corto, datos.nombre, datos.ticker)
    : nombreEmpresaCorto(null, nombreFallback, ticker);
  const botonOpciones = (
    <button
      type="button"
      className="sg-more"
      aria-label={t("seguimiento_emp_opciones_aria", { nombre: titulo })}
      onClick={onOpciones}
    >
      <svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
        <circle cx="5" cy="12" r="1.8" />
        <circle cx="12" cy="12" r="1.8" />
        <circle cx="19" cy="12" r="1.8" />
      </svg>
    </button>
  );

  return (
    <div className="sg-pag" aria-label={t("seguimiento_detalle_aria", { nombre: titulo })}>
      {movil ? (
        <CabeceraApp
          sinCampana
          titulo={titulo}
          volver={{ etiqueta: t("seguimiento_volver"), texto: t("seguimiento_volver"), onClick: onVolver, className: "sg-volver" }}
          derecha={botonOpciones}
        />
      ) : (
        <div className="em-desk-cab-fila">
          <button type="button" className="em-desk-atras" onClick={onVolver}>
            <IconoSeguimiento glifo="atras" tamano={18} grosor={2} />
            <span>{listaNombre}</span>
          </button>
          <div className="em-desk-acc">{botonOpciones}</div>
        </div>
      )}
      <ContenidoEmpresa
        key={ticker}
        empresa={datos}
        cargando={cargando}
        error={error}
        onReintentar={reintentar}
        escritorio={!movil}
        mostrarTituloDesk={!movil}
        precioVivo={precioVivo}
      />
    </div>
  );
}

/** Posición de cartera con segunda página «Empresa» (swipe/puntos en móvil, segmentado en escritorio). */
export function VistaPosicionEmpresa({
  ticker,
  titulo,
  carteraNombre,
  movil,
  pagina,
  onPagina,
  onVolver,
  onAddCompra,
  children,
  precioVivo,
}: {
  ticker: string;
  titulo: string;
  carteraNombre: string;
  movil: boolean;
  pagina: PaginaPosicion;
  onPagina: (p: PaginaPosicion) => void;
  onVolver: () => void;
  onAddCompra: () => void;
  children: ReactNode;
  precioVivo?: string | number | null;
}) {
  const t = useTranslations();
  const { paginadorRef, progreso, irAPagina: moverPagina, alScroll } = usePaginadorHorizontal({
    activo: movil,
    total: 2,
    pagina,
    onPagina: (idx) => onPagina(idx === 1 ? 1 : 0),
  });
  const { datos, error, cargando, reintentar } = useEmpresaSeguimiento(ticker);
  const nombreTitulo = datos
    ? nombreEmpresaCorto(datos.corto, datos.nombre, datos.ticker)
    : nombreEmpresaCorto(null, titulo, ticker);

  const irAPagina = (idx: number) => moverPagina(idx === 1 ? 1 : 0);

  const alKeyTabs = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    if (e.key === "ArrowRight") { e.preventDefault(); irAPagina(1); }
    else if (e.key === "ArrowLeft") { e.preventDefault(); irAPagina(0); }
  };

  const botonMas = (
    <button type="button" className="sg-barra-btn" onClick={onAddCompra}>
      <IconoSeguimiento glifo="mas" tamano={22} grosor={2} />
      <span className="sr-only">{t("seguimiento_registrar_operacion")}</span>
    </button>
  );

  const etiquetas = [t("seguimiento_emp_tab_posicion"), t("seguimiento_emp_tab_empresa")];

  return (
    <div className="sg-pag" aria-label={t("seguimiento_detalle_aria", { nombre: nombreTitulo })}>
      {movil ? (
        <CabeceraApp
          sinCampana
          titulo={nombreTitulo}
          volver={{ etiqueta: t("seguimiento_volver"), texto: t("seguimiento_volver"), onClick: onVolver, className: "sg-volver" }}
          derecha={botonMas}
        />
      ) : (
        <>
          <div className="em-desk-cab-fila">
            <button type="button" className="em-desk-atras" onClick={onVolver}>
              <IconoSeguimiento glifo="atras" tamano={18} grosor={2} />
              <span>{carteraNombre}</span>
            </button>
            <div className="em-desk-acc">{botonMas}</div>
          </div>
          <h2 className="em-titulo-desk">{nombreTitulo}</h2>
          <SegmentoLiga
            className="em-seg-desk"
            etiquetaGrupo={t("seguimiento_emp_vistas_aria")}
            valor={pagina === 1 ? "empresa" : "posicion"}
            opciones={[
              { valor: "posicion" as const, etiqueta: etiquetas[0]! },
              { valor: "empresa" as const, etiqueta: etiquetas[1]! },
            ]}
            onChange={(v) => irAPagina(v === "empresa" ? 1 : 0)}
          />
        </>
      )}

      {movil && (
        <div className="em-dots-bar" onKeyDown={alKeyTabs}>
          <PuntosPaginador
            total={2}
            activa={pagina}
            progreso={Math.max(0, Math.min(1, progreso))}
            etiquetaGrupo={t("seguimiento_emp_vistas_aria")}
            etiquetaPunto={(i) => etiquetas[i] ?? ""}
            onIr={irAPagina}
          />
          <div className="em-dots-labels">
            {[0, 1].map((i) => (
              <button
                key={i}
                type="button"
                tabIndex={-1}
                data-activo={pagina === i ? "true" : "false"}
                className="em-dots-label"
                onClick={() => irAPagina(i)}
              >
                {etiquetas[i]}
              </button>
            ))}
          </div>
        </div>
      )}

      <div
        ref={paginadorRef}
        className="em-paginador"
        onScroll={movil ? alScroll : undefined}
      >
        <section
          className="em-pagina"
          data-pagina="0"
          data-activa={pagina === 0 ? "true" : "false"}
          aria-label={etiquetas[0]}
        >
          {children}
        </section>
        <section
          className="em-pagina"
          data-pagina="1"
          data-activa={pagina === 1 ? "true" : "false"}
          aria-label={etiquetas[1]}
        >
          <ContenidoEmpresa
            key={ticker}
            empresa={datos}
            cargando={cargando}
            error={error}
            onReintentar={reintentar}
            escritorio={!movil}
            precioVivo={precioVivo}
          />
        </section>
      </div>
    </div>
  );
}
