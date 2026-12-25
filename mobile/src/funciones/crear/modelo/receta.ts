import { cifra, porcentajeSimple } from "@/compartido/estrategia/numeros";
import type { EscudoIn } from "@/compartido/liga/estrategias";
import type { EscudoValor } from "@/compartido/ui/escudoDatos";
import type { Catalogo, ParametroRegla, ReglaCatalogo, ReglaElegida } from "./tipos";

/** Pesos y reglas de la receta. La pregunta propia está apagada en la app: su peso siempre es cero. */
export const PESO_PREGUNTA = "pregunta";

// Reglas cuyo único parámetro es un techo; el resto pide un mínimo (copia de la web).
export const MAXIMOS = new Set(["barata", "pb", "ev_ebitda", "deuda", "deuda_pn", "payout", "beta", "cortos"]);
export const PORCENTAJES = new Set(["fcf", "rentables", "roa", "margen", "margen_neto", "crecen", "deuda_pn",
  "dividendo", "payout", "castigadas_pct", "fuerza_sp", "directivos", "cortos"]);

export type Idioma = "es" | "en";
export type Traducir = (clave: string, valores?: Record<string, string | number>) => string;

/** Los pesos de partida del catálogo: lo que la web pone al empezar, con la pregunta a cero. */
export function pesosIniciales(catalogo: Catalogo): Record<string, number> {
  return Object.fromEntries(catalogo.pesos.claves.map((k) => [k, k === PESO_PREGUNTA ? 0 : 20]));
}

/** Porcentajes enteros de cada criterio que suman cien (reparto de los restos por mayor fracción, como la web). */
export function porcentajes(claves: string[], pesos: Record<string, number>): number[] {
  const total = claves.reduce((suma, k) => suma + (pesos[k] ?? 0), 0);
  if (!total) return claves.map(() => 0);
  const exactos = claves.map((k) => ((pesos[k] ?? 0) * 100) / total);
  const enteros = exactos.map(Math.floor);
  const restos = exactos.map((v, i) => ({ i, resto: v - (enteros[i] ?? 0) })).sort((a, b) => b.resto - a.resto);
  const faltan = 100 - enteros.reduce((a, b) => a + b, 0);
  for (let i = 0; i < faltan; i++) {
    const destino = restos[i]?.i;
    if (destino !== undefined) enteros[destino] = (enteros[destino] ?? 0) + 1;
  }
  return enteros;
}

/** Qué empresas entran y cuáles salen al pasar de una cartera a otra. */
export function diferenciaCartera(antes: string[], despues: string[]): { entra: string[]; sale: string[] } {
  return {
    entra: despues.filter((t) => !antes.includes(t)),
    sale: antes.filter((t) => !despues.includes(t)),
  };
}

/** El escudo tal como lo pide la API: color2 siempre relleno e iniciales en null si van vacías. */
export function escudoParaApi(e: EscudoValor): EscudoIn {
  const iniciales = e.iniciales?.trim() ? e.iniciales.trim().toUpperCase() : null;
  return { forma: e.forma, dibujo: e.dibujo, color1: e.color1, color2: e.color2 || e.color1, iniciales };
}

/** Los límites de un parámetro: la API manda los decimales como texto, así que se pasan a número. */
export function extremos(p: ParametroRegla): { min: number; max: number } {
  return { min: Number(p.valores?.[0] ?? p.minimo ?? 0), max: Number(p.valores?.at(-1) ?? p.maximo ?? 100) };
}

// Viven en compartido porque la ficha también pinta «Frente al mercado».
export { cifra, porcentajeSimple };

