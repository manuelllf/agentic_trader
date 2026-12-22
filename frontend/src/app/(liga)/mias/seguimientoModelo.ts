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

/** Importe en dólares: en español «1.234,56 $» y en inglés «$1,234.56». */
export function dolares(valor: number, locale: Locale, decimales = 2): string {
  if (!Number.isFinite(valor)) return "-";
  const r = redondear(Math.abs(valor), decimales);
  const texto = numero(r, decimales, locale);
  return locale === "en" ? `$${texto}` : `${texto}${NB}$`;
}

export function dolaresConSigno(valor: number, locale: Locale, decimales = 2): string {
  if (!Number.isFinite(valor)) return "-";
  const r = redondear(valor, decimales);
  const signo = r > 0 ? "+" : r < 0 ? "-" : "";
  const texto = numero(Math.abs(r), decimales, locale);
  return locale === "en" ? `${signo}$${texto}` : `${signo}${texto}${NB}$`;
}

/** Porcentaje de Seguimiento: en español con espacio duro y en inglés sin espacio. */
export function porcentajeSeguimiento(valor: number, decimales: number, locale: Locale): string {
  const r = redondear(valor, decimales);
  const signo = r > 0 ? "+" : r < 0 ? "\u2212" : "";
  const texto = numero(Math.abs(r), decimales, locale);
  return locale === "en" ? `${signo}${texto}%` : `${signo}${texto}${NB}%`;
}

