import { localeTag, type Locale } from "@/i18n/locale";
import { leerNumero } from "@/lib/calculos";

export interface FormateadoresCalc {
  eur: Intl.NumberFormat;
  pct0: Intl.NumberFormat;
  num: Intl.NumberFormat;
  numAgrupado: Intl.NumberFormat;
  mesAnio: Intl.DateTimeFormat;
  pct: (porcentaje: number) => string;
  idioma: Locale;
}

export function crearFormateadores(locale: Locale): FormateadoresCalc {
  const tag = localeTag(locale);
  const eur = new Intl.NumberFormat(tag, { style: "currency", currency: "EUR", maximumFractionDigits: 0 });
  const pct0 = new Intl.NumberFormat(tag, { style: "percent", maximumFractionDigits: 0 });
  const num = new Intl.NumberFormat(tag, { maximumFractionDigits: 2 });
  const numAgrupado = new Intl.NumberFormat(tag, { useGrouping: "always" });
  const mesAnio = new Intl.DateTimeFormat(tag, { month: "long", year: "numeric" });
  const pct = (porcentaje: number) => `${num.format(porcentaje)} %`;
  return { eur, pct0, num, numAgrupado, mesAnio, pct, idioma: locale };
}

// Formatea un valor inicial de entrada para que `leerNumero` lo lea exacto en ambos idiomas.
// En español usa punto de miles y coma decimal; en inglés escribe el número sin separador de miles.
export function formatearEntradaInicial(valor: number, locale: Locale): string {
  if (locale === "en") return String(valor);
  return new Intl.NumberFormat(localeTag(locale), { useGrouping: "always", maximumFractionDigits: 2 }).format(valor);
}

export interface ReglaCampo {
  min: number;
  max: number;
  entero?: boolean;
}

export interface ResultadoCampo {
  valor: number | null;
  error: string;
  aviso: string;
}

export type TraductorCalc = (clave: string, valores?: Record<string, string | number>) => string;

export function validarCampo(
  crudo: string,
  regla: ReglaCampo,
  fmt: FormateadoresCalc,
  t: TraductorCalc,
): ResultadoCampo {
  const texto = crudo.trim();
  const v = leerNumero(texto, fmt.idioma);
  let error = "";
  if (v === null) error = t("calc_error_numero");
  else if (regla.entero && !Number.isInteger(v)) error = t("calc_error_entero");
  else if (v < regla.min || v > regla.max) {
    error = t("calc_error_rango", { min: fmt.num.format(regla.min), max: fmt.num.format(regla.max) });
  }
  let aviso = "";
  if (!error && v !== null && fmt.idioma === "es" && /^\d{1,3},\d{3}$/.test(texto)) {
    aviso = t("calc_aviso_coma", { crudo: texto, leido: fmt.num.format(v) });
  }
  return { valor: error ? null : v, error, aviso };
}

export function formatearDuracion(meses: number, t: TraductorCalc): string {
  const a = Math.floor(meses / 12);
  const m = meses % 12;
  const partes: string[] = [];
  if (a) partes.push(t("calc_duracion_anios", { n: a }));
  if (m) partes.push(t("calc_duracion_meses", { n: m }));
  if (partes.length === 2) return t("calc_duracion_y", { a: partes[0], b: partes[1] });
  return partes[0] ?? "";
}

// Porcentaje de avance sin redondear hacia arriba: 99,8 % no se muestra como 100 %.
export function formatearAvance(avance: number, t: TraductorCalc): string {
  if (avance >= 1) return "100 %";
  if (avance > 0 && avance < 0.01) return t("calc_fire_menos_1");
  return `${Math.floor(avance * 100)} %`;
}
