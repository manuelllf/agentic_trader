"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { useLocale, useTranslations } from "next-intl";
import { normalizeLocale } from "@/i18n/locale";
import { fecha, signo } from "@vennett/liga-dominio";
import { claseRetorno } from "../_ui/claseRetorno";
import { HuesoBloque, HuesoLin } from "../_ui/Esqueleto";

export type Signo = "+" | "-" | "0";

/** Una jornada de la tarjeta: un signo por estrategia, en el orden de la tabla. */
const CLAVE_ALTO_JORNADAS = "vennett.jornadas-alto";

/** Último alto conocido de la tira de puntos en este dispositivo: la primera visita puede moverse un poco. */
function altoJornadasGuardado(): number | null {
  if (typeof window === "undefined") return null;
  try {
    const leido = Number(localStorage.getItem(CLAVE_ALTO_JORNADAS));
    return Number.isFinite(leido) && leido > 0 ? leido : null;
  } catch { return null; }
}

/** Esqueleto de la tarjeta: cifra y textos de hueso, tira reservada con el último alto conocido. */
export function EsqueletoTarjetaJornadas({ cabecera = true }: { cabecera?: boolean }) {
  const t = useTranslations();
  const alto = altoJornadasGuardado();
  const chevron = (
    <svg viewBox="4.5 7 15 10" aria-hidden="true"><path d="M6 15l6-6 6 6" /></svg>
  );
  const columnas = (
    <div className="lv-jornadas-cols" style={alto ? { minHeight: alto } : undefined}>
      {Array.from({ length: 10 }, (_, i) => (
        <span key={i} className="lv-jornada-col" style={{ minHeight: 113 }}>
          <span />
          <HuesoLin ancho={16} alto={3} radio={2} />
          <HuesoLin ancho={10} alto={9} />
        </span>
      ))}
    </div>
  );
  const leyenda = (
    <p className="lv-jornadas-leyenda">
      <span><i className="punto" /><HuesoLin ancho={110} alto={18} /></span>
      <span><i className="raya" /><HuesoLin ancho={120} alto={18} /></span>
    </p>
  );
  if (!cabecera) {
    return (
      <section className="lv-jornadas" aria-hidden="true">
        <span className="lv-jornadas-cab"><span>{t("app_liga_jornadas_titulo")}</span>{chevron}</span>
        <HuesoLin ancho="55%" alto={14} />
        {columnas}
        {leyenda}
      </section>
    );
  }
  return (
    <section className="lv-jornadas" aria-hidden="true">
      <div className="lv-jor-cabecera">
        <span className="lv-jornadas-cab">{chevron}</span>
        <HuesoBloque ancho={170} alto={62} radio={10} />
        <HuesoLin ancho="85%" alto={20} />
      </div>
      {columnas}
      {leyenda}
    </section>
  );
}

export type VistaJornadaTarjeta = {
  id: number; numero: number; enJuego: boolean; signos: Signo[]; ganan: number; total: number; sp: number | null;
  /** Formada pero aún no empezada: enseña cuándo empieza en vez del S&P. */
  pendiente?: boolean; diaInicio?: string;
};

/**
 * «Cómo han ido las jornadas», igual que la app: una columna de puntos por jornada y la marca del S&P.
 * Con `cabecera` (sesión iniciada) el resumen manda en la cabecera de Liga: cifra partida, una línea
 * de contexto y la tira sobre la luz; sin sesión conserva la tarjeta clásica tal cual.
 */
