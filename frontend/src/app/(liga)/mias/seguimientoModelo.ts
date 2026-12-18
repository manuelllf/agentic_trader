import { localeTag, type Locale } from "@/i18n/locale";
import type { Posicion, SerieCartera } from "./seguimientoApi";

const NB = "\u00A0";

function redondear(valor: number, decimales: number): number {
  if (!Number.isFinite(valor)) return valor;
  const factor = 10 ** decimales;
  const escalado = Number((Math.abs(valor) * factor).toPrecision(12));
  const entero = Math.round(escalado);
  return valor < 0 && entero !== 0 ? -entero / factor : entero / factor;
}

export function numero(valor: number, decimales: number, locale: Locale): string {
  return new Intl.NumberFormat(localeTag(locale), {
    minimumFractionDigits: decimales, maximumFractionDigits: decimales, useGrouping: true,
  }).format(valor);
}

/** Importe en dólares como en la maqueta: «1.234,56 $». */
export function dolares(valor: number, locale: Locale, decimales = 2): string {
  if (!Number.isFinite(valor)) return "-";
  const r = redondear(Math.abs(valor), decimales);
  return `${numero(r, decimales, locale)}${NB}$`;
}

export function dolaresConSigno(valor: number, locale: Locale, decimales = 2): string {
  if (!Number.isFinite(valor)) return "-";
  const r = redondear(valor, decimales);
  const signo = r > 0 ? "+" : r < 0 ? "-" : "";
  return `${signo}${numero(Math.abs(r), decimales, locale)}${NB}$`;
}

/** Texto editable sin separador de miles y con coma decimal en español. */
export function textoNumero(valor: string | number, locale: Locale): string {
  const n = Number(valor);
  if (!Number.isFinite(n)) return String(valor);
  return new Intl.NumberFormat(localeTag(locale), {
    maximumFractionDigits: 6, useGrouping: false,
  }).format(n);
}

export function accionesTexto(valor: string | number, locale: Locale): string {
  const n = Number(valor);
  if (!Number.isFinite(n)) return String(valor);
  return new Intl.NumberFormat(localeTag(locale), { maximumFractionDigits: 6 }).format(n);
}

export function parsearDecimal(entrada: string): number | null {
  let t = entrada.replace(/[\s$€£%]/g, "").trim();
  if (!t) return null;
  if (t.includes(",") && t.includes(".")) {
    if (t.lastIndexOf(",") > t.lastIndexOf(".")) t = t.replace(/\./g, "").replace(",", ".");
    else t = t.replace(/,/g, "");
  } else if (t.includes(",")) {
    if (/^[+-]?[1-9]\d{0,2}(,\d{3})+$/.test(t)) t = t.replace(/,/g, "");
    else if (/^[+-]?\d+,\d+$/.test(t)) t = t.replace(",", ".");
    else return null;
  } else if (t.includes(".")) {
    if (/^[+-]?[1-9]\d{0,2}(\.\d{3})+$/.test(t)) t = t.replace(/\./g, "");
    else if (!/^[+-]?\d+\.\d+$/.test(t)) return null;
  } else if (!/^[+-]?\d+$/.test(t)) {
    return null;
  }
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}

export function normalizarNumero(entrada: string): string | null {
  const n = parsearDecimal(entrada);
  if (n === null) return null;
  return String(n);
}

/** Precio actual en vivo derivado de valor y acciones de la posición. */
export function precioActual(pos: Posicion): number | null {
  if (pos.valor == null) return null;
  const acciones = Number(pos.acciones);
  const valor = Number(pos.valor);
  if (!Number.isFinite(acciones) || acciones <= 0 || !Number.isFinite(valor)) return null;
  return valor / acciones;
}

export function costePosicion(pos: Posicion): number {
  let coste = 0;
  for (const compra of pos.compras) {
    const acciones = Number(compra.acciones);
    const precio = Number(compra.precio);
    if (Number.isFinite(acciones) && Number.isFinite(precio)) coste += acciones * precio;
  }
  if (coste === 0) coste = Number(pos.acciones) * Number(pos.precio_medio);
  return Number.isFinite(coste) ? coste : 0;
}

export function resultadoPosicion(pos: Posicion): number | null {
  if (pos.valor == null) return null;
  const valor = Number(pos.valor);
  if (!Number.isFinite(valor)) return null;
  return valor - costePosicion(pos);
}

export function parsearPct(valor: string | null | undefined): number | null {
  if (valor == null) return null;
  const n = Number(valor);
  return Number.isFinite(n) ? n : null;
}

export function puntoFinalSerie(serie: SerieCartera | null | undefined): {
  c: number | null;
  s: number | null;
  e: number | null;
} {
  if (!serie) return { c: null, s: null, e: null };
  const ultimo = (lista: readonly string[] | undefined) => {
    if (!lista || lista.length === 0) return null;
    const n = Number(lista[lista.length - 1]);
    return Number.isFinite(n) ? n : null;
  };
  return { c: ultimo(serie.c), s: ultimo(serie.s), e: ultimo(serie.e) };
}

export function diferenciaSerie(serie: SerieCartera | null | undefined, conEstrategia: boolean): number | null {
  const fin = puntoFinalSerie(serie);
  if (fin.c === null) return null;
  const ref = conEstrategia && fin.e !== null ? fin.e : fin.s;
  if (ref === null) return null;
  return fin.c - ref;
}

export function hoyNY(ahora = new Date()): string {
  try {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit",
    }).format(ahora);
  } catch {
    return ahora.toISOString().slice(0, 10);
  }
}

export function fechaEsValida(valor: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(valor)) return false;
  const fecha = new Date(`${valor}T00:00:00Z`);
  return !Number.isNaN(fecha.getTime()) && fecha.toISOString().slice(0, 10) === valor;
}

export function fechaNoFutura(valor: string, hoy = hoyNY()): boolean {
  return fechaEsValida(valor) && valor <= hoy;
}

export function fechaCorta(ymd: string, locale: Locale): string {
  const partes = /^(\d{4})-(\d{2})-(\d{2})/.exec(ymd);
  if (!partes) return ymd;
  const fecha = new Date(Date.UTC(Number(partes[1]), Number(partes[2]) - 1, Number(partes[3])));
  if (Number.isNaN(fecha.getTime())) return ymd;
  return new Intl.DateTimeFormat(localeTag(locale), {
    day: "numeric", month: "short", timeZone: "UTC",
  }).format(fecha).replace(".", "");
}
