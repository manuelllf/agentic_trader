import type { ReglaCatalogo, ReglaElegida } from "@/lib/liga/api";
import { signo } from "@vennett/liga-dominio";
import type { Locale } from "@/i18n/locale";

// Reglas cuyo único parámetro es un techo; el resto pide un mínimo.
export const MAXIMOS = new Set(["barata", "pb", "ev_ebitda", "deuda", "deuda_pn", "payout", "beta", "cortos"]);
export const PORCENTAJES = new Set([
  "fcf", "rentables", "roa", "margen", "margen_neto", "crecen", "deuda_pn",
  "dividendo", "payout", "castigadas_pct", "fuerza_sp", "directivos", "cortos",
]);

type Traducir = (clave: string, valores?: Record<string, string | number>) => string;

export function cifra(valor: number, locale: Locale): string {
  const decimales = Number.isInteger(valor) ? 0 : Number.isInteger(valor * 10) ? 1 : 2;
  return signo(valor, decimales, locale).replace(/^\+/, "");
}

/** Las reglas con lista de sectores llevan un valor largo: en la celda va debajo del título. */
export const tieneLista = (def: ReglaCatalogo) => def.parametros.some((p) => p.tipo === "sectores");

/** El valor elegido en palabras cortas: «mín. 15 %», «máx. 25», «6 empresas» o «Sí». */
export function valorRegla(
  def: ReglaCatalogo,
  regla: ReglaElegida,
  sectores: Record<string, string>,
  t: Traducir,
  locale: Locale = "es",
): string {
  const valor = (nombre: string) => regla.params[nombre] ?? def.parametros.find((p) => p.nombre === nombre)?.defecto;
  if (regla.clave === "tamano" || def.forma === "tamano") {
    const p = def.parametros.find((x) => x.nombre === "hasta");
    const desde = Number(valor("desde"));
    const hasta = Number(valor("hasta"));
    const tope = p?.valores?.at(-1) ?? p?.maximo ?? Infinity;
    const suelo = def.parametros.find((x) => x.nombre === "desde")?.valores?.[0] ?? 0;
    if (hasta >= tope) return t("builder_regla_minimo", { valor: `${cifra(desde, locale)} M$` });
    if (desde <= suelo) return t("builder_regla_maximo", { valor: `${cifra(hasta, locale)} M$` });
    return t("builder_regla_rango", { desde: cifra(desde, locale), hasta: cifra(hasta, locale) });
  }
  if (def.forma === "lista" || def.forma === "empresas" || Array.isArray(regla.params.empresas)) {
    const n = Array.isArray(regla.params.empresas) ? regla.params.empresas.length : (def.empresas?.length ?? 0);
    return t("app_crear_n_empresas_valor", { count: n });
  }
  if (def.forma === "sectores" || def.parametros[0]?.tipo === "sectores") {
    const param = def.parametros[0]?.nombre ?? "sectores";
    const lista = Array.isArray(valor(param)) ? (valor(param) as unknown[]) : [];
    if (def.forma === "sectores") return t("app_crear_n_sectores_valor", { count: lista.length });
    return lista.map((s) => sectores[String(s)] ?? String(s)).join(", ");
  }
  if (def.parametros.length === 0 || def.forma === "fija") {
    return t("builder_yes");
  }
  const unidad = def.unidad ? `\u00A0${def.unidad.trim()}` : (PORCENTAJES.has(regla.clave) ? "\u00A0%" : "");
  const partes = def.parametros.map((p) => {
    const v = valor(p.nombre);
    if (Array.isArray(v)) return v.map((s) => sectores[String(s)] ?? String(s)).join(", ");
    if (typeof v !== "number") return v == null ? "" : String(v);
    return cifra(v, locale) + unidad;
  }).filter(Boolean);
  if (partes.length !== 1) return partes.join(", ");
  const esTope = def.tope ?? MAXIMOS.has(regla.clave);
  return t(esTope ? "builder_regla_maximo" : "builder_regla_minimo", { valor: partes[0] ?? "" });
}

/** La regla entera para leerla de un vistazo: título y, si tiene, su valor. */
export function textoRegla(
  def: ReglaCatalogo,
  regla: ReglaElegida,
  sectores: Record<string, string>,
  t: Traducir,
  locale: Locale = "es",
): string {
  const valor = valorRegla(def, regla, sectores, t, locale);
  return valor ? `${def.titulo}: ${valor}` : def.titulo;
}