export function TarjetaJornadas({ jornadas, cabecera = false, elegidaId = null, onElegir, subtitulo }: {
  jornadas: VistaJornadaTarjeta[];
  cabecera?: boolean;
  elegidaId?: number | null;
  onElegir?: (id: number) => void;
  subtitulo?: ReactNode;
}) {
  const t = useTranslations();
  const locale = normalizeLocale(useLocale()) ?? "es";
  const [abierta, setAbierta] = useState(true);
  const colsRef = useRef<HTMLDivElement>(null);
  const seccionRef = useRef<HTMLElement>(null);
  const cabRef = useRef<HTMLButtonElement>(null);
  const origenRef = useRef<{
    alto: number; izq: number; sup: number;
    colsIzq: number; colsSup: number; colsW: number; colsH: number;
    cabIzq: number; cabSup: number; cabW: number; cabH: number;
  } | null>(null);
  const temporizadorRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Cancela el viaje en vuelo: sin el temporizador viejo, un segundo toque no barre los estilos del viaje nuevo.
  const limpiarViaje = useCallback(() => {
    if (temporizadorRef.current) { clearTimeout(temporizadorRef.current); temporizadorRef.current = null; }
    const cols = colsRef.current;
    if (cols) { cols.style.transition = ""; cols.style.transform = ""; cols.style.transformOrigin = ""; }
    const cab = cabRef.current;
    if (cab) { cab.style.transition = ""; cab.style.transform = ""; cab.style.transformOrigin = ""; }
    const sec = seccionRef.current;
    if (sec) { sec.style.transition = ""; sec.style.height = ""; sec.style.overflow = ""; }
  }, []);
  useEffect(() => {
    if (!abierta) return;
    const alto = colsRef.current?.offsetHeight;
    if (alto) {
      try { localStorage.setItem(CLAVE_ALTO_JORNADAS, String(alto)); } catch { /* sin memoria del alto */ }
    }
  }, [abierta]);
  // En escritorio la tarjeta siempre va abierta: al entrar en el ancho grande se abre y ya no recupera el plegado.
  useEffect(() => {
    if (!cabecera || typeof window === "undefined" || typeof window.matchMedia !== "function") return;
    const mq = window.matchMedia("(min-width: 1024px)");
    const alCambiar = (e: MediaQueryListEvent) => {
      if (!e.matches) return;
      limpiarViaje();
      setAbierta(true);
    };
    if (typeof mq.addEventListener === "function") {
      mq.addEventListener("change", alCambiar);
      return () => mq.removeEventListener("change", alCambiar);
    }
    if (typeof mq.addListener === "function") {
      mq.addListener(alCambiar);
      return () => mq.removeListener(alCambiar);
    }
    return undefined;
  }, [cabecera, limpiarViaje]);
  useEffect(() => () => {
    if (temporizadorRef.current) clearTimeout(temporizadorRef.current);
  }, []);
  const alternar = () => {
    if (temporizadorRef.current) { clearTimeout(temporizadorRef.current); temporizadorRef.current = null; }
    const reducida = typeof window !== "undefined" && typeof window.matchMedia === "function"
      && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const sec = seccionRef.current;
    const cols = colsRef.current;
    if (cabecera && sec && cols && !reducida) {
      const rSec = sec.getBoundingClientRect();
      const rCols = cols.getBoundingClientRect();
      const rCab = cabRef.current?.getBoundingClientRect();
      origenRef.current = {
        alto: rSec.height, izq: rSec.left, sup: rSec.top,
        colsIzq: rCols.left, colsSup: rCols.top, colsW: rCols.width, colsH: rCols.height,
        cabIzq: rCab?.left ?? 0, cabSup: rCab?.top ?? 0, cabW: rCab?.width ?? 0, cabH: rCab?.height ?? 0,
      };
    } else {
      origenRef.current = null;
    }
    setAbierta(!abierta);
  };
  // La tira y el chevron viajan a su hueco sin salto: un clon mide el destino y el origen se desliza hasta él.
  useLayoutEffect(() => {
    const origen = origenRef.current;
    origenRef.current = null;
    if (!origen || !cabecera) return;
    const sec = seccionRef.current;
    const cols = colsRef.current;
    const cab = cabRef.current;
    if (!sec || !cols || !sec.parentNode) return;
    const clon = sec.cloneNode(true) as HTMLElement;
    clon.style.cssText = `position:absolute;left:-9999px;top:0;visibility:hidden;width:${sec.offsetWidth}px;height:auto;overflow:visible`;
    sec.parentNode.appendChild(clon);
    const cSec = clon.getBoundingClientRect();
    const cCols = clon.querySelector(".lv-jornadas-cols")?.getBoundingClientRect();
    const cCab = clon.querySelector(".lv-jornadas-cab")?.getBoundingClientRect();
    const altoNuevo = clon.offsetHeight;
    clon.remove();
    if (!altoNuevo || !cCols?.width || !cCols.height) return;
    const dx = origen.colsIzq - (origen.izq + (cCols.left - cSec.left));
    const dy = origen.colsSup - (origen.sup + (cCols.top - cSec.top));
    let dcx = 0, dcy = 0, scx = 1, scy = 1;
    if (cab && cCab?.width && origen.cabW) {
      dcx = origen.cabIzq - (origen.izq + (cCab.left - cSec.left));
      dcy = origen.cabSup - (origen.sup + (cCab.top - cSec.top));
      scx = origen.cabW / cCab.width;
      scy = origen.cabH / cCab.height;
    }
    if (temporizadorRef.current) { clearTimeout(temporizadorRef.current); temporizadorRef.current = null; }
    cols.style.transition = "";
    if (cab) cab.style.transition = "";
    sec.style.transition = "";
    sec.style.height = `${origen.alto}px`;
    sec.style.overflow = "hidden";
    cols.style.transformOrigin = "0 0";
    cols.style.transform = `translate(${dx}px, ${dy}px) scale(${origen.colsW / cCols.width}, ${origen.colsH / cCols.height})`;
    if (cab) {
      cab.style.transformOrigin = "0 0";
      cab.style.transform = `translate(${dcx}px, ${dcy}px) scale(${scx}, ${scy})`;
    }
    requestAnimationFrame(() => requestAnimationFrame(() => {
      if (!sec.isConnected) return;
      const ease = "transform 250ms cubic-bezier(.22, 1, .36, 1)";
      cols.style.transition = ease;
      if (cab) cab.style.transition = ease;
      sec.style.transition = "height 250ms cubic-bezier(.22, 1, .36, 1)";
      cols.style.transform = "";
      if (cab) cab.style.transform = "";
      sec.style.height = `${altoNuevo}px`;
    }));
    temporizadorRef.current = setTimeout(() => {
      temporizadorRef.current = null;
      if (!sec.isConnected) return;
      limpiarViaje();
    }, 300);
  }, [abierta, cabecera, limpiarViaje]);
  const [elegidaInterna, setElegidaInterna] = useState<number | null>(null);
  const elegida = onElegir ? elegidaId : elegidaInterna;
  const actual = jornadas.find((j) => j.enJuego) ?? jornadas[jornadas.length - 1];
  if (!actual) return null;
  const sel = jornadas.find((j) => j.id === elegida) ?? actual;
  const estado = sel.pendiente
    ? t("app_liga_jornadas_estado_pendiente", { fecha: fecha(sel.diaInicio ?? "", new Date(), locale) })
    : t(sel.enJuego ? "app_liga_jornadas_estado_curso" : "app_liga_jornadas_estado_cerrada");
  const resumen = !sel.pendiente && sel.sp !== null
    ? t("app_liga_jornadas_resumen_sp", { numero: sel.numero, estado, sp: signo(sel.sp, 1, locale) })
    : t("app_liga_jornadas_resumen", { numero: sel.numero, estado });
  const ganan = !sel.pendiente && sel.total > 0
    ? t(sel.enJuego ? "app_liga_jornadas_ganan" : "app_liga_jornadas_ganaron", { ganan: sel.ganan, total: sel.total })
    : null;
  const elegir = (id: number) => { if (onElegir) onElegir(id); else setElegidaInterna(id); };

  // El punto sale entero del dato: con muchas estrategias baja a 3 o 2 px sin deformarse.
  const maxSignos = jornadas.reduce((m, j) => Math.max(m, j.signos.length), 0);
  const punto = maxSignos > 16 ? 2 : maxSignos > 11 ? 3 : 4;
  const renderColumnas = (mini: boolean) => (
    <div className="lv-jornadas-cols" ref={colsRef}
      style={{ "--jor-punto": `${punto}px`, "--jor-punto-gap": `${punto === 2 ? 0 : 1}px` } as CSSProperties}
      aria-hidden={mini || undefined}
      onClick={mini ? () => alternar() : undefined}>
      {jornadas.map((j) => {
        // Los que ganan al S&P se apilan abajo, junto a la marca.
        const signos = [...j.signos].sort((a, b) => (a === "+" ? 1 : 0) - (b === "+" ? 1 : 0));
        const marca = claseRetorno(j.sp, 1) || "nula";
        const pulsable = j.enJuego || j.total > 0;
        return (
          <button type="button" key={j.id} className={`lv-jornada-col${j.id === sel.id ? " elegida" : ""}`}
            aria-label={t("app_liga_jornadas_aria", { numero: j.numero })} aria-pressed={j.id === sel.id}
            tabIndex={mini ? -1 : undefined}
            disabled={!pulsable} onClick={(e) => { e.stopPropagation(); elegir(j.id); }}>
            <span className="lv-col-puntos">{signos.map((s, i) => <i key={i} className={s === "+" ? "gana" : undefined} />)}</span>
            <span className={`marca ${marca}`} />
            <span className="num">{j.numero}</span>
          </button>
        );
      })}
    </div>
  );
  const columnas = renderColumnas(false);
  const leyenda = (
    <p className="lv-jornadas-leyenda">
      <span><i className="punto" />{t("app_liga_jornadas_leyenda_gana")}</span>
      <span><i className="raya" />{t("app_liga_jornadas_leyenda_sp")}</span>
    </p>
  );
  const chevron = (
    <svg viewBox="0 0 24 24" aria-hidden="true"><path d={abierta ? "M6 15l6-6 6 6" : "M6 9l6 6 6-6"} /></svg>
  );
  // viewBox ajustado al trazo visible para que el extremo derecho caiga exacto sobre el borde de la tarjeta.
  const chevronCabecera = (
    <svg viewBox="4.5 7 15 10" aria-hidden="true"><path d={abierta ? "M6 15l6-6 6 6" : "M6 9l6 6 6-6"} /></svg>
  );

  if (!cabecera) {
    return (
      <section className="lv-jornadas">
        <button type="button" className="lv-jornadas-cab" aria-expanded={abierta} onClick={alternar}>
          <span>{t("app_liga_jornadas_titulo")}</span>
          {chevron}
        </button>
        {abierta && <>
          {columnas}
          <p className="lv-jornadas-resumen num">{resumen}</p>
          {ganan && <p className="lv-jornadas-ganan">{ganan}</p>}
          {leyenda}
        </>}
      </section>
    );
  }

  const caption = sel.pendiente || sel.sp === null || sel.total <= 0
    ? resumen
    : t(sel.enJuego ? "app_liga_jornadas_cab_ganan" : "app_liga_jornadas_cab_ganaron",
      { numero: sel.numero, ganan: sel.ganan, total: sel.total });
  const textoCifra = !sel.pendiente && sel.sp !== null ? signo(sel.sp, 1, locale) : null;
  const corte = textoCifra ? Math.max(textoCifra.lastIndexOf(","), textoCifra.lastIndexOf(".")) : -1;
  const entero = textoCifra && corte > 0 ? textoCifra.slice(0, corte) : textoCifra;
  const resto = textoCifra && corte > 0 ? textoCifra.slice(corte) : "";

  return (
    <section className={`lv-jornadas${abierta ? "" : " plegada"}`} ref={seccionRef}>
      <div className="lv-jor-cabecera">
        <button type="button" className="lv-jornadas-cab" ref={cabRef} aria-expanded={abierta} onClick={alternar}>
          <span className="sr-only">{t("app_liga_jornadas_titulo")}</span>
          {chevronCabecera}
        </button>
        {entero && (
          <p className="lv-jor-cifra num">{entero}<span className="lv-jor-dec">{resto}{"\u00A0"}%</span></p>
        )}
        <p className="lv-jor-caption">{caption}</p>
      </div>
      {subtitulo && <div className="lv-jor-sub">{subtitulo}</div>}
      {renderColumnas(!abierta)}
      {leyenda}
    </section>
  );
}
