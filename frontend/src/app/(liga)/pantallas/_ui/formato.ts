import { localeTag, type Locale } from "@/i18n/locale";

export type Traductor = (clave: string, valores?: Record<string, string | number>) => string;

const SECTORES: Record<string, string> = {
  "Basic Materials": "basic_materials",
  "Communication Services": "communication_services",
  "Consumer Cyclical": "consumer_cyclical",
  "Consumer Defensive": "consumer_defensive",
  Energy: "energy",
  "Financial Services": "financial_services",
  Healthcare: "healthcare",
  Industrials: "industrials",
  "Real Estate": "real_estate",
  Technology: "technology",
  Utilities: "utilities",
};

// Nombre enseñable: con letras y distinto del ticker; si no, la fila va solo con el ticker.
export function nombreVisible(ticker: string, nombre: string | null): string | null {
  if (!nombre || nombre === ticker || !/\p{L}/u.test(nombre)) return null;
  return nombre;
}

export function formatearNumero(valor: number, idioma: Locale, decimales = 1): string {
  return new Intl.NumberFormat(localeTag(idioma), {
    minimumFractionDigits: decimales,
    maximumFractionDigits: decimales,
    useGrouping: "always",
  }).format(valor);
}

export function formatearDelta(valor: number, idioma: Locale, decimales = 1): string {
  return new Intl.NumberFormat(localeTag(idioma), {
    minimumFractionDigits: decimales,
    maximumFractionDigits: decimales,
    signDisplay: "exceptZero",
  }).format(valor);
}

export function formatearFecha(iso: string, idioma: Locale): string {
  const fecha = new Date(`${iso}T12:00:00Z`);
  if (Number.isNaN(fecha.getTime())) return iso;
  return new Intl.DateTimeFormat(localeTag(idioma), {
    day: "numeric", month: "long", year: "numeric", timeZone: "UTC",
  }).format(fecha);
}

export function formatearMesAnio(iso: string, idioma: Locale): string {
  const fecha = new Date(`${iso}T12:00:00Z`);
  if (Number.isNaN(fecha.getTime())) return iso;
  return new Intl.DateTimeFormat(localeTag(idioma), {
    month: "long", year: "numeric", timeZone: "UTC",
  }).format(fecha);
}

export function etiquetaSector(sector: string | null, t: Traductor): string {
  if (!sector) return t("pantalla_sin_dato");
  const clave = SECTORES[sector];
  return clave ? t(`pantalla_sector_${clave}`) : sector;
}

export function metricaNumero(metricas: Record<string, number | string>, clave: string): number | null {
  const valor = metricas[clave];
  if (typeof valor === "number" && Number.isFinite(valor)) return valor;
  if (typeof valor === "string" && valor.trim() !== "") {
    const n = Number(valor);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

// Solo un PER entre 1 y 200 es enseñable; fuera de ahí la fuente no dice el PER.
export function perVisible(valor: unknown): number | null {
  const n = typeof valor === "number" ? valor : metricaNumero({ v: String(valor ?? "") }, "v");
  return n !== null && n >= 1 && n <= 200 ? n : null;
}

export function formatearPerTxt(valor: number | null, idioma: Locale, decimales = 1): string | null {
  const per = perVisible(valor);
  return per === null ? null : `${formatearNumero(per, idioma, decimales)}x`;
}

export function formatearPct(valor: number | null, idioma: Locale, decimales = 1): string | null {
  if (valor === null) return null;
  const numero = formatearNumero(valor, idioma, decimales);
  return idioma === "en" ? `${numero}%` : `${numero} %`;
}

// Cifra en dólares a millones con la abreviatura de la maqueta: M$ y MM$ en español, $M y $B en inglés.
// En corto redondea antes (filas); en largo conserva un decimal en millones pequeños (desplegable).
export function formatearCap(valorUsd: number | null, idioma: Locale, corto: boolean): string | null {
  if (valorUsd === null) return null;
  const millones = valorUsd / 1_000_000;
  const grande = Math.abs(millones) >= 1000;
  const decimales = corto
    ? grande ? (millones >= 10000 ? 0 : 1) : 0
    : grande ? (millones >= 100000 ? 0 : 1) : (millones < 10 ? 1 : 0);
  if (idioma === "en") {
    const signo = millones < 0 ? "-" : "";
    const cifra = formatearNumero(Math.abs(millones) / (grande ? 1000 : 1), idioma, decimales);
    return `${signo}$${cifra}${grande ? "B" : "M"}`;
  }
  const cifra = formatearNumero(millones / (grande ? 1000 : 1), idioma, decimales);
  return `${cifra} ${grande ? "MM$" : "M$"}`;
}

export function clampPct(valor: number | null, maximo: number): number {
  if (valor === null || !maximo) return 0;
  return Math.max(0, Math.min(100, (valor / maximo) * 100));
}
