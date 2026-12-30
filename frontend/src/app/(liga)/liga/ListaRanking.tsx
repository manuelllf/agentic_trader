"use client";

import { useLocale, useTranslations } from "next-intl";
import { Fragment, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { normalizeLocale } from "@/i18n/locale";
import { porcentaje, signo } from "@vennett/liga-dominio";
import { Escudo, type EscudoValor } from "../_ui/Escudo";
import { HuesoLin } from "../_ui/Esqueleto";
import type { SemillaFicha } from "@/lib/liga/ficha";
import { useMedia } from "../_ui/useMedia";
import type { ClaveCasa } from "../_ui/casa";
import "./ranking.css";

// Lista de la maqueta: filas a sangre con escudo, nombre, gráfica pequeña y las dos cifras.

export interface FilaRanking {
  clave: string;
  /** Estrategia que abre la fila, cuando la hay; alimenta la precarga en segundo plano. */
  id?: string | null;
  /** Encabezado ya conocido de la fila, para pintar la ficha al instante al abrirla. */
  semilla?: SemillaFicha;
  puesto: number;
  /** Puestos subidos (positivo) o bajados (negativo) desde el corte anterior. */
  movimiento?: number | null;
  nombre: string;
  sub: string;
  escudo: EscudoValor;
  casa?: ClaveCasa | null;
  /** Rentabilidad acumulada en cada paso, desde 0; la gráfica acaba en la cifra de la fila. */
  serie: number[];
  /** Diferencia con el S&P en puntos porcentuales; `null` si aún no hay cifra. */
  vs: number | null;
  rentabilidad: number | null;
  tuya?: boolean;
  onAbrir: () => void;
  alAcercar?: () => void;
}

/** Una fila, o un hueco («y 103 más») entre filas. */
export type EntradaRanking = FilaRanking | { hueco: string };

/** Banda visual neutra (±0,2 pp del S&P) para no teñir diferencias mínimas. */
const BANDA_EMPATE = 0.2;

/** Color por resultado, no por signo: verde si gana, rojo si pierde y neutro dentro de la banda. */
export function claseDe(vs: number | null): "bien" | "mal" | "" {
  if (vs == null) return "";
  return vs > BANDA_EMPATE ? "bien" : vs < -BANDA_EMPATE ? "mal" : "";
}

function GraficaSerie({ valores, vs, plana = false, ancha = false }: { valores: number[]; vs: number | null; plana?: boolean; ancha?: boolean }) {
  const escritorio = useMedia("(min-width: 1024px)");
  const serie = valores.map(Number).filter((n) => Number.isFinite(n));
  // La caja de escritorio es 96x32 con aire dentro, como la mini de v16; la de móvil no cambia.
  // Sin ficha elegida la columna es ancha y la mini crece a 160x36 para llegar a las cifras.
  const ancho = escritorio ? (ancha ? 160 : 96) : 58, alto = escritorio ? (ancha ? 36 : 32) : 28;
  const padY = escritorio ? (ancha ? 4 : 3) : 0, padX = escritorio ? 1 : 0;
  const lineaPlana = (
    <svg className="lv-grafica" viewBox={`0 0 ${ancho} ${alto}`} aria-hidden="true">
      <line x1="0" x2={ancho} y1={alto / 2} y2={alto / 2} strokeWidth={1.6} strokeLinecap="round" style={{ stroke: "var(--muted)" }} />
    </svg>
  );
  // Semana sin serie diaria (cerrada o aún sin datos): línea plana neutra en su sitio, nunca desaparece.
  if (serie.length < 2) {
    if (!plana) return <span className="lv-grafica" aria-hidden="true" />;
    return lineaPlana;
  }
  const min = Math.min(...serie), max = Math.max(...serie);
  // Serie exactamente plana: neutra siempre, nunca verde ni roja.
  if (max === min) return lineaPlana;
  const rango = max - min;
  const x = (i: number) => padX + (i * (ancho - 2 * padX)) / (serie.length - 1);
  const y = (v: number) => padY + ((max - v) / rango) * (alto - 2 * padY);
  const puntos = serie.map((v, i) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(" ");
  const color = vs == null || Math.abs(vs) <= BANDA_EMPATE ? "var(--muted)" : vs > 0 ? "var(--good)" : "var(--bad)";
  return (
    <svg className="lv-grafica" viewBox={`0 0 ${ancho} ${alto}`} aria-hidden="true">
      <polyline points={puntos} fill="none" strokeWidth={1.6} strokeLinejoin="round" strokeLinecap="round"
        style={{ stroke: color }} />
    </svg>
  );
}

function ContenidoFilaRanking({ fila, primero = false, plana = false, ancha = false }: {
  fila: FilaRanking; primero?: boolean; plana?: boolean; ancha?: boolean;
}) {
  const t = useTranslations();
  const locale = normalizeLocale(useLocale()) ?? "es";
  const movimiento = fila.movimiento ?? 0;
  const alAcercar = fila.alAcercar;
  return (
    <>
      <button type="button" className="lv-fila-abre" onClick={fila.onAbrir}
        onPointerEnter={alAcercar} onPointerDown={alAcercar} onFocus={alAcercar}>
        <span className={`lv-pos num${fila.puesto === 1 && primero ? " primero" : ""}`}>
          {fila.puesto}
          {movimiento !== 0 && (
            <small className={movimiento > 0 ? "lv-sube" : "lv-baja"}
              aria-label={t(movimiento > 0 ? "common_ranking_sube_posiciones" : "common_ranking_baja_posiciones",
                { count: Math.abs(movimiento) })}>
              {movimiento > 0 ? "▲" : "▼"}{Math.abs(movimiento)}
            </small>
          )}
        </span>
        <Escudo valor={fila.escudo} casa={fila.casa} tamano={34}
          etiqueta={t("common_ranking_escudo", { name: fila.nombre })} />
        <span className="lv-nombre"><b>{fila.nombre}</b>{fila.sub && <small>{fila.sub}</small>}</span>
        <GraficaSerie valores={fila.serie} vs={fila.vs} plana={plana} ancha={ancha} />
      </button>
      <span className="lv-cifras">
        <span className="lv-c-rent num">
          {fila.rentabilidad == null ? "-" : porcentaje(fila.rentabilidad, 1, locale)}
        </span>
        <span className={`lv-c-vs${claseDe(fila.vs) ? ` ${claseDe(fila.vs)}` : ""}`}>
          {fila.vs == null ? "-" : `${signo(fila.vs, 1, locale)} ${t("league_modo_vs")}`}
        </span>
      </span>
    </>
  );
}

function FilaRankingItem({ fila, alRef, primero = false, seleccionada = false, plana = false, ancha = false }: {
  fila: FilaRanking;
  alRef?: (el: HTMLLIElement | null) => void; primero?: boolean; seleccionada?: boolean; plana?: boolean; ancha?: boolean;
}) {
  return (
    <li ref={alRef} data-clave={fila.clave}
      className={`lv-fila${fila.tuya ? " tuya" : ""}${seleccionada ? " sel" : ""}`}>
      <ContenidoFilaRanking fila={fila} primero={primero} plana={plana} ancha={ancha} />
    </li>
  );
}

/** Esqueleto con la forma de la fila: puesto vacío, baldosa, nombre, línea suave y las dos cifras. */
export function EsqueletoRanking({ filas = 5 }: { filas?: number }) {
  const t = useTranslations();
  return (
    <div className="lv-esqueleto" role="status" aria-live="polite">
      <span className="sr-only">{t("common_cargando")}</span>
      <ul className="lv-lista" aria-hidden="true">
        {Array.from({ length: filas }, (_, i) => (
          <li key={i} className="lv-fila">
            <span className="lv-fila-abre">
              <span className="lv-pos num" />
              <span className="crest esqueleto-bloque" style={{ borderRadius: 9 }} />
              <span className="lv-nombre">
                <span className="esqueleto-bloque" style={{ display: "block", width: `${62 - (i % 3) * 12}%`, height: 14 }} />
              </span>
              <span className="lv-grafica esq-graf" />
            </span>
            <span className="lv-cifras">
              <HuesoLin ancho={57} alto={12} />
              <span style={{ height: 4 }} />
              <HuesoLin ancho={74} alto={10} />
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Duración del reorden animado: lo bastante corta para no estorbar al tocar otra vez. */
const DURACION_ORDEN = 280;
function movimientoReducido(): boolean {
  return typeof window !== "undefined" && typeof window.matchMedia === "function"
    && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

type SalienteRanking = { fila: FilaRanking; arriba: number; alto: number };

export function ListaRanking({
  cabecera, entradas, spBar = null, seleccionada = null, planaSinSerie = false, ancha = false,
}: {
  cabecera: ReactNode;
  entradas: EntradaRanking[];
  /** Rentabilidad del S&P: su barra se intercala en la lista en el puesto que le toca. */
  spBar?: number | null;
  /** Fila abierta en la columna de escritorio: lleva un tinte distinto de la barra de la tuya. */
  seleccionada?: string | null;
  /** Vista «Esta semana»: sin serie diaria la mini línea es plana y neutra; en clasificación no cambia. */
  planaSinSerie?: boolean;
  /** Liga ancha de escritorio sin ficha elegida: mini de 160x36 y cifras en una línea. */
  ancha?: boolean;
}) {
  const t = useTranslations();
  const locale = normalizeLocale(useLocale()) ?? "es";
  // Dorado solo para un primero único y por encima de cero: en empate (a cero también) no hay ganador.
  const rentabilidades = entradas.flatMap((e) => ("hueco" in e || e.rentabilidad == null ? [] : [e.rentabilidad]));
  const maxima = rentabilidades.length ? Math.max(...rentabilidades) : null;
  const primera = maxima !== null && maxima > 0 && rentabilidades.filter((r) => r === maxima).length === 1
    ? entradas.find((e) => !("hueco" in e) && e.rentabilidad === maxima) : undefined;
  const clavePrimera = primera && !("hueco" in primera) ? primera.clave : undefined;
  // La barra del S&P se intercala antes de la primera fila por debajo de su rentabilidad (o tras la última fila).
  const indiceSp = spBar == null ? -1 : (() => {
    const i = entradas.findIndex((e) => !("hueco" in e) && e.rentabilidad != null && e.rentabilidad < spBar);
    if (i >= 0) return i;
    return entradas.reduce((ult, e, idx) => ("hueco" in e ? ult : idx), -1) + 1;
  })();
  // FLIP al cambiar el orden: lo común vuela, lo que entra se funde y lo que sale se desvanece.
  const [salientes, setSalientes] = useState<SalienteRanking[]>([]);
  const listaRef = useRef<HTMLUListElement | null>(null);
  const filasRef = useRef(new Map<string, HTMLElement>());
  const previasRef = useRef(new Map<string, { top: number; bottom: number }>());
  const prevEntradasRef = useRef(new Map<string, FilaRanking>());
  const clavesPreviasRef = useRef<string[] | null>(null);
  const rafRef = useRef(0);
  const temporizadorRef = useRef<number | null>(null);

  const registrarFila = (clave: string) => (el: HTMLLIElement | null) => {
    if (el) filasRef.current.set(clave, el);
    else filasRef.current.delete(clave);
  };

  useEffect(() => () => {
    cancelAnimationFrame(rafRef.current);
    if (temporizadorRef.current !== null) window.clearTimeout(temporizadorRef.current);
  }, []);

  useLayoutEffect(() => {
    const filas = entradas.filter((e): e is FilaRanking => !("hueco" in e));
    const claves = filas.map((f) => f.clave);
    const prevClaves = clavesPreviasRef.current;
    const previas = previasRef.current;
    const listaTop = listaRef.current?.getBoundingClientRect().top ?? 0;
    const altoVentana = typeof window !== "undefined" ? window.innerHeight : 0;
    const enPantalla = (r: { top: number; bottom: number }) => r.bottom > 0 && r.top < altoVentana;
    const guardarActuales = () => {
      const medidas = new Map<string, { top: number; bottom: number }>();
      for (const clave of claves) {
        const el = filasRef.current.get(clave);
        if (el) {
          const r = el.getBoundingClientRect();
          medidas.set(clave, { top: r.top, bottom: r.bottom });
        }
      }
      previasRef.current = medidas;
      prevEntradasRef.current = new Map(filas.map((f) => [f.clave, f]));
    };
    const mismaSecuencia = prevClaves !== null && prevClaves.length === claves.length
      && prevClaves.every((c, i) => c === claves[i]);
    if (prevClaves === null || mismaSecuencia || movimientoReducido()) {
      if (movimientoReducido() && !mismaSecuencia && prevClaves !== null) setSalientes([]);
      clavesPreviasRef.current = claves;
      guardarActuales();
      return;
    }
    // Un segundo toque interrumpe limpio: se lee dónde se ve la fila ahora, se cancela lo
    // anterior y el nuevo vuelo arranca desde esa posición visible, no desde el origen.
    cancelAnimationFrame(rafRef.current);
    if (temporizadorRef.current !== null) window.clearTimeout(temporizadorRef.current);
    type Vuelo = { el: HTMLElement; delta: number };
    const vuelos: Vuelo[] = [];
    const entrantes: HTMLElement[] = [];
    const medidas = new Map<string, { top: number; bottom: number }>();
    for (const clave of claves) {
      const el = filasRef.current.get(clave);
      if (!el) continue;
      const visual = el.getBoundingClientRect();
      const enVuelo = el.style.transform !== ""
        || (el.style.transition !== "" && el.style.transition !== "none");
      el.style.transition = "none";
      el.style.transform = "";
      el.style.opacity = "";
      const rect = el.getBoundingClientRect();
      medidas.set(clave, { top: rect.top, bottom: rect.bottom });
      if (!enPantalla(rect)) continue;
      if (prevClaves.includes(clave)) {
        const antes = enVuelo ? visual.top : previas.get(clave)?.top;
        if (antes !== undefined && antes !== rect.top) vuelos.push({ el, delta: antes - rect.top });
      } else {
        entrantes.push(el);
      }
    }
    const salientesNuevos: SalienteRanking[] = [];
    for (const clave of prevClaves) {
      if (claves.includes(clave)) continue;
      const fila = prevEntradasRef.current.get(clave);
      const medida = previas.get(clave);
      if (fila && medida && enPantalla(medida)) {
        salientesNuevos.push({ fila, arriba: medida.top - listaTop, alto: Math.max(0, medida.bottom - medida.top) });
      }
    }
    clavesPreviasRef.current = claves;
    previasRef.current = medidas;
    prevEntradasRef.current = new Map(filas.map((f) => [f.clave, f]));
    setSalientes(salientesNuevos);
    if (vuelos.length === 0 && entrantes.length === 0 && salientesNuevos.length === 0) return;
    for (const { el, delta } of vuelos) el.style.transform = `translateY(${delta}px)`;
    for (const el of entrantes) el.style.opacity = "0";
    // Primera pasada sin transición y segunda con ella: así el navegador pinta el origen.
    void listaRef.current?.offsetHeight;
    rafRef.current = requestAnimationFrame(() => {
      for (const { el } of vuelos) {
        el.style.transition = `transform ${DURACION_ORDEN}ms cubic-bezier(.32,.72,0,1)`;
        el.style.transform = "";
      }
      for (const el of entrantes) {
        el.style.transition = `opacity ${DURACION_ORDEN}ms ease`;
        el.style.opacity = "";
      }
    });
    temporizadorRef.current = window.setTimeout(() => {
      for (const { el } of vuelos) { el.style.transition = ""; el.style.transform = ""; }
      for (const el of entrantes) { el.style.transition = ""; el.style.opacity = ""; }
      setSalientes([]);
    }, DURACION_ORDEN + 40);
  }, [entradas]);

  return (
    <>
      <p className="sr-only">{cabecera}</p>
      <ul ref={listaRef} className={`lv-lista lv-tabla sin-pts${ancha ? " ancha" : ""}`}>
        {entradas.map((entrada, i) => (
          <Fragment key={"hueco" in entrada ? `hueco-${i}` : entrada.clave}>
            {spBar != null && i === indiceSp && (
              <li className="lv-fila-sp">
                <span aria-hidden="true" />
                <span className="lv-sp-nom">{t("app_liga_sp_barra")}</span>
                <span className="lv-grafica" aria-hidden="true" />
                <span className="lv-sp-cif num">{porcentaje(spBar, 1, locale)}</span>
              </li>
            )}
            {"hueco" in entrada
              ? <li className="lv-hueco">{entrada.hueco}</li>
              : <FilaRankingItem fila={entrada} seleccionada={entrada.clave === seleccionada} plana={planaSinSerie} ancha={ancha}
                  primero={entrada.clave === clavePrimera} alRef={registrarFila(entrada.clave)} />}
          </Fragment>))}
        {spBar != null && indiceSp === entradas.length && (
          <li className="lv-fila-sp">
            <span aria-hidden="true" />
            <span className="lv-sp-nom">{t("app_liga_sp_barra")}</span>
            <span className="lv-grafica" aria-hidden="true" />
            <span className="lv-sp-cif num">{porcentaje(spBar, 1, locale)}</span>
          </li>
        )}
        {salientes.map((s) => (
          <li key={`saliente-${s.fila.clave}`} data-saliente={s.fila.clave} aria-hidden="true"
            className={`lv-fila lv-fila-saliente${s.fila.tuya ? " tuya" : ""}`}
            style={{
              top: s.arriba,
              height: s.alto,
            }} inert>
            <ContenidoFilaRanking fila={s.fila} plana={planaSinSerie} ancha={ancha} />
          </li>
        ))}
      </ul>
    </>
  );
}
