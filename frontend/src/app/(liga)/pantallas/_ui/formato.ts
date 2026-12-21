import { localeTag, type Locale } from "@/i18n/locale";
import type { PantallaId } from "../catalogo";
import type { FilaPantalla } from "../datos";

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

export function formatearNumero(valor: number, idioma: Locale, decimales = 1): string {
  return new Intl.NumberFormat(localeTag(idioma), {
    minimumFractionDigits: decimales,
    maximumFractionDigits: decimales,
    useGrouping: "always",
  }).format(valor);
}

export function formatearDelta(valor: number, idioma: Locale): string {
  return new Intl.NumberFormat(localeTag(idioma), {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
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

function numero(valor: unknown): number | null {
  if (typeof valor === "number" && Number.isFinite(valor)) return valor;
  if (typeof valor === "string" && valor.trim() !== "") {
    const n = Number(valor);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

// Un PER positivo menor de 1 es un valor absurdo de la fuente: no sabemos el PER.
export function perVisible(valor: unknown): number | null {
  const n = numero(valor);
  return n !== null && n > 0 && n < 1 ? null : n;
}

function millonesLocal(valor: unknown, idioma: Locale): string | null {
  const n = numero(valor);
  return n === null ? null : formatearNumero(n / 1_000_000, idioma, 0);
}

export function formatearMetrica(
  pantallaId: PantallaId,
  fila: FilaPantalla,
  idioma: Locale,
  t: Traductor,
): string {
  const m = fila.metricas;
  if (["semi", "software", "salud", "industriales", "energia", "financieras", "per_bajo"].includes(pantallaId)) {
    const per = perVisible(fila.per) ?? perVisible(m.per);
    return per === null ? t("pantalla_per_sin_dato") : t("pantalla_metrica_per", { valor: formatearNumero(per, idioma, 1) });
  }
  if (pantallaId === "margen") {
    const per = perVisible(fila.per) ?? perVisible(m.per);
    const margen = numero(m.margen_neto_pct);
    if (per === null) return t("pantalla_per_sin_dato");
    if (margen === null) return t("pantalla_sin_dato");
    return t("pantalla_metrica_per_margen", {
      per: formatearNumero(per, idioma, 1),
      margen: formatearNumero(margen, idioma, 1),
    });
  }
  if (pantallaId === "roe") {
    const roe = numero(m.roe_pct);
    const deuda = numero(m.deuda_pn);
    if (roe === null || deuda === null) return t("pantalla_sin_dato");
    return t("pantalla_metrica_roe", {
      roe: formatearNumero(roe, idioma, 1),
      deuda: formatearNumero(deuda, idioma, 2),
    });
  }
  if (pantallaId === "pequenas") {
    const cap = millonesLocal(m.capitalizacion_usd, idioma);
    return cap === null ? t("pantalla_sin_dato") : t("pantalla_metrica_pequenas", { cap });
  }
  if (pantallaId === "medianas") {
    const val = numero(m.nota_valuacion);
    const fin = numero(m.nota_financiacion);
    if (val === null || fin === null) return t("pantalla_sin_dato");
    return t("pantalla_metrica_medianas", {
      val: formatearNumero(val, idioma, 1),
      fin: formatearNumero(fin, idioma, 1),
    });
  }
  if (pantallaId === "crecimiento") {
    const crecimiento = numero(m.crecimiento_ventas_pct);
    return crecimiento === null ? t("pantalla_sin_dato")
      : t("pantalla_metrica_crecimiento", { crecimiento: formatearNumero(crecimiento, idioma, 1) });
  }
  if (pantallaId === "caja") {
    const caja = millonesLocal(m.caja_total, idioma);
    const deuda = millonesLocal(m.deuda_total, idioma);
    if (caja === null || deuda === null) return t("pantalla_sin_dato");
    return t("pantalla_metrica_caja", { caja, deuda });
  }
  if (pantallaId === "subidas" || pantallaId === "bajadas") {
    return fila.nota_previa === null ? t("pantalla_sin_dato")
      : t("pantalla_metrica_previa", { nota: formatearNumero(fila.nota_previa, idioma, 1) });
  }
  if (pantallaId === "mas_usadas") {
    const veces = numero(m.veces);
    const estrategias = numero(m.estrategias);
    if (veces === null || estrategias === null) return t("pantalla_sin_dato");
    return t("pantalla_metrica_mas_usadas", {
      veces: formatearNumero(veces, idioma, 0),
      estrategias: formatearNumero(estrategias, idioma, 0),
    });
  }
  return t("pantalla_sin_dato");
}