/** El valor elegido en palabras cortas: «mín. 15 %», «máx. 25», «6 empresas» o «Sí». */
export function valorRegla(def: ReglaCatalogo, regla: ReglaElegida, sectores: Record<string, string>, t: Traducir, idioma: Idioma): string {
  const valor = (nombre: string) => regla.params[nombre] ?? def.parametros.find((p) => p.nombre === nombre)?.defecto;
  if (regla.clave === "tamano" || def.forma === "tamano") {
    const p = def.parametros.find((x) => x.nombre === "hasta");
    const desde = Number(valor("desde"));
    const hasta = Number(valor("hasta"));
    const tope = p?.valores?.at(-1) ?? p?.maximo ?? Infinity;
    const suelo = def.parametros.find((x) => x.nombre === "desde")?.valores?.[0] ?? 0;
    const enMillones = (x: number) => (idioma === "en" ? `$${cifra(x, idioma)}M` : `${cifra(x, idioma)} M$`);
    if (hasta >= tope) return t("builder_regla_minimo", { valor: enMillones(desde) });
    if (desde <= suelo) return t("builder_regla_maximo", { valor: enMillones(hasta) });
    return t("builder_regla_rango", { desde: cifra(desde, idioma), hasta: cifra(hasta, idioma) });
  }
  if (def.forma === "lista" || def.forma === "empresas" || Array.isArray(regla.params.empresas)) {
    const n = Array.isArray(regla.params.empresas) ? regla.params.empresas.length : (def.empresas?.length ?? 0);
    return t("app_crear_n_empresas_valor", { count: n });
  }
  if (def.forma === "sectores" || def.parametros[0]?.tipo === "sectores") {
    const lista = Array.isArray(valor(def.parametros[0]?.nombre ?? "sectores"))
      ? (valor(def.parametros[0]?.nombre ?? "sectores") as unknown[])
      : [];
    return t("app_crear_n_sectores_valor", { count: lista.length });
  }
  if (def.parametros.length === 0 || def.forma === "fija") {
    return t("builder_yes");
  }
  const unidad = def.unidad ? ` ${def.unidad.trim()}` : (PORCENTAJES.has(regla.clave) ? " %" : "");
  const partes = def.parametros.map((p) => {
    const v = valor(p.nombre);
    if (Array.isArray(v)) return v.map((s) => sectores[String(s)] ?? String(s)).join(", ");
    if (typeof v !== "number") return v == null ? "" : String(v);
    return cifra(v, idioma) + unidad;
  }).filter(Boolean);
  if (partes.length !== 1) return partes.join(", ");
  const esTope = def.tope ?? MAXIMOS.has(regla.clave);
  return t(esTope ? "builder_regla_maximo" : "builder_regla_minimo", { valor: partes[0] ?? "" });
}

/** Las reglas con lista de sectores llevan un valor largo: en la fila va debajo del título. */
export function tieneLista(def: ReglaCatalogo): boolean {
  return def.parametros.some((p) => p.tipo === "sectores");
}

/** Posición normalizada [0, 1] de un valor dentro de [minimo, maximo], con escala lineal o logarítmica. */
export function posicionHistograma(valor: number, minimo: number, maximo: number, logaritmico = false): number {
  const transformar = (n: number) => (logaritmico ? Math.log(Math.max(n, minimo || 1)) : n);
  const amplitud = transformar(maximo) - transformar(minimo);
  if (!Number.isFinite(amplitud) || amplitud === 0) return 0;
  return Math.max(0, Math.min(1, (transformar(valor) - transformar(minimo)) / amplitud));
}

/** Frase determinista (sin IA) que resume las reglas elegidas en el paso Revisar. */
export function fraseReglas(
  reglas: ReglaElegida[],
  catalogo: Catalogo,
  t: Traducir,
  idioma: Idioma,
): string {
  if (reglas.length === 0) return t("builder_no_rules_all_pass");
  const partes = reglas.map((r) => {
    const def = catalogo.reglas.find((c) => c.clave === r.clave);
    if (!def) return r.clave;
    const val = valorRegla(def, r, catalogo.sectores, t, idioma);
    return val ? `${def.titulo} (${val})` : def.titulo;
  });
  return partes.join(" · ");
}
