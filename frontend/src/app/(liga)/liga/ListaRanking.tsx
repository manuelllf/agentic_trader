"use client";

import { useLocale, useTranslations } from "next-intl";
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { normalizeLocale, type Locale } from "@/i18n/locale";
import { claseSigno, porcentaje, signo } from "@vennett/liga-dominio";
import { Escudo, type EscudoValor } from "../_ui/Escudo";
import type { ClaveCasa } from "../_ui/casa";
import "./ranking.css";

// Lista de la maqueta v12: filas a sangre con escudo, nombre, gráfica pequeña y una píldora que
// cambia de dato al tocarla. El dato lo cambia la lista entera, no una sola fila.
export type ModoRanking = "vs" | "rent";

export interface FilaRanking {
  clave: string;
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

/** Color por signo de la cifra (rentabilidad), igual que la app. */
function clasePorSigno(valor: number | null): "bien" | "mal" | "" {
  if (valor == null) return "";
  const s = claseSigno(valor);
  return s === "up" ? "bien" : s === "dn" ? "mal" : "";
}

function cifraDe(fila: FilaRanking, modo: ModoRanking, locale: Locale): { texto: string; clase: string } {
  if (modo === "vs") return { texto: fila.vs == null ? "-" : signo(fila.vs, 1, locale), clase: claseDe(fila.vs) };
  return {
    texto: fila.rentabilidad == null ? "-" : porcentaje(fila.rentabilidad, 1, locale),
    clase: clasePorSigno(fila.rentabilidad),
  };
}

function GraficaSerie({ valores, vs }: { valores: number[]; vs: number | null }) {
  const serie = valores.map(Number).filter((n) => Number.isFinite(n));
  if (serie.length < 2) return <span className="lv-grafica" aria-hidden="true" />;
  const ancho = 58, alto = 28;
  const min = Math.min(...serie), max = Math.max(...serie);
  const rango = max - min || 1;
  const x = (i: number) => (i * ancho) / (serie.length - 1);
  const y = (v: number) => alto - ((v - min) / rango) * alto;
  const puntos = serie.map((v, i) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(" ");
  const color = vs == null || Math.abs(vs) <= BANDA_EMPATE ? "var(--muted)" : vs > 0 ? "var(--good)" : "var(--bad)";
  return (
    <svg className="lv-grafica" viewBox={`0 0 ${ancho} ${alto}`} aria-hidden="true">
      <polyline points={puntos} fill="none" strokeWidth={1.6} strokeLinejoin="round" strokeLinecap="round"
        style={{ stroke: color }} />
    </svg>
  );
}

function ContenidoFilaRanking({ fila, modo, onCiclar, primero = false }: {
  fila: FilaRanking; modo: ModoRanking; onCiclar: () => void; primero?: boolean;
}) {
  const t = useTranslations();
  const locale = normalizeLocale(useLocale()) ?? "es";
  const { texto, clase } = cifraDe(fila, modo, locale);
  const movimiento = fila.movimiento ?? 0;
  return (
    <>
      <button type="button" className="lv-fila-abre" onClick={fila.onAbrir}
        onPointerEnter={fila.alAcercar} onFocus={fila.alAcercar}>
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
        <Escudo valor={fila.escudo} casa={fila.casa} baldosa tamano={34}
          etiqueta={t("common_ranking_escudo", { name: fila.nombre })} />
        <span className="lv-nombre"><b>{fila.nombre}</b>{fila.sub && <small>{fila.sub}</small>}</span>
        <GraficaSerie valores={fila.serie} vs={fila.vs} />
      </button>
      <button type="button" className={`lv-pildora${clase ? ` ${clase}` : ""}`} onClick={onCiclar}
        aria-label={`${texto}, ${t("league_cambiar_dato")}`}>
        {texto}
      </button>
      {/* Escritorio: las dos cifras en columnas, sin botón de cambio. */}
      <span className={`lv-celda lv-c-rent${clasePorSigno(fila.rentabilidad) ? ` ${clasePorSigno(fila.rentabilidad)}` : ""}`}>
        {fila.rentabilidad == null ? "-" : porcentaje(fila.rentabilidad, 1, locale)}
      </span>
      <span className={`lv-celda lv-c-vs${claseDe(fila.vs) ? ` ${claseDe(fila.vs)}` : ""}`}>
        {fila.vs == null ? "-" : signo(fila.vs, 1, locale)}
      </span>
    </>
  );
}

function FilaRankingItem({ fila, modo, onCiclar, alRef, primero = false }: {
  fila: FilaRanking; modo: ModoRanking; onCiclar: () => void;
  alRef?: (el: HTMLLIElement | null) => void; primero?: boolean;
}) {
  return (
    <li ref={alRef} data-clave={fila.clave} className={`lv-fila${fila.tuya ? " tuya" : ""}`}>
      <ContenidoFilaRanking fila={fila} modo={modo} onCiclar={onCiclar} primero={primero} />
    </li>
  );
}

/** Esqueleto con la forma de la fila: puesto, baldosa, una línea de nombre, gráfica y píldora. */
export function EsqueletoRanking({ filas = 5 }: { filas?: number }) {
  const t = useTranslations();
  return (
    <div className="lv-esqueleto" role="status" aria-live="polite">
      <span className="sr-only">{t("common_cargando")}</span>
      <ul className="lv-lista" aria-hidden="true">
        {Array.from({ length: filas }, (_, i) => (
          <li key={i} className="lv-fila">
            <span className="lv-fila-abre">
              <span />
              <span className="esqueleto-bloque" style={{ width: 32, height: 32, borderRadius: 9 }} />
              <span className="esqueleto-bloque" style={{ width: `${62 - (i % 3) * 12}%`, height: 14 }} />
              <span />
            </span>
            <span className="esqueleto-bloque" style={{ justifySelf: "end", width: 70, height: 32, borderRadius: 8 }} />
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
  cabecera, modos, etiquetas, entradas,
}: {
  cabecera: ReactNode;
  modos: ModoRanking[];
  etiquetas: Record<ModoRanking, string>;
  entradas: EntradaRanking[];
}) {
  const [indice, setIndice] = useState(0);
  const modo = modos[indice];
  const ciclar = () => setIndice((i) => (i + 1) % modos.length);
  // Dorado solo para un primero único y por encima de cero: en empate (a cero también) no hay ganador.
  const rentabilidades = entradas.flatMap((e) => ("hueco" in e || e.rentabilidad == null ? [] : [e.rentabilidad]));
  const maxima = rentabilidades.length ? Math.max(...rentabilidades) : null;
  const primera = maxima !== null && maxima > 0 && rentabilidades.filter((r) => r === maxima).length === 1
    ? entradas.find((e) => !("hueco" in e) && e.rentabilidad === maxima) : undefined;
  const clavePrimera = primera && !("hueco" in primera) ? primera.clave : undefined;
  // FLIP al cambiar el orden: lo común vuela, lo que entra se funde y lo que sale se desvanece.
  // Ciclar el dato no anima: la secuencia de claves no cambia y este efecto no entra.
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
      <p className="lv-lista-cab lv-cab-movil">
        <span>{cabecera}</span>
        {modos.length > 1
          ? <button type="button" className="lv-cab-ciclo" onClick={ciclar}><b>{etiquetas[modo]}</b></button>
          : <span><b>{etiquetas[modo]}</b></span>}
      </p>
      <div className="lv-tabla-cab sin-pts" aria-hidden="true">
        <span className="lv-c-nombre">{cabecera}</span>
        <span className="lv-c-rent">{etiquetas.rent}</span>
        <span className="lv-c-vs">{etiquetas.vs}</span>
      </div>
      <ul ref={listaRef} className="lv-lista lv-tabla sin-pts">
        {entradas.map((entrada, i) => ("hueco" in entrada
          ? <li key={`hueco-${i}`} className="lv-hueco">{entrada.hueco}</li>
          : <FilaRankingItem key={entrada.clave} fila={entrada} modo={modo} onCiclar={ciclar}
              primero={entrada.clave === clavePrimera} alRef={registrarFila(entrada.clave)} />))}
        {salientes.map((s) => (
          <li key={`saliente-${s.fila.clave}`} data-saliente={s.fila.clave} aria-hidden="true"
            className={`lv-fila lv-fila-saliente${s.fila.tuya ? " tuya" : ""}`}
            style={{ top: s.arriba, height: s.alto }} inert>
            <ContenidoFilaRanking fila={s.fila} modo={modo} onCiclar={() => {}} />
          </li>
        ))}
      </ul>
    </>
  );
}