/** Peso de una empresa en la cartera: una cuota nunca lleva signo. */
export function pesoTexto(valor: number, locale: Locale): string {
  const r = redondear(Math.abs(valor), 1);
  const texto = numero(r, 1, locale);
  return locale === "en" ? `${texto}%` : `${texto}${NB}%`;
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

export function parsearDecimal(entrada: string, locale: Locale = "es"): number | null {
  let t = entrada.replace(/[\s$€£%]/g, "").trim();
  if (!t) return null;
  if (t.includes(",") && t.includes(".")) {
    if (t.lastIndexOf(",") > t.lastIndexOf(".")) t = t.replace(/\./g, "").replace(",", ".");
    else t = t.replace(/,/g, "");
  } else if (t.includes(",")) {
    if (t.split(",").length >= 3 && /^[+-]?[1-9]\d{0,2}(,\d{3})+$/.test(t)) t = t.replace(/,/g, "");
    else if (/^[+-]?\d+,\d+$/.test(t)) {
      // "1,250" a secas: miles en ingles, decimal con coma en espanol. Manda el idioma.
      if (/^[+-]?[1-9]\d{0,2},\d{3}$/.test(t) && locale === "en") t = t.replace(/,/g, "");
      else t = t.replace(",", ".");
    } else return null;
  } else if (t.includes(".")) {
    if (t.split(".").length >= 3 && /^[+-]?[1-9]\d{0,2}(\.\d{3})+$/.test(t)) t = t.replace(/\./g, "");
    else if (/^[+-]?\d+\.\d+$/.test(t)) {
      // "1.250" a secas: miles en espanol, decimal con punto en ingles. Manda el idioma.
      if (/^[+-]?[1-9]\d{0,2}\.\d{3}$/.test(t) && locale === "es") t = t.replace(/\./g, "");
    } else return null;
  } else if (!/^[+-]?\d+$/.test(t)) {
    return null;
  }
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}

export function normalizarNumero(entrada: string, locale: Locale = "es"): string | null {
  const n = parsearDecimal(entrada, locale);
  if (n === null) return null;
  return String(n);
}

/** Precio actual en vivo: el que trae la posición o el derivado de valor y acciones. */
export function precioActual(pos: Posicion): number | null {
  const directo = Number((pos as { precio?: string | null }).precio);
  if (Number.isFinite(directo) && directo > 0) return directo;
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

/** Hoy en Nueva York retrocediendo el fin de semana: el defecto de una compra tiene que caber. */
export function ultimoDiaLaborableNY(ahora = new Date()): string {
  let dia = hoyNY(ahora);
  for (;;) {
    const fecha = new Date(`${dia}T00:00:00Z`);
    if (Number.isNaN(fecha.getTime())) return dia;
    const semana = fecha.getUTCDay();
    if (semana >= 1 && semana <= 5) return dia;
    dia = new Date(fecha.getTime() - 86_400_000).toISOString().slice(0, 10);
  }
}

export function fechaEsValida(valor: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(valor)) return false;
  const fecha = new Date(`${valor}T00:00:00Z`);
  return !Number.isNaN(fecha.getTime()) && fecha.toISOString().slice(0, 10) === valor;
}

export function fechaNoFutura(valor: string, hoy = hoyNY()): boolean {
  if (!fechaEsValida(valor) || valor > hoy || valor < "1970-01-01") return false;
  const diaSemana = new Date(`${valor}T00:00:00Z`).getUTCDay();
  return diaSemana >= 1 && diaSemana <= 5;
}

/** Cabe en numeric(18,6) y se escribe sin exponente: es lo que la BD acepta sin 500. */
export function numeroCabeEnCompra(entrada: string, locale: Locale = "es"): boolean {
  const n = parsearDecimal(entrada, locale);
  if (n === null || !(n > 0) || n >= 1e12) return false;
  const texto = String(n);
  if (texto.includes("e") || texto.includes("E")) return false;
  const decimales = texto.includes(".") ? texto.split(".")[1]!.length : 0;
  return decimales <= 6;
}

/** Posición recalculada sin las compras ocultas al deshacer: valor y coste van a la par. */
export function posicionSinCompras(pos: Posicion, idsOcultos: ReadonlySet<string>): Posicion {
  const visibles = pos.compras.filter((c) => !idsOcultos.has(c.id));
  // Cada lote lleva su acciones ya ajustada por splits: sin eso, un factor global mezcla
  // lotes de antes y despues del split y el resto sale inventado (55 en vez de 100 o 10).
  const ajustadas = (c: Posicion["compras"][number]): number | null => {
    const valor = (c as { acciones_ajustadas?: string | null }).acciones_ajustadas;
    if (valor == null) return null;
    const n = Number(valor);
    return Number.isFinite(n) ? n : null;
  };
  let acciones: number;
  if (pos.compras.length > 0 && pos.compras.every((c) => ajustadas(c) !== null)) {
    acciones = visibles.reduce((acc, c) => acc + (ajustadas(c) ?? 0), 0);
  } else {
    const rawTotal = pos.compras.reduce((acc, c) => acc + (Number(c.acciones) || 0), 0);
    const factor = rawTotal > 0 && Number.isFinite(Number(pos.acciones))
      ? Number(pos.acciones) / rawTotal
      : 1;
    const accionesRaw = visibles.reduce((acc, c) => acc + (Number(c.acciones) || 0), 0);
    acciones = accionesRaw * factor;
  }
  const coste = visibles.reduce((acc, c) => acc + (Number(c.acciones) || 0) * (Number(c.precio) || 0), 0);
  const precio = precioActual(pos);
  const valor = precio !== null ? precio * acciones : null;
  const medio = acciones > 0 ? coste / acciones : 0;
  const totalPct = valor !== null && precio !== null && medio > 0
    ? String((precio / medio - 1) * 100)
    : null;
  return {
    ...pos,
    compras: visibles,
    acciones: String(acciones),
    precio_medio: String(medio),
    valor: valor !== null ? String(valor) : null,
    total_pct: totalPct,
    // El peso es del total anterior: con una compra menos ya no vale.
    peso: null,
  };
}

/** Fecha larga con día de semana; el año solo cuando no es el año en curso. */
export function fechaLarga(ymd: string, locale: Locale): string {
  const partes = /^(\d{4})-(\d{2})-(\d{2})/.exec(ymd);
  if (!partes) return ymd;
  const fecha = new Date(Date.UTC(Number(partes[1]), Number(partes[2]) - 1, Number(partes[3])));
  if (Number.isNaN(fecha.getTime())) return ymd;
  const conAno = Number(partes[1]) !== new Date().getFullYear();
  return new Intl.DateTimeFormat(localeTag(locale), {
    weekday: "long", day: "numeric", month: "long", timeZone: "UTC",
    ...(conAno ? { year: "numeric" as const } : {}),
  }).format(fecha);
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
